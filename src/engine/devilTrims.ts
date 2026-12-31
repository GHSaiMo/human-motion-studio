import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Mount } from './wardrobeTrims';

type Point = [number, number, number];
const { PI, sin, cos } = Math;
const vector = (p: Point) => new THREE.Vector3(...p);

function add(parent: THREE.Object3D, shape: THREE.BufferGeometry, fabric: THREE.Material) {
  const mesh = new THREE.Mesh(shape, fabric);
  mesh.castShadow = mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

// Let the ribs run all the way to the tips, tapering along the arc length.
function taper(path: THREE.Curve<THREE.Vector3>, start: number, end: number, steps = 32) {
  const tube = new THREE.TubeGeometry(path, steps, 1, 12);
  const { position, normal, uv } = tube.attributes;
  const p = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    const t = uv.getX(i);
    path.getPointAt(t, p).addScaledVector(n.fromBufferAttribute(normal, i), start + (end - start) * t);
    position.setXYZ(i, p.x, p.y, p.z);
  }
  tube.computeVertexNormals();
  return tube;
}

function wing(onyx: THREE.Material, gold: THREE.Material) {
  const group = new THREE.Group();
  const wrist = vector([159, 242, -186]);
  const finger = (a: Point, b: Point, tip: Point) =>
    new THREE.CubicBezierCurve3(wrist, vector(a), vector(b), vector(tip));
  const ribs = [
    finger([267,249,-230], [337,163,-230], [366,58,-195]),
    finger([234,199,-261], [284,100,-265], [296,-22,-247]),
    finger([194,173,-240], [206,70,-247], [199,-60,-218]),
    finger([147,148,-194], [114,49,-217], [89,-63,-185]),
    finger([71,194,-182], [53,57,-102], [0,0,0]),
  ];
  const claw = finger([162,265,-186], [176,285,-177], [195,289,-158]);
  const frame: THREE.BufferGeometry[] = ribs.map((r, i) =>
    taper(r, i === 0 ? 10 : 6, i === ribs.length - 1 ? 15 : .45));
  frame.push(taper(claw, 10, .3), new THREE.SphereGeometry(10.5, 20, 12).translate(...wrist.toArray()));
  add(group, mergeGeometries(frame), onyx);

  // Loft the satin between adjacent fingers. Pull the hem back towards the
  // wrist to scallop it, and billow the centre of each panel out of plane.
  const panels: THREE.BufferGeometry[] = [];
  const red = new THREE.Color('#bc1139'), dark = new THREE.Color('#380a20');
  for (let k = 0; k < ribs.length - 1; k++) {
    const panel = new THREE.PlaneGeometry(1, 1, 22, 28);
    const { position, uv } = panel.attributes;
    const tint: number[] = [];
    for (let i = 0; i < position.count; i++) {
      const u = uv.getX(i), v = uv.getY(i);
      const arch = 4 * u * (1 - u);
      const t = v - arch * .215 * v ** 4;
      const p = ribs[k].getPoint(t).lerp(ribs[k + 1].getPoint(t), u);
      p.z -= 15 * arch * sin(PI * v);
      position.setXYZ(i, p.x, p.y, p.z);
      const light = (.26 + .74 * arch) * sin(PI * v * .82);
      tint.push(...dark.clone().lerp(red, light).toArray());
    }
    panel.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    panel.computeVertexNormals();
    panels.push(panel);
  }
  add(group, mergeGeometries(panels), new THREE.MeshPhysicalMaterial({
    vertexColors: true, side: THREE.DoubleSide, roughness: .56, sheen: .41, sheenColor: '#cb3147',
  }));
  const rings = [.21, .31].map(t => {
    const ring = new THREE.TorusGeometry(10 - 9.7 * t, 1.55, 8, 22);
    ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(vector([0,0,1]), claw.getTangentAt(t)));
    return ring.translate(...claw.getPointAt(t).toArray());
  });
  add(group, mergeGeometries(rings), gold);
  return group;
}

function spade(onyx: THREE.Material, ruby: THREE.Material) {
  const heart = new THREE.Shape();
  heart.moveTo(0, 0);
  heart.bezierCurveTo(19, -23, 49, -9, 35, 18);
  heart.bezierCurveTo(28, 31, 8, 44, 0, 69);
  heart.bezierCurveTo(-8, 44, -28, 31, -35, 18);
  heart.bezierCurveTo(-49, -9, -19, -23, 0, 0);
  const shape = new THREE.ExtrudeGeometry(heart, {
    depth: 4, bevelThickness: 3, bevelSize: 2.5, bevelSegments: 4,
  }).translate(0, 0, -2);
  const tip = new THREE.Mesh(shape, onyx);
  tip.castShadow = true;
  const inlay = add(tip, shape, ruby);
  inlay.scale.set(.82, .78, 1.21);
  inlay.position.y = 4;
  return tip;
}

export function devilTrims(mount: Mount): (t: number) => void {
  const onyx = new THREE.MeshStandardMaterial({ color: '#201522', roughness: .38, metalness: .16 });
  const gold = new THREE.MeshStandardMaterial({ color: '#f8c676', roughness: .26, metalness: .71 });
  const ruby = new THREE.MeshPhysicalMaterial({ color: '#bc0428', clearcoat: .89, roughness: .27, metalness: .15 });
  const pendant = new THREE.Group();
  mount('Spine2', [0, 1246, 66]).add(pendant);
  pendant.rotation.x = -.59;
  add(pendant, new THREE.TorusGeometry(6, 1.7, 8, 28), gold);
  const setting = add(pendant, new THREE.TorusGeometry(9.5, 1.9, 8, 32), gold);
  setting.position.y = -17;
  setting.scale.y = 1.24;
  const jewel = add(pendant, new THREE.IcosahedronGeometry(9.5, 1), ruby);
  jewel.scale.set(1, 1.24, .68);
  jewel.position.set(0, -17, 1);

  const right = wing(onyx, gold), left = right.clone();
  left.scale.x = -1;
  mount('Spine2', [36, 1062, -29]).add(right);
  mount('Spine2', [-36, 1062, -29]).add(left);

  // Bridge the two hinges with a curved leather tab and matching gold setting.
  const clasp = mount('Spine2', [0, 1063, -31]);
  const arch = new THREE.QuadraticBezierCurve3(vector([-49,8,-8]), vector([0,-12,0]), vector([49,8,-8]));
  add(clasp, new THREE.TubeGeometry(arch, 26, 14, 18), onyx);
  add(clasp, new THREE.TorusGeometry(12, 2.5, 10, 28), gold).position.z = -16;
  const claspStone = add(clasp, new THREE.IcosahedronGeometry(11, 1), ruby);
  claspStone.position.z = -17;
  claspStone.scale.z = .63;

  // Curl out to one side before turning down to clear raised heels in a run.
  const hips = mount('Hips', [0, 815, -44]);
  const tail = new THREE.Group();
  hips.add(tail);
  const points: Point[] = [[0,0,0], [15,-21,-121], [69,-110,-214], [160,-238,-321],
    [245,-328,-364], [355,-242,-393], [343,-110,-325], [333,-52,-273], [356,-11,-251]];
  const path = new THREE.CatmullRomCurve3(points.map(vector));
  add(tail, taper(path, 10, 5.5, 96), onyx);
  const socket = add(hips, new THREE.TorusGeometry(13.5, 3.7, 10, 32), gold);
  socket.position.z = -13;
  socket.rotation.x = -.36;
  const tip = spade(onyx, ruby);
  tail.add(tip);
  path.getPoint(1, tip.position);
  tip.quaternion.setFromUnitVectors(vector([0,1,0]), path.getTangent(1));
  tip.rotateY(.46);
  add(tip, new THREE.CylinderGeometry(7, 7, 10, 20), gold).position.y = -8;

  return t => {
    if (!hips.visible) return;
    const sweep = .09 * sin(3.5 * t), lift = .032 * cos(3.5 * t);
    right.rotation.set(0, sweep, lift);
    left.rotation.set(0, -sweep, -lift);
    tail.rotation.y = .105 * sin(2.7 * t);
    tail.rotation.z = .064 * cos(2.7 * t + .3);
    pendant.rotation.z = .063 * sin(4.5 * t);
  };
}
