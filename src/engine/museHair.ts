import * as THREE from 'three';

const { smoothstep } = THREE.MathUtils;
const { Vector3, CatmullRomCurve3 } = THREE;
type Point = [number, number, number];

// Guides from the forehead to the nape on one half of the head. Bind-space
// millimetres, relative to y=1.4 m. The first control point is on the part.
const guides: Point[][] = [
  [
    [0, 61, 110], [13, 63, 111], [27, 56, 108], [43, 40, 99], [54, 18, 84],
    [61, -10, 65], [66, 2, 50], [66, -23, 17], [61, -60, 16], [63, -98, -5],
    [72, -129, -43], [83, -162, -68], [75, -196, -80], [87, -226, -82], [79, -247, -79],
  ],
  [
    [0, 81, 102], [16, 84, 111], [34, 76, 111], [52, 57, 99], [64, 34, 84],
    [72, 13, 67], [74, 6, 32], [72, -24, 7], [72, -58, 13], [70, -97, -6],
    [80, -128, -45], [95, -162, -64], [85, -197, -81], [96, -232, -85], [87, -263, -82],
  ],
  [
    [0, 95, 89], [20, 100, 103], [42, 89, 99], [60, 68, 85], [72, 48, 64],
    [78, 25, 44], [79, 6, 15], [78, -24, -1], [82, -56, 2], [81, -94, -17],
    [91, -131, -51], [101, -166, -68], [92, -206, -84], [100, -238, -88], [89, -276, -86],
  ],
  [
    [0, 108, 67], [21, 112, 80], [46, 100, 75], [65, 80, 61], [76, 50, 40],
    [80, 26, 19], [82, 5, 1], [84, -22, -12], [88, -56, -17], [89, -96, -32],
    [97, -134, -59], [103, -166, -78], [94, -204, -94], [100, -246, -95], [85, -288, -91],
  ],
  [
    [0, 115, 46], [20, 116, 47], [43, 104, 39], [62, 81, 29], [73, 48, 14],
    [78, 25, -4], [79, 2, -18], [82, -25, -25], [87, -60, -35], [86, -98, -49],
    [93, -134, -76], [93, -168, -97], [83, -212, -110], [88, -251, -109], [73, -296, -97],
  ],
  [
    [0, 115, 36], [17, 115, 23], [33, 102, 2], [46, 73, -13], [54, 46, -26],
    [59, 21, -35], [61, -2, -42], [65, -28, -46], [69, -62, -54], [65, -100, -71],
    [70, -138, -97], [65, -171, -113], [53, -210, -122], [63, -261, -122], [41, -303, -113],
  ],
  [
    [0, 115, 29], [0, 110, 7], [0, 93, -15], [0, 65, -31], [0, 42, -43],
    [0, 18, -50], [0, -6, -51], [0, -33, -55], [0, -65, -64], [0, -104, -80],
    [0, -140, -104], [0, -172, -117], [0, -210, -126], [0, -264, -128], [0, -308, -113],
  ],
];

function hairGeometry(skeleton: THREE.Skeleton): THREE.BufferGeometry | undefined {
  const joint = (name: string) => skeleton.bones.findIndex(b => b.name.endsWith(name));
  const head = joint('Head');
  const neck = joint('Neck');
  const spine = joint('Spine2');
  const shoulders = [joint('RightShoulder'), joint('LeftShoulder')];
  const arms = [joint('RightArm'), joint('LeftArm')];
  if (Math.min(head, neck, spine, ...shoulders, ...arms) < 0) return;

  const positions: number[] = [], tangents: number[] = [], strands: number[] = [];
  const weights: number[] = [], joints: number[] = [], shell: number[] = [], wisps: number[] = [];
  let seed = 1347;
  const rand = () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  // Store the longitudinal tangent of each ribbon so reflections follow
  // the curls even as the head turns relative to the shoulders.
  function ribbon(rows: number, cols: number, width: number, sample: (u: number, t: number) => THREE.Vector3) {
    const faces = cols === 1 ? wisps : shell;
    const base = positions.length / 3;
    const phase = rand() * 128;
    const points: THREE.Vector3[] = [];
    for (let j = 0; j <= rows; j++) {
      for (let i = 0; i <= cols; i++) {
        const p = sample(i / cols, j / rows);
        points.push(p);
        positions.push(p.x / 1000, 1.4 + p.y / 1000, p.z / 1000);
        // Taper the head weight into the neck, then follow the shoulder
        // beneath each lock. Tips return to the spine so lifting an arm
        // doesn't swing the whole length of the hair with it.
        const side = p.x > 0 ? 1 : 0;
        const h = smoothstep(p.y, -134, -38);
        const n = (1 - h) * smoothstep(p.y, -163, -63);
        const torso = Math.max(0, 1 - h - n);
        const across = smoothstep(Math.abs(p.x), 20, 100);
        const drape = torso * smoothstep(p.y, -263, -175);
        const shoulder = drape * 0.33 * smoothstep(Math.abs(p.x), 22, 63);
        // The arm influence starts where the head influence reaches zero.
        const arm = drape * across * (0.03 + 0.17 * smoothstep(p.z, 0, 65)) * (1 - smoothstep(p.y, -170, -134));
        joints.push(h > 0 ? head : arms[side], neck, spine, shoulders[side]);
        weights.push(h + arm, n, torso - shoulder - arm, shoulder);
        strands.push(i / cols, j / rows, width, phase);
        if (j && i) {
          const d = base + points.length - 1;
          const b = d - (cols + 1);
          faces.push(b - 1, d - 1, d, b - 1, d, b);
        }
      }
    }
    const dir = new Vector3();
    for (let i = 0; i < points.length; i++) {
      dir.subVectors(points[i + cols + 1] ?? points[i], points[i - cols - 1] ?? points[i]).normalize();
      tangents.push(dir.x, dir.y, dir.z);
    }
  }

  // Interpolate the groom across the head. Shifting the first few knots
  // makes a narrow, off-centre part, broader on the left side.
  for (const side of [-1, 1]) {
    const curves = guides.map((points, i) => {
      const path = points.map(([x, y, z], j) => {
        const part = (1 - smoothstep(j, 0, 4)) * (1 - smoothstep(i, 2, 5));
        const sweep = 3 * smoothstep(j, 0, 2) * (1 - smoothstep(j, 2, 5));
        return new Vector3(
          x * side - sweep + part * (10 + i * 3.35),
          y - part * (side * 3 + 1.5) * Math.min(1, j) - Math.max(0, -y - 138) * 0.98,
          z - 12 * smoothstep(j, 9, 13),
        );
      });
      return new CatmullRomCurve3(path, false, 'catmullrom');
    });
    const across = new CatmullRomCurve3(curves.map(() => new Vector3()), false, 'catmullrom');
    let previousT = -1;
    function surface(u: number, t: number) {
      if (t !== previousT) {
        curves.forEach((curve, i) => curve.getPoint(t, across.points[i]));
        previousT = t;
      }
      return across.getPoint(THREE.MathUtils.clamp(u, 0, 1));
    }

    // A negative width marks the continuous underlayer. The outer ribbons
    // use their positive width in millimetres to scale the fibre pattern.
    ribbon(62, 31, -160, (u, t) => surface(u, t * (0.87 + 0.038 * Math.sin(u * 19))));
    for (let k = 0; k < 29; k++) {
      const c = (k + 0.25 + rand() * 0.5) / 29;
      const w = 0.037 + rand() * 0.081;
      const phase = rand() * Math.PI * 2;
      const lift = 1 + rand() * 3.65;
      const len = 0.91 + 0.09 * rand();
      ribbon(64, 3, 175 * w, (u, t) => {
        const tip = smoothstep(t, 0.74, 1);
        const lane = c + 0.017 * Math.sin(12 * t + phase) * (0.26 + t);
        const p = surface(lane + (u - 0.5) * w * (1 - 0.9 * tip), t * len);
        const out = new Vector3(p.x, Math.max(0, p.y), p.z - 46).normalize();
        const ridge = lift * (0.6 + 0.4 * Math.sin(15 * t + phase)) + 1.1 * Math.sin(u * Math.PI);
        p.addScaledVector(out, ridge * (0.08 + 0.92 * smoothstep(t, 0, 0.24)));
        p.x += side * 6 * Math.sin(18 * t + phase) * smoothstep(t, 0.42, 0.8);
        return p;
      });
    }

    // Short, staggered roots soften the junction of the two guide surfaces.
    for (let k = 0; k < 65; k++) {
      const lane = rand() * 0.76;
      const length = 0.028 + 0.085 * rand();
      const width = 0.22 + rand() * 0.66;
      const lift = 1.1 + rand() * 2;
      const reach = rand() * 4;
      ribbon(11, 1, width, (u, t) => {
        const p = surface(lane + 0.025 * t, t * length);
        const n = new Vector3(p.x, p.y, p.z - 46).normalize();
        p.x -= side * reach * (1 - t);
        p.addScaledVector(n, lift * Math.sin(Math.PI * t) + 0.38);
        p.y += n.z * (u - 0.5) * width;
        p.z -= n.y * (u - 0.5) * width;
        return p;
      });
    }

    // Fine root hairs blend the hairline into the temples.
    for (let k = 0; k < 29; k++) {
      const start = 0.008 + 0.205 * rand();
      const width = 0.25 + 1.38 * rand();
      const bend = 2.1 + rand() * 6;
      const span = 0.08 + 0.19 * rand();
      const sweep = new Vector3(-side * 0.42, -0.63, 0.56);
      ribbon(16, 1, width, (u, t) => {
        const p = surface(0, start + span * t);
        p.addScaledVector(sweep, bend * Math.sin(t * Math.PI) + (u - 0.5) * width);
        p.x += side * Math.sin(t * Math.PI) * 2.25;
        p.z += 0.92 * Math.sin(t * 7 + start);
        return p;
      });
    }

    // Fine flyaways along the silhouette.
    for (let k = 0; k < 16; k++) {
      const r = rand();
      const start = 0.09 + 0.34 * rand();
      const lift = 5 + 8 * rand();
      const phase = rand() * Math.PI * 2;
      ribbon(24, 1, 0.27 + rand() * 0.68, (u, t) => {
        const p = surface(r, start + 0.48 * t);
        const out = new Vector3(p.x, Math.max(0, p.y), p.z - 46).normalize();
        p.addScaledVector(out, lift * Math.sin(t * Math.PI) + 2.7 * Math.sin(t * 10 + phase) + (u - 0.5) * 0.7);
        return p;
      });
    }

    // Sweep the outer layers behind the shoulders, leaving the collar clear.
    for (let k = 0; k < 24; k++) {
      const r = rand() * 2 - 1;
      const width = k < 16 ? 17 + rand() * 12 : 0.9 + rand() * 6;
      const phase = rand() * Math.PI * 2;
      const len = 0.78 + 0.18 * rand() - 0.033 * side;
      const turn = rand() * 3;
      const path = [
        [66, -9, 14], [74, -41, 8], [77, -78, -7], [77, -109, -29], [78, -145, -58],
        [78, -180, -83], [80, -230, -97], [74, -285, -102], [78, -338, -110],
        [67, -400, -112], [54, -498, -98],
      ].map(([x, y, z], j) => {
        const fall = smoothstep(j, 0.5, 3);
        const wave = 16 * r + 6 * Math.sin(j + phase) + 5 * side * Math.sin(j * 1.2);
        return new Vector3(
          side * (x + wave * fall), y,
          z + 7 * Math.cos(j + phase) + - fall * 8 * Math.sin(turn),
        );
      });
      const curve = new CatmullRomCurve3(path);
      ribbon(32, k >= 16 ? 1 : 3, width, (u, t) => {
        const p = curve.getPoint(t * len);
        const f = width * (u - 0.5) * (1 - 0.98 * smoothstep(t, 0.59, 1));
        const angle = 0.52 * Math.cos(10 * t + phase) + 0.58 * (turn - 1.5);
        p.x += side * (f * Math.cos(angle) + 7 * Math.cos(16 * t + phase));
        p.z += f * Math.sin(angle) + 3 * Math.sin(u * Math.PI);
        return p;
      });
    }

    // Fill the narrow gap between the hairline behind the ear and the
    // loose layers with softer vertical strands.
    for (let k = 0; k < 14; k++) {
      const lane = rand();
      const width = 7 + 10 * rand();
      const path = [
        [68, 25, 40], [72, 8, 22], [72, -16, 13], [72, -48, 10],
        [78, -83, -8], [80, -125, -40], [88, -148, -59], [85, -192, -77],
      ].map(([x, y, z], j) => new Vector3(side * (x + 12 * lane + 2 * Math.sin(j + k)),
        y, z + 10 - 41 * lane + 3 * rand()));
      const curve = new CatmullRomCurve3(path);
      ribbon(32, 3, width, (u, t) => {
        const p = curve.getPoint(t);
        const f = width * (u - 0.5) * Math.sin(t * Math.PI) ** 0.5;
        p.z += f;
        p.x += side * f * 0.35;
        return p;
      });
    }

    // Taper the short sideburns into the temple in front of the ear.
    for (let k = 0; k < 13; k++) {
      const r = rand();
      const width = 0.8 + rand() * 1.2;
      const path = [
        [52, 31, 83], [59, 9, 81 - 10 * r], [62, -5, 75 - 10 * r],
        [63, -12 - 4 * r, 72 - 10 * r], [63, -14 - 8 * r, 69 - 10 * r],
      ].map(([x, y, z]) => new Vector3(side * (x + rand() * 2), y, z));
      const curve = new CatmullRomCurve3(path);
      ribbon(15, 1, width, (u, t) => {
        const p = curve.getPoint(t);
        p.z += (u - 0.5) * width * (1 - t * t);
        p.x -= side * (u - 0.5) * width * 0.24;
        return p;
      });
    }

    // A few fine locks frame the face. The inner hairs sweep from the part
    // past the outer brow before curling away from the cheekbone.
    for (let k = 0; k < 39; k++) {
      const r = (Math.floor(k / 9) + 0.83 * rand()) / 4.83;
      const width = k % 6 === 3 ? 1.2 + rand() : 0.34 + rand() * 0.74;
      const curl = 7 * rand();
      const fall = 22 * rand();
      const path = [
        [15 + side * 4, 66, 103], [25 + 9 * r, 57, 110 - 4 * r],
        [37 + 13 * r, 40, 113 - 16 * r], [44 + 15 * r, 22, 118 - 28 * r],
        [49 + 13 * r, 1, 116 - 37 * r], [51 + 14 * r, -20, 114 - 36 * r],
        [53 + 14 * r + 0.6 * curl, -43, 101 - 30 * r], [66 + 7 * r, -66 - fall, 86 - 23 * r],
        [57 + 12 * r - curl, -105 - fall, 84 - 17 * r],
      ].map(([x, y, z], j) => new Vector3(side * (x + 1.02 * Math.sin(j + curl)) + 1.28 * Math.sin(j), y, z + rand() * 3));
      const curve = new CatmullRomCurve3(path);
      const len = 0.62 + 0.38 * rand();
      ribbon(36, 1, width, (u, t) => {
        const p = curve.getPoint(t * len);
        const f = width * (u - 0.5) * (1 - 0.79 * smoothstep(t, 0.57, 1));
        p.x += f * side;
        p.z += f * (0.35 * Math.sin(9 * t + curl) - 0.85);
        return p;
      });
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(shell.concat(wisps));
  geometry.addGroup(0, shell.length, 0);
  geometry.addGroup(shell.length, wisps.length, 1);
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(joints, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(weights, 4));
  geometry.setAttribute('strand', new THREE.Float32BufferAttribute(strands, 4));
  geometry.setAttribute('flow', new THREE.Float32BufferAttribute(tangents, 3));
  // Two relative shapes form a travelling wave. Keeping it in the mesh
  // also moves the tips in depth and shadow passes, without CPU reskinning.
  const wave = [new Float32Array(positions.length), new Float32Array(positions.length)];
  for (let i = 0; i < positions.length; i += 3) {
    const t = smoothstep(1.345 - positions[i + 1], 0, 0.38);
    const lag = t * 2.1 + positions[i] * 3.7;
    wave[0][i] = 0.067 * t * Math.cos(lag);
    wave[1][i] = -0.067 * t * Math.sin(lag);
    wave[0][i + 2] = -0.006 * t * Math.sin(lag);
    wave[1][i + 2] = -0.006 * t * Math.cos(lag);
  }
  geometry.morphTargetsRelative = true;
  geometry.morphAttributes.position = wave.map(data => new THREE.BufferAttribute(data, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export function styleMuseHair(mesh: THREE.SkinnedMesh): void {
  const mat = mesh.material as THREE.MeshPhysicalMaterial;
  if (!mat.isMeshPhysicalMaterial) return;
  const geometry = hairGeometry(mesh.skeleton);
  if (!geometry) return;
  mesh.geometry = geometry;
  mesh.updateMorphTargets();
  mat.map = mat.normalMap = mat.roughnessMap = mat.metalnessMap = null;
  mat.sheen = 0;
  mat.roughness = 0.75;
  mat.specularIntensity = 0.025;
  mat.side = THREE.DoubleSide;
  mat.onBeforeCompile = shader => {
    const varyings = 'varying vec4 vStrand; varying vec3 vFlow;';
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        ${varyings}
        attribute vec4 strand;
        attribute vec3 flow;`)
      .replace('#include <skinnormal_vertex>', `#include <skinnormal_vertex>
        vStrand = strand;
        vFlow = normalize(mat3(modelViewMatrix) * mat3(skinMatrix) * flow);`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${varyings}
        float hash1(float x) { float n = fract(x * .1031); n *= n + 31.32; return fract(n * (n + n)); }
        float fiber(float x) {
          float n = floor(x);
          float f = smoothstep(0., 1., fract(x));
          return mix(mix(hash1(n), hash1(n + 1.), f), .5, smoothstep(.3, 2., fwidth(x)));
        }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float t = vStrand.y;
        float id = vStrand.w;
        float w = abs(vStrand.z);
        float x = w * vStrand.x + id + .23 * sin(22.*t + id);
        float clump = fiber(x * .48);
        float strandTone = fiber(2.6 * x);
        float filaments = fiber(x * 7.3);
        float density = .14 + .33*clump + .82*strandTone + .59*filaments;
        float edge = 2.*min(vStrand.x, 1.-vStrand.x);
        float opacityHair = clamp(edge * 2.7 + .70 * (strandTone - .5) + .67 * (filaments - .5), 0., 1.);
        if (vStrand.z < 0.) opacityHair = 1.;
        opacityHair *= 1. - smoothstep(.83 + .13 * clump, 1., t);
        #ifdef OPAQUE
          if (opacityHair < .31) discard;
        #else
          opacityHair *= (.32 + .29 * smoothstep(.5, 3., w)) * smoothstep(0.,.57,edge);
          opacityHair *= 1. - .78 * smoothstep(.64, .93, t) * (1. - smoothstep(1.2, 3., w));
          if (opacityHair < .012) discard;
          diffuseColor.a *= opacityHair;
        #endif
        float volume = vStrand.z < 0. ? .48 : .64 + .36 * smoothstep(0., 1., edge);
        diffuseColor.rgb = vec3(.028, .014, .013) * (.43 + .57 * diffuseColor.rgb)
                         * density * volume * (.8 + .4 * fract(id));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        #if NUM_DIR_LIGHTS > 0
          vec3 L = normalize(directionalLights[0].direction);
          vec3 V = normalize(vViewPosition);
          vec3 H = normalize(L + V);
          vec3 T = normalize(vFlow);
          float s = dot(T, H) + .22 * (clump - .5) + .13 * (strandTone - .5);
          float spec = .55 * exp(-70. * (s - .07) * (s - .07)) + .45 * exp(-16. * (s + .13) * (s + .13));
          float sheen = volume * density * density * (.46 + .54 * smoothstep(-.28,.75,dot(normal, L)));
          reflectedLight.directSpecular += vec3(.039,.031,.029) * spec * sheen;
          reflectedLight.indirectSpecular += vec3(.008,.007,.008) * density * pow(max(0.,1.-abs(dot(normal,V))), 3.);
          float roots = (1. - smoothstep(.0, .004 + .007 * strandTone, t))
                      * smoothstep(6., 12., w) * (1. - smoothstep(15., 17., w));
          reflectedLight.directDiffuse += vec3(.068,.038,.032) * roots * (.25 + .64 * strandTone);
        #endif`);
  };
  mat.customProgramCacheKey = () => 'hms-muse-hair';
  mat.needsUpdate = true;

  // Blend only the fine hairline and temple threads over the opaque locks.
  // Alpha-to-coverage would leave pale seams between overlapping locks.
  const fine = mat.clone();
  fine.color = mat.color;
  fine.transparent = true;
  fine.depthWrite = false;
  fine.forceSinglePass = true;
  fine.onBeforeCompile = mat.onBeforeCompile;
  fine.customProgramCacheKey = mat.customProgramCacheKey;
  mesh.material = [mat, fine];
}
