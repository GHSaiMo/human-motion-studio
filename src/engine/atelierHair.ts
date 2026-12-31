import * as THREE from 'three';

const { cos, sin, PI } = Math;
const { smoothstep } = THREE.MathUtils;
const Vec = THREE.Vector3;
const tau = 2 * PI;
type Knot = [number, number, number];
const guide = (pts: Knot[]) => new THREE.CatmullRomCurve3(pts.map(p => new Vec(...p)), false, 'catmullrom');

// Comb the hairline to a single tie at the back, from part to nape.
// Coordinates are millimetres in the same rest space as the Muse scalp.
const sweep: Knot[][] = [
  [[0, 1457, 110], [0, 1488, 113], [0, 1513, 88], [0, 1518, 48], [0, 1513, 9], [0, 1497, -23], [0, 1482, -48]],
  [[27, 1454, 105], [33, 1483, 106], [35, 1502, 86], [34, 1509, 45], [29, 1509, 9], [21, 1496, -26], [9, 1480, -48]],
  [[46, 1432, 94], [59, 1461, 96], [62, 1481, 75], [62, 1488, 39], [58, 1487, 3], [38, 1489, -27], [15, 1478, -48]],
  [[59, 1395, 71], [69, 1426, 76], [76, 1443, 55], [75, 1458, 31], [70, 1467, -3], [49, 1473, -31], [18, 1473, -49]],
  [[62, 1401, 49], [70, 1413, 46], [76, 1420, 30], [76, 1431, 10], [68, 1446, -15], [50, 1453, -37], [14, 1464, -49]],
  [[58, 1360, 20], [64, 1374, 17], [69, 1397, 3], [68, 1410, -16], [60, 1423, -32], [42, 1441, -46], [13, 1459, -49]],
  [[40, 1324, 17], [45, 1345, -6], [51, 1368, -20], [50, 1390, -37], [44, 1413, -47], [33, 1435, -54], [9, 1459, -50]],
  [[21, 1311, 9], [24, 1332, -11], [29, 1356, -28], [29, 1382, -43], [22, 1406, -55], [17, 1432, -59], [5, 1459, -50]],
  [[0, 1302, -1], [0, 1328, -11], [0, 1352, -27], [0, 1376, -43], [0, 1403, -57], [0, 1431, -60], [0, 1459, -50]],
];

export function gatheredHair(hair: THREE.SkinnedMesh, style: string) {
  const head = hair.skeleton.bones.findIndex(b => b.name.endsWith('Head'));
  const neck = hair.skeleton.bones.findIndex(b => b.name.endsWith('Neck'));
  const spine = hair.skeleton.bones.findIndex(b => b.name.endsWith('Spine2'));
  if (Math.min(head, neck, spine) < 0) return hair.geometry;
  const position: number[] = [], strands: number[] = [], flow: number[] = [];
  const indices: number[] = [], weights: number[] = [], waveA: number[] = [], waveB: number[] = [];
  const shell: number[] = [], wisps: number[] = [];
  let seed = 1999;
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  // Feed the same longitudinal tangents and UV strand density as Muse's
  // original hair. Only the loose ponytail takes the two walking waves.
  function lock(w: number, cols: number, rows: number, sample: (u: number, t: number) => THREE.Vector3, loose = false) {
    const base = position.length / 3, phase = random() * 90;
    const triangles = cols === 1 ? wisps : shell;
    const grid: THREE.Vector3[] = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const t = j / rows, u = i / cols, p = sample(u, t);
        position.push(p.x / 1000, p.y / 1000, p.z / 1000);
        strands.push(u, w < 0 ? .81 * t : t, w, phase);
        const follow = loose ? smoothstep(t, .15, .85) : 0;
        indices.push(head, neck, spine, 0);
        weights.push(1 - follow * .85, .24 * follow, .61 * follow, 0);
        waveA.push(.052 * follow * cos(2.8 * t), .005 * follow, .007 * follow);
        waveB.push(-.052 * follow * sin(2.8 * t), 0, -.006 * follow);
        const k = base + grid.push(p) - 1;
        if (j && i) triangles.push(k - cols - 2, k - 1, k, k - cols - 2, k, k - cols - 1);
      }
    }
    const v = new Vec();
    for (let k = 0; k < grid.length; k++) {
      v.subVectors(grid[k + cols + 1] ?? grid[k], grid[k - cols - 1] ?? grid[k]).normalize();
      flow.push(v.x, v.y, v.z);
    }
  }

  const guides = sweep.map(guide);
  const cross = new THREE.CatmullRomCurve3(guides.map(() => new Vec()), false, 'catmullrom');
  let prev = -1;
  for (const s of [-1, 1]) {
    function brushed(u: number, t: number, lift = 0) {
      if (prev !== t) {
        guides.forEach((g, i) => g.getPoint(t, cross.points[i]));
        prev = t;
      }
      const v = cross.getPoint(THREE.MathUtils.clamp(u, 0, 1));
      const out = new Vec(v.x, v.y - 1416, v.z - 46).normalize();
      v.addScaledVector(out, lift + 1.4 * sin(PI * t));
      if (style === 'low-bun') {
        v.y -= 54 * smoothstep(t, .57, 1);
        v.x *= 1 - .035 * smoothstep(v.y, 1425, 1451);
      }
      if (style === 'cheer') {
        v.y += 20 * smoothstep(t, .69, 1);
        v.z += 5 * smoothstep(t, .69, 1);
      }
      if (style === 'yoga' || style === 'cheer') {
        const pulled = smoothstep(v.y, 1410, 1500);
        v.z -= 9 * pulled * smoothstep(v.z, 65, 102);
        v.y -= 7 * pulled;
      }
      v.x = s * v.x + 9 * (1 - smoothstep(u, 0, .23)) * (1 - smoothstep(t, .15, .77));
      return v;
    }
    lock(-252, 48, 36, (u, t) => brushed(u, t));
    for (let k = 0; k < 46; k++) {
      const a = (k + random()) / 46, r = .035 + random() * .056, f = random() * tau;
      lock(248 * r, 4, 32, (u, t) => brushed(a + r * (u - .5) + .008 * sin(13 * t + f), t,
        .6 + sin(PI * t) * (1.3 + .9 * cos(f + 9 * t) + 1.4 * sin(PI * u))));
    }
    // Tapered loose hairs at the temples and along the brow.
    for (let k = 0; k < 46; k++) {
      const a = random() * .51, len = .08 + random() * .25;
      const inset = style === 'cheer' || style === 'low-bun';
      lock(.65, 1, 12, (u, t) => brushed(a + .005 * (u - .5), (inset ? .035 : 0) + t * len,
        inset ? 5.6 * sin(PI * t) : 1.5 + 4.6 * sin(PI * t)));
    }
    for (let k = 0; k < 26; k++) {
      const r = random(), len = .66 + .34 * random();
      const fringe = guide([[s * (32 + 11 * r), 1469, 102], [s * (44 + 7 * r), 1440, 109], [s * (51 + 9 * r), 1406, 102 + 8 * r],
      [s * (56 + 10 * r), 1378, 83 + 14 * r], [s * (63 + 8 * r), 1354, 66 + 15 * r], [s * (58 + 6 * r), 1324, 60 + 15 * r]]);
      lock(1, 1, 30, (u, t) => fringe.getPoint(t * len).add(new Vec(s * (u - .5), 0, .6 * u)));
    }
  }

  // Swept bundles for the chignon or the ponytail.
  function roll(points: Knot[], radii: number[], loose = false) {
    const path = guide(points), rows = loose ? 62 : 38;
    const frame = path.computeFrenetFrames(rows, false);
    const shape = (a: number, t: number, lift = 0) => {
      const j = Math.round(t * rows), f = t * (radii.length - 1), k = Math.min(Math.floor(f), radii.length - 2);
      const r = THREE.MathUtils.lerp(radii[k], radii[k + 1], f - k) + lift;
      return path.getPointAt(t).addScaledVector(frame.normals[j], r * cos(a)).addScaledVector(frame.binormals[j], r * sin(a));
    };
    lock(-139, 36, rows, (u, t) => shape(tau * u, t), loose);
    for (let k = 0; k < (loose ? 49 : 21); k++) {
      const phase = tau * random(), twist = .07 + random() * .33;
      const a = tau * (k + random()) / (loose ? 49 : 21);
      const width = loose ? .30 : .52;
      lock(width * 29, 3, rows, (u, t) => {
        const theta = a + width * (u - .5) * (1 - smoothstep(t, .84, 1)) + twist * sin(7 * t + phase);
        return shape(theta, t, 1.7 + 1.4 * sin(PI * u) + sin(17 * t + phase) + (loose ? 8 * t * t : 0));
      }, loose);
    }
  }
  if (style === 'low-bun') {
    roll([[0, 1414, -39], [-22, 1426, -64], [-21, 1393, -74], [15, 1392, -75], [23, 1421, -67], [0, 1422, -41]], [17, 25, 29, 30, 25, 17]);
  } else if (style === 'cheer') {
    roll([[0, 1467, -23], [0, 1506, -39], [0, 1505, -91], [-6, 1448, -126], [1, 1346, -125],
    [7, 1260, -139], [-6, 1166, -145], [13, 1084, -118]], [10, 23, 32, 35, 33, 28, 17, 2], true);
  } else if (style === 'yoga') {
    roll([[0, 1467, -35], [0, 1484, -70], [1, 1477, -101], [-6, 1428, -126], [1, 1346, -125],
    [7, 1260, -139], [-6, 1166, -145], [13, 1084, -118]], [17, 27, 32, 35, 33, 28, 17, 2], true);
  } else {
    roll([[0, 1447, -29], [-20, 1474, -53], [-20, 1518, -51], [14, 1522, -55], [30, 1498, -61], [0, 1482, -37]], [20, 36, 37, 40, 36, 23]);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(shell.concat(wisps));
  g.addGroup(0, shell.length, 0);
  g.addGroup(shell.length, wisps.length, 1);
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('flow', new THREE.Float32BufferAttribute(flow, 3));
  g.setAttribute('strand', new THREE.Float32BufferAttribute(strands, 4));
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(indices, 4));
  g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [waveA, waveB].map(v => new THREE.Float32BufferAttribute(v, 3));
  g.computeVertexNormals();
  return g;
}
