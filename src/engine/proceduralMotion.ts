import * as THREE from 'three';
import {
  collectBonesTopDown,
  neutralRotations,
  normalizeBoneName,
  type CanonicalBone,
} from './retarget';

type Bones = Map<CanonicalBone, THREE.Bone>;

export interface RestPoseSnapshot {
  positions: Map<CanonicalBone, THREE.Vector3>;
  quaternions: Map<CanonicalBone, THREE.Quaternion>;
  worldPositions: Map<CanonicalBone, THREE.Vector3>;
  neutral: Map<THREE.Bone, THREE.Quaternion>;
  byNorm: Map<string, THREE.Bone>;
  bindWorldQuats: Map<THREE.Bone, THREE.Quaternion>;
  hipBaseWorldPos: THREE.Vector3;
}

export function captureRestPose(bones: Bones): RestPoseSnapshot {
  const positions = new Map<CanonicalBone, THREE.Vector3>();
  const quaternions = new Map<CanonicalBone, THREE.Quaternion>();
  const worldPositions = new Map<CanonicalBone, THREE.Vector3>();
  const hips = bones.get('Hips');
  const allBones = hips ? collectBonesTopDown(hips) : [...bones.values()];
  const neutral = neutralRotations(allBones);
  const byNorm = new Map<string, THREE.Bone>();
  const bindWorldQuats = new Map<THREE.Bone, THREE.Quaternion>();
  for (const b of allBones) {
    const k = normalizeBoneName(b.name).toLowerCase();
    if (!byNorm.has(k)) byNorm.set(k, b);
    bindWorldQuats.set(b, b.getWorldQuaternion(new THREE.Quaternion()));
  }
  for (const [key, bone] of bones) {
    positions.set(key, bone.position.clone());
    quaternions.set(key, bone.quaternion.clone());
    worldPositions.set(key, bone.getWorldPosition(new THREE.Vector3()));
  }
  const hipBaseWorldPos = worldPositions.get('Hips') ?? new THREE.Vector3(0, 0.96, 0);
  return { positions, quaternions, worldPositions, neutral, byNorm, bindWorldQuats, hipBaseWorldPos };
}

const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const eulerZYX = new THREE.Euler(0, 0, 0, 'ZYX');
const delta = new THREE.Quaternion();
const parentQ = new THREE.Quaternion();
const worldQ = new THREE.Quaternion();
const point = new THREE.Vector3();

export function setWorld(bone: THREE.Bone, rotation: THREE.Quaternion): void {
  if (bone.parent) {
    bone.parent.getWorldQuaternion(parentQ);
    bone.quaternion.copy(parentQ).invert().multiply(rotation).normalize();
  } else {
    bone.quaternion.copy(rotation);
  }
  bone.updateWorldMatrix(false, false);
}

const thighOrigin = new THREE.Vector3();
const ankle = new THREE.Vector3();
const knee = new THREE.Vector3();
const legAxis = new THREE.Vector3();
const kneePole = new THREE.Vector3();
const down = new THREE.Vector3(0, -1, 0);

/**
 * Two-link analytical leg IK with knee pole strictly aligned over the foot's
 * toe direction (plus optional slight outward tracking) to prevent valgus collapse.
 * The ankle target is in bind-pose metres. The default holds the toe flat
 * during a heel lift. A rigid shoe can supply matching foot and toe pitches.
 */
export function plantLeg(
  side: 'Left' | 'Right',
  bones: Bones,
  rest: RestPoseSnapshot,
  footX: number,
  footZ: number,
  footYaw: number,
  kneeOutBias = 0,
  heelLift = 0,
  footPitch = heelLift > 1e-4 ? heelLift * 3.0 : 0,
  toePitch = 0,
): void {
  const upper = bones.get(`${side}UpLeg`);
  const lower = bones.get(`${side}Leg`);
  const foot = bones.get(`${side}Foot`);
  const toe = bones.get(`${side}ToeBase`);
  if (!upper || !lower || !foot) return;

  const sign = side === 'Left' ? 1 : -1;
  const hip0 = rest.worldPositions.get(`${side}UpLeg`)!;
  const knee0 = rest.worldPositions.get(`${side}Leg`)!;
  const foot0 = rest.worldPositions.get(`${side}Foot`)!;
  const a = hip0.distanceTo(knee0);
  const b = knee0.distanceTo(foot0);

  upper.getWorldPosition(thighOrigin);
  ankle.set(footX, foot0.y + heelLift, footZ);
  legAxis.subVectors(ankle, thighOrigin);
  // Keep a gentle ~3° minimum standing flexion so the leg never snaps through straight singularity
  const maxReach = (a + b) * 0.9982;
  const reach = THREE.MathUtils.clamp(legAxis.length(), Math.abs(a - b) + 1e-4, maxReach);
  legAxis.normalize();

  const along = (a * a + reach * reach - b * b) / (2 * reach);
  const height = Math.sqrt(Math.max(0, a * a - along * along));

  const poleYaw = footYaw + sign * kneeOutBias;
  kneePole.set(Math.sin(poleYaw), 0, Math.cos(poleYaw)).projectOnPlane(legAxis);
  if (kneePole.lengthSq() < 1e-6) {
    kneePole.set(0, 0, 1);
  } else {
    kneePole.normalize();
  }

  knee.copy(thighOrigin).addScaledVector(legAxis, along).addScaledVector(kneePole, height);
  ankle.copy(thighOrigin).addScaledVector(legAxis, reach);

  // Align thigh and shin cleanly around the pole plane with zero valgus twist
  const thighDir = point.subVectors(knee, thighOrigin).normalize();
  const thighYawQ = delta.setFromEuler(euler.set(0, poleYaw, 0)).clone();
  worldQ.setFromUnitVectors(down, thighDir).multiply(thighYawQ).multiply(rest.neutral.get(upper)!);
  setWorld(upper, worldQ);

  const shinDir = point.subVectors(ankle, knee).normalize();
  const shinYawQ = delta.setFromEuler(euler.set(0, footYaw, 0)).clone();
  worldQ.setFromUnitVectors(down, shinDir).multiply(shinYawQ).multiply(rest.neutral.get(lower)!);
  setWorld(lower, worldQ);

  // Apply ankle and toe pitch independently of the solved shin angle.
  const footWorldDelta = delta.setFromEuler(euler.set(footPitch, footYaw, 0)).clone();
  setWorld(foot, worldQ.copy(footWorldDelta).multiply(rest.neutral.get(foot)!));
  if (toe && rest.neutral.has(toe)) {
    // Keep a rigid shoe together or leave the toe flat for a planted pose.
    const toeDelta = delta.setFromEuler(euler.set(toePitch, footYaw, 0));
    setWorld(toe, worldQ.copy(toeDelta).multiply(rest.neutral.get(toe)!));
  }
}

/**
 * Hierarchical zero-valgus arm chain evaluated in canonical T-pose coordinates.
 *
 * - Clavicle elevates and protracts proportionally to arm flexion/abduction (scapulohumeral
 *   rhythm), preventing shoulder socket pinching or garment clipping.
 * - Forearm inherits UpperArm and applies PURE anatomical elbow hinge flexion + forearm
 *   pronation/supination, guaranteeing mathematically 0.0° elbow valgus/sideways bend.
 * - Hand inherits ForeArm and applies soft wrist extension/deviation with 0.0° axial twist.
 * - All 5 fingers receive a graceful physiological cascade (index -> pinky increasing curl)
 *   so hands never appear splayed like starfish or rigid like mannequin paddles.
 */
const qArmDelta = new THREE.Quaternion();
const qForeArmDelta = new THREE.Quaternion();
const qHandDelta = new THREE.Quaternion();
const qLocalStep = new THREE.Quaternion();
const qFingerParent = new THREE.Quaternion();
const qFingerCur = new THREE.Quaternion();
const axWorldX = new THREE.Vector3(1, 0, 0);
const axWorldY = new THREE.Vector3(0, 1, 0);
const axHinge = new THREE.Vector3();
const axForward = new THREE.Vector3(0, 0, 1);

export function poseNaturalArmAndHand(
  side: 'Left' | 'Right',
  bones: Bones,
  rest: RestPoseSnapshot,
  params: {
    torsoYaw: number;
    /** Clavicle elevation above its own bind pose (rad, positive = lift up) */
    clavicleElev: number;
    /** Clavicle forward protraction (rad, positive = forward) */
    clavicleProtract: number;
    /** Upper arm abduction down from T-pose horizontal (rad, ~1.28 = relaxed beside body) */
    armDrop: number;
    /** Upper arm forward flexion (rad, positive = swing forward) */
    armForward: number;
    /** Upper arm horizontal adduction inward toward centerline (rad, positive = bring inward) */
    armAdduct: number;
    /** Upper arm humeral internal rotation (rad, positive = turns flexed forearm inward toward chest) */
    armInternalRot: number;
    /** Anatomical elbow flexion (rad, positive = natural forward bend, 0.22 = soft standing, 1.0 = bent) */
    elbowFlex: number;
    /** Forearm pronation (rad, positive = palm turns downward/backward, 0 = palm inward) */
    forearmPronation: number;
    /** Wrist flexion (+ = palmward, - = slight graceful extension) */
    wristFlex: number;
    /** Wrist ulnar/radial deviation */
    wristDev: number;
    /** Finger relaxation curl multiplier (1.0 = soft natural studio cascade) */
    fingerCurl: number;
    /** A closed fist needs the index finger to curl as far as the other fingers. */
    fist?: boolean;
  },
): void {
  const sign = side === 'Left' ? 1 : -1;
  const sideLower = side.toLowerCase();
  const spine2 = bones.get('Spine2');
  const shoulder = bones.get(`${side}Shoulder`);
  const arm = bones.get(`${side}Arm`);
  const forearm = bones.get(`${side}ForeArm`);
  const hand = bones.get(`${side}Hand`);

  // 1. Clavicle: move gently relative to Spine2 and its OWN bind orientation so A-pose and T-pose rigs
  //    both get smooth scapulohumeral motion without over-shrugging or collapsing.
  if (shoulder && spine2 && rest.bindWorldQuats.has(shoulder) && rest.neutral.has(spine2)) {
    const sp2Cur = spine2.getWorldQuaternion(new THREE.Quaternion());
    const sp2Delta = sp2Cur.clone().multiply(rest.neutral.get(spine2)!.clone().invert());
    const shBind = rest.bindWorldQuats.get(shoulder)!;
    // Apply elevation around Spine2's forward axis (+Z) and protraction around Spine2's up axis (+Y)
    const shNudge = qLocalStep.setFromEuler(
      euler.set(0, -sign * params.clavicleProtract, sign * params.clavicleElev),
    );
    worldQ.copy(sp2Delta).multiply(shNudge).multiply(shBind).normalize();
    setWorld(shoulder, worldQ);
  }

  // 2. Upper arm in canonical T-pose frame:
  //    Note: rotating around world +X by +angle sends +Z toward -Y (inward/palmward) identically
  //    for BOTH Left (+X) and Right (-X) arms, guaranteeing exact mirror symmetry!
  axHinge.set(0, -sign, 0);

  if (arm && rest.neutral.has(arm)) {
    const qDrop = new THREE.Quaternion().setFromAxisAngle(axForward, -sign * params.armDrop);
    const qFwd = new THREE.Quaternion().setFromAxisAngle(axWorldX, -params.armForward);
    const qAdduct = new THREE.Quaternion().setFromAxisAngle(axWorldY, -sign * params.armAdduct);
    const qYaw = new THREE.Quaternion().setFromAxisAngle(axWorldY, params.torsoYaw);
    const qHumerusRot = new THREE.Quaternion().setFromAxisAngle(axWorldX, params.armInternalRot);

    qArmDelta.copy(qYaw).multiply(qAdduct).multiply(qFwd).multiply(qDrop).multiply(qHumerusRot).normalize();
    setWorld(arm, worldQ.copy(qArmDelta).multiply(rest.neutral.get(arm)!));
  }

  // 3. ForeArm: pure hinge flexion around -sign*Y + pure mirror-symmetric forearm pronation around +X.
  //    Mathematically guarantees ZERO sideways elbow valgus!
  if (forearm && rest.neutral.has(forearm)) {
    const qElbowHinge = new THREE.Quaternion().setFromAxisAngle(axHinge, params.elbowFlex);
    const qPronate = new THREE.Quaternion().setFromAxisAngle(axWorldX, params.forearmPronation);
    qForeArmDelta.copy(qArmDelta).multiply(qElbowHinge).multiply(qPronate).normalize();
    setWorld(forearm, worldQ.copy(qForeArmDelta).multiply(rest.neutral.get(forearm)!));
  }

  // 4. Hand: pure 2-DOF wrist flexion & subtle deviation (ZERO axial wrist twist!)
  if (hand && rest.neutral.has(hand)) {
    // In T-pose, palmward flexion rotates sign*X toward -Y -> rotation around -sign*Z
    const qWristFlex = new THREE.Quaternion().setFromAxisAngle(axForward, -sign * params.wristFlex);
    const qWristDev = new THREE.Quaternion().setFromAxisAngle(axHinge, params.wristDev);
    qHandDelta.copy(qForeArmDelta).multiply(qWristFlex).multiply(qWristDev).normalize();
    setWorld(hand, worldQ.copy(qHandDelta).multiply(rest.neutral.get(hand)!));
  }

  // 5. Relaxed physiological finger cascade (all 5 digits, 3 phalanges each)
  const k = params.fingerCurl;
  const fingerSpecs: ReadonlyArray<{
    name: string;
    c1: number;
    c2: number;
    c3: number;
    splay: number;
  }> = [
    { name: 'index', c1: 0.24 * k, c2: 0.34 * k, c3: 0.18 * k, splay: 0.04 },
    { name: 'middle', c1: 0.31 * k, c2: 0.42 * k, c3: 0.22 * k, splay: 0.0 },
    { name: 'ring', c1: 0.38 * k, c2: 0.50 * k, c3: 0.26 * k, splay: -0.04 },
    { name: 'pinky', c1: 0.44 * k, c2: 0.56 * k, c3: 0.30 * k, splay: -0.07 },
  ];

  for (const spec of fingerSpecs) {
    qFingerParent.copy(qHandDelta);
    const curls = params.fist ? [1.4, 1.62, 0.96] : [spec.c1, spec.c2, spec.c3];
    for (let p = 1; p <= 3; p++) {
      const bone = rest.byNorm.get(`${sideLower}hand${spec.name}${p}`);
      if (!bone || !rest.neutral.has(bone)) continue;
      const splay = p === 1 && !params.fist ? spec.splay : 0;
      eulerZYX.set(0, sign * splay, -sign * curls[p - 1], 'ZYX');
      qLocalStep.setFromEuler(eulerZYX);
      qFingerCur.copy(qFingerParent).multiply(qLocalStep).normalize();
      setWorld(bone, worldQ.copy(qFingerCur).multiply(rest.neutral.get(bone)!));
      qFingerParent.copy(qFingerCur);
    }
  }

  // Thumb: soft opposition tucked naturally alongside the index finger (never splayed sideways)
  qFingerParent.copy(qHandDelta);
  const thumbSteps: ReadonlyArray<[number, number, number]> = params.fist ? [
    [0.08, sign * 0.45, -sign * 0.15],
    [0, sign * 0.55, sign * 0.16],
    [0, sign * 0.47, sign * 0.45],
  ] : [
    [0.04 * k, sign * 0.22 * k, sign * 0.08 * k],
    [0.0, sign * 0.10 * k, -sign * 0.12 * k],
    [0.0, sign * 0.08 * k, -sign * 0.16 * k],
  ];
  for (let p = 1; p <= 3; p++) {
    const bone = rest.byNorm.get(`${sideLower}handthumb${p}`);
    if (!bone || !rest.neutral.has(bone)) continue;
    eulerZYX.set(thumbSteps[p - 1][0], thumbSteps[p - 1][1], thumbSteps[p - 1][2], 'ZYX');
    qLocalStep.setFromEuler(eulerZYX);
    qFingerCur.copy(qFingerParent).multiply(qLocalStep).normalize();
    setWorld(bone, worldQ.copy(qFingerCur).multiply(rest.neutral.get(bone)!));
    qFingerParent.copy(qFingerCur);
  }
}

export function evaluateSquat(
  timeSec: number,
  bones: Bones,
  rest: RestPoseSnapshot,
  swayAmount: number,
): void {
  const hips = bones.get('Hips');
  if (!hips) return;

  const rotate = (key: CanonicalBone, pitch: number, yaw: number, roll = 0) => {
    const bone = bones.get(key);
    if (!bone) return;
    const base = rest.neutral.get(bone);
    if (base) setWorld(bone, worldQ.setFromEuler(euler.set(pitch, yaw, roll)).multiply(base));
  };

  const hipHeight = rest.hipBaseWorldPos.y;
  const baseFootZ =
    ((rest.worldPositions.get('LeftFoot')?.z ?? rest.hipBaseWorldPos.z) +
      (rest.worldPositions.get('RightFoot')?.z ?? rest.hipBaseWorldPos.z)) *
    0.5;

  // Smooth eased squat cycle with a gentle pause at upright standing and at deep bottom
  const phase = timeSec * 2.05;
  const raw = (1 - Math.cos(phase)) * 0.5;
  const depth = THREE.MathUtils.smoothstep(raw, 0.04, 0.96);
  const breath = Math.sin(phase) * 0.012;
  const microSway = Math.sin(timeSec * 1.15) * 0.008 * swayAmount;

  // Stand genuinely tall at depth=0 (subtle ~7° soft standing knees), descend smoothly into deep squat
  point.copy(rest.hipBaseWorldPos);
  point.x += microSway;
  point.y = rest.hipBaseWorldPos.y + hipHeight * (0.002 - depth * 0.324);
  point.z = baseFootZ + 0.004 - depth * hipHeight * 0.21;
  hips.position.copy(hips.parent ? hips.parent.worldToLocal(point) : point);

  // Athletic neutral spine hinge: proud chest, gazing steadily forward
  rotate('Hips', 0.02 + 0.24 * depth, microSway * 0.4, -microSway * 0.4);
  rotate('Spine', 0.02 + 0.36 * depth + breath, microSway * 0.2, microSway * 0.25);
  rotate('Spine1', 0.01 + 0.42 * depth + breath, 0, microSway * 0.15);
  rotate('Spine2', -0.01 + 0.35 * depth, 0, 0);
  rotate('Neck', -0.01 + 0.15 * depth, 0, 0);
  rotate('Head', 0.02 * depth, 0, -microSway * 0.15);

  // Wide balanced squat stance (~33cm apart, toes turned out ~14°), knees track cleanly over toes
  for (const side of ['Left', 'Right'] as const) {
    const sign = side === 'Left' ? 1 : -1;
    const footX = sign * 0.166;
    const footYaw = sign * 0.24;
    plantLeg(side, bones, rest, footX, baseFootZ, footYaw, 0.04 * depth);

    // Graceful athletic counterbalance arms:
    // - Standing (depth=0): relaxed beside body, soft 14° elbow, palms facing thighs
    // - Bottom (depth=1): elbows softly bent ~68° brought naturally in front of sternum
    poseNaturalArmAndHand(side, bones, rest, {
      torsoYaw: 0,
      clavicleElev: 0.02 + 0.15 * depth,
      clavicleProtract: 0.03 + 0.18 * depth,
      armDrop: THREE.MathUtils.lerp(1.27, 1.18, depth),
      armForward: THREE.MathUtils.lerp(0.05, 0.72, depth),
      armAdduct: THREE.MathUtils.lerp(0.0, 0.08, depth),
      armInternalRot: THREE.MathUtils.lerp(-0.06, 0.42, depth),
      elbowFlex: THREE.MathUtils.lerp(0.24, 1.18, depth),
      forearmPronation: THREE.MathUtils.lerp(0.06, 0.32, depth),
      wristFlex: THREE.MathUtils.lerp(0.04, -0.05, depth),
      wristDev: THREE.MathUtils.lerp(0.0, -0.04, depth),
      fingerCurl: THREE.MathUtils.lerp(0.92, 1.08, depth),
    });
  }
}

/** Applied to a fresh animation sample, never to the last frame's overlay. */
export function applySecondaryMotionOverlay(
  bones: Bones,
  timeSec: number,
  swayStrength: number,
  motionId?: string,
): void {
  const isStaticPose = motionId === 'idle';
  const freq = isStaticPose ? 2.1 : 4.4;
  const amp = isStaticPose ? 0.055 : 0.14;
  const sway = (swayStrength - 0.35) * amp * Math.sin(timeSec * freq);
  const breath = Math.sin(timeSec * 2.2) * 0.016;

  const nudge = (key: CanonicalBone, pitch: number, yaw: number, roll: number) => {
    const bone = bones.get(key);
    if (!bone) return;
    bone.getWorldQuaternion(worldQ);
    delta.setFromEuler(euler.set(pitch, yaw, roll));
    setWorld(bone, worldQ.premultiply(delta));
  };

  // Avoid tilting grounded feet by keeping Hips roll minimal on stationary clips
  const hipRollScale = isStaticPose ? 0.12 : 0.32;
  nudge('Hips', 0, sway * 0.7, sway * hipRollScale);
  nudge('Spine2', breath, -sway * 0.35, -sway * 0.15);
}
