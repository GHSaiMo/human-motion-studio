import * as THREE from 'three';
import { buildMask } from './museMask';
import { styleMuseHair } from './museHair';

const eye = { x: 29.7, y: 1396.1 };
const smooth = THREE.MathUtils.smoothstep;

// Register the diffuse detail to the sculpt in bind space. Reading position
// before skinning and morphing keeps the pigment attached to the moving lids.
function shadeFace(material: THREE.MeshStandardMaterial, texture: THREE.Texture): void {
  const skin = material.onBeforeCompile;
  material.onBeforeCompile = function (shader, renderer) {
    skin.call(this, shader, renderer);
    shader.uniforms.uComplexion = { value: texture };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFace;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vFace = position * 1000.0 - vec3(0.0, ${eye.y}, 0.0);`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vFace;
        uniform sampler2D uComplexion;
        float spot(vec2 d, vec2 radius) {
          vec2 q = d / radius;
          return exp(-dot(q, q));
        }`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float x = abs(vFace.x), y = vFace.y;
        float face = smoothstep(77.0, 106.0, vFace.z) * smoothstep(-101.0, -88.0, y)
                   * (1.0 - smoothstep(49.0, 65.0, y)) * (1.0 - smoothstep(53.0, 64.0, x));
        float lip = 0.0, cavity = 1.0;
        // Fade the warmer skin on the side of the head into the face. The ear
        // sits under the swept hair, and the neck receives shade from the chin.
        float ear = smoothstep(56.0, 69.0, x) * spot(vec2(y + 17.0, vFace.z - 46.0), vec2(32.0, 23.0));
        float neck = spot(vec2(y + 100.0, vFace.z - 64.0), vec2(41.0, 48.0));
        float temple = smoothstep(39.0, 68.0, x) * spot(vec2(y - 7.0, vFace.z - 73.0), vec2(65.0, 41.0));
        float head = smoothstep(-190.0, -95.0, y);
        diffuseColor.rgb *= 1.0 + vec3(-0.01, -0.03, 0.055) * head
                           - vec3(0.13, 0.265, 0.232) * ear - vec3(0.25, 0.31, 0.31) * neck
                           - vec3(0.14, 0.19, 0.18) * temple;
        if (face > 0.0) {
          vec2 p = vec2(x, y);
          // Pixel landmarks in the 1254 px albedo. Each local correction
          // feathers out into the common projection over the cheeks.
          vec2 uv = vec2(628.0 + vFace.x * 7.24, 484.0 - y * 7.85);
          // Lower and soften the arch at the outer ends of the brows.
          uv.y += smoothstep(7.0, 16.0, y) * (13.0 - 17.0 * smoothstep(9.0, 47.0, x));
          float nose = spot(p - vec2(0.0, -37.0), vec2(21.0, 14.0));
          uv += nose * vec2(8.0 + vFace.x, 22.0);
          float mouth = (1.0 - smoothstep(22.0, 36.0, x)) * (1.0 - smoothstep(9.0, 20.0, abs(y + 59.0)));
          float seam = y + 60.2 - 3.7 * smoothstep(2.0, 22.5, x);
          vec2 lipUv = vec2(640.0 + 7.91 * vFace.x, 967.0 - 0.066 * x * x - 8.1 * seam);
          uv = mix(uv, lipUv, mouth);

          // Keep the eye opening in the albedo out of the skin sample.
          // The corneas, iris, lashes and gaze are rendered separately.
          float u = x - ${eye.x.toFixed(1)};
          float socket = (1.0 - smoothstep(12.0, 17.5, abs(u))) * (1.0 - smoothstep(6.0, 14.0, abs(y)));
          float top = 444.0 + 0.23 * u * u - 1.32 * u;
          float bottom = 523.0 - 0.094 * u * u - 1.13 * u;
          float lo = bottom + 1.0 + (u * 0.08 - y) * 2.1;
          float hi = top - 4.0 - y * 1.45;
          float upper = smoothstep(-1.2, -0.5, y - u * 0.105);
          uv.y = mix(uv.y, mix(max(uv.y, lo), min(uv.y, hi), upper), socket);

          vec3 albedo = texture2D(uComplexion, uv / 1254.0).rgb;
          vec3 complexion = albedo * diffuse * vec3(1.09, 1.105, 1.19);
          float brow = spot(p - vec2(31., 19.), vec2(29., 6.5));
          complexion = mix(complexion, diffuse * vec3(.83, .53, .45), brow * .17);
          float hairline = smoothstep(34.0, 65.0, y + 0.013 * x * x);
          complexion *= 1.0 - 0.24 * hairline;
          float blush = spot(p - vec2(36.0, -25.0), vec2(20.0, 13.0));
          complexion *= 1.0 - vec3(0.0, 0.113, 0.075) * blush;
          float parting = spot(vec2(x, seam), vec2(20.0, 0.86)) * (1.0 - smoothstep(20.0, 22.5, x));
          float corner = spot(vec2(x - 21.5, seam), vec2(2.3, 1.2));
          lip = spot(vec2(x, seam), vec2(18.0, 7.0));
          float nostril = spot(p - vec2(7.35, -38.6), vec2(2.3, 1.15));
          float lid = spot(vec2(u, y + 5.35 - u * 0.08 - 0.016 * u * u), vec2(13.0, 1.18));
          float cornerShadow = spot(vec2(u + 10.8, y + 1.9), vec2(3.75, 1.25));
          float canthus = spot(p - vec2(16.5, -2.0), vec2(3.9, 2.3));
          complexion *= 1.0 - vec3(0.24, 0.36, 0.36) * (lid + canthus) - vec3(0.24, 0.39, 0.37) * cornerShadow;
          float lowerLid = spot(vec2(u, y + 9.7 - u * 0.09), vec2(12.5, 3.45));
          complexion = mix(complexion, diffuse * vec3(0.72, 0.46, 0.42), 0.34 * lowerLid);
          cavity = 1.0 - 0.52 * parting - 0.55 * corner - 0.31 * nostril;
          float insideNose = (1.0 - smoothstep(132., 135., vFace.z))
             * spot(p - vec2(6.4, -37.3), vec2(3.1, 2.1));
          cavity *= 1.0 - 0.68 * insideNose;
          complexion *= cavity * (1.0 - 0.22 * smoothstep(44.0, 65.0, x));
          diffuseColor.rgb = mix(diffuseColor.rgb, complexion, face);
        }
        // The oral cavity extends behind the projection volume. Shade
        // its own UV island, including the back wall visible between the lips.
        if (vMapUv.y > 0.78 && abs(y + 61.0) < 23.0 && x < 37.0 && vFace.z > 20.0) {
          diffuseColor.rgb = vec3(0.026, 0.004, 0.006);
          face = 1.0;
          cavity = 0.0;
        }`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        roughnessFactor = mix(roughnessFactor, 0.53 - 0.13 * lip, face * 0.88);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        float fill = face * (0.31 + lip * 0.24);
        reflectedLight.directDiffuse *= 1.0 - fill;
        reflectedLight.indirectDiffuse *= 1.0 - fill;
        reflectedLight.indirectDiffuse += diffuseColor.rgb * fill * vec3(1.05, 0.94, 0.94);
        float oil = mix(1.0, (0.52 + 0.16 * lip) * cavity * cavity, face);
        reflectedLight.indirectSpecular *= oil;
        reflectedLight.directSpecular *= oil;`,
      );
  };
  material.customProgramCacheKey = () => 'hms-portrait-v4';
}

function buildEyes(mesh: THREE.SkinnedMesh, gaze: THREE.Vector2): void {
  const material = mesh.material as THREE.MeshStandardMaterial;
  material.map = null;
  material.roughness = 0.23;
  material.side = THREE.FrontSide;
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uGaze = { value: gaze };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        vEye = vec3(position.x * 1000.0 - sign(position.x) * ${eye.x.toFixed(1)},
                    position.y * 1000.0 - ${eye.y}, sign(position.x));`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vEye;\nuniform vec2 uGaze;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        vec2 iris = vEye.xy - uGaze + vec2(0.82 * vEye.z, -0.75);
        float r = length(iris);
        float a = atan(iris.y, iris.x + 0.0001);
        float fibers = sin(68.0 * a + 0.9 * sin(r * 2.8)) * 0.10
                     + sin(129.0 * a + 0.45 * r) * 0.08
                     + sin(43.0 * a + 2.1 * r) * 0.10;
        vec3 chestnut = mix(vec3(0.141, 0.072, 0.040), vec3(0.072, 0.032, 0.02), smoothstep(2.0, 5.5, r));
        chestnut *= (1.0 + fibers) * (1.4 - 0.86 * smoothstep(-4.0, 3.5, iris.y));
        chestnut = mix(chestnut, vec3(0.014, 0.007, 0.006), smoothstep(4.9, 6.1, r));
        chestnut = mix(vec3(0.014, 0.006, 0.006), chestnut, smoothstep(2.62, 3.24, r));

        float u = vEye.x * vEye.z;
        float lid = 4.05 + 0.13 * u - 0.025 * u * u;
        vec3 sclera = mix(vec3(0.40, 0.37, 0.36), vec3(0.33, 0.20, 0.19), smoothstep(5.5, 13.0, abs(u)));
        float shade = (0.25 + 0.75 * smoothstep(0.0, 6.2, lid - vEye.y))
                    * (1.0 - 0.35 * smoothstep(5.5, 14.3, abs(u)))
                    * (0.61 + 0.39 * smoothstep(-5.7, -3.8, vEye.y));
        float sideView = 1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition)));
        shade *= 1.0 - 0.32 * sideView;
        diffuseColor.rgb = mix(chestnut, sclera, smoothstep(5.82, 6.68, r)) * shade;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        reflectedLight.indirectSpecular *= 0.18;
        reflectedLight.directSpecular *= 0.22;
        // A steeper corneal curvature over the iris keeps the glint
        // inside the pupil region even in a three-quarter view.
        vec3 view = normalize(vViewPosition);
        vec3 halfKey = normalize(view + mat3(viewMatrix) * vec3(0.42, 0.47, 0.86));
        vec3 cornea = normalize(normal + vec3(iris * 0.064, 0.0));
        float glint = pow(max(dot(halfKey, cornea), 0.0), 380.0);
        float bounce = pow(max(dot(normalize(halfKey + vec3(-0.15, -0.07, 0.0)), cornea), 0.0), 760.0);
        float reflection = pow(max(dot(halfKey, cornea), 0.0), 48.0);
        reflectedLight.directSpecular += vec3(1.0, 0.97, 0.96) * (2.0 * glint + 0.25 * bounce + 0.07 * reflection) * (1.0 - smoothstep(5.4, 6.2, r));
        reflectedLight.indirectSpecular += shade * vec3(0.014, 0.010, 0.010);`,
      );
  };
  material.customProgramCacheKey = () => 'hms-cornea-v4';
}

// The halfway pose follows the convex cornea. A linear blend alone would
// drive both the upper lid and the lash line through the eyeball.
function blinkDriver(mesh: THREE.SkinnedMesh) {
  const weights = mesh.morphTargetInfluences;
  const blink = mesh.morphTargetDictionary?.eyeBlink;
  const arc = mesh.morphTargetDictionary?.lidArc;
  if (!weights || blink == null || arc == null) return;
  return (value: number) => {
    weights[blink] = value;
    weights[arc] = 4 * value * (1 - value);
  };
}

export interface MusePortrait {
  mask: THREE.Group;
  animate: (time: number, walking: boolean) => void;
  dispose: () => void;
}

export async function preparePortrait(root: THREE.Object3D): Promise<MusePortrait | undefined> {
  const skin = root.getObjectByName('StudioFemaleBodyMesh') as THREE.SkinnedMesh | undefined;
  const eyes = root.getObjectByName('StudioFemale_Eyes') as THREE.SkinnedMesh | undefined;
  const brows = root.getObjectByName('StudioFemale_Brows') as THREE.SkinnedMesh | undefined;
  const hair = root.getObjectByName('StudioFemale_Hair') as THREE.SkinnedMesh | undefined;
  if (!skin?.isSkinnedMesh || !eyes?.isSkinnedMesh || !brows?.isSkinnedMesh) return;
  const lids = blinkDriver(skin);
  const lashes = blinkDriver(brows);
  if (!lids || !lashes) return;

  const gaze = new THREE.Vector2();
  const url = new URL('../assets/muse-face.jpg', import.meta.url);
  const complexion = await new THREE.TextureLoader().loadAsync(url.href);
  complexion.flipY = false;
  complexion.colorSpace = THREE.SRGBColorSpace;
  complexion.anisotropy = 4;
  shadeFace(skin.material as THREE.MeshStandardMaterial, complexion);
  buildEyes(eyes, gaze);
  brows.material = new THREE.MeshBasicMaterial({ color: '#2b1718', side: THREE.DoubleSide });
  brows.castShadow = false;
  if (hair?.isSkinnedMesh) {
    styleMuseHair(hair);
  }

  const animate: MusePortrait['animate'] = (time, walking) => {
    if (hair?.morphTargetInfluences) {
      const phase = time * 2 * Math.PI;
      hair.morphTargetInfluences[0] = walking ? Math.sin(phase) : 0;
      hair.morphTargetInfluences[1] = walking ? Math.cos(phase) : 0;
    }
    const t = time % 12.6;
    const d = Math.min(Math.abs(t - 3.18), Math.abs(t - 7.62), Math.abs(t - 10.94));
    const blink = 1 - smooth(d, 0.018, 0.125);
    lids(blink);
    lashes(blink);
    gaze.set(
      0.17 * Math.sin(time * 0.84) + 0.14 * Math.tanh(Math.sin(time * 1.54) * 8.0),
      0.095 * Math.sin(time * 1.07) - 0.36 - 0.72 * blink,
    );
  };
  return { mask: buildMask(eyes), animate, dispose: () => complexion.dispose() };
}
