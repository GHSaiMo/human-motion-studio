import * as THREE from 'three';
import { POINTS, type SwayModel } from './model';

type Surface = SwayModel['rest'];
const WIDTH = 45, HEIGHT = 35, PITCH = 0.008;
const COUNT = POINTS.length * 2;
const { smoothstep } = THREE.MathUtils;
const { toHalfFloat } = THREE.DataUtils;

// Fit the reference landmarks around Muse's peaks in mesh bind coordinates.
// The same continuous field covers fabric, trim and skin regardless of topology.
function fit(rest: Surface) {
  const [tipX, tipY] = rest.N3;
  return POINTS.map(key => {
    const [x, y] = rest[key];
    const offset = Math.abs(x) - Math.abs(tipX);
    return [Math.sign(x) * (.059 + offset * (offset < 0 ? .6 : 1.8)), 1.1 + (y - tipY) * 1.1];
  });
}

function interpolation(left: Surface, right: Surface) {
  const points = [...fit(left), ...fit(right)];
  const weights = new Float32Array(WIDTH * HEIGHT * COUNT);
  for (let i = 0; i < WIDTH * HEIGHT; ++i) {
    const x = (i % WIDTH - (WIDTH - 1) / 2) * PITCH;
    const y = 1.1 + (Math.floor(i / WIDTH) - (HEIGHT - 1) / 2) * PITCH;
    const edge = (1 - smoothstep(Math.abs(x), .092, .162))
      * smoothstep(y, .98, 1.054) * (1 - smoothstep(y, 1.142, 1.217));
    if (!edge) continue;
    let total = 0;
    const base = i * COUNT;
    for (let p = 0; p < COUNT; ++p) {
      const [px, py] = points[p];
      total += weights[base + p] = Math.exp(-((x - px) ** 2 + (y - py) ** 2) / (2 * .023 ** 2));
    }
    for (let p = base; p < base + COUNT; ++p) weights[p] *= edge / total;
  }
  return weights;
}

const field = /* glsl */ `
#ifdef USE_SKINNING
  uniform bool swayActive;
  uniform sampler2D swayField;
  uniform mat3 swayBasis;
  const float pitch = ${PITCH};
  const vec2 grid = vec2(${WIDTH}.0, ${HEIGHT}.0);
  bool onChest(vec3 p) {
    return swayActive && p.z > .03 && abs(p.x) < .176 && abs(p.y - 1.1) < .136;
  }
  vec3 displacement(vec3 p) {
    vec2 uv = .5 + (p.xy - vec2(0., 1.1)) / (pitch * grid);
    return texture2D(swayField, uv).xyz * smoothstep(.03, .105, p.z);
  }
#endif
`;

// Approximate the inverse-transpose using the local field gradient, before
// bone rotation. Keep the original bind coordinates for garment patterns.
const normals = /* glsl */ `
#ifdef USE_SKINNING
  if (onChest(position)) {
    vec3 h = vec3(pitch, 0., 0.);
    vec3 dx = displacement(position + h.xyy) - displacement(position - h.xyy);
    vec3 dy = displacement(position + h.yxy) - displacement(position - h.yxy);
    vec3 dz = displacement(position + h.yyx) - displacement(position - h.yyx);
    objectNormal = normalize(objectNormal - (objectNormal * mat3(dx, dy, dz))
                            / (2. * pitch * length(modelMatrix[0].xyz)));
  }
#endif
`;

const move = /* glsl */ `
#ifdef USE_SKINNING
  if (onChest(position)) {
    transformed += mat3(bindMatrixInverse) * swayBasis * displacement(position);
  }
#endif
`;

export class ChestSurface {
  private weights?: Float32Array;
  private readonly values = new Float32Array(COUNT * 3);
  private readonly pixels = new Uint16Array(WIDTH * HEIGHT * 4);
  private readonly texture = new THREE.DataTexture(this.pixels, WIDTH, HEIGHT, THREE.RGBAFormat, THREE.HalfFloatType);
  private readonly depth = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  private readonly patched = new WeakSet<THREE.Material>();
  private readonly affected = new WeakMap<THREE.BufferGeometry, boolean>();
  private readonly rotation = new THREE.Matrix4();
  private readonly uniforms = {
    swayActive: { value: false },
    swayField: { value: this.texture },
    swayBasis: { value: new THREE.Matrix3() },
  };

  constructor() {
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
    this.patch(this.depth);
  }

  private patch(material: THREE.Material) {
    if (this.patched.has(material)) return;
    const previous = material.onBeforeCompile;
    const key = material.customProgramCacheKey();
    const uniforms = this.uniforms;
    material.onBeforeCompile = function (shader, renderer) {
      previous.call(this, shader, renderer);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = field + shader.vertexShader
        .replace('#include <skinnormal_vertex>', normals + '\n#include <skinnormal_vertex>')
        .replace('#include <skinning_vertex>', '#include <skinning_vertex>\n' + move);
    };
    material.customProgramCacheKey = () => key + '-natupy';
    material.needsUpdate = true;
    this.patched.add(material);
  }

  // Some tops share a mesh but exchange geometry and materials on selection.
  attach(root: THREE.Object3D) {
    root.traverseVisible(mesh => {
      if (!(mesh instanceof THREE.SkinnedMesh)) return;
      const { geometry, material } = mesh;
      if (!this.affected.has(geometry)) {
        const p = geometry.getAttribute('position');
        let hit = false;
        for (let i = 0; i < p.count && !hit; ++i) {
          hit = p.getZ(i) > .03 && Math.abs(p.getX(i)) < .176 && Math.abs(p.getY(i) - 1.1) < .136;
        }
        this.affected.set(geometry, hit);
      }
      if (!this.affected.get(geometry)) return;
      for (const m of Array.isArray(material) ? material : [material]) this.patch(m);
      if (mesh.castShadow) mesh.customDepthMaterial = this.depth;
    });
  }

  fit(left: Surface, right: Surface) {
    this.weights = interpolation(left, right);
  }

  clear() {
    this.uniforms.swayActive.value = false;
  }

  write(left: Surface, right: Surface, rotation: THREE.Quaternion) {
    const { weights, values, pixels } = this;
    if (!weights) return;
    let k = 0;
    for (const side of [left, right]) {
      for (const key of POINTS) {
        const [x, y, z] = side[key];
        // Roll off exceptional impulses before they fold the fitted surface.
        const scale = 1 / Math.sqrt(1 + (x * x + y * y + z * z) / .048 ** 2);
        values[k++] = x * scale;
        values[k++] = y * scale;
        values[k++] = z * scale;
      }
    }
    let w = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      let x = 0, y = 0, z = 0;
      for (let j = 0; j < values.length; j += 3) {
        const a = weights[w++];
        x += a * values[j];
        y += a * values[j + 1];
        z += a * values[j + 2];
      }
      pixels[i] = toHalfFloat(x);
      pixels[i + 1] = toHalfFloat(y);
      pixels[i + 2] = toHalfFloat(z);
    }
    this.uniforms.swayBasis.value.setFromMatrix4(this.rotation.makeRotationFromQuaternion(rotation));
    this.uniforms.swayActive.value = true;
    this.texture.needsUpdate = true;
  }

  dispose() {
    this.texture.dispose();
    this.depth.dispose();
  }
}
