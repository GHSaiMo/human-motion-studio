import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { Texture } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

const glb = readFileSync(new URL('../public/assets/characters/studio-muse.glb', import.meta.url));
// Use the same mesh names and morph dictionaries as the browser, without a DOM image decoder.
const loader = new GLTFLoader().register(() => ({
  name: 'headlessTextures',
  loadTexture: async () => new Texture(),
}));
const { scene, asset } = await loader.parseAsync(glb.buffer.slice(glb.byteOffset, glb.byteOffset + glb.length), '');

test('portrait slots are skinned and eyelids and lashes both have usable blink poses', () => {
  for (const name of ['StudioFemaleBodyMesh', 'StudioFemale_Brows', 'StudioFemale_Eyes', 'StudioFemale_Hair']) {
    assert.ok(scene.getObjectByName(name)?.isSkinnedMesh, name);
  }
  for (const name of ['StudioFemaleBodyMesh', 'StudioFemale_Brows']) {
    const mesh = scene.getObjectByName(name);
    for (const pose of ['eyeBlink', 'lidArc']) {
      const index = mesh.morphTargetDictionary?.[pose];
      const delta = mesh.geometry.morphAttributes.position?.[index];
      assert.equal(delta?.count, mesh.geometry.attributes.position.count, `${name}.${pose}`);
      assert.ok(delta.array.every(Number.isFinite) && delta.array.some(x => x !== 0), `${name}.${pose}`);
    }
  }
});

test('model carries its attribution, license texts and modification notes', () => {
  const notices = asset.extras.licences.join('\n');
  assert.match(notices, /Google GNM/);
  assert.match(notices, /Apache License\s+Version 2\.0/);
  assert.match(notices, /Salvador Medina.*MIT License/);
  assert.ok(asset.extras.modifications.trim());
});

test('face texture matches the 1254 px projection in portrait.ts', () => {
  const jpg = readFileSync(new URL('../src/assets/muse-face.jpg', import.meta.url));
  assert.equal(jpg.readUInt16BE(0), 0xffd8);
  const frame = jpg.findIndex((byte, i) => byte === 0xff && [0xc0, 0xc2].includes(jpg[i + 1]));
  assert.ok(frame > 0, 'JPEG frame header');
  assert.equal(jpg.readUInt16BE(frame + 5), 1254, 'height');
  assert.equal(jpg.readUInt16BE(frame + 7), 1254, 'width');
  assert.equal(jpg.readUInt16BE(jpg.length - 2), 0xffd9);
});
