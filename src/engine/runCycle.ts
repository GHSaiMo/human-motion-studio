import * as THREE from 'three';
import { setWorld } from './proceduralMotion';
import type { CanonicalBone } from './retarget';

/** The retargeter bakes uniformly spaced keys with a repeated final pose. */
export function bindRunCycle(root: THREE.Object3D, clip: THREE.AnimationClip) {
  const count = clip.tracks[0].times.length - 1;
  const tracks = clip.tracks.map(track => {
    const [name, property] = track.name.split('.');
    const bone = root.getObjectByName(name)!;
    const rotation = property === 'quaternion';
    const src = track.values;
    const keys = Array.from({ length: count }, (_, i) => {
      const k = i * (rotation ? 4 : 3);
      return new THREE.Vector4(src[k], src[k + 1], src[k + 2], rotation ? src[k + 3] : 0);
    });
    return { bone, rotation, keys };
  });
  const value = new THREE.Vector4();
  return (time: number) => {
    // A cyclic cubic B-spline keeps velocity continuous through the 30 Hz
    // samples, including the seam, without adding latency at other speeds.
    const phase = time / clip.duration * count;
    const frame = THREE.MathUtils.euclideanModulo(Math.floor(phase), count);
    const u = phase - Math.floor(phase), v = 1 - u;
    const weights = [v ** 3 / 6, 2 / 3 - u * u * (1 - u / 2), 2 / 3 - v * v * (1 - v / 2), u ** 3 / 6];
    for (const { bone, rotation, keys } of tracks) {
      value.set(0, 0, 0, 0);
      for (let j = 0; j < 4; j++) {
        const key = keys[(frame + count + j - 1) % count];
        // q and -q are equivalent. Keep the four controls on one hemisphere.
        const flip = rotation && key.dot(keys[frame]) < 0;
        value.addScaledVector(key, flip ? -weights[j] : weights[j]);
      }
      if (rotation) bone.quaternion.set(value.x, value.y, value.z, value.w).normalize();
      else bone.position.set(value.x, value.y, value.z);
    }
  };
}

const hip = new THREE.Vector3(), knee = new THREE.Vector3(), ankle = new THREE.Vector3();
const thigh = new THREE.Vector3(), shin = new THREE.Vector3();
const axis = new THREE.Vector3(), pole = new THREE.Vector3(), target = new THREE.Vector3();
const thighQ = new THREE.Quaternion(), shinQ = new THREE.Quaternion(), footQ = new THREE.Quaternion();
const turn = new THREE.Quaternion();

/** Two-link IK in the animated knee plane. Keep ankle roll, toe pitch and stride intact. */
export function settleRunningFoot(
  bones: Map<CanonicalBone, THREE.Bone>, side: 'Left' | 'Right', clearance: number, runWeight: number,
): void {
  const band = 0.014 * runWeight;
  if (clearance >= band) return;
  const upper = bones.get(`${side}UpLeg`), lower = bones.get(`${side}Leg`), foot = bones.get(`${side}Foot`);
  if (!upper || !lower || !foot) return;

  upper.getWorldPosition(hip);
  lower.getWorldPosition(knee);
  foot.getWorldPosition(ankle);
  const a = thigh.subVectors(knee, hip).length();
  const b = shin.subVectors(ankle, knee).length();
  // Smooth maximum of the floor and the moving foot. It matches position and
  // velocity at either side of contact, without pulling the knee straight.
  ankle.y += clearance <= -band ? -clearance : (band - clearance) ** 2 / (4 * band);
  axis.subVectors(ankle, hip);
  const d = axis.length();
  if (d <= Math.abs(a - b)) return;
  axis.normalize();
  pole.copy(thigh).projectOnPlane(axis);
  if (pole.lengthSq() < 1e-8) return;
  const along = (a * a + d * d - b * b) / (2 * d);
  pole.setLength(Math.sqrt(Math.max(0, a * a - along * along)));
  knee.copy(hip).addScaledVector(axis, along).add(pole);

  upper.getWorldQuaternion(thighQ);
  lower.getWorldQuaternion(shinQ);
  foot.getWorldQuaternion(footQ);
  turn.setFromUnitVectors(thigh.normalize(), target.subVectors(knee, hip).normalize());
  setWorld(upper, thighQ.premultiply(turn));
  turn.setFromUnitVectors(shin.normalize(), target.subVectors(ankle, knee).normalize());
  setWorld(lower, shinQ.premultiply(turn));
  setWorld(foot, footQ);
}
