import * as THREE from 'three';
import { blouseTrims, type BlouseCut } from './blouseTrims';

const { smoothstep, lerp } = THREE.MathUtils;
const bell = (t: number) => Math.exp(-t * t);

// Preserve vertex order for the cloth solver. Each new cut is made on
// the original, unposed blouse rather than on the previously worn one.
function cutBlouse(source: THREE.BufferGeometry, hips: number, style: BlouseCut) {
  const blouse = source.clone();
  const { position, skinIndex, skinWeight } = blouse.attributes;
  const cuff = new THREE.Float32BufferAttribute(new Float32Array(position.count), 1);
  const maid = style === 'maid', office = style === 'secretary';
  for (let i = 0; i < position.count; i++) {
    let x = position.getX(i) * 1000, y = position.getY(i) * 1000, z = position.getZ(i) * 1000;
    const a = Math.abs(x);
    const front = smoothstep(z, 35, 99);
    const tuck = 1 - smoothstep(y, 899, 999);
    const hip = 1 - smoothstep(y, 923, 954);
    if (hip > 0) {
      for (let k = 0; k < 4; k++) {
        if (skinIndex.getComponent(i, k) !== hips) continue;
        for (let slot = 0; slot < 4; slot++) {
          skinWeight.setComponent(i, slot, lerp(skinWeight.getComponent(i, slot), slot === k ? 1 : 0, hip));
        }
        break;
      }
    }

    // Narrow fitted waist and a tucked hem just below the skirt's pinned
    // yoke. A small amount of ease keeps the placket from bending inward.
    const drape = bell((y - 993) / 64) * (1 - smoothstep(a, 71, 140));
    const fold = Math.cos(.135 * x + .012 * y) * bell((y - 958) / 41);
    z += front * ((office ? 23 : 15) * drape + 10 * bell(x / 33) * bell((y - 1106) / 60)
      + (office ? 2.4 : 1.15) * fold);
    y -= 81 * tuck;
    const ease = 1 - smoothstep(y, 804, 925);
    z += (z - 43) * (ease * .37 + tuck * .035) - ease * 12;
    z -= 14 * (1 - smoothstep(y, 820, 845)) * smoothstep(z, 70, 90);
    x *= 1 + .32 * (1 - smoothstep(y, 854, 930)) + .075 * bell((y - 874) / 63) + (office ? .07 : .033) * bell((y - 928) / 47);

    // The sleeve opening runs diagonally across the arm in the rest pose.
    const hem = a > 142 && y > 1090 ? (y - .86 * a - 933) * .758 : 100;
    const sleeve = 1 - smoothstep(hem, 4, 90);
    const length = office ? 40 : style === 'attendant' ? 22 : maid ? 5 : 13;
    const puff = maid ? smoothstep(a, 127, 163) * smoothstep(hem, 12, 48) * smoothstep(y + .86 * a, 1265, 1350) : 0;
    x += Math.sign(x) * (.67 * length * sleeve + puff * 16);
    y += -.76 * length * sleeve + puff * 18;
    z += (z - 20) * (.11 * sleeve + puff * (.29 + .044 * Math.sin(.24 * (y + x * Math.sign(x)))));
    cuff.setX(i, hem);
    position.setXYZ(i, x * .001, y * .001, z * .001);
  }
  blouse.setAttribute('cuffDistance', cuff);
  blouse.computeVertexNormals();
  blouse.computeBoundingBox();
  blouse.computeBoundingSphere();
  return blouse;
}

const tailoring = /* glsl */ `
  varying float vCuff;
  varying vec3 vShirt;
  float edge(float dist, float aa) { return smoothstep(-aa, aa, dist); }
  float band(float dist, float width, float aa) { return edge(width - abs(dist), aa); }
  vec3 tailored(vec3 base) {
    float x = abs(vShirt.x), y = vShirt.y, z = vShirt.z;
    float aa = clamp(.44 * length(fwidth(vShirt)), .35, 2.75);
    float front = smoothstep(37., 82., z);
    vec3 poplin = vec3(.969, .945, .909);
    vec3 red = vec3(.585, .016, .058);
    vec3 onyx = vec3(.010, .009, .015);
    vec3 gold = vec3(.82, .49, .146);
    float princess = x - (47. + .00068 * (y - 947.) * (y - 947.));
    float cuff = vCuff;
    float cap = edge(24. - cuff, aa);
    vec3 color = base;

    #ifdef MAID
      float border = 60. + .00055 * (y - 951.) * (y - 951.);
      float bib = min(border - x, 1154. + .24 * x - y);
      float strap = 13. - abs(x - min(88., border - 8.));
      float backStrap = 12. - abs(x - 88. + .31 * max(0., 1200. - y));
      float apron = max(front, smoothstep(1170., 1244., y));
      float trim = mix(backStrap, max(bib, strap), apron);
      float scallop = 3. * cos(.42 * y + .10 * z);
      float lace = edge(trim + 9. + scallop, aa);
      float eyelet = band(length(vec2(trim + 5., mod(y + .24 * z, 15.) - 7.5)), 1.8, aa);
      vec3 ruffle = poplin * (.80 + .16 * cos(.42 * y + .10 * z));
      color = mix(color, ruffle, lace * (1. - .75 * eyelet));
      float pleat = band(abs(x - 16.) - 4., 1.1, aa);
      color = mix(color, poplin * (1. - .10 * pleat), edge(trim, aa));
      color *= 1. - .18 * band(trim, 1.6, aa);
      color = mix(color, poplin, cap);
      color = mix(color, onyx, band(cuff - 13., 1.5, aa));
    #else
      float inset = 0.;
      #ifdef ATTENDANT
        inset = 46. - .285 * (1236. - y);
        color = mix(color, poplin, edge(inset - x, aa) * front);
        color *= 1. - .25 * band(vShirt.x - 18., 1.2, aa) * front * edge(1082. - y, aa);
        color = mix(color, gold, max(band(cuff - 11., 1.8, aa), band(cuff - 18., .75, aa)));
      #else
        #ifdef NURSE
          inset = 47. - .52 * (1236. - y);
          color = mix(color, red, max(band(cuff - 9., 3.4, aa), band(cuff - 16., 1., aa)));
          color = mix(color, red, band(vShirt.x - 13., 1.5, aa) * front * edge(1185. - y, aa));
        #else
          inset = 47. - .41 * (1236. - y);
          color *= 1. - .12 * band(cuff - 26., 1.7, aa);
          color *= 1. - .10 * band(x - 12., 1.4, aa) * front;
          color *= 1. - .09 * cap;
        #endif
        if (x < inset && z > 40.) discard;
      #endif
      color *= 1. - .14 * band(princess, 1.05, aa) * edge(1122. - y, aa);
      color *= 1. - .18 * band(x - inset, 3., aa) * front;
    #endif
    return color * (1. - .14 * band(cuff - 2.5, .85, aa));
  }
`;

function fabric(base: THREE.MeshStandardMaterial, style: BlouseCut) {
  const colors = { maid: '#191820', attendant: '#172e53', nurse: '#fff7f4', secretary: '#fafafa' };
  const cloth = new THREE.MeshStandardMaterial({
    name: style + '_blouse', color: colors[style], roughness: style === 'secretary' ? .59 : .76,
    normalMap: base.normalMap, normalScale: new THREE.Vector2(.08, .08),
  });
  cloth.defines = { ...cloth.defines, [style.toUpperCase()]: 1 };
  cloth.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        attribute float cuffDistance;
        varying float vCuff;
        varying vec3 vShirt;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vCuff = cuffDistance;
        vShirt = 1000. * position;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + tailoring)
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb = tailored(diffuseColor.rgb);');
  };
  return cloth;
}

export function prepareWardrobeBlouses(root: THREE.Object3D): (style?: string) => void {
  const top = root.getObjectByName('Garment_Top') as THREE.SkinnedMesh | undefined;
  if (!top?.isSkinnedMesh || !(top.material instanceof THREE.MeshStandardMaterial)) return () => {};
  const hips = top.skeleton.bones.findIndex(b => b.name.endsWith('Hips'));
  const original = top.geometry, material = top.material;
  const build = (style: BlouseCut) => {
    const geometry = cutBlouse(original, hips, style);
    return { geometry, material: fabric(material, style), trims: blouseTrims(top, geometry, style) };
  };
  const cuts = new Map<BlouseCut, ReturnType<typeof build>>();
  let current: ReturnType<typeof build> | undefined;
  return style => {
    if (current) {
      current.trims.visible = false;
      top.geometry = original;
      top.material = material;
      current = undefined;
    }
    if (style !== 'maid' && style !== 'attendant' && style !== 'secretary' && style !== 'nurse') return;
    current = cuts.get(style) ?? build(style);
    cuts.set(style, current);
    top.geometry = current.geometry;
    top.material = current.material;
    current.trims.visible = true;
  };
}
