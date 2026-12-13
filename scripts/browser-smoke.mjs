// Opt-in Chromium integration suite. Playwright is a local test tool, not an app dependency.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { resolve } from 'node:path';

const modulePath = process.env.EVERYDAY_PLAYWRIGHT;
if (!modulePath) throw new Error('Set EVERYDAY_PLAYWRIGHT to Playwright’s ESM entry point.');
const { chromium } = await import(modulePath);
const root = resolve('dist');
const types = {
  html: 'text/html', css: 'text/css', js: 'text/javascript', webmanifest: 'application/manifest+json',
  wasm: 'application/wasm', png: 'image/png',
};
const server = createServer(async (request, response) => {
  try {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (!path.startsWith('/everyday/')) throw new Error('Outside deployment scope');
    const file = resolve(root, path.slice('/everyday/'.length) || 'index.html');
    if (!file.startsWith(root + '/')) throw new Error('Outside artifact');
    const data = await readFile(file);
    response.writeHead(200, { 'Content-Type': types[file.split('.').at(-1)] ?? 'application/octet-stream' }).end(data);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(ready => server.listen(0, '127.0.0.1', ready));
const url = `http://127.0.0.1:${server.address().port}/everyday/`;
const browser = await chromium.launch({ channel: 'chromium' });
const context = await browser.newContext();
await context.addInitScript(() => {
  navigator.mediaDevices.getUserMedia = async () => {
    const canvas = document.createElement('canvas');
    const sample = window.cameraSample;
    canvas.width = sample?.naturalWidth || 640;
    canvas.height = sample?.naturalHeight || 480;
    const ctx = canvas.getContext('2d');
    const paint = () => {
      if (sample) {
        ctx.drawImage(sample, 0, 0);
        return;
      }
      for (const [color, x, y] of [['red', 0, 0], ['lime', 320, 0], ['blue', 0, 240], ['yellow', 320, 240]]) {
        ctx.fillStyle = color;
        ctx.fillRect(x, y, 320, 240);
      }
    };
    paint();
    const timer = setInterval(paint, 30);
    const stream = canvas.captureStream(30);
    window.mockTrack = stream.getVideoTracks()[0];
    const stop = mockTrack.stop.bind(mockTrack);
    mockTrack.stop = () => { clearInterval(timer); stop(); };
    return stream;
  };
  Object.defineProperty(navigator, 'userActivation', { value: { isActive: false } });
  Object.defineProperty(navigator, 'clipboard', { value: {
    writeText(text) {
      window.mockClipboard = text;
      window.mockClipboardWrites = (window.mockClipboardWrites ?? 0) + 1;
      return Promise.resolve();
    },
    readText() { return Promise.resolve(window.mockClipboard); },
  } });
});

try {
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', error => pageErrors.push(error.message));
  const waitText = (selector, text) => page.waitForFunction(([id, expected]) =>
    document.querySelector(id).textContent.includes(expected), [selector, text]);
  await page.goto(url);
  await waitText('#offline', 'Cache prêt');
  await page.locator('#start').click();
  await page.locator('#take:enabled').waitFor();
  await page.locator('#captureOverlay:not([hidden])').waitFor();
  const guide = await page.locator('#headOutline').evaluate(element => Number(element.getAttribute('rx')));
  assert.ok(guide > 0);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  assert.equal(await page.evaluate(() => mockTrack.readyState), 'ended');
  assert.equal(await page.locator('#camera').evaluate(video => video.srcObject), null);
  await page.evaluate(() => delete document.hidden);

  await page.locator('#start').click();
  await page.locator('#take:enabled').click();
  await waitText('#status', 'Capture prête');
  const quadrants = () => page.locator('#shot').evaluate(async image => {
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return [[160, 120], [480, 120], [160, 360], [480, 360]].map(([x, y]) =>
      [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3).map(channel => Number(channel > 128)).join(''));
  });
  assert.deepEqual(await quadrants(), ['100', '010', '001', '110']);
  page.once('dialog', dialog => dialog.accept());
  await page.locator('#discard').click();
  await waitText('#status', 'Copie en attente abandonnée');
  await page.locator('details').filter({ hasText: 'Guide et assistant' }).locator('summary').click();
  await page.locator('#mirror').check();
  await page.locator('#start').click();
  assert.equal(await page.locator('#camera').evaluate(video => getComputedStyle(video).transform), 'matrix(-1, 0, 0, 1, 0, 0)');
  await page.locator('#take:enabled').click();
  await waitText('#status', 'Capture prête');
  assert.deepEqual(await quadrants(), ['010', '100', '110', '001']);
  await page.locator('#bridgeArchive').click();
  await waitText('#bridgeStatus', 'Requête prête');
  await page.locator('#bridgeCopy').click();
  await page.locator('#bridgeLaunch:not([hidden])').waitFor();
  const request = JSON.parse(await page.evaluate(() => mockClipboard));
  assert.equal(request.command, 'archivePhoto');
  const { base64, ...metadata } = request.payload;
  const photo = Buffer.from(base64, 'base64');
  assert.equal(photo.length, metadata.bytes);
  assert.equal(createHash('sha256').update(photo).digest('hex'), metadata.sha256);
  const recovery = page.waitForEvent('download');
  await page.locator('#recover').click();
  const original = await readFile(await (await recovery).path());
  assert.deepEqual(photo, original);
  const callback = new URL(new URL(await page.locator('#bridgeLaunch').getAttribute('href')).searchParams.get('x-success'));
  assert.ok(!callback.href.includes(metadata.filename));
  callback.searchParams.set('result', JSON.stringify({
    v: 1, command: request.command, id: request.id, status: 'receipt',
  }));

  // Safari and an installed app can have distinct browser storage.
  const anotherContext = await browser.newContext();
  const other = await anotherContext.newPage();
  await other.goto(callback.href);
  await other.waitForFunction(() => document.querySelector('#bridgeStatus').textContent.includes('sans requête locale'));
  assert.equal(new URL(other.url()).search, '');
  assert.match(await other.locator('#pending').textContent(), /Aucune photo/);
  await anotherContext.close();

  await context.setOffline(true);
  await page.goto(callback.href);
  await waitText('#offline', 'Cache prêt');
  await waitText('#bridgeStatus', 'Retour reçu');
  assert.equal(new URL(page.url()).search, '');
  await page.locator('#bridgeReceipt').fill(JSON.stringify({
    v: 1, command: request.command, id: request.id, status: 'archived', payload: metadata,
  }));
  await page.locator('#bridgePaste').click();
  await waitText('#bridgeStatus', 'Reçu cohérent');
  assert.match(await page.locator('#pending').textContent(), /\.jpg/);

  await page.locator('details').filter({ hasText: 'Guide et assistant' }).locator('summary').click();
  await page.locator('#guideVisible').uncheck();
  await page.locator('#fps').selectOption('15');
  await page.reload();
  await page.locator('details').filter({ hasText: 'Guide et assistant' }).locator('summary').click();
  assert.equal(await page.locator('#guideVisible').isChecked(), false);
  assert.equal(await page.locator('#mirror').isChecked(), true);
  await page.locator('#mirror').uncheck();
  assert.equal(await page.locator('#fps').inputValue(), '15');

  if (process.env.EVERYDAY_TEST_PORTRAIT) {
    const portrait = await readFile(process.env.EVERYDAY_TEST_PORTRAIT);
    await page.locator('#import').setInputFiles([
      { name: '2025-01-01.jpg', mimeType: 'image/jpeg', buffer: portrait },
      { name: '2025-01-02.jpg', mimeType: 'image/jpeg', buffer: portrait },
    ]);
    await page.locator('#align').click();
    await waitText('#cropStatus', 'Recadrage réussi');
    await page.locator('#res').selectOption('720');
    await page.locator('#fps').selectOption('10');
    await page.locator('#build').click();
    await waitText('#buildStatus', 'MP4 prêt');
    await page.waitForFunction(() => document.querySelector('#result').videoWidth === 720);
    assert.equal(await page.locator('#result').evaluate(video => video.duration), .2);
    console.log('Chromium: offline MediaPipe crop and H.264 MP4 passed.');

    page.once('dialog', dialog => dialog.accept());
    await page.locator('#confirm').click();
    await waitText('#status', 'Archivage confirmé');
    await page.evaluate(async image => {
      const bytes = Uint8Array.from(atob(image), character => character.charCodeAt(0));
      const address = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
      const sample = new Image();
      try {
        sample.src = address;
        await sample.decode();
        window.cameraSample = sample;
      } finally {
        URL.revokeObjectURL(address);
      }
    }, portrait.toString('base64'));
    await page.locator('#assistant').check();
    await page.locator('#predictedCrop').uncheck();
    await page.locator('#autoDelay').fill('2');
    await page.locator('#autoDelay').blur();
    await page.locator('#autoCapture').check();
    const writes = await page.evaluate(() => window.mockClipboardWrites ?? 0);
    await page.locator('#start').click();
    await waitText('#cropFeedback', 'Recadrage calculé dans l’image.');
    assert.ok(await page.locator('#cropOutline').isHidden());
    await waitText('#captureFeedback', 'Reste immobile');
    await waitText('#status', 'Capture prête');
    assert.equal(await page.evaluate(() => window.mockClipboardWrites ?? 0), writes);
    assert.equal(await page.evaluate(() => mockTrack.readyState), 'ended');
    console.log('Chromium: live MediaPipe and stable-frame automatic capture passed without clipboard access.');
  }
  assert.deepEqual(pageErrors, []);
  console.log('Chromium: camera cleanup, mirror parity, bridge copy/receipt, separate storage, exact bytes, settings and offline reload passed.');
} finally {
  await browser.close();
  server.close();
}
