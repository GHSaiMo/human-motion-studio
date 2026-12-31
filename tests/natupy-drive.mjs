// Run with node --test tests/natupy-drive.mjs
import assert from 'node:assert/strict';
import test from 'node:test';
import { Bone, Vector3 } from 'three';
import { loadModule } from './load-module.mjs';

const { ThoraxDrive } = await loadModule('drive');
const standing = [0, -9.80665, 0, 0, 0, 0, 0, 0, 0];

function rig() {
  const chest = new Bone();
  chest.position.set(0, 1.252, 0.091);
  chest.rotation.y = 0.4; // The bone's bind axes need not be the body's axes.
  const rest = {
    bindWorldQuats: new Map([[chest, chest.quaternion.clone()]]),
    worldPositions: new Map([['Spine2', chest.position.clone()]]),
  };
  const bones = new Map([['Spine2', chest]]);
  const sensor = new ThoraxDrive(bones, rest);
  return { chest, bones, sensor };
}

function near(actual, expected) {
  assert.equal(actual.length, expected.length);
  actual.forEach((x, i) => assert.ok(Math.abs(x - expected[i]) < 1e-8, `axis ${i}: ${x} != ${expected[i]}`));
}

test('standing and pitched gravity use thorax axes relative to the bind pose', () => {
  const { chest, sensor } = rig();
  for (let i = 0; i < 3; ++i) near(sensor.sample(1 / 60).drive, standing);
  chest.rotateOnWorldAxis(new Vector3(1, 0, 0), Math.PI / 2);
  sensor.reset();
  near(sensor.sample(1 / 60).drive, [0, 0, 9.80665, 0, 0, 0, 0, 0, 0]);
});

test('uneven frames recover constant acceleration, then a teleport clears inertia', () => {
  const { chest, sensor } = rig();
  sensor.sample(0);
  let t = 0;
  for (let i = 0; i < 60; ++i) {
    const dt = [1 / 120, 1 / 30, 1e-7, 1 / 60][i % 4];
    t += dt;
    chest.position.x = t * t / 2;
    const { drive } = sensor.sample(dt);
    if (i > 40) near(drive, [-1, ...standing.slice(1)]);
  }
  chest.position.x = 0;
  for (const dt of [1 / 60, 1e-7, 1 / 60, 1 / 60]) near(sensor.sample(dt).drive, standing);
});

test('a full turn keeps angular velocity continuous across the quaternion sign change', () => {
  const { chest, sensor } = rig();
  sensor.sample(0);
  for (let i = 0; i < 120; ++i) {
    chest.rotateY(4 / 60);
    if (i === 60) chest.quaternion.fromArray(chest.quaternion.toArray().map(x => -x));
    near(sensor.sample(1 / 60).drive, [0, -9.80665, 0, 0, 4, 0, 0, 0, 0]);
  }
});

test('forward swing of the left and right upper arm produces opposite signs', () => {
  const { bones, sensor } = rig();
  for (const side of ['Left', 'Right']) {
    const shoulder = new Bone(), elbow = new Bone();
    bones.set(side + 'Arm', shoulder);
    bones.set(side + 'ForeArm', elbow);
    shoulder.add(elbow);
    const angle = 31 * Math.PI / 180;
    elbow.position.set(0, -Math.cos(angle), Math.sin(angle));
    shoulder.updateMatrixWorld();
    near([sensor.sample(1 / 60).arm], [side === 'Left' ? 0.5 : -0.5]);
    elbow.position.set(0, 1, 0);
    shoulder.updateMatrixWorld();
  }
});
