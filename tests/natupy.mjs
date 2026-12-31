// Run with node --test tests/natupy.mjs
// Refresh only against mino-minomushi/NatuPy@00693ac8ff7d0aabfc1df9e6b101fb065cb20e20
// PYTHONPATH=/path/to/NatuPy/src node tests/natupy.mjs --refresh
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import test from 'node:test';
import { loadModule } from './load-module.mjs';

const fixture = new URL('./natupy-reference.json', import.meta.url);
const conditions = ['none', 'bra', 'bikini', 'sports'];
const standing = [0, -9.80665, 0, 0, 0, 0, 0, 0, 0];
const tuning = [1.6, 0.55];

// Start off-axis, tune during motion and finish at rest to test lag and decay.
const frames = Array.from({ length: 36 }, (_, i) => {
  const dt = [1 / 60, 1 / 120, 0.014, 1 / 30, 0.01][i % 5];
  const a = Math.sin(i * 0.31), b = Math.cos(i * 0.23);
  const drive = [3 * b, -9.80665 + 7 * a, -2 * a, b, 2 * a, a - b, 9 * a, -18 * b, 12 * b];
  return {
    dt,
    drive: i < 28 ? drive : standing,
    arm: i < 28 ? -0.8 * b : 0,
    tune: i === 12 ? tuning : null,
    points: i === 24 ? 'all' : [0, 11, 35].includes(i) ? 'tip' : null,
  };
});

// Keep the fixture small by saving rounded nanometres, sorted by point name.
if (process.argv.includes('--refresh')) {
  const output = execFileSync('python3', ['-B', '-c', `
import json, sys
from natupy import SwayModel
conditions, frames = json.load(sys.stdin)
result = {}
for condition in conditions:
    for side in ('L', 'R'):
        model = SwayModel(400, condition, side=side, adult=True)
        samples = result[condition + side] = {}
        for i, frame in enumerate(frames):
            if frame['tune']:
                model.tune(softness=frame['tune'][0], damping=frame['tune'][1])
            d = model.step(frame['dt'], frame['drive'], frame['arm'])
            if frame['points']:
                points = sorted(d) if frame['points'] == 'all' else ['N3']
                samples[i] = [round(v * 1e9) for p in points for v in d[p]]
print(json.dumps(result, separators=(',', ':')))
`], { input: JSON.stringify([conditions, frames]), encoding: 'utf8' });
  writeFileSync(fixture, output.replaceAll('},"', '},\n"'));
  process.exit(0);
}

const { SwayModel } = await loadModule('model');
const reference = JSON.parse(readFileSync(fixture, 'utf8'));

for (const condition of conditions) {
  const path = new URL(`../public/assets/natupy/400_${condition}.json`, import.meta.url);
  const coeff = JSON.parse(readFileSync(path, 'utf8'));
  const names = Object.keys(coeff.readout.points).sort();
  for (const side of ['L', 'R']) {
    test(`NatuPy 400 ${condition} ${side}`, () => {
      const model = new SwayModel(coeff, side, true);
      assert.equal(names.length, 19);
      assert.deepEqual(Object.keys(model.rest).sort(), names);
      for (const name of names) {
        const [x, y, z] = coeff.readout.points[name].rest;
        assert.deepEqual([...model.rest[name]], [side === 'R' ? -x : x, y, z]);
      }
      // Reuse both buffers as in the animation loop. Mirroring must leave the input intact.
      const input = Array(9), moved = {};
      for (const [i, frame] of frames.entries()) {
        if (frame.tune) model.tune(...frame.tune);
        for (let j = 0; j < input.length; ++j) input[j] = frame.drive[j];
        assert.equal(model.step(frame.dt, input, frame.arm, moved), moved);
        assert.deepEqual(input, frame.drive);
        if (!frame.points) continue;
        const expected = reference[condition + side][i];
        const points = frame.points === 'all' ? names : ['N3'];
        for (const [j, name] of points.entries()) {
          for (let axis = 0; axis < 3; axis++) {
            const delta = moved[name][axis] * 1e9 - expected[3 * j + axis];
            assert.ok(Math.abs(delta) < 1, `frame ${i} ${name} axis ${axis}: error ${delta} nm`);
          }
        }
      }
      // Reset clears history while retaining the current tuning.
      model.reset();
      const fresh = new SwayModel(coeff, side, true);
      fresh.tune(...tuning);
      for (const { dt, drive, arm } of frames.slice(0, 5)) {
        assert.deepEqual(model.step(dt, drive, arm), fresh.step(dt, drive, arm));
      }
      model.reset();
      const still = model.step(1 / 60, standing);
      for (const name of names) assert.ok(still[name].every(c => Math.abs(c) < 1e-12));
    });
  }
}
