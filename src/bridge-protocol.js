import { isDate, parseSettings } from './settings.js';

export const bridgeVersion = 1;
export const shortcutName = 'Everyday - Bridge';
export const maxPhotoBytes = 8 * 1024 * 1024;
export const maxReceiptLength = 1024 * 1024;
export const maxFiles = 10_000;
export const requestLifetime = 60 * 60 * 1000;
export const commands = ['ping', 'archivePhoto', 'saveSettings', 'loadSettings', 'checkToday', 'getStatistics', 'listPhotos'];
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$(?![\s\S])/;
const hash = /^[0-9a-f]{64}$(?![\s\S])/;
const suffix = '(?:_(?:[01][0-9]|2[0-3])[0-5][0-9][0-5][0-9]_[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})?';
const filename = new RegExp('^\\d{4}-\\d{2}-\\d{2}' + suffix + '\\.(jpg|jpeg|png|heic|heif|webp)$(?![\\s\\S])');
const types = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp' };
const failures = ['invalid', 'conflict', 'missing', 'io', 'cancelled'];
const encoder = new TextEncoder();

export function validArchiveName(value) {
  return typeof value === 'string' && filename.test(value) && isDate(value.slice(0, 10));
}

export function validListedName(value) {
  return typeof value === 'string' && !value.includes('..')
    && /^[a-z0-9][a-z0-9._ ()-]{0,118}\.(?:jpg|jpeg|png|heic|heif|webp)$(?![\s\S])/i.test(value);
}

export function listedDate(name) {
  const date = name.slice(0, 10);
  if (isDate(date) && /^[. _-]/.test(name.slice(10))) return date;
}

function assert(condition, message = 'Message Raccourcis invalide.') {
  if (!condition) throw new Error(message);
}
function object(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export async function sha256(bytes) {
  const result = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(result), value => value.toString(16).padStart(2, '0')).join('');
}

export function encodeBytes(bytes) {
  // Blocks divisible by three keep Base64 padding at the end of the payload.
  const parts = [];
  for (let start = 0; start < bytes.length; start += 24_576) {
    parts.push(btoa(String.fromCharCode(...bytes.subarray(start, start + 24_576))));
  }
  return parts.join('');
}

export function decodeBytes(base64, length) {
  assert(Number.isSafeInteger(length) && length > 0 && length <= maxPhotoBytes);
  assert(typeof base64 === 'string' && base64.length === Math.ceil(length / 3) * 4);
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0));
  assert(bytes.length === length && encodeBytes(bytes) === base64, 'Base64 invalide.');
  return bytes;
}

function captureId(file, digest) {
  const embedded = file.name.slice(18, 54);
  if (uuid.test(embedded)) return embedded;
  return [digest.slice(0, 8), digest.slice(8, 12), digest.slice(12, 16), digest.slice(16, 20), digest.slice(20, 32)].join('-');
}

export async function photoPayload(file) {
  assert(validArchiveName(file.name) && types[file.name.split('.').at(-1)] === file.type,
    'Ce nom ou format ne peut pas être envoyé à Raccourcis. Utilise le partage.');
  assert(file.size > 0 && file.size <= maxPhotoBytes, 'Photo au-delà de la limite de 8 Mio du presse-papiers. Utilise le partage.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  const digest = await sha256(bytes);
  return {
    filename: file.name, mime: file.type, bytes: bytes.length,
    captureId: captureId(file, digest), sha256: digest, base64: encodeBytes(bytes),
  };
}

export async function settingsPayload(settings) {
  const json = JSON.stringify(settings);
  parseSettings(json);
  const bytes = encoder.encode(json);
  return { json, bytes: bytes.length, sha256: await sha256(bytes) };
}

function archiveMetadata(payload) {
  const { filename, mime, bytes, captureId, sha256 } = payload;
  return { filename, mime, bytes, captureId, sha256 };
}

export function prepareRequest(command, payload = {}, now = Date.now()) {
  assert(commands.includes(command) && object(payload));
  let expected = {};
  if (command === 'archivePhoto') {
    const { filename, mime, bytes, captureId, sha256, base64 } = payload;
    assert(validArchiveName(filename) && types[filename.split('.').at(-1)] === mime && uuid.test(captureId));
    assert(Number.isSafeInteger(bytes) && bytes > 0 && bytes <= maxPhotoBytes && hash.test(sha256));
    assert(typeof base64 === 'string' && base64.length === Math.ceil(bytes / 3) * 4);
    expected = archiveMetadata(payload);
  }
  if (command === 'saveSettings') {
    parseSettings(payload.json);
    assert(encoder.encode(payload.json).length === payload.bytes && hash.test(payload.sha256));
    expected = { bytes: payload.bytes, sha256: payload.sha256 };
  }
  if (command === 'checkToday') {
    assert(isDate(payload.date));
    expected = { date: payload.date };
  }
  const id = crypto.randomUUID();
  const clipboard = JSON.stringify({ v: bridgeVersion, command, id, issuedAt: new Date(now).toISOString(), payload });
  return { clipboard, record: { v: bridgeVersion, command, id, expected, created: now, state: 'prepared' } };
}

export function shortcutURL(record, pageURL) {
  assert(uuid.test(record.id));
  const base = new URL(pageURL);
  base.search = '';
  base.hash = '';
  const url = new URL('shortcuts://x-callback-url/run-shortcut');
  url.searchParams.set('name', shortcutName);
  url.searchParams.set('input', 'clipboard');
  for (const kind of ['success', 'error', 'cancel']) {
    base.searchParams.set('eb', kind);
    base.searchParams.set('rid', record.id);
    url.searchParams.set('x-' + kind, base.href);
  }
  return url.href;
}

export function extractCallback(url) {
  const clean = new URL(url);
  const { searchParams: q } = clean;
  if (!q.has('eb') && !q.has('rid')) return;
  const kind = q.get('eb');
  const id = q.get('rid');
  const raw = q.get('result');
  const single = ['eb', 'rid', 'result'].every(key => q.getAll(key).length <= 1);
  for (const key of ['eb', 'rid', 'result', 'errorCode', 'errorMessage', 'error']) q.delete(key);
  let valid = single && uuid.test(id ?? '') && ['success', 'error', 'cancel'].includes(kind);
  let status;
  if (valid && kind === 'success') {
    try {
      const result = typeof raw === 'string' && raw.length <= 512 && JSON.parse(raw);
      valid = object(result) && result.v === bridgeVersion && result.id === id
        && commands.includes(result.command) && ['receipt', 'files', 'clipboard', ...failures].includes(result.status)
        && Object.keys(result).length === 4;
      if (valid) status = result;
    } catch { valid = false; }
  }
  return { clean: clean.href, valid, kind, id, status };
}

export function recordIsFresh(record, now = Date.now()) {
  return Number.isSafeInteger(record?.created) && record.created <= now && now - record.created <= requestLifetime;
}

export function applyCallback(record, callback, now = Date.now()) {
  if (!callback.valid || !recordIsFresh(record, now) || record.id !== callback.id || record.state !== 'awaiting') return;
  if (callback.kind === 'success' && callback.status.command !== record.command) return;
  const reported = callback.status?.status;
  const cancelled = callback.kind === 'cancel' || reported === 'cancelled';
  const failed = callback.kind === 'error' || failures.includes(reported);
  return { ...record, state: cancelled ? 'cancelled' : failed ? 'failed' : 'returned' };
}

export async function validateReceipt(text, record, now = Date.now()) {
  assert(recordIsFresh(record, now) && ['awaiting', 'returned'].includes(record.state), 'Requête expirée, inconnue ou déjà traitée.');
  assert(typeof text === 'string' && text.length <= maxReceiptLength, 'Réponse trop volumineuse.');
  const response = JSON.parse(text);
  assert(object(response) && response.v === bridgeVersion && response.id === record.id && response.command === record.command);
  const { status, payload } = response;
  if (failures.includes(status)) return { status };
  assert(object(payload));
  switch (record.command) {
    case 'archivePhoto':
      assert(['archived', 'alreadyArchived'].includes(status) && validArchiveName(payload.filename));
      for (const [key, value] of Object.entries(record.expected)) {
        assert(payload[key] === value, 'Le reçu ne correspond pas à l’original en attente.');
      }
      return { status };
    case 'saveSettings':
      assert(['saved', 'alreadySaved'].includes(status) && payload.filename === 'settings.json'
        && payload.bytes === record.expected.bytes && payload.sha256 === record.expected.sha256);
      return { status };
    case 'loadSettings': {
      assert(status === 'ok' && payload.filename === 'settings.json' && hash.test(payload.sha256));
      const settings = parseSettings(payload.json);
      const bytes = encoder.encode(payload.json);
      assert(payload.bytes === bytes.length && payload.sha256 === await sha256(bytes), 'Empreinte des réglages incorrecte.');
      return { status, settings };
    }
    case 'listPhotos':
    case 'getStatistics':
    case 'checkToday':
      assert(status === 'ok' && Array.isArray(payload.files) && payload.files.length <= maxFiles);
      assert(new Set(payload.files).size === payload.files.length && payload.files.every(name => validListedName(name)
        && (record.command !== 'checkToday' || listedDate(name) === record.expected.date)), 'Liste des originaux invalide.');
      return { status, files: payload.files, date: record.expected.date };
    case 'ping':
      assert(status === 'ok');
      return { status };
  }
}
