import test from 'node:test';
import assert from 'node:assert/strict';
import { captureName, dateKey, mergeImports, originalFile } from './photos.js';

test('archive names use local capture dates and do not collide on repeat captures', () => {
  const time = new Date(2024, 1, 29, 23, 59, 59);
  const first = captureName('.jpg', time);
  const second = captureName('.jpg', time);
  assert.match(first, /^2024-02-29_235959_[a-f\d-]{36}\.jpg$/);
  assert.notEqual(first, second);
  assert.equal(dateKey(first), '2024-02-29');
  assert.equal(dateKey('2024-02-29.jpg'), '2024-02-29');
  for (const invalid of ['2023-02-29.jpg', '2024-04-31.jpg', '2024-13-01.jpg', '20240229.jpg']) {
    assert.equal(dateKey(invalid), undefined);
  }
});

test('renaming keeps every original byte, MIME type, and modification time', async () => {
  const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, 10, 69, 120, 105, 102, 0, 0, 0xff, 0xd9]);
  const source = new File([bytes], 'IMG_001.jpg', { type: 'image/jpeg', lastModified: 50 });
  const renamed = originalFile(source, new Date(2025, 0, 1));
  assert.deepEqual(new Uint8Array(await renamed.arrayBuffer()), bytes);
  assert.equal(renamed.type, source.type);
  assert.equal(renamed.lastModified, source.lastModified);
  assert.equal(source.name, 'IMG_001.jpg');
});

test('3,653 entries sort chronologically across batches and conflicts are reported', () => {
  const pictures = Array.from({ length: 3653 }, (_, index) => {
    const day = new Date(Date.UTC(2024, 0, 1 + index)).toISOString().slice(0, 10);
    return new File(['image'], day + '.jpg');
  });
  const duplicate = new File(['other'], '2024-01-01_second.heic');
  const invalid = new File(['image'], '2024-01-99.jpg');
  const empty = new File([], '2024-10-10.jpg');
  const result = mergeImports(pictures.slice(0, 1), [duplicate, invalid, empty, ...pictures.slice(1).reverse()]);
  assert.deepEqual(result.files, pictures);
  assert.equal(result.added, 3652);
  assert.deepEqual(result.duplicates, [{ skipped: duplicate.name, kept: pictures[0].name }]);
  assert.deepEqual(result.invalid, [invalid.name, empty.name]);
});
