import { MathUtils } from 'three';
import type { ExercisePose } from './exercisePose';

const { smootherstep } = MathUtils;

// Measure the stance from the bind pose, keeping a small reserve at the knee.
function proportions(p: ExercisePose) {
  const joints = p.rest.worldPositions;
  const upper = joints.get('LeftUpLeg')!;
  const knee = joints.get('LeftLeg')!;
  const ankle = joints.get('LeftFoot')!;
  const hipHalf = (upper.x - joints.get('RightUpLeg')!.x) * 0.5;
  return {
    legLength: (upper.distanceTo(knee) + knee.distanceTo(ankle)) * 0.996,
    hipHalf,
    ankleToHip: upper.y - ankle.y,
    pivotX: p.rest.hipBaseWorldPos.x - (upper.x - hipHalf),
    pivotY: p.rest.hipBaseWorldPos.y - upper.y,
    pivotZ: p.footZ - upper.z,
  };
}

// Turn the leading foot before shifting weight, then return to centre before
// changing sides. The breath continues through the hold and across the seam.
function sequence(phase: number) {
  const lead = phase < 0.5 ? 1 : -1;
  const half = (phase * 2) % 1;
  const edge = Math.min(half, 1 - half);
  const open = smootherstep(edge, 0, 0.19);
  const depth = smootherstep(edge, 0.09, 0.40);
  const breath = Math.sin(phase * Math.PI * 8);
  return { lead, open, depth, breath };
}

function feet(p: ExercisePose, stance: number, lead: number, open: number) {
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const yaw = 0.19 + (sign === lead ? 1.24 : -0.31) * open;
    p.leg(side, sign * stance, p.footZ, sign * yaw);
  }
}

/** Warrior II. The rear leg stays long and the front knee settles over the ankle. */
export function warriorTwo(p: ExercisePose, phase: number, sway: number): void {
  const { lead, open, depth, breath } = sequence(phase);
  const { legLength, hipHalf, ankleToHip, pivotZ } = proportions(p);
  const stance = hipHalf + 0.62 * legLength;
  const travel = (0.111 + 0.013 * sway + 0.002 * breath) * depth;
  const span = stance - hipHalf + travel;
  const height = Math.sqrt(legLength ** 2 - span ** 2);
  const gaze = lead * open;
  p.body(lead * travel, height - ankleToHip, pivotZ);
  p.turn('Hips', 0);
  p.turn('Spine', 0.015, gaze * 0.07);
  p.turn('Spine1', 0.005 - 0.012 * breath, gaze * 0.09);
  p.turn('Spine2', -0.014 * breath, gaze * 0.11);
  p.turn('Neck', 0, gaze * 0.66);
  p.turn('Head', 0.03, gaze * 1.32);
  feet(p, stance, lead, open);

  for (const side of ['Left', 'Right'] as const) {
    p.arm(side, {
      clavicleElev: 0.12 + 0.025 * breath,
      clavicleProtract: -0.025,
      armDrop: 0.72 * (1 - open) - 0.022 - 0.018 * breath,
      armForward: 0.02,
      elbowFlex: 0.07,
      armAdduct: -0.04,
      forearmPronation: 0.04,
      wristFlex: -0.02,
      fingerCurl: 0.25,
    });
  }
}

/** Triangle. Keep both legs extended by swinging the hip line about the
 * perpendicular bisector of the two ankle targets as the pelvis tilts. */
export function trianglePose(p: ExercisePose, phase: number, sway: number): void {
  const { lead, open, depth, breath } = sequence(phase);
  const { legLength, hipHalf, ankleToHip, pivotX, pivotY, pivotZ } = proportions(p);
  const stance = hipHalf + 0.44 * legLength;
  const tilt = lead * depth * (0.63 + 0.055 * sway + 0.008 * breath);
  const sin = Math.sin(tilt), cos = Math.cos(tilt);
  const dx = stance - hipHalf * cos;
  const dy = hipHalf * sin;
  const scale = Math.sqrt(legLength ** 2 / (dx * dx + dy * dy) - 1);
  // Rotate the root pivot with the hip midpoint to keep both heels down.
  p.body(-dy * scale + pivotY * sin + pivotX * (cos - 1),
    dx * scale - ankleToHip + pivotY * (cos - 1) - pivotX * sin, pivotZ);
  p.turn('Hips', 0, 0, -tilt);
  const lean = -lead * depth;
  p.turn('Spine', 0.04 * depth, 0, 0.92 * lean);
  p.turn('Spine1', 0.03 * depth, 0, 1.09 * lean);
  p.turn('Spine2', -0.015 * breath, 0, 1.22 * lean);
  p.turn('Neck', -0.46 * depth, 0.23 * lean, 1.22 * lean);
  p.turn('Head', -0.95 * depth, 0.46 * lean, 1.15 * lean);
  feet(p, stance, lead, open);

  for (const side of ['Left', 'Right'] as const) {
    const lower = (side === 'Left' ? 1 : -1) === lead;
    p.arm(side, {
      clavicleElev: 0.11,
      clavicleProtract: 0.06,
      armDrop: (lower ? 1 : -1) * Math.PI * 0.5 * depth,
      armForward: lower ? 0.065 * depth : 0,
      elbowFlex: 0.07,
      armAdduct: -0.03,
      forearmPronation: -0.1,
      wristFlex: -0.02,
      fingerCurl: 0.35,
    });
  }
}
