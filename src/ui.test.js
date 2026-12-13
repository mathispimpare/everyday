import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { defaults } from './settings.js';

test('all persistent setting IDs name unique form controls, not their SVG overlays', async () => {
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8');
  const elements = [...html.matchAll(/<([a-z]+)\b[^>]*?\bid="([^"]+)"/gi)];
  const ids = new Map();
  for (const [, tag, id] of elements) {
    assert.equal(ids.has(id), false, `duplicate HTML ID: ${id}`);
    ids.set(id, tag);
  }
  for (const key of Object.keys(defaults).filter(key => key !== 'version')) {
    assert.ok(['input', 'select'].includes(ids.get(key)), `missing setting input: ${key}`);
  }
});
