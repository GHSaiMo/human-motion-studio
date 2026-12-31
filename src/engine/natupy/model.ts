/**
 * TypeScript port of NatuPy's src/natupy/model.py for the 400 mL coefficient sets.
 * https://github.com/mino-minomushi/NatuPy
 * Copyright (c) 2026 るー (@ru__ru__ru__ru)
 * MIT license, see public/assets/natupy/LICENSE.txt.
 */

export const GRAVITY = 9.80665;
export const POINTS = [
  'T1', 'T2', 'U1', 'U2', 'U3', 'U4', 'U5', 'M1', 'M2', 'M3', 'M4', 'M5',
  'N1', 'N2', 'N3', 'N4', 'N5', 'B2', 'B3',
] as const;

type Strap = { direction: number[]; slack: number; damping: number };
type Surface = Record<string, number[]>;
type Matrix = number[][];

export type Coefficients = {
  volume_ml: number;
  condition: 'none' | 'bra' | 'sports' | 'bikini';
  dynamics: {
    center: number[];
    arm: number[];
    force: Matrix;
    spin: Matrix;
    spin_squared: Matrix;
    stiffness: Matrix;
    damping: Matrix;
    straps: Strap[];
    corner: number;
    stop: { radius: number; stiffness: number };
  };
  readout: {
    bend_limit: number;
    points: Record<string, { rest: number[]; weights: Matrix; limit: number }>;
  };
  readout400?: {
    memory: { tau: number[]; level: number; arm_weight: number };
    memory_weights: Matrix;
    state_weights: Matrix;
    vertical: number[];
    vertical_level: number;
    vertical_soften: number;
  };
  history: { weights: Matrix; cap_mm: number };
};

const DOF = 5;
const vector = (n: number) => Array<number>(n).fill(0);
const matrix = (rows: number, cols: number) => Array.from({ length: rows }, () => vector(cols));
const saturate = (x: number) => x / Math.sqrt(1 + x * x);

function dot(a: number[], b: number[]): number {
  let sum = 0;
  for (let i = 0; i < a.length; ++i) sum += a[i] * b[i];
  return sum;
}

// Exact first-order filter for a linearly interpolated input.
function lag(y: number[], start: number[], end: number[], dt: number, tau: number, out = y) {
  const q = dt / tau, e = Math.exp(-q), m = -Math.expm1(-q) / q;
  for (let i = 0; i < y.length; ++i) out[i] = e * y[i] + (m - e) * start[i] + (1 - m) * end[i];
}

// Specific force at a point in the thorax frame, accounting for rotation.
function forceAt(d: number[], r: number[], out: number[], velocity?: number[]) {
  const wx = d[3], wy = d[4], wz = d[5];
  const x = wy * r[2] - wz * r[1];
  const y = wz * r[0] - wx * r[2];
  const z = wx * r[1] - wy * r[0];
  out[0] = d[0] - (d[7] * r[2] - d[8] * r[1]) - (wy * z - wz * y);
  out[1] = d[1] - (d[8] * r[0] - d[6] * r[2]) - (wz * x - wx * z);
  out[2] = d[2] - (d[6] * r[1] - d[7] * r[0]) - (wx * y - wy * x);
  if (velocity) {
    out[0] -= 2 * (wy * velocity[2] - wz * velocity[1]);
    out[1] -= 2 * (wz * velocity[0] - wx * velocity[2]);
    out[2] -= 2 * (wx * velocity[1] - wy * velocity[0]);
  }
  out[1] += GRAVITY;
}

// The damping matrix is positive definite. Eliminate and back-substitute in place.
function solve(m: Matrix, v: number[]) {
  for (let k = 0; k < DOF; ++k) {
    for (let j = k + 1; j < DOF; ++j) {
      const factor = m[j][k] / m[k][k];
      for (let i = k + 1; i < DOF; ++i) m[j][i] -= factor * m[k][i];
      v[j] -= factor * v[k];
    }
  }
  for (let k = DOF - 1; k >= 0; --k) {
    let sum = 0;
    for (let j = k + 1; j < DOF; ++j) sum += m[k][j] * v[j];
    v[k] = (v[k] - sum) / m[k][k];
  }
}

/** Five coupled deformation modes with unilateral tension and implicit damping. */
class Dynamics {
  readonly z = vector(DOF);
  readonly v = vector(DOF);
  private readonly c: Coefficients['dynamics'];
  private stiffness: Matrix = [];
  private damping: Matrix = [];
  private straps: (Strap & { preload: number })[] = [];
  private readonly m = matrix(DOF, DOF);
  private readonly g = vector(DOF);
  private readonly input = vector(9);
  private readonly center = vector(3);
  private readonly velocity = vector(3);
  private readonly force = vector(3);
  private readonly spinTerms = vector(6);

  constructor(c: Coefficients['dynamics']) {
    this.c = c;
  }

  tune(softness: number, damping: number) {
    const c = this.c, k = 1 / Math.sqrt(softness);
    this.stiffness = c.stiffness.map(row => row.map(x => x / softness));
    this.damping = c.damping.map(row => row.map(x => x * damping));
    this.straps = c.straps.map(({ direction, slack, damping: d }) => ({
      direction: direction.map(x => x * k), slack, damping: d * damping,
      preload: 0.5 * (-slack + Math.sqrt(slack ** 2 + c.corner ** 2)),
    }));
  }

  advance(dt: number, start: number[], end: number[], arm0: number, arm1: number) {
    const n = Math.max(1, Math.ceil(dt / 0.002 - 1e-9));
    for (let i = 0; i < n; ++i) {
      const q = (i + 0.5) / n;
      for (let j = 0; j < 9; ++j) this.input[j] = start[j] + q * (end[j] - start[j]);
      this.integrate(dt / n, this.input, arm0 + q * (arm1 - arm0));
    }
  }

  private integrate(h: number, d: number[], arm: number) {
    const { c, z, v, m, g, center, velocity, force, spinTerms } = this;
    for (let i = 0; i < 3; ++i) {
      let dr = 0, dv = 0;
      for (let k = 0; k < DOF; ++k) {
        dr += c.force[k][i] * z[k];
        dv += c.force[k][i] * v[k];
      }
      center[i] = c.center[i] + dr;
      velocity[i] = dv;
    }
    forceAt(d, center, force, velocity);
    spinTerms[0] = d[3] ** 2;
    spinTerms[1] = d[4] ** 2;
    spinTerms[2] = d[5] ** 2;
    spinTerms[3] = d[3] * d[4];
    spinTerms[4] = d[4] * d[5];
    spinTerms[5] = d[3] * d[5];
    for (let k = 0; k < DOF; ++k) {
      let drive = 0;
      for (let i = 0; i < 3; ++i) drive += c.force[k][i] * force[i] + c.spin[k][i] * d[i + 6];
      g[k] = c.arm[k] * arm + dot(c.spin_squared[k], spinTerms) + drive - dot(this.stiffness[k], z);
      for (let j = 0; j < DOF; ++j) m[k][j] = (j === k ? 1 : 0) + h * this.damping[k][j];
    }
    for (const { direction, slack, damping, preload } of this.straps) {
      const stretch = dot(direction, z) - slack;
      const root = Math.sqrt(stretch ** 2 + c.corner ** 2);
      const tension = 0.5 * (stretch + root) - preload;
      const rate = h * damping * 0.5 * (1 + stretch / root);
      for (let k = 0; k < DOF; ++k) {
        g[k] -= direction[k] * tension;
        const scale = rate * direction[k];
        for (let j = 0; j < DOF; ++j) m[k][j] += scale * direction[j];
      }
    }
    const size = Math.sqrt(dot(z, z));
    if (size > c.stop.radius) {
      const stop = c.stop.stiffness * (size - c.stop.radius) / size;
      for (let k = 0; k < DOF; ++k) g[k] -= stop * z[k];
    }
    for (let k = 0; k < DOF; ++k) v[k] += h * g[k];
    solve(m, v);
    for (let k = 0; k < DOF; ++k) z[k] += h * v[k];
  }
}

const lags = [0.018, 0.075, 0.24];

class History {
  private last?: number[];
  private readonly single = matrix(3, 49);
  private cascade = matrix(3, 49);
  private next = matrix(3, 49);
  private readonly output = vector(196);

  step(dt: number, d: number[], p: number): number[] {
    const a = saturate(d[0] / 5), b = saturate((d[1] + GRAVITY) / 5), c = saturate(d[2] / 5);
    const u = saturate(d[3] / 2.5), v = saturate(d[4] / 2.5), w = saturate(d[5] / 2.5);
    const x = saturate(d[6] / 25), y = saturate(d[7] / 25), z = saturate(d[8] / 25);
    // Polynomial features must follow the column order in history.weights.
    const f = [
      a, b, c, p, p * Math.abs(p), p * p, b * Math.abs(b), a * a, c * c, b * p,
      u, v, w, x, y, z, v * v, v * w, u * v, u * u, w * w, y * y, y * v, v * p,
      y * p, u * p, w * p, v * a, v * b, v * c, y * a, y * b, y * c,
      Math.abs(v) * v, Math.abs(y) * y, y * z, v * z, y * w, x * v, v ** 3,
      v * v * y, y * y * v, b * b, b * c, a * c, a * b, p * a, p * c, p * y * y,
    ];
    for (let i = 0; i < 3; ++i) {
      if (this.last) {
        lag(this.single[i], this.last, f, dt, lags[i]);
        lag(this.cascade[i], i ? this.cascade[i - 1] : this.last, i ? this.next[i - 1] : f, dt, 0.03, this.next[i]);
      } else {
        for (let j = 0; j < f.length; ++j) this.single[i][j] = this.next[i][j] = f[j];
      }
      for (let j = 0; j < f.length; ++j) this.output[i * 49 + j] = this.single[i][j];
    }
    for (let j = 0; j < f.length; ++j) this.output[147 + j] = this.next[2][j];
    this.last = f;
    const swap = this.cascade;
    this.cascade = this.next;
    this.next = swap;
    return this.output;
  }
}

/** Earlier 400 mL bra fit, including the motion-energy gates. */
class BraCorrection {
  private previous?: number[];
  private previousEnergy = 0;
  private energy = 0;
  private readonly lags = matrix(3, 7);
  private readonly memory = vector(26);
  private readonly state = vector(28);

  apply(c: NonNullable<Coefficients['readout400']>, dt: number, d: number[], p: number, modes: Dynamics, out: number[]) {
    const x = [p, d[0], d[1] + GRAVITY, d[2], d[6] * 0.1, d[7] * 0.1, d[8] * 0.1];
    let energy = 0;
    for (let i = 1; i < x.length; ++i) energy += x[i] ** 2;
    energy += c.memory.arm_weight * p * p;
    if (this.previous) {
      const q = dt / 0.13, e = Math.exp(-q), m = -Math.expm1(-q) / q;
      this.energy = e * this.energy + (m - e) * this.previousEnergy + (1 - m) * energy;
      for (let i = 0; i < 3; ++i) lag(this.lags[i], this.previous, x, dt, c.memory.tau[i]);
    } else {
      this.energy = energy;
      for (const row of this.lags) for (let j = 0; j < x.length; ++j) row[j] = x[j];
    }
    this.previous = x;
    this.previousEnergy = energy;

    const { memory, state } = this;
    const gate = 1 / (1 + Math.max(0, this.energy) / c.memory.level ** 2);
    for (let i = 0; i < 3; ++i) {
      const arm = this.lags[i][0];
      memory[i] = state[11 + i] = arm;
      memory[4 + i] = arm * Math.abs(arm);
      memory[7 + i] = arm * arm;
    }
    memory[3] = p - memory[0];
    for (let i = 0; i < 4; ++i) memory[10 + i] = gate * memory[i];
    for (let i = 0; i < DOF; ++i) {
      state[i] = saturate(modes.z[i] / 0.009);
      state[i + DOF] = saturate(modes.v[i] / 0.28);
    }
    state[10] = p;
    state[14] = Math.abs(p) * p;
    state[15] = p * p;
    for (let i = 0; i < 12; ++i) {
      const input = this.lags[i < 6 ? 0 : 1][1 + i % 6];
      memory[14 + i] = gate * input * 0.1;
      state[16 + i] = input * 0.1;
    }

    const weight = 1 / (1 + (Math.max(0, this.energy) / c.vertical_level ** 2) ** 2);
    const ratio = 1 - c.vertical_soften / (1 + (this.energy / 16) ** 2);
    for (let i = 0; i < out.length; ++i) {
      let value = out[i] + 0.001 * dot(c.memory_weights[i], memory);
      const vertical = i % 3 === 1;
      if (vertical) value += weight * ((1 + c.vertical[(i - 1) / 3]) * out[i] - value);
      value += 0.001 * dot(c.state_weights[i], state);
      out[i] = vertical ? value * ratio : value;
    }
  }
}

/** One instance per side. All distances are metres in the thorax frame (+X left, +Y up, +Z forward). */
export class SwayModel {
  readonly rest: Surface = {};
  private readonly c: Coefficients;
  private readonly sign: number;
  private readonly dynamics: Dynamics;
  private history = new History();
  private correction?: BraCorrection;
  private previous?: number[];
  private previousArm = 0;
  private readonly force = vector(3);
  private readonly force0 = vector(3);
  private readonly force1 = vector(3);
  private readonly bent = vector(DOF);
  private readonly features = vector(31);
  private readonly out = vector(POINTS.length * 3);

  constructor(coeff: Coefficients, side: 'L' | 'R', adult: true) {
    if (adult !== true) throw new Error('此模型仅适用于成年角色');
    if (coeff.volume_ml !== 400 || !['none', 'bra', 'sports', 'bikini'].includes(coeff.condition)) {
      throw new RangeError('不支持的 NatuPy 系数');
    }
    if (side !== 'L' && side !== 'R') throw new RangeError('无效的 NatuPy 侧别');
    this.c = coeff;
    this.sign = side === 'L' ? 1 : -1;
    this.dynamics = new Dynamics(coeff.dynamics);
    for (const key of POINTS) {
      const [x, y, z] = coeff.readout.points[key].rest;
      this.rest[key] = [this.sign * x, y, z];
    }
    this.tune(1, 1);
    this.reset();
  }

  tune(softness: number, damping: number): void {
    if (!(softness >= 1 && softness <= 2 && damping >= 0.25 && damping <= 1)) {
      throw new RangeError('柔软度范围为 1 至 2，阻尼范围为 0.25 至 1');
    }
    this.dynamics.tune(softness, damping);
  }

  reset(): void {
    this.dynamics.z.fill(0);
    this.dynamics.v.fill(0);
    this.force.fill(0);
    this.history = new History();
    this.correction = this.c.readout400 ? new BraCorrection() : undefined;
    this.previous = undefined;
  }

  /** The first sample supplies initial input. Pass the preceding result to reuse its buffers. */
  step(dt: number, drive: number[], arm = 0, target: Surface = {}): Surface {
    if (!(dt > 0 && Number.isFinite(dt) && drive.length === 9 && drive.every(Number.isFinite)
        && Math.abs(arm) <= 1.00001)) throw new RangeError('无效的 NatuPy 时间步、胸廓输入或摆臂幅度');
    const { dynamics, c, out, sign } = this;
    // Reflection across the midline flips X for forces and Y/Z for axial vectors.
    const d = drive.slice();
    if (sign < 0) {
      d[0] *= -1;
      d[4] *= -1;
      d[5] *= -1;
      d[7] *= -1;
      d[8] *= -1;
    }
    const p = arm * sign;
    if (this.previous) {
      dynamics.advance(dt, this.previous, d, this.previousArm, p);
      forceAt(this.previous, c.dynamics.center, this.force0);
      forceAt(d, c.dynamics.center, this.force1);
      lag(this.force, this.force0, this.force1, dt, 0.015);
    }
    this.previous = d;
    this.previousArm = p;
    this.read(p);
    if (this.correction && c.readout400) this.correction.apply(c.readout400, dt, d, p, dynamics, out);
    const history = this.history.step(dt, d, p);
    const cap = c.history.cap_mm;
    for (let i = 0; i < POINTS.length; ++i) {
      const xyz = target[POINTS[i]] ??= [0, 0, 0];
      for (let j = 0; j < 3; ++j) {
        const k = 3 * i + j;
        const correction = Math.max(-cap, Math.min(cap, dot(c.history.weights[k], history)));
        xyz[j] = out[k] + 0.001 * correction;
      }
      xyz[0] *= sign;
    }
    return target;
  }

  private read(arm: number) {
    const { z, v } = this.dynamics;
    const { features: f, bent, out } = this;
    const { bend_limit, points } = this.c.readout;
    for (let i = 0; i < DOF; ++i) {
      f[i] = z[i];
      bent[i] = z[i] / Math.sqrt(1 + (z[i] / bend_limit) ** 2);
    }
    let k = DOF;
    f[k++] = arm;
    for (let i = 0; i < DOF; ++i) for (let j = i; j < DOF; ++j) f[k++] = bent[i] * bent[j];
    f[k++] = arm * Math.abs(arm);
    f[k++] = arm * arm;
    for (const x of v) f[k++] = x / Math.sqrt(1 + (x / 0.9) ** 2);
    for (const x of this.force) f[k++] = x / Math.sqrt(1 + (x / 23) ** 2);
    for (let i = 0; i < POINTS.length; ++i) {
      const { weights, limit } = points[POINTS[i]];
      const x = dot(weights[0], f), y = dot(weights[1], f), z = dot(weights[2], f);
      const size = Math.sqrt(x * x + y * y + z * z);
      const scale = size <= limit ? 1 : limit * (1.5 - 0.5 * Math.exp(-2 * (size - limit) / limit)) / size;
      out[3 * i] = scale * x;
      out[3 * i + 1] = scale * y;
      out[3 * i + 2] = scale * z;
    }
  }
}
