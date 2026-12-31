import * as THREE from 'three';
import { atelierTrims } from './atelierTrims';

const { smoothstep, lerp } = THREE.MathUtils;
const { PI, sin, cos, abs } = Math;
const bell = (t: number) => Math.exp(-t * t);
const ivory = '#eee8de';

// Keep the sampled shirt's original topology for the cloth solver. The
// bottom edge tucks under the pinned skirt band and travels with the hips.
function cutCoat(original: THREE.BufferGeometry, hip: number) {
  const geo = original.clone();
  const {position, skinWeight, skinIndex} = geo.attributes;
  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i) * 1000, y = position.getY(i) * 1000, z = position.getZ(i) * 1000;
    const a = abs(x), front = smoothstep(z, 35, 99);
    const anchor = 1 - smoothstep(y, 923, 954);
    if (anchor > 0) {
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) !== hip) continue;
        for (let j = 0; j < 4; j++) {
          skinWeight.setComponent(i, j, lerp(skinWeight.getComponent(i, j), k === j ? 1 : 0, anchor));
        }
        break;
      }
    }
    const tuck = 1 - smoothstep(y, 899, 999);
    z += front * (26 * bell((y - 992) / 70) * (1 - smoothstep(a, 68, 130))
      + 15 * bell(x / 30) * bell((y - 1100) / 60) + 1.3 * cos(.105 * x + .01 * y) * bell((y - 951) / 39));
    y -= 81 * tuck;
    const hem = 1 - smoothstep(y, 804, 925);
    z += (z - 43) * (.37 * hem + .035 * tuck) - hem * 12;
    z -= 14 * (1 - smoothstep(y, 820, 845)) * smoothstep(z, 70, 90);
    x *= 1 + .32 * (1 - smoothstep(y, 854, 930)) + .075 * bell((y - 874) / 63) + .084 * bell((y - 928) / 47);
    position.setXYZ(i, x * .001, y * .001, z * .001);
  }
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

const pattern = /* glsl */ `
  varying vec3 vCoat;
  float edge(float d, float aa) { return smoothstep(-aa, aa, d); }
  float band(float d, float r, float aa) { return edge(r - abs(d), aa); }
  vec3 paintCoat(vec3 base) {
    float x = abs(vCoat.x), y = vCoat.y, z = vCoat.z;
    float aa = clamp(.44 * length(fwidth(vCoat)), .35, 2.75);
    float front = smoothstep(42., 76., z);
    vec3 dark = vec3(.008,.008,.016);
    float opening = 54. + 33. * smoothstep(957., 1153., y) - 31. * smoothstep(1188., 1240., y);
    float strap = band(x - 59., 4.6, aa);
    float lace = 1114. + 40. * smoothstep(0., 59., x) - 23. * smoothstep(59., 92., x);
    float wave = cos(.38 * x);
    float d = lace - y;
    if (z > 48. && x < opening - 3. && d < -2. * wave && strap < .5) discard;
    float scallop = band(d + 2. * wave - 4., 3., aa);
    float rosette = band(length(vec2(mod(x + 7., 14.) - 7., d - 12.)) - 3.5, 1.3, aa);
    vec3 cami = mix(dark, vec3(.10,.073,.084), max(scallop, rosette));
    base = mix(base, cami, edge(opening - x, aa) * front);
    base *= 1. - .20 * band(x - opening - 1., 2., aa) * front;
    base *= 1. - .11 * band(x - opening - 32., 1.2, aa) * edge(1084. - y, aa);
    return base;
  }
`;

function bodice() {
  const mat = new THREE.MeshStandardMaterial({
    color: ivory, roughness: .73,
  });
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCoat;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCoat = 1000. * position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + pattern)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = paintCoat(diffuseColor.rgb);');
  };
  return mat;
}

function longSleeves(top: THREE.SkinnedMesh) {
  const positions: number[] = [], joints: number[] = [], weights: number[] = [], indices: number[] = [];
  const tint: number[] = [];
  const color = new THREE.Color();
  const worldToBind = top.bindMatrix.clone().invert();
  const bone = (name: string) => top.skeleton.bones.findIndex(b => b.name.endsWith(name));
  const point = (i: number) => new THREE.Vector3().applyMatrix4(top.skeleton.boneInverses[i].clone().invert())
    .applyMatrix4(worldToBind).multiplyScalar(1000);
  const cols = 56, rows = 76;
  for (const sign of [-1, 1]) {
    const side = sign > 0 ? 'Left' : 'Right';
    const arm = bone(side + 'Arm'), forearm = bone(side + 'ForeArm'), palm = bone(side + 'Hand');
    const start = point(arm), elbow = point(forearm), wrist = point(palm);
    const upper = elbow.clone().sub(start).normalize(), lower = wrist.clone().sub(elbow).normalize();
    const length = start.distanceTo(elbow), end = length + elbow.distanceTo(wrist) - 4;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, l = lerp(61, end, t);
      const turn = smoothstep(l - length, -49, 46);
      const axis = upper.clone().lerp(lower, turn).normalize();
      const out = new THREE.Vector3(-axis.y * sign, axis.x * sign, 0).normalize();
      const fwd = axis.clone().cross(out).multiplyScalar(sign);
      const origin = elbow.clone().addScaledVector(l < length ? upper : lower, l - length);
      const ease = smoothstep(t, .03, .9);
      const cuff = end - l;
      const fold = cos(.204 * l) * bell((l - length) / 47);
      for (let i = 0; i <= cols; i++) {
        const u = i / cols, a = PI * 2 * (u - .5);
        const n = positions.length / 3;
        const elbowRoom = 5.8 * bell((l - length - 9) / 51);
        const r = 39.7 - 3 * ease - 7 * turn + elbowRoom + 1.2 * fold + 1.2 * cos(a * 6 + .05 * l);
        const p = origin.clone().addScaledVector(out, r * sin(a) - 3 * turn)
          .addScaledVector(fwd, (r + 2) * cos(a) - 4.5 * turn);
        positions.push(.001 * p.x, .001 * p.y, .001 * p.z);
        joints.push(arm, forearm, 0, 0);
        weights.push(1 - turn, turn, 0, 0);
        color.set(abs(cuff - 9) < 2.4 ? '#c6bcae' : ivory);
        tint.push(color.r, color.g, color.b);
        if (i && j) {
          const left = n - cols - 2;
          if (sign === -1) indices.push(left, left + 1, n, left, n, n - 1);
          else indices.push(left, n, left + 1, left, n - 1, n);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const cloth = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: .76, side: THREE.DoubleSide,
  });
  const mesh = new THREE.SkinnedMesh(geometry, cloth);
  mesh.bind(top.skeleton, top.bindMatrix);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

export function prepareAtelierTops(root: THREE.Object3D): (style?: string) => void {
  const top = root.getObjectByName('Garment_Top') as THREE.SkinnedMesh | undefined;
  if (!top?.isSkinnedMesh) return () => {};
  const hip = top.skeleton.bones.findIndex(b => b.name.endsWith('Hips'));
  const original = top.geometry, material = top.material;
  const build = () => {
    const geometry = cutCoat(original, hip);
    const trims = new THREE.Group();
    trims.name = 'Atelier_blazer';
    trims.add(longSleeves(top), atelierTrims(top, geometry));
    top.add(trims);
    return { geometry, material: bodice(), trims };
  };
  let coat: ReturnType<typeof build> | undefined;
  return style => {
    const active = style === 'blazer';
    if (active) coat ??= build();
    if (!coat || (!active && !coat.trims.visible)) return;
    coat.trims.visible = active;
    top.geometry = active ? coat.geometry : original;
    top.material = active ? coat.material : material;
  };
}
