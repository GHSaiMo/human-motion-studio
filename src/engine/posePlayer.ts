import * as THREE from 'three';
import type { MotionPreset } from '../config/presets';
import { buildCanonicalBoneMap, collectBonesTopDown, retargetHumanoidClip } from './retarget';
import { applySecondaryMotionOverlay, captureRestPose, evaluateSquat } from './proceduralMotion';
import { ExercisePose } from './exercisePose';
import { basicMotions } from './basicMotion';
import { exercises } from './fitness';
import { prepareRunwayWalk } from './runwayWalk';
import { bindRunCycle } from './runCycle';

function snapshot(root: THREE.Object3D) {
  return collectBonesTopDown(root).map(bone => ({
    bone, position: bone.position.clone(), rotation: bone.quaternion.clone(),
  }));
}

function restore(pose: ReturnType<typeof snapshot>): void {
  for (const {bone, position, rotation} of pose) {
    bone.position.copy(position);
    bone.quaternion.copy(rotation);
  }
}

function bindClip(root: THREE.Object3D, clip: THREE.AnimationClip) {
  const tracks = clip.tracks.map(track => {
    const [name, property] = track.name.split('.');
    const bone = root.getObjectByName(name);
    if (!bone || (property !== 'position' && property !== 'quaternion')) {
      throw new Error('无法绑定动作轨道「' + track.name + '」');
    }
    const value = property === 'quaternion' ? bone.quaternion : bone.position;
    return { value, sample: track.createInterpolant() };
  });
  return (time: number) => {
    const t = clip.duration > 1e-4 ? time % clip.duration : 0;
    for (const {value, sample} of tracks) value.fromArray(sample.evaluate(t));
  };
}

/** Both keyframes and procedural poses pass through the same local-space blend. */
export class PosePlayer {
  readonly bones;
  readonly rest;
  private readonly bind;
  private readonly runwayWalk;
  private readonly exercisePose: ExercisePose;
  private readonly clips = new Map<string, ReturnType<typeof bindClip>>();
  private previous?: { pose: ReturnType<typeof snapshot>; runWeight: number; clearance: number };
  clearance = 0;
  runWeight = 0;
  private fadeTime = 0;
  private motion?: MotionPreset;
  private sampleClip?: ReturnType<typeof bindClip>;

  constructor(private readonly root: THREE.Group) {
    this.bones = buildCanonicalBoneMap(root);
    this.bind = snapshot(root);
    this.rest = captureRestPose(this.bones);
    this.runwayWalk = prepareRunwayWalk(root, this.bones, this.rest);
    this.exercisePose = new ExercisePose(this.bones, this.rest, this.runwayWalk?.support);
  }

  usesRunwayWalk(preset: MotionPreset): boolean {
    return preset.kind === 'basic' && preset.id === 'walk' && this.runwayWalk !== undefined;
  }

  /** Fit cloth and retarget in bind space, including unanimated fingers. */
  inBindPose<T>(scaled: boolean, fn: () => T): T {
    const pose = snapshot(this.root);
    const scale = this.root.scale.clone();
    const height = this.root.position.y;
    try {
      this.root.position.y = 0;
      if (!scaled) this.root.scale.setScalar(1);
      restore(this.bind);
      this.root.updateMatrixWorld(true);
      return fn();
    } finally {
      restore(pose);
      this.root.scale.copy(scale);
      this.root.position.y = height;
      this.root.updateMatrixWorld(true);
    }
  }

  play(preset: MotionPreset, blend: boolean, source?: THREE.Object3D, clip?: THREE.AnimationClip): void {
    let sample = this.clips.get(preset.id);
    if (!sample && preset.kind === 'clip') {
      if (!source || !clip) throw new Error('缺少动作「' + preset.label + '」的数据');
      const result = this.inBindPose(false, () => retargetHumanoidClip(this.root, source, clip, {
        lockHorizontalRoot: preset.lockHorizontalRoot,
        horizontalInfluence: preset.id === 'dance' ? 0.65 : 0.3,
        presetId: preset.id,
      }));
      if (!result) throw new Error('动作「' + preset.label + '」没有匹配的关节');
      sample = preset.id === 'run' ? bindRunCycle(this.root, result) : bindClip(this.root, result);
      this.clips.set(preset.id, sample);
    }
    this.previous = blend && this.motion
      ? { pose: snapshot(this.root), runWeight: this.runWeight, clearance: this.clearance }
      : undefined;
    this.fadeTime = 0;
    this.motion = preset;
    this.sampleClip = sample;
  }

  evaluate(time: number, dt: number, sway: number): void {
    if (!this.motion) return;
    // Solve in metres, independent of the presentation scale (e.g. Muse II).
    const {x, y, z} = this.root.scale;
    this.root.scale.setScalar(1);
    this.root.position.y = 0;
    restore(this.bind);
    // Update the full rig subtree so every bone's matrixWorld reflects the restored bind pose.
    this.root.updateMatrixWorld(true);
    this.clearance = 0;
    if (this.motion.kind === 'basic') {
      if (this.motion.id === 'walk') {
        if (!this.runwayWalk) throw new Error('当前人物缺少台步所需的脚部骨骼或鞋底');
        this.runwayWalk.sample(time, sway);
      } else {
        this.clearance = basicMotions[this.motion.id](this.exercisePose, time, sway) ?? 0;
      }
    } else if (this.motion.kind === 'procedural') {
      if (this.motion.id === 'squat') {
        evaluateSquat(time, this.bones, this.rest, sway);
      } else {
        const { duration, sample } = exercises[this.motion.id];
        this.clearance = sample(this.exercisePose, (time % duration) / duration, sway) ?? 0;
      }
    } else if (this.sampleClip) {
      this.sampleClip(time);
      this.root.updateMatrixWorld(true);
      applySecondaryMotionOverlay(this.bones, time, sway, this.motion.id);
    }
    // Procedural steps supply their sole clearance directly. Retargeted
    // running clips instead need each landing solved against the floor.
    this.runWeight = this.motion.kind === 'clip' && this.motion.id === 'run' ? 1 : 0;
    if (this.previous) {
      this.fadeTime += dt;
      const t = THREE.MathUtils.smoothstep(this.fadeTime, 0, 0.28);
      // Fade the floor constraint with the pose, including an airborne exit.
      this.clearance = THREE.MathUtils.lerp(this.previous.clearance, this.clearance, t);
      this.runWeight = THREE.MathUtils.lerp(this.previous.runWeight, this.runWeight, t);
      for (const {bone, position, rotation} of this.previous.pose) {
        bone.position.lerp(position, 1 - t);
        bone.quaternion.slerp(rotation, 1 - t);
      }
      if (t >= 1) this.previous = undefined;
    }
    this.root.scale.set(x, y, z);
    this.root.updateMatrixWorld(true);
  }
}
