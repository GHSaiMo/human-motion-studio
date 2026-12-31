import * as THREE from 'three';

export type BlouseCut = 'maid' | 'attendant' | 'nurse' | 'secretary';
type Point = [number, number, number];
const { PI, cos, sin, abs } = Math;
const { smoothstep, lerp } = THREE.MathUtils;

// Project the pattern onto the front of the fitted shirt. Transfer the
// barycentric skinning weights as well as the depth so that a lapel, tie
// or brooch follows the cloth underneath it even when the torso bends.
export function frontPanel(shirt: THREE.BufferGeometry) {
  const { position, skinIndex, skinWeight } = shirt.attributes;
  const idx = shirt.index!;
  const vertices = Array.from({ length: position.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i).multiplyScalar(1000));
  const faces = new Map<number, number[]>();
  const cell = (v: number) => Math.floor(v / 18);
  for (let i = 0; i < idx.count; i += 3) {
    const a = vertices[idx.getX(i)], b = vertices[idx.getX(i + 1)], c = vertices[idx.getX(i + 2)];
    if (Math.max(a.z, b.z, c.z) < 40 || a.y < 860 || abs(a.x) > 153) continue;
    for (let y = cell(Math.min(a.y, b.y, c.y)); y <= cell(Math.max(a.y, b.y, c.y)); y++) {
      for (let x = cell(Math.min(a.x, b.x, c.x)); x <= cell(Math.max(a.x, b.x, c.x)); x++) {
        const key = y * 100 + x;
        if (!faces.has(key)) faces.set(key, []);
        faces.get(key)!.push(i);
      }
    }
  }
  return (x: number, y: number) => {
    let z = 0;
    const bones = new Map<number, number>();
    for (const i of faces.get(cell(y) * 100 + cell(x)) ?? []) {
      const a = vertices[idx.getX(i)], b = vertices[idx.getX(i + 1)], c = vertices[idx.getX(i + 2)];
      const det = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
      if (abs(det) < .001) continue;
      const u = ((x - a.x) * (c.y - a.y) - (y - a.y) * (c.x - a.x)) / det;
      const v = ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const depth = a.z * (1 - u - v) + b.z * u + c.z * v;
      if (depth <= z) continue;
      z = depth;
      bones.clear();
      for (const [n, w] of [1 - u - v, u, v].entries()) {
        const j = idx.getX(i + n);
        for (let slot = 0; slot < 4; slot++) {
          const bone = skinIndex.getComponent(j, slot);
          bones.set(bone, (bones.get(bone) ?? 0) + w * skinWeight.getComponent(j, slot));
        }
      }
    }
    return { z, bones };
  };
}

export function blouseTrims(top: THREE.SkinnedMesh, geometry: THREE.BufferGeometry, style: BlouseCut) {
  const project = frontPanel(geometry);
  const chest = top.skeleton.bones.findIndex(b => b.name.endsWith('Spine2'));
  const neck = top.skeleton.bones.findIndex(b => b.name.endsWith('Neck'));
  const vertices: number[] = [], indices: number[] = [], joints: number[] = [], weights: number[] = [], colors: number[] = [];
  const tint = new THREE.Color();
  const white = '#faf7ee', blue = '#1e385e', red = '#c52040', gold = '#efc066', black = '#1b1a20';
  const maid = style === 'maid', nurse = style === 'nurse', cabin = style === 'attendant';
  const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .53, side: THREE.DoubleSide });
  const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .29, metalness: .59, side: THREE.DoubleSide });

  // Pattern coordinates in mm. For a collar stand the third coordinate is
  // absolute. For appliqués and ties it is a lift above the local weave.
  function panel(cols: number, rows: number, color: string | ((u: number, v: number) => string),
    shape: (u: number, v: number) => Point, free = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, v = j / rows;
        const [x, y, h] = shape(u, v);
        const { z, bones } = free ? { z: 0, bones: new Map<number, number>() } : project(x, y);
        if (!bones.size) {
          const w = .45 * smoothstep(y, 1229, 1270);
          bones.set(chest, 1 - w);
          bones.set(neck, w);
        }
        const blend = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = blend.reduce((s, pair) => s + pair[1], 0);
        for (let k = 0; k < 4; k++) {
          joints.push(blend[k]?.[0] ?? 0);
          weights.push((blend[k]?.[1] ?? 0) / sum);
        }
        const n = vertices.length / 3;
        const collar = 73 + (1240 - y) * .71 - .0016 * x * x;
        const height = free ? 0 : lerp(z, collar, z ? smoothstep(y, 1216, 1234) : 1);
        vertices.push(x * .001, y * .001, (height + h) * .001);
        tint.set(typeof color === 'string' ? color : color(u, v));
        colors.push(tint.r, tint.g, tint.b);
        if (i && j) indices.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1);
      }
    }
  }

  // Turned collar stand. A front opening on the blouse lets the skin below
  // the shirt show through. The scarf is wrapped in overlapping silk folds.
  panel(80, 20, (_, v) => {
    if (cabin) return abs(v - .77) < .055 ? gold : red;
    return nurse && v > .88 ? red : white;
  }, (u, v) => {
    const gap = maid || cabin ? 0 : .50 - .17 * v;
    const a = lerp(gap, 2 * PI - gap, u);
    const fold = cabin ? 2.6 * sin(4 * PI * v + 1.8 * sin(a)) : 0;
    const r = (cabin ? 57 : 55) + fold + (cabin ? 20 : 15) * (1 - v) ** 2;
    return [r * sin(a), 1241 - 8 * cos(a) + v * (cabin ? 37 : 29) + (cabin ? 4 * sin(a) : 0),
      25 + (r - 10) * cos(a)];
  }, true);

  if (!maid) {
    // Folded points and contrasting piping on the turned outer edge.
    for (const sign of [-1, 1]) {
      const low = cabin ? 1068 : 1144;
      if (cabin || nurse) panel(50, 26, (u, v) => {
        if (nurse && (v > .91 || u > .955)) return red;
        if (cabin && v > .97) return '#344e71';
        return cabin ? blue : white;
      }, (u, v) => {
        const inner = 46 * (1 - u);
        const point = cabin ? 63 * sin(PI * (u + .1) / 1.1) ** .85 : lerp(22, 45, u);
        const width = point - (cabin ? 19 * Math.max(0, 1 - abs(u - .30) * 17) : 0);
        const x = inner + width * v;
        const y = lerp(1236, low, u) + v * (cabin ? -6 * sin(PI * u) : 4 + 25 * u);
        return [sign * x, y, 4 + 5 * sin(PI * v) + 5 * (1 - v) * (1 - u)];
      });
      // A folded wing of the collar connects the neck band to the lapel.
      if (!cabin) panel(36, 24, (u, v) => nurse && (u > .93 || v > .95) ? red : white, (u, v) => {
        const width = lerp(nurse ? 24 : 16, 59, u);
        const x = lerp(width, nurse ? 37 + 41 * u : 48 + 16 * u, v);
        const y = lerp(1262 - u * 13, (nurse ? 1204 : 1167) + 34 * u, v);
        return [sign * x, y, 12 + 6 * sin(PI * v) + 2 * cos(PI * u)];
      });
    }
  }

  if (maid) {
    for (const side of [-1, 1]) {
      panel(34, 16, '#8e1231', (u, v) => {
        const s = sin(PI * u), f = v * 2 - 1;
        return [side * (5 + s * (48 - 3 * f * f)), 1217 + 6 * s + (6 + s * 13) * f,
          16 + (6 + 6 * s) * cos(PI * u) + 3 * cos(6 * f)];
      });
      panel(18, 12, '#911331', (u, v) => [
        side * (8 + 25 * u + (v - .5) * (19 + 10 * u)),
        1217 - (61 + side * 5) * u + 10 * u * abs(v - .5),
        9 + 3 * cos(PI * 2 * v + u) + 4 * u ** 3,
      ]);
    }
    panel(16, 24, '#86122e', (u, v) => [
      20 * u - 10, 1217 + 10 * sin(PI * 2 * v), 19 + 15 * cos(PI * 2 * v),
    ]);
  } else if (cabin) {
    for (const side of [-1, 1]) {
      panel(32, 20, (u, v) => (abs(v - .12) < .03 || u > .944 ? gold : red), (u, v) => {
        const x = -39 - u * (23 + side * 30) + (v - .5) * (15 + 18 * u);
        const y = 1234 - u * (83 - side * 29) - 18 * u * (v - .5);
        return [x, y, 20 + 7 * (1 - u) + side * 5 + 4 * sin(v * 2 * PI + u) + 6 * u ** 3];
      });
    }
    panel(20, 24, red, (u, v) => [
      -42 + 31 * (u - .5), 1234 + 22 * sin(v * PI * 2) * sin(u * PI),
      27 + 17 * cos(v * PI * 2) * sin(u * PI),
    ]);
  } else if (!nurse) {
    // A narrow silk tie with a triangular tip and a tapered four-in-hand.
    for (const side of [-1, 1]) {
      panel(20, 8, black, (u, v) => [
        side * (8 + 27 * u), 1215 + 28 * u + 14 * (v - .5), 9 + 2 * sin(PI * v),
      ]);
    }
    panel(50, 14, black, (u, v) => [
      13 * u * u + (v - .5) * (22 + 14 * u),
      1197 - 249 * u + u ** 6 * 30 * abs(v - .5),
      10 + 3 * sin(PI * v) + 3 * cos(PI * 2 * u),
    ]);
    panel(12, 20, black, (u, v) => [
      (v - .5) * (40 - u * 17), 1223 - 32 * u,
      12 + 10 * sin(PI * v) + 4 * cos(PI * 2 * v) * u,
    ]);
  }

  const soft = indices.length;
  const stud = (x: number, y: number, radius: number, color: string, lift = 2) => {
    panel(20, 8, color, (u, v) => {
      const r = radius * Math.sin(v * PI / 2);
      return [x + r * cos(u * 2 * PI), y + r * sin(u * 2 * PI), lift + 3.2 * cos(v * PI / 2)];
    });
  };
  if (cabin) {
    for (const y of [917, 980, 1043]) {
      for (const side of [-1, 1]) stud(36 * side, y, 7, gold);
    }
    for (const side of [-1, 1]) {
      for (let row = 0; row < 3; row++) {
        panel(10, 4, gold, (u, v) => [86 + side * (5 + u * (21 - row * 4)),
          1120 + 10 * u - row * 4 + 3.4 * v, 6 + sin(PI * v)]);
      }
    }
    stud(86, 1119, 8, gold, 7);
  } else if (nurse) {
    for (let y = 912; y <= 1140; y += 53) {
      stud(0, y, 6.4, red);
      stud(0, y, 3.2, white, 5);
    }
    panel(40, 8, red, (u, v) => {
      const t = PI * 2 * u;
      return [81 + v * 15 * sin(t) ** 3,
        1110 + v * (12 * cos(t) - 5 * cos(2 * t) - 2 * cos(3 * t) - cos(4 * t)),
        4 + 2 * (1 - v)];
    });
  } else {
    for (let y = 907; y < 1140; y += 49) stud(0, y, 5.4, maid ? black : '#d1c7b8');
    if (maid) stud(0, 1217, 5.5, gold, 34);
  }
  const trim = new THREE.BufferGeometry();
  trim.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  trim.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  trim.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  trim.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  trim.setIndex(indices);
  trim.addGroup(0, soft, 0);
  trim.addGroup(soft, indices.length - soft, 1);
  trim.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(trim, [cloth, metal]);
  mesh.name = 'Blouse_' + style;
  mesh.bind(top.skeleton, top.bindMatrix);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  top.add(mesh);
  return mesh;
}
