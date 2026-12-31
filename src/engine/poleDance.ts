import { MathUtils, Quaternion, Vector3 } from 'three';
import type { ExercisePose } from './exercisePose';
import { gripPole } from './poleGrip';
import { setWorld } from './proceduralMotion';

const { cos, sin, PI } = Math;
const { smoothstep, smootherstep } = MathUtils;
const up = new Vector3(0, 1, 0);
const forward = new Vector3(0, 0, 1);
const spin = new Quaternion();
const pivot = new Vector3();
const orientation = new Quaternion();

// Solve in the dancer's rotating frame. The shaft is the Y axis in both
// spaces, so rotating the pelvis carries the grips around the same cylinder.
function orbit(p: ExercisePose, angle: number) {
  const hips = p.bones.get('Hips');
  if (!hips) return;
  spin.setFromAxisAngle(up, angle);
  hips.getWorldPosition(pivot).applyQuaternion(spin);
  hips.getWorldQuaternion(orientation).premultiply(spin);
  hips.position.copy(hips.parent ? hips.parent.worldToLocal(pivot) : pivot);
  setWorld(hips, orientation);
}

/** Six alternating steps. Counter-rotate the planted ankle about the pole
 * during stance so its world contact stays still as the pelvis travels. */
export function poleWalk(p: ExercisePose, phase: number, sway: number) {
  const angle = 2 * PI * phase;
  const stride = angle * 3;
  const load = sin(stride);
  const radius = 0.421 - (0.018 + 0.025 * sway) * load;
  const chest = 0.26 + 0.085 * cos(stride - 0.13);
  p.body(-radius, -0.044 + 0.024 * load ** 2, -0.077);
  p.turn('Hips', 0.025, -0.13 * cos(stride), 0.05 * load);
  p.turn('Spine', 0.01, 0.04, 0.015 * load);
  p.turn('Spine1', -0.025, 0.14, -0.025 * load);
  p.turn('Spine2', -0.035, chest, -0.05 * load);
  p.turn('Neck', -0.015, chest * 0.45);
  p.turn('Head', -0.01, 0.08 + 0.32 * sin(angle - 0.2), 0.05 * load);
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const t = (phase * 3 + (sign > 0 ? 0 : 0.5)) % 1;
    const advance = smootherstep(t, 0.53, 1);
    const delta = (0.265 - t + advance) * (2 * PI / 3);
    const swing = sin(PI * Math.max(0, t - 0.53) / 0.47) ** 2;
    const pitch = 0.45 * (smoothstep(t, 0.34, 0.61) - smoothstep(t, 0.61, 0.93));
    const contact = p.support(pitch);
    const r = 0.421 - sign * (0.066 + 0.02 * swing);
    const z = -0.045 + contact.y;
    p.leg(side, -r * cos(delta) + z * sin(delta), r * sin(delta) + z * cos(delta),
      delta, 0.05, contact.x + 0.047 * swing, pitch);
  }
  gripPole(p, 'Left', 1.73);
  const reach = 0.5 - 0.5 * cos(angle);
  p.arm('Right', {
    torsoYaw: chest, armDrop: 1.04 - 1.23 * reach, armForward: 0.23 * cos(stride),
    clavicleElev: 0.04 + 0.18 * reach, elbowFlex: 0.25 - 0.12 * reach,
    wristFlex: 0.12 + 0.12 * sin(angle), fingerCurl: 0.61,
  });
  orbit(p, angle);
}

/** Anchored side extension. The foot sweeps around the outside hip. */
export function poleFan(p: ExercisePose, phase: number, sway: number) {
  const edge = Math.min(phase, 1 - phase);
  const load = smootherstep(edge, 0, 0.24);
  const reach = smootherstep(edge, 0.12, 0.47);
  const arc = sin(2 * PI * phase);
  const tilt = reach * (0.16 + 0.08 * sway);
  p.body(-0.382 + 0.068 * load, -0.02 + 0.013 * load, -0.142);
  p.turn('Hips', 0.03, -0.045 * reach, -tilt);
  p.turn('Spine', 0.012, 0.02, -0.82 * tilt);
  p.turn('Spine1', 0, 0.08, -0.61 * tilt);
  p.turn('Spine2', -0.045, 0.14, -0.41 * tilt);
  p.turn('Neck', -0.032, -0.17 * reach);
  p.turn('Head', 0.045 * reach, -0.75 * reach, 0.05 * arc);
  p.leg('Left', -0.262, -0.105, 0.14);
  const spread = 1.09 * reach;
  // Keep the outside foot planted until weight transfer is complete.
  const lift = 0.797 * (1 - cos(spread)) + 0.012 * reach + 0.05 * sin(PI * reach);
  p.leg('Right', -0.489 + 0.068 * reach - 0.797 * sin(spread),
    -0.145 + 0.14 * arc * reach, -0.16 - 0.44 * reach, 0.06, lift, 0.57 * reach);
  // Carry the pointed foot and toes out in the plane of the leg.
  const foot = p.bones.get('RightFoot');
  if (foot) {
    spin.setFromAxisAngle(forward, -spread);
    setWorld(foot, foot.getWorldQuaternion(orientation).premultiply(spin));
  }
  gripPole(p, 'Left', 1.765);
  p.arm('Right', {
    armDrop: 1.11 - 1.54 * load, armForward: 0.21 - 0.28 * load, armInternalRot: -0.27,
    clavicleElev: 0.025 + 0.19 * load, elbowFlex: 0.23 - 0.11 * reach,
    wristFlex: 0.11 + 0.14 * arc, fingerCurl: 0.43,
  });
}

// Both spins push off from two feet, settle into a suspended shape and
// brake before landing. Clearance is measured at the lower of the pointed toes.
function suspendedTurn(p: ExercisePose, phase: number, sway: number, swan: boolean) {
  const edge = Math.min(phase, 1 - phase);
  const rise = smootherstep(edge, 0.065, 0.25);
  const shape = smootherstep(edge, 0.115, 0.41);
  const dip = sin(PI * Math.min(edge / 0.17, 1)) ** 2;
  const travel = smoothstep(phase, 0.08, 0.92);
  const drift = (0.036 + 0.034 * sway) * shape;
  const lean = (swan ? 0.28 : -0.13) * shape;
  const height = -0.013 - 0.065 * dip + 0.064 * rise;
  p.body(-0.287 - drift, height, -0.233 - (swan ? 0.055 : -0.045) * shape);
  p.turn('Hips', 0.085 * dip + (swan ? lean : -0.29 * shape), 0.45 - (swan ? 0.02 : 0.32) * shape);
  p.turn('Spine', 0.085 * dip + lean, 0.56 - 0.14 * shape, -0.05 * shape);
  p.turn('Spine1', 0.055 * dip + 0.84 * lean, 0.72, -0.11 * shape);
  p.turn('Spine2', 0.035 * dip + 0.52 * lean, 0.84, -0.13 * shape);
  p.turn('Neck', -0.025, 0.64 - 0.18 * shape);
  p.turn('Head', -0.09 * shape, 0.42 - 0.49 * shape, 0.06 * shape);

  let clearance = Infinity;
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const trail = swan && sign === -1;
    const pitch = 0.65 * rise + (trail ? 0.79 : 0.12) * shape;
    const lift = 0.175 * rise + (swan ? (trail ? 0.246 : 0.354) : 0.174 + 0.013 * sign) * shape;
    const x = -0.288 + 0.094 * sign - drift - (trail ? 0.36 : 0.035) * shape;
    const z = -0.2 - 0.064 * sign + (swan ? (trail ? -0.675 : -0.084) : 0.137) * shape;
    const yaw = 0.46 + sign * 0.066 - (trail ? -0.1 : 0.46) * shape;
    p.leg(side, x, z, yaw, 0.025, lift, pitch);
    clearance = Math.min(clearance, lift - p.support(pitch).x);
  }
  gripPole(p, 'Left', 1.69);
  gripPole(p, 'Right', 1.285);
  orbit(p, (swan ? -1 : 1) * 2 * PI * travel);
  return Math.max(0, clearance);
}

export function poleChair(p: ExercisePose, phase: number, sway: number) {
  return suspendedTurn(p, phase, sway, false);
}

export function poleSwan(p: ExercisePose, phase: number, sway: number) {
  return suspendedTurn(p, phase, sway, true);
}
