import * as THREE from 'three';
import type { OutfitPreset } from '../config/presets';
import { prepareBunnyCollar } from './bunnyCollar';
import { prepareBunnyEars } from './bunnyEars';
import { bunnySuit } from './bunnySuit';
import { fittedCuts, fittedNormal, panelUniforms, wardrobePanels } from './wardrobePanels';
import { prepareBunnyTrim } from './bunnyTrim';

// Both sides of the hip seam use identical millimetre coordinates. The
// opaque lining, trim and straps share the surface's existing skinning.
const tailoring = /* glsl */ `
  varying vec3 vCouture;
  ${panelUniforms}
  uniform vec3 uKnitColor;
  uniform bool uLongSleeve;
  uniform float uCoutureDenier;
  float coutureEdge(float d, float aa) {
    return 1.0 - smoothstep(-aa, aa, d);
  }
  float coutureBand(float d, float radius, float aa) {
    return coutureEdge(abs(d) - radius, aa);
  }

  ${bunnySuit}
  ${wardrobePanels}

  void runwayFabric(inout vec3 color, out float coverage, out float finish, out float hardware) {
    vec3 p = vCouture;
    if (uCut > ${fittedCuts.bunny}) {
      wardrobeFabric(p, color, coverage, finish, hardware);
      return;
    }
    if (uBunny) {
      bunnyFabric(p, color, coverage, finish, hardware);
      return;
    }
    float x = abs(p.x), y = p.y, z = p.z;
    float aa = clamp(0.48 * length(fwidth(p)), 0.34, 2.65);
    coverage = 0.0;
    hardware = 0.0;
    finish = 0.5;
    if (!uCouture) {
      // Matching lining under the sleeves and waistband keeps gaps covered
      // during arm lifts or when the spine bends away from the pinned skirt.
      if ((x > 90. && x < 145. && y > 1050. && y < 1215.) ||
          (x < 165. && y > 808. && y < 939.) ||
          (uLongSleeve && x > 153. && y < 1190. && y > 906. &&
           (x - 292.) * .52 - (y - 1025.) * .57 + (z - 24.) * .63 < 173.)) {
        color = uKnitColor;
        finish = 0.8;
        coverage = 1.0;
      }
      return;
    }
    if (y < 628.0 || y > 1299.0 || x > 176.0 || (y > 1020.0 && x > 150.0)) return;

    // A scalloped sweetheart seam at the front, with a straight back band.
    float front = smoothstep(40.0, 102.0, z);
    float panels = smoothstep(3.0, 63.0, z);
    float bust = 1111.0 + 38.0 * smoothstep(0., 61., x) - 26.0 * smoothstep(85., 126., x);
    float scallop = mod(x + 11.0, 22.0) - 11.0;
    float edge = mix(1080.0, bust + sqrt(max(0.0, 122.0 - scallop * scallop)), front);
    float top = edge - y - 25.0 * smoothstep(119., 149., x);
    float backCut = 662. + 1.22 * max(0., x - 20.) + 77. * smoothstep(101., 147., x);
    float frontCut = 670. + 2.14 * max(0., x - 14.);
    float hem = min(895., mix(backCut, frontCut, panels));
    float cut = max(-top, hem - y);
    float suit = coutureEdge(cut, aa);
    float underwire = mix(1032., 1039. - 18. * sin(.027 * x) + .0012 * x * x, front);
    float belt = coutureBand(y - 933.0, 19.5, aa);

    // Two layers of ribbon fan out from the throat clasp, with a vertical
    // centre stay. Broad crossed bands turn into a collar behind the neck.
    float collarY = mix(1283., 1235. + 1.1 * min(x, 44.), smoothstep(15., 50., z));
    float collar = coutureBand(y - collarY, 11.5, aa) * coutureEdge(z - 84., aa);
    float ribbonEdge = min(abs(y - 1232. + .73 * x + .0036 * x * x) - 5.2,
                           abs(y - 1207. + .56 * x + .0028 * x * x) - 4.2);
    ribbonEdge = min(ribbonEdge, max(x - 4.9, y - 1232.));
    float bib = smoothstep(52., 73., z) * coutureEdge(x - 96., aa) * coutureEdge(1105. - y, aa);
    float ribbon = coutureEdge(ribbonEdge, aa) * bib;
    float strap = max(collar, ribbon);

    // Narrow suspender tapes, with an adjustable slider and lower tab.
    float tapeCenter = 90. + 7. * smoothstep(656., 766., y) - 31. * smoothstep(766., 934., y);
    float tape = coutureBand(x - tapeCenter, 4.2, aa) * smoothstep(37., 59., z);
    float tab = coutureBand(x - tapeCenter, 5.9, aa) * coutureBand(y - 650., 12., aa);
    tape = max(tape, tab * smoothstep(52., 75., z));
    tape *= coutureEdge(638. - y, aa) * coutureEdge(y - 919., aa) * step(.001, uCoutureDenier);
    float clasp = coutureBand(length(vec2(x, y - 1220.)) - 9.3, 1.65, aa) * smoothstep(33., 62., z);
    coverage = max(max(suit, clasp), max(strap, tape));
    // Narrow occlusion in the folds where the binding meets the skin.
    float shadow = max(coutureEdge(cut - 1., 3.), coutureEdge(ribbonEdge - .9, 2.5) * bib);
    color *= 1. - shadow * vec3(.18, .23, .25);
    if (coverage < .001) return;

    // Black satin over a smoky jacquard lining, all optically opaque.
    float lower = 1. - smoothstep(700., 840., y);
    float opaque = max(coutureEdge(underwire - y, aa), lower);
    float lining = (1.0 - opaque) * (1.0 - belt) * (.44 + .56 * panels);
    float bones = coutureBand(x - (28. + .123 * (y - 934.)), 2.1, aa);
    bones = max(bones, coutureBand(z - 33. - .047 * (y - 934.), 2.2, aa) * smoothstep(74., 95., x));
    bones = max(bones, coutureBand(x - (68. + .24 * (y - 934.)), 2.1, aa));
    bones = max(bones, coutureBand(x, 1.7, aa));
    bones *= coutureEdge(y - underwire, aa) * smoothstep(719., 796., y);
    float binding = max(coutureBand(y - hem, 5.7, aa), coutureBand(top - 3., 3.3, aa));
    binding = max(binding, coutureBand(y - underwire, 4., aa));
    float satin = max(max(tape, strap), max(belt, max(bones, binding)));
    float turn = coutureBand(abs(y - collarY) - 8.4, .65, aa) * collar;
    float seam = max(turn, coutureBand(abs(x - tapeCenter) - 3.1, 0.48, aa) * tape);
    seam = max(seam, coutureBand(abs(y - 933.) - 16.6, .95, aa));
    vec3 ink = vec3(.010, .0075, .012);
    vec3 graphite = vec3(.072, .057, .064);
    vec3 cloth = mix(ink, graphite, lining);
    // Wrap the repeat around the torso, avoiding streaks at the side seam.
    float u = 110. * atan(x, z - 42.);
    float weave = sin(2.23 * y + 1.25 * u) * sin(1.62 * u - 1.7 * y);
    cloth *= 1. + .14 * weave * (1. - smoothstep(.4, 1.05, aa));
    float floral = sin(.275 * u + 1.85 * sin(.22 * y)) * cos(.25 * y + .96 * sin(.16 * u));
    float lace = smoothstep(.32, .69, abs(floral)) * smoothstep(1032., 1082., y);
    float thread = coutureBand(mod(y + .35 * u, 5.) - 2.5, .38, aa) * lace;
    cloth += vec3(.011, .007, .010) * thread * (1. - smoothstep(.4, 1.8, aa));
    cloth = mix(cloth, vec3(.026, .017, .024), .66 * lace);
    cloth = mix(cloth, vec3(.009, .006, .009), satin);
    float piping = max(coutureBand(abs(y - 933.) - 16., 1.25, aa),
                       coutureBand(top - 4., 1., aa));
    cloth += vec3(.009, .008, .011) * piping + vec3(.012, .009, .014) * seam;

    float slider = coutureBand(max(abs(y - 680.) - 4.6, abs(x - tapeCenter) - 3.5), 1.15, aa) * tape;
    slider = max(slider, coutureBand(y - 653., 1.5, aa) * tab * tape);
    hardware = max(clasp, slider);
    vec3 gold = vec3(.28, .21, .14) * (.75 + .25 * sin(1.3 * p.x - .37 * y));
    cloth = mix(cloth, gold, hardware);
    color = mix(color, cloth, coverage);
    finish = mix(.64 - .065 * opaque - .046 * lace, .44, satin);
    finish = mix(finish, .21, hardware);
  }
`;

function wrapFabric(
  material: THREE.MeshStandardMaterial,
  cut: { value: number },
  shoes: { value: boolean },
  sleeves: { value: boolean },
  denier: { value: number },
  knitColor: THREE.Color,
): void {
  const original = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  const legLayer = material.userData.stockingUniforms ? `
        if (uCut >= ${fittedCuts.bunny}) {
          stockingCoverage = 1. - coutureCoverage;
          stageFishnet = uStockingPattern == 1.;
        }` : '';
  material.onBeforeCompile = function (shader, renderer) {
    original.call(this, shader, renderer);
    shader.uniforms.uCut = cut;
    shader.uniforms.uFootwear = shoes;
    shader.uniforms.uLongSleeve = sleeves;
    shader.uniforms.uKnitColor = { value: knitColor };
    shader.uniforms.uCoutureDenier = denier;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vCouture;\n' + panelUniforms)
      .replace('#include <morphnormal_vertex>', '#include <morphnormal_vertex>\n' + fittedNormal)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvCouture = position * 1000.0;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\n' + tailoring)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float coutureCoverage, coutureRoughness, coutureMetal;
        runwayFabric(diffuseColor.rgb, coutureCoverage, coutureRoughness, coutureMetal);
        ${legLayer}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        if (uCouture) normal = normalize(mix(nonPerturbedNormal, normal, smoothstep(808., 875., vCouture.y)));`)
      .replace('#include <lights_physical_fragment>', `
        roughnessFactor = mix(roughnessFactor, coutureRoughness, coutureCoverage);
        metalnessFactor = mix(metalnessFactor, 0.55, coutureMetal);
        #include <lights_physical_fragment>`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float coutureSpecular = mix(1.0, (uCut >= ${fittedCuts.bunny} ? 0.75 : 0.42) + coutureMetal * 0.4, coutureCoverage);
        reflectedLight.directSpecular *= coutureSpecular;
        reflectedLight.indirectSpecular *= coutureSpecular;`);
  };
  material.customProgramCacheKey = () => key + '-runway-couture';
  material.needsUpdate = true;
}

/** Prepare after the portrait and hosiery shader hooks have been attached. */
export function prepareRunwayOutfit(root: THREE.Object3D): (outfit: OutfitPreset, footwear: boolean) => void {
  const upper = root.getObjectByName('StudioFemaleBodyMesh') as THREE.SkinnedMesh | undefined;
  const lower = root.getObjectByName('StudioFemaleBodyMesh_1') as THREE.SkinnedMesh | undefined;
  const top = root.getObjectByName('Garment_Top') as THREE.SkinnedMesh | undefined;
  const shorts = root.getObjectByName('Under_Shorts');
  if (!upper || !lower || !top || !shorts ||
    !(top.material instanceof THREE.MeshStandardMaterial) ||
    !(upper.material instanceof THREE.MeshStandardMaterial) ||
    !(lower.material instanceof THREE.MeshStandardMaterial)) return () => {};

  const cut = { value: 0 };
  const shoes = { value: false };
  const sleeves = { value: false };
  let accessories: Array<(visible: boolean) => void> | undefined;
  const denier = lower.material.userData.stockingUniforms?.uStockingDenier ?? { value: 0 };
  wrapFabric(upper.material, cut, shoes, sleeves, denier, top.material.color);
  wrapFabric(lower.material, cut, shoes, sleeves, denier, top.material.color);
  return ({ bodysuit: style, dressCut }, footwear) => {
    cut.value = style ? fittedCuts[style] : 0;
    shoes.value = footwear;
    sleeves.value = dressCut === 'blazer';
    const bunny = style === 'bunny';
    if (bunny && !accessories) {
      accessories = [prepareBunnyEars(root), prepareBunnyCollar(root), prepareBunnyTrim(root)];
    }
    accessories?.forEach(show => show(bunny));
    top.visible = !style;
    shorts.visible = !style || !!dressCut;
  };
}
