import * as THREE from 'three';
import { deformSkin, refineSkin } from './refineSkin';

const { smoothstep } = THREE.MathUtils;
const bell = (v: number) => Math.exp(-v * v);

// Use one deformation on both sides of the upper/lower skin seam at the hip.
// Evaluate in bind space so all existing animation and skin weights still apply.
function hipOffset(x: number, y: number): number {
  const spread = smoothstep(y, 606, 739) * (1 - smoothstep(y, 753, 916));
  return 0.092 * x * spread * smoothstep(Math.abs(x), 12, 127);
}

// Widen each leg around its own centreline in the Muse bind pose (mm).
// Preserve the ankle, knee definition, stance and hip seam.
function fullerLeg(p: THREE.Vector3) {
  const y = p.y;
  const cx = 157 - .09 * Math.max(0, y - 178) - .092 * Math.max(0, y - 335);
  const cz = 20 + 7 * (1 - smoothstep(y, 97, 220)) + 33 * smoothstep(y, 342, 441)
    - 17 * smoothstep(y, 605, 690);
  const calf = bell((y - 268) / 108);
  const thigh = bell((y - 555) / 112);
  const gain = (.048 + .107 * calf + .120 * thigh)
    * smoothstep(y, 97, 175) * (1 - smoothstep(y, 589, 725));
  // Fade into the shared centre seam of the upper thighs and shorts.
  p.x += (p.x - Math.sign(p.x) * cx) * gain * smoothstep(Math.abs(p.x), 3, 42);
  p.z += (p.z - cz) * gain * .8;
}

type Part = 'torso' | 'legs' | 'top' | 'shorts';

function fitSilhouette(source: THREE.BufferGeometry, part: Part): THREE.BufferGeometry {
  const knit = part === 'top';
  const torso = part === 'torso' || knit;
  const shoulder = knit ? 1215 : 1180;
  const fitted = source.clone();
  const open = fitted.getAttribute('position') as THREE.BufferAttribute;
  const closed = fitted.morphAttributes.position?.[0];
  for (let i = 0; i < open.count; i++) {
    const x = open.getX(i) * 1000;
    const y = open.getY(i) * 1000;
    const z = open.getZ(i) * 1000;
    const a = Math.abs(x);
    if (y < 606 || y > shoulder || a > 176) continue;
    const body = smoothstep(y, 805, 872) * (1 - smoothstep(y, 1140, shoulder)) *
      (1 - smoothstep(a, 124, 150));
    const waist = bell((y - 924) / 79);
    const front = smoothstep(z, 38, 116);
    const support = bell((x - 64) / 59) + bell((x + 64) / 59);
    const volume = 115 - 0.00184 * x * x + 62 * support * bell((y - 1101) / 65);
    const cup = smoothstep(y, 987, 1041) * (1 - smoothstep(y, 1141, shoulder + 10)) *
      smoothstep(z, 50, 109);
    // Leave a little extra width under the sleeve for the arm swing.
    const underarm = knit
      ? 4.5 * Math.sign(x) * bell((a - 121) / 22) * bell((y - 1125) / 85) * (1 - smoothstep(y, 1190, shoulder))
      : 0;
    const dx = hipOffset(x, y) + x * body * (0.065 * bell((y - 1102) / 54) - 0.112 * waist) + underarm;
    const corset = -front * 19 * bell((y - 1004) / 73) - .12 * (z - 43) * waist;
    // The knit has separate inner and outer surfaces. Retain a fraction
    // of its original depth so the layers stay ordered over the fitted bust.
    const ease = knit
      ? 9 + 12 * bell(x / 48) * bell((y - 1098) / 60) + 0.24 * (z - 110 - 29 * bell((y - 1098) / 64))
      : 0;
    const dz = body * THREE.MathUtils.lerp(corset, volume + ease - z, cup);
    open.setXYZ(i, (x + dx) / 1000, y / 1000, (z + dz) / 1000);
    if (closed && !fitted.morphTargetsRelative) closed.setXYZ(i, open.getX(i), open.getY(i), open.getZ(i));
  }
  // Preserve authored head, shoulder and instep normals. At the seam transform
  // the shared normal by the inverse transpose of the hip deformation instead
  // of averaging two disconnected sets of faces.
  if (torso) fitted.computeVertexNormals();
  const { position, normal } = source.attributes;
  const out = fitted.getAttribute('normal');
  const blinkNormal = fitted.morphAttributes.normal?.[0];
  const n = new THREE.Vector3();
  const cut = new THREE.Vector3();
  for (let i = 0; i < open.count; i++) {
    const x = position.getX(i) * 1000;
    const y = position.getY(i) * 1000;
    n.fromBufferAttribute(normal, i);
    if (y > 606 && y < 916 && Math.abs(x) < 176) {
      const dx = hipOffset(x + 0.5, y) - hipOffset(x - 0.5, y);
      const dy = hipOffset(x, y + 0.5) - hipOffset(x, y - 0.5);
      n.x /= 1 + dx;
      n.y -= n.x * dy;
      n.normalize();
    }
    const bodice = smoothstep(y, 812, 867) * (1 - smoothstep(y, 1150, shoulder)) *
      (1 - smoothstep(Math.abs(x), 127, 152));
    if (bodice > 0) n.lerp(cut.fromBufferAttribute(out, i), bodice).normalize();
    out.setXYZ(i, n.x, n.y, n.z);
    if (blinkNormal && !fitted.morphTargetsRelative && y < 1180) blinkNormal.setXYZ(i, n.x, n.y, n.z);
  }
  if (part === 'legs' || part === 'shorts') deformSkin(fitted, 97, 725, fullerLeg);
  fitted.computeBoundingBox();
  fitted.computeBoundingSphere();
  return fitted;
}

// Apply the same bind-space figure once, before sampling the sole and
// fitting the cloth colliders. A change of outfit never replaces the torso.
export function fitMuseFigure(root: THREE.Object3D): void {
  const parts = [
    ['StudioFemaleBodyMesh', 'torso'],
    ['StudioFemaleBodyMesh_1', 'legs'],
    ['Garment_Top', 'top'],
    ['Under_Shorts', 'shorts'],
  ] as const;
  for (const [name, part] of parts) {
    const mesh = root.getObjectByName(name) as THREE.SkinnedMesh | undefined;
    if (!mesh?.isSkinnedMesh) continue;
    const geometry = part === 'top' ? refineSkin(mesh.geometry, () => 0.011) : mesh.geometry;
    mesh.geometry = fitSilhouette(geometry, part);
  }
}
