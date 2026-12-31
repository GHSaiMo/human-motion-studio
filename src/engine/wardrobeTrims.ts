import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { devilTrims } from './devilTrims';
import type { OutfitPreset } from '../config/presets';
import { cheerTrims, policeTrims } from './uniformTrims';

type V = [number, number, number];
type Style = OutfitPreset['bodysuit'];
export type Mount = (joint: string, at: V) => THREE.Group;
const { sin, cos, PI } = Math;

function place(parent: THREE.Object3D, geometry: THREE.BufferGeometry, material: THREE.Material, at: V) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...at);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function brass() {
  return new THREE.MeshStandardMaterial({ color: '#f2b958', metalness: .73, roughness: .25 });
}

// A double-sided satin ribbon. Fold each loop back towards the knot,
// using the ribbon's transverse curvature to catch the softbox.
function ribbon(anchor: THREE.Group, color: string) {
  const group = new THREE.Group();
  anchor.add(group);
  const cloth = new THREE.MeshPhysicalMaterial({
    color, roughness: .41, sheen: .55, sheenColor: '#ee9295', side: THREE.DoubleSide,
  });
  const panel = new THREE.PlaneGeometry(1, 1, 36, 12);
  for (const side of [-1, 1]) {
    for (const loop of [true, false]) {
      const geometry = panel.clone();
      const { uv, position } = geometry.attributes;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i), v = 2 * uv.getY(i) - 1;
        const t = sin(PI * u);
        const x = loop ? 2 + (24 - 1.4 * v * v) * t : 2 + 14 * u + (4 + 2 * u) * v;
        const y = loop ? 4.2 * t + (4 + 6.8 * t) * v : -(37 + 4 * side) * u - 5 * v * u;
        const z = loop ? 7 + 5.3 * cos(PI * u) + 2 * cos(4 * v + u) : 4 + 3 * sin(4 * u + v) - 4 * u;
        position.setXYZ(i, side * x, y, z);
      }
      geometry.computeVertexNormals();
      place(group, geometry, cloth, [0, 0, 0]);
    }
  }
  place(group, new RoundedBoxGeometry(10, 13, 13, 4, 4), cloth, [0, 0, 8]);
  const pearl = new THREE.MeshPhysicalMaterial({ color: '#fff0db', roughness: .24, clearcoat: .55 });
  place(group, new THREE.SphereGeometry(3.3, 16, 12), pearl, [0, 0, 15]);
  return group;
}

// A gathered wrist frill, made from the same satin as the apron bow.
function parisTrims(mount: Mount, body: THREE.SkinnedMesh) {
  const pink = '#e8afbf';
  const bow = ribbon(mount('Hips', [0, 861, -52]), pink);
  bow.rotation.set(.47, PI, 0);
  bow.scale.set(3.55, 2.64, 1.72);
  const tie = ribbon(mount('Spine2', [0, 1251, 63]), pink);
  tie.rotation.x = -.38;
  tie.scale.set(1.27, .90, .97);

  const frill = new THREE.PlaneGeometry(1, 1, 120, 14);
  const { position, uv } = frill.attributes;
  const tint = [];
  for (let i = 0; i < position.count; i++) {
    const a = uv.getX(i) * 2 * PI, h = uv.getY(i);
    const band = h >= .36 && h < .72;
    const flounce = Math.max(0, Math.abs(2 * h - 1) - .29);
    const r = 27 + (14 + 4.8 * cos(a * 15)) * flounce;
    position.setXYZ(i, .86 * r * cos(a), 37 * h + 3.6 * sin(a * 15) * flounce, r * sin(a));
    tint.push(...(band ? [.80,.396,.49] : [1,.964,.949]));
  }
  frill.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  frill.computeVertexNormals();
  const silk = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .59, side: THREE.DoubleSide });
  const { bones, boneInverses } = body.skeleton;
  const bind = body.bindMatrix.clone().invert();
  const point = (i: number) => new THREE.Vector3().applyMatrix4(boneInverses[i].clone().invert())
    .applyMatrix4(bind).multiplyScalar(1000);
  for (const side of ['Left', 'Right']) {
    const arm = bones.findIndex(b => b.name.endsWith(side + 'ForeArm'));
    const wrist = bones.findIndex(b => b.name.endsWith(side + 'Hand'));
    if (arm < 0 || wrist < 0) continue;
    const origin = point(wrist);
    const sleeve = place(mount(side + 'ForeArm', [origin.x,origin.y,origin.z]), frill, silk, [0, 0, 0]);
    const y = point(arm).sub(origin).normalize();
    const x = new THREE.Vector3(y.y, -y.x, 0).normalize();
    sleeve.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, x.clone().cross(y)));
  }
}

function pendant(mount: Mount) {
  const group = mount('Spine2', [0, 1200, 91]);
  const gold = brass();
  // Follow the slope of the upper chest from bail to stone.
  group.rotation.x = -.70;
  place(group, new THREE.TorusGeometry(4.5, 1.55, 8, 24), gold, [0, 0, 0]);
  const bezel = place(group, new THREE.TorusGeometry(10.2, 2.2, 10, 36), gold, [0, -17.6, 0]);
  bezel.scale.y = 1.35;
  const ruby = new THREE.MeshPhysicalMaterial({
    color: '#b30526', roughness: .13, clearcoat: .9, flatShading: true, metalness: .2,
  });
  const stone = place(group, new THREE.IcosahedronGeometry(10, 1), ruby, [0, -17.5, 0]);
  stone.scale.set(1, 1.38, .8);
  place(group, new THREE.SphereGeometry(3, 12, 10), gold, [0, -34, 0]);
}

function feline(mount: Mount) {
  const gold = brass();
  const collar = mount('Spine2', [0, 1248, 65]);
  const loop = place(collar, new THREE.TorusGeometry(7, 1.7, 8, 28), gold, [0, 0, 1.5]);
  loop.rotation.x = -.4;
  const orb = place(collar, new THREE.SphereGeometry(13, 32, 18), gold, [0, -17, 11]);
  const ring = place(orb, new THREE.TorusGeometry(12.7, 1.2, 8, 36), gold, [0, 0, 0]);
  ring.rotation.x = PI * .5;
  place(orb, new THREE.SphereGeometry(2.2, 12, 8), new THREE.MeshStandardMaterial({color:'#332019'}), [0,-5,11.5]);

  // Sweep a tapered tail through the space behind the hands and heels.
  const pivot = mount('Hips', [0, 815, -50]);
  const points: V[] = [[0,0,0], [-24,-24,-76], [-55,-100,-122], [-91,-213,-164],
    [-158,-289,-178], [-241,-288,-183], [-302,-222,-170], [-307,-133,-144],
    [-287,-57,-141], [-304,-18,-145], [-335,-12,-152]];
  const path = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const tail = new THREE.TubeGeometry(path, 108, 1, 20);
  const { position, normal, uv } = tail.attributes;
  for (let i = 0; i < position.count; i++) {
    const t = uv.getX(i);
    const p = path.getPointAt(t);
    const r = (14 - 3.5 * t + 1.8 * sin(PI * t)) * Math.sqrt(1 - THREE.MathUtils.smoothstep(t, .982, 1));
    position.setXYZ(i, p.x + r * normal.getX(i), p.y + r * normal.getY(i), p.z + r * normal.getZ(i));
  }
  tail.computeVertexNormals();
  const velvet = new THREE.MeshPhysicalMaterial({
    color: '#16121e', roughness: .5, sheen: .52, sheenColor: '#584859',
  });
  place(pivot, tail, velvet, [0,0,0]);
  return pivot;
}

function utilityPouch(mount: Mount) {
  const nylon = new THREE.MeshStandardMaterial({ color: '#25292e', roughness: .62 });
  const trim = new THREE.MeshStandardMaterial({ color: '#101214', roughness: .43 });
  const steel = new THREE.MeshStandardMaterial({ color: '#87919e', roughness: .32, metalness: .68 });
  const pouch = mount('LeftUpLeg', [164, 531, 64]);
  pouch.rotation.set(.02, .90, -.14);
  place(pouch, new RoundedBoxGeometry(80, 112, 26, 3, 8), trim, [0, 0, 0]);
  place(pouch, new RoundedBoxGeometry(75, 103, 27, 3, 7), nylon, [0, -1, 7]);
  place(pouch, new RoundedBoxGeometry(79, 43, 16, 3, 6), trim, [0, 30, 17]);
  place(pouch, new RoundedBoxGeometry(17, 59, 7, 2, 2), trim, [0, -6, 23]);
  place(pouch, new RoundedBoxGeometry(24, 19, 5, 2, 2), steel, [0, 1, 28]);
  place(pouch, new RoundedBoxGeometry(17, 12, 5, 2, 1), trim, [0, 1, 30]);
  for (const x of [-28, 28]) place(pouch, new THREE.SphereGeometry(2.3, 10, 8), steel, [x, 20, 25]);

  const belt = mount('Hips', [-81, 885, 83]);
  belt.rotation.set(-.17, -.62, .06);
  for (const x of [-15, 15]) {
    place(belt, new RoundedBoxGeometry(28, 67, 24, 2, 5), nylon, [x, 0, 0]);
    place(belt, new RoundedBoxGeometry(29, 26, 16, 2, 3), trim, [x, 16, 9]);
    place(belt, new THREE.SphereGeometry(2.6, 10, 8), steel, [x, 11, 17]);
  }
}

// Build once per look. Inverse bind matrices keep accessories on their
// joints even if the first fitting happens while running or crouching.
export function prepareWardrobeTrims(root: THREE.Object3D) {
  const body = root.getObjectByName('StudioFemaleBodyMesh') as THREE.SkinnedMesh | undefined;
  const cache = new Map<Style, THREE.Group[]>();
  let active: THREE.Group[] = [];
  let tail: THREE.Group | undefined;
  let flutter: ReturnType<typeof devilTrims> | undefined;
  function select(style: Style) {
    if (!body?.isSkinnedMesh) return;
    for (const item of active) item.visible = false;
    const saved = cache.get(style);
    if (saved) {
      active = saved;
      for (const item of active) item.visible = true;
      return;
    }
    active = [];
    const { bones, boneInverses } = body.skeleton;
    const mount: Mount = (joint, at) => {
      const i = bones.findIndex(b => b.name.endsWith(joint));
      const anchor = new THREE.Group();
      if (i < 0) return anchor;
      anchor.name = 'Trim_' + style + '_' + joint;
      anchor.matrixAutoUpdate = false;
      anchor.matrix.copy(boneInverses[i]).multiply(body.bindMatrix)
        .scale(new THREE.Vector3(.001, .001, .001)).multiply(new THREE.Matrix4().makeTranslation(...at));
      bones[i].add(anchor);
      active.push(anchor);
      return anchor;
    };
    if (style === 'slip') ribbon(mount('Spine2', [0, 1117, 157]), '#922239');
    if (style === 'french-maid') parisTrims(mount, body);
    if (style === 'queen') pendant(mount);
    if (style === 'feline') tail = feline(mount);
    if (style === 'cheer') cheerTrims(mount, body);
    if (style === 'police') policeTrims(mount, body);
    if (style === 'devil') flutter = devilTrims(mount);
    if (style === 'agent') utilityPouch(mount);
    cache.set(style, active);
  }
  function animate(t: number, freeHands: boolean) {
    if (cache.get('cheer') === active) {
      for (const mount of active) {
        if (mount.name.endsWith('Hand')) mount.visible = !freeHands;
      }
    }
    flutter?.(t);
    if (!tail?.visible) return;
    const curl = tail.children[0];
    curl.rotation.y = .095 * sin(3.15 * t);
    curl.rotation.z = .055 * cos(3.15 * t + .8);
  }
  return { select, animate };
}
