import { MathUtils, Quaternion, Vector3, type Bone } from 'three';
import type { RestPoseSnapshot } from '../proceduralMotion';
import type { CanonicalBone } from '../retarget';
import { GRAVITY } from './model';

const ARM_RANGE = MathUtils.degToRad(62);

/** Causal counterpart of NatuPy's drive_from_poses for irregular render frames.
 * A single drive in thorax axes (+X left, +Y up, +Z forward) feeds both sides. */
export class ThoraxDrive {
  readonly rotation = new Quaternion();
  private readonly chest: Bone;
  private readonly inverseBind: Quaternion;
  private readonly peak: Vector3;
  private readonly offset: Vector3;
  private readonly inverse = new Quaternion();
  private readonly delta = new Quaternion();
  private readonly previousRotation = new Quaternion();
  private readonly previousPosition = new Vector3();
  private readonly previousVelocity = new Vector3();
  private readonly previousSpin = new Vector3();
  private readonly acceleration = new Vector3();
  private readonly spin = new Vector3();
  private readonly angularAcceleration = new Vector3();
  private readonly position = new Vector3();
  private readonly velocity = new Vector3();
  private readonly omega = new Vector3();
  private readonly shoulder = new Vector3();
  private readonly tmp = new Vector3();
  private ready = false;
  private previousDt = 0;
  private elapsed = 0;

  constructor(private readonly bones: Map<CanonicalBone, Bone>, rest: RestPoseSnapshot) {
    this.chest = bones.get('Spine2')!;
    this.inverseBind = rest.bindWorldQuats.get(this.chest)!.clone().invert();
    // Muse's fitted surface peaks at y=1.2655, z=0.1965 in bind metres.
    this.peak = new Vector3(0, 1.2655, 0.1965).sub(rest.worldPositions.get('Spine2')!);
    this.offset = new Vector3();
  }

  reset(tip?: number[]): void {
    // The profile's midline origin depends on the reference N3 offset.
    if (tip) {
      this.offset.copy(this.peak);
      this.offset.y -= tip[1];
      this.offset.z -= tip[2];
    }
    this.ready = false;
    this.elapsed = this.previousDt = 0;
    this.acceleration.setScalar(0);
    this.spin.setScalar(0);
    this.angularAcceleration.setScalar(0);
  }

  private armAngle(side: 'Left' | 'Right'): number {
    const upper = this.bones.get(`${side}Arm`);
    const elbow = this.bones.get(`${side}ForeArm`);
    if (!upper || !elbow) return 0;
    const v = this.tmp.setFromMatrixPosition(elbow.matrixWorld)
      .sub(this.shoulder.setFromMatrixPosition(upper.matrixWorld))
      .applyQuaternion(this.inverse).normalize();
    // Only sagittal swing contributes. Fade out raised arms, which fall
    // outside the model, and avoid an angle wrap as the hand passes overhead.
    return Math.atan2(v.z, Math.hypot(v.x, v.y)) * (1 - MathUtils.smoothstep(v.y, 0, 0.55));
  }

  /** Call after grounding. Start a fresh history on each motion cut. */
  sample(dt: number): { drive: number[]; arm: number } {
    this.chest.getWorldQuaternion(this.rotation).multiply(this.inverseBind).normalize();
    this.inverse.copy(this.rotation).invert();
    this.position.copy(this.offset).applyQuaternion(this.rotation)
      .add(this.tmp.setFromMatrixPosition(this.chest.matrixWorld));

    if (!Number.isFinite(dt) || dt <= 0 || dt > 0.1) this.reset();
    // Accumulate very short frames before differentiating, to avoid amplifying
    // floating-point noise or a nearly duplicate animation sample.
    if (this.ready) this.elapsed += dt;
    if (!this.ready || this.elapsed >= 1 / 240) {
      if (this.ready) this.advance(this.elapsed);
      this.previousPosition.copy(this.position);
      this.previousRotation.copy(this.rotation);
      this.ready = true;
      this.elapsed = 0;
    }

    const drive = this.tmp.set(0, -GRAVITY, 0).sub(this.acceleration)
      .applyQuaternion(this.inverse).toArray();
    this.spin.toArray(drive, 3);
    this.angularAcceleration.toArray(drive, 6);
    const arm = MathUtils.clamp((this.armAngle('Left') - this.armAngle('Right')) / ARM_RANGE, -1, 1);
    return { drive, arm };
  }

  private advance(dt: number): void {
    const v = this.velocity.subVectors(this.position, this.previousPosition).divideScalar(dt);
    // Quaternion log of the shortest body-relative rotation, including
    // continuous full turns that cross the +/- pi representation boundary.
    const q = this.delta.copy(this.previousRotation).invert().multiply(this.rotation);
    const w = this.omega.set(q.x, q.y, q.z);
    const length = w.length();
    const factor = length < 1e-8 ? 2 : 2 * Math.atan2(length, Math.abs(q.w)) / length;
    w.multiplyScalar((q.w < 0 ? -factor : factor) / dt);
    if (v.lengthSq() > 8 ** 2 || w.lengthSq() > 18 ** 2) {
      this.reset();
      return;
    }
    if (this.previousDt > 0) {
      // The two secant velocities live at the midpoints of adjacent frames.
      // Filter inertial terms in time, leaving the current gravity vector exact.
      const rate = 2 / (dt + this.previousDt);
      const weight = 1 - Math.exp(-dt / 0.014);
      this.acceleration.lerp(this.tmp.subVectors(v, this.previousVelocity)
        .multiplyScalar(rate).clampLength(0, 30), weight);
      this.angularAcceleration.lerp(this.tmp.subVectors(w, this.previousSpin)
        .multiplyScalar(rate).clampLength(0, 150), weight);
      this.spin.addVectors(w, this.previousSpin).multiplyScalar(0.5);
    } else {
      this.spin.copy(w);
    }
    this.previousDt = dt;
    this.previousVelocity.copy(v);
    this.previousSpin.copy(w);
  }
}
