import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const trees = await Promise.all(entries.map(entry => {
    const path = `${directory}/${entry.name}`;
    return entry.isDirectory() ? walk(path) : path;
  }));
  return trees.flat();
}

// Keep dev server HMR usable. The production shell permits local bundles, WASM,
// and browser-generated URLs for previews, and has no remote resource endpoints.
const policy = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; connect-src 'self'; img-src 'self' blob:; media-src 'self' blob:; manifest-src 'self'; base-uri 'none'; form-action 'none'; object-src 'none'";
const index = await readFile('dist/index.html', 'utf8');
await writeFile('dist/index.html', index.replace('<meta charset="utf-8">', `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}">`));

const required = [
  'index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png',
  'models/face_landmarker.task',
  'wasm/vision_wasm_internal.js', 'wasm/vision_wasm_internal.wasm',
  'wasm/vision_wasm_module_internal.js', 'wasm/vision_wasm_module_internal.wasm',
  'wasm/vision_bundle.js',
];
const notices = {
  'THIRD_PARTY_NOTICES.md': 'THIRD_PARTY_NOTICES.md',
  'docs/SHORTCUTS-BRIDGE.md': 'docs/SHORTCUTS-BRIDGE.md',
  'licenses/mediapipe-LICENSE.txt': 'node_modules/@mediapipe/tasks-vision/LICENSE',
  'licenses/mediapipe-NOTICE.txt': 'node_modules/@mediapipe/tasks-vision/NOTICE',
  'licenses/mediabunny-LICENSE.txt': 'node_modules/mediabunny/LICENSE',
  'licenses/vite-LICENSE.md': 'node_modules/vite/LICENSE.md',
};
await mkdir('dist/wasm', { recursive: true });
await mkdir('dist/models', { recursive: true });
await mkdir('dist/licenses', { recursive: true });
await mkdir('dist/docs', { recursive: true });
await Promise.all([
  ...required.filter(path => path !== 'index.html').map(path => cp(`public/${path}`, `dist/${path}`)),
  ...Object.entries(notices).map(([path, source]) => cp(source, `dist/${path}`)),
]);

const files = (await walk('dist')).filter(path => path !== 'dist/sw.js').sort();
for (const path of required) {
  if (!files.includes(`dist/${path}`)) throw new Error(`Missing offline asset: ${path}`);
}

const entries = await Promise.all(files.map(async path => [
  path.slice('dist/'.length), 'sha256-' + createHash('sha256').update(await readFile(path)).digest('base64'),
]));
const worker = await readFile(new URL('./service-worker.js', import.meta.url), 'utf8');
const version = createHash('sha256').update(JSON.stringify(entries)).update(worker).digest('hex').slice(0, 20);
await writeFile('dist/sw.js', `const VERSION = ${JSON.stringify(version)};\nconst FILES = ${JSON.stringify(entries)};\n${worker}`);
