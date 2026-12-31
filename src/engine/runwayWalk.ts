import * as THREE from 'three';
import type { CanonicalBone } from './retarget';
import { plantLeg, poseNaturalArmAndHand, setWorld, type RestPoseSnapshot } from './proceduralMotion';

type Bones = Map<CanonicalBone, THREE.Bone>;
const { smoothstep, smootherstep, lerp } = THREE.MathUtils;
const swingStart = 0.53;
const strideLength = 1.006; // metres per full cycle, shared by both feet

// Sample -0.1 through 1.5 radians, from heel strike to a fully pointed foot.
const pitchStep = 0.01;
const origin = 10;
const directions = Array.from({ length: 161 }, (_, i) => {
  const pitch = (i - origin) * pitchStep;
  return { sin: Math.sin(pitch), cos: Math.cos(pitch) };
});

// Sample the rolling contact of the actual sole at each ankle pitch. Its
// support height is the greatest vertical drop of any vertex from the ankle.
// Integrating that height gives the forward travel of the ankle as the shoe
// rolls over the changing contact point, without sliding the supporting toe.
function soleProfile(mesh: THREE.SkinnedMesh, foot: THREE.Bone, rest: RestPoseSnapshot) {
  const ankle = rest.worldPositions.get('LeftFoot')!;
  const toNeutral = rest.neutral.get(foot)!.clone().multiply(rest.bindWorldQuats.get(foot)!.clone().invert());
  const p = new THREE.Vector3();
  const samples = new Float64Array(directions.length);
  const offset = new Float64Array(samples.length);
  for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
    mesh.getVertexPosition(i, p).applyMatrix4(mesh.matrixWorld);
    if (p.x <= 0 || p.y >= ankle.y) continue;
    p.sub(ankle).applyQuaternion(toNeutral);
    for (let j = 0; j < directions.length; j++) {
      const { sin, cos } = directions[j];
      samples[j] = Math.max(samples[j], p.z * sin - p.y * cos);
    }
  }
  for (let i = 1; i < samples.length; i++) {
    offset[i] = offset[i - 1] + (samples[i] + samples[i - 1]) * pitchStep / 2;
  }
  return (pitch: number, out: THREE.Vector2) => {
    const at = THREE.MathUtils.clamp(pitch / pitchStep + origin, 0, samples.length - 1);
    const i = Math.min(Math.floor(at), samples.length - 2);
    return out.set(
      lerp(samples[i], samples[i + 1], at - i) - samples[origin],
      lerp(offset[i], offset[i + 1], at - i) - offset[origin],
    );
  };
}

/** Muse has a dedicated one-second two-step cadence. Other rigs use their retargeted clip. */
export function prepareRunwayWalk(root: THREE.Group, bones: Bones, rest: RestPoseSnapshot) {
  const shoes = root.getObjectByName('StudioFemale_Footwear') as THREE.SkinnedMesh | undefined;
  const sneakers = root.getObjectByName('Cheer_Shoes') as THREE.SkinnedMesh | undefined;
  const heels = root.getObjectByName('Runway_Shoes') as THREE.SkinnedMesh | undefined;
  const legs = root.getObjectByName('StudioFemaleBodyMesh_1') as THREE.SkinnedMesh | undefined;
  const foot = bones.get('LeftFoot');
  const hips = bones.get('Hips');
  if (!shoes?.isSkinnedMesh || !legs?.isSkinnedMesh || !foot || !hips) return;
  const flat = soleProfile(shoes, foot, rest);
  const barefoot = soleProfile(legs, foot, rest);
  const trainer = sneakers?.isSkinnedMesh ? soleProfile(sneakers, foot, rest) : undefined;
  const pump = heels?.isSkinnedMesh ? soleProfile(heels, foot, rest) : undefined;
  const point = new THREE.Vector3();
  const contact = new THREE.Vector2();
  const world = new THREE.Quaternion();
  const euler = new THREE.Euler(0, 0, 0, 'YXZ');
  const orient = (key: CanonicalBone, pitch: number, turn: number, tilt: number) => {
    const bone = bones.get(key)!;
    setWorld(bone, world.setFromEuler(euler.set(pitch, turn, tilt)).multiply(rest.neutral.get(bone)!));
  };

  const currentSole = () => sneakers?.visible && trainer ? trainer : heels?.visible && pump ? pump : shoes.visible ? flat : barefoot;

  const sample = (time: number, sway: number) => {
    const support = currentSole();
    const cycle = time - Math.floor(time);
    const phase = cycle * 2 * Math.PI;
    const load = Math.sin(phase);
    const stride = Math.cos(phase);
    const gain = 0.64 + 0.8 * sway;
    const roll = 0.066 * gain * load;
    const yaw = -0.145 * stride;
    const torsoYaw = 0.075 * gain * Math.cos(phase - 0.14);
    const glance = 0.17 * Math.sin(time * 1.27 + 0.5) + 0.03 * Math.sin(time * 2.54);

    // The supporting leg lengthens as it passes under the body. Roll the loaded
    // side up, and counter-rotate the ribs so the head stays over the centreline.
    point.copy(rest.hipBaseWorldPos);
    point.x += 0.033 * gain * Math.sin(phase - 0.14);
    // A little more knee reserve at extreme weight shifts avoids snapping into full extension.
    const crouch = 0.0325 + 0.014 * Math.max(0, gain - 1) + 0.003 * Math.max(0, 1 - gain);
    point.y += 0.013 * Math.sin(phase + 0.33) ** 2 - crouch;
    hips.position.copy(hips.parent ? hips.parent.worldToLocal(point) : point);
    orient('Hips', 0.036, yaw, roll);
    orient('Spine', 0.015, yaw * 0.52, roll * 0.75);
    orient('Spine1', 0.015, torsoYaw * 0.26, roll * 0.52);
    orient('Spine2', -0.015, torsoYaw, -roll * 0.42);
    orient('Neck', 0.005, glance * 0.48, -roll * 0.15);
    orient('Head', 0.028 + 0.006 * stride, glance, -0.016 * Math.sin(time * 1.9));

    for (const side of ['Left', 'Right'] as const) {
      const sign = side === 'Left' ? 1 : -1;
      const u = (cycle + (sign === 1 ? 0 : 0.5)) % 1;
      // Heel contact at 0%, roll off the forefoot from 36%, leave the floor at
      // 53%. The swing spline matches belt speed at both ends of the stride.
      const pass = Math.sin(Math.PI * Math.max(0, u - swingStart) / (1 - swingStart)) ** 2;
      const advance = lerp(smoothstep(u, swingStart, 1), smootherstep(u, swingStart, 1), 0.85);
      const lift = smoothstep(u, 0.364, 0.63) - smoothstep(u, 0.63, 0.865);
      const strike = 1 - smoothstep(u, 0, 0.085) + smoothstep(u, 0.87, 0.97);
      const pitch = 0.38 * lift - 0.06 * strike;
      support(pitch, contact);
      // Broaden the swing arc just above the floor and roll along the shoe's
      // own heading. A 17 mm crossover leaves room for the passing foot.
      const heelLift = contact.x + 0.029 * pass * (1 + (1 - pass) ** 4);
      const footYaw = sign * (0.041 + 0.035 * pass);
      const landing = support === pump ? 0.239 : 0.234;
      const footZ = landing - strideLength * (u - advance) + Math.cos(footYaw) * contact.y;
      const footX = sign * (-0.017 + 0.116 * pass) + Math.sin(footYaw) * contact.y;
      plantLeg(side, bones, rest, footX, footZ, footYaw, 0.02, heelLift, pitch, pitch);

      const swing = -sign * Math.cos(phase - 0.24);
      poseNaturalArmAndHand(side, bones, rest, {
        torsoYaw,
        clavicleElev: -0.144,
        clavicleProtract: -0.072 + 0.045 * swing,
        armDrop: 1.428 - 0.03 * sign * gain * load + 0.054 * swing ** 2,
        armForward: -0.075 + 0.175 * swing,
        armAdduct: -0.018,
        armInternalRot: 0.045,
        elbowFlex: 0.265 + 0.09 * swing,
        forearmPronation: 0.28,
        wristFlex: -0.088 + 0.03 * swing,
        wristDev: -0.115 + 0.05 * sign * load,
        fingerCurl: 1.38 - 0.08 * swing,
      });
    }
  };
  return {
    sample,
    support: (pitch: number) => currentSole()(pitch, contact),
  };
}
