import type { ExercisePose } from './exercisePose';
import { poleChair, poleFan, poleSwan, poleWalk } from './poleDance';
import { chairPose, treePose } from './yogaBalance';
import { trianglePose, warriorTwo } from './yogaFlow';
import { jumpingJack } from './jumpingJack';
import { lateralLunge, reverseLunge } from './lunges';
import { sideBend, straightPunch } from './upperBody';

// Support and arm swing share a cadence, but the ankle paths differ. On the
// forward drive the knee leads the foot. On the curl the heel leads instead.
function alternatingSteps(p: ExercisePose, phase: number, sway: number, curl: boolean): void {
  const angle = 2 * Math.PI * phase;
  const stride = Math.sin(angle);
  const transfer = Math.sin(angle + 0.11);
  const yaw = (curl ? 0.105 : 0.15) * transfer;
  const lean = curl ? 0.14 : 0.04;
  p.body(-(0.042 + 0.046 * sway) * transfer, -0.041 + 0.029 * stride ** 2, curl ? 0.024 : -0.018);
  p.turn('Hips', 0.04, -0.55 * yaw, 0.036 * stride);
  p.turn('Spine', lean, -0.18 * yaw);
  p.turn('Spine1', lean, 0.48 * yaw);
  p.turn('Spine2', lean, yaw, -0.025 * transfer);
  p.turn('Neck', lean * 0.55, 0.4 * yaw);
  p.turn('Head', 0.035, 0.12 * yaw);

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const up = Math.max(0, sign * stride) ** 2;
    const arc = sign * Math.cos(angle);
    const z = curl ? -0.294 * up * (1.52 - 0.52 * up) : up * (0.218 - 0.145 * arc);
    const lift = curl ? up * (0.29 + 0.29 * up) : 0.372 * up;
    const pitch = curl ? 1.65 * up : up * (0.22 + 0.36 * arc);
    p.leg(side, sign * 0.113, p.footZ + z, sign * 0.055, 0.012, lift, pitch);

    const drive = -sign * Math.sin(angle - 0.09);
    p.arm(side, {
      torsoYaw: yaw,
      clavicleElev: 0.046 + 0.04 * drive,
      clavicleProtract: 0.08 + 0.14 * drive,
      armDrop: 1.32 + 0.108 * drive,
      armForward: -0.035 + (curl ? 0.48 : 0.69) * drive,
      armInternalRot: 0.165 + 0.215 * drive,
      elbowFlex: 1.525 + 0.14 * drive,
      forearmPronation: 0.18,
      wristFlex: -0.05,
      fingerCurl: 2.25,
    });
  }
}

// Each duration is one complete cycle in playback seconds, including both sides.
type Cycle = (pose: ExercisePose, phase: number, sway: number) => number | void;
export const exercises = {
  'jumping-jack': { duration: 0.9, sample: jumpingJack },
  'high-knees': { duration: 0.84, sample: (p, t, s) => alternatingSteps(p, t, s, false) },
  'butt-kicks': { duration: 0.72, sample: (p, t, s) => alternatingSteps(p, t, s, true) },
  'reverse-lunge': { duration: 3.5, sample: reverseLunge },
  'lateral-lunge': { duration: 3.1, sample: lateralLunge },
  'straight-punch': { duration: 0.96, sample: straightPunch },
  'side-bend': { duration: 5.2, sample: sideBend },
  'yoga-tree': { duration: 8.4, sample: treePose },
  'yoga-chair': { duration: 4.2, sample: chairPose },
  'yoga-warrior': { duration: 8.4, sample: warriorTwo },
  'yoga-triangle': { duration: 8.4, sample: trianglePose },
  'pole-walk': { duration: 3.5, sample: poleWalk },
  'pole-fan': { duration: 3.8, sample: poleFan },
  'pole-chair': { duration: 2.8, sample: poleChair },
  'pole-swan': { duration: 3.35, sample: poleSwan },
} satisfies Record<string, { duration: number; sample: Cycle }>;

export type ExerciseId = keyof typeof exercises;
