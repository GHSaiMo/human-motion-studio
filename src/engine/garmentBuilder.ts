import * as THREE from 'three';
import type { ClothDrapeType, OutfitPreset } from '../config/presets';
import type { BodySurface, FittedBodyCollider, PolarSliceProfile } from './bodySurface';
import type { CanonicalBone } from './retarget';
import { createPleatedSkirtMap } from './textures';
import { dressMap, dressPanel } from './dressSkirts';
import type { ClothTopologyData } from './wasmCloth';

export interface PinBinding {
  particleIndex: number;
  bone: CanonicalBone;
  localOffset: THREE.Vector3;
  /** 1.0 = hard pin (invMass = 0); 0 < weight < 1 = soft collidable yoke tether */
  weight: number;
}

export interface BuiltClothGarment {
  drapeType: ClothDrapeType;
  anchorBone: CanonicalBone;
  bindAnchorInvMatrix: THREE.Matrix4;
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  material: THREE.MeshPhysicalMaterial;
  customAlbedoMap?: THREE.Texture;
  topology: ClothTopologyData;
  pins: PinBinding[];
  /**
   * Optional mapping from render-geometry vertex index -> physics particle index.
   * Present on 360° wrapped cylindrical garments (`wrapU = true`) so the texture UV seam
   * runs cleanly from `u = 0` to `u = 1` without backward UV wrap smearing while physics
   * remains seamlessly welded around the full circumference.
   */
  renderToPhysics: Uint32Array | null;
}

interface CapsuleSpec {
  a: CanonicalBone;
  b: CanonicalBone;
  radiusA: number;
  radiusB?: number;
  aShiftY?: number;
  bShiftY?: number;
  tStart?: number;
  tEnd?: number;
}

// Fallback specs used only if no auto-fitted BodySurface colliders are supplied.
const FALLBACK_CAPSULE_SPECS: readonly CapsuleSpec[] = [
  { a: 'LeftForeArm', b: 'LeftHand', radiusA: 0.052, radiusB: 0.044 },
  { a: 'RightForeArm', b: 'RightHand', radiusA: 0.052, radiusB: 0.044 },
  { a: 'LeftArm', b: 'LeftForeArm', radiusA: 0.064, radiusB: 0.054 },
  { a: 'RightArm', b: 'RightForeArm', radiusA: 0.064, radiusB: 0.054 },
  { a: 'Hips', b: 'Spine1', radiusA: 0.138, radiusB: 0.128, aShiftY: -0.055 },
  { a: 'Spine1', b: 'Spine2', radiusA: 0.134, radiusB: 0.136 },
  { a: 'Spine2', b: 'Neck', radiusA: 0.126, radiusB: 0.085 },
  { a: 'LeftUpLeg', b: 'LeftLeg', radiusA: 0.118, radiusB: 0.095, tStart: 0.0, tEnd: 0.52 },
  { a: 'LeftUpLeg', b: 'LeftLeg', radiusA: 0.095, radiusB: 0.074, tStart: 0.48, tEnd: 1.0 },
  { a: 'RightUpLeg', b: 'RightLeg', radiusA: 0.118, radiusB: 0.095, tStart: 0.0, tEnd: 0.52 },
  { a: 'RightUpLeg', b: 'RightLeg', radiusA: 0.095, radiusB: 0.074, tStart: 0.48, tEnd: 1.0 },
  { a: 'LeftLeg', b: 'LeftFoot', radiusA: 0.074, radiusB: 0.052 },
  { a: 'RightLeg', b: 'RightFoot', radiusA: 0.074, radiusB: 0.052 },
  { a: 'Neck', b: 'Head', radiusA: 0.064, radiusB: 0.098, bShiftY: 0.07 },
];

const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _vSubA = new THREE.Vector3();
const _vSubB = new THREE.Vector3();

/**
 * Extracts live world-space tapered body collision capsules from the character's animated bones
 * and writes them directly into the WASM solver's flat capsule buffer `[ax,ay,az, bx,by,bz, rA,rB]`.
 */
export function writeBodyCapsules(
  bones: Map<CanonicalBone, THREE.Bone>,
  outCapsules: Float32Array,
  bodyWidthScale = 1.0,
  fittedColliders?: readonly FittedBodyCollider[],
  deflectLimbsInward = false,
): number {
  const maxCaps = Math.floor(outCapsules.length / 8);
  let count = 0;

  if (fittedColliders && fittedColliders.length > 0) {
    for (let i = 0; i < fittedColliders.length && count < maxCaps; i++) {
      const col = fittedColliders[i];
      _va.copy(col.localA).applyMatrix4(col.boneA.matrixWorld);
      _vb.copy(col.localB).applyMatrix4(col.boneB.matrixWorld);

      const base = count * 8;
      const rA = col.radiusA * bodyWidthScale;
      const rB = col.radiusB * bodyWidthScale;
      outCapsules[base] = _va.x;
      outCapsules[base + 1] = _va.y;
      outCapsules[base + 2] = _va.z;
      outCapsules[base + 3] = _vb.x;
      outCapsules[base + 4] = _vb.y;
      outCapsules[base + 5] = _vb.z;
      outCapsules[base + 6] = rA;
      // Negative rB encodes one-sided inward deflector for hands/forearms against skirts
      outCapsules[base + 7] = deflectLimbsInward && col.tier === 'limb' ? -Math.max(1e-4, rB) : rB;
      count++;
    }
    return count;
  }

  for (const spec of FALLBACK_CAPSULE_SPECS) {
    if (count >= maxCaps) break;
    const ba = bones.get(spec.a);
    const bb = bones.get(spec.b);
    if (!ba || !bb) continue;

    ba.getWorldPosition(_va);
    bb.getWorldPosition(_vb);
    if (spec.aShiftY) _va.y += spec.aShiftY;
    if (spec.bShiftY) _vb.y += spec.bShiftY;

    const t0 = spec.tStart ?? 0;
    const t1 = spec.tEnd ?? 1;
    _vSubA.lerpVectors(_va, _vb, t0);
    _vSubB.lerpVectors(_va, _vb, t1);

    const base = count * 8;
    outCapsules[base] = _vSubA.x;
    outCapsules[base + 1] = _vSubA.y;
    outCapsules[base + 2] = _vSubA.z;
    outCapsules[base + 3] = _vSubB.x;
    outCapsules[base + 4] = _vSubB.y;
    outCapsules[base + 5] = _vSubB.z;
    outCapsules[base + 6] = spec.radiusA * bodyWidthScale;
    outCapsules[base + 7] = (spec.radiusB ?? spec.radiusA) * bodyWidthScale;
    count++;
  }
  return count;
}

interface GridPanelOptions {
  cols: number;
  rows: number;
  pinRows: number;
  /** Optional soft-tether weights for rows immediately below `pinRows` (e.g. `[0.8, 0.3]`) */
  softPinRows?: readonly number[];
  bone: CanonicalBone;
  sampleWorld: (u: number, v: number, col: number, row: number, out: THREE.Vector3) => void;
  rowVs?: readonly number[];
  wrapU?: boolean;
  uvScaleU?: number;
  uvScaleV?: number;
  /** Optional pleat period in columns (e.g. 5 for 5-vert knife pleats) for crisp crease preservation */
  pleatPeriodCols?: number;
  pleatRidgeOffset?: number;
}

function appendPanel(
  panel: GridPanelOptions,
  bones: Map<CanonicalBone, THREE.Bone>,
  physPositions: number[],
  invMasses: number[],
  pinWeights: number[],
  cA: number[],
  cB: number[],
  cRest: number[],
  cKind: number[],
  physTris: number[],
  renderPositions: number[],
  renderUvs: number[],
  renderTris: number[],
  renderToPhysics: number[],
  pins: PinBinding[],
): void {
  const {
    cols,
    rows,
    pinRows,
    softPinRows,
    bone,
    sampleWorld,
    rowVs,
    wrapU = false,
    uvScaleU = 2.0,
    uvScaleV = 2.0,
    pleatPeriodCols,
    pleatRidgeOffset = 1,
  } = panel;
  const anchorBone = bones.get(bone) ?? bones.get('Hips');
  if (!anchorBone) return;

  const invAnchor = new THREE.Matrix4().copy(anchorBone.matrixWorld).invert();
  const basePhys = physPositions.length / 3;
  const baseRender = renderPositions.length / 3;
  const p = new THREE.Vector3();

  const physIdxOf = (r: number, c: number) =>
    basePhys + r * cols + (wrapU ? ((c % cols) + cols) % cols : c);
  const renderCols = wrapU ? cols + 1 : cols;
  const renderIdxOf = (r: number, c: number) => baseRender + r * renderCols + c;

  // 1. Emit welded physics particles
  for (let r = 0; r < rows; r++) {
    const v = rowVs ? rowVs[r] : rows > 1 ? r / (rows - 1) : 0;
    const softW =
      r >= pinRows && softPinRows && r - pinRows < softPinRows.length
        ? softPinRows[r - pinRows]
        : 0;
    for (let c = 0; c < cols; c++) {
      const u = wrapU ? c / cols : cols > 1 ? c / (cols - 1) : 0.5;
      sampleWorld(u, v, c, r, p);
      physPositions.push(p.x, p.y, p.z);

      const isHardPinned = r < pinRows;
      // Slightly weighted hem for crisp pleat recovery and grounded drape without ballooning
      invMasses.push(isHardPinned ? 0.0 : 1.0 / (0.85 + v * 0.65));
      const weight = isHardPinned ? 1.0 : softW;
      pinWeights.push(weight);

      if (weight > 0) {
        const localOffset = p.clone().applyMatrix4(invAnchor);
        pins.push({
          particleIndex: basePhys + r * cols + c,
          bone,
          localOffset,
          weight,
        });
      }
    }
  }

  // 2. Emit render vertices (with clean duplicated UV seam column when wrapU = true)
  for (let r = 0; r < rows; r++) {
    const v = rowVs ? rowVs[r] : rows > 1 ? r / (rows - 1) : 0;
    for (let c = 0; c < renderCols; c++) {
      const physIdx = physIdxOf(r, c);
      const u = wrapU ? c / cols : cols > 1 ? c / (cols - 1) : 0.5;
      renderPositions.push(
        physPositions[physIdx * 3],
        physPositions[physIdx * 3 + 1],
        physPositions[physIdx * 3 + 2],
      );
      renderUvs.push(u * uvScaleU, v * uvScaleV);
      renderToPhysics.push(physIdx);
    }
  }

  const distBetween = (i: number, j: number): number => {
    const dx = physPositions[i * 3] - physPositions[j * 3];
    const dy = physPositions[i * 3 + 1] - physPositions[j * 3 + 1];
    const dz = physPositions[i * 3 + 2] - physPositions[j * 3 + 2];
    return Math.hypot(dx, dy, dz);
  };

  const addConstraint = (i: number, j: number, kind: 0 | 1 | 2) => {
    const rest = distBetween(i, j);
    if (rest < 1e-5) return;
    cA.push(i);
    cB.push(j);
    cRest.push(rest);
    cKind.push(kind);
  };

  const maxColEdge = wrapU ? cols : cols - 1;

  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < maxColEdge; c++) {
      const p00 = physIdxOf(r, c);
      const p10 = physIdxOf(r, c + 1);
      const p01 = physIdxOf(r + 1, c);
      const p11 = physIdxOf(r + 1, c + 1);

      physTris.push(p00, p01, p10);
      physTris.push(p10, p01, p11);

      const r00 = renderIdxOf(r, c);
      const r10 = renderIdxOf(r, c + 1);
      const r01 = renderIdxOf(r + 1, c);
      const r11 = renderIdxOf(r + 1, c + 1);

      renderTris.push(r00, r01, r10);
      renderTris.push(r10, r01, r11);

      addConstraint(p00, p10, 0);
      addConstraint(p00, p01, 0);
      // Alternating shear diagonal keeps isotropic shear stiffness with 20% fewer constraints
      if (((r + c) & 1) === 0) {
        addConstraint(p00, p11, 0);
      } else {
        addConstraint(p10, p01, 0);
      }
    }
    if (!wrapU) {
      addConstraint(physIdxOf(r, cols - 1), physIdxOf(r + 1, cols - 1), 0);
    }
  }
  for (let c = 0; c < maxColEdge; c++) {
    addConstraint(physIdxOf(rows - 1, c), physIdxOf(rows - 1, c + 1), 0);
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const i = physIdxOf(r, c);
      if (wrapU || c + 2 < cols) {
        // Crisp pleat-crease retention (kind 2) across knife folds below the waistband
        const isPleatCrease = Boolean(pleatPeriodCols && r >= pinRows);
        addConstraint(i, physIdxOf(r, c + 2), isPleatCrease ? 2 : 1);
      }
      if (r + 2 < rows) {
        // Keep vertical pressed knife ridges crisp while letting valleys flex smoothly
        const isVerticalCrease = Boolean(
          pleatPeriodCols && r >= pinRows - 1 && c % pleatPeriodCols === pleatRidgeOffset,
        );
        addConstraint(i, physIdxOf(r + 2, c), isVerticalCrease ? 2 : 1);
      }
      // Period-to-period pleat pitch stabilization keeps folds evenly distributed without z-fighting
      if (pleatPeriodCols && r >= pinRows && c % pleatPeriodCols === pleatRidgeOffset) {
        if (wrapU || c + pleatPeriodCols < cols) {
          addConstraint(i, physIdxOf(r, c + pleatPeriodCols), 1);
        }
      }
    }
  }
}

/**
 * Builds an architectural multi-panel cloth garment anchored to the character's current rest pose,
 * snugly tailored to `surface` so waistbands and collars never float or clip into the body.
 */
export function buildClothGarment(
  drapeType: ClothDrapeType,
  bones: Map<CanonicalBone, THREE.Bone>,
  materialParams: {
    color: string;
    accentColor: string;
    stripeColor?: string;
    showTwinStripes?: boolean;
    pleatCut?: OutfitPreset['pleatCut'];
    dressCut?: OutfitPreset['dressCut'];
    roughness: number;
    sheen: number;
    normalMap: THREE.Texture;
    roughnessMap: THREE.Texture;
  },
  bodyWidthScale = 1.0,
  surface?: BodySurface,
): BuiltClothGarment | null {
  if (drapeType === 'none') return null;

  const hips = bones.get('Hips');
  const spine2 = bones.get('Spine2') ?? bones.get('Spine1') ?? hips;
  const neck = bones.get('Neck') ?? spine2;
  if (!hips || !spine2 || !neck) return null;

  const hipPos = new THREE.Vector3();
  const chestPos = new THREE.Vector3();
  const neckPos = new THREE.Vector3();
  hips.getWorldPosition(hipPos);
  spine2.getWorldPosition(chestPos);
  neck.getWorldPosition(neckPos);

  const leftUpLeg = bones.get('LeftUpLeg');
  const rightUpLeg = bones.get('RightUpLeg');
  const leftArm = bones.get('LeftArm');
  const rightArm = bones.get('RightArm');

  const hipHalfWidth =
    leftUpLeg && rightUpLeg
      ? Math.max(
          0.075,
          Math.min(
            0.135,
            leftUpLeg
              .getWorldPosition(new THREE.Vector3())
              .distanceTo(rightUpLeg.getWorldPosition(new THREE.Vector3())) * 0.5,
          ),
        )
      : 0.095 * bodyWidthScale;

  const shoulderHalfWidth =
    leftArm && rightArm
      ? Math.max(
          0.13,
          Math.min(
            0.22,
            leftArm
              .getWorldPosition(new THREE.Vector3())
              .distanceTo(rightArm.getWorldPosition(new THREE.Vector3())) * 0.5,
          ),
        )
      : 0.165 * bodyWidthScale;

  const physPositions: number[] = [];
  const invMasses: number[] = [];
  const pinWeights: number[] = [];
  const cA: number[] = [];
  const cB: number[] = [];
  const cRest: number[] = [];
  const cKind: number[] = [];
  const physTris: number[] = [];
  const renderPositions: number[] = [];
  const renderUvs: number[] = [];
  const renderTris: number[] = [];
  const renderToPhysics: number[] = [];
  const pins: PinBinding[] = [];

  let customAlbedoMap: THREE.Texture | undefined;
  let hasWrapSeam = false;
  let anchorBone: CanonicalBone = 'Hips';
  const profOut = { cx: 0, cz: 0, r: 0 };
  const waistOut = { cx: 0, cz: 0, r: 0 };
  const hipBandOut = { cx: 0, cz: 0, r: 0 };

  if (drapeType === 'dress_skirt') {
    const cut = materialParams.dressCut;
    if (!cut) return null;
    hasWrapSeam = true;
    customAlbedoMap = dressMap(cut, materialParams.color);
    appendPanel(
      dressPanel(cut, hipPos, bodyWidthScale, surface), bones,
      physPositions, invMasses, pinWeights, cA, cB, cRest, cKind, physTris,
      renderPositions, renderUvs, renderTris, renderToPhysics, pins,
    );
  } else if (drapeType === 'pleated_skirt') {
    // Each pressed knife pleat has five welded columns, from valley to ridge.
    anchorBone = 'Hips';
    hasWrapSeam = true;
    const uniform = materialParams.pleatCut === 'uniform';
    const waistY = hipPos.y + 0.062;
    const length = uniform ? 0.265 : 0.305;
    const yokeDepth = 0.047;
    const pleatCount = uniform ? 24 : 16;
    const pleatPeriod = 5;
    const cols = pleatCount * pleatPeriod;
    // Keep the waistband and stitched yoke at their fitted depth. Shorten
    // only the pleats so the cloth constraints and hem trim follow the cut.
    const bandV = 0.065;
    const seamV = 0.13;
    const rowVs = [0, bandV, seamV, 0.22, 0.32, 0.42, 0.52, 0.63, 0.74, 0.86, 1];
    // Outward-only crisp asymmetric knife-pleat profile (valley = 0 never dips into thighs!)
    const knifeShape = uniform ? [0, 1, 0.94, 0.74, 0.51] : [0, 1, 0.72, 0.36, 0.08];

    const profile: PolarSliceProfile | null = surface
      ? surface.measurePolarProfile(waistY - length - 0.04, waistY + 0.04, 22, 36, {
          includeArms: false,
          fallbackCenter: hipPos,
          fallbackRadius: hipHalfWidth * 1.45,
        })
      : null;

    customAlbedoMap = createPleatedSkirtMap(
      materialParams.color,
      materialParams.stripeColor ?? '#eae7e1',
      materialParams.showTwinStripes ?? true,
      uniform ? pleatCount : 0,
    );

    appendPanel(
      {
        cols,
        rows: rowVs.length,
        rowVs,
        // Pin only the rim. Fade the elastic pull along each pleat so the
        // shorter skirt can flare on knee lift and settle without folding over.
        pinRows: 1,
        softPinRows: uniform
          ? [0.80, 0.30, 0.09, 0.04, 0.018, 0.013, 0.010, 0.008, 0.006, 0.005]
          : [0.80, 0.30, 0.08, 0.03, 0.012, 0.008, 0.006, 0.005, 0.004, 0.003],
        bone: 'Hips',
        wrapU: true,
        uvScaleU: 1.0,
        uvScaleV: 1.0,
        pleatPeriodCols: pleatPeriod,
        pleatRidgeOffset: 1,
        sampleWorld: (u, v, col, _row, out) => {
          const theta = u * Math.PI * 2;
          const drop = v <= seamV
            ? yokeDepth * v / seamV
            : THREE.MathUtils.lerp(yokeDepth, length, (v - seamV) / (1 - seamV));
          const y = waistY - drop;
          const pleatFade = THREE.MathUtils.smoothstep(v, 0.11, 0.34);
          const knife = knifeShape[col % pleatPeriod];
          const pleatOffset = knife * (uniform ? 0.015 : 0.021) * pleatFade;

          let cx = hipPos.x;
          let cz = hipPos.z;
          let rBase: number;

          if (profile) {
            // Polar samples are bucketed by the lower angular edge and span a
            // 22 mm half-band. Sample the centre of each bin and lift the
            // waistband query so it excludes the wider hip directly below.
            const angle = theta - Math.PI / profile.numAngles;
            profile.sample(waistY + 0.015, angle, waistOut);
            profile.sample(waistY - 0.085, theta, hipBandOut);
            const band = 1 - THREE.MathUtils.smoothstep(drop, 0, yokeDepth);
            profile.sample(y + 0.015 * band, THREE.MathUtils.lerp(theta, angle, band), profOut);

            const vDyn = THREE.MathUtils.clamp((v - bandV) / (1.0 - bandV), 0, 1);
            cx = THREE.MathUtils.lerp(waistOut.cx, profOut.cx, Math.min(1, v * 1.8));
            cz = THREE.MathUtils.lerp(waistOut.cz, profOut.cz, Math.min(1, v * 1.8));

            if (v <= bandV) {
              // Allow a little more room across the back when the hips rotate.
              rBase = profOut.r + THREE.MathUtils.lerp(0.003, 0.006, v / bandV)
                + 0.005 * THREE.MathUtils.smoothstep(-Math.cos(theta), -0.06, 0.26);
            } else {
              const hipStart = Math.max(waistOut.r + 0.010, hipBandOut.r + 0.014);
              const hemTarget = uniform
                ? Math.max(hipStart + 0.058, 0.19 * bodyWidthScale)
                : Math.max(hipStart + 0.22 * length, 0.23 * bodyWidthScale);
              const flareR = THREE.MathUtils.lerp(waistOut.r + 0.010, hemTarget, Math.pow(vDyn, 0.9));
              rBase = Math.max(flareR, profOut.r + 0.017);
            }
          } else {
            const rxTop = hipHalfWidth * 1.48;
            const rzTop = hipHalfWidth * 1.15;
            const flare = Math.pow(v, 0.92);
            const rx = rxTop + 0.52 * length * flare;
            const rz = rzTop + 0.49 * length * flare;
            const s = Math.sin(theta);
            const c = Math.cos(theta);
            rBase = Math.hypot(s * rx, c * rz);
          }

          // Give the top of the rear folds room to clear the shorts as
          // the pelvis twists. Leave the waistband and hem widths alone.
          const seatEase = 0.012 * THREE.MathUtils.smoothstep(-Math.cos(theta), 0.38, 0.94)
            * THREE.MathUtils.smoothstep(v, 0, 0.15) * (1 - THREE.MathUtils.smoothstep(v, 0.28, 0.65));
          const rFinal = rBase + pleatOffset + seatEase;
          // Extra cloth over the seat keeps the rear hem down through a stride.
          const hemLift = uniform
            ? -0.040 * THREE.MathUtils.smoothstep(-Math.cos(theta), -0.25, 0.75) * pleatFade * v
            : Math.cos(theta * 2) * 0.003 * v;
          out.set(cx + Math.sin(theta) * rFinal, y + hemLift, cz + Math.cos(theta) * rFinal);
        },
      },
      bones,
      physPositions,
      invMasses,
      pinWeights,
      cA,
      cB,
      cRest,
      cKind,
      physTris,
      renderPositions,
      renderUvs,
      renderTris,
      renderToPhysics,
      pins,
    );
  } else if (drapeType === 'wrap_skirt') {
    anchorBone = 'Hips';
    const waistY = hipPos.y + 0.056;
    const length = 0.54;
    // Sleek close wrap opening at waistband widening naturally below hips (no stiff papery waist wings!)
    const rowVs = [0.0, 0.055, 0.12, 0.195, 0.275, 0.36, 0.445, 0.53, 0.615, 0.70, 0.78, 0.86, 0.93, 1.0];

    const profile: PolarSliceProfile | null = surface
      ? surface.measurePolarProfile(waistY - length * 1.2, waistY + 0.04, 24, 36, {
          includeArms: false,
          fallbackCenter: hipPos,
          fallbackRadius: hipHalfWidth * 1.48,
        })
      : null;

    appendPanel(
      {
        cols: 34,
        rows: rowVs.length,
        rowVs,
        pinRows: 1,
        softPinRows: [0.76, 0.26],
        bone: 'Hips',
        sampleWorld: (u, v, _col, _row, out) => {
          const slitHalf = THREE.MathUtils.lerp(0.24, 0.40, THREE.MathUtils.smoothstep(v, 0.08, 0.65));
          const theta = slitHalf + u * (Math.PI * 2 - slitHalf * 2);
          const asym = 1.0 + 0.15 * Math.pow(Math.sin(u * Math.PI), 1.4);
          const y = waistY - v * length * asym;
          const vDyn = THREE.MathUtils.clamp((v - 0.055) / 0.945, 0, 1);
          const edgeDist = Math.min(u, 1 - u);
          // Soften ripples to zero at the open front slit edges so the wrap hangs sleekly without winging out
          const edgeCalm = THREE.MathUtils.smoothstep(edgeDist, 0.0, 0.15);
          const drapeRipple = (Math.sin(u * Math.PI * 8) * 0.5 + 0.5) * 0.009 * vDyn * edgeCalm;

          let cx = hipPos.x;
          let cz = hipPos.z;
          let rBase: number;

          if (profile) {
            profile.sample(waistY, theta, waistOut);
            profile.sample(waistY - 0.09, theta, hipBandOut);
            profile.sample(y, theta, profOut);
            cx = THREE.MathUtils.lerp(waistOut.cx, profOut.cx, Math.min(1, v * 1.6));
            cz = THREE.MathUtils.lerp(waistOut.cz, profOut.cz, Math.min(1, v * 1.6));

            // Tuck the upper front-slit corners flush against the waist contour (+6mm skin-safe fit)
            const slitTuck = (1 - edgeCalm) * (1 - THREE.MathUtils.smoothstep(v, 0.0, 0.28)) * 0.0025;

            if (v <= 0.055) {
              rBase = profOut.r + THREE.MathUtils.lerp(0.0085, 0.0105, v / 0.055) - slitTuck;
            } else {
              const hipStart = Math.max(waistOut.r + 0.010, hipBandOut.r + 0.014);
              const hemTarget = Math.max(hipStart + 0.105, 0.265 * bodyWidthScale);
              const flareR = THREE.MathUtils.lerp(waistOut.r + 0.010, hemTarget, Math.pow(vDyn, 1.08));
              rBase = Math.max(flareR - slitTuck, profOut.r + 0.017);
            }
          } else {
            const rxTop = hipHalfWidth * 1.56;
            const rzTop = hipHalfWidth * 1.24;
            const rx = THREE.MathUtils.lerp(rxTop, rxTop + 0.15, Math.pow(v, 1.02));
            const rz = THREE.MathUtils.lerp(rzTop, rzTop + 0.14, Math.pow(v, 1.02));
            rBase = Math.hypot(Math.sin(theta) * rx, Math.cos(theta) * rz);
          }

          const rFinal = rBase + drapeRipple;
          out.set(cx + Math.sin(theta) * rFinal, y, cz + Math.cos(theta) * rFinal);
        },
      },
      bones,
      physPositions,
      invMasses,
      pinWeights,
      cA,
      cB,
      cRest,
      cKind,
      physTris,
      renderPositions,
      renderUvs,
      renderTris,
      renderToPhysics,
      pins,
    );
  } else if (drapeType === 'trench_cape') {
    anchorBone = 'Spine2';
    const collarY = neckPos.y - 0.032;
    const capeLen = 0.82;
    const rowVs = [0.0, 0.045, 0.105, 0.175, 0.25, 0.33, 0.415, 0.50, 0.585, 0.67, 0.755, 0.84, 0.92, 1.0];

    const torsoProfile: PolarSliceProfile | null = surface
      ? surface.measurePolarProfile(collarY - capeLen - 0.04, collarY + 0.05, 22, 36, {
          includeArms: false,
          fallbackCenter: chestPos,
          fallbackRadius: shoulderHalfWidth * 0.92,
        })
      : null;

    appendPanel(
      {
        cols: 24,
        rows: rowVs.length,
        rowVs,
        pinRows: 1,
        softPinRows: [0.32],
        bone: 'Spine2',
        sampleWorld: (u, v, _col, _row, out) => {
          const t = u * 2 - 1;
          const halfArc = THREE.MathUtils.lerp(0.82, 1.28, THREE.MathUtils.smoothstep(v, 0.0, 0.32));
          const angle = Math.PI + t * halfArc;
          const shoulderDrop = Math.pow(Math.abs(t), 1.8) * 0.028 * (1 - v * 0.5);
          const y = collarY - shoulderDrop - v * capeLen;
          const backSweep = -v * 0.115 * (1 - Math.abs(t) * 0.45);

          let cx = chestPos.x;
          let cz = chestPos.z;
          let rBase: number;

          if (torsoProfile) {
            torsoProfile.sample(collarY, angle, waistOut);
            torsoProfile.sample(y, angle, profOut);
            cx = profOut.cx;
            cz = profOut.cz;
            const flareR = THREE.MathUtils.lerp(
              waistOut.r + 0.022,
              Math.max(waistOut.r, shoulderHalfWidth * 1.18) + 0.175,
              Math.pow(v, 0.85),
            );
            rBase = Math.max(flareR, profOut.r + 0.026);
          } else {
            const rx = THREE.MathUtils.lerp(
              shoulderHalfWidth * 1.02,
              shoulderHalfWidth * 1.95,
              Math.pow(v, 0.85),
            );
            const rz = THREE.MathUtils.lerp(shoulderHalfWidth * 0.78, shoulderHalfWidth * 1.32, v);
            rBase = Math.hypot(Math.sin(angle) * rx, Math.cos(angle) * rz);
          }

          out.set(cx + Math.sin(angle) * rBase, y, cz + Math.cos(angle) * rBase + backSweep);
        },
      },
      bones,
      physPositions,
      invMasses,
      pinWeights,
      cA,
      cB,
      cRest,
      cKind,
      physTris,
      renderPositions,
      renderUvs,
      renderTris,
      renderToPhysics,
      pins,
    );
  } else if (drapeType === 'waist_sash') {
    anchorBone = 'Hips';
    const waistY = hipPos.y + 0.045;
    const profile: PolarSliceProfile | null = surface
      ? surface.measurePolarProfile(waistY - 0.72, waistY + 0.04, 18, 36, {
          includeArms: false,
          fallbackCenter: hipPos,
          fallbackRadius: hipHalfWidth * 1.4,
        })
      : null;

    const ribbonConfigs = [
      { baseAngle: 1.32, width: 0.095, len: 0.68 },
      { baseAngle: -1.38, width: 0.082, len: 0.58 },
    ];
    for (const rc of ribbonConfigs) {
      appendPanel(
        {
          cols: 7,
          rows: 15,
          pinRows: 1,
          softPinRows: [0.65],
          bone: 'Hips',
          sampleWorld: (u, v, _col, _row, out) => {
            const spread = (u - 0.5) * rc.width * (1 + v * 0.42);
            const angle = rc.baseAngle + spread * 2.1;
            const y = waistY - v * rc.len;
            let cx = hipPos.x;
            let cz = hipPos.z;
            let r = hipHalfWidth * 1.45 + v * 0.08;
            if (profile) {
              profile.sample(y, angle, profOut);
              cx = profOut.cx;
              cz = profOut.cz;
              r = Math.max(profOut.r + 0.018, profOut.r + 0.014 + v * 0.075);
            }
            out.set(cx + Math.sin(angle) * r, y, cz + Math.cos(angle) * r - v * 0.035);
          },
        },
        bones,
        physPositions,
        invMasses,
        pinWeights,
        cA,
        cB,
        cRest,
        cKind,
        physTris,
        renderPositions,
        renderUvs,
        renderTris,
        renderToPhysics,
        pins,
      );
    }
  } else if (drapeType === 'coat_tails') {
    anchorBone = 'Hips';
    const waistY = hipPos.y + 0.05;
    const profile: PolarSliceProfile | null = surface
      ? surface.measurePolarProfile(waistY - 0.70, waistY + 0.04, 18, 36, {
          includeArms: false,
          fallbackCenter: hipPos,
          fallbackRadius: hipHalfWidth * 1.48,
        })
      : null;

    const panelSpecs = [
      { a0: Math.PI * 0.44, a1: Math.PI * 0.96 },
      { a0: Math.PI * 1.04, a1: Math.PI * 1.56 },
    ];
    for (const ps of panelSpecs) {
      appendPanel(
        {
          cols: 12,
          rows: 13,
          pinRows: 1,
          softPinRows: [0.65],
          bone: 'Hips',
          sampleWorld: (u, v, _col, _row, out) => {
            const angle = THREE.MathUtils.lerp(ps.a0, ps.a1, u);
            const y = waistY - v * 0.66;
            let cx = hipPos.x;
            let cz = hipPos.z;
            let r: number;
            if (profile) {
              profile.sample(waistY, angle, waistOut);
              profile.sample(y, angle, profOut);
              cx = profOut.cx;
              cz = profOut.cz;
              r = Math.max(profOut.r + 0.02, waistOut.r + 0.014 + v * 0.14);
            } else {
              const rx = THREE.MathUtils.lerp(hipHalfWidth * 1.44, hipHalfWidth * 2.35, v);
              const rz = THREE.MathUtils.lerp(hipHalfWidth * 1.2, hipHalfWidth * 2.05, v);
              r = Math.hypot(Math.sin(angle) * rx, Math.cos(angle) * rz);
            }
            out.set(cx + Math.sin(angle) * r, y, cz + Math.cos(angle) * r - v * 0.04);
          },
        },
        bones,
        physPositions,
        invMasses,
        pinWeights,
        cA,
        cB,
        cRest,
        cKind,
        physTris,
        renderPositions,
        renderUvs,
        renderTris,
        renderToPhysics,
        pins,
      );
    }
  }

  const physPosArray = new Float32Array(physPositions);
  const physIdxArray = new Uint32Array(physTris);

  const renderPosArray = new Float32Array(renderPositions);
  const renderUvArray = new Float32Array(renderUvs);
  const renderNormArray = new Float32Array(renderPositions.length);
  const renderIdxArray = new Uint32Array(renderTris);

  const geometry = new THREE.BufferGeometry();
  const posAttr = new THREE.BufferAttribute(renderPosArray, 3);
  posAttr.setUsage(THREE.DynamicDrawUsage);
  const normAttr = new THREE.BufferAttribute(renderNormArray, 3);
  normAttr.setUsage(THREE.DynamicDrawUsage);

  geometry.setAttribute('position', posAttr);
  geometry.setAttribute('normal', normAttr);
  geometry.setAttribute('uv', new THREE.BufferAttribute(renderUvArray, 2));
  geometry.setIndex(new THREE.BufferAttribute(renderIdxArray, 1));
  geometry.computeVertexNormals();

  const material = new THREE.MeshPhysicalMaterial({
    color: customAlbedoMap ? new THREE.Color('#ffffff') : new THREE.Color(materialParams.color),
    map: customAlbedoMap ?? null,
    roughness: materialParams.roughness,
    metalness: 0.02,
    sheen: materialParams.sheen,
    sheenRoughness: 0.6,
    sheenColor: new THREE.Color(materialParams.accentColor),
    normalMap: materialParams.normalMap,
    normalScale: new THREE.Vector2(0.28, 0.28),
    roughnessMap: materialParams.roughnessMap,
    side: THREE.DoubleSide,
  });

  if (drapeType === 'dress_skirt') {
    material.normalScale.setScalar(materialParams.dressCut === 'slip' ? .04 : .11);
  }

  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = `DynamicCloth_${drapeType}`;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  const anchorObj = bones.get(anchorBone) ?? hips;
  const bindAnchorInvMatrix = new THREE.Matrix4().copy(anchorObj.matrixWorld).invert();

  return {
    drapeType,
    anchorBone,
    bindAnchorInvMatrix,
    mesh,
    geometry,
    material,
    customAlbedoMap,
    topology: {
      positions: physPosArray,
      invMasses: new Float32Array(invMasses),
      pinWeights: new Float32Array(pinWeights),
      constraintA: new Uint32Array(cA),
      constraintB: new Uint32Array(cB),
      constraintRest: new Float32Array(cRest),
      constraintKind: new Uint8Array(cKind),
      triIndices: physIdxArray,
    },
    pins,
    renderToPhysics: hasWrapSeam ? new Uint32Array(renderToPhysics) : null,
  };
}
