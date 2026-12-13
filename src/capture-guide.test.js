import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeEyes, captureLoop, containRect, displayPoint, estimatePose, guideRect, stableSince } from './capture-guide.js';
import { defaults } from './settings.js';

test('guide follows actual centered camera content in portrait and landscape', () => {
  const box = { x: 10, y: 5, width: 400, height: 300 };
  assert.deepEqual(containRect(box, 1920, 1080), { x: 10, y: 42.5, width: 400, height: 225 });
  const portrait = containRect(box, 1080, 1920);
  assert.deepEqual(portrait, { x: 125.625, y: 5, width: 168.75, height: 300 });
  const guide = guideRect(portrait, defaults);
  assert.equal(guide.width, portrait.width * .30);
  assert.equal(guide.height, portrait.width * .45);
  assert.deepEqual(displayPoint({ x: 0, y: 0 }, portrait, 1080, 1920), { x: portrait.x, y: 5 });
  assert.deepEqual(displayPoint({ x: 0, y: 0 }, portrait, 1080, 1920, true), { x: portrait.x + portrait.width, y: 5 });
  assert.equal(containRect(box, 0, 0), undefined);
});

test('live outline uses the actual inverse crop and flags missing margins separately from size heuristics', () => {
  const good = analyzeEyes([{ x: 440, y: 420 }, { x: 560, y: 420 }], 1000, 1000, defaults);
  assert.equal(good.valid, true);
  assert.equal(good.stableCandidate, true);
  assert.ok(good.crop.every(({ x, y }) => x >= 0 && y >= 0 && x <= 1000 && y <= 1000));
  const tooClose = analyzeEyes([{ x: 300, y: 420 }, { x: 700, y: 420 }], 1000, 1000, defaults);
  assert.equal(tooClose.valid, false);
  assert.match(tooClose.feedback, /Recule/);
  const heuristicOnly = analyzeEyes([{ x: 475, y: 420 }, { x: 525, y: 420 }], 1000, 1000, defaults);
  assert.equal(heuristicOnly.valid, true);
  assert.equal(heuristicOnly.stableCandidate, false);
  assert.match(heuristicOnly.feedback, /Rapproche/);
  assert.equal(analyzeEyes([], 1000, 1000, defaults).valid, undefined);
});

test('mirrored capture predicts the crop in saved-image coordinates with an off-center target', () => {
  const eyes = [{ x: 340, y: 410 }, { x: 460, y: 430 }];
  const settings = { ...defaults, x: 60 };
  const raw = analyzeEyes(eyes, 1000, 800, settings);
  const mirrored = analyzeEyes(eyes, 1000, 800, { ...settings, mirror: true });
  assert.equal(mirrored.center.x, .6);
  assert.equal(mirrored.roll, -raw.roll);
  const fromSavedPixels = analyzeEyes([{ x: 540, y: 430 }, { x: 660, y: 410 }], 1000, 800, settings);
  assert.deepEqual(mirrored.crop, fromSavedPixels.crop);
  assert.equal(mirrored.valid, fromSavedPixels.valid);
});

test('stable capture requires continuous alignment without drift or a long gap', () => {
  const eye = (x, y = 420) => analyzeEyes([{ x: x - 60, y }, { x: x + 60, y }], 1000, 1000, defaults);
  const first = stableSince(undefined, eye(500), 20);
  const steady = stableSince(first, eye(512), 300);
  assert.equal(steady.since, 20);
  const drift = stableSince(steady, eye(530), 500);
  assert.equal(drift.since, 500);
  assert.equal(stableSince(drift, eye(530), 2000).since, 2000);
  assert.equal(stableSince(drift, eye(530, 10), 550), undefined);
});

test('yaw/pitch uses a plausible 3D matrix and rejects malformed pose instead of changing crop validity', () => {
  const angle = Math.PI / 6;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const pose = estimatePose({ rows: 4, columns: 4, data: [c,0,-s,0, 0,1,0,0, s,0,c,0, 0,0,12,1] });
  assert.ok(Math.abs(pose.yaw - 30) < 1e-8);
  assert.equal(pose.pitch, 0);
  const pitch = estimatePose({ rows: 4, columns: 4, data: [1,0,0,0, 0,c,-s,0, 0,s,c,-12, 0,0,0,1] });
  assert.ok(Math.abs(pitch.pitch + 30) < 1e-8);
  assert.equal(estimatePose({ rows: 4, columns: 4, data: Array(16).fill(0) }), undefined);
  const result = analyzeEyes([{ x: 440, y: 420 }, { x: 560, y: 420 }], 1000, 1000, defaults, pose);
  assert.equal(result.valid, true);
  assert.match(result.feedback, /Tourne/);
});

test('detector closes if backgrounding interrupts initialization or while throttled processing is active', async () => {
  const jobs = new Map();
  let next = 0;
  let release, closed = 0, frames = 0;
  const loop = captureLoop({
    schedule: fn => { jobs.set(++next, fn); return next; },
    cancel: id => jobs.delete(id),
    getDetector: () => new Promise(resolve => { release = () => resolve({ close() { closed++; } }); }),
    onFrame: () => { frames++; },
    onError: assert.fail,
  });
  const interrupted = loop.start();
  loop.stop();
  release();
  await interrupted;
  assert.equal(closed, 1);
  assert.equal(jobs.size, 0);

  const active = loop.start();
  release();
  await active;
  for (const time of [100, 140, 305]) {
    const [id, frame] = jobs.entries().next().value;
    jobs.delete(id);
    frame(time);
  }
  assert.equal(frames, 2);
  loop.stop();
  assert.equal(closed, 2);
  assert.equal(jobs.size, 0);
});
