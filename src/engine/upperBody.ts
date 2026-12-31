import { MathUtils } from 'three';
import type { ExercisePose } from './exercisePose';

/** Lead with the hips, follow through with the shoulder and retract to guard. */
export function straightPunch(p: ExercisePose, phase: number, sway: number): void {
  const angle = 2 * Math.PI * phase;
  const drive = Math.sin(angle + 0.34);
  const reach = Math.sin(angle);
  const chestYaw = -0.45 * Math.sin(angle + 0.13);
  p.body(-0.024 * drive, -0.052 + 0.015 * drive ** 2, 0.022 * drive);
  p.turn('Hips', 0.07, -0.23 * drive);
  p.turn('Spine', 0.12, -0.32 * drive);
  p.turn('Spine1', 0.14, chestYaw * 0.86);
  p.turn('Spine2', 0.13, chestYaw, -0.04 * drive * sway);
  p.turn('Neck', 0.09, chestYaw * 0.35);
  p.turn('Head', 0.06, chestYaw * 0.07);

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const extension = Math.max(0, sign * reach) ** 2;
    p.leg(side, sign * 0.177, p.footZ + sign * 0.112, sign * 0.16);
    p.arm(side, {
      torsoYaw: chestYaw * (0.32 + 0.34 * extension),
      clavicleElev: 0.08 + 0.13 * extension,
      clavicleProtract: 0.21 + 0.22 * extension,
      armDrop: 1.46 + 0.09 * extension,
      armForward: 0.55 + 1.04 * extension,
      armInternalRot: 0.2 - 0.15 * extension,
      elbowFlex: 2.33 - 2.18 * extension,
      forearmPronation: 0.12 + 1.12 * extension,
      wristFlex: -0.02,
      fist: true,
    });
  }
}

/** Lift the outside arm first, then lengthen that side in a slow lateral arc. */
export function sideBend(p: ExercisePose, phase: number, sway: number): void {
  const wave = Math.sin(2 * Math.PI * phase);
  const tilt = Math.sign(wave) * MathUtils.smoothstep(Math.abs(wave), 0.38, 1);
  const roll = tilt * (0.52 + 0.08 * sway);
  p.body(0.083 * tilt, -0.013 - 0.009 * tilt ** 2, 0);
  p.turn('Hips', 0.02, 0, 0.1 * roll);
  p.turn('Spine', 0.01, 0, 0.46 * roll);
  p.turn('Spine1', 0, 0, 0.78 * roll);
  p.turn('Spine2', 0, 0, roll);
  p.turn('Neck', 0, 0, roll);
  p.turn('Head', 0.01, 0, roll * 0.9);

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const lift = MathUtils.smoothstep(sign * wave, 0, 0.82);
    p.leg(side, sign * 0.196, p.footZ, sign * 0.15);
    p.arm(side, {
      clavicleElev: 0.02 + 0.32 * lift,
      clavicleProtract: 0.04,
      armDrop: 1.32 - 2.62 * lift - sign * roll * lift,
      armForward: -0.07,
      armInternalRot: -0.05 - 0.95 * lift,
      elbowFlex: 0.19 + 0.1 * lift,
      wristFlex: 0.02 - 0.16 * lift,
      fingerCurl: 0.82 - 0.43 * lift,
    });
  }
}
