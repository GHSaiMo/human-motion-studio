import * as THREE from 'three';

type Point = [number, number, number];

// Cross-sections from bridge to chin, in the fitted head’s bind space.
// The outer points run up the cheeks so the bottom edge tucks under the jaw.
const sections: Point[][] = [
  [[0,1381,140], [12,1377,134], [27,1374,129], [42,1373,124], [55,1374,107], [61,1376,89]],
  [[0,1365,148], [12,1363,140], [28,1361,133], [43,1360,122], [55,1363,103], [61,1366,86]],
  [[0,1350,148], [12,1350,144], [28,1349,133], [42,1349,119], [54,1353,101], [60,1356,83]],
  [[0,1332,144], [12,1332,140], [27,1334,130], [40,1337,115], [51,1341,98], [58,1346,81]],
  [[0,1314,134], [11,1315,131], [25,1319,120], [37,1324,110], [48,1331,94], [56,1338,79]],
  [[0,1295,112], [10,1296,110], [23,1303,108], [35,1312,101], [46,1324,88], [54,1332,77]],
];

export function buildMask(eyes: THREE.SkinnedMesh): THREE.Group {
  const head = eyes.skeleton.bones[eyes.geometry.getAttribute('skinIndex').getX(0)];
  const mask = new THREE.Group();
  mask.name = 'Muse_WhiteMask';
  mask.visible = false;
  mask.matrixAutoUpdate = false;
  mask.matrix.copy(head.matrixWorld).invert().multiply(eyes.matrixWorld).scale(new THREE.Vector3().setScalar(0.001));
  head.add(mask);

  const fabric = new THREE.MeshStandardMaterial({ color: '#e5e2df', roughness: 0.89, side: THREE.DoubleSide });
  const trim = new THREE.MeshStandardMaterial({ color: '#dbd6d3', roughness: 0.8 });
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mask.add(mesh);
  };
  const seam = (points: THREE.Vector3[], r: number) => {
    add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 56, r, 6, false), trim);
  };

  const rows = sections.map(row => new THREE.CatmullRomCurve3(row.map(p => new THREE.Vector3(...p)), false, 'catmullrom'));
  const vertices: number[] = [], indices: number[] = [];
  const w = 64, h = 60;
  for (let col = 0; col <= w; col++) {
    const u = (col / w) * 2 - 1;
    const path = new THREE.CatmullRomCurve3(rows.map(c => c.getPoint(Math.abs(u))), false, 'catmullrom');
    for (let row = 0; row <= h; row++) {
      const v = row / h;
      const p = path.getPoint(v);
      p.x *= Math.sign(u);
      // Three overlapping folds, pressed flat underneath the side binding.
      const pleat = v + u * u * 0.042;
      for (const fold of [0.27, 0.47, 0.67]) {
        const d = pleat - fold;
        const ridge = Math.exp(-((d / (d > 0 ? 0.018 : 0.079)) ** 2));
        p.z += 2.7 * ridge * (1 - Math.abs(u) ** 3);
      }
      vertices.push(p.x, p.y, p.z);
      if (col && row) {
        const i = col * (h + 1) + row;
        indices.push(i - h - 2, i - h - 1, i, i - h - 2, i, i - 1);
      }
    }
  }
  const cloth = new THREE.BufferGeometry();
  cloth.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  cloth.setIndex(indices);
  cloth.computeVertexNormals();
  add(cloth, fabric);
  const point = (col: number, row: number) => new THREE.Vector3().fromBufferAttribute(cloth.attributes.position, col * (h + 1) + row);
  for (const row of [0, 3, h - 3, h]) {
    seam(Array.from({ length: w + 1 }, (_, i) => point(i, row)), row === 0 || row === h ? 0.7 : 0.3);
  }
  for (const side of [-1, 1]) {
    const edge = side === -1 ? 0 : w;
    seam(Array.from({ length: h + 1 }, (_, i) => point(edge, i)), 0.94);
    const loop = [[66,1389,70], [71,1395,55], [69,1390,31], [63,1364,25],
      [67,1348,42], [62,1347,60]].map(([x, y, z]) => new THREE.Vector3(side * x, y, z));
    seam([point(edge, 2), ...loop, point(edge, h - 2)], 1.15);
  }
  return mask;
}
