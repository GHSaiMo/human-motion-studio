import * as THREE from 'three';
import { frontPanel } from './blouseTrims';

const { sin, cos, abs, PI } = Math;
const { smoothstep, lerp } = THREE.MathUtils;
type Point = [number, number, number];
type Paint = string | ((u: number, v: number) => string);

// Build the applied facings and jewellery in shirt space. Reuse the same
// barycentric skin weights wherever the trim touches the underlying fabric.
export function atelierTrims(top: THREE.SkinnedMesh, geometry: THREE.BufferGeometry) {
  const project = frontPanel(geometry);
  const pos: number[] = [], tri: number[] = [], joints: number[] = [], weights: number[] = [], tint: number[] = [];
  const color = new THREE.Color();
  const bone = (name: string) => top.skeleton.bones.findIndex(b => b.name.endsWith(name));
  const hip = bone('Hips'), chest = bone('Spine2'), neck = bone('Neck');
  const ivory = '#fff8e9', gold = '#f1bc60';
  function panel(cols: number, rows: number, paint: Paint, shape: (u: number, v: number) => Point, free = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, v = j / rows;
        const [x, y, h] = shape(u, v);
        const { z, bones } = free ? { z: 0, bones: new Map<number, number>() } : project(x, y);
        if (!bones.size) {
          const w = .45 * smoothstep(y, 1229, 1270);
          bones.set(y < 950 ? hip : chest, 1 - w);
          bones.set(neck, w);
        }
        const slots = [...bones].sort((a,b) => b[1] - a[1]).slice(0,4);
        const sum = slots.reduce((s, b) => s + b[1], 0);
        for (let k = 0; k < 4; k++) {
          joints.push(slots[k]?.[0] ?? 0);
          weights.push((slots[k]?.[1] ?? 0) / sum);
        }
        color.set(typeof paint === 'string' ? paint : paint(u,v));
        tint.push(color.r, color.g, color.b);
        const collar = 73 + (1240 - y) * .71 - .0016 * x * x;
        const floor = y < 950 ? 111 - .0036 * x * x : collar;
        const depth = free ? 0 : lerp(z, floor, z ? smoothstep(y, 1216, 1234) : 1);
        const n = pos.length / 3;
        pos.push(x * .001, y * .001, (depth + h) * .001);
        if (i && j) tri.push(n - cols - 2, n - cols - 1, n, n - cols - 2, n, n - 1);
      }
    }
  }

  // Continue the front bindings over the shoulder and around the nape.
  const line = (points: Point[]) => new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const inner = line([[20,1239,78], [49,1263,46], [51,1274,15], [39,1273,-15], [0,1271,-29]]);
  const outer = line([[75,1243,67], [89,1260,37], [88,1264,5], [65,1251,-31], [0,1247,-50]]);
  for (const s of [-1,1]) {
    panel(46,24,(_,v) => v > .96 ? '#c8bba8' : '#faf2e7', (u,v) => {
      const p = inner.getPoint(u).lerp(outer.getPoint(u), v);
      return [p.x*s, p.y + 3*sin(v*PI), p.z];
    },true);
  }

  // Rolled notched lapels and bound pockets on an open cropped jacket.
  for (const side of [-1,1]) {
    panel(82,26,(_,v) => v > .96 ? '#c8bba8' : '#f9f2e7', (u,v) => {
      const y = 1243 - 264 * u;
      const edge = 52 + 33 * smoothstep(y, 957, 1153) - 31 * smoothstep(y, 1188, 1240);
      const reach = 45 * sin(PI * (.26 + .74 * u)) - 19 * Math.max(0, 1 - 20 * abs(u - .185));
      const x = edge + (v - .06) * reach;
      return [side * x, y + v * 12 * sin(PI * u), 5 + 7 * sin(v * PI) + 5 * (1 - u) * (1 - v)];
    });
    panel(28,12, (_,v) => v < .09 ? '#c7bbaa' : ivory,
      (u,v) => [side * (56 + 34 * u), 909 + 13 * v + 10 * u, 5 + 2 * sin(PI * v)]);
  }

  const soft = tri.length;
  const bead = (x: number, y: number, r: number, paint: string, lift: number) => {
    panel(18,9,paint,(u,v) => {
      const radius = r * sin(v * PI * .5);
      return [x + radius * sin(u * 2 * PI), y + radius * cos(u * 2 * PI), lift + r * .57 * cos(v * PI * .5)];
    });
  };
  for (const s of [-1,1]) {
    for (const y of [953,1017]) {
      bead(67*s,y,8,gold,9);
      bead(67*s,y,5.3,'#815233',12);
    }
  }
  const trim = new THREE.BufferGeometry();
  trim.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  trim.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  trim.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  trim.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  trim.setIndex(tri);
  trim.addGroup(0, soft, 0);
  trim.addGroup(soft, tri.length - soft, 1);
  trim.computeVertexNormals();
  const materials = [.5, .29].map((roughness,i) => new THREE.MeshStandardMaterial({
    roughness, metalness: i ? .58 : 0, vertexColors: true, side: THREE.DoubleSide,
  }));
  const mesh = new THREE.SkinnedMesh(trim, materials);
  mesh.bind(top.skeleton, top.bindMatrix);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}
