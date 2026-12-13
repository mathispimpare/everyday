const extensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/heic': '.heic',
  'image/heif': '.heif',
  'image/webp': '.webp',
};

export function localDate(time = new Date()) {
  const pad = number => String(number).padStart(2, '0');
  return `${time.getFullYear()}-${pad(time.getMonth() + 1)}-${pad(time.getDate())}`;
}

export function dateKey(name) {
  const key = /^\d{4}-\d{2}-\d{2}(?=[._-])/.exec(name)?.[0];
  if (!key) return;
  const timestamp = Date.parse(key);
  if (Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === key) return key;
}

export function photoExtension(file) {
  return extensions[file.type] || file.name.match(/\.(jpe?g|png|heic|heif|webp)$/i)?.[0].toLowerCase();
}

export function captureName(extension, time = new Date(), id = crypto.randomUUID()) {
  const clock = time.toTimeString().slice(0, 8).replaceAll(':', '');
  return `${localDate(time)}_${clock}_${id}${extension}`;
}

export function originalFile(file, time) {
  const extension = photoExtension(file);
  if (!extension || !file.size) throw new Error('Format non reconnu ou fichier vide.');
  // Renaming only: the bytes, including any source metadata, remain intact.
  const type = Object.keys(extensions).find(key => extensions[key] === (extension === '.jpeg' ? '.jpg' : extension));
  return new File([file], captureName(extension, time), { type, lastModified: file.lastModified });
}

export function mergeImports(existing, incoming) {
  const byDate = new Map(existing.map(file => [dateKey(file.name), file]));
  const duplicates = [];
  const invalid = [];
  let added = 0;
  for (const file of incoming) {
    const key = dateKey(file.name);
    if (!key || !photoExtension(file) || !file.size) {
      invalid.push(file.name);
    } else if (byDate.has(key)) {
      duplicates.push({ skipped: file.name, kept: byDate.get(key).name });
    } else {
      byDate.set(key, file);
      added++;
    }
  }
  const files = [...byDate.keys()].sort().map(key => byDate.get(key));
  return { files, added, duplicates, invalid };
}
