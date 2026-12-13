export const settingsKey = 'everyday:settings';
export const settingsVersion = 2;

export const defaults = Object.freeze({
  version: settingsVersion,
  eye: 23, x: 50, y: 42, res: 1080, fps: 30,
  guideWidth: 30, guideHeight: 45, guideX: 50, guideY: 49,
  guideVisible: true, mirror: false, assistant: false, predictedCrop: true,
  captureMode: 'camera', autoCapture: false, autoDelay: 3,
  archiveMode: 'share', projectStart: '',
});

const choice = (...values) => value => values.includes(value);
const range = (min, max) => value => Number.isInteger(value) && value >= min && value <= max;
const boolean = choice(true, false);
const checks = {
  eye: range(15, 38), x: range(35, 65), y: range(25, 60),
  res: choice(720, 1080), fps: choice(10, 15, 24, 30, 60),
  guideWidth: range(15, 60), guideHeight: range(25, 75), guideX: range(30, 70), guideY: range(35, 65),
  guideVisible: boolean, mirror: boolean, assistant: boolean, predictedCrop: boolean,
  captureMode: choice('camera', 'native'), autoCapture: boolean, autoDelay: range(2, 8),
  archiveMode: choice('share', 'bridge'),
  projectStart: value => value === '' || isDate(value),
};

export function isDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export function validateSettings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || ![1, settingsVersion].includes(input.version)) {
    throw new Error('Version des réglages non prise en charge.');
  }
  const migrated = input.version === 1 ? { ...defaults, ...input, version: settingsVersion } : input;
  const settings = { version: settingsVersion };
  for (const [key, validate] of Object.entries(checks)) {
    if (!validate(migrated[key])) throw new Error(`Réglage invalide : ${key}.`);
    settings[key] = migrated[key];
  }
  if (settings.autoCapture && !settings.assistant) {
    throw new Error('La capture automatique nécessite l’assistant.');
  }
  return settings;
}

export function parseSettings(text) {
  if (typeof text !== 'string' || text.length > 4096) throw new Error('Fichier de réglages trop volumineux.');
  return validateSettings(JSON.parse(text));
}

export function readSettings(storage) {
  try {
    const text = storage.getItem(settingsKey);
    return { settings: text === null ? { ...defaults } : parseSettings(text) };
  } catch (error) {
    return { settings: { ...defaults }, error };
  }
}

export function writeSettings(storage, input) {
  const settings = validateSettings(input);
  storage.setItem(settingsKey, JSON.stringify(settings));
  return settings;
}

export function alignmentSettings({ eye, x, y }) {
  return { eye: eye / 100, x: x / 100, y: y / 100 };
}
