import * as THREE from 'three';

export type CanonicalBone =
  | 'Hips'
  | 'Spine'
  | 'Spine1'
  | 'Spine2'
  | 'Neck'
  | 'Head'
  | 'LeftShoulder'
  | 'LeftArm'
  | 'LeftForeArm'
  | 'LeftHand'
  | 'RightShoulder'
  | 'RightArm'
  | 'RightForeArm'
  | 'RightHand'
  | 'LeftUpLeg'
  | 'LeftLeg'
  | 'LeftFoot'
  | 'LeftToeBase'
  | 'RightUpLeg'
  | 'RightLeg'
  | 'RightFoot'
  | 'RightToeBase';

/**
 * Strips common rig prefixes (`mixamorig:`, `mixamorig`, `Armature_`, `Bip01`)
 * so bones across Mixamo, ReadyPlayerMe, MakeHuman, and custom GLBs match reliably.
 */
export function normalizeBoneName(raw: string): string {
  return raw
    .replace(/^mixamorig\d*[:_]?/i, '')
    .replace(/^Armature[:_]/i, '')
    .replace(/^Bip01[\s_]?/i, '')
    .trim();
}

export function collectSkinnedMeshes(root: THREE.Object3D): THREE.SkinnedMesh[] {
  const result: THREE.SkinnedMesh[] = [];
  root.traverse((obj) => {
    if ((obj as THREE.SkinnedMesh).isSkinnedMesh) {
      result.push(obj as THREE.SkinnedMesh);
    }
  });
  return result;
}

export function collectBonesTopDown(root: THREE.Object3D): THREE.Bone[] {
  const bones: THREE.Bone[] = [];
  const seen = new Set<THREE.Bone>();
  // Scene graph traversal visits parents strictly before children
  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone && !seen.has(obj as THREE.Bone)) {
      seen.add(obj as THREE.Bone);
      bones.push(obj as THREE.Bone);
    }
  });
  return bones;
}

export function buildCanonicalBoneMap(root: THREE.Object3D): Map<CanonicalBone, THREE.Bone> {
  const map = new Map<CanonicalBone, THREE.Bone>();
  const aliases: Record<string, CanonicalBone> = {
    hips: 'Hips',
    pelvis: 'Hips',
    spine: 'Spine',
    spine1: 'Spine1',
    spine2: 'Spine2',
    chest: 'Spine2',
    upperchest: 'Spine2',
    neck: 'Neck',
    head: 'Head',
    leftshoulder: 'LeftShoulder',
    leftarm: 'LeftArm',
    leftupperarm: 'LeftArm',
    leftforearm: 'LeftForeArm',
    leftlowerarm: 'LeftForeArm',
    lefthand: 'LeftHand',
    rightshoulder: 'RightShoulder',
    rightarm: 'RightArm',
    rightupperarm: 'RightArm',
    rightforearm: 'RightForeArm',
    rightlowerarm: 'RightForeArm',
    righthand: 'RightHand',
    leftupleg: 'LeftUpLeg',
    leftthigh: 'LeftUpLeg',
    leftleg: 'LeftLeg',
    leftcalf: 'LeftLeg',
    leftshin: 'LeftLeg',
    leftfoot: 'LeftFoot',
    lefttoebase: 'LeftToeBase',
    rightupleg: 'RightUpLeg',
    rightthigh: 'RightUpLeg',
    rightleg: 'RightLeg',
    rightcalf: 'RightLeg',
    rightshin: 'RightLeg',
    rightfoot: 'RightFoot',
    righttoebase: 'RightToeBase',
  };

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      const key = normalizeBoneName(obj.name).toLowerCase().replace(/[^a-z0-9]/g, '');
      const canonical = aliases[key];
      if (canonical && !map.has(canonical)) {
        map.set(canonical, obj as THREE.Bone);
      }
    }
  });

  return map;
}

const FINGER_NAMES = ['index', 'middle', 'ring', 'pinky'] as const;

/**
 * Express the actual rest frames in a shared, virtual T pose.
 *
 * - Swings each limb segment separately so bent bind elbows do not become arm twists.
 * - Uses palm width (`pinky1 -> index1`) to disambiguate forearm/hand roll.
 * - Straightens pre-curled / splayed A-pose fingers and aligns thumbs into the
 *   canonical T-pose frame so Mixamo T-pose finger curls never double-curl into claws.
 * - Applies scapulohumeral clavicle elevation compensation when an A-pose rig has
 *   both lowered arms and drooped clavicles, preventing shoulder collapse on T-pose clips.
 */
export function neutralRotations(bones: THREE.Bone[]): Map<THREE.Bone, THREE.Quaternion> {
  const byName = new Map(bones.map((b) => [normalizeBoneName(b.name).toLowerCase(), b]));
  const reference = new Map(bones.map((b) => [b, b.getWorldQuaternion(new THREE.Quaternion())]));
  const direction = (a: string, b: string): THREE.Vector3 | null => {
    const start = byName.get(a);
    const end = byName.get(b);
    if (!start || !end) return null;
    const axis = end
      .getWorldPosition(new THREE.Vector3())
      .sub(start.getWorldPosition(new THREE.Vector3()));
    return axis.lengthSq() > 1e-10 ? axis.normalize() : null;
  };

  for (const side of ['left', 'right'] as const) {
    const sign = side === 'left' ? 1 : -1;
    const lateral = new THREE.Vector3(sign, 0, 0);
    const forward = new THREE.Vector3(0, 0, 1);
    const down = new THREE.Vector3(0, -1, 0);
    const palmAcross = direction(side + 'handpinky1', side + 'handindex1');

    const align = (
      name: string,
      end: string,
      to: THREE.Vector3,
      across?: THREE.Vector3 | null,
    ): THREE.Quaternion => {
      const bone = byName.get(side + name);
      const from = direction(side + name, side + end);
      if (!bone || !from) return new THREE.Quaternion();
      if (name === 'foot') {
        // Preserve each shoe's natural heel-to-toe slope.
        from.y = 0;
        if (from.lengthSq() < 1e-6) return new THREE.Quaternion();
        from.normalize();
      }
      const swing = new THREE.Quaternion().setFromUnitVectors(from, to);
      if (across) {
        const acrossT = across.clone().applyQuaternion(swing).projectOnPlane(to);
        if (acrossT.lengthSq() > 0.1) {
          swing.premultiply(new THREE.Quaternion().setFromUnitVectors(acrossT.normalize(), forward));
        }
      }
      reference.get(bone)!.premultiply(swing);
      return swing;
    };

    align('upleg', 'leg', down);
    align('leg', 'foot', down);
    const sole = align('foot', 'toebase', forward);
    const toe = byName.get(side + 'toebase');
    if (toe) reference.get(toe)!.premultiply(sole);

    // Scapulohumeral rhythm compensation: when a rig's bind pose is an A-pose with
    // lowered arms AND a drooped clavicle (e.g. MakeHuman -31°), lifting its virtual
    // T-pose clavicle by the anatomical elevation delta prevents T-pose source clips
    // (which drop clavicles from T-pose into Idle/Walk/Run) from double-dropping shoulders.
    const shBone = byName.get(side + 'shoulder');
    const shDir = direction(side + 'shoulder', side + 'arm');
    const armDir = direction(side + 'arm', side + 'forearm');
    if (shBone && shDir && armDir) {
      const armDownRad = Math.max(0, Math.asin(THREE.MathUtils.clamp(-armDir.y, -1, 1)));
      const shDownRad = Math.max(0, Math.asin(THREE.MathUtils.clamp(-shDir.y, -1, 1)));
      if (armDownRad > 0.26 && shDownRad > 0.26) {
        const liftRad = Math.min(armDownRad * 0.28, shDownRad - 0.24);
        if (liftRad > 1e-4) {
          const liftQ = new THREE.Quaternion().setFromAxisAngle(forward, sign * liftRad);
          reference.get(shBone)!.premultiply(liftQ);
        }
      }
    }

    align('arm', 'forearm', lateral);
    align('forearm', 'hand', lateral, palmAcross);
    const palm = align('hand', 'handmiddle1', lateral, palmAcross);

    // Align every finger phalanx individually to the canonical T-pose frame so pre-curled
    // or splayed A-pose bind hands do not stack extra curl onto T-pose source animations.
    const alignedFingers = new Set<THREE.Bone>();
    const alignFingerChain = (finger: string, targetDir: THREE.Vector3) => {
      const b1 = byName.get(`${side}hand${finger}1`);
      const b2 = byName.get(`${side}hand${finger}2`);
      const b3 = byName.get(`${side}hand${finger}3`);
      const b4 = byName.get(`${side}hand${finger}4`);

      const d1 = direction(`${side}hand${finger}1`, `${side}hand${finger}2`);
      const d2 = direction(`${side}hand${finger}2`, `${side}hand${finger}3`);
      let d3 = direction(`${side}hand${finger}3`, `${side}hand${finger}4`);
      if (!d3 && b2 && b3 && d2) {
        // Rigs without *4 tip bones (e.g. MakeHuman 52-bone) orient bone +Y along the phalanx.
        const b2AxisY = new THREE.Vector3(0, 1, 0).applyQuaternion(
          b2.getWorldQuaternion(new THREE.Quaternion()),
        );
        if (d2.dot(b2AxisY) > 0.94) {
          d3 = new THREE.Vector3(0, 1, 0).applyQuaternion(
            b3.getWorldQuaternion(new THREE.Quaternion()),
          );
        }
      }

      const swingFor = (bindDir: THREE.Vector3 | null, fallback: THREE.Quaternion): THREE.Quaternion => {
        if (!bindDir) return fallback;
        const dirInT = bindDir.clone().applyQuaternion(palm).normalize();
        const fix = new THREE.Quaternion().setFromUnitVectors(dirInT, targetDir);
        return fix.multiply(palm);
      };

      const s1 = swingFor(d1, palm);
      const s2 = swingFor(d2, s1);
      const s3 = swingFor(d3, s2);

      if (b1) {
        reference.get(b1)!.premultiply(s1);
        alignedFingers.add(b1);
      }
      if (b2) {
        reference.get(b2)!.premultiply(s2);
        alignedFingers.add(b2);
      }
      if (b3) {
        reference.get(b3)!.premultiply(s3);
        alignedFingers.add(b3);
      }
      if (b4) {
        reference.get(b4)!.premultiply(s3);
        alignedFingers.add(b4);
      }
    };

    for (const finger of FINGER_NAMES) {
      alignFingerChain(finger, lateral);
    }
    const thumbTarget = new THREE.Vector3(sign * 0.775, -0.445, 0.449).normalize();
    alignFingerChain('thumb', thumbTarget);

    for (const [name, bone] of byName) {
      if (name.startsWith(side + 'hand') && name !== side + 'hand' && !alignedFingers.has(bone)) {
        reference.get(bone)!.premultiply(palm);
      }
    }
  }
  return reference;
}

/** Decompose `q = swing * twist` around unit `axis` (post-twist in local bone space). */
function decomposeSwingTwist(
  q: THREE.Quaternion,
  axis: THREE.Vector3,
  outSwing: THREE.Quaternion,
  outTwist: THREE.Quaternion,
): number {
  const s = q.w < 0 ? -1 : 1;
  const qx = q.x * s;
  const qy = q.y * s;
  const qz = q.z * s;
  const qw = q.w * s;
  const dot = qx * axis.x + qy * axis.y + qz * axis.z;
  outTwist.set(axis.x * dot, axis.y * dot, axis.z * dot, qw);
  if (outTwist.lengthSq() < 1e-10) {
    outTwist.identity();
  } else {
    outTwist.normalize();
  }
  const twistAngle = 2 * Math.atan2(dot, qw);
  outSwing.set(qx, qy, qz, qw).multiply(outTwist.clone().invert()).normalize();
  return twistAngle;
}

/** Decompose `q = twist * swing` around unit `axis` (pre-twist in parent bone space). */
function decomposePreTwistSwing(
  q: THREE.Quaternion,
  axis: THREE.Vector3,
  outTwist: THREE.Quaternion,
  outSwing: THREE.Quaternion,
): number {
  const s = q.w < 0 ? -1 : 1;
  const qx = q.x * s;
  const qy = q.y * s;
  const qz = q.z * s;
  const qw = q.w * s;
  const dot = qx * axis.x + qy * axis.y + qz * axis.z;
  outTwist.set(axis.x * dot, axis.y * dot, axis.z * dot, qw);
  if (outTwist.lengthSq() < 1e-10) {
    outTwist.identity();
  } else {
    outTwist.normalize();
  }
  const twistAngle = 2 * Math.atan2(dot, qw);
  outSwing.copy(outTwist).invert().multiply(new THREE.Quaternion(qx, qy, qz, qw)).normalize();
  return twistAngle;
}

function softCompressAngle(angle: number, start: number, ceiling: number): number {
  if (angle <= start) return angle;
  const span = ceiling - start;
  return start + span * Math.tanh((angle - start) / (span * 1.45));
}

interface FingerKeyInfo {
  side: 'left' | 'right';
  sign: 1 | -1;
  finger: 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
  phalanx: 1 | 2 | 3 | 4;
  parentKey: string;
}

function parseFingerKey(key: string): FingerKeyInfo | null {
  const m = /^(left|right)hand(thumb|index|middle|ring|pinky)([1-4])$/.exec(key);
  if (!m) return null;
  const side = m[1] as 'left' | 'right';
  const finger = m[2] as FingerKeyInfo['finger'];
  const phalanx = Number(m[3]) as 1 | 2 | 3 | 4;
  const parentKey = phalanx === 1 ? `${side}hand` : `${side}hand${finger}${phalanx - 1}`;
  return { side, sign: side === 'left' ? 1 : -1, finger, phalanx, parentKey };
}

export function retargetHumanoidClip(
  targetRoot: THREE.Object3D,
  sourceRoot: THREE.Object3D,
  sourceClip: THREE.AnimationClip,
  options: {
    lockHorizontalRoot?: boolean;
    horizontalInfluence?: number;
    fps?: number;
    presetId?: string;
  } = {},
): THREE.AnimationClip | null {
  const targetBones = collectBonesTopDown(targetRoot);
  const sourceBones = collectBonesTopDown(sourceRoot);
  if (targetBones.length === 0 || sourceBones.length === 0) return null;

  // Snapshot target bone poses before retargeting so caller's live rig stays intact.
  // NOTE: Do NOT call `skeleton.pose()` — GLTF rigs already load in their true bind pose,
  // whereas Three.js `skeleton.pose()` corrupts bones under 0.01-scaled Mixamo Armatures.
  const savedPos = targetBones.map((b) => b.position.clone());
  const savedQuat = targetBones.map((b) => b.quaternion.clone());
  const savedScale = targetBones.map((b) => b.scale.clone());

  targetRoot.updateMatrixWorld(true);
  sourceRoot.updateMatrixWorld(true);

  const sourceByNorm = new Map<string, THREE.Bone>();
  for (const sb of sourceBones) {
    const key = normalizeBoneName(sb.name).toLowerCase();
    if (!sourceByNorm.has(key)) sourceByNorm.set(key, sb);
  }

  interface MatchedPair {
    key: string;
    target: THREE.Bone;
    source: THREE.Bone;
    isHips: boolean;
    bindOffsetQ: THREE.Quaternion; // Q_src_ref^-1 * Q_tgt_ref
    tgtRefQ: THREE.Quaternion;
    tgtRefInvQ: THREE.Quaternion;
    tgtBindWorldQ: THREE.Quaternion;
    quatValues: Float32Array;
    posValues?: Float32Array;
  }

  // Detect 2-frame additive-reference pose clips (e.g. Xbot `sad_pose`,
  // dur ~0.067s, frame 0 = idle reference at t=0.033s, frame 1 = actual target pose at t=0.067s).
  // Sample the true target pose at `sourceClip.duration` cleanly instead of strobing frame 0/1.
  const isTwoFramePoseClip =
    sourceClip.duration <= 0.15 &&
    sourceClip.tracks.some((t) => t.times.length === 2 && t.times[0] > 0.005);

  const fps = options.fps ?? 30;
  const duration = isTwoFramePoseClip ? 1.0 : Math.max(0.05, sourceClip.duration);
  const numFrames = isTwoFramePoseClip ? 2 : Math.max(2, Math.round(duration * fps) + 1);
  const times = new Float32Array(numFrames);
  const sampleTimes = new Float32Array(numFrames);
  for (let i = 0; i < numFrames; i++) {
    times[i] = (i / (numFrames - 1)) * duration;
    sampleTimes[i] = isTwoFramePoseClip ? sourceClip.duration : times[i];
  }

  const pairs: MatchedPair[] = [];
  const pairByKey = new Map<string, MatchedPair>();
  const srcReference = neutralRotations(sourceBones);
  const tgtReference = neutralRotations(targetBones);
  const srcHipBindWorld = new THREE.Vector3(0, 1, 0);
  const tgtHipBindWorld = new THREE.Vector3(0, 1, 0);
  let hipScaleRatio = 1.0;

  for (const tb of targetBones) {
    const key = normalizeBoneName(tb.name).toLowerCase();
    const sb = sourceByNorm.get(key);
    if (!sb) continue;

    const tgtRefQ = tgtReference.get(tb)!.clone();
    const bindOffsetQ = srcReference.get(sb)!.clone().invert().multiply(tgtRefQ);
    const isHips = key === 'hips' || key === 'pelvis';

    if (isHips) {
      sb.getWorldPosition(srcHipBindWorld);
      tb.getWorldPosition(tgtHipBindWorld);
      hipScaleRatio = Math.max(0.4, tgtHipBindWorld.y) / Math.max(0.4, srcHipBindWorld.y);
    }

    const pair: MatchedPair = {
      key,
      target: tb,
      source: sb,
      isHips,
      bindOffsetQ,
      tgtRefQ,
      tgtRefInvQ: tgtRefQ.clone().invert(),
      tgtBindWorldQ: tb.getWorldQuaternion(new THREE.Quaternion()),
      quatValues: new Float32Array(numFrames * 4),
      posValues: isHips ? new Float32Array(numFrames * 3) : undefined,
    };
    pairs.push(pair);
    pairByKey.set(key, pair);
  }

  if (pairs.length === 0) return null;

  const srcMixer = new THREE.AnimationMixer(sourceRoot);
  const action = srcMixer.clipAction(sourceClip);
  // LoopOnce + clampWhenFinished guarantees `t = sourceClip.duration` samples the true end
  // keyframe instead of wrapping back to `t = 0`.
  action.setLoop(THREE.LoopOnce, 1);
  action.clampWhenFinished = true;
  action.play();

  const hipPair = pairs.find((p) => p.isHips);
  let meanSrcHipX = srcHipBindWorld.x;
  let meanSrcHipZ = srcHipBindWorld.z;
  const tmpVec = new THREE.Vector3();

  // Pre-scan hip X/Z mean and source foot height baseline for grounded-foot leveling.
  const srcLeftFoot = sourceByNorm.get('leftfoot');
  const srcRightFoot = sourceByNorm.get('rightfoot');
  let minSrcFootYLeft = Infinity;
  let minSrcFootYRight = Infinity;

  const sampleAt = (t: number) => {
    action.reset();
    action.setLoop(THREE.LoopOnce, 1);
    action.clampWhenFinished = true;
    action.play();
    srcMixer.setTime(t);
    sourceRoot.updateMatrixWorld(true);
  };

  {
    let sumX = 0;
    let sumZ = 0;
    for (let f = 0; f < numFrames; f++) {
      sampleAt(sampleTimes[f]);
      if (hipPair && options.lockHorizontalRoot) {
        hipPair.source.getWorldPosition(tmpVec);
        sumX += tmpVec.x;
        sumZ += tmpVec.z;
      }
      if (srcLeftFoot) {
        srcLeftFoot.getWorldPosition(tmpVec);
        if (tmpVec.y < minSrcFootYLeft) minSrcFootYLeft = tmpVec.y;
      }
      if (srcRightFoot) {
        srcRightFoot.getWorldPosition(tmpVec);
        if (tmpVec.y < minSrcFootYRight) minSrcFootYRight = tmpVec.y;
      }
    }
    if (hipPair && options.lockHorizontalRoot) {
      meanSrcHipX = sumX / numFrames;
      meanSrcHipZ = sumZ / numFrames;
    }
  }

  const hInf = options.lockHorizontalRoot ? (options.horizontalInfluence ?? 0.32) : 1.0;
  const presetId = options.presetId ?? sourceClip.name.toLowerCase();
  const isRun = presetId === 'run';
  const isDance = presetId === 'dance' || presetId === 'sambadance';
  const isCalmHand = presetId === 'idle' || presetId === 'walk';
  const calmFingerScale = presetId === 'idle' ? .56 : .66;

  // Bind and animated clavicles must both be relative to the chest. Using
  // the moving chest as the bind reference cancels its turn and clamps the
  // shoulders against world forward when the dancer faces away.
  const chest = pairByKey.get('spine2');
  const shoulders = [];
  for (const side of ['left', 'right']) {
    const key = side + 'shoulder';
    const shoulder = pairByKey.get(key);
    if (!chest || !shoulder) continue;
    const rest = chest.tgtBindWorldQ.clone().multiply(chest.tgtRefInvQ).invert()
      .multiply(shoulder.tgtBindWorldQ).multiply(shoulder.tgtRefInvQ).normalize();
    shoulders.push({ key, sign: side === 'left' ? 1 : -1, rest, inverse: rest.clone().invert() });
  }

  const qSrcWorld = new THREE.Quaternion();
  const qParentWorld = new THREE.Quaternion();
  const qLocal = new THREE.Quaternion();
  const pSrcWorld = new THREE.Vector3();
  const pTgtWorld = new THREE.Vector3();
  const mRotation = new THREE.Matrix4();
  const mParentInv = new THREE.Matrix4();

  const mapped = new Set<THREE.Object3D>(pairs.map((p) => p.target));
  const rawDeltaByKey = new Map<string, THREE.Quaternion>();
  const finalDeltaByKey = new Map<string, THREE.Quaternion>();
  const fingerInfoByKey = new Map<string, FingerKeyInfo>();
  for (const p of pairs) {
    const fi = parseFingerKey(p.key);
    if (fi) fingerInfoByKey.set(p.key, fi);
  }

  const qSwing = new THREE.Quaternion();
  const qTwist = new THREE.Quaternion();
  const qRel = new THREE.Quaternion();
  const qCorr = new THREE.Quaternion();
  const eTmp = new THREE.Euler();
  const vAxis = new THREE.Vector3();
  const vFwd = new THREE.Vector3();
  const vSide = new THREE.Vector3();
  const vHorizSide = new THREE.Vector3();
  const vUp = new THREE.Vector3();
  const worldUp = new THREE.Vector3(0, 1, 0);

  // Sample every frame top-down with clean biomechanical post-retarget hygiene
  for (let f = 0; f < numFrames; f++) {
    sampleAt(sampleTimes[f]);

    // 1. Collect raw neutral-frame world deltas D_raw = Q_src_anim * Q_src_ref^-1
    rawDeltaByKey.clear();
    finalDeltaByKey.clear();
    for (const pair of pairs) {
      qSrcWorld.setFromRotationMatrix(mRotation.extractRotation(pair.source.matrixWorld));
      const rawWorld = qSrcWorld.clone().multiply(pair.bindOffsetQ);
      const dRaw = rawWorld.multiply(pair.tgtRefInvQ).normalize();
      rawDeltaByKey.set(pair.key, dRaw);
      finalDeltaByKey.set(pair.key, dRaw.clone());
    }

    // 2. Limit elevation and protraction in the moving torso frame.
    const torso = finalDeltaByKey.get('spine2');
    if (torso) {
      for (const { key, sign, rest, inverse } of shoulders) {
        const shoulder = finalDeltaByKey.get(key)!;
        qRel.copy(torso).invert().multiply(shoulder).premultiply(inverse).normalize();
        eTmp.setFromQuaternion(qRel, 'YXZ');
        const elevation = sign * THREE.MathUtils.clamp(sign * eTmp.z, -.20, .45);
        const protraction = THREE.MathUtils.clamp(eTmp.y, -.38, .38);
        if (elevation !== eTmp.z || protraction !== eTmp.y) {
          eTmp.z = elevation;
          eTmp.y = protraction;
          shoulder.copy(torso).multiply(rest).multiply(qCorr.setFromEuler(eTmp)).normalize();
        }
      }
    }

    // 3. Arm -> ForeArm -> Hand chain:
    //    - Soft-clamp extreme elbow flexion (>92° -> max 115°) to eliminate LBS V-pinch in Dance.
    //    - Prevent elbow hyperextension and non-anatomical valgus/varus.
    //    - Distribute axial wrist pronation/supination twist onto ForeArm so wrists never candy-wrapper pinch.
    for (const side of ['left', 'right'] as const) {
      const sign = side === 'left' ? 1 : -1;
      const armKey = `${side}arm`;
      const faKey = `${side}forearm`;
      const handKey = `${side}hand`;
      const dArm = finalDeltaByKey.get(armKey);
      const dFaRaw = rawDeltaByKey.get(faKey);
      const dHandRaw = rawDeltaByKey.get(handKey);
      if (!dArm || !dFaRaw) continue;

      vAxis.set(sign, 0, 0);

      // Original forearm relative to upper arm (in canonical T-pose frame)
      qRel.copy(rawDeltaByKey.get(armKey)!).invert().multiply(dFaRaw).normalize();
      let faTwist = decomposeSwingTwist(qRel, vAxis, qSwing, qTwist);

      // Decompose elbow swing into anatomical hinge flexion (around -sign*Y) + valgus (around Z)
      eTmp.setFromQuaternion(qSwing, 'YZX');
      let elbowFlex = -sign * eTmp.y;
      let elbowValgus = eTmp.z;
      const origFlex = elbowFlex;
      // Prevent hyperextension and soft-compress extreme >92° bends that pinch LBS meshes
      elbowFlex = Math.max(0.02, softCompressAngle(elbowFlex, 1.60, 2.02));
      // Damp non-anatomical sideways elbow bend
      elbowValgus = THREE.MathUtils.clamp(elbowValgus, -0.09, 0.09);

      // Compute wrist relative rotation from raw forearm -> raw hand BEFORE modifying forearm
      let wristTwistTransferred = 0;
      let qHandRelClean: THREE.Quaternion | null = null;
      if (dHandRaw) {
        const qWristRaw = dFaRaw.clone().invert().multiply(dHandRaw).normalize();
        const wristTwist = decomposePreTwistSwing(qWristRaw, vAxis, qTwist, qSwing);
        // Transfer 60% of axial wrist twist onto ForeArm (anatomy: pronation belongs in forearm!)
        const desiredTransfer = wristTwist * 0.62;
        const maxFaTwist = 0.72; // ~41° safe forearm pronation without pinching elbow
        const clampedFaTwist = THREE.MathUtils.clamp(faTwist + desiredTransfer, -maxFaTwist, maxFaTwist);
        wristTwistTransferred = clampedFaTwist - faTwist;
        faTwist = clampedFaTwist;

        // Cap residual wrist axial twist to ±8.5° so the wrist never candy-wrapper twists
        const remWristTwist = THREE.MathUtils.clamp(wristTwist - wristTwistTransferred, -0.15, 0.15);
        const qRemTwist = new THREE.Quaternion().setFromAxisAngle(vAxis, remWristTwist);

        // Soft-clamp extreme wrist flexion / deviation (keeps palms graceful in Dance/Walk/Run)
        eTmp.setFromQuaternion(qSwing, 'YZX');
        const maxWristDev = isDance ? 0.54 : 0.42;
        const maxWristFlex = isDance ? 0.72 : 0.52;
        eTmp.x = 0;
        eTmp.y = THREE.MathUtils.clamp(eTmp.y, -maxWristDev, maxWristDev);
        eTmp.z = THREE.MathUtils.clamp(eTmp.z, -maxWristFlex, maxWristFlex);
        const qWristRawClean = qRemTwist.multiply(new THREE.Quaternion().setFromEuler(eTmp)).normalize();
        // Strip any residual Euler holonomy twist beyond ±11° around forearm axis
        const totalTw = decomposePreTwistSwing(qWristRawClean, vAxis, qTwist, qSwing);
        const clampedTotalTw = THREE.MathUtils.clamp(totalTw, -0.19, 0.19);
        qHandRelClean = new THREE.Quaternion()
          .setFromAxisAngle(vAxis, clampedTotalTw)
          .multiply(qSwing)
          .normalize();
      }

      // Reconstruct clean ForeArm delta
      eTmp.set(0, -sign * elbowFlex, elbowValgus, 'YZX');
      const qFaSwingClean = new THREE.Quaternion().setFromEuler(eTmp);
      const qFaTwistClean = new THREE.Quaternion().setFromAxisAngle(vAxis, faTwist);
      const dFaNew = dArm.clone().multiply(qFaSwingClean).multiply(qFaTwistClean).normalize();
      finalDeltaByKey.set(faKey, dFaNew);

      // Reconstruct clean Hand delta inheriting the updated ForeArm
      if (dHandRaw && qHandRelClean) {
        // When elbow flexion was compressed, keep wrist clean relative to new forearm
        void origFlex;
        const dHandNew = dFaNew.clone().multiply(qHandRelClean).normalize();
        finalDeltaByKey.set(handKey, dHandNew);
      }
    }

    // 4. Fingers & Thumbs: eliminate claw over-curls, palm-piercing fists, and Run sticking-out index finger
    const runMiddleCurlBySide: Record<'left' | 'right', [number, number, number]> = {
      left: [0, 0, 0],
      right: [0, 0, 0],
    };
    if (isRun) {
      // Pre-read middle finger curls so index finger harmonizes cleanly into a natural athletic fist
      for (const side of ['left', 'right'] as const) {
        const sign = side === 'left' ? 1 : -1;
        for (const ph of [1, 2, 3] as const) {
          const k = `${side}handmiddle${ph}`;
          const pk = ph === 1 ? `${side}hand` : `${side}handmiddle${ph - 1}`;
          const dc = rawDeltaByKey.get(k);
          const dp = rawDeltaByKey.get(pk);
          if (dc && dp) {
            qRel.copy(dp).invert().multiply(dc).normalize();
            eTmp.setFromQuaternion(qRel, 'ZYX');
            runMiddleCurlBySide[side][ph - 1] = -sign * eTmp.z;
          }
        }
      }
    }

    for (const pair of pairs) {
      const fi = fingerInfoByKey.get(pair.key);
      if (!fi) continue;
      const dpRaw = rawDeltaByKey.get(fi.parentKey);
      const dcRaw = rawDeltaByKey.get(pair.key);
      const dpNew = finalDeltaByKey.get(fi.parentKey);
      if (!dpRaw || !dcRaw || !dpNew) continue;

      qRel.copy(dpRaw).invert().multiply(dcRaw).normalize();
      eTmp.setFromQuaternion(qRel, 'ZYX');

      if (fi.finger === 'thumb') {
        // Thumb has natural opposition at CMC (1) and hinge bend at MCP/IP (2, 3)
        if (isCalmHand) {
          eTmp.x *= 0.45;
          eTmp.y *= calmFingerScale;
          eTmp.z *= calmFingerScale;
        }
        const maxBend = fi.phalanx === 1 ? 0.58 : fi.phalanx === 2 ? 0.55 : 0.48;
        eTmp.x = THREE.MathUtils.clamp(eTmp.x, -0.35, 0.35);
        eTmp.y = THREE.MathUtils.clamp(eTmp.y, -maxBend, maxBend);
        eTmp.z = THREE.MathUtils.clamp(eTmp.z, -maxBend, maxBend);
      } else {
        let curl = -fi.sign * eTmp.z;
        let splay = fi.sign * eTmp.y;
        const twist = fi.sign * eTmp.x * 0.2;

        if (isCalmHand) {
          // Soften xbot's stiff robot claw into a graceful relaxed studio hand cascade
          const cascadeBias =
            fi.finger === 'index'
              ? 0.82
              : fi.finger === 'middle'
                ? 0.94
                : fi.finger === 'ring'
                  ? 1.02
                  : 1.06;
          curl *= calmFingerScale * cascadeBias;
          splay *= 0.55;
        } else if (isRun && fi.finger === 'index' && fi.phalanx <= 3) {
          // Harmonize index finger with middle finger so it never sticks out awkwardly in Run
          const midC = runMiddleCurlBySide[fi.side][fi.phalanx - 1];
          if (midC > 0.35) {
            curl = Math.max(curl, midC * 0.88);
          }
          splay *= 0.45;
        }

        const minCurl = fi.phalanx === 1 ? -0.08 : 0.0;
        const maxCurl = isCalmHand
          ? fi.phalanx === 1
            ? 0.56
            : fi.phalanx === 2
              ? 0.62
              : 0.38
          : fi.phalanx === 1
            ? 1.05
            : fi.phalanx === 2
              ? 1.12
              : 0.72;
        const maxSplay = fi.phalanx === 1 ? 0.18 : 0.06;

        curl = THREE.MathUtils.clamp(curl, minCurl, maxCurl);
        splay = THREE.MathUtils.clamp(splay, -maxSplay, maxSplay);

        eTmp.set(fi.sign * twist, fi.sign * splay, -fi.sign * curl, 'ZYX');
      }

      qCorr.setFromEuler(eTmp);
      finalDeltaByKey.set(pair.key, dpNew.clone().multiply(qCorr).normalize());
    }

    // 5. Lower body: Knee valgus/hyperextension guard, Grounded Foot Roll Leveling,
    //    and Run trailing-foot plantarflexion.
    const srcHipYPos = hipPair ? hipPair.source.getWorldPosition(new THREE.Vector3()) : null;
    for (const side of ['left', 'right'] as const) {
      const upKey = `${side}upleg`;
      const legKey = `${side}leg`;
      const footKey = `${side}foot`;
      const toeKey = `${side}toebase`;
      const dUp = finalDeltaByKey.get(upKey);
      const dLegRaw = rawDeltaByKey.get(legKey);
      const dFootRaw = rawDeltaByKey.get(footKey);
      const dToeRaw = rawDeltaByKey.get(toeKey);

      let kneeFlexRad = 0;
      if (dUp && dLegRaw) {
        qRel.copy(rawDeltaByKey.get(upKey)!).invert().multiply(dLegRaw).normalize();
        eTmp.setFromQuaternion(qRel, 'XYZ');
        // Positive X = knee flexion backward; prevent hyperextension and clamp extreme sideways valgus
        kneeFlexRad = Math.max(0.015, eTmp.x);
        const clampedValgus = THREE.MathUtils.clamp(eTmp.z, -0.10, 0.10);
        const clampedTwist = THREE.MathUtils.clamp(eTmp.y, -0.22, 0.22);
        eTmp.set(kneeFlexRad, clampedTwist, clampedValgus, 'XYZ');
        const dLegNew = dUp.clone().multiply(new THREE.Quaternion().setFromEuler(eTmp)).normalize();
        finalDeltaByKey.set(legKey, dLegNew);

        if (dFootRaw) {
          const qAnkleRel = dLegRaw.clone().invert().multiply(dFootRaw).normalize();
          const dFootNew = dLegNew.clone().multiply(qAnkleRel).normalize();

          const srcFootBone = sourceByNorm.get(footKey);
          const minY = side === 'left' ? minSrcFootYLeft : minSrcFootYRight;
          const footPos = srcFootBone ? srcFootBone.getWorldPosition(new THREE.Vector3()) : null;
          const footClearance = footPos && Number.isFinite(minY) ? Math.max(0, footPos.y - minY) : 0;

          // Grounded foot lateral roll leveling: keeps flat shoes planted solidly on y = 0
          // instead of tilting onto their outer knife-edge during wide Dance steps.
          const groundWeight = 1 - THREE.MathUtils.smoothstep(footClearance, 0.018, 0.060);
          let footLevelQ: THREE.Quaternion | null = null;
          if (groundWeight > 0.001) {
            vFwd.set(0, 0, 1).applyQuaternion(dFootNew).normalize();
            vSide.set(1, 0, 0).applyQuaternion(dFootNew).normalize();
            vHorizSide.crossVectors(worldUp, vFwd);
            if (vHorizSide.lengthSq() > 0.04) {
              vHorizSide.normalize();
              vUp.crossVectors(vFwd, vHorizSide).normalize();
              const rollRad = Math.atan2(vSide.dot(vUp), vSide.dot(vHorizSide));
              const allowRoll = 0.035; // ~2.0° natural micro-roll
              if (Math.abs(rollRad) > allowRoll) {
                const excess = (rollRad - Math.sign(rollRad) * allowRoll) * 0.92 * groundWeight;
                footLevelQ = new THREE.Quaternion().setFromAxisAngle(vFwd, -excess);
                dFootNew.premultiply(footLevelQ).normalize();
              }
            }
          }

          // Run trailing-foot plantarflexion: relaxes the stiff 90° airborne foot during backswing
          let toePlantarQ: THREE.Quaternion | null = null;
          if (isRun && footPos && srcHipYPos && footClearance > 0.08 && kneeFlexRad > 0.95) {
            const behindHip = srcHipYPos.z - footPos.z;
            if (behindHip > 0.02) {
              const swingW =
                THREE.MathUtils.smoothstep(footClearance, 0.08, 0.28) *
                THREE.MathUtils.smoothstep(behindHip, 0.02, 0.22) *
                THREE.MathUtils.smoothstep(kneeFlexRad, 0.95, 1.65);
              if (swingW > 0.01) {
                vSide.set(1, 0, 0).applyQuaternion(dFootNew).normalize();
                const plantarQ = new THREE.Quaternion().setFromAxisAngle(vSide, 0.42 * swingW);
                dFootNew.premultiply(plantarQ).normalize();
                toePlantarQ = new THREE.Quaternion().setFromAxisAngle(vSide, 0.16 * swingW);
              }
            }
          }

          finalDeltaByKey.set(footKey, dFootNew);

          if (dToeRaw) {
            const qToeRel = dFootRaw.clone().invert().multiply(dToeRaw).normalize();
            const dToeNew = dFootNew.clone().multiply(qToeRel).normalize();
            if (toePlantarQ) dToeNew.premultiply(toePlantarQ).normalize();
            finalDeltaByKey.set(toeKey, dToeNew);
          }
        }
      }
    }

    // 6. Write cleaned world rotations into target bones top-down and bake local keyframe tracks
    for (const pair of pairs) {
      const { key, target, source, isHips, tgtRefQ } = pair;
      const parent = target.parent;
      const dFinal = finalDeltaByKey.get(key)!;
      const qTgtWorld = dFinal.clone().multiply(tgtRefQ).normalize();

      if (parent) {
        qParentWorld.setFromRotationMatrix(mRotation.extractRotation(parent.matrixWorld));
        qLocal.copy(qParentWorld).invert().multiply(qTgtWorld).normalize();
      } else {
        qLocal.copy(qTgtWorld).normalize();
      }
      target.quaternion.copy(qLocal);
      pair.quatValues[f * 4] = qLocal.x;
      pair.quatValues[f * 4 + 1] = qLocal.y;
      pair.quatValues[f * 4 + 2] = qLocal.z;
      pair.quatValues[f * 4 + 3] = qLocal.w;

      // Hip world translation mapped cleanly into target hip's parent local space
      if (isHips && pair.posValues) {
        source.getWorldPosition(pSrcWorld);
        const dx = (pSrcWorld.x - meanSrcHipX) * hipScaleRatio * hInf;
        const dy = (pSrcWorld.y - srcHipBindWorld.y) * hipScaleRatio;
        const dz = (pSrcWorld.z - meanSrcHipZ) * hipScaleRatio * hInf;
        pTgtWorld.set(tgtHipBindWorld.x + dx, tgtHipBindWorld.y + dy, tgtHipBindWorld.z + dz);

        if (parent) {
          mParentInv.copy(parent.matrixWorld).invert();
          pTgtWorld.applyMatrix4(mParentInv);
        }
        target.position.copy(pTgtWorld);
        pair.posValues[f * 3] = pTgtWorld.x;
        pair.posValues[f * 3 + 1] = pTgtWorld.y;
        pair.posValues[f * 3 + 2] = pTgtWorld.z;
      }

      // Parent-first traversal avoids recursively updating the entire subtree for every joint.
      target.updateWorldMatrix(false, false);
      // Keep any unmapped intermediate twist/roll joints current too.
      for (const child of target.children) {
        if (!mapped.has(child)) child.updateMatrixWorld(true);
      }
    }
  }

  // Restore target bones exactly
  targetBones.forEach((b, idx) => {
    b.position.copy(savedPos[idx]);
    b.quaternion.copy(savedQuat[idx]);
    b.scale.copy(savedScale[idx]);
  });
  targetRoot.updateMatrixWorld(true);
  srcMixer.stopAllAction();

  // Assemble clean Three.js tracks directly targeting scene-graph Bone names
  const tracks: THREE.KeyframeTrack[] = [];
  for (const pair of pairs) {
    if (pair.posValues) {
      tracks.push(new THREE.VectorKeyframeTrack(`${pair.target.name}.position`, times, pair.posValues));
    }
    tracks.push(new THREE.QuaternionKeyframeTrack(`${pair.target.name}.quaternion`, times, pair.quatValues));
  }

  return new THREE.AnimationClip(`${sourceClip.name}_retargeted`, duration, tracks);
}

/**
 * Normalizes a freshly loaded character root so its lowest foot/sole touches y = 0
 * and its standing height is standardized to ~1.72m (before AppearancePreset.bodyScale).
 *
 * Uses live world-space skeleton bone bounds rather than `Box3.setFromObject`, which
 * mis-measures Mixamo SkinnedMeshes whose parent Armature carries a `0.01` cm->m scale.
 */
export function normalizeCharacterGroundAndHeight(
  root: THREE.Object3D,
  targetHeightMeters = 1.72,
): { baseScale: number; baseOffsetY: number } {
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);

  let minY = Infinity;
  let maxY = -Infinity;
  let hasHeadTop = false;
  let hasToe = false;
  const p = new THREE.Vector3();

  root.traverse((obj) => {
    if ((obj as THREE.Bone).isBone) {
      obj.getWorldPosition(p);
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
      const n = normalizeBoneName(obj.name).toLowerCase();
      if (n.includes('headtop')) hasHeadTop = true;
      if (n.includes('toe')) hasToe = true;
    }
  });

  if (!Number.isFinite(minY) || !Number.isFinite(maxY) || maxY - minY < 0.05) {
    const box = new THREE.Box3().setFromObject(root);
    minY = box.min.y;
    maxY = box.max.y;
  } else {
    minY -= hasToe ? 0.025 : 0.075;
    if (!hasHeadTop) maxY += 0.14;
  }

  const currentHeight = Math.max(0.2, maxY - minY);
  const baseScale = targetHeightMeters / currentHeight;

  root.scale.setScalar(baseScale);
  const baseOffsetY = -minY * baseScale;
  root.position.y = baseOffsetY;
  root.updateMatrixWorld(true);

  return { baseScale, baseOffsetY };
}
