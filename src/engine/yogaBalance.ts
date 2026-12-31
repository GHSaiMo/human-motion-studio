import { MathUtils } from 'three';
import type { ExercisePose } from './exercisePose';

/** Transfer weight before raising the knee, then unfurl the arms into tree. */
export function treePose(p: ExercisePose, phase: number, sway: number): void {
  const sign = phase < 0.5 ? 1 : -1;
  const t = (phase * 2) % 1;
  const edge = Math.min(t, 1 - t);
  const balance = MathUtils.smootherstep(edge, 0, 0.205);
  const lift = MathUtils.smootherstep(edge, 0.115, 0.34);
  const reach = MathUtils.smootherstep(edge, 0.075, 0.395);
  const sweep = Math.sin(Math.PI * reach);
  const breath = Math.sin(4 * Math.PI * t);
  const tilt = sign * balance * (0.018 + sway * breath * 0.013);

  // Briefly soften the support knee while shifting the pelvis across.
  const shift = 0.094 + sway * breath * 0.004;
  p.body(-sign * balance * shift, 0.001 - 0.006 * balance + 0.002 * lift, 0.01);
  p.turn('Hips', 0.02, 0, 0.022 * sign * lift);
  p.turn('Spine', 0.01, 0, tilt * 0.8);
  p.turn('Spine1', 0, 0, tilt);
  p.turn('Spine2', -0.012 - 0.013 * breath, 0, tilt * 0.5);
  p.turn('Neck', -0.015 * reach);
  p.turn('Head', 0.02 - 0.04 * reach);

  for (const side of ['Left', 'Right'] as const) {
    const s = side === 'Left' ? 1 : -1;
    // Turn the sole inwards, toes down, and settle against the supporting calf.
    const up = s === sign ? lift : 0;
    const arc = Math.sin(Math.PI * up);
    p.leg(side, s * (0.085 + 0.082 * arc - 0.024 * up), p.footZ + 0.075 * up + 0.048 * arc,
      s * (0.055 + 1.13 * up), -0.15 * up, 0.326 * up, 1.53 * up);
    p.arm(side, {
      clavicleElev: 0.015 + 0.32 * reach,
      clavicleProtract: 0.038,
      armDrop: 1.32 - 2.89 * reach - 0.012 * breath * reach,
      armForward: 0.02 - 0.11 * reach,
      armAdduct: 0.32 * sweep,
      armInternalRot: -0.09 - 1.35 * reach,
      elbowFlex: 0.21 - 0.07 * reach + 0.75 * sweep,
      forearmPronation: 0.04 - 1.56 * reach,
      fingerCurl: 0.85 - 0.58 * reach,
      wristFlex: 0.02 - 0.08 * reach,
    });
  }
}

/** Sit the hips back as both arms reach forward and up in line with the spine. */
export function chairPose(p: ExercisePose, phase: number, sway: number): void {
  const edge = Math.min(phase, 1 - phase);
  const depth = MathUtils.smootherstep(edge, 0.035, 0.39);
  const reach = MathUtils.smootherstep(edge, 0, 0.35);
  const breath = Math.sin(4 * Math.PI * phase);
  const lean = depth * (0.49 + 0.018 * breath);

  p.body(0.007 * sway * breath, -0.004 - 0.206 * depth, 0.01 - 0.174 * depth);
  p.turn('Hips', 0.018 + 0.68 * lean);
  p.turn('Spine', 0.018 + lean);
  p.turn('Spine1', 0.01 + lean);
  p.turn('Spine2', -0.01 + 0.86 * lean - 0.012 * breath);
  p.turn('Neck', 0.4 * lean);
  p.turn('Head', 0.02 - 0.045 * reach);

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    p.leg(side, sign * 0.084, p.footZ, sign * 0.038);
    p.arm(side, {
      clavicleElev: 0.02 + 0.37 * reach,
      clavicleProtract: 0.04 + 0.17 * reach,
      armDrop: 1.32 + 0.22 * reach,
      armForward: 0.03 + 2.52 * reach - 0.017 * breath * depth,
      armInternalRot: -0.08,
      elbowFlex: 0.22 - 0.11 * reach,
      forearmPronation: 0.03,
      wristFlex: 0.035 - 0.05 * reach,
      fingerCurl: 0.86 - 0.57 * reach,
    });
  }
}
