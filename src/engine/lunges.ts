import { MathUtils } from 'three';
import type { ExercisePose } from './exercisePose';

/** Alternate rear steps, keeping the lead foot planted through the entire rep. */
export function reverseLunge(p: ExercisePose, phase: number, sway: number): void {
  const rear = phase < 0.5 ? 1 : -1;
  const t = (phase * 2) % 1;
  const edge = Math.min(t, 1 - t);
  const depth = Math.sin(Math.PI * t) ** 2;
  const reach = MathUtils.smoothstep(edge, 0.04, 0.33);
  const transfer = MathUtils.smoothstep(edge, 0, 0.15) * (1 - 0.55 * depth);
  const yaw = -rear * (0.08 + 0.12 * sway) * depth;

  p.body(-rear * (0.058 + 0.024 * sway) * transfer, -0.005 - 0.32 * depth, -0.274 * depth);
  p.turn('Hips', 0.11 * depth, -yaw * 0.35);
  p.turn('Spine', 0.18 * depth, yaw * 0.25);
  p.turn('Spine1', 0.21 * depth, yaw * 0.7);
  p.turn('Spine2', 0.19 * depth, yaw);
  p.turn('Neck', 0.09 * depth, yaw * 0.45);
  p.turn('Head', 0.04 * depth);

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const stepping = sign === rear;
    // Roll onto the rear toe while airborne, then hold the shoe fixed as
    // the back knee sinks. Only the stepping foot leaves the floor.
    const step = stepping ? reach : 0;
    const pitch = 0.8 * step;
    const lift = p.support(pitch).x + 0.05 * Math.sin(Math.PI * step);
    p.leg(side, sign * 0.109, p.footZ - 0.69 * step, sign * 0.06, 0, lift, pitch);

    // Drive the arm opposite the lead knee towards the chin.
    p.arm(side, {
      torsoYaw: yaw,
      clavicleProtract: 0.04 + (stepping ? 0.13 : -0.05) * depth,
      armDrop: 1.34,
      armForward: 0.04 + (stepping ? 0.83 : -0.78) * depth,
      armInternalRot: (stepping ? 0.44 : 0.08) * depth,
      elbowFlex: 0.55 + (stepping ? 1.1 : 0.32) * depth,
      forearmPronation: -0.4,
      fist: true,
    });
  }
}

/** Transfer weight over alternate knees without sliding either foot. */
export function lateralLunge(p: ExercisePose, phase: number, sway: number): void {
  const shift = Math.sin(2 * Math.PI * phase);
  const depth = shift * shift;
  const stance = 0.487;
  const travel = 0.236;
  const sitBack = 0.035 + 0.15 * depth;
  // Keep the outside leg nearly extended. A softened absolute value
  // lets the knees share the load smoothly when crossing the midline.
  const span = stance - 0.102 + travel * Math.sqrt(0.04 + 0.96 * depth);
  const height = Math.sqrt(0.8 ** 2 - span ** 2 - (sitBack + 0.016) ** 2);
  const lean = -(0.08 + 0.1 * sway) * shift;
  p.body(travel * shift, height - 0.804, -sitBack);
  p.turn('Hips', 0.06 + 0.22 * depth);
  p.turn('Spine', 0.1 + 0.32 * depth, 0, lean * 0.5);
  p.turn('Spine1', 0.12 + 0.37 * depth, 0, lean);
  p.turn('Spine2', 0.09 + 0.32 * depth, 0, lean);
  p.turn('Neck', 0.06 + 0.16 * depth, 0, lean * 0.5);
  p.turn('Head', 0.08 * depth, 0, lean * 0.25);

  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    p.leg(side, sign * stance, p.footZ, sign * 0.23, 0.12 * depth);
    p.arm(side, {
      clavicleProtract: 0.13 + 0.06 * depth,
      armDrop: 1.39,
      armForward: 0.55 + 0.11 * depth,
      armAdduct: 0.11,
      armInternalRot: 0.32,
      elbowFlex: 1.74,
      forearmPronation: -1.02,
      fist: true,
    });
  }
}
