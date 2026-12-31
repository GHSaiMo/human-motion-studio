import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Bone, BoxGeometry, DataUtils, Group, MeshStandardMaterial, ShaderLib, SkinnedMesh } from 'three';
import { loadModule } from './load-module.mjs';

const { ChestMotion, loadProfiles } = await loadModule('chestMotion');

async function fixture(t) {
  t.mock.method(globalThis, 'fetch', async path =>
    new Response(readFileSync(new URL('../public/' + path, import.meta.url))));
  const chest = new Bone();
  const player = {
    bones: new Map([['Spine2', chest]]),
    rest: {
      bindWorldQuats: new Map([[chest, chest.quaternion.clone()]]),
      worldPositions: new Map([['Spine2', chest.position.clone()]]),
    },
  };
  const simulation = new ChestMotion(player, await loadProfiles(true));
  t.after(() => simulation.dispose());
  const root = new Group();
  const skin = new SkinnedMesh(new BoxGeometry(.12, .05, .01).translate(0, 1.1, .14), new MeshStandardMaterial());
  skin.castShadow = true;
  root.add(skin);
  simulation.attach(root, 'yoga');
  return { simulation, root, skin, chest };
}

function compile(material, shader = ShaderLib.standard) {
  const program = { uniforms: {}, vertexShader: shader.vertexShader };
  material.onBeforeCompile(program);
  assert.equal(program.vertexShader.match(/transformed \+= mat3\(bindMatrixInverse\)/g)?.length, 1);
  return program.uniforms;
}

test('automatic support follows the outfit, manual selection and tuning persist', async t => {
  const { simulation, root } = await fixture(t);
  for (const [id, expected] of [['yoga', 'sports'], ['slip', 'none'], ['devil', 'bikini'], ['secretary', 'bra']]) {
    simulation.attach(root, id);
    assert.equal(simulation.settings.support, expected);
    assert.equal(simulation.settings.available, true);
  }
  simulation.configure({ mode: 'bikini', softness: 1.25, damping: .55 });
  simulation.attach(root, 'agent');
  assert.deepEqual(simulation.settings, {
    mode: 'bikini', support: 'bikini', available: true, softness: 1.25, damping: .55,
  });
  simulation.configure({ mode: 'auto' });
  assert.equal(simulation.settings.support, 'sports');
});

test('body, swapped trim materials and depth share one field across pause, fade and replay', async t => {
  const { simulation, root, skin, chest } = await fixture(t);
  const trim = new SkinnedMesh(skin.geometry, [new MeshStandardMaterial(), new MeshStandardMaterial()]);
  root.add(trim);
  simulation.attach(root, 'yoga');
  const { swayActive, swayField } = compile(skin.material);
  assert.equal(compile(skin.customDepthMaterial, ShaderLib.depth).swayField, swayField);
  for (const material of trim.material) assert.equal(compile(material).swayActive, swayActive);
  const pixels = swayField.value.image.data;
  const animate = () => {
    for (let i = 0; i < 24; i++) {
      chest.position.y = .03 * Math.sin(i * .27);
      simulation.update(1 / 60);
    }
  };
  animate();
  const first = pixels.slice();
  assert.ok(swayActive.value && pixels.some(v => v !== 0));
  assert.ok(pixels.every(v => Math.abs(DataUtils.fromHalfFloat(v)) < .049));
  assert.equal(pixels[0], 0);
  simulation.update(0);
  simulation.reset(true);
  assert.ok(swayActive.value);
  assert.deepEqual(pixels, first);
  simulation.reset();
  assert.ok(!swayActive.value);
  animate();
  assert.deepEqual(pixels, first);
  simulation.configure({ mode: 'off' });
  animate();
  assert.ok(!swayActive.value);
});
