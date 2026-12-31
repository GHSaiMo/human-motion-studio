import * as THREE from 'three';
import { plantLeg, poseNaturalArmAndHand, setWorld, type RestPoseSnapshot } from './proceduralMotion';
import type { CanonicalBone } from './retarget';

type Side = 'Left' | 'Right';
type Arm = Parameters<typeof poseNaturalArmAndHand>[3];

const relaxedArm: Arm = {
  torsoYaw: 0, clavicleElev: 0.02, clavicleProtract: 0.03,
  armDrop: 1.27, armForward: 0.05, armAdduct: 0, armInternalRot: -0.06,
  elbowFlex: 0.24, forearmPronation: 0.06, wristFlex: 0.04, wristDev: 0, fingerCurl: 0.92,
};

/** Set the pelvis and spine first, then solve limbs in the rig's unscaled bind space. */
export class ExercisePose {
  readonly footZ: number;
  private readonly origin = new THREE.Vector3();
  private readonly rotation = new THREE.Quaternion();
  private readonly angles = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    readonly bones: Map<CanonicalBone, THREE.Bone>,
    readonly rest: RestPoseSnapshot,
    // Reuse the runway's rolling contact profile for the currently visible shoe.
    readonly support: (pitch: number) => THREE.Vector2 = pitch => new THREE.Vector2(0.12 * Math.sin(pitch), 0),
  ) {
    const feet = rest.worldPositions;
    this.footZ = ((feet.get('LeftFoot')?.z ?? rest.hipBaseWorldPos.z) +
      (feet.get('RightFoot')?.z ?? rest.hipBaseWorldPos.z)) / 2;
  }

  body(x: number, y: number, z: number): void {
    const hips = this.bones.get('Hips');
    if (!hips) return;
    const target = this.origin.set(x, y, z).add(this.rest.hipBaseWorldPos);
    hips.position.copy(hips.parent ? hips.parent.worldToLocal(target) : target);
  }

  turn(key: CanonicalBone, pitch: number, yaw = 0, roll = 0): void {
    const bone = this.bones.get(key);
    const neutral = bone && this.rest.neutral.get(bone);
    if (bone && neutral) setWorld(bone, this.rotation.setFromEuler(this.angles.set(pitch, yaw, roll)).multiply(neutral));
  }

  leg(side: Side, x: number, z: number, yaw = 0, kneeOut = 0, lift = 0, pitch = 0, toePitch = pitch): void {
    plantLeg(side, this.bones, this.rest, x, z, yaw, kneeOut, lift, pitch, toePitch);
  }

  arm(side: Side, params: Partial<Arm>): void {
    poseNaturalArmAndHand(side, this.bones, this.rest, { ...relaxedArm, ...params });
  }
}
