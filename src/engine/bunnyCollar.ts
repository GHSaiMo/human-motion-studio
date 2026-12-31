import * as THREE from 'three';

type Point = [number, number, number];

// Matching rails in Muse's bind pose, in mm, from the throat to the nape.
// The turned collar fans out over the collar stand and ends in two points.
const rail = (points: Point[]) => new THREE.CatmullRomCurve3(
  points.map(p => new THREE.Vector3(...p)), false, 'catmullrom',
);
const roll = rail([
  [0,1266,70], [14,1268,68], [27,1271,62], [38,1275,52], [46,1280,35],
  [49,1285,12], [40,1289,-7], [20,1292,-13], [0,1293,-16],
]);
const stand = rail([
  [0,1236,67], [15,1236,67], [29,1239,63], [45,1247,51], [56,1259,33],
  [64,1271,9], [55,1272,-18], [27,1272,-31], [0,1272,-33],
]);
const points = rail([
  [43,1198,99], [54,1210,88], [62,1225,74], [74,1240,52], [77,1254,34],
  [75,1267,6], [60,1267,-22], [33,1266,-34], [0,1266,-38],
]);

export function prepareBunnyCollar(root: THREE.Object3D): (enabled: boolean) => void {
  const body = root.getObjectByName('StudioFemaleBodyMesh') as THREE.SkinnedMesh | undefined;
  if (!body?.isSkinnedMesh) return () => {};
  const bones = ['Spine2', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'RightArm']
    .map(name => body.skeleton.bones.findIndex(b => b.name.endsWith(name)));
  if (bones.includes(-1)) return () => {};
  const [chest, neck, head, left, right, leftArm, rightArm] = bones;

  const positions: number[] = [], joints: number[] = [], weights: number[] = [], indices: number[] = [];
  const { sin, cos, PI } = Math;
  const { smoothstep } = THREE.MathUtils;
  let bow = false;

  function panel(cols: number, rows: number, point: (u: number, v: number) => Point, capped = false) {
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const [x, y, z] = point(i / cols, j / rows);
        // The roll follows the head and the points lift with the arms.
        // These influences don't overlap, so they can share one skin slot.
        const span = bow ? 0 : .57 * smoothstep(Math.abs(x), 31, 66) * (1 - .2 * smoothstep(z, 33, 86));
        const lift = bow ? 0 : smoothstep(1260 - y, 0, 28) * smoothstep(z, 0, 35);
        const arm = .1 * lift * smoothstep(Math.abs(x), 32, 70);
        const shoulder = span * (1 - .2 * lift) - .6 * arm;
        const upper = bow ? 0 : .27 * smoothstep(y, 1262, 1296);
        const neckWeight = bow ? .08 : (.08 + .43 * smoothstep(y, 1235, 1274)) * (1 - span);
        const k = positions.length / 3;
        positions.push(x * .001, y * .001, z * .001);
        joints.push(chest, neck, arm ? (x > 0 ? leftArm : rightArm) : head, x > 0 ? left : right);
        weights.push(1 - neckWeight - upper - arm - shoulder, neckWeight, upper + arm, shoulder);
        if (!i || !j) continue;
        if (!capped || i < cols) indices.push(k - cols - 2, k - cols - 1, k);
        if (!capped || i > 1) indices.push(k - cols - 2, k, k - 1);
      }
    }
  }

  for (const sign of [-1, 1]) {
    for (const edge of [stand, points]) {
      panel(52, 12, (u, t) => {
        const v = 1 - (1 - t) ** 1.6;
        const p = roll.getPoint(u).lerp(edge.getPoint(u), v);
        const hem = .35 * Math.exp(-(((v - .945) / .025) ** 2)) - .4 * smoothstep(v, .972, 1);
        const turn = edge === points ? 3.2 * sin(PI * v) + hem : .8 * sin(PI * v);
        return [sign * (p.x + turn * sin(PI * u)), p.y, p.z + turn * cos(PI * u)];
      });
    }
  }
  const white = indices.length;
  bow = true;
  // Twice back on itself, cinched at the centre, with narrow ridges along
  // each fan. The reverse side of each loop is visible from above and below.
  for (const sign of [-1, 1]) {
    panel(42, 22, (u, t) => {
      const v = 2 * t - 1;
      const f = sin(PI * u);
      const x = 4 + (55 - v * v * 3 + v * 1.8) * f;
      const y = 1240 + (6.2 + 15.5 * f) * v + (1.8 + sign * .6) * f;
      const ridge = (3.5 - 2 * f) * cos(6.6 * v + .5 * f);
      const z = 97 - .32 * (y - 1240) + (3 + 12 * f) * cos(PI * u) + ridge;
      return [sign * x, y, z];
    });
  }
  // Rounded satin keeper closed around the neck band.
  panel(28, 32, (u, v) => {
    const a = PI * (2 * v - 1);
    const x = (2 * u - 1) * 11;
    const taper = 1 - smoothstep(Math.abs(x), 9, 11);
    const h = (12.5 - .009 * x * x) * sin(a) * taper;
    const z = (cos(a) * (cos(a) > 0 ? 16 : 34) - .013 * x * x) * taper;
    return [x, 1240 + h, 97 + z - .32 * h];
  }, true);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setIndex(indices);
  geometry.addGroup(0, white, 0);
  geometry.addGroup(white, indices.length - white, 1);
  geometry.computeVertexNormals();
  const cotton = new THREE.MeshStandardMaterial({
    color: '#fcfbf7', roughness: .78, side: THREE.DoubleSide,
  });
  const satin = new THREE.MeshPhysicalMaterial({
    color: '#18161e', roughness: .45, specularIntensity: .58,
    sheen: .6, sheenColor: '#595467', sheenRoughness: .5, side: THREE.DoubleSide,
  });
  const collar = new THREE.SkinnedMesh(geometry, [cotton, satin]);
  collar.name = 'Bunny_Collar';
  collar.visible = false;
  collar.frustumCulled = false;
  collar.castShadow = collar.receiveShadow = true;
  collar.bind(body.skeleton, body.bindMatrix);
  body.add(collar);
  return enabled => { collar.visible = enabled; };
}
