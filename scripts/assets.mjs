import { createHash } from 'node:crypto';
import { cp, mkdir, readFile, rename, writeFile } from 'node:fs/promises';

const modelPath = 'public/models/face_landmarker.task';
const modelURL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';
const modelHash = '64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff';

function verifyModel(contents) {
  if (createHash('sha256').update(contents).digest('hex') !== modelHash) {
    throw new Error(`Face Landmarker checksum mismatch. Move ${modelPath} aside and retry with the pinned model.`);
  }
}

const visionRoot = 'node_modules/@mediapipe/tasks-vision';
const wasmFiles = [
  'vision_wasm_internal.js', 'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm',
];
const bundle = await readFile(`${visionRoot}/vision_bundle.mjs`, 'utf8');
const bundleHash = '17897aaa970254b67480e15e574a07eefff881b837e64e686e0b09ccd1db80e6';
if (createHash('sha256').update(bundle).digest('hex') !== bundleHash) {
  throw new Error('MediaPipe bundle changed. Review telemetry and redistribution notices before updating the pinned hash.');
}

// Disable the initialization and remove the outbound logger from the pinned JS.
// Leave the native WASM artifacts and the publisher's license and notice intact.
const logger = bundle.indexOf('_h=class{constructor(t){this.i=[],this.u=new ah');
const nextClass = bundle.indexOf(';class yh', logger);
const init = 'function(t,e){e=e.runningMode??"";var r=t.h.Aa();t.m=new Th(t.D(),e,r)}';
if (logger === -1 || nextClass < logger || !bundle.includes(init)) {
  throw new Error('Unexpected MediaPipe logging implementation.');
}
const localBundle = (bundle.slice(0, logger) + '_h=class{close(){}}' + bundle.slice(nextClass))
  .replace(init, 'function(){}')
  .replace(/^\/\/# sourceMappingURL=.*$/m, '');
if (localBundle.includes('odml.pa.googleapis.com') || localBundle.includes('new Th(')) {
  throw new Error('MediaPipe outbound logging remains in the browser bundle.');
}
await mkdir('public/wasm', { recursive: true });
await Promise.all(wasmFiles.map(name => cp(`${visionRoot}/wasm/${name}`, `public/wasm/${name}`)));
await writeFile('public/wasm/vision_bundle.js',
  '/* MediaPipe 1.4.0 (Apache-2.0). Everyday modification: disabled telemetry initialization and removed the network uploader. */\n' + localBundle);

try {
  verifyModel(await readFile(modelPath));
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const response = await fetch(modelURL, { signal: AbortSignal.timeout(60_000) });
  if (!response.ok) throw new Error(`Model download: HTTP ${response.status}`);
  const contents = Buffer.from(await response.arrayBuffer());
  verifyModel(contents);
  await mkdir('public/models', { recursive: true });
  const temporary = `${modelPath}.${process.pid}.tmp`;
  await writeFile(temporary, contents);
  await rename(temporary, modelPath);
}
