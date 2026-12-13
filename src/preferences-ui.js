import { defaults, parseSettings, readSettings, validateSettings, writeSettings } from './settings.js';

const ids = Object.keys(defaults).filter(key => key !== 'version');
const cropIds = ['eye', 'x', 'y'];

export function connectPreferences({ $, storage, onChange, share }) {
  const restored = readSettings(storage);
  let current = restored.settings;
  let proposal;
  const status = text => { $('settingsStatus').textContent = text; };

  function reflect() {
    for (const id of ids) {
      const control = $(id);
      if (control.type === 'checkbox') control.checked = current[id];
      else control.value = current[id];
      const label = $(id + 'Out');
      if (label) label.value = current[id] + ' %';
    }
    $('autoCapture').disabled = !current.assistant;
    $('start').classList.toggle('secondary', current.captureMode === 'native');
    $('nativeLabel').classList.toggle('preferred', current.captureMode === 'native');
  }

  function set(next, mayUseSession = false) {
    try {
      const valid = validateSettings(next);
      const previous = current;
      try {
        current = writeSettings(storage, valid);
        status('Réglages enregistrés sur cet appareil.');
      } catch (error) {
        if (!mayUseSession) throw error;
        current = valid;
        status('Stockage indisponible. Réglages actifs pour cette session.');
      }
      reflect();
      onChange(current, previous, cropIds.some(id => current[id] !== previous[id]));
      return true;
    } catch (error) {
      reflect();
      status(error.message);
      return false;
    }
  }

  for (const id of ids) {
    const control = $(id);
    control[control.type === 'range' ? 'oninput' : 'onchange'] = () => {
      const value = control.type === 'checkbox' ? control.checked
        : typeof defaults[id] === 'number' ? Number(control.value) : control.value;
      const candidate = { ...current, [id]: value };
      if (!candidate.assistant) candidate.autoCapture = false;
      set(candidate, true);
    };
  }
  $('settingsReset').onclick = () => {
    if (window.confirm('Rétablir les réglages par défaut sur cet appareil ?')) set(defaults);
  };
  $('settingsExport').onclick = () => share(new File(
    [JSON.stringify(current)], 'everyday-settings.json', { type: 'application/json' },
  ), 'settingsStatus');

  function offer(candidate) {
    proposal = validateSettings(candidate);
    $('settingsReview').hidden = false;
    $('settingsSummary').textContent = `Yeux ${proposal.eye} %, centre ${proposal.x} / ${proposal.y} %, vidéo ${proposal.res}p à ${proposal.fps} i/s. Les préférences de capture, d’archivage et la date du projet seront aussi remplacées.`;
  }

  function dismiss() {
    proposal = undefined;
    $('settingsReview').hidden = true;
  }

  $('settingsImport').onchange = async event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (!file) return;
    dismiss();
    try {
      if (file.size > 4096) throw new Error('Fichier de réglages trop volumineux.');
      offer(parseSettings(await file.text()));
      status('Sauvegarde lue. Vérifie avant de restaurer.');
    } catch (error) {
      status(error.message);
    }
  };
  $('settingsApply').onclick = () => { if (proposal && set(proposal)) dismiss(); };
  $('settingsDismiss').onclick = dismiss;
  reflect();
  if (restored.error) status('Réglages locaux illisibles ou indisponibles. Valeurs par défaut chargées.');

  return { get: () => current, offer, reflect };
}
