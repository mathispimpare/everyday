import test from 'node:test';
import assert from 'node:assert/strict';
import { alignmentSettings, defaults, parseSettings, readSettings, settingsKey, writeSettings } from './settings.js';
import { calendarMonth, shiftMonth, summarize } from './statistics.js';

test('versioned settings persist including capture preferences and are restored before use', () => {
  const values = new Map();
  const storage = { getItem: key => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) };
  assert.deepEqual(readSettings(storage).settings, defaults);
  const saved = writeSettings(storage, { ...defaults, eye: 27, guideWidth: 33, mirror: true,
    captureMode: 'native', assistant: true, autoCapture: true, autoDelay: 4, archiveMode: 'bridge' });
  assert.deepEqual(readSettings(storage).settings, saved);
  assert.deepEqual(alignmentSettings(saved), { eye: .27, x: .5, y: .42 });
  assert.throws(() => writeSettings(storage, { ...saved, projectStart: '2023-02-29' }), /invalide/);
  assert.deepEqual(readSettings(storage).settings, saved);
  assert.throws(() => writeSettings(storage, { ...saved, assistant: false }), /nécessite/);
  values.set(settingsKey, '{bad');
  assert.deepEqual(readSettings(storage).settings, defaults);
  assert.ok(readSettings(storage).error);
});

test('older version migrates known values without silently accepting malformed current backups', () => {
  assert.deepEqual(parseSettings('{"version":1,"eye":20,"fps":24}'), { ...defaults, eye: 20, fps: 24 });
  assert.throws(() => parseSettings('{"version":2,"eye":20}'), /invalide/);
  assert.throws(() => parseSettings('{"version":999}'), /Version/);
  assert.throws(() => parseSettings('x'.repeat(4097)), /volumineux/);
  assert.equal(defaults.autoCapture, false);
  assert.equal(defaults.archiveMode, 'share');
});

test('statistics count unique photographed days, gaps, streak, and archive files across leap day', () => {
  const names = ['2024-02-28.jpg', '2024-02-29.jpg', '2024-02-29 (1).JPG', '2024-03-02.heic', 'archive.png', '../capture.jpg'];
  const stats = summarize(names, '2024-03-03', '2024-02-27');
  assert.deepEqual([...stats.dates], ['2024-02-28', '2024-02-29', '2024-03-02']);
  assert.deepEqual({ ...stats, dates: undefined }, { dates: undefined, today: false, unique: 3, total: 5,
    start: '2024-02-27', missing: 3, streak: 1 });
  assert.equal(summarize(names, '2024-02-29').streak, 2);
  assert.equal(calendarMonth('2024-02')[0], '2024-01-29');
  assert.ok(calendarMonth('2024-02').includes('2024-02-29'));
  assert.equal(shiftMonth('2024-12', 1), '2025-01');
});
