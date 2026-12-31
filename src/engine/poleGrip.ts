import { Euler, MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import type { ExercisePose } from './exercisePose';
import { setWorld } from './proceduralMotion';

const up = new Vector3(0, 1, 0);

// The pole centre lies 82 mm along Muse's palm, 44.8 mm in from
// the metacarpal plane (22.3 mm of soft tissue + 22.5 mm shaft).
const tilt = 0.28;
const reachToPalm = 0.082 * Math.cos(tilt);
const riseToPalm = 0.082 * Math.sin(tilt);
const wristOffset = 0.0448;

// Successive knuckle bends around the shaft. The pinky starts closer to
// the wrist, so each finger closes on a slightly different arc.
const curls = {
  index: [0.64, 0.617, 0.86],
  middle: [0.92, 0.735, 0.66],
  ring: [0.88, 0.65, 0.69],
  pinky: [0.73, 0.522, 0.59],
} as const;

function gripRotations(side: 'Left' | 'Right') {
  const sign = side === 'Left' ? 1 : -1;
  const stem = side.toLowerCase() + 'hand';
  const joints = new Map<string, Quaternion>();
  for (const [digit, angles] of Object.entries(curls)) {
    let angle = 0;
    for (const [i, bend] of angles.entries()) {
      angle += bend;
      joints.set(stem + digit + (i + 1), new Quaternion().setFromEuler(new Euler(0, 0, -sign * angle)));
    }
  }
  // Oppose the thumb on the other side of the cylinder.
  const thumb = new Vector3(sign * 0.775, -0.445, 0.449).normalize();
  const directions = [[0.31, -0.85, 0.30], [0.11, -0.98, -0.10], [0.96, -0.12, 0.02]];
  for (const [i, [x, y, z]] of directions.entries()) {
    const target = new Vector3(sign * x, y, z).normalize();
    joints.set(stem + 'thumb' + (i + 1), new Quaternion().setFromUnitVectors(thumb, target));
  }
  return joints;
}

const grips = { Left: gripRotations('Left'), Right: gripRotations('Right') };

/** Solve a cylindrical grip about the local Y axis before rotating the whole pose. */
export function gripPole(p: ExercisePose, side: 'Left' | 'Right', height: number): void {
  const { bones, rest } = p;
  const sign = side === 'Left' ? 1 : -1;
  const clavicle = bones.get(`${side}Shoulder`);
  const arm = bones.get(`${side}Arm`);
  const forearm = bones.get(`${side}ForeArm`);
  const hand = bones.get(`${side}Hand`);
  const chest = bones.get('Spine2');
  if (!clavicle || !arm || !forearm || !hand || !chest) return;

  const high = MathUtils.smoothstep(height - chest.getWorldPosition(new Vector3()).y, 0, 0.46);
  const shoulder = chest.getWorldQuaternion(new Quaternion()).multiply(rest.neutral.get(chest)!.clone().invert());
  shoulder.multiply(new Quaternion().setFromEuler(new Euler(0, -sign * 0.34, sign * (0.1 + 0.4 * high), 'YXZ')));
  setWorld(clavicle, shoulder.multiply(rest.bindWorldQuats.get(clavicle)!));

  const start = arm.getWorldPosition(new Vector3());
  const elbow0 = rest.worldPositions.get(`${side}ForeArm`)!;
  const upper = elbow0.distanceTo(rest.worldPositions.get(`${side}Arm`)!);
  const lower = elbow0.distanceTo(rest.worldPositions.get(`${side}Hand`)!);
  const limit = upper + lower - 0.001;

  // Turn the palm around the shaft toward the forearm. As the elbow
  // straightens, point the palm more directly toward the pole.
  const along = new Vector3(-start.x, 0, -start.z).normalize();
  const elbowOut = new Vector3().crossVectors(up, along).multiplyScalar(sign);
  const targetY = height - riseToPalm;
  const reachToGrip = Math.hypot(start.x, start.z, targetY - start.y);
  const extension = MathUtils.smoothstep(reachToGrip, limit - 0.084, limit + 0.09);
  along.applyAxisAngle(up, -sign * (0.29 + 0.60 * high) * (1 - extension));
  const lateral = new Vector3().crossVectors(up, along).multiplyScalar(sign);
  const axis = new Vector3(0, targetY, 0)
    .addScaledVector(along, -reachToPalm).addScaledVector(lateral, wristOffset).sub(start);

  // If the intended hold is too high, slide along the pole instead of
  // losing contact. The upper arm and forearm retain their bind lengths.
  const dy = Math.sqrt(Math.max(0, limit ** 2 - axis.x ** 2 - axis.z ** 2));
  axis.y = MathUtils.clamp(axis.y, -dy, dy);
  const reach = MathUtils.clamp(axis.length(), Math.abs(upper - lower) + 0.001, limit);
  axis.normalize();
  const advance = (reach ** 2 + upper ** 2 - lower ** 2) / (2 * reach);
  const bend = Math.sqrt(Math.max(0, upper ** 2 - advance ** 2));
  const pole = elbowOut.clone().addScaledVector(up, -1.8 + 2.4 * high).projectOnPlane(axis).normalize();
  const upperDir = axis.clone().multiplyScalar(advance).addScaledVector(pole, bend).normalize();
  const lowerDir = axis.clone().multiplyScalar(reach - advance).addScaledVector(pole, -bend).normalize();

  // In the virtual T pose X follows the arm and Z is the thumb side.
  const basis = new Matrix4();
  const outside = new Vector3().crossVectors(axis, pole).multiplyScalar(sign).normalize();
  const orient = (dir: Vector3, normal: Vector3) => {
    const x = dir.clone().multiplyScalar(sign);
    const z = new Vector3().crossVectors(x, normal).normalize();
    return new Quaternion().setFromRotationMatrix(basis.makeBasis(x, new Vector3().crossVectors(z, x), z));
  };
  setWorld(arm, orient(upperDir, outside).multiply(rest.neutral.get(arm)!));
  setWorld(forearm, orient(lowerDir, lateral).multiply(rest.neutral.get(forearm)!));
  const palm = orient(along, lateral).multiply(new Quaternion().setFromAxisAngle(up, -sign * tilt));
  setWorld(hand, palm.clone().multiply(rest.neutral.get(hand)!));

  const q = new Quaternion();
  for (const [key, curl] of grips[side]) {
    const bone = rest.byNorm.get(key);
    if (bone) setWorld(bone, q.copy(palm).multiply(curl).multiply(rest.neutral.get(bone)!));
  }
}
