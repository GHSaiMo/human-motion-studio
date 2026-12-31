import { MathUtils } from 'three';
import type { ExercisePose } from './exercisePose';

const { smoothstep, smootherstep } = MathUtils;
const tau = Math.PI * 2;
const sides = ['Left', 'Right'] as const;

// Quiet breathing, small weight transfers and a slower change in gaze.
// Keep both heels planted, including during the lateral shifts.
function idle(p: ExercisePose, time: number, sway: number) {
  const breath = Math.sin(tau * time / 3.4);
  const transfer = Math.sin(tau * time / 6.8);
  const glance = Math.sin(tau * time / 4.8) * .085;
  const roll = (.012 + .025 * sway) * transfer;
  p.body((.014 + .024 * sway) * transfer, -.001 + .001 * breath, 0);
  p.turn('Hips', .025, -.03 * transfer, roll);
  p.turn('Spine', .018, -.01 * transfer, .48 * roll);
  p.turn('Spine1', .01 - .007 * breath, .009 * transfer);
  p.turn('Spine2', -.022 - .012 * breath, .024 * transfer, -.54 * roll);
  p.turn('Neck', .01, .5 * glance, -.25 * roll);
  p.turn('Head', .025 + .007 * breath, glance, -.38 * roll);
  for (const side of sides) {
    const sign = side === 'Left' ? 1 : -1;
    p.leg(side, sign * .105, p.footZ + sign * .032, sign * .11);
    p.arm(side, {
      torsoYaw: .024 * transfer,
      clavicleElev: -.11 + .015 * breath,
      clavicleProtract: -.035,
      armDrop: 1.4 - sign * roll,
      armForward: -.056 + sign * .025 * transfer,
      elbowFlex: .26 + .023 * breath,
      armInternalRot: .08,
      forearmPronation: .17,
      wristFlex: -.05,
      fingerCurl: 1.24,
    });
  }
}

// Travel along the ground at constant speed through stance. The ankle
// returns via the rear kick and the forward reach, matching the stance
// velocity at contact. The shoe's roll is added to this path separately.
function stride(u: number) {
  const speed = -1.85;
  const landing = .196;
  const rollOff = .34, kick = .49, reach = .935;
  if (u < rollOff) return landing + speed * u;
  if (u < kick) {
    const t = (u - rollOff) / (kick - rollOff);
    return MathUtils.lerp(landing + speed * rollOff, -.636, smoothstep(t, 0, 1))
      + speed * (kick - rollOff) * t * (1 - t) ** 2;
  }
  if (u < reach) return MathUtils.lerp(-.636, .245, smoothstep(u, kick, reach));
  const t = (u - reach) / (1 - reach);
  return MathUtils.lerp(.245, landing, smoothstep(t, 0, 1)) + speed * (1 - reach) * t * t * (t - 1);
}

function run(p: ExercisePose, time: number, sway: number) {
  // One stride every 0.75 s at the studio's default playback speed. Match
  // the top of the pelvis arc to the flight between consecutive footfalls.
  const cycle = (time / .56) % 1;
  const phase = tau * cycle;
  const load = Math.cos(phase - 1.02);
  const swing = Math.cos(phase - 2.08);
  const yaw = -.18 * swing;
  const lean = .14 + .012 * Math.sin(2 * phase);
  p.body((.012 + .017 * sway) * load, -.061 - .031 * Math.cos(2 * (phase - 1.02)), 0);
  p.turn('Hips', .11, -.69 * yaw, .035 * load);
  p.turn('Spine', lean, -.28 * yaw, .016 * load);
  p.turn('Spine1', lean, .45 * yaw);
  p.turn('Spine2', lean, yaw, -.023 * load);
  p.turn('Neck', .08, .41 * yaw);
  p.turn('Head', .045 + .009 * Math.cos(2 * phase), .1 * yaw);

  let clearance = Infinity;
  for (const side of sides) {
    const sign = side === 'Left' ? 1 : -1;
    const u = (cycle + (sign > 0 ? 0 : .5)) % 1;
    const flight = Math.PI * Math.max(0, u - .315) / .685;
    const lift = Math.sin(flight) ** 2 * (.25 + .16 * Math.cos(flight));
    clearance = Math.min(clearance, lift);
    const pitch = 1.26 * (smoothstep(u, .19, .57) - smoothstep(u, .6, .90));
    const contact = p.support(pitch);
    const footYaw = .04 * sign;
    const x = sign * (.067 + .035 * Math.sin(flight) ** 2) + Math.sin(footYaw) * contact.y;
    p.leg(side, x, stride(u) + Math.cos(footYaw) * contact.y, footYaw, .012, contact.x + lift, pitch);
    const pump = swing * sign;
    p.arm(side, {
      torsoYaw: yaw,
      clavicleElev: .017 + .036 * pump,
      clavicleProtract: .06 + .14 * pump,
      armDrop: 1.36 + .066 * pump,
      armForward: -.16 + .72 * pump,
      armInternalRot: .18 + .17 * pump,
      elbowFlex: 1.5 + .24 * pump,
      forearmPronation: .15,
      wristFlex: -.065,
      fingerCurl: 2.28,
    });
  }
  return clearance;
}

// Eight-count side step and touch. Lead with the fingertips on the first
// four counts, then sweep across the front as each trailing foot taps in.
function dance(p: ExercisePose, time: number, sway: number) {
  const count = (time / .39) % 8;
  const angle = count * Math.PI / 2;
  const shift = -Math.cos(angle - .13);
  const accent = Math.cos(count * tau - .4);
  const twist = Math.sin(angle);
  const sweep = (1 - Math.sin(.5 * angle)) / 2;
  const yaw = .245 * twist;
  const roll = (.048 + .05 * sway) * shift;
  p.body((.12 + .072 * sway) * shift, -.044 - .016 * accent, .026 * twist);
  p.turn('Hips', .06, -.21 * twist, roll);
  p.turn('Spine', .06, -.08 * twist, .54 * roll);
  p.turn('Spine1', .046, .1 * twist);
  p.turn('Spine2', .025, yaw, -.84 * roll);
  p.turn('Neck', .014, yaw + .08 * shift, -.4 * roll);
  p.turn('Head', .024 + .02 * accent, yaw + .19 * shift, .025 * twist);

  for (const side of sides) {
    const sign = side === 'Left' ? 1 : -1;
    const u = (count + (sign > 0 ? 0 : 2)) % 4;
    const step = Math.min(u, 4 - u);
    const open = smootherstep(step, .025, .96);
    const arc = Math.sin(Math.PI * Math.min(1, step)) ** 2;
    const pitch = .26 * arc;
    const heel = p.support(pitch).x + .045 * arc;
    p.leg(side, sign * (-.045 + .305 * open), p.footZ + .1 * (1 - open),
      sign * (.02 + .16 * open), .03, heel, pitch);

    const reach = (1 + sign * Math.sin(angle - .66)) / 2;
    p.arm(side, {
      torsoYaw: yaw,
      clavicleElev: -.03 + .17 * reach,
      clavicleProtract: .065 + .19 * reach * sweep,
      armDrop: 1.16 - (1.47 - .75 * sweep) * reach,
      armAdduct: .68 * reach * sweep,
      armForward: .07 + (.12 + .75 * sweep) * reach,
      armInternalRot: .22 - .86 * reach,
      elbowFlex: 1.18 - .91 * reach,
      forearmPronation: .12 + .35 * reach,
      wristFlex: -.09 + .14 * Math.sin(angle - .99) * sign,
      wristDev: -.1 * reach,
      fingerCurl: 1.08 - .56 * reach,
    });
  }
}

export const basicMotions = { idle, run, dance };
