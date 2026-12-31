import * as THREE from 'three';
import { frontPanel } from './blouseTrims';
import type { Mount } from './wardrobeTrims';

const { cos, sin, PI } = Math;

// Both hands share one deterministic bundle of folded foil strips. Distribute
// their axes on a Fibonacci sphere so the centre stays full from either side.
function pompom() {
  const points: number[] = [], colors: number[] = [], indices: number[] = [];
  const palette = ['#df1031', '#bb0930', '#fd203b', '#f81136', '#fffaf6', '#ffffff', '#b6bed2']
    .map(c => new THREE.Color(c));
  const count = 430;
  for (let i = 0; i < count; i++) {
    const angle = 2.39996323 * i;
    const h = (i + .5) * 2 / count - 1, r = Math.sqrt(1 - h * h);
    const axis = new THREE.Vector3(r * cos(angle), h, r * sin(angle));
    const u = new THREE.Vector3(-sin(angle), 0, cos(angle));
    const v = new THREE.Vector3().crossVectors(axis, u);
    const length = 92 + 12 * sin(27.1 * i), width = 6.2 + 1.3 * sin(14.2 * i);
    const tint = palette[i % palette.length];
    for (let j = 0; j <= 8; j++) {
      const t = j / 8;
      const twist = 5.3 * i + t * (3 + 4 * cos(12.1 * i));
      const centre = axis.clone().multiplyScalar(7 + length * t)
        .addScaledVector(u, 7 * sin(11 * t + i))
        .addScaledVector(v, 5 * cos(17 * t + i) + 2.4 * cos(j * PI));
      const n = points.length / 3;
      for (const side of [-1, 1]) {
        const p = centre.clone().addScaledVector(u, side * width * cos(twist))
          .addScaledVector(v, side * width * sin(twist));
        points.push(p.x, p.y, p.z);
        const shade = .35 + .65 * t;
        colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
      }
      if (j) indices.push(n - 2, n - 1, n, n - 1, n + 1, n);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

export function cheerTrims(mount: Mount, body: THREE.SkinnedMesh) {
  const bundle = pompom();
  const foil = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .33, metalness: .38, side: THREE.DoubleSide,
  });
  const band = new THREE.PlaneGeometry(1, 1, 40, 24);
  const { position, uv } = band.attributes;
  const colors: number[] = [];
  const ink = new THREE.Color();
  for (let i = 0; i < position.count; i++) {
    const a = 2 * PI * uv.getX(i), v = uv.getY(i), edge = Math.abs(v - .5);
    const roll = edge === .5 ? -6 : edge > .35 ? .6 : 0;
    position.setXYZ(i, (24 + roll) * cos(a), 5 + 37 * v, (18.5 + 2 * v + roll) * sin(a));
    const stripe = edge < .07 ? '#1b2943' : edge < .20 ? '#fff8f4' : '#d81134';
    colors.push(...ink.set(stripe).toArray());
  }
  band.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  band.computeVertexNormals();
  const knit = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .77, side: THREE.DoubleSide });
  const { bones, boneInverses } = body.skeleton;
  const bind = body.bindMatrix.clone().invert();
  const point = (i: number) => new THREE.Vector3().applyMatrix4(boneInverses[i].clone().invert())
    .applyMatrix4(bind).multiplyScalar(1000);
  for (const side of [-1, 1]) {
    const arm = side === 1 ? 'LeftForeArm' : 'RightForeArm';
    const joint = side === 1 ? 'LeftHand' : 'RightHand';
    const finger = bones.findIndex(b => b.name.endsWith(joint + 'Middle1'));
    const hand = bones.findIndex(b => b.name.endsWith(joint));
    const forearm = bones.findIndex(b => b.name.endsWith(arm));
    if (finger < 0 || hand < 0 || forearm < 0) continue;
    const p = point(finger), wrist = point(hand);
    const cuff = new THREE.Mesh(band, knit);
    const y = point(forearm).sub(wrist).normalize();
    const z = new THREE.Vector3(-y.y, y.x, 0).normalize();
    cuff.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(y.clone().cross(z), y, z));
    mount(arm, [wrist.x, wrist.y, wrist.z]).add(cuff);
    // Keep the bundle outboard so its soft edge grazes the fingers and
    // clears the skirt as the arms swing back past the hips.
    const mesh = new THREE.Mesh(bundle, foil);
    mesh.rotation.z = side * .72;
    mesh.receiveShadow = true;
    mount(joint, [p.x + 69 * side, p.y + 7, p.z - 6]).add(mesh);
  }
}

// Project each piece onto the dressed body and reuse the skin weights below
// it. For the shoulder boards the projection is from above instead of ahead.
export function policeTrims(mount: Mount, body: THREE.SkinnedMesh) {
  const { position, skinIndex, skinWeight } = body.geometry.attributes;
  // Compress the span into frontPanel's 153 mm search window so the outer
  // seams include triangles that straddle the top of the arm.
  const overhead = new THREE.BufferGeometry().setIndex(body.geometry.index);
  overhead.setAttribute('position', position.clone().applyMatrix4(
    new THREE.Matrix4().makeRotationX(PI / 2).setPosition(0, 1.1, -1.14).scale(new THREE.Vector3(.7, 1, 1)),
  ));
  overhead.setAttribute('skinIndex', skinIndex);
  overhead.setAttribute('skinWeight', skinWeight);
  const chest = frontPanel(body.geometry), shoulder = frontPanel(overhead);
  const vertices: number[] = [], joints: number[] = [], weights: number[] = [], indices: number[] = [], colors: number[] = [];
  const gold = '#ffc65d', dark = '#111522', blue = '#223962';
  const tint = new THREE.Color();
  function panel(cols: number, rows: number, color: string,
    pattern: (u: number, v: number) => [number, number, number], above = false) {
    tint.set(color);
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const [x, y, lift] = pattern(i / cols, j / rows);
        const { z, bones } = above ? shoulder(.7 * x, 1100 - y) : chest(x, y);
        const blend = [...bones].sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = blend.reduce((s, b) => s + b[1], 0) || 1;
        for (let k = 0; k < 4; k++) {
          joints.push(blend[k]?.[0] ?? 0);
          weights.push((blend[k]?.[1] ?? 0) / sum);
        }
        const n = vertices.length / 3;
        if (above) vertices.push(x, 1140 + z + lift, y);
        else vertices.push(x, y, z + lift);
        colors.push(tint.r, tint.g, tint.b);
        if (i && j) indices.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1);
      }
    }
  }

  for (const s of [-1, 1]) {
    const end = (v: number) => 11 * Math.abs(2 * v - 1);
    panel(16, 12, dark, (u, v) => [s * (74 + 81 * u + end(v) * (1 - u)), 56 * v - 9,
      4 - 3 * Math.max(Math.abs(2 * v - 1), Math.abs(2 * u - 1)) ** 10], true);
    for (const a of [0, 1]) {
      panel(3, 12, gold, (u, v) => [s * (126 + 11 * a + 6 * u), 56 * v - 9,
        5.5 - 3 * (2 * v - 1) ** 10], true);
    }
    panel(16, 4, gold, (u, v) => [s * (90 + 6 * v * cos(2 * PI * u)), 19 + 6 * v * sin(2 * PI * u),
      9 - 3 * v * v], true);
  }

  // Raised brass shield with a navy inset and a faceted five-point star.
  for (const scale of [1, .79]) {
    panel(14, 20, scale === 1 ? gold : blue, (u, v) => {
      const a = 2 * u - 1;
      const width = 20 * Math.sqrt(v * (2 - v)) * (1 + .08 * sin(8 * v));
      return [78 + scale * a * width, 1138 + scale * (36 * v - 20 - v * v * 3 * sin(PI * Math.abs(a))),
        2.5 + 12 * (1 - scale) + 1.8 * (1 - a * a)];
    });
  }
  panel(10, 4, gold, (u, v) => {
    const r = v * (9.7 + 3.9 * cos(10 * PI * u));
    return [78 + r * sin(2 * PI * u), 1138 + .82 * r * cos(2 * PI * u), 12.5 - 4 * v];
  });
  // Enamel service bars over the opposite pocket.
  panel(16, 4, gold, (u, v) => [-103 + 53 * u, 1130 + 12 * v, 2]);
  for (const [i, color] of [blue, '#b11330', '#fdf8ef', blue].entries()) {
    panel(4, 4, color, (u, v) => [-101 + 12.5 * i + 11 * u, 1132 + 8 * v, 3.5]);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geo.scale(.001, .001, .001);
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  const mesh = new THREE.SkinnedMesh(geo, new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .41, metalness: .47, side: THREE.DoubleSide,
  }));
  mesh.name = 'PoliceInsignia';
  mesh.bind(body.skeleton, body.bindMatrix);
  mesh.frustumCulled = false;
  mesh.receiveShadow = true;
  mount('Spine2', [0, 0, 0]).add(mesh);
}
