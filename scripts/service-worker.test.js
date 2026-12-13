import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';

const source = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8');
const base = 'https://example.test/everyday/';
const files = ['index.html', 'models/face_landmarker.task', 'wasm/vision_wasm_internal.wasm'];
const cacheName = 'everyday-v2:/everyday/:release';

function worker({ installError = false } = {}) {
  const listeners = {};
  const entries = new Map();
  const deleted = [];
  const network = [];
  const checks = [];
  const cache = {
    async addAll(requests) {
      for (const request of requests) checks.push([request.url, request.integrity, request.cache]);
      if (installError) throw Error('bad asset');
      for (const request of requests) entries.set(request.url, request.url);
    },
    async keys() { return [...entries.keys()].map(url => ({ url })); },
    async match(url) { return entries.get(url); },
    async put(url, response) { entries.set(url, response.value); },
  };
  let claimed = false;
  vm.runInNewContext(source, {
    self: {
      registration: { scope: base },
      clients: { async claim() { claimed = true; } },
      addEventListener(type, listen) { listeners[type] = listen; },
    },
    caches: {
      async open() { return cache; },
      async keys() { return [cacheName, 'everyday-v2:/everyday/:old', 'everyday-v2:/another/:old']; },
      async delete(name) { deleted.push(name); },
    },
    async fetch(request) {
      network.push(request.url);
      return { ok: true, clone: () => ({ value: request.url }) };
    },
    URL, Request, Map, Set, VERSION: 'release', FILES: files.map(file => [file, 'sha256-pinned']),
  });

  function dispatch(type, properties = {}) {
    let result;
    const wait = promise => { result = promise; };
    listeners[type]({ ...properties, waitUntil: wait, respondWith: wait });
    return result;
  }

  return { dispatch, entries, checks, deleted, network, claimed: () => claimed };
}

test('installation integrity-checks every asset and activation cleans only this scope', async () => {
  const sw = worker();
  await sw.dispatch('install');
  assert.deepEqual(sw.checks, files.map(file => [base + file, 'sha256-pinned', 'reload']));
  assert.equal(sw.claimed(), false);
  await sw.dispatch('activate');
  assert.deepEqual(sw.deleted, ['everyday-v2:/everyday/:old']);
  assert.equal(sw.claimed(), true);

  const broken = worker({ installError: true });
  await assert.rejects(broken.dispatch('install'), /bad asset/);
  assert.deepEqual(broken.deleted, [cacheName]);
});

test('offline navigation and model reads hit the release cache; unknown paths stay untouched', async () => {
  const sw = worker();
  await sw.dispatch('install');
  const fetch = (url, mode = 'navigate', method = 'GET') => sw.dispatch('fetch', { request: { url, mode, method } });
  assert.equal(await fetch(base + '?home=1'), base + 'index.html');
  assert.equal(await fetch(base + files[1], 'cors'), base + files[1]);
  assert.equal(fetch(base + 'unknown'), undefined);
  assert.equal(fetch('https://example.test/other/'), undefined);
  assert.equal(fetch(base, 'navigate', 'POST'), undefined);
  assert.deepEqual(sw.network, []);

  let ready;
  const status = () => sw.dispatch('message', {
    data: 'everyday-cache-status', ports: [{ postMessage(value) { ready = value; } }],
  });
  await status();
  assert.equal(ready, true);
  sw.entries.delete(base + files[2]);
  await status();
  assert.equal(ready, false);
  await fetch(base + files[2], 'cors');
  await status();
  assert.equal(ready, true);
  assert.deepEqual(sw.network, [base + files[2]]);
});
