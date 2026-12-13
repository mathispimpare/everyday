import { extractCallback, maxReceiptLength, photoPayload, prepareRequest, settingsPayload } from './bridge-protocol.js';
import { bridgeSession } from './bridge-session.js';
import { localDate } from './photos.js';

const verifiedKey = 'everyday:bridge:test-passed';
const failure = {
  conflict: 'Conflit détecté. Conserve l’original et vérifie dans Fichiers.',
  missing: 'Aucun fichier de réglages trouvé.',
  io: 'Lecture ou écriture impossible dans iCloud Drive.',
  cancelled: 'Opération annulée.',
  invalid: 'Requête refusée par le raccourci.',
};

export function connectBridge({ $, storage, getCapture, getSettings, acceptResult, onChange }) {
  const status = text => { $('bridgeStatus').textContent = text; };
  const session = bridgeSession(storage);
  let prepared;
  let copiedId;
  let prepareGeneration = 0;
  let busy = false;
  let verified = false;
  try { verified = storage.getItem(verifiedKey) === '1'; } catch { /* Optional preference. */ }

  function canWrite() {
    return typeof navigator.clipboard?.writeText === 'function';
  }

  function draw() {
    $('bridgeCopy').disabled = busy || !prepared?.clipboard || !canWrite();
    const target = copiedId && session.launch(copiedId, location.href);
    $('bridgeLaunch').hidden = busy || !target;
    if (target) $('bridgeLaunch').href = target;
    else $('bridgeLaunch').removeAttribute('href');
    $('bridgeRead').disabled = busy || typeof navigator.clipboard?.readText !== 'function';
    $('bridgePaste').disabled = busy;
    $('bridgeFile').disabled = busy;
    onChange();
  }

  function invalidatePhoto() {
    prepareGeneration++;
    if (prepared?.record.command === 'archivePhoto') prepared = copiedId = undefined;
    draw();
  }

  async function prepare(command, capture = getCapture()) {
    if (busy) return;
    const generation = ++prepareGeneration;
    prepared = copiedId = undefined;
    busy = true;
    draw();
    try {
      let payload = {};
      if (command === 'archivePhoto') {
        if (!capture.file || !capture.stored) {
          throw new Error('Une capture conservée en local est nécessaire. Le partage reste disponible.');
        }
        status('Préparation de la photo et calcul SHA-256…');
        payload = await photoPayload(capture.file);
        const latest = getCapture();
        if (capture.file !== latest.file || !latest.stored) throw new Error('La capture en attente a changé.');
      } else if (command === 'saveSettings') {
        payload = await settingsPayload(getSettings());
      } else if (command === 'checkToday') {
        payload = { date: localDate() };
      }
      if (generation !== prepareGeneration) return;
      const next = prepareRequest(command, payload);
      session.prepare(next);
      prepared = next;
      status(canWrite()
        ? 'Requête prête. Appuie sur Copier et ouvrir Raccourcis.'
        : 'Écriture du presse-papiers indisponible. Utilise le partage pour la photo.');
    } catch (error) {
      if (generation === prepareGeneration) status(error.message);
    } finally {
      busy = false;
      draw();
    }
  }

  function openShortcut(id) {
    const target = session.launch(id, location.href);
    if (target) location.assign(target);
  }

  $('bridgeCopy').onclick = async () => {
    const next = prepared;
    if (!next?.clipboard) return;
    if (next.record.command === 'archivePhoto') {
      const capture = getCapture();
      if (!capture.stored || capture.file?.name !== next.record.expected.filename) {
        invalidatePhoto();
        status('La capture en attente a changé. Prépare-la à nouveau.');
        return;
      }
    }
    try {
      // No hashing, file reads, promises or other awaits before writeText.
      const writing = session.copy(next, navigator.clipboard);
      busy = true;
      draw();
      await writing;
      if (prepared !== next) return;
      copiedId = next.record.id;
      prepared = { record: next.record };
      status('Copié. Si Raccourcis ne s’ouvre pas, touche le lien Ouvrir Raccourcis.');
      if (!document.hidden && navigator.userActivation?.isActive) {
        try { openShortcut(copiedId); } catch { /* The explicit link keeps its fresh gesture. */ }
      }
    } catch {
      copiedId = undefined;
      status('Copie ou ouverture impossible. Réessaie, ou utilise le partage pour la photo.');
    } finally {
      busy = false;
      draw();
    }
  };

  $('bridgeLaunch').onclick = event => {
    const target = copiedId && session.launch(copiedId, location.href);
    if (!target || (prepared?.record.command === 'archivePhoto' && getCapture().file?.name !== prepared.record.expected.filename)) {
      event.preventDefault();
      status('Prépare et copie une nouvelle requête.');
    }
  };

  function returned() {
    const callback = extractCallback(location.href);
    if (!callback) return;
    history.replaceState(history.state, '', callback.clean);
    try {
      const record = session.callback(callback);
      if (!record) {
        const active = session.current();
        if (active?.id === callback.id && ['returned', 'complete', 'cancelled', 'failed'].includes(active.state)) {
          status('Ce retour a déjà été traité.');
        } else {
          status('Retour sans requête locale correspondante. Rouvre Everyday depuis son icône, puis récupère le reçu ou vérifie dans Fichiers.');
        }
      } else if (record.state === 'cancelled' || record.state === 'failed') {
        status(failure[callback.status?.status] ?? 'Raccourci annulé ou en erreur. La capture en attente reste disponible.');
      } else {
        const hint = callback.status.status;
        status(hint === 'files'
          ? 'Raccourcis a préparé un reçu dans Fichiers. Importe-le ici.'
          : 'Retour reçu. Lis ou colle le reçu pour vérifier le résultat.');
      }
      if (record) prepared = copiedId = undefined;
    } catch {
      status('Cache de la requête indisponible. Vérifie dans Fichiers et garde la capture en attente.');
    }
    draw();
  }

  async function consume(read) {
    busy = true;
    draw();
    try {
      const result = await session.receipt(await read());
      if (result.command === 'ping' && result.status === 'ok') {
        verified = true;
        try { storage.setItem(verifiedKey, '1'); } catch { /* Session-only test result. */ }
      }
      const text = failure[result.status] ?? acceptResult(result);
      status(text);
      prepared = copiedId = undefined;
      $('bridgeReceipt').value = '';
    } catch (error) {
      status(error?.name === 'NotAllowedError' ? 'Lecture refusée. Colle le reçu manuellement ou importe-le depuis Fichiers.' : error.message);
    } finally {
      busy = false;
      draw();
    }
  }

  for (const button of document.querySelectorAll('[data-command]')) {
    button.onclick = () => { if (!busy) void prepare(button.dataset.command); };
  }
  $('bridgeRead').onclick = () => consume(() => navigator.clipboard.readText());
  $('bridgePaste').onclick = () => consume(() => $('bridgeReceipt').value);
  $('bridgeFile').onchange = event => {
    const file = event.target.files[0];
    event.target.value = '';
    if (file) void consume(() => {
      if (file.size > maxReceiptLength) throw new Error('Fichier de reçu trop volumineux.');
      return file.text();
    });
  };

  window.addEventListener('pageshow', returned);
  window.addEventListener('popstate', returned);
  function init() {
    returned();
    draw();
  }
  return { init, prepare, invalidatePhoto, canWrite, get verified() { return verified; } };
}
