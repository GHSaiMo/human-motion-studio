import * as THREE from 'three';
import type { OutfitPreset } from '../config/presets';
import { makeSneakers, soleThickness } from './sneakers';
import { deformSkin, refineSkin } from './refineSkin';

const { smoothstep, lerp } = THREE.MathUtils;

// Muse's unscaled bind coordinates, in mm. The foot bone stays horizontal:
// the walk can roll the entire shoe from its heel to its toe without bending the shank.
const floor = -69;
const ankleX = 153.057;
const sole = (z: number) =>
  4 - 73 * smoothstep(z, 20, 117) + 12 * smoothstep(z, 137, 202) + 3 * smoothstep(-z, 5, 16);
const midline = (z: number) => ankleX + 4 - 6 * smoothstep(z, 90, 189);

// Bend the planted foot over the last, with a smooth transition to the shin.
function arch(p: THREE.Vector3) {
  const amount = 1 - smoothstep(p.y, 46, 97);
  const z = lerp(p.z, p.z * 0.78 + p.y * 0.14, amount);
  const toe = smoothstep(z, 83, 122);
  const width = 0.78 - 0.13 * toe;
  const x = midline(z) + (Math.abs(p.x) - 162) * width;
  const y = sole(z) + 7 + p.y * (0.94 - 0.34 * toe);
  return p.set(lerp(p.x, Math.sign(p.x) * x, amount), lerp(p.y, y, amount), z);
}

function rigidFoot(legs: THREE.BufferGeometry, feet: number[]) {
  const geometry = legs.clone();
  const { position, skinIndex, skinWeight } = geometry.attributes;
  // Keep the toes inside the rigid shoe, preserving the ankle blend above it.
  for (let i = 0; i < position.count; i++) {
    if (position.getY(i) > .046) continue;
    skinIndex.setXYZW(i, feet[position.getX(i) > 0 ? 1 : 0], 0, 0, 0);
    skinWeight.setXYZW(i, 1, 0, 0, 0);
  }
  return geometry;
}

// Keep a common support plane in bind space. Otherwise grounding a different
// shoe moves the whole skeleton by its heel height. Move the foot as a unit
// and taper the correction from just above the ankle to zero below the knee.
function alignAnkle(geometry: THREE.BufferGeometry, drop: number) {
  const { position, normal } = geometry.attributes;
  const n = new THREE.Vector3();
  const ankle = 0.09, knee = 0.4;
  for (let i = 0; i < position.count; i++) {
    const y = position.getY(i);
    if (y >= knee) continue;
    position.setY(i, y - drop * (1 - smoothstep(y, ankle, knee)));
    if (y <= ankle) continue;
    // Inverse transpose of the vertical stretch, preserving normals at UV seams.
    const t = (y - ankle) / (knee - ankle);
    n.fromBufferAttribute(normal, i);
    n.y /= 1 + drop * 6 * t * (1 - t) / (knee - ankle);
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
  }
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
}

// Sections of a pump last: forward distance, half-width, height of the
// topline above the outsole. The opening scoops down towards the vamp.
const last = [
  [-16, 0.4, 55], [-14, 9, 56], [-10, 16, 56], [-1, 22, 53],
  [12, 26, 45], [26, 27, 35], [42, 26, 26], [59, 25, 21],
  [76, 27, 19], [90, 32, 24], [101, 35, 30.9], [113, 36, 34.5],
  [125, 36, 33], [137, 34, 31], [151, 29, 27], [168, 20, 20.5],
  [182, 11, 15.3], [193, 4, 11.5], [197, 0.8, 8.5],
];

function makePumps(source: THREE.SkinnedMesh, feet: number[]) {
  const positions: number[] = [], joints: number[] = [], weights: number[] = [], indices: number[] = [];
  const geometry = new THREE.BufferGeometry();
  const curve = new THREE.CatmullRomCurve3(last.map(([z, x, y]) => new THREE.Vector3(z, x, y)), false, 'catmullrom');
  const sections = curve.getPoints(64);

  // Loft a series of closed rings. Both feet share a vertex buffer and
  // material groups, and BodySurface samples their actual contact patches.
  function loft(
    rows: number, sides: number, material: number,
    point: (row: number, angle: number) => [number, number, number],
  ) {
    const start = indices.length;
    for (let foot = 0; foot < 2; foot++) {
      const side = foot * 2 - 1;
      const first = positions.length / 3;
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < sides; col++) {
          const [x, y, z] = point(row, 2 * Math.PI * col / sides);
          positions.push((side * midline(z) + x) * 0.001, y * 0.001, z * 0.001);
          joints.push(feet[foot], 0, 0, 0);
          weights.push(1, 0, 0, 0);
          if (!row) continue;
          const a = first + (row - 1) * sides + col;
          const b = first + (row - 1) * sides + (col + 1) % sides;
          indices.push(a, b, a + sides, b, b + sides, a + sides);
        }
      }
      const end = first + (rows - 1) * sides;
      for (let i = 1; i < sides - 1; i++) {
        indices.push(first, first + i + 1, first + i, end, end + i, end + i + 1);
      }
    }
    geometry.addGroup(start, indices.length - start, material);
  }

  loft(sections.length, 28, 0, (i, a) => {
    const { x: z, y: width, z: height } = sections[i];
    const t = Math.sin(a);
    const crown = lerp(0.21, 0.83, smoothstep(z, 75, 115));
    const top = t >= 0 ? 0.43 + 0.57 * t ** crown : 0.43 * (1 - (-t) ** 0.36);
    const heel = 1 - smoothstep(z, -15, 10);
    const h = lerp(top, 0.5 + 0.5 * t, heel);
    const heelCup = 5 * heel * (2 * h - 1) ** 2;
    return [width * Math.cos(a), sole(z) + 3 + (height - 3) * h, z + heelCup];
  });
  loft(sections.length, 16, 1, (i, a) => {
    const { x: z, y: width } = sections[i];
    const s = Math.sin(a), c = Math.cos(a);
    const w = width * lerp(0.89, 0.96, smoothstep(z, 85, 117));
    const rear = 3.5 * (1 - smoothstep(z, -15, 10));
    return [w * Math.sign(c) * Math.abs(c) ** 0.28, sole(z) + 2.5 + 2.5 * Math.sign(s) * Math.abs(s) ** 0.3, z + rear];
  });
  // Narrow replaceable heel tip, slim shaft and a flared heel seat.
  const heel = [
    [floor, 4, 4, 20], [floor + 3, 4.2, 4.3, 20], [-62, 3.7, 3.8, 19.7],
    [-49, 3.7, 3.9, 19], [-28, 4.7, 5.6, 17.8], [-18, 6.2, 7.6, 16.7],
    [-11, 8.2, 10.7, 16.1], [-6, 11.7, 13.8, 15.4], [-2, 16, 17.4, 15],
    [1, 19, 20.4, 14.3], [4, 21.4, 23.5, 14], [7, 22.5, 24, 14],
  ];
  loft(heel.length, 20, 0, (i, a) => {
    const [y, xRadius, zRadius, z] = heel[i];
    return [xRadius * Math.cos(a), y, z - zRadius * Math.sin(a)];
  });
  geometry.setIndex(indices);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.computeVertexNormals();
  const pumps = source.clone(false);
  pumps.name = 'Runway_Shoes';
  pumps.geometry = geometry;
  const patent = new THREE.MeshPhysicalMaterial({
    color: '#17151b', roughness: 0.29, specularIntensity: 0.54, clearcoat: 0.28, clearcoatRoughness: 0.24,
  });
  pumps.material = [
    patent, new THREE.MeshStandardMaterial({ color: '#161218', roughness: 0.56 }),
  ];
  pumps.visible = false;
  source.parent!.add(pumps);
  return { pumps, patent };
}

// A repeat of the embroidered welt. The red channel is stitch density,
// mipmapped to preserve the scallops and vines at full-figure distances.
function laceRepeat() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(6.4, 6.4);
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, 40, 40);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.fillRect(0, 0, 40, 5.5);
  ctx.fillRect(0, 7.2, 40, 1.6);
  ctx.fillRect(0, 31.5, 40, 2.1);
  ctx.fillRect(0, 35, 40, 5);
  for (const sign of [-1, 1]) {
    ctx.save();
    ctx.translate(20, 20);
    ctx.scale(sign, 1);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(0, -5);
    ctx.bezierCurveTo(10, -21, 24, -6, 17, 1);
    ctx.bezierCurveTo(11, 6, 9, -4, 15, -3);
    ctx.moveTo(0, 6);
    ctx.bezierCurveTo(10, 20, 14, 2, 20, 6);
    ctx.stroke();
    ctx.lineWidth = 0.74;
    ctx.beginPath();
    ctx.moveTo(0, -3);
    ctx.bezierCurveTo(8, -15, 18, -8, 16, -5);
    ctx.moveTo(1, 3);
    ctx.bezierCurveTo(9, 17, 15, -1, 20, 4);
    ctx.stroke();
    ctx.restore();
  }
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.translate(20, 20);
    ctx.rotate(i * Math.PI / 4);
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(5, 0, 4.5, 1.72, 0, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function addThighHighs(material: THREE.MeshStandardMaterial, enabled: { value: boolean }) {
  const stockings = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const lace = laceRepeat();
  material.onBeforeCompile = function (shader, renderer) {
    // Scope the existing full-length hosiery pass to the original outfits.
    const lights = '#include <lights_fragment_end>';
    shader.fragmentShader = shader.fragmentShader.replace(lights, lights + '\n/* end hosiery */');
    stockings.call(this, shader, renderer);
    shader.uniforms.uRunwayLegs = enabled;
    shader.uniforms.uRunwayLace = { value: lace };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform bool uRunwayLegs;
        uniform sampler2D uRunwayLace;`)
      .replace(lights, `${lights}
        #if NUM_DIR_LIGHTS > 0
        if (uRunwayLegs) {
          // Match the exposed upper leg to the skin above the hip seam.
          float ndl = dot(normal, normalize(directionalLights[0].direction));
          float wrap = smoothstep(-.48, .38, ndl) * (1. - smoothstep(.18, .92, ndl));
          float rim = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 2.5);
          reflectedLight.directDiffuse += diffuseColor.rgb * vec3(.96, .43, .31) * (.38 * wrap + .14 * rim) * uSssIntensity * (1. - cotton);
        }
        #endif
        if (!uRunwayLegs) {`)
      .replace('/* end hosiery */', `
        } else if (uStockingDenier > 0.001) {
          // Wrap the pattern round the thigh in bind space, independent of
          // skinning and of the UV seams on the inside of each leg.
          float y = vStockingLeg.y - .05 * (abs(vStockingLeg.x) - 91.);
          float a = atan(abs(vStockingLeg.x) - 91.0 + 0.22 * (y - 622.), vStockingLeg.z - 46.);
          vec2 uv = vec2(1.27323954 * a, (y - 588.) / 45.);
          float aa = clamp(fwidth(y) * 0.56, 0.35, 3.5);
          float edge = 649. + .35 * cos(24. * a);
          float coverage = 1. - smoothstep(edge - aa, edge + aa, y);
          float welt = smoothstep(588. - aa, 588. + aa, y + 1.35 * cos(24. * a));
          // Satin garter just above the lace, with slim metal loops.
          float tape = smoothstep(636. - aa, 636. + aa, y);
          float band = 1. - smoothstep(632. - aa, 632. + aa, y);
          float thread = max(tape, texture2D(uRunwayLace, uv).r * welt * band);
          float stitch = abs(fract(uv.x) - .5) * 57.;
          float loop = (1. - smoothstep(.9 - aa, .9 + aa, stitch))
             * (1. - smoothstep(9. - aa, 9. + aa, abs(y - 640.)));
          float ndv = clamp(abs(dot(normal, normalize(vViewPosition))), 0.05, 1.);
          float density = uStockingDenier * (2.87 + 1.05 * welt) + 3.4 * thread;
          if (uStockingPattern > 0.5) {
            vec2 mesh = vStockingUv * 170.;
            vec2 cell = abs(fract(vec2(mesh.x + mesh.y, mesh.x - mesh.y)) - .5);
            density *= mix(1.75, 0.70, smoothstep(.06, .14, min(cell.x, cell.y)));
          }
          float transmission = exp(-density / (0.32 + 0.68 * ndv));
          vec3 skinLit = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse;
          vec3 dye = uStockingColor * (0.52 + 0.22 * ndv + 0.14 * thread);
          vec3 fabric = mix(dye, skinLit * vec3(.81, .90, 1.13), transmission);
          fabric = mix(fabric, skinLit * vec3(.55, .62, .72), loop);
          reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, 0.72 * fabric, coverage);
          reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, 0.28 * fabric, coverage);
          float sheen = uStockingSheen * (0.55 + 0.34 * thread + tape + 1.5 * loop);
          reflectedLight.directSpecular *= mix(1., sheen, coverage);
          reflectedLight.indirectSpecular *= mix(1., sheen, coverage);
        }`);
  };
  material.customProgramCacheKey = () => key + '-runway';
}

export function prepareRunwayLegs(root: THREE.Object3D) {
  const legs = root.getObjectByName('StudioFemaleBodyMesh_1') as THREE.SkinnedMesh | undefined;
  const original = root.getObjectByName('StudioFemale_Footwear') as THREE.SkinnedMesh | undefined;
  if (!original?.isSkinnedMesh || !legs?.isSkinnedMesh || !legs.geometry.index ||
    !(legs.material instanceof THREE.MeshStandardMaterial) || !legs.material.userData.stockingUniforms) return () => {};
  const feet = ['RightFoot', 'LeftFoot'].map(name => legs.skeleton.bones.findIndex(b => b.name.endsWith(name)));
  if (feet.includes(-1)) return () => {};
  const base = legs.geometry;
  const flat = refineSkin(base, (a, b) => {
    const y = Math.min(a.y, b.y);
    if (y < 0.005 || Math.max(a.y, b.y) > 0.623) return Infinity;
    return y < 0.09 ? 0.006 : 0.01;
  });
  const level = rigidFoot(flat, feet);
  const arched = level.clone();
  deformSkin(arched, -Infinity, 97, arch);
  const { pumps, patent } = makePumps(original, feet);
  const sneakers = makeSneakers(original, feet, floor);
  alignAnkle(level, -(floor + soleThickness) * .001);
  const targetY = floor * 0.001;
  const barefoot = flat.clone();
  original.geometry = original.geometry.clone();
  original.geometry.computeBoundingBox();
  const drop = original.geometry.boundingBox!.min.y - targetY;
  original.geometry.translate(0, -drop, 0);
  alignAnkle(flat, drop);
  alignAnkle(barefoot, -targetY);
  // The walk samples the bare-foot profile here, before any outfit is selected.
  legs.geometry = barefoot;
  const runway = { value: false };
  addThighHighs(legs.material, runway);
  return (outfit: OutfitPreset, footwear = true) => {
    runway.value = outfit.bodysuit === 'lace';
    patent.color.set(outfit.footwearColor);
    sneakers.visible = footwear && outfit.footwear === 'sneakers';
    original.visible = footwear && outfit.footwear === 'mary-janes';
    pumps.visible = footwear && !sneakers.visible && !original.visible;
    legs.geometry = sneakers.visible ? level : pumps.visible ? arched : original.visible ? flat : barefoot;
  };
}
