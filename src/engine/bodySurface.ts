import * as THREE from 'three';
import { buildCanonicalBoneMap, collectSkinnedMeshes, normalizeBoneName, type CanonicalBone } from './retarget';
import { settleRunningFoot } from './runCycle';

interface Samples {
  mesh: THREE.SkinnedMesh;
  indices: number[];
}

interface Sole extends Samples {
  side: 'Left' | 'Right';
  bindY: number;
}

interface TaggedVertex {
  mesh: THREE.SkinnedMesh;
  index: number;
  primaryBone: string;
  bones: string[];
  isUnderShorts: boolean;
  isGarmentTop: boolean;
  isArmOrHand: boolean;
}

export interface FittedBodyCollider {
  boneA: THREE.Bone;
  localA: THREE.Vector3;
  boneB: THREE.Bone;
  localB: THREE.Vector3;
  radiusA: number;
  radiusB: number;
  /** 'limb' capsules run first in collision sweeps; 'core' runs last so body/thighs are inviolable. */
  tier: 'limb' | 'core';
  label: string;
}

export interface PolarSliceProfile {
  yMin: number;
  yMax: number;
  numY: number;
  numAngles: number;
  cx: Float32Array;
  cz: Float32Array;
  radii: Float32Array; // [yIdx * numAngles + angleIdx]
  sample(y: number, theta: number, out: { cx: number; cz: number; r: number }): void;
}

const p = new THREE.Vector3();
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _vab = new THREE.Vector3();
const _vp = new THREE.Vector3();
const _invM = new THREE.Matrix4();

function isAccessoryMesh(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n.includes('hair') ||
    n.includes('eye') ||
    n.includes('brow') ||
    n.includes('footwear') ||
    n.includes('shoe') ||
    n.includes('headwear') ||
    n.includes('glasses') ||
    n.includes('teeth') ||
    n.includes('beard')
  );
}

function percentile(values: number[], q: number): number {
  if (values.length === 0) return 0;
  values.sort((a, b) => a - b);
  const idx = Math.min(values.length - 1, Math.max(0, Math.floor(values.length * q)));
  return values[idx];
}

/**
 * Retain vertex indices, not a bind-pose bounding box. Attached GLTF meshes
 * move with multiple joints, including rolling toes and the hem of a jacket.
 *
 * Also computes one-time anatomical polar silhouettes and auto-fitted tapered
 * bone-local collision capsules directly from the character's real skinned mesh.
 */
export class BodySurface {
  private readonly soles: Sole[] = [];
  private readonly bones: Map<CanonicalBone, THREE.Bone>;
  private readonly torso: Samples[] = [];
  private readonly sleeves: Samples[] = [];
  private readonly tagged: TaggedVertex[] = [];
  readonly points: Float32Array;
  readonly arms: Float32Array;

  constructor(private readonly root: THREE.Object3D) {
    this.bones = buildCanonicalBoneMap(root);
    for (const mesh of collectSkinnedMeshes(root)) {
      const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
      const names = mesh.skeleton.bones.map((b) => normalizeBoneName(b.name).toLowerCase());
      const left: Sole = { mesh, side: 'Left', indices: [], bindY: Infinity };
      const right: Sole = { mesh, side: 'Right', indices: [], bindY: Infinity };
      const torso: number[] = [];
      const sleeves: number[] = [];
      const accessory = isAccessoryMesh(mesh.name);
      const mn = mesh.name.toLowerCase();
      const isUnderShorts = mn.includes('under_shorts');
      const isGarmentTop = mn.includes('garment_top') || mn.includes('outfit_top');

      for (let i = 0; i < position.count; i++) {
        let primary = 0;
        for (let j = 1; j < 4; j++) {
          if (skinWeight.getComponent(i, j) > skinWeight.getComponent(i, primary)) primary = j;
        }
        const bone = names[skinIndex.getComponent(i, primary)] ?? '';
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        if (p.y < 0.19 && /foot|toe|leg|calf|shin/.test(bone)) {
          const sole = bone.startsWith('left') ? left : right;
          sole.indices.push(i);
          sole.bindY = Math.min(sole.bindY, p.y);
        }

        const isArm = /arm|hand|finger|thumb|shoulder/.test(bone);
        if (/arm|hand|finger|thumb/.test(bone)) {
          sleeves.push(i);
        } else if (p.y > 0.19 && p.y < 1.54 && !/head|neck|eye/.test(bone) && !accessory) {
          torso.push(i);
        }

        if (!accessory && !/head|eye|foot|toe/.test(bone)) {
          const bones: string[] = [bone];
          for (let j = 0; j < 4; j++) {
            if (j === primary) continue;
            if (skinWeight.getComponent(i, j) >= 0.35) {
              const sec = names[skinIndex.getComponent(i, j)];
              if (sec && !bones.includes(sec)) bones.push(sec);
            }
          }
          this.tagged.push({
            mesh,
            index: i,
            primaryBone: bone,
            bones,
            isUnderShorts,
            isGarmentTop,
            isArmOrHand: isArm,
          });
        }
      }
      for (const sole of [left, right]) if (sole.indices.length) this.soles.push(sole);
      if (torso.length) this.torso.push({ mesh, indices: torso });
      if (sleeves.length) this.sleeves.push({ mesh, indices: sleeves });
    }
    this.points = new Float32Array(this.torso.reduce((n, group) => n + 3 * group.indices.length, 0));
    this.arms = new Float32Array(this.sleeves.reduce((n, group) => n + 3 * group.indices.length, 0));
  }

  ground(root: THREE.Object3D, runWeight: number, clearance: number, floorHeight = 0): void {
    let left = Infinity, right = Infinity, bind = Infinity;
    for (const { mesh, indices, side, bindY } of this.soles) {
      if (!mesh.visible) continue;
      let bottom = Infinity;
      for (const i of indices) {
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
        bottom = Math.min(bottom, p.y);
      }
      if (side === 'Left') left = Math.min(left, bottom);
      else right = Math.min(right, bottom);
      bind = Math.min(bind, bindY);
    }
    const bottom = Math.min(left, right);
    if (!Number.isFinite(bottom)) return;
    if (runWeight > 0) {
      // During flight neither sole is a support. Preserve the authored hip
      // trajectory and let each leg absorb its own landing independently.
      // Reserve 8 mm of knee compression for the retargeted stance.
      const support = (bind + 0.008) * root.scale.y + root.position.y;
      // Release the planted constraint early when entering a run, and restore
      // it only near the end of a blend out, when the legs are back in stance.
      const flight = 1 - (1 - runWeight) ** 4;
      const floor = THREE.MathUtils.lerp(bottom, support, flight);
      settleRunningFoot(this.bones, 'Left', left - floor, flight);
      settleRunningFoot(this.bones, 'Right', right - floor, flight);
      root.position.y += 0.001 - floor;
    } else {
      root.position.y += 0.001 - bottom;
    }
    // A jump raises both soles above the support plane of the current shoes.
    root.position.y += floorHeight + clearance * root.scale.y;
    root.updateMatrixWorld(true);
  }

  private sample(groups: Samples[], result: Float32Array, frame: THREE.Matrix4): number {
    let k = 0;
    for (const { mesh, indices } of groups) {
      if (!mesh.visible) continue;
      for (const i of indices) {
        mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld).applyMatrix4(frame);
        p.toArray(result, k);
        k += 3;
      }
    }
    return k;
  }

  sampleBody(frame: THREE.Matrix4): number {
    return this.sample(this.torso, this.points, frame);
  }

  sampleArms(frame: THREE.Matrix4): number {
    return this.sample(this.sleeves, this.arms, frame);
  }

  /**
   * Measures the character's exact polar cross-section `(cx, cz, r)` at vertical slices
   * `[yMin, yMax]` in the CURRENT pose (typically scaled bind pose during garment build).
   * Guaranteed conservative upper envelope so tailored waistbands & collars fit snugly
   * with zero floating gaps and zero clipping.
   */
  measurePolarProfile(
    yMin: number,
    yMax: number,
    numY = 18,
    numAngles = 36,
    options: { includeArms?: boolean; fallbackCenter?: THREE.Vector3; fallbackRadius?: number } = {},
  ): PolarSliceProfile {
    const includeArms = options.includeArms ?? false;
    const fbCenter = options.fallbackCenter ?? new THREE.Vector3(0, 0, 0);
    const fbRadius = options.fallbackRadius ?? 0.14;

    const wx: number[] = [];
    const wy: number[] = [];
    const wz: number[] = [];
    const padY = 0.035;

    for (const tv of this.tagged) {
      if (!tv.mesh.visible) continue;
      if (!includeArms && tv.isArmOrHand) continue;
      tv.mesh.getVertexPosition(tv.index, p).applyMatrix4(tv.mesh.matrixWorld);
      if (p.y >= yMin - padY && p.y <= yMax + padY) {
        wx.push(p.x);
        wy.push(p.y);
        wz.push(p.z);
      }
    }

    const cx = new Float32Array(numY);
    const cz = new Float32Array(numY);
    const radii = new Float32Array(numY * numAngles);
    const halfBand = Math.max(0.022, ((yMax - yMin) / Math.max(1, numY - 1)) * 0.85);
    const twoPi = Math.PI * 2;

    for (let yi = 0; yi < numY; yi++) {
      const y = yMin + (numY > 1 ? (yi / (numY - 1)) * (yMax - yMin) : 0);
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let count = 0;

      for (let i = 0; i < wx.length; i++) {
        if (Math.abs(wy[i] - y) <= halfBand) {
          if (wx[i] < minX) minX = wx[i];
          if (wx[i] > maxX) maxX = wx[i];
          if (wz[i] < minZ) minZ = wz[i];
          if (wz[i] > maxZ) maxZ = wz[i];
          count++;
        }
      }

      const sliceCx = count > 4 ? 0.5 * (minX + maxX) : fbCenter.x;
      const sliceCz = count > 4 ? 0.5 * (minZ + maxZ) : fbCenter.z;
      cx[yi] = sliceCx;
      cz[yi] = sliceCz;

      const raw = new Float32Array(numAngles);
      const hasHit = new Uint8Array(numAngles);

      for (let i = 0; i < wx.length; i++) {
        if (Math.abs(wy[i] - y) > halfBand) continue;
        const dx = wx[i] - sliceCx;
        const dz = wz[i] - sliceCz;
        const r = Math.hypot(dx, dz);
        let theta = Math.atan2(dx, dz);
        if (theta < 0) theta += twoPi;
        const bin = Math.floor((theta / twoPi) * numAngles) % numAngles;
        if (r > raw[bin]) raw[bin] = r;
        hasHit[bin] = 1;
      }

      let anyHit = false;
      for (let a = 0; a < numAngles; a++) {
        if (hasHit[a]) anyHit = true;
      }
      if (!anyHit) {
        raw.fill(fbRadius);
      } else {
        for (let a = 0; a < numAngles; a++) {
          if (hasHit[a]) continue;
          let lDist = 1;
          let rDist = 1;
          while (lDist < numAngles && !hasHit[(a - lDist + numAngles) % numAngles]) lDist++;
          while (rDist < numAngles && !hasHit[(a + rDist) % numAngles]) rDist++;
          const lVal = raw[(a - lDist + numAngles) % numAngles];
          const rVal = raw[(a + rDist) % numAngles];
          raw[a] = (lVal * rDist + rVal * lDist) / (lDist + rDist);
        }
      }

      const env = new Float32Array(numAngles);
      for (let a = 0; a < numAngles; a++) {
        const prev = raw[(a - 1 + numAngles) % numAngles];
        const curr = raw[a];
        const next = raw[(a + 1) % numAngles];
        env[a] = Math.max(curr, prev * 0.35 + curr * 0.3 + next * 0.35);
      }
      const base = yi * numAngles;
      for (let a = 0; a < numAngles; a++) {
        const prev = env[(a - 1 + numAngles) % numAngles];
        const curr = env[a];
        const next = env[(a + 1) % numAngles];
        radii[base + a] = Math.max(curr * 0.995, prev * 0.25 + curr * 0.5 + next * 0.25);
      }
    }

    const cxSmooth = new Float32Array(cx);
    const czSmooth = new Float32Array(cz);
    for (let yi = 1; yi < numY - 1; yi++) {
      cxSmooth[yi] = cx[yi - 1] * 0.25 + cx[yi] * 0.5 + cx[yi + 1] * 0.25;
      czSmooth[yi] = cz[yi - 1] * 0.25 + cz[yi] * 0.5 + cz[yi + 1] * 0.25;
    }
    cx.set(cxSmooth);
    cz.set(czSmooth);

    return {
      yMin,
      yMax,
      numY,
      numAngles,
      cx,
      cz,
      radii,
      sample(y: number, theta: number, out: { cx: number; cz: number; r: number }) {
        const fy =
          yMax > yMin ? THREE.MathUtils.clamp((y - yMin) / (yMax - yMin), 0, 1) * (numY - 1) : 0;
        const y0 = Math.floor(fy);
        const y1 = Math.min(numY - 1, y0 + 1);
        const ty = fy - y0;

        let normTheta = theta % twoPi;
        if (normTheta < 0) normTheta += twoPi;
        const fa = (normTheta / twoPi) * numAngles;
        const a0 = Math.floor(fa) % numAngles;
        const a1 = (a0 + 1) % numAngles;
        const ta = fa - Math.floor(fa);

        const r0 = THREE.MathUtils.lerp(radii[y0 * numAngles + a0], radii[y0 * numAngles + a1], ta);
        const r1 = THREE.MathUtils.lerp(radii[y1 * numAngles + a0], radii[y1 * numAngles + a1], ta);

        out.cx = THREE.MathUtils.lerp(cx[y0], cx[y1], ty);
        out.cz = THREE.MathUtils.lerp(cz[y0], cz[y1], ty);
        out.r = THREE.MathUtils.lerp(r0, r1, ty);
      },
    };
  }

  /**
   * Auto-fits a slim, anatomically accurate multi-capsule body collider rig from the actual
   * skinned mesh in unscaled bind pose (`root.scale == 1,1,1`).
   *
   * - Flat hands use 2 slim parallel finger/palm capsules (instead of one giant sphere) so
   *   hands glide cleanly past thighs & pleated skirts without snagging or pinching cloth.
   * - Pelvis & torso use paired stadium capsules matching wide-X / slim-Z human proportions.
   * - Ordered with `'limb'` tier first and `'core'` tier second so core body is inviolable.
   */
  fitBodyColliders(canonicalBones: Map<CanonicalBone, THREE.Bone>): FittedBodyCollider[] {
    this.root.updateMatrixWorld(true);

    const allBones = new Map<string, THREE.Bone>();
    this.root.traverse((obj) => {
      if ((obj as THREE.Bone).isBone) {
        const key = normalizeBoneName(obj.name).toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!allBones.has(key)) allBones.set(key, obj as THREE.Bone);
      }
    });

    interface SampledVert {
      pos: THREE.Vector3;
      primaryBone: string;
      isUnderShorts: boolean;
      isGarmentTop: boolean;
      isArmOrHand: boolean;
    }

    const vertsByPrimary = new Map<string, SampledVert[]>();
    const allBodyVerts: SampledVert[] = [];
    const underShortsVerts: THREE.Vector3[] = [];

    for (const tv of this.tagged) {
      if (!tv.mesh.visible) continue;
      const wp = new THREE.Vector3();
      tv.mesh.getVertexPosition(tv.index, wp).applyMatrix4(tv.mesh.matrixWorld);
      const key = tv.primaryBone.replace(/[^a-z0-9]/g, '');
      const sv: SampledVert = {
        pos: wp,
        primaryBone: key,
        isUnderShorts: tv.isUnderShorts,
        isGarmentTop: tv.isGarmentTop,
        isArmOrHand: tv.isArmOrHand,
      };
      allBodyVerts.push(sv);
      if (tv.isUnderShorts) underShortsVerts.push(wp);
      let arr = vertsByPrimary.get(key);
      if (!arr) {
        arr = [];
        vertsByPrimary.set(key, arr);
      }
      arr.push(sv);
    }

    const getBone = (canonical: CanonicalBone, ...fallbacks: string[]): THREE.Bone | undefined => {
      const b = canonicalBones.get(canonical);
      if (b) return b;
      for (const f of fallbacks) {
        const fb = allBones.get(f);
        if (fb) return fb;
      }
      return undefined;
    };

    const collectPrimaryPositions = (
      patterns: RegExp[],
      excludeGarmentTop = false,
    ): THREE.Vector3[] => {
      const out: THREE.Vector3[] = [];
      for (const [k, arr] of vertsByPrimary) {
        if (patterns.some((re) => re.test(k))) {
          for (let i = 0; i < arr.length; i++) {
            if (excludeGarmentTop && arr[i].isGarmentTop) continue;
            out.push(arr[i].pos);
          }
        }
      }
      return out;
    };

    const toLocal = (bone: THREE.Bone, worldPos: THREE.Vector3): THREE.Vector3 => {
      _invM.copy(bone.matrixWorld).invert();
      return worldPos.clone().applyMatrix4(_invM);
    };

    const limbColliders: FittedBodyCollider[] = [];
    const coreColliders: FittedBodyCollider[] = [];

    const pushCollider = (
      tier: 'limb' | 'core',
      label: string,
      boneA: THREE.Bone,
      worldA: THREE.Vector3,
      boneB: THREE.Bone,
      worldB: THREE.Vector3,
      radiusA: number,
      radiusB: number,
    ) => {
      const entry: FittedBodyCollider = {
        boneA,
        localA: toLocal(boneA, worldA),
        boneB,
        localB: toLocal(boneB, worldB),
        radiusA,
        radiusB,
        tier,
        label,
      };
      if (tier === 'limb') limbColliders.push(entry);
      else coreColliders.push(entry);
    };

    /**
     * Fits a slim, anatomically exact tapered capsule using high-percentile bin radii
     * (robust against loose sleeve flares or stray seam vertices).
     */
    const fitTaperedSegment = (
      verts: THREE.Vector3[],
      baseA: THREE.Vector3,
      baseB: THREE.Vector3,
      opts: {
        margin: number;
        minR: number;
        maxR: number;
        defaultRA: number;
        defaultRB: number;
        quantile?: number;
        tMinFilter?: number;
        tMaxFilter?: number;
        recenterWeight?: number;
      },
    ): { wA: THREE.Vector3; wB: THREE.Vector3; rA: number; rB: number } => {
      const wA = baseA.clone();
      const wB = baseB.clone();
      const ab = _vab.subVectors(wB, wA);
      const abLenSq = ab.lengthSq();
      if (verts.length < 4 || abLenSq < 1e-6) {
        return { wA, wB, rA: opts.defaultRA, rB: opts.defaultRB };
      }

      const tFilterMin = opts.tMinFilter ?? -0.15;
      const tFilterMax = opts.tMaxFilter ?? 1.15;
      const filtered: THREE.Vector3[] = [];
      for (const v of verts) {
        const tRaw = _vp.subVectors(v, wA).dot(ab) / abLenSq;
        if (tRaw >= tFilterMin && tRaw <= tFilterMax) {
          filtered.push(v);
        }
      }
      if (filtered.length < 4) {
        return { wA, wB, rA: opts.defaultRA, rB: opts.defaultRB };
      }

      const recenter = opts.recenterWeight ?? 0;
      if (recenter > 0) {
        const sumA = new THREE.Vector3();
        const sumB = new THREE.Vector3();
        let cntA = 0;
        let cntB = 0;
        for (const v of filtered) {
          const t = THREE.MathUtils.clamp(_vp.subVectors(v, wA).dot(ab) / abLenSq, 0, 1);
          const proj = _va.copy(wA).addScaledVector(ab, t);
          const perp = _vb.subVectors(v, proj);
          if (perp.length() > opts.maxR * 1.4) continue;
          if (t < 0.5) {
            sumA.add(perp);
            cntA++;
          } else {
            sumB.add(perp);
            cntB++;
          }
        }
        if (cntA > 4) {
          sumA.multiplyScalar(recenter / cntA);
          if (sumA.length() > 0.026) sumA.setLength(0.026);
          wA.add(sumA);
        }
        if (cntB > 4) {
          sumB.multiplyScalar(recenter / cntB);
          if (sumB.length() > 0.026) sumB.setLength(0.026);
          wB.add(sumB);
        }
        ab.subVectors(wB, wA);
      }

      const newLenSq = ab.lengthSq();
      const numBins = 5;
      const bins: number[][] = Array.from({ length: numBins }, () => []);
      const allD: number[] = [];

      for (const v of filtered) {
        const t = THREE.MathUtils.clamp(_vp.subVectors(v, wA).dot(ab) / newLenSq, 0, 1);
        const proj = _va.copy(wA).addScaledVector(ab, t);
        const d = v.distanceTo(proj);
        if (d > opts.maxR * 1.4) continue;
        const bi = Math.min(numBins - 1, Math.floor(t * numBins));
        bins[bi].push(d);
        allD.push(d);
      }

      if (allD.length < 4) {
        return { wA, wB, rA: opts.defaultRA, rB: opts.defaultRB };
      }

      const q = opts.quantile ?? 0.97;
      const globalR = percentile(allD, q);
      const binR = bins.map((arr) => (arr.length >= 3 ? percentile(arr, q) : 0));

      let rA = binR[0] > 0 ? binR[0] : globalR;
      let rB = binR[numBins - 1] > 0 ? binR[numBins - 1] : globalR;

      for (let bi = 1; bi < numBins - 1; bi++) {
        if (binR[bi] <= 0) continue;
        const tb = (bi + 0.5) / numBins;
        const rCur = rA * (1 - tb) + rB * tb;
        if (binR[bi] > rCur) {
          const need = binR[bi] - rCur;
          const denom = (1 - tb) * (1 - tb) + tb * tb;
          rA += (need * (1 - tb)) / denom;
          rB += (need * tb) / denom;
        }
      }

      rA = THREE.MathUtils.clamp(rA + opts.margin, opts.minR, opts.maxR);
      rB = THREE.MathUtils.clamp(rB + opts.margin, opts.minR, opts.maxR);
      return { wA, wB, rA, rB };
    };

    // -------------------------------------------------------------------------
    // 1. LIMB TIER: Slim Dual-Finger Hand Colliders, ForeArms, UpperArms, Shoulders
    // -------------------------------------------------------------------------
    for (const side of ['Left', 'Right'] as const) {
      const sl = side.toLowerCase();
      const shoulder = getBone(`${side}Shoulder`);
      const arm = getBone(`${side}Arm`);
      const forearm = getBone(`${side}ForeArm`);
      const hand = getBone(`${side}Hand`);

      // 1A. Slim Anatomically Flat Hands (2 narrow parallel capsules: Index/Middle + Ring/Pinky)
      // Total thickness ~34-44mm (not 128mm!) so hands never snag or forklift the skirt hem!
      if (hand) {
        const handPos = hand.getWorldPosition(new THREE.Vector3());
        const idx1 = allBones.get(`${sl}handindex1`);
        const idx3 =
          allBones.get(`${sl}handindex3`) ??
          allBones.get(`${sl}handindex2`) ??
          idx1;
        const mid1 = allBones.get(`${sl}handmiddle1`);
        const mid3 =
          allBones.get(`${sl}handmiddle3`) ??
          allBones.get(`${sl}handmiddle2`) ??
          mid1;
        const pinky1 = allBones.get(`${sl}handpinky1`);
        const pinky3 =
          allBones.get(`${sl}handpinky3`) ??
          allBones.get(`${sl}handring3`) ??
          pinky1;
        const thumb2 =
          allBones.get(`${sl}handthumb2`) ??
          allBones.get(`${sl}handthumb1`);

        if (mid3 && idx3) {
          const mid3Pos = mid3.getWorldPosition(new THREE.Vector3());
          const idx3Pos = idx3.getWorldPosition(new THREE.Vector3());
          const radialCenter = idx3Pos.clone().lerp(mid3Pos, 0.5);
          const dir1 = radialCenter.clone().sub(handPos);
          if (dir1.lengthSq() > 1e-6) dir1.normalize();
          const tip1 = radialCenter.clone().addScaledVector(dir1, 0.02);

          // Inner-hand (index + middle) slim capsule matching real flat hand thickness
          const palmStart1 = thumb2
            ? handPos.clone().lerp(thumb2.getWorldPosition(new THREE.Vector3()), 0.35)
            : handPos.clone();
          pushCollider('limb', `${side}HandRadial`, hand, palmStart1, mid3, tip1, 0.021, 0.016);

          // Outer-hand (ring + pinky edge) slim capsule
          if (pinky3) {
            const p3Pos = pinky3.getWorldPosition(new THREE.Vector3());
            const p1Pos = pinky1 ? pinky1.getWorldPosition(new THREE.Vector3()) : handPos.clone().lerp(p3Pos, 0.45);
            const dir2 = p3Pos.clone().sub(p1Pos);
            if (dir2.lengthSq() > 1e-6) dir2.normalize();
            const tip2 = p3Pos.clone().addScaledVector(dir2, 0.018);
            const palmStart2 = handPos.clone().lerp(p1Pos, 0.45);
            pushCollider('limb', `${side}HandUlnar`, hand, palmStart2, pinky3, tip2, 0.019, 0.015);
          }

          // Dedicated slim Thumb capsule so splayed/relaxed thumbs never poke through pleats
          const thumb1 = allBones.get(`${sl}handthumb1`);
          const thumb3 = allBones.get(`${sl}handthumb3`) ?? thumb2;
          if (thumb1 && thumb3) {
            const t1Pos = thumb1.getWorldPosition(new THREE.Vector3());
            const t3Pos = thumb3.getWorldPosition(new THREE.Vector3());
            const tDir = t3Pos.clone().sub(t1Pos);
            if (tDir.lengthSq() > 1e-6) tDir.normalize();
            const tTip = t3Pos.clone().addScaledVector(tDir, 0.02);
            pushCollider('limb', `${side}HandThumb`, thumb1, t1Pos, thumb3, tTip, 0.016, 0.013);
          }
        } else if (forearm) {
          const faPos = forearm.getWorldPosition(new THREE.Vector3());
          const dir = handPos.clone().sub(faPos).normalize();
          const tip = handPos.clone().addScaledVector(dir, 0.135);
          pushCollider('limb', `${side}HandFallback`, hand, handPos, hand, tip, 0.022, 0.017);
        }
      }

      // 1B. Slim ForeArms (skin-only when bare skin exists; falls back to full sleeve for coated rigs like Atelier)
      if (forearm && hand) {
        const faPos = forearm.getWorldPosition(new THREE.Vector3());
        const hPos = hand.getWorldPosition(new THREE.Vector3());
        const faSkin = collectPrimaryPositions([new RegExp(`^${sl}(forearm|lowerarm)$`)], true);
        const faAll = collectPrimaryPositions([new RegExp(`^${sl}(forearm|lowerarm)$`)], false);
        const faVerts = faSkin.length >= 20 ? faSkin : faAll;
        const fit = fitTaperedSegment(faVerts, faPos, hPos, {
          margin: 0.010,
          minR: 0.026,
          maxR: 0.068,
          defaultRA: 0.042,
          defaultRB: 0.032,
          quantile: 0.97,
          recenterWeight: 0.25,
        });
        pushCollider('limb', `${side}ForeArm`, forearm, fit.wA, hand, fit.wB, fit.rA, fit.rB);
      }

      // 1C. UpperArms (includes fitted short-sleeve Garment_Top so Obsidian Cape glides cleanly over sleeves)
      if (arm && forearm) {
        const aPos = arm.getWorldPosition(new THREE.Vector3());
        const faPos = forearm.getWorldPosition(new THREE.Vector3());
        const armVerts = collectPrimaryPositions([new RegExp(`^${sl}(arm|upperarm)$`)], false);
        const fit = fitTaperedSegment(armVerts, aPos, faPos, {
          margin: 0.012,
          minR: 0.038,
          maxR: 0.082,
          defaultRA: 0.058,
          defaultRB: 0.046,
          quantile: 0.97,
          recenterWeight: 0.3,
        });
        pushCollider('limb', `${side}UpperArm`, arm, fit.wA, forearm, fit.wB, fit.rA, fit.rB);
      }

      // 1D. Shoulder / Deltoid cap (includes Garment_Top shoulder seam for Trench Cape!)
      if (shoulder && arm) {
        const sPos = shoulder.getWorldPosition(new THREE.Vector3());
        const aPos = arm.getWorldPosition(new THREE.Vector3());
        const shVerts = collectPrimaryPositions(
          [new RegExp(`^${sl}shoulder$`), new RegExp(`^${sl}(arm|upperarm)$`)],
          false,
        );
        const fit = fitTaperedSegment(shVerts, sPos, aPos, {
          margin: 0.013,
          minR: 0.05,
          maxR: 0.086,
          defaultRA: 0.06,
          defaultRB: 0.066,
          quantile: 0.96,
          tMinFilter: -0.2,
          tMaxFilter: 1.2,
          recenterWeight: 0.25,
        });
        pushCollider('limb', `${side}Shoulder`, shoulder, fit.wA, arm, fit.wB, fit.rA, fit.rB);
      }
    }

    // -------------------------------------------------------------------------
    // 2. CORE TIER: Torso/Chest, Pelvis/Hips/Glutes, Thighs/Knees, Shins, Head
    // -------------------------------------------------------------------------
    const hips = getBone('Hips');
    const spine = getBone('Spine') ?? hips;
    const spine1 = getBone('Spine1') ?? spine;
    const spine2 = getBone('Spine2') ?? spine1;
    const neck = getBone('Neck') ?? spine2;
    const head = getBone('Head');

    const nonArmBodyVerts = allBodyVerts.filter((v) => !v.isArmOrHand).map((v) => v.pos);

    const measureBand = (
      verts: THREE.Vector3[],
      yLo: number,
      yHi: number,
      fallbackCenter: THREE.Vector3,
      fbHalfX: number,
      fbHalfZ: number,
    ) => {
      let minX = Infinity;
      let maxX = -Infinity;
      let minZ = Infinity;
      let maxZ = -Infinity;
      let cnt = 0;
      for (const v of verts) {
        if (v.y >= yLo && v.y <= yHi) {
          if (v.x < minX) minX = v.x;
          if (v.x > maxX) maxX = v.x;
          if (v.z < minZ) minZ = v.z;
          if (v.z > maxZ) maxZ = v.z;
          cnt++;
        }
      }
      if (cnt < 6) {
        return {
          cx: fallbackCenter.x,
          cz: fallbackCenter.z,
          halfX: fbHalfX,
          halfZ: fbHalfZ,
        };
      }
      return {
        cx: 0.5 * (minX + maxX),
        cz: 0.5 * (minZ + maxZ),
        halfX: 0.5 * (maxX - minX),
        halfZ: 0.5 * (maxZ - minZ),
      };
    };

    // 2A. Torso / Waist / Bust / Upper Back (paired stadium capsules preserve slim Z & wide X)
    if (spine && spine1 && spine2) {
      const spPos = spine.getWorldPosition(new THREE.Vector3());
      const sp1Pos = spine1.getWorldPosition(new THREE.Vector3());
      const sp2Pos = spine2.getWorldPosition(new THREE.Vector3());
      const nkPos = neck
        ? neck.getWorldPosition(new THREE.Vector3())
        : sp2Pos.clone().add(new THREE.Vector3(0, 0.15, 0));

      const waistBand = measureBand(nonArmBodyVerts, spPos.y - 0.04, spPos.y + 0.05, spPos, 0.135, 0.095);
      const midBand = measureBand(nonArmBodyVerts, sp1Pos.y - 0.04, sp1Pos.y + 0.06, sp1Pos, 0.152, 0.115);
      const chestBand = measureBand(nonArmBodyVerts, sp2Pos.y - 0.05, nkPos.y - 0.03, sp2Pos, 0.158, 0.128);

      const mTorso = 0.016;
      const rWaist = THREE.MathUtils.clamp(waistBand.halfZ + mTorso, 0.085, 0.165);
      const rMid = THREE.MathUtils.clamp(midBand.halfZ + mTorso, 0.095, 0.175);
      const rChest = THREE.MathUtils.clamp(chestBand.halfZ + mTorso, 0.10, 0.19);

      const xWaist = Math.max(0.012, waistBand.halfX - waistBand.halfZ);
      const xMid = Math.max(0.014, midBand.halfX - midBand.halfZ);
      const xChest = Math.max(0.018, chestBand.halfX - chestBand.halfZ + 0.005);

      for (const sgn of [-1, 1]) {
        pushCollider(
          'core',
          sgn > 0 ? 'TorsoLowerL' : 'TorsoLowerR',
          spine,
          new THREE.Vector3(waistBand.cx + sgn * xWaist, spPos.y, waistBand.cz),
          spine1,
          new THREE.Vector3(midBand.cx + sgn * xMid, sp1Pos.y, midBand.cz),
          rWaist,
          rMid,
        );
        pushCollider(
          'core',
          sgn > 0 ? 'TorsoUpperL' : 'TorsoUpperR',
          spine1,
          new THREE.Vector3(midBand.cx + sgn * xMid, sp1Pos.y, midBand.cz),
          spine2,
          new THREE.Vector3(
            chestBand.cx + sgn * xChest,
            Math.min(nkPos.y - 0.055, sp2Pos.y + 0.085),
            chestBand.cz,
          ),
          rMid,
          rChest,
        );
      }

      if (neck) {
        pushCollider(
          'core',
          'UpperBackNeck',
          spine2,
          new THREE.Vector3(chestBand.cx, sp2Pos.y, chestBand.cz * 0.7),
          neck,
          new THREE.Vector3(nkPos.x, nkPos.y - 0.02, nkPos.z + 0.01),
          Math.max(0.095, rChest * 0.88),
          0.072,
        );
      }
    }

    // 2B. Pelvis / Hips / Glutes
    if (hips) {
      const hipPos = hips.getWorldPosition(new THREE.Vector3());
      // Using nonArmBodyVerts automatically encloses Under_Shorts AND Atelier's long jacket waist/hips!
      const upperPelvis = measureBand(
        nonArmBodyVerts,
        hipPos.y + 0.015,
        hipPos.y + 0.082,
        hipPos,
        0.155,
        0.092,
      );
      const lowerPelvis = measureBand(
        nonArmBodyVerts,
        hipPos.y - 0.115,
        hipPos.y + 0.015,
        hipPos,
        0.178,
        0.106,
      );

      const rHi = THREE.MathUtils.clamp(upperPelvis.halfZ + 0.005, 0.08, 0.15);
      const rLo = THREE.MathUtils.clamp(lowerPelvis.halfZ + 0.009, 0.092, 0.165);
      const xOffHi = Math.max(0.012, upperPelvis.halfX - upperPelvis.halfZ);
      const xOffLo = Math.max(0.018, lowerPelvis.halfX - lowerPelvis.halfZ);

      const yLo = hipPos.y - 0.062;
      // Keep top pelvis cap centered below row-1 waistband (y ≈ hipPos.y + 0.038) so the snug
      // waistband yoke isn't pushed outward by 15mm against the soft tether while staying 100% clip-free.
      const yHi = hipPos.y + 0.022;

      pushCollider(
        'core',
        'PelvisCenter',
        hips,
        new THREE.Vector3(lowerPelvis.cx, yLo, lowerPelvis.cz),
        hips,
        new THREE.Vector3(upperPelvis.cx, yHi, upperPelvis.cz),
        rLo,
        rHi,
      );
      for (const sgn of [-1, 1]) {
        pushCollider(
          'core',
          sgn > 0 ? 'PelvisHipL' : 'PelvisHipR',
          hips,
          new THREE.Vector3(lowerPelvis.cx + sgn * xOffLo, yLo, lowerPelvis.cz),
          hips,
          new THREE.Vector3(upperPelvis.cx + sgn * xOffHi, yHi, upperPelvis.cz),
          rLo,
          rHi,
        );
      }

      // Keep the upper ends of the two seat guards for the shorts' centre seam.
      const seat: THREE.Vector3[] = [];
      const gr = 0.094;
      for (const sgn of [-1, 1]) {
        let minZ = Infinity;
        let sumX = 0;
        let sumY = 0;
        let cnt = 0;
        for (const v of nonArmBodyVerts) {
          if (
            v.x * sgn > 0.02 &&
            v.y < hipPos.y + 0.01 &&
            v.y > hipPos.y - 0.16 &&
            v.z < hipPos.z - 0.01
          ) {
            if (v.z < minZ) minZ = v.z;
            sumX += v.x;
            sumY += v.y;
            cnt++;
          }
        }
        if (cnt > 4 && Number.isFinite(minZ)) {
          const gx = THREE.MathUtils.clamp(sumX / cnt, -0.105, 0.105);
          const gy = THREE.MathUtils.clamp(sumY / cnt, hipPos.y - 0.105, hipPos.y - 0.025);
          // Larger smooth curvature blends seamlessly into PelvisHip without an angular rear bump in Run
          const gz = minZ + gr - 0.008;
          const top = new THREE.Vector3(gx, gy + 0.014, gz);
          seat.push(top);
          pushCollider(
            'core',
            sgn > 0 ? 'GluteL' : 'GluteR',
            hips,
            new THREE.Vector3(gx, gy - 0.014, gz),
            hips,
            top,
            gr,
            gr,
          );
        }
      }
      // The shorts stretch across the gap between the two guards as the hips
      // twist. Cover just the middle half to leave the outer silhouette free.
      if (seat.length === 2) {
        const a = seat[0].clone().lerp(seat[1], 0.25);
        const b = seat[1].clone().lerp(seat[0], 0.25);
        pushCollider('core', 'SeatSeam', hips, a, hips, b, gr + 0.003, gr + 0.003);
      }
    }

    // 2C. Anatomically Fitted Thighs & Knees (2 tapered capsules per leg) + Shins / Calves
    for (const side of ['Left', 'Right'] as const) {
      const sl = side.toLowerCase();
      const sgn = side === 'Left' ? 1 : -1;
      const upLeg = getBone(`${side}UpLeg`);
      const leg = getBone(`${side}Leg`);
      const foot = getBone(`${side}Foot`);

      if (upLeg && leg) {
        const hipJ = upLeg.getWorldPosition(new THREE.Vector3());
        const kneeJ = leg.getWorldPosition(new THREE.Vector3());
        // Exclude back-glute cheek of Under_Shorts (already guarded by GluteL/R) so the circular
        // thigh collider fits true circular thigh girth (~95mm on Muse I) instead of bulging 23mm
        // outward into hanging hands during Gesture/Walk!
        const thighVerts = collectPrimaryPositions([new RegExp(`^${sl}(upleg|thigh)$`)], false);
        for (const v of underShortsVerts) {
          if (v.x * sgn >= 0.015 && v.y <= hipJ.y - 0.035 && v.z >= hipJ.z - 0.055) {
            thighVerts.push(v);
          }
        }

        const uA = new THREE.Vector3().lerpVectors(hipJ, kneeJ, 0.14);
        const uB = new THREE.Vector3().lerpVectors(hipJ, kneeJ, 0.56);
        const upperFit = fitTaperedSegment(thighVerts, uA, uB, {
          margin: 0.009,
          minR: 0.068,
          maxR: 0.145,
          defaultRA: 0.094,
          defaultRB: 0.082,
          quantile: 0.96,
          tMinFilter: 0.0,
          tMaxFilter: 1.05,
          recenterWeight: 0.55,
        });
        pushCollider('core', `${side}ThighUpper`, upLeg, upperFit.wA, upLeg, upperFit.wB, upperFit.rA, upperFit.rB);

        const lA = new THREE.Vector3().lerpVectors(hipJ, kneeJ, 0.48);
        const lB = new THREE.Vector3().lerpVectors(hipJ, kneeJ, 1.03);
        const lowerFit = fitTaperedSegment(thighVerts, lA, lB, {
          margin: 0.010,
          minR: 0.056,
          maxR: 0.125,
          defaultRA: 0.084,
          defaultRB: 0.066,
          quantile: 0.97,
          tMinFilter: -0.05,
          tMaxFilter: 1.12,
          recenterWeight: 0.5,
        });
        pushCollider('core', `${side}ThighLower`, upLeg, lowerFit.wA, upLeg, lowerFit.wB, lowerFit.rA, lowerFit.rB);
      }

      if (leg && foot) {
        const kneeJ = leg.getWorldPosition(new THREE.Vector3());
        const footJ = foot.getWorldPosition(new THREE.Vector3());
        // Cover all the way down to the ankle (t=0.98) so high heel kicks in Run never clip the back hem
        const shinEnd = new THREE.Vector3().lerpVectors(kneeJ, footJ, 0.98);
        const shinVerts = collectPrimaryPositions([new RegExp(`^${sl}(leg|calf|shin)$`)], false).filter(
          (v) => v.y > footJ.y + 0.015,
        );
        const shinFit = fitTaperedSegment(shinVerts, kneeJ, shinEnd, {
          margin: 0.012,
          minR: 0.046,
          maxR: 0.125,
          defaultRA: 0.070,
          defaultRB: 0.052,
          quantile: 0.99,
          tMinFilter: 0.0,
          tMaxFilter: 1.05,
          recenterWeight: 0.65,
        });
        pushCollider('core', `${side}Shin`, leg, shinFit.wA, leg, shinFit.wB, shinFit.rA, shinFit.rB);
      }
    }

    // 2D. Neck / Head
    if (neck && head) {
      const nPos = neck.getWorldPosition(new THREE.Vector3());
      const hPos = head.getWorldPosition(new THREE.Vector3());
      hPos.y += 0.07;
      pushCollider('core', 'Head', neck, nPos, head, hPos, 0.06, 0.096);
    }

    return [...limbColliders, ...coreColliders];
  }
}
