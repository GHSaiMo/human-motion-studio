import * as THREE from 'three';

/**
 * Generates crisp procedural micro-textures (woven twill normal map & roughness map)
 * in-memory so garments look tactile up close without external downloads.
 */
export function createFabricWeaveTextures(): {
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const size = 512;

  const nCanvas = document.createElement('canvas');
  nCanvas.width = size;
  nCanvas.height = size;
  const nCtx = nCanvas.getContext('2d')!;
  const nImg = nCtx.createImageData(size, size);

  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;
  const rImg = rCtx.createImageData(size, size);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const freq = 48;
      const warp = Math.sin(u * freq);
      const weft = Math.sin(v * freq);
      const twill = Math.sin((u + v) * (freq * 0.5));
      const dX = Math.cos(u * freq) * 0.28 + Math.cos((u + v) * (freq * 0.5)) * 0.20;
      const dY = Math.cos(v * freq) * 0.28 + Math.cos((u + v) * (freq * 0.5)) * 0.20;

      const nx = Math.max(-1, Math.min(1, dX * 0.36));
      const ny = Math.max(-1, Math.min(1, dY * 0.36));
      const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));

      nImg.data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      nImg.data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      nImg.data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      nImg.data[idx + 3] = 255;

      const grain = 0.87 + 0.06 * warp * weft + 0.05 * twill;
      const rVal = Math.max(0, Math.min(255, Math.round(grain * 255)));
      rImg.data[idx] = rVal;
      rImg.data[idx + 1] = rVal;
      rImg.data[idx + 2] = rVal;
      rImg.data[idx + 3] = 255;
    }
  }

  nCtx.putImageData(nImg, 0, 0);
  rCtx.putImageData(rImg, 0, 0);

  const normalMap = new THREE.CanvasTexture(nCanvas);
  normalMap.wrapS = THREE.RepeatWrapping;
  normalMap.wrapT = THREE.RepeatWrapping;
  normalMap.repeat.set(5, 5);
  normalMap.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(5, 5);
  roughnessMap.anisotropy = 8;

  return { normalMap, roughnessMap };
}

/**
 * Generates a high-resolution tailored pleated-skirt fabric albedo texture with
 * woven wool-serge micro-texture, subtle waistband stitching, and twin hem trim stripes.
 */
export function createPleatedSkirtMap(
  baseHex: string,
  stripeHex: string,
  showTwinStripes = true,
  pressedPleats = 0,
): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const base = new THREE.Color(baseHex);
  const darker = base.clone().multiplyScalar(0.84);
  const lighter = pressedPleats
    ? base.clone().multiplyScalar(1.05)
    : base.clone().lerp(new THREE.Color('#ffffff'), 0.08);

  // Base vertical subtle fabric tone gradient (slightly deeper at waistband shadow)
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0.0, `#${darker.getHexString()}`);
  grad.addColorStop(0.14, `#${base.getHexString()}`);
  grad.addColorStop(0.85, `#${base.getHexString()}`);
  grad.addColorStop(1.0, `#${lighter.getHexString()}`);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Fine diagonal wool-serge weave texture lines
  ctx.save();
  ctx.globalAlpha = 0.055;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1;
  for (let i = -h; i < w + h; i += 6) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + h, h);
    ctx.stroke();
  }
  ctx.restore();

  // Match the crease shadow and pressed edge to the five-column knife fold.
  // They stay registered to the weave even when the cloth stretches over a knee.
  if (pressedPleats) {
    const pitch = w / pressedPleats;
    for (let i = 0; i < pressedPleats; i++) {
      const x = i * pitch;
      const fold = ctx.createLinearGradient(x, 0, x + pitch, 0);
      fold.addColorStop(0, 'rgba(0, 4, 15, 0.5)');
      fold.addColorStop(0.18, 'rgba(0, 4, 15, 0.24)');
      fold.addColorStop(0.2, 'rgba(222, 231, 255, 0.09)');
      fold.addColorStop(0.28, 'rgba(222, 231, 255, 0.02)');
      fold.addColorStop(0.75, 'rgba(0, 4, 15, 0.06)');
      fold.addColorStop(1, 'rgba(0, 4, 15, 0.5)');
      ctx.fillStyle = fold;
      ctx.fillRect(x, Math.round(h * 0.13), pitch, h);
    }
  }

  // Subtle waistband top-stitching seam around v = 0.13
  ctx.fillStyle = 'rgba(0, 0, 0, 0.22)';
  ctx.fillRect(0, Math.round(h * 0.125), w, 3);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.fillRect(0, Math.round(h * 0.132), w, 2);

  // Crisp twin atelier / varsity trim stripes near hem (UV v = 0 at top -> v = 1 at bottom;
  // note CanvasTexture has flipY = true by default, so y = (1 - v) * h).
  // Here garmentBuilder assigns v = 0 at waistband and v = 1 at hem, with flipY = false
  // so y = 0 is waistband and y = h is hem directly!
  if (showTwinStripes) {
    const stripeCol = new THREE.Color(stripeHex);
    ctx.fillStyle = `#${stripeCol.getHexString()}`;
    // Upper trim stripe (v ~ 0.87)
    ctx.fillRect(0, Math.round(h * 0.865), w, Math.round(h * 0.018));
    // Lower trim stripe (v ~ 0.915)
    ctx.fillRect(0, Math.round(h * 0.912), w, Math.round(h * 0.018));

    // Tiny woven shadow edges flanking stripes for tactile stitched depth
    ctx.fillStyle = 'rgba(0, 0, 0, 0.24)';
    ctx.fillRect(0, Math.round(h * 0.862), w, 2);
    ctx.fillRect(0, Math.round(h * 0.884), w, 2);
    ctx.fillRect(0, Math.round(h * 0.909), w, 2);
    ctx.fillRect(0, Math.round(h * 0.931), w, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates a subtle radial studio floor shadow-vignette texture for clean cyclorama grounding.
 */
export function createStudioFloorTexture(isDark: boolean): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createRadialGradient(
    size * 0.5,
    size * 0.5,
    size * 0.02,
    size * 0.5,
    size * 0.5,
    size * 0.5,
  );
  if (isDark) {
    grad.addColorStop(0, '#22262f');
    grad.addColorStop(0.55, '#191c23');
    grad.addColorStop(1, '#14171c');
  } else {
    grad.addColorStop(0, '#ece7e0');
    grad.addColorStop(0.55, '#dfd9d1');
    grad.addColorStop(1, '#d6cfc6');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export interface StockingShaderUniforms {
  uSssIntensity: { value: number };
  uStockingDenier: { value: number }; // 0.0 = no nylon layer, ~0.45 = 15D sheer, ~0.85 = 30D, ~1.8 = 60D velvet
  uStockingColor: { value: THREE.Color };
  uStockingSheen: { value: number }; // 0..1 silky nylon highlight
  uStockingPattern: { value: number }; // 0 = plain, 1 = sheer diamond net, 2 = knee socks, 3 = sports socks
}

/**
 * Injects warm dual-lobe subsurface scattering (SSS) wrap illumination into a Three.js
 * skin material via `onBeforeCompile`.
 */
export function applySkinSubsurfaceShader(
  material: THREE.MeshStandardMaterial,
  intensity = 0.4,
): { uniform: { value: number } } {
  const sssUniform = { value: intensity };
  material.userData.sssIntensity = sssUniform;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSssIntensity = sssUniform;
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      `#include <common>
      uniform float uSssIntensity;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>
      #if NUM_DIR_LIGHTS > 0
      {
        vec3 sssNormal = normalize(normal);
        vec3 sssView = normalize(vViewPosition);
        vec3 sssLightDir = normalize(directionalLights[0].direction);
        float ndl = dot(sssNormal, sssLightDir);
        float wrapBand = smoothstep(-0.48, 0.38, ndl) * (1.0 - smoothstep(0.18, 0.92, ndl));
        float rim = pow(1.0 - clamp(dot(sssNormal, sssView), 0.0, 1.0), 2.5);
        vec3 scatterTint = vec3(0.96, 0.43, 0.31);
        reflectedLight.directDiffuse += diffuseColor.rgb * scatterTint * (wrapBand * 0.38 + rim * 0.14) * uSssIntensity;
      }
      #endif`,
    );
  };
  material.customProgramCacheKey = () => 'hms-skin-sss-v1';
  material.needsUpdate = true;

  return { uniform: sssUniform };
}

/**
 * Physically-based sheer nylon stocking + dermal SSS shader for leg skin surfaces.
 *
 * Optics model:
 * - View-dependent optical fiber path length `L = 1 / max(dot(N, V), eps)^0.88`
 * - Beer-Lambert transmittance `T = exp(-denier * L)`: front-facing skin shows warm skin
 *   clearly through the weave while grazing contours deepen into velvety nylon fiber density.
 * - Optional sheer diamond micro-net pattern + anisotropic nylon sheen along leg curvature.
 */
export function applyLegStockingShader(
  material: THREE.MeshStandardMaterial,
  initial: {
    sssIntensity?: number;
    denier?: number;
    color?: string;
    sheen?: number;
    pattern?: number;
  } = {},
): StockingShaderUniforms {
  const uniforms: StockingShaderUniforms = {
    uSssIntensity: { value: initial.sssIntensity ?? 0.36 },
    uStockingDenier: { value: initial.denier ?? 0.52 },
    uStockingColor: { value: new THREE.Color(initial.color ?? '#141519') },
    uStockingSheen: { value: initial.sheen ?? 0.48 },
    uStockingPattern: { value: initial.pattern ?? 0.0 },
  };
  material.userData.sssIntensity = uniforms.uSssIntensity;
  material.userData.stockingUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSssIntensity = uniforms.uSssIntensity;
    shader.uniforms.uStockingDenier = uniforms.uStockingDenier;
    shader.uniforms.uStockingColor = uniforms.uStockingColor;
    shader.uniforms.uStockingSheen = uniforms.uStockingSheen;
    shader.uniforms.uStockingPattern = uniforms.uStockingPattern;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec2 vStockingUv;
        varying vec3 vStockingLeg;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
        vStockingUv = uv;
        vStockingLeg = position * 1000.0;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uSssIntensity;
        uniform float uStockingDenier;
        uniform vec3 uStockingColor;
        uniform float uStockingSheen;
        uniform float uStockingPattern;
        varying vec2 vStockingUv;
        varying vec3 vStockingLeg;`,
      )
      .replace(
        '#include <color_fragment>',
        `// The fitted garment pass may mask hosiery at the leg openings.
        float stockingCoverage = 1.;
        bool stageFishnet = false;
        #include <color_fragment>
        // Store pure skin albedo before stocking attenuation
        vec3 baseSkinRgb = diffuseColor.rgb;
        float cotton = 0.;
        if (uStockingPattern > 1.5 && stockingCoverage > .001) {
          // Bind-space calf axis in mm. Tilt the cuff with each shin and
          // fade the knitted ribs out once they fall below pixel resolution.
          float x = abs(vStockingLeg.x) - 138.;
          float z = vStockingLeg.z - 24.;
          float y = vStockingLeg.y - .13 * x;
          bool sport = uStockingPattern > 2.5;
          if (sport) y += 96.;
          float aa = clamp(.55 * fwidth(y), .28, 3.);
          cotton = 1. - smoothstep(356. - aa, 356. + aa, y);
          float cuff = smoothstep(332. - aa, 332. + aa, y);
          float phase = 64. * atan(x, z);
          float rib = cos(phase) * (1. - smoothstep(1., 3.14, fwidth(phase)));
          float seam = 1. - smoothstep(.7 - aa, .7 + aa, abs(y - 332.));
          float knit = 1. + cuff * (.10 + .18 * rib) - .22 * seam;
          diffuseColor.rgb *= .82 + .18 * smoothstep(356. - aa, 358. + aa, y);
          vec3 yarn = uStockingColor;
          if (sport) {
            float red = 1. - smoothstep(5. - aa, 5. + aa, abs(y - 342.));
            float navy = 1. - smoothstep(3. - aa, 3. + aa, abs(y - 328.));
            yarn = mix(mix(yarn, vec3(.66, .007, .034), red), vec3(.012,.022,.057), navy);
          }
          diffuseColor.rgb = mix(diffuseColor.rgb, yarn * knit, cotton * stockingCoverage);
        }`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        material.roughness = mix(material.roughness, .87, cotton);
        material.specularColor *= mix(1., uStockingSheen, cotton);`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        {
          vec3 legN = normalize(normal);
          vec3 legV = normalize(vViewPosition);
          float ndv = clamp(abs(dot(legN, legV)), 0.04, 1.0);

          // 1. Underlying warm dermal SSS on bare skin
          #if NUM_DIR_LIGHTS > 0
          {
            vec3 lDir = normalize(directionalLights[0].direction);
            float ndl = dot(legN, lDir);
            float wrapBand = smoothstep(-0.45, 0.35, ndl) * (1.0 - smoothstep(0.15, 0.9, ndl));
            float sssAtten = exp(-uStockingDenier * 0.9) * (1. - cotton);
            reflectedLight.directDiffuse += baseSkinRgb * vec3(0.95, 0.36, 0.24) * wrapBand * 0.38 * uSssIntensity * sssAtten;
          }
          #endif

          // 2. Physically-based sheer nylon optical path attenuation (Beer-Lambert + Fresnel)
          if (uStockingDenier > 0.001 && stockingCoverage > .001) {
            // Stronger grazing optical thickness gives classic luminous center + deep velvet edge contour
            float opticalPath = 1.0 / pow(ndv, 1.12);
            float denierEffective = uStockingDenier;

            // Optional fine diamond micro-mesh pattern
            if (stageFishnet) {
              // Wrap two families of threads around the calf and thigh.
              // Fixed integer repeats meet at the back seam, and filtering
              // each thread by its projected footprint avoids crawling dots.
              float y = vStockingLeg.y;
              float cx = 157. - .09 * max(0., y - 178.) - .092 * max(0., y - 335.);
              float cz = 21. + 32. * smoothstep(342., 441., y) - 31. * smoothstep(605., 746., y);
              float u = (22. / (2. * PI)) * atan(abs(vStockingLeg.x) - cx, vStockingLeg.z - cz);
              float v = .044 * y + .021 * min(y, 380.);
              vec2 grid = vec2(u + v, u - v);
              vec2 cell = abs(fract(grid + .5) - .5);
              vec2 w = clamp(fwidth(grid), .002, 1.);
              vec2 line = clamp((.5 * w + .05 - cell) / w, 0., 1.);
              line = min(line, .1 / w);
              line = mix(line, vec2(.1), smoothstep(vec2(.45), vec2(1.), w));
              float yarn = line.x + line.y - line.x * line.y;
              float opacity = mix(.38, 1., smoothstep(28., 110., y));
              denierEffective *= mix(.82, .49 + 2.75 * yarn, opacity);
            } else if (uStockingPattern > 0.5) {
              vec2 gridUv = vStockingUv * vec2(170.0, 170.0);
              vec2 rotUv = vec2(gridUv.x + gridUv.y, gridUv.x - gridUv.y);
              vec2 cell = abs(fract(rotUv) - 0.5);
              float threadDist = min(cell.x, cell.y);
              float threadMask = 1.0 - smoothstep(0.06, 0.14, threadDist);
              denierEffective = mix(uStockingDenier * 0.34, uStockingDenier * 2.05, threadMask);
            } else {
              float microKnit = sin(vStockingUv.x * 900.0) * sin(vStockingUv.y * 900.0) * 0.03;
              denierEffective = max(0.02, denierEffective * (1.0 + microKnit));
            }

            float transmittance = exp(-denierEffective * opticalPath * 0.88);
            float skinReveal = clamp(transmittance, 0.015, 0.94);
            // Warm slightly desaturated dermal light attenuated through nylon weave
            vec3 skinLit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) * vec3(0.95, 0.91, 0.89);
            vec3 nylonLit = uStockingColor * (0.20 + 0.55 * clamp(ndv * 0.6 + 0.4, 0.0, 1.0));

            vec3 combinedDiffuse = mix(nylonLit, skinLit, skinReveal);
            reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse, combinedDiffuse * 0.72, stockingCoverage);
            reflectedLight.indirectDiffuse = mix(reflectedLight.indirectDiffuse, combinedDiffuse * 0.28, stockingCoverage);

            // Silky nylon sheen along front thigh/shin highlight ridge & soft contour rim
            float nylonFresnel = pow(1.0 - ndv, 2.0);
            #if NUM_DIR_LIGHTS > 0
            {
              vec3 hVec = normalize(normalize(directionalLights[0].direction) + legV);
              float ndh = clamp(dot(legN, hVec), 0.0, 1.0);
              float silkLobe = pow(ndh, 28.0) * 0.44 + pow(ndh, 7.0) * 0.16;
              vec3 sheenTint = mix(uStockingColor + vec3(0.32), vec3(0.96, 0.93, 0.95), 0.6);
              reflectedLight.directSpecular += sheenTint * (silkLobe + nylonFresnel * 0.30) * uStockingSheen * stockingCoverage;
            }
            #endif
          }
        }`,
      );
  };
  material.customProgramCacheKey = () => 'hms-leg-stocking-v2';
  material.needsUpdate = true;

  return uniforms;
}
