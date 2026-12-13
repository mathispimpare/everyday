import { covers, eyeCenters, transform } from './alignment.js';

let detectorPromise;
const landmarksCache = new WeakMap();

export function makeCanvas(width, height = width) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function jpeg(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('Encodage JPEG impossible.')), 'image/jpeg', .95,
  ));
}

export async function captureFrame(video, mirror = false) {
  if (video.readyState < 2 || !video.videoWidth || !video.videoHeight) {
    throw new Error('Attends que la caméra soit prête.');
  }
  const canvas = makeCanvas(video.videoWidth, video.videoHeight);
  try {
    const context = canvas.getContext('2d');
    if (mirror) context.setTransform(-1, 0, 0, 1, canvas.width, 0);
    context.drawImage(video, 0, 0);
    return await jpeg(canvas);
  } finally {
    canvas.width = canvas.height = 0;
  }
}

async function decode(file) {
  if (globalThis.createImageBitmap) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { source: bitmap, width: bitmap.width, height: bitmap.height, release: () => bitmap.close() };
    } catch {
      // Safari's image element may support formats that its bitmap decoder rejects.
    }
  }
  const source = new Image();
  const url = URL.createObjectURL(file);
  const release = () => {
    source.removeAttribute('src');
    URL.revokeObjectURL(url);
  };
  try {
    source.src = url;
    await source.decode();
    return { source, width: source.naturalWidth, height: source.naturalHeight, release };
  } catch {
    release();
    throw new Error('Décodage impossible. Essaie une copie JPEG.');
  }
}

let detectorInitialization = Promise.resolve();

export function createDetector({ pose = false } = {}) {
  const instance = detectorInitialization.then(async () => {
    const base = new URL(import.meta.env.BASE_URL, document.baseURI);
    const bundle = new URL('wasm/vision_bundle.js', base).href;
    const { FilesetResolver, FaceLandmarker } = await import(/* @vite-ignore */ bundle);
    const vision = await FilesetResolver.forVisionTasks(new URL('wasm', base).href);
    return FaceLandmarker.createFromOptions(vision, {
      canvas: makeCanvas(1),
      baseOptions: { modelAssetPath: new URL('models/face_landmarker.task', base).href, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numFaces: 2,
      outputFacialTransformationMatrixes: pose,
    });
  });
  // The classic MediaPipe WASM loader initializes a module factory on the page.
  detectorInitialization = instance.then(() => undefined, () => undefined);
  return instance;
}

function detector() {
  detectorPromise ??= createDetector().catch(error => {
    detectorPromise = undefined;
    throw error;
  });
  return detectorPromise;
}

async function detectEyes(file, { source, width, height }) {
  if (landmarksCache.has(file)) return landmarksCache.get(file);
  const landmarker = await detector();
  const scale = Math.min(1, 1280 / Math.max(width, height));
  const input = makeCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  try {
    input.getContext('2d').drawImage(source, 0, 0, input.width, input.height);
    const { faceLandmarks } = landmarker.detect(input);
    if (faceLandmarks.length !== 1) {
      throw new Error(`Un seul visage attendu, ${faceLandmarks.length} détecté(s).`);
    }
    const eyes = eyeCenters(faceLandmarks[0], width, height);
    landmarksCache.set(file, eyes);
    return eyes;
  } finally {
    input.width = input.height = 0;
  }
}

export async function render(file, canvas, { eye, x, y }) {
  const image = await decode(file);
  try {
    const [left, right] = await detectEyes(file, image);
    const size = canvas.width;
    const matrix = transform(left, right, size, eye, x, y);
    const ctx = canvas.getContext('2d', { alpha: false });
    ctx.fillStyle = '#451b24';
    ctx.fillRect(0, 0, size, size);
    ctx.setTransform(...matrix);
    try {
      ctx.drawImage(image.source, 0, 0, image.width, image.height);
    } finally {
      ctx.resetTransform();
    }
    return covers(matrix, image.width, image.height, size);
  } finally {
    image.release();
  }
}
