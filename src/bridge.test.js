import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCallback, decodeBytes, encodeBytes, extractCallback, maxPhotoBytes, photoPayload, prepareRequest,
  requestLifetime, settingsPayload, sha256, shortcutURL, validArchiveName, validateReceipt,
} from './bridge-protocol.js';
import { bridgeSession } from './bridge-session.js';
import { defaults } from './settings.js';

const site = 'https://example.test/everyday/';
const now = Date.UTC(2026, 11, 13, 15);
const filename = '2026-12-13_150000_80e5f34b-b2c4-41d5-b87f-7bb5987a7466.jpg';
const memory = () => {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
  };
};
function archived(record, fields = {}, status = 'archived') {
  return JSON.stringify({ v: 1, id: record.id, command: record.command, status, payload: { ...record.expected, ...fields } });
}
function callback(record, status = 'receipt') {
  const target = new URL(new URL(shortcutURL(record, site)).searchParams.get('x-success'));
  target.searchParams.set('result', JSON.stringify({ v: 1, id: record.id, command: record.command, status }));
  return extractCallback(target.href);
}

test('photo transfer preserves arbitrary original bytes through JSON and strict Base64', async () => {
  const bytes = Uint8Array.from({ length: 26_111 }, (_, index) => index % 256);
  const file = new File([bytes], filename, { type: 'image/jpeg' });
  const payload = await photoPayload(file);
  const { clipboard, record } = prepareRequest('archivePhoto', payload, now);
  const parsed = JSON.parse(clipboard);
  assert.equal(parsed.issuedAt, new Date(now).toISOString());
  assert.deepEqual(decodeBytes(parsed.payload.base64, parsed.payload.bytes), bytes);
  assert.equal(record.expected.sha256, await sha256(bytes));
  assert.equal(record.expected.captureId, '80e5f34b-b2c4-41d5-b87f-7bb5987a7466');
  assert.equal(record.expected.filename, filename);
  assert.equal(await sha256(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.throws(() => decodeBytes('YR==', 1), /Base64/);
  for (const length of [1, 2, 3, 24_575, 24_576, 24_577]) {
    const sample = bytes.subarray(0, length);
    assert.deepEqual(decodeBytes(encodeBytes(sample), sample.length), sample);
  }
  await assert.rejects(photoPayload({ name: filename, type: 'image/jpeg', size: maxPhotoBytes + 1 }), /8 Mio/);
});

test('invalid names, traversal, bad format and MIME cannot enter archive requests', async () => {
  for (const name of ['../2026-12-13.jpg', '/2026-12-13.jpg', '2026-12-13.jpg\n', '2026-02-30.jpg',
    '2026-12-13%2Fother.jpg', '2026-12-13\\other.jpg', '2026-12-13.svg', 'settings.json', '2026-12-13_246000_80e5f34b-b2c4-41d5-b87f-7bb5987a7466.jpg']) {
    assert.equal(validArchiveName(name), false, name);
  }
  assert.equal(validArchiveName('2024-02-29.heic'), true);
  await assert.rejects(photoPayload(new File(['x'], filename, { type: 'image/png' })), /format/);
  assert.throws(() => prepareRequest('unknown'));
});

test('a synthetic photo at the transfer limit survives the JSON envelope and preserves SHA-256', async () => {
  const bytes = new Uint8Array(maxPhotoBytes);
  bytes[0] = 0xff;
  bytes[maxPhotoBytes - 1] = 0x7c;
  const payload = await photoPayload(new File([bytes], filename, { type: 'image/jpeg' }));
  const json = prepareRequest('archivePhoto', payload, now).clipboard;
  assert.ok(json.length <= 11_190_000);
  const parsed = JSON.parse(json).payload;
  const decoded = decodeBytes(parsed.base64, parsed.bytes);
  assert.equal(decoded[0], 0xff);
  assert.equal(decoded.at(-1), 0x7c);
  assert.equal(await sha256(decoded), parsed.sha256);
});

test('launch URLs contain only protocol routing data and callback sanitization preserves unrelated parameters', async () => {
  const payload = await photoPayload(new File(['private'], filename, { type: 'image/jpeg' }));
  const { record } = prepareRequest('archivePhoto', payload, now);
  const url = new URL(shortcutURL(record, site + '?old=123#fragment'));
  assert.equal(url.protocol, 'shortcuts:');
  assert.equal(url.hostname, 'x-callback-url');
  assert.equal(url.pathname, '/run-shortcut');
  assert.equal(url.searchParams.get('name'), 'Everyday - Bridge');
  assert.equal(url.searchParams.get('input'), 'clipboard');
  for (const secret of [filename, payload.mime, payload.sha256, payload.captureId, payload.base64, 'old', 'fragment']) {
    assert.equal(decodeURIComponent(url.href).includes(secret), false);
  }
  for (const kind of ['success', 'error', 'cancel']) {
    const target = new URL(url.searchParams.get('x-' + kind));
    assert.equal(target.pathname, '/everyday/');
    assert.deepEqual([...target.searchParams.keys()], ['eb', 'rid']);
  }
  const target = new URL(url.searchParams.get('x-success'));
  target.searchParams.set('tab', 'archive');
  target.searchParams.set('errorMessage', 'private data');
  target.searchParams.set('result', JSON.stringify({ v: 1, id: record.id, command: 'archivePhoto', status: 'receipt', payload }));
  const result = extractCallback(target.href);
  assert.equal(result.clean, site + '?tab=archive');
  assert.equal(result.valid, false);
  target.searchParams.append('rid', record.id);
  assert.equal(extractCallback(target.href).valid, false);
});

test('receipt rejects a changed hash, byte count, filename, MIME or capture ID and accepts idempotent success', async () => {
  const payload = await photoPayload(new File(['original'], filename, { type: 'image/jpeg' }));
  const { record } = prepareRequest('archivePhoto', payload, now);
  record.state = 'returned';
  for (const fields of [{ sha256: 'a'.repeat(64) }, { bytes: 1 }, { filename: '2026-12-14.jpg' }, { mime: 'image/png' }, { captureId: crypto.randomUUID() }]) {
    await assert.rejects(validateReceipt(archived(record, fields), record, now), /original/);
  }
  const accepted = await validateReceipt(archived(record, {}, 'alreadyArchived'), record, now);
  assert.equal(accepted.status, 'alreadyArchived');
  assert.equal((await validateReceipt(archived(record, {}, 'conflict'), record, now)).status, 'conflict');
  await assert.rejects(validateReceipt(archived(record), record, now + requestLifetime + 1), /expirée/);
});

test('copy starts synchronously after journaling and interrupted transfers recover only in the owning context', async () => {
  const storage = memory();
  const prepared = prepareRequest('ping', {}, now);
  const session = bridgeSession(storage, { now: () => now });
  session.prepare(prepared);
  assert.equal(session.launch(prepared.record.id, site), undefined);
  let called = false;
  const writing = session.copy(prepared, { writeText(value) {
    called = true;
    assert.equal(session.current().state, 'awaiting');
    assert.equal(value, prepared.clipboard);
    return Promise.resolve();
  } });
  assert.equal(called, true);
  await writing;
  const foreign = bridgeSession(memory(), { now: () => now });
  assert.equal(foreign.callback(callback(prepared.record)), undefined);
  await assert.rejects(foreign.receipt(archived(prepared.record, {}, 'ok')), /expirée/);
  const resumed = bridgeSession(storage, { now: () => now });
  // The receipt alone can recover a transfer that never returned to the installed PWA.
  const received = await resumed.receipt(archived(prepared.record, {}, 'ok'));
  assert.equal(received.status, 'ok');
  assert.equal(resumed.current().state, 'complete');
  await assert.rejects(resumed.receipt(archived(prepared.record, {}, 'ok')), /déjà/);
});

test('callback phase rejects stale and duplicate results and keeps cancel/error distinct', async () => {
  const session = bridgeSession(memory(), { now: () => now });
  const prepared = prepareRequest('ping', {}, now);
  session.prepare(prepared);
  await assert.rejects(session.copy(prepared, { writeText: () => Promise.reject(new Error('denied')) }), /denied/);
  assert.equal(session.current().state, 'awaiting');
  await session.copy(prepared, { writeText: () => Promise.resolve() });
  const status = callback(prepared.record);
  assert.equal(session.callback(status).state, 'returned');
  assert.equal(session.callback(status), undefined);
  assert.equal(applyCallback({ ...prepared.record, state: 'awaiting' }, status, now + requestLifetime + 1), undefined);
  for (const [kind, expected] of [['cancel', 'cancelled'], ['error', 'failed']]) {
    const request = prepareRequest('ping', {}, now);
    session.prepare(request);
    await session.copy(request, { writeText: () => Promise.resolve() });
    const url = new URL(shortcutURL(request.record, site)).searchParams.get('x-' + kind);
    assert.equal(session.callback(extractCallback(url)).state, expected);
    assert.equal(session.launch(request.record.id, site), undefined);
  }
});

test('settings backup and restore validate exact UTF-8 bytes and hash before suggesting a restore', async () => {
  const expected = { ...defaults, eye: 20, guideVisible: false };
  const data = await settingsPayload(expected);
  const { record: save } = prepareRequest('saveSettings', data, now);
  save.state = 'awaiting';
  assert.equal((await validateReceipt(archived(save, { filename: 'settings.json' }, 'saved'), save, now)).status, 'saved');
  const { record: load } = prepareRequest('loadSettings', {}, now);
  load.state = 'returned';
  const receipt = { v: 1, id: load.id, command: load.command, status: 'ok', payload: { filename: 'settings.json', ...data } };
  assert.deepEqual((await validateReceipt(JSON.stringify(receipt), load, now)).settings, expected);
  receipt.payload.json = receipt.payload.json.replace('"eye":20', '"eye":21');
  await assert.rejects(validateReceipt(JSON.stringify(receipt), load, now), /Empreinte/);
});

test('filesystem list receipts are bounded and validated before statistics use them', async () => {
  const { record } = prepareRequest('checkToday', { date: '2026-12-13' }, now);
  record.state = 'returned';
  const result = files => JSON.stringify({ v: 1, id: record.id, command: record.command, status: 'ok', payload: { files } });
  assert.deepEqual((await validateReceipt(result([filename, '2026-12-13 (1).JPG']), record, now)).files,
    [filename, '2026-12-13 (1).JPG']);
  for (const files of [[filename, filename], ['2026-12-14.jpg'], ['../2026-12-13.jpg'], ['2026-12-13evil.jpg']]) {
    await assert.rejects(validateReceipt(result(files), record, now), /Liste/);
  }
});
