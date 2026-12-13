import test from 'node:test';
import assert from 'node:assert/strict';
import { covers, eyeCenters, point, transform } from './alignment.js';

test('tilted eyes land exactly on fixed targets in either direction', () => {
  for (const tilt of [-80, 0, 80]) {
    const left = { x: 240, y: 310 };
    const right = { x: 420, y: 310 + tilt };
    const matrix = transform(left, right, 1080, .23, .5, .42);
    for (const [eye, x] of [[left, 1080 * (.5 - .115)], [right, 1080 * (.5 + .115)]]) {
      const mapped = point(matrix, eye.x, eye.y);
      assert.ok(Math.abs(mapped.x - x) < 1e-8);
      assert.ok(Math.abs(mapped.y - 453.6) < 1e-8);
    }
  }
});

test('eye corner midpoints are ordered in image space and use separate X and Y scales', () => {
  const landmarks = [];
  landmarks[33] = { x: .6, y: .25 };
  landmarks[133] = { x: .8, y: .5 };
  landmarks[362] = { x: .2, y: .5 };
  landmarks[263] = { x: .4, y: .75 };
  assert.deepEqual(eyeCenters(landmarks, 200, 80).map(({ x, y }) => [Math.round(x), y]), [[60, 50], [140, 30]]);
  assert.throws(() => transform(...eyeCenters([], 200, 80), 100, .23, .5, .42), /invalides/);
  assert.throws(() => transform({ x: 20, y: 20 }, { x: 20, y: 20 }, 100, .23, .5, .42), /invalides/);
});

test('inverse crop bounds detect missing pixels after rotation', () => {
  assert.equal(covers([1, 0, 0, 1, 0, 0], 100, 100, 100), true);
  assert.equal(covers([1, 0, 0, 1, 10, 0], 100, 100, 100), false);
  assert.equal(covers([0, 0, 0, 0, 0, 0], 100, 100, 100), false);
  const matrix = transform({ x: 35, y: 35 }, { x: 65, y: 65 }, 100, .65, .5, .5);
  assert.equal(covers(matrix, 100, 100, 100), true);
  assert.equal(covers(matrix, 90, 90, 100), false);
});
