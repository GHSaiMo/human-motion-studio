/**
 * WebAssembly XPBD Cloth Physics Bridge with SIMD128 detection + scalar WASM + pure-TS fallback.
 *
 * Uses the Baseline SIMD feature-detection probe (`WebAssembly.validate(simdTest)`) so browsers
 * with WASM SIMD load `cloth_xpbd_simd.wasm`, older runtimes fall back to `cloth_xpbd_scalar.wasm`,
 * and restricted environments cleanly fall back to an identical pure-TypeScript XPBD solver.
 */

export type PhysicsBackendKind = 'WASM SIMD128' | 'WASM Scalar' | 'JS Fallback';

export interface ClothTopologyData {
  positions: Float32Array;
  invMasses: Float32Array;
  /** Optional per-particle pin tether weight: 0 = free, 1 = hard pin, 0..1 = soft collidable yoke */
  pinWeights?: Float32Array;
  constraintA: Uint32Array;
  constraintB: Uint32Array;
  constraintRest: Float32Array;
  /** 0 = structural stretch/shear, 1 = panel bend, 2 = crisp pleat-crease retention */
  constraintKind: Uint8Array;
  triIndices: Uint32Array;
}

export interface ClothStepParams {
  dt: number;
  substeps: number;
  stiffness: number; // 0..1
  damping: number; // 0..1
  windStrength: number; // 0..1
  floorY: number;
}

interface WasmClothExports {
  memory: WebAssembly.Memory;
  get_pos_ptr(): number;
  get_prev_pos_ptr(): number;
  get_pin_target_ptr(): number;
  get_normals_ptr(): number;
  get_inv_mass_ptr(): number;
  get_pin_weight_ptr(): number;
  get_c_idx_a_ptr(): number;
  get_c_idx_b_ptr(): number;
  get_c_rest_ptr(): number;
  get_c_kind_ptr(): number;
  get_tri_indices_ptr(): number;
  get_capsules_ptr(): number;
  get_max_particles(): number;
  get_max_constraints(): number;
  get_max_capsules(): number;
  configure(nP: number, nC: number, nT: number, nCap: number): void;
  set_capsule_count(nCap: number): void;
  reset_velocities(): void;
  sync_prev_state(): void;
  step(
    dt: number,
    substeps: number,
    stretchCompliance: number,
    bendCompliance: number,
    damping: number,
    gravity: number,
    windX: number,
    windY: number,
    windZ: number,
    windTurbulence: number,
    floorY: number,
  ): void;
  recompute_normals(): void;
}

// 31-byte minimal WebAssembly module exercising a single v128 SIMD instruction.
const WASM_SIMD_PROBE = new Uint8Array([
  0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0, 10, 10, 1, 8, 0, 65, 0, 253, 15,
  253, 98, 11,
]);

export function supportsWasmSimd(): boolean {
  try {
    return typeof WebAssembly === 'object' && WebAssembly.validate(WASM_SIMD_PROBE);
  } catch {
    return false;
  }
}

export interface ClothSolver {
  readonly backend: PhysicsBackendKind;
  readonly maxCapsules: number;
  particleCount: number;
  constraintCount: number;
  lastStepMs: number;
  loadTopology(data: ClothTopologyData): void;
  getPinTargetsView(): Float32Array;
  getPositionsView(): Float32Array;
  getPrevPositionsView(): Float32Array;
  getNormalsView(): Float32Array;
  getCapsulesView(): Float32Array;
  setCapsuleCount(count: number): void;
  resetVelocities(): void;
  syncPrevState(): void;
  snapToPins(): void;
  step(params: ClothStepParams): void;
}

function mapStiffnessToCompliance(stiffness: number): { stretch: number; bend: number } {
  const s = Math.min(1, Math.max(0, stiffness));
  // Higher stiffness => exponentially lower XPBD compliance
  const stretch = 0.000012 + Math.pow(1 - s, 2.2) * 0.00058;
  const bend = 0.0025 + Math.pow(1 - s, 2.4) * 0.14;
  return { stretch, bend };
}

class WasmClothSolver implements ClothSolver {
  readonly backend: PhysicsBackendKind;
  readonly maxCapsules: number;
  particleCount = 0;
  constraintCount = 0;
  lastStepMs = 0;

  private readonly exp: WasmClothExports;
  private posView!: Float32Array;
  private prevPosView!: Float32Array;
  private pinView!: Float32Array;
  private normalsView!: Float32Array;
  private invMassView!: Float32Array;
  private pinWeightView!: Float32Array;
  private capsulesView!: Float32Array;

  constructor(exp: WasmClothExports, backend: PhysicsBackendKind) {
    this.exp = exp;
    this.backend = backend;
    this.maxCapsules = exp.get_max_capsules();
    this.refreshViews(0);
  }

  private refreshViews(nParticles: number): void {
    const buf = this.exp.memory.buffer;
    this.posView = new Float32Array(buf, this.exp.get_pos_ptr(), nParticles * 3);
    this.prevPosView = new Float32Array(buf, this.exp.get_prev_pos_ptr(), nParticles * 3);
    this.pinView = new Float32Array(buf, this.exp.get_pin_target_ptr(), nParticles * 3);
    this.normalsView = new Float32Array(buf, this.exp.get_normals_ptr(), nParticles * 3);
    this.invMassView = new Float32Array(buf, this.exp.get_inv_mass_ptr(), nParticles);
    this.pinWeightView = new Float32Array(buf, this.exp.get_pin_weight_ptr(), nParticles);
    this.capsulesView = new Float32Array(buf, this.exp.get_capsules_ptr(), this.maxCapsules * 8);
  }

  loadTopology(data: ClothTopologyData): void {
    const maxP = this.exp.get_max_particles();
    const maxC = this.exp.get_max_constraints();
    const nP = Math.min(data.invMasses.length, maxP);
    const nC = Math.min(data.constraintA.length, maxC);
    const nT = Math.floor(data.triIndices.length / 3);

    this.particleCount = nP;
    this.constraintCount = nC;
    this.exp.configure(nP, nC, nT, 0);
    this.refreshViews(nP);

    const buf = this.exp.memory.buffer;
    this.posView.set(data.positions.subarray(0, nP * 3));
    this.prevPosView.set(data.positions.subarray(0, nP * 3));
    this.pinView.set(data.positions.subarray(0, nP * 3));
    this.invMassView.set(data.invMasses.subarray(0, nP));
    if (data.pinWeights) {
      this.pinWeightView.set(data.pinWeights.subarray(0, nP));
    } else {
      this.pinWeightView.fill(0);
    }

    new Uint32Array(buf, this.exp.get_c_idx_a_ptr(), nC).set(data.constraintA.subarray(0, nC));
    new Uint32Array(buf, this.exp.get_c_idx_b_ptr(), nC).set(data.constraintB.subarray(0, nC));
    new Float32Array(buf, this.exp.get_c_rest_ptr(), nC).set(data.constraintRest.subarray(0, nC));
    new Uint8Array(buf, this.exp.get_c_kind_ptr(), nC).set(data.constraintKind.subarray(0, nC));
    new Uint32Array(buf, this.exp.get_tri_indices_ptr(), nT * 3).set(
      data.triIndices.subarray(0, nT * 3),
    );

    this.exp.sync_prev_state();
    this.exp.recompute_normals();
  }

  getPinTargetsView(): Float32Array {
    return this.pinView;
  }

  getPositionsView(): Float32Array {
    return this.posView;
  }

  getPrevPositionsView(): Float32Array {
    return this.prevPosView;
  }

  getNormalsView(): Float32Array {
    return this.normalsView;
  }

  getCapsulesView(): Float32Array {
    return this.capsulesView;
  }

  setCapsuleCount(count: number): void {
    this.exp.set_capsule_count(Math.min(count, this.maxCapsules));
  }

  resetVelocities(): void {
    this.exp.reset_velocities();
  }

  syncPrevState(): void {
    this.exp.sync_prev_state();
  }

  snapToPins(): void {
    this.posView.set(this.pinView);
    this.exp.reset_velocities();
    this.exp.sync_prev_state();
    this.exp.recompute_normals();
  }

  step(params: ClothStepParams): void {
    if (this.particleCount === 0) return;
    const t0 = performance.now();
    const { stretch, bend } = mapStiffnessToCompliance(params.stiffness);
    const damping = 0.02 + params.damping * 0.18;
    const windBase = params.windStrength * 2.1;
    const turbulence = 0.14 + params.windStrength * 1.45;

    this.exp.step(
      params.dt,
      params.substeps,
      stretch,
      bend,
      damping,
      -9.81,
      windBase * 0.42,
      0.04 * windBase,
      -windBase * 0.78,
      turbulence,
      params.floorY,
    );
    this.lastStepMs = performance.now() - t0;
  }
}

class JsFallbackClothSolver implements ClothSolver {
  readonly backend: PhysicsBackendKind = 'JS Fallback';
  readonly maxCapsules = 64;
  particleCount = 0;
  constraintCount = 0;
  lastStepMs = 0;

  private pos = new Float32Array(0);
  private prev = new Float32Array(0);
  private pins = new Float32Array(0);
  private prevPins = new Float32Array(0);
  private normals = new Float32Array(0);
  private invMass = new Float32Array(0);
  private pinWeight = new Float32Array(0);
  private cA = new Uint32Array(0);
  private cB = new Uint32Array(0);
  private cRest = new Float32Array(0);
  private cKind = new Uint8Array(0);
  private tris = new Uint32Array(0);
  private capsules = new Float32Array(64 * 8);
  private prevCapsules = new Float32Array(64 * 8);
  private subCaps = new Float32Array(64 * 8);
  private subAabb = new Float32Array(64 * 6);
  private subDeflectInward = new Uint8Array(64);
  private bodyCenterX = 0;
  private bodyCenterZ = 0;
  private capsuleCount = 0;
  private hasPrevState = false;
  private simTime = 0;

  loadTopology(data: ClothTopologyData): void {
    this.particleCount = data.invMasses.length;
    this.constraintCount = data.constraintA.length;
    this.pos = new Float32Array(data.positions);
    this.prev = new Float32Array(data.positions);
    this.pins = new Float32Array(data.positions);
    this.prevPins = new Float32Array(data.positions);
    this.normals = new Float32Array(data.positions.length);
    this.invMass = new Float32Array(data.invMasses);
    this.pinWeight = data.pinWeights ? new Float32Array(data.pinWeights) : new Float32Array(this.particleCount);
    this.cA = new Uint32Array(data.constraintA);
    this.cB = new Uint32Array(data.constraintB);
    this.cRest = new Float32Array(data.constraintRest);
    this.cKind = new Uint8Array(data.constraintKind);
    this.tris = new Uint32Array(data.triIndices);
    this.hasPrevState = false;
    this.recomputeNormals();
  }

  getPinTargetsView(): Float32Array {
    return this.pins;
  }
  getPositionsView(): Float32Array {
    return this.pos;
  }
  getPrevPositionsView(): Float32Array {
    return this.prev;
  }
  getNormalsView(): Float32Array {
    return this.normals;
  }
  getCapsulesView(): Float32Array {
    return this.capsules;
  }
  setCapsuleCount(count: number): void {
    const next = Math.min(count, this.maxCapsules);
    if (next !== this.capsuleCount) this.hasPrevState = false;
    this.capsuleCount = next;
  }
  resetVelocities(): void {
    this.prev.set(this.pos);
  }
  syncPrevState(): void {
    this.prevPins.set(this.pins);
    this.prevCapsules.set(this.capsules);
    this.hasPrevState = true;
  }
  snapToPins(): void {
    this.pos.set(this.pins);
    this.prev.set(this.pins);
    this.syncPrevState();
    this.recomputeNormals();
  }

  private solveConstraintsPass(alphaStretch: number, alphaBend: number, alphaPleat: number): void {
    const { pos, invMass, cA, cB, cRest, cKind } = this;
    const nC = this.constraintCount;
    for (let c = 0; c < nC; c++) {
      const ia = cA[c];
      const ib = cB[c];
      const wa = invMass[ia];
      const wb = invMass[ib];
      const wSum = wa + wb;
      if (wSum <= 0) continue;
      const ba = ia * 3;
      const bb = ib * 3;
      const dx = pos[ba] - pos[bb];
      const dy = pos[ba + 1] - pos[bb + 1];
      const dz = pos[ba + 2] - pos[bb + 2];
      const lenSq = dx * dx + dy * dy + dz * dz;
      if (lenSq < 1e-12) continue;
      const len = Math.sqrt(lenSq);
      const kind = cKind[c];
      const alpha = kind === 0 ? alphaStretch : kind === 2 ? alphaPleat : alphaBend;
      const corr = -(len - cRest[c]) / (wSum + alpha) / len;
      if (wa > 0) {
        pos[ba] += dx * corr * wa;
        pos[ba + 1] += dy * corr * wa;
        pos[ba + 2] += dz * corr * wa;
      }
      if (wb > 0) {
        pos[bb] -= dx * corr * wb;
        pos[bb + 1] -= dy * corr * wb;
        pos[bb + 2] -= dz * corr * wb;
      }
    }
  }

  private solveCollisionsPass(
    floorY: number,
    sweeps: number,
    absorbImpulse: number,
    friction: number,
  ): void {
    const { pos, prev, invMass, subCaps, subAabb, subDeflectInward } = this;
    const nP = this.particleCount;
    const nCap = this.capsuleCount;
    const bcx = this.bodyCenterX;
    const bcz = this.bodyCenterZ;

    for (let i = 0; i < nP; i++) {
      if (invMass[i] === 0) continue;
      const b = i * 3;
      const origX = pos[b];
      const origY = pos[b + 1];
      const origZ = pos[b + 2];
      let px = origX;
      let py = origY;
      let pz = origZ;
      let hit = false;

      for (let sw = 0; sw < sweeps; sw++) {
        for (let k = 0; k < nCap; k++) {
          const ab = k * 6;
          if (
            py < subAabb[ab + 2] ||
            py > subAabb[ab + 3] ||
            px < subAabb[ab] ||
            px > subAabb[ab + 1] ||
            pz < subAabb[ab + 4] ||
            pz > subAabb[ab + 5]
          ) {
            continue;
          }
          const cb = k * 8;
          const ax = subCaps[cb];
          const ay = subCaps[cb + 1];
          const az = subCaps[cb + 2];
          const bx = subCaps[cb + 3];
          const by = subCaps[cb + 4];
          const bz = subCaps[cb + 5];
          const ra = subCaps[cb + 6];
          const rb = subCaps[cb + 7];
          const deflectInward = subDeflectInward[k] !== 0;
          const abx = bx - ax;
          const aby = by - ay;
          const abz = bz - az;
          const abLenSq = abx * abx + aby * aby + abz * abz;

          const pushSphere = (cx: number, cy: number, cz: number, r: number, inward: boolean) => {
            let nx = px - cx;
            let ny = py - cy;
            let nz = pz - cz;
            const d2 = nx * nx + ny * ny + nz * nz;
            if (d2 >= r * r) return false;
            if (inward) {
              if (ny > 0) ny = 0;
              const ox = cx - bcx;
              const oz = cz - bcz;
              const oLen = Math.hypot(ox, oz);
              if (oLen > 1e-4) {
                const ux = ox / oLen;
                const uz = oz / oLen;
                const rDot = nx * ux + nz * uz;
                if (rDot > 0) {
                  nx -= 2 * rDot * ux;
                  nz -= 2 * rDot * uz;
                }
                const nd2 = nx * nx + ny * ny + nz * nz;
                if (nd2 < 1e-8) {
                  px = cx - ux * r;
                  pz = cz - uz * r;
                  return true;
                }
                const dist = Math.sqrt(nd2);
                px = cx + (nx / dist) * r;
                py = cy + (ny / dist) * r;
                pz = cz + (nz / dist) * r;
                return true;
              }
            }
            const dist = Math.sqrt(d2);
            if (dist > 1e-6) {
              const push = (r - dist) / dist;
              px += nx * push;
              py += ny * push;
              pz += nz * push;
            } else {
              pz += r;
            }
            return true;
          };

          if (abLenSq < 1e-8) {
            if (pushSphere(ax, ay, az, Math.max(ra, rb), deflectInward)) hit = true;
            continue;
          }

          const dr = ra - rb;
          if (Math.abs(dr) < 1e-5 || deflectInward) {
            const tSeg = Math.max(
              0,
              Math.min(1, ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) / abLenSq),
            );
            const r = ra + (rb - ra) * tSeg;
            if (pushSphere(ax + abx * tSeg, ay + aby * tSeg, az + abz * tSeg, r, deflectInward)) {
              hit = true;
            }
            continue;
          }

          const abLen = Math.sqrt(abLenSq);
          if (Math.abs(dr) >= abLen * 0.98) {
            const useA = ra >= rb;
            const sx = useA ? ax : bx;
            const sy = useA ? ay : by;
            const sz = useA ? az : bz;
            const sr = useA ? ra : rb;
            const nx = px - sx;
            const ny = py - sy;
            const nz = pz - sz;
            const d2 = nx * nx + ny * ny + nz * nz;
            if (d2 < sr * sr) {
              const dist = Math.sqrt(d2);
              if (dist > 1e-6) {
                const push = (sr - dist) / dist;
                px += nx * push;
                py += ny * push;
                pz += nz * push;
              } else {
                pz += sr;
              }
              hit = true;
            }
            continue;
          }

          const invL = 1 / abLen;
          const ux = abx * invL;
          const uy = aby * invL;
          const uz = abz * invL;
          const pax = px - ax;
          const pay = py - ay;
          const paz = pz - az;
          const h = pax * ux + pay * uy + paz * uz;
          const rx = pax - h * ux;
          const ry = pay - h * uy;
          const rz = paz - h * uz;
          const dPerp = Math.hypot(rx, ry, rz);
          const sinA = dr * invL;
          const cosA = Math.sqrt(Math.max(1e-6, 1 - sinA * sinA));
          const y0 = h - dPerp * (sinA / cosA);

          if (y0 <= 0) {
            const d2 = pax * pax + pay * pay + paz * paz;
            if (d2 < ra * ra) {
              const dist = Math.sqrt(d2);
              if (dist > 1e-6) {
                const push = (ra - dist) / dist;
                px += pax * push;
                py += pay * push;
                pz += paz * push;
              } else {
                pz += ra;
              }
              hit = true;
            }
          } else if (y0 >= abLen) {
            const pbx = px - bx;
            const pby = py - by;
            const pbz = pz - bz;
            const d2 = pbx * pbx + pby * pby + pbz * pbz;
            if (d2 < rb * rb) {
              const dist = Math.sqrt(d2);
              if (dist > 1e-6) {
                const push = (rb - dist) / dist;
                px += pbx * push;
                py += pby * push;
                pz += pbz * push;
              } else {
                pz += rb;
              }
              hit = true;
            }
          } else {
            const sd = dPerp * cosA + h * sinA - ra;
            if (sd < 0) {
              const pen = -sd;
              let erx = 1;
              let ery = 0;
              let erz = 0;
              if (dPerp > 1e-6) {
                erx = rx / dPerp;
                ery = ry / dPerp;
                erz = rz / dPerp;
              } else {
                const tx = -uz * ux;
                const ty = -uz * uy;
                const tz = 1 - uz * uz;
                const tl = Math.hypot(tx, ty, tz);
                if (tl > 1e-5) {
                  erx = tx / tl;
                  ery = ty / tl;
                  erz = tz / tl;
                }
              }
              px += (cosA * erx + sinA * ux) * pen;
              py += (cosA * ery + sinA * uy) * pen;
              pz += (cosA * erz + sinA * uz) * pen;
              hit = true;
            }
          }
        }
      }

      if (hit) {
        prev[b] += (px - origX) * absorbImpulse;
        prev[b + 1] += (py - origY) * absorbImpulse;
        prev[b + 2] += (pz - origZ) * absorbImpulse;
        prev[b] += (px - prev[b]) * friction;
        prev[b + 1] += (py - prev[b + 1]) * friction;
        prev[b + 2] += (pz - prev[b + 2]) * friction;
      }

      if (py < floorY) {
        py = floorY;
        prev[b] += (px - prev[b]) * 0.35;
        prev[b + 1] = floorY;
        prev[b + 2] += (pz - prev[b + 2]) * 0.35;
      }

      pos[b] = px;
      pos[b + 1] = py;
      pos[b + 2] = pz;
    }
  }

  step(params: ClothStepParams): void {
    if (this.particleCount === 0) return;
    const t0 = performance.now();
    const dt = Math.min(1 / 25, Math.max(1 / 240, params.dt));
    const steps = Math.max(1, Math.min(10, params.substeps));
    const sdt = dt / steps;
    const sdt2 = sdt * sdt;
    const { stretch, bend } = mapStiffnessToCompliance(params.stiffness);
    const alphaStretch = stretch / sdt2;
    const alphaBend = bend / sdt2;
    const alphaPleat = (stretch * 2.5 + bend * 0.025) / sdt2;
    const damp = Math.min(0.75, Math.max(0, 0.02 + params.damping * 0.18));
    const velKeep = Math.pow(1 - damp, 1 / steps);
    const maxStep = Math.min(0.016, 3.4 * sdt);
    const windBase = params.windStrength * 2.1;
    const turb = 0.14 + params.windStrength * 1.45;

    if (!this.hasPrevState) {
      this.syncPrevState();
    }

    const { pos, prev, pins, prevPins, invMass, capsules, prevCapsules, subCaps, subAabb, subDeflectInward } = this;
    const nP = this.particleCount;
    const nCap = this.capsuleCount;

    for (let s = 0; s < steps; s++) {
      this.simTime += sdt;
      const t = this.simTime;
      const frac = (s + 1) / steps;
      const invFrac = 1 - frac;

      for (let k = 0; k < nCap; k++) {
        const cb = k * 8;
        const ax = prevCapsules[cb] * invFrac + capsules[cb] * frac;
        const ay = prevCapsules[cb + 1] * invFrac + capsules[cb + 1] * frac;
        const az = prevCapsules[cb + 2] * invFrac + capsules[cb + 2] * frac;
        const bx = prevCapsules[cb + 3] * invFrac + capsules[cb + 3] * frac;
        const by = prevCapsules[cb + 4] * invFrac + capsules[cb + 4] * frac;
        const bz = prevCapsules[cb + 5] * invFrac + capsules[cb + 5] * frac;
        const ra = prevCapsules[cb + 6] * invFrac + capsules[cb + 6] * frac;
        const currRbEnc = capsules[cb + 7];
        const prevRbEnc = prevCapsules[cb + 7];
        const deflectInward = currRbEnc < 0;
        const rbInterp = Math.abs(prevRbEnc) * invFrac + Math.abs(currRbEnc) * frac;
        const rb = rbInterp > 1e-6 ? rbInterp : ra;

        subCaps[cb] = ax;
        subCaps[cb + 1] = ay;
        subCaps[cb + 2] = az;
        subCaps[cb + 3] = bx;
        subCaps[cb + 4] = by;
        subCaps[cb + 5] = bz;
        subCaps[cb + 6] = ra;
        subCaps[cb + 7] = rb;
        subDeflectInward[k] = deflectInward ? 1 : 0;

        const rMax = Math.max(ra, rb) + 0.001;
        const ab = k * 6;
        subAabb[ab] = Math.min(ax, bx) - rMax;
        subAabb[ab + 1] = Math.max(ax, bx) + rMax;
        subAabb[ab + 2] = Math.min(ay, by) - rMax;
        subAabb[ab + 3] = Math.max(ay, by) + rMax;
        subAabb[ab + 4] = Math.min(az, bz) - rMax;
        subAabb[ab + 5] = Math.max(az, bz) + rMax;
      }

      let pinSumX = 0;
      let pinSumZ = 0;
      let pinCnt = 0;
      for (let i = 0; i < nP; i++) {
        const b = i * 3;
        if (invMass[i] === 0) {
          const tx = prevPins[b] * invFrac + pins[b] * frac;
          const ty = prevPins[b + 1] * invFrac + pins[b + 1] * frac;
          const tz = prevPins[b + 2] * invFrac + pins[b + 2] * frac;
          pos[b] = prev[b] = tx;
          pos[b + 1] = prev[b + 1] = ty;
          pos[b + 2] = prev[b + 2] = tz;
          pinSumX += tx;
          pinSumZ += tz;
          pinCnt++;
          continue;
        }
        const px = pos[b];
        const py = pos[b + 1];
        const pz = pos[b + 2];
        let vx = (px - prev[b]) * velKeep;
        let vy = (py - prev[b + 1]) * velKeep;
        let vz = (pz - prev[b + 2]) * velKeep;
        const v2 = vx * vx + vy * vy + vz * vz;
        if (v2 > 1e-10) {
          const vLen = Math.sqrt(v2);
          const drag = 1 / (1 + 2.4 * vLen);
          vx *= drag;
          vy *= drag;
          vz *= drag;
          const clampedLen = vLen * drag;
          if (clampedLen > maxStep) {
            const sc = maxStep / clampedLen;
            vx *= sc;
            vy *= sc;
            vz *= sc;
          }
        }
        const phase = t * 2.4 + px * 3.5 + py * 2.7 + pz * 3.1;
        const gust = Math.sin(phase) * 0.65 + Math.cos(phase * 1.73 + 1.1) * 0.35;
        prev[b] = px;
        prev[b + 1] = py;
        prev[b + 2] = pz;
        pos[b] = px + vx + (windBase * 0.42 + turb * gust) * sdt2;
        pos[b + 1] = py + vy + (-9.81 + 0.04 * windBase + turb * 0.12 * Math.cos(phase * 0.8)) * sdt2;
        pos[b + 2] = pz + vz + (-windBase * 0.78 + turb * Math.cos(phase * 1.2 + 0.7)) * sdt2;
      }
      if (pinCnt > 0) {
        this.bodyCenterX = pinSumX / pinCnt;
        this.bodyCenterZ = pinSumZ / pinCnt;
      }

      this.solveConstraintsPass(alphaStretch, alphaBend, alphaPleat);
      this.applySoftTethers(frac, invFrac, 0.85);
      this.solveCollisionsPass(params.floorY, 1, 0.78, 0.12);
      this.solveConstraintsPass(alphaStretch, alphaBend, alphaPleat);
      this.applySoftTethers(frac, invFrac, 0.45);
      this.solveCollisionsPass(params.floorY, s + 1 === steps ? 2 : 1, 0.86, 0.16);
    }

    this.prevPins.set(this.pins);
    this.prevCapsules.set(this.capsules);
    this.recomputeNormals();
    this.lastStepMs = performance.now() - t0;
  }

  private applySoftTethers(frac: number, invFrac: number, strengthScale: number): void {
    const { pos, prev, pins, prevPins, invMass, pinWeight } = this;
    const nP = this.particleCount;
    for (let i = 0; i < nP; i++) {
      const pw = pinWeight[i];
      if (pw <= 0 || invMass[i] === 0) continue;
      const b = i * 3;
      const tx = prevPins[b] * invFrac + pins[b] * frac;
      const ty = prevPins[b + 1] * invFrac + pins[b + 1] * frac;
      const tz = prevPins[b + 2] * invFrac + pins[b + 2] * frac;
      const k = Math.min(0.95, pw * strengthScale);
      const dx = (tx - pos[b]) * k;
      const dy = (ty - pos[b + 1]) * k;
      const dz = (tz - pos[b + 2]) * k;
      pos[b] += dx;
      pos[b + 1] += dy;
      pos[b + 2] += dz;
      prev[b] += dx * 0.65;
      prev[b + 1] += dy * 0.65;
      prev[b + 2] += dz * 0.65;
    }
  }

  private recomputeNormals(): void {
    this.normals.fill(0);
    const { pos, normals, tris } = this;
    for (let t = 0; t < tris.length; t += 3) {
      const i0 = tris[t] * 3;
      const i1 = tris[t + 1] * 3;
      const i2 = tris[t + 2] * 3;
      const e1x = pos[i1] - pos[i0];
      const e1y = pos[i1 + 1] - pos[i0 + 1];
      const e1z = pos[i1 + 2] - pos[i0 + 2];
      const e2x = pos[i2] - pos[i0];
      const e2y = pos[i2 + 1] - pos[i0 + 1];
      const e2z = pos[i2 + 2] - pos[i0 + 2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      normals[i0] += nx;
      normals[i0 + 1] += ny;
      normals[i0 + 2] += nz;
      normals[i1] += nx;
      normals[i1 + 1] += ny;
      normals[i1 + 2] += nz;
      normals[i2] += nx;
      normals[i2 + 1] += ny;
      normals[i2 + 2] += nz;
    }
    for (let i = 0; i < this.particleCount; i++) {
      const b = i * 3;
      const len = Math.hypot(normals[b], normals[b + 1], normals[b + 2]);
      if (len > 1e-8) {
        normals[b] /= len;
        normals[b + 1] /= len;
        normals[b + 2] /= len;
      } else {
        normals[b + 1] = 1;
      }
    }
  }
}

export async function createClothSolver(): Promise<ClothSolver> {
  const simdAvailable = supportsWasmSimd();
  const candidates: Array<{ url: string; backend: PhysicsBackendKind }> = simdAvailable
    ? [
        { url: './wasm/cloth_xpbd_simd.wasm', backend: 'WASM SIMD128' },
        { url: './wasm/cloth_xpbd_scalar.wasm', backend: 'WASM Scalar' },
      ]
    : [{ url: './wasm/cloth_xpbd_scalar.wasm', backend: 'WASM Scalar' }];

  for (const candidate of candidates) {
    try {
      const res = await fetch(candidate.url);
      if (!res.ok) continue;
      let instance: WebAssembly.Instance;
      if (
        typeof WebAssembly.instantiateStreaming === 'function' &&
        res.headers.get('content-type')?.includes('wasm')
      ) {
        ({ instance } = await WebAssembly.instantiateStreaming(res, {}));
      } else {
        const bytes = await res.arrayBuffer();
        ({ instance } = await WebAssembly.instantiate(bytes, {}));
      }
      const exp = instance.exports as unknown as WasmClothExports;
      if (typeof exp.step === 'function' && exp.memory instanceof WebAssembly.Memory) {
        return new WasmClothSolver(exp, candidate.backend);
      }
    } catch {
      // Fall through to scalar WASM or pure-TS solver
    }
  }

  return new JsFallbackClothSolver();
}
