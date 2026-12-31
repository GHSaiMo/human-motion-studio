import * as THREE from 'three';

// Millimetres in a frame running from the wrist up the forearm. The folded
// outer band flares at the wrist. The narrow inner layer peeks out at the top.
function frenchCuff() {
  const cuff = new THREE.Group();
  const profile = [
    [21.7, 4], [22.2, 2.4], [24.4, 2], [26.6, 2.4], [27.3, 3.7],
    [27.3, 5], [26.9, 8], [26.1, 23], [26.9, 43], [27.3, 48],
    [27.1, 49.5], [26.3, 50], [25.4, 49], [25.4, 54], [25, 54.6],
    [23.3, 54.6], [22.9, 54], [21.7, 4],
  ];
  const cloth = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 64, Math.PI);
  const {position} = cloth.attributes;
  const tint: number[] = [];
  const closure = 1.04;
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i), y = position.getY(i), z = position.getZ(i);
    const angle = Math.atan2(x, z) - closure;
    const vent = Math.exp(-angle * angle * 54);
    const edge = THREE.MathUtils.smoothstep(y, 34, 50);
    const fold = 1 + vent * .045;
    position.setXYZ(i, .86 * x * fold + .6, y - 6 * vent * edge, z * fold - 1.5 - y * .02);
    const shade = (y > 50 ? .79 : 1) - .29 * vent ** 6;
    tint.push(shade, shade, shade);
  }
  cloth.computeVertexNormals();
  cloth.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  const satin = new THREE.MeshPhysicalMaterial({
    color: '#fffefa', roughness: .49, sheen: .45, sheenColor: '#efe9f7', vertexColors: true,
  });
  const sleeve = new THREE.Mesh(cloth, satin);
  sleeve.castShadow = sleeve.receiveShadow = true;
  cuff.add(sleeve);
  const mount = new THREE.Mesh(new THREE.CylinderGeometry(6.8, 7.4, 3.9, 32),
    new THREE.MeshStandardMaterial({color: '#dbaf68', metalness: .84, roughness: .28}));
  mount.position.set(21.3, 25, 12);
  mount.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(.9, 0, .435).normalize());
  const onyx = new THREE.Mesh(new THREE.SphereGeometry(5.6, 24, 14),
    new THREE.MeshPhysicalMaterial({color: '#15141a', roughness: .25, clearcoat: .8}));
  onyx.scale.y = .44;
  onyx.position.y = 1.7;
  mount.add(onyx);
  cuff.add(mount);
  return cuff;
}

// The opaque centre carries the shadows. Radial tufts share its irregular
// surface and taper to individual strands, including at the silhouette.
function pomPom() {
  const radius = ({x, y, z}: THREE.Vector3) =>
    39 + 1.6 * Math.sin(9 * y + 5 * x) * Math.cos(7 * z - 3 * x) + .8 * Math.cos(16 * z + 12 * y);
  const material = new THREE.MeshStandardMaterial({color: '#eee9e5', roughness: 1});
  const core = new THREE.IcosahedronGeometry(1, 7);
  const {position} = core.attributes;
  const n = new THREE.Vector3(), tangent = new THREE.Vector3(), sweep = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    n.fromBufferAttribute(position, i);
    n.multiplyScalar(radius(n));
    position.setXYZ(i, n.x, n.y, n.z);
  }
  const puff = new THREE.Mesh(core, material);
  puff.name = 'Bunny_Tail';
  puff.castShadow = puff.receiveShadow = true;
  const vertices: number[] = [], normals: number[] = [], tint: number[] = [];
  const p = new THREE.Vector3(), tip = new THREE.Vector3(), right = new THREE.Vector3();
  const count = 6400;
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996323;
    const y = 1 - 2 * (i + .5) / count;
    const width = Math.sqrt(1 - y * y);
    n.set(width * Math.sin(angle), y, width * Math.cos(angle));
    tangent.set(Math.sin(i * 73), Math.cos(i * 31), Math.sin(i * 17)).cross(n).normalize();
    const r = radius(n);
    const length = 3.6 + 2.1 * Math.sin(37 * i);
    p.copy(n).multiplyScalar(r - 1.2);
    sweep.crossVectors(n, tangent);
    tip.copy(n).multiplyScalar(r + length).addScaledVector(sweep, 3 + Math.cos(13 * i));
    tip.y -= 1.2;
    right.copy(p).addScaledVector(tangent, 2.1);
    vertices.push(p.x, p.y, p.z, right.x, right.y, right.z, tip.x, tip.y, tip.z);
    const shade = .77 + .16 * Math.cos(23 * i);
    tint.push(shade, shade, shade, shade, shade, shade, 1, 1, 1);
    n.addScaledVector(sweep, .27).normalize();
    for (let k = 0; k < 3; k++) normals.push(n.x, n.y, n.z);
  }
  const pile = new THREE.BufferGeometry();
  pile.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  pile.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  pile.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  puff.add(new THREE.Mesh(pile, new THREE.MeshStandardMaterial({vertexColors: true, roughness: 1})));
  return puff;
}

export function prepareBunnyTrim(root: THREE.Object3D): (enabled: boolean) => void {
  const body = root.getObjectByName('StudioFemaleBodyMesh') as THREE.SkinnedMesh | undefined;
  if (!body?.isSkinnedMesh) return () => {};
  const {bindMatrix} = body;
  const worldToBind = bindMatrix.clone().invert();
  const {bones, boneInverses} = body.skeleton;
  const joint = (name: string) => bones.findIndex(b => b.name.endsWith(name));
  const attached: THREE.Object3D[] = [];
  // Use the original inverse binds so even a mid-stride outfit switch puts
  // the trim in the same local frame. No per-frame fitting is required.
  function bind(index: number, item: THREE.Object3D, frame: THREE.Matrix4) {
    item.matrixAutoUpdate = false;
    item.matrix.copy(boneInverses[index]).multiply(bindMatrix)
      .scale(new THREE.Vector3(.001, .001, .001)).multiply(frame);
    bones[index].add(item);
    attached.push(item);
  }
  const hips = joint('Hips');
  if (hips >= 0) bind(hips, pomPom(), new THREE.Matrix4().makeTranslation(0, 840, -71));
  const cuff = frenchCuff();
  const point = (index: number) => new THREE.Vector3()
    .applyMatrix4(boneInverses[index].clone().invert()).applyMatrix4(worldToBind).multiplyScalar(1000);
  for (const side of ['Left', 'Right']) {
    const arm = joint(side + 'ForeArm'), wrist = joint(side + 'Hand');
    if (arm < 0 || wrist < 0) continue;
    const origin = point(wrist);
    const y = point(arm).sub(origin).normalize();
    const x = new THREE.Vector3(y.y, -y.x, 0).normalize();
    const z = x.clone().cross(y);
    if (side === 'Right') x.negate();
    const sleeve = cuff.clone();
    sleeve.name = 'Bunny_Cuff_' + side;
    bind(arm, sleeve, new THREE.Matrix4().makeBasis(x, y, z).setPosition(origin));
  }
  return enabled => attached.forEach(m => { m.visible = enabled; });
}
