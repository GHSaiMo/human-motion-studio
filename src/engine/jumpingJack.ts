import * as THREE from 'three';
import type { ExercisePose } from './exercisePose';

/** A full cycle has two landings. Return the sole clearance in metres. */
export function jumpingJack(p: ExercisePose, phase: number, sway: number): number {
  const beat = (phase * 2) % 1;
  // At the default cadence each beat lasts 0.6 s. A 0.27 s ballistic
  // flight rises 89 mm. The 109 mm push matches its take-off velocity.
  const contact = 0.275;
  const u = THREE.MathUtils.clamp((beat - contact) / (1 - 2 * contact), 0, 1);
  const flight = 4 * u * (1 - u);
  const load = Math.max(0, 1 - (Math.min(beat, 1 - beat) / contact) ** 2);

  // Keep the feet planted through compression. Push off the toes before
  // opening or closing the stance, and reach the landing width in the air.
  const stride = THREE.MathUtils.smoothstep(u, 0, 1);
  const open = phase < 0.5 ? stride : 1 - stride;
  const width = 0.092 + (0.266 + 0.036 * sway) * open;

  // Extend through take-off and start flexing before contact. The ankle
  // rolls up to finish the push while the knee is still slightly bent.
  const bend = Math.cos(Math.PI * beat) ** 4;
  const rise = 0.089 * flight;
  // Transfer the first part of the rise to the ankle so sole clearance
  // starts and ends with zero vertical speed.
  const roll = rise * (1 - flight) ** 4;
  const heel = Math.max(0, 0.035 * (1 - load) + 0.074 * (bend - load)) + roll;
  // Invert the current sole profile to pivot around the toe, in any shoe.
  let pitch = heel / 0.14;
  for (let i = 0; i < 4; i++) pitch += (heel - p.support(pitch).x) / 0.14;
  const advance = p.support(pitch).y;
  const hinge = 0.13 * bend;
  // Shorten the vertical reach as the legs splay, preserving soft knees.
  const spread = width - 0.102;
  const drop = 0.806 - Math.sqrt(0.806 ** 2 - spread ** 2) + 0.006 * open;
  p.body(0, heel - drop - 0.074 * bend, -0.061 * bend);
  p.turn('Hips', 0.02 + hinge);
  p.turn('Spine', 0.02 + hinge);
  p.turn('Spine1', 0.01 + hinge);
  p.turn('Spine2', hinge * 0.8);
  p.turn('Neck', hinge * 0.45);
  p.turn('Head', hinge * 0.12);

  // Sweep the arms continuously through take-off and follow through after
  // landing. Roll the upper arms out so the forearms arc in above the head.
  const reach = (1 - Math.cos(2 * Math.PI * (phase - 0.018))) / 2;
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const yaw = sign * (0.04 + 0.21 * open);
    p.leg(side, sign * width + Math.sin(yaw) * advance, p.footZ + Math.cos(yaw) * advance,
      yaw, 0.05 * open, heel, pitch);
    p.arm(side, {
      clavicleElev: 0.02 + 0.29 * reach,
      clavicleProtract: 0.04 + 0.06 * reach,
      armDrop: 1.31 - 2.7 * reach,
      armForward: 0.05 - 0.13 * reach,
      armInternalRot: -0.07 - 1.2 * reach,
      elbowFlex: 0.22 + 0.22 * reach ** 2,
      forearmPronation: 0.1 + 0.4 * reach,
      fingerCurl: 0.95 - 0.5 * reach,
    });
  }

  return rise - roll;
}
