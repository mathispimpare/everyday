import { CanvasSource, Mp4OutputFormat, Output, Quality, StreamTarget, canEncodeVideo } from 'mediabunny';
import { makeCanvas, render } from './imaging.js';

const memoryLimit = 64 * 1024 * 1024;
const memoryError = 'Stockage vidéo sur disque indisponible ou plein. Réduis la résolution ou traite des lots plus courts.';
const tick = () => new Promise(resolve => setTimeout(resolve, 0));

function memoryTarget() {
  let bytes = new Uint8Array(1024 * 1024);
  let size = 0;
  const writable = new WritableStream({
    write({ data, position }) {
      const end = position + data.byteLength;
      if (end > memoryLimit) throw new Error(memoryError);
      if (end > bytes.length) {
        const expanded = new Uint8Array(Math.min(memoryLimit, Math.max(end, bytes.length * 2)));
        expanded.set(bytes);
        bytes = expanded;
      }
      bytes.set(data, position);
      size = Math.max(size, end);
    },
  });
  return {
    writable,
    file: name => new File([bytes.subarray(0, size)], name, { type: 'video/mp4' }),
    dispose: () => {},
  };
}

async function diskTarget() {
  let directory, scratch;
  try {
    if (!navigator.storage?.getDirectory || !globalThis.FileSystemFileHandle?.prototype.createWritable) return;
    directory = await (await navigator.storage.getDirectory()).getDirectoryHandle('everyday-exports', { create: true });
    // Reclaim abandoned derived files from earlier sessions. Active exports have unique names.
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    if (directory.values) {
      for await (const entry of directory.values()) {
        if (entry.kind !== 'file' || !/^[a-f0-9-]{36}\.mp4$/.test(entry.name)) continue;
        try {
          if ((await entry.getFile()).lastModified < cutoff) await directory.removeEntry(entry.name);
        } catch {
          // A different tab may have already removed its scratch file.
        }
      }
    }
    scratch = `${crypto.randomUUID()}.mp4`;
    const handle = await directory.getFileHandle(scratch, { create: true });
    const writable = await handle.createWritable();
    return {
      writable,
      async file(name) {
        return new File([await handle.getFile()], name, { type: 'video/mp4' });
      },
      dispose: () => directory.removeEntry(scratch),
    };
  } catch {
    if (scratch) await directory.removeEntry(scratch).catch(() => {});
  }
}

export async function buildVideo({ files, size, fps, settings, name, signal, onProgress }) {
  if (!globalThis.VideoEncoder || !globalThis.VideoFrame) {
    throw new Error('Encodage WebCodecs indisponible sur ce navigateur.');
  }
  const bitrate = size === 1080 ? 6_000_000 : 3_000_000;
  const quality = new Quality({ bitrate });
  const codec = 'avc';
  if (!await canEncodeVideo(codec, { width: size, height: size, frameRate: fps, quality })) {
    throw new Error('Encodeur H.264 indisponible pour cette résolution et cette cadence.');
  }

  signal.throwIfAborted();
  const disk = await diskTarget();
  if (!disk && files.length / fps * bitrate / 8 > memoryLimit) throw new Error(memoryError);
  const storage = disk ?? memoryTarget();
  let output, canvas;
  try {
    signal.throwIfAborted();
    canvas = makeCanvas(size);
    const target = new StreamTarget(storage.writable, { chunked: true, chunkSize: 1024 * 1024 });
    output = new Output({ target, format: new Mp4OutputFormat({ fastStart: false }) });
    const source = new CanvasSource(canvas, { codec, quality, keyFrameInterval: 1 });
    output.addVideoTrack(source, { frameRate: fps });
    await output.start();

    for (const [index, file] of files.entries()) {
      signal.throwIfAborted();
      onProgress(index, file);
      try {
        if (!await render(file, canvas, settings)) {
          throw new Error('Cadrage hors image. Ajuste les réglages avant de relancer.');
        }
      } catch (error) {
        throw new Error(`${file.name} — ${error.message}`, { cause: error });
      }
      signal.throwIfAborted();
      await source.add(index / fps, 1 / fps);
      await tick();
    }

    signal.throwIfAborted();
    await output.finalize();
    signal.throwIfAborted();
    return { file: await storage.file(name), dispose: storage.dispose };
  } catch (error) {
    if (output && output.state !== 'finalized') await output.cancel().catch(() => {});
    if (!storage.writable.locked) await storage.writable.abort().catch(() => {});
    await Promise.resolve().then(storage.dispose).catch(() => {});
    if (error.name === 'QuotaExceededError') {
      throw new Error('Stockage local plein. Libère de l’espace ou traite un lot plus court.', { cause: error });
    }
    throw error;
  } finally {
    if (canvas) canvas.width = canvas.height = 0;
  }
}
