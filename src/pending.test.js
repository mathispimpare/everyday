import test from 'node:test';
import assert from 'node:assert/strict';
import { pendingFile, pendingRecord } from './pending.js';

test('pending capture round-trips as IndexedDB-compatible bytes and restores legacy files', async () => {
  const original = new File([new Uint8Array([0xff, 0xd8, 0x80, 0, 0xff, 0xd9])], '2026-01-05.jpg', {
    type: 'image/jpeg', lastModified: 1767571200000,
  });
  const record = structuredClone(await pendingRecord(original));
  assert.ok(record.bytes instanceof ArrayBuffer);
  const restored = pendingFile(record);
  assert.equal(restored.name, original.name);
  assert.equal(restored.type, original.type);
  assert.equal(restored.lastModified, original.lastModified);
  assert.deepEqual(await restored.arrayBuffer(), await original.arrayBuffer());
  assert.equal(pendingFile(original), original);
  assert.equal(pendingFile(undefined), undefined);
});
