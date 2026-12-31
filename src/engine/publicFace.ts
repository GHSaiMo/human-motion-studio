import * as THREE from 'three';
import { refineSkin } from './refineSkin';

// Bind-space millimetres for the MPFB mesh. Positive Z faces the camera.
const eye = { x: 29.7, y: 1396.1, z: 111.1, rx: 16.1, ry: 13.7, rz: 12.15 };
const { smoothstep: smooth, lerp } = THREE.MathUtils;
const falloff = (x: number, start: number, end: number) => 1 - smooth(Math.abs(x), start, end);
const bell = (n: number) => Math.exp(-n * n);

// Ordered vertices on the positive-X lid rims of the public rig.
// The other half of this rig is mirrored exactly across the sagittal plane.
const upperRim = [5571, 5529, 5526, 5523, 5470, 5469, 5475, 5478, 5481, 5484, 5487];
const lowerRim = [10683, 10678, 10679, 10680, 10696, 10685, 10686, 10688, 10690, 10691, 10692, 10684, 10697, 10693];

function sculpt(x: number, y: number, z: number, out: THREE.Vector3) {
  const side = Math.sign(x);
  const a = Math.abs(x);
  const v = y - eye.y;
  const front = smooth(z, 38, 89);
  // Lift the back of the jaw gradually from the chin to the throat.
  // A single horizontal cut under the chin makes a shelf in profile.
  const throat = bell((v + 101) / 24) * bell((z - 68) / 39);
  const neck = smooth(-v, 76, 106) * falloff(v + 121, 9, 48);
  y += 17.4 * throat;
  y -= 1.9 * bell((v + 98) / 8) * bell((z - 108) / 16) * bell(a / 20);
  y += 0.5 * bell((v + 98) / 9) * bell((z - 95) / 11);
  y -= 0.75 * bell((v + 98) / 12) * bell((z - 76) / 11);
  z -= 5.8 * neck * smooth(z, 21, 68);
  x *= 1 - 0.074 * neck;
  const jaw = front * smooth(-v, 18, 91) * smooth(v, -115, -97);
  x -= x * jaw * (0.076 * smooth(a, 14, 40) + 0.095 * smooth(-v, 58, 96));
  y += jaw * 3.1 * smooth(a, 8, 44);
  const chin = smooth(z, 82, 118) * bell(a / 26);
  z -= chin * (1.45 * bell((v + 78) / 5.0) - 0.5 * bell((v + 84) / 7.1) + 2.35 * bell((v + 94) / 8.8));
  const cheek = bell((a - 32) / 21) * bell((v + 26) / 16) * front;
  z += 2.45 * cheek;

  // Open the sockets around the original eye centres, blending to the temples.
  const u = a - 27.59;
  const orbit = falloff(u, 10.8, 26) * falloff(v, 5, 19) * smooth(z, 91, 114);
  x += side * (eye.x - 27.59 + 0.34 * u) * orbit;
  const lowerArch = smooth(-v, 1, 3.8) * smooth(Math.abs(u), 1, 10);
  y += (0.28 * v - 0.6 + 0.042 * u + 1.75 * lowerArch) * orbit;
  z -= 2.35 * orbit + 1.7 * bell((v - 12) / 8) * bell(u / 19) * front;

  // Narrow the alae and soften the transition from bridge to tip.
  const nose = front * falloff(v + 33, 8, 23) * falloff(a, 11, 23);
  x -= x * 0.158 * nose;
  const bridge = bell(a / 13) * front;
  z += bridge * (0.72 * bell((v - 26) / 13) - 2.4 * bell((v + 1.5) / 11)
               - 1.9 * bell((v + 25) / 9) - 2.4 * bell((v + 43) / 8.4));
  y += nose * (0.88 + 1.15 * bell((v + 35) / 8.5) * bell(a / 8) - 0.6 * smooth(a, 2, 11));

  // Raise the commissures as a curve, with a gentler displacement in the cheeks.
  const lip = falloff(v + 62.7, 5, 19) * falloff(a, 18, 35) * smooth(z, 97, 122);
  x += side * 0.176 * a * lip;
  y += lip * ((3.9 + 0.6 * side) * smooth(a, 4, 20) - 0.16 * (v + 62.7));
  z -= front * bell(a / 18) * (4.75 * bell((v + 54.5) / 8.9) + 1.85 * bell((v + 70) / 6.4));
  return out.set(x, y, z);
}

// Fold each lid over the ellipsoidal globe. The same target drives the
// lash roots, and the open pose supplies the skin's texture coordinates.
function closeLid(p: THREE.Vector3, out: THREE.Vector3) {
  const u = Math.abs(p.x) - eye.x;
  const v = p.y - eye.y;
  const weight = falloff(u, 15, 20) * falloff(v, 7, 19) * smooth(p.z, 108, 118);
  out.copy(p);
  if (weight === 0) return out;
  const edge = -2.45 + 0.11 * u + 0.009 * u * u;
  const top = 4.1 + 0.11 * u - 0.023 * u * u;
  const bottom = -5.1 + 0.11 * u + 0.018 * u * u;
  const upper = v > (top + bottom) * 0.5;
  const to = upper ? edge + Math.max(0, v - top - 1.4) * 1.32 : edge + Math.min(0, v - bottom + 1.4);
  const y = lerp(v, to, weight);
  const surface = eye.z + eye.rz * Math.sqrt(Math.max(0, 1 - (u / eye.rx) ** 2 - (y / eye.ry) ** 2));
  out.y = eye.y + y;
  out.z += weight * Math.max(0, surface + 0.65 - p.z);
  return out;
}

// A UV seam runs below the jaw. After sculpting, keep the distinct UVs
// but average the incident normals so the light wraps smoothly across it.
function contourNormals(geometry: THREE.BufferGeometry, original: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) {
  geometry.computeVertexNormals();
  const { position, normal } = geometry.attributes;
  const seams = new Map<string, number[]>();
  const p = new THREE.Vector3(), sum = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) < 1.21) {
      p.fromBufferAttribute(original, i);
      normal.setXYZ(i, p.x, p.y, p.z);
      continue;
    }
    if (position.getY(i) > 1.365) continue;
    p.fromBufferAttribute(position, i).multiplyScalar(1e6).round();
    const key = p.x + '/' + p.y + '/' + p.z;
    const group = seams.get(key);
    if (group) group.push(i);
    else seams.set(key, [i]);
  }
  for (const group of seams.values()) {
    if (group.length < 2) continue;
    sum.set(0, 0, 0);
    for (const i of group) sum.add(p.fromBufferAttribute(normal, i));
    sum.normalize();
    for (const i of group) normal.setXYZ(i, sum.x, sum.y, sum.z);
  }
}

function shapeFace(mesh: THREE.SkinnedMesh) {
  const geometry = (mesh.geometry = refineSkin(mesh.geometry, (a, b) => {
    const y = Math.min(a.y, b.y);
    if (y > 1.26 && Math.min(a.z, b.z) > 0.03) return 0.003;
    if (y > 0.812 && Math.max(a.y, b.y) < 1.26) return 0.01;
    return Infinity;
  }));
  const original = geometry.getAttribute('normal').clone();
  const open = geometry.getAttribute('position') as THREE.BufferAttribute;
  const closed = open.clone();
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < open.count; i++) {
    p.fromBufferAttribute(open, i).multiplyScalar(1000);
    if (p.y < 1225) continue;
    sculpt(p.x, p.y, p.z, p);
    // The back of the mouth is a separate UV island with a deep fold under
    // the tongue. Keep it inside the lifted throat, away from its surface.
    if (geometry.attributes.uv.getY(i) > 0.78 && p.z > 20 && p.y > 1280) {
      const wall = smooth(eye.y - p.y, 65, 86) * falloff(p.z - 70, 26, 51);
      p.y += 17 * wall;
      p.z += (76 - p.z) * 0.34 * wall;
      p.x *= 1 - 0.32 * wall;
    }
    closeLid(p, q);
    open.setXYZ(i, p.x * 0.001, p.y * 0.001, p.z * 0.001);
    closed.setXYZ(i, q.x * 0.001, q.y * 0.001, q.z * 0.001);
  }

  geometry.setAttribute('position', closed);
  contourNormals(geometry, original);
  const closedNormal = geometry.getAttribute('normal').clone();
  geometry.setAttribute('position', open);
  contourNormals(geometry, original);
  return { closed, closedNormal };
}

function randomSequence(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function buildLashes(mesh: THREE.SkinnedMesh, skin: THREE.SkinnedMesh, lids: THREE.BufferAttribute) {
  const joint = mesh.geometry.getAttribute('skinIndex').getX(0);
  const open: number[] = [];
  const closed: number[] = [];
  const indices: number[] = [];
  const weights: number[] = [];
  const bones: number[] = [];
  const random = randomSequence(8412);
  const point = new THREE.Vector3();
  const shut = new THREE.Vector3();

  function add(x: number, y: number, z: number, blinkX: number, blinkY: number, blinkZ: number) {
    open.push(x, y, z);
    closed.push(blinkX, blinkY, blinkZ);
    bones.push(joint, 0, 0, 0);
    weights.push(1, 0, 0, 0);
  }

  function join() {
    const i = open.length / 3 - 4;
    indices.push(i, i + 1, i + 2, i + 1, i + 3, i + 2);
  }

  for (const rim of [upperRim, lowerRim]) {
    const upper = rim === upperRim;
    const curve = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute) =>
      new THREE.CatmullRomCurve3(rim.map(i => new THREE.Vector3().fromBufferAttribute(attribute, i)));
    const rest = curve(skin.geometry.getAttribute('position'));
    const blink = curve(lids);

    function sampleRim(t: number) {
      // Retain the same point on both poses even though the arc lengths differ.
      const parameter = rest.getUtoTmapping(t, 0);
      rest.getPoint(parameter, point);
      blink.getPoint(parameter, shut);
    }

    for (const sign of [-1, 1]) {
      // Softly tapered lash line follows the same points as the individual hairs.
      if (upper) {
        for (let i = 0; i <= 48; i++) {
          const t = i / 48;
          sampleRim(t);
          const width = Math.sin(Math.PI * t) ** 0.5 * (0.00048 + 0.0009 * t);
          for (const edge of [-0.22, 0.78]) {
            add(sign * point.x, point.y + width * edge, point.z + 0.001,
                sign * shut.x, shut.y + width * edge, shut.z + 0.001);
          }
          if (i > 0) join();
        }
      }
      const count = upper ? 78 : 28;
      for (let i = 0; i < count; i++) {
        const t = 0.08 + 0.9 * (i + random()) / count;
        sampleRim(t);
        const fan = 0.82 * t - 0.21 + 0.22 * (random() - 0.5);
        const length = (upper ? 0.00545 : 0.0015) * (0.58 + 0.55 * random()) *
          (0.45 + 0.55 * Math.sin(t * 2.55));
        const width = (upper ? 0.000105 : 0.000031) * (0.72 + 0.52 * random());
        const curl = 0.4 + 0.28 * random();
        for (let j = 0; j <= 4; j++) {
          const s = j / 4;
          const d = length * s;
          const rise = upper ? d * (0.05 + curl * s) : -0.48 * d;
          for (const side of [-1, 1]) {
            const dx = fan * d + side * width * (1 - s);
            add(sign * (point.x + dx), point.y + rise, point.z + 0.00055 + d * (0.98 - 0.18 * s),
                sign * (shut.x + dx), shut.y - 0.4 * d, shut.z + 0.00055 + d * 0.92);
          }
          if (j > 0) join();
        }
      }
    }
  }
  const geometry = (mesh.geometry = new THREE.BufferGeometry());
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(open, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(bones, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  return new THREE.Float32BufferAttribute(closed, 3);
}

function fitEyes(mesh: THREE.SkinnedMesh) {
  const geometry = (mesh.geometry = mesh.geometry.clone());
  const position = geometry.getAttribute('position') as THREE.BufferAttribute;
  const q = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    q.fromBufferAttribute(position, i).multiplyScalar(1000);
    const side = Math.sign(q.x);
    position.setXYZ(
      i,
      (side * eye.x + (q.x - side * 27.5875) * eye.rx / 11.8) * 0.001,
      (eye.y + (q.y - 1396.57) * eye.ry / 11.8) * 0.001,
      (eye.z + (q.z - 111.8625) * eye.rz / 11.8) * 0.001,
    );
  }
  geometry.computeVertexNormals();
}

// Store relative displacements so the same blink works after the torso and
// legs change shape. A second target approximates the corneal arc at mid-blink.
function addBlink(mesh: THREE.SkinnedMesh, closed: THREE.BufferAttribute, closedNormal?: THREE.BufferAttribute) {
  const g = mesh.geometry;
  const open = g.getAttribute('position');
  const arc = new THREE.BufferAttribute(new Float32Array(open.count * 3), 3);
  for (let i = 0; i < open.count; ++i) {
    const dy = closed.getY(i) - open.getY(i);
    closed.setXYZ(i, closed.getX(i) - open.getX(i), dy, closed.getZ(i) - open.getZ(i));
    // For a short chord of the elliptical lid path the sagitta is d² / 8r.
    arc.setZ(i, 1000 * eye.rz * dy * dy / (8 * eye.ry * eye.ry));
  }
  closed.name = 'eyeBlink';
  arc.name = 'lidArc';
  g.morphTargetsRelative = true;
  g.morphAttributes.position = [closed, arc];
  if (closedNormal) {
    const normal = g.getAttribute('normal');
    for (let i = 0; i < normal.count; ++i) {
      closedNormal.setXYZ(i, closedNormal.getX(i) - normal.getX(i),
        closedNormal.getY(i) - normal.getY(i), closedNormal.getZ(i) - normal.getZ(i));
    }
    g.morphAttributes.normal = [closedNormal, new THREE.BufferAttribute(new Float32Array(normal.count * 3), 3)];
  }
  mesh.updateMorphTargets();
}

/** Build the public MPFB rig's face using only its own indexed mesh. */
export function fitPublicFace(skin: THREE.SkinnedMesh, eyes: THREE.SkinnedMesh, brows: THREE.SkinnedMesh): void {
  const { closed, closedNormal } = shapeFace(skin);
  fitEyes(eyes);
  const lashes = buildLashes(brows, skin, closed);
  addBlink(skin, closed, closedNormal);
  addBlink(brows, lashes);
}
