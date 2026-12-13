import './style.css';
import { captureName, localDate, mergeImports, originalFile } from './photos.js';
import { loadPending, removePending, savePending } from './pending.js';
import { captureFrame, jpeg, makeCanvas, render } from './imaging.js';
import { installOffline } from './offline.js';
import { connectBridge } from './bridge-ui.js';
import { connectCalendar } from './calendar-ui.js';
import { connectLiveCapture } from './live-capture.js';
import { connectPreferences } from './preferences-ui.js';
import { alignmentSettings } from './settings.js';

const $ = id => document.getElementById(id);
const message = (text, id = 'status') => { $(id).textContent = text; };
const report = (error, id) => message(error?.message || String(error), id);

let stream, pending, selected, previewFile, videoResult, buildController;
let shotURL, originalURL, videoURL, previewTimer;
let files = [];
let restoring = true;
let captureBusy = false;
let previewBusy = false;
let sharing = false;
let pendingStored = false;
let cameraRequest = 0;
let openingCamera = false;
let previewVersion = 0;

const storage = {
  getItem: key => localStorage.getItem(key),
  setItem: (key, value) => localStorage.setItem(key, value),
};
const preferences = connectPreferences({ $, storage, share, onChange: settingsChanged });
const calendar = connectCalendar({ $, storage, settings: preferences.get });
const bridge = connectBridge({
  $, storage, getCapture: () => ({ file: pending, stored: pendingStored }),
  getSettings: preferences.get, acceptResult: bridgeResult, onChange: syncUI,
});
const live = connectLiveCapture({
  $, settings: preferences.get, onAuto: () => capture(false),
  canAuto: () => !!stream && !captureBusy && !pending && !buildController && !restoring && !sharing,
});

function bridgeResult(result) {
  switch (result.command) {
    case 'archivePhoto':
      return pending?.name === result.expected.filename
        ? 'Reçu cohérent avec la requête. Ouvre cet original dans Fichiers puis touche Fichier vérifié.'
        : 'Reçu cohérent pour une autre capture. Vérifie son fichier dans iCloud Drive.';
    case 'ping':
      return 'Connexion testée. Tu peux essayer le pont avec une photo d’essai.';
    case 'saveSettings':
      return 'Sauvegarde signalée dans iCloud Drive/Everyday/settings.json.';
    case 'loadSettings':
      preferences.offer(result.settings);
      return 'Sauvegarde lue. Confirme la restauration dans Réglages.';
    case 'checkToday':
      message(result.files.length ? `Photo trouvée pour le ${result.date}.` : `Aucune photo trouvée pour le ${result.date}.`, 'statsToday');
      return 'Vérification reçue.';
    case 'listPhotos':
    case 'getStatistics':
      calendar.receive(result.files);
      return `Inventaire reçu · ${result.files.length} fichier(s).`;
  }
}

function settingsChanged(current, previous, cropChanged) {
  live.refresh(previous);
  calendar.draw();
  syncUI();
  if (!cropChanged) return;
  previewVersion++;
  previewFile = undefined;
  syncUI();
  clearTimeout(previewTimer);
  if (stream || !selected) return;
  previewTimer = setTimeout(() => {
    previewTimer = undefined;
    void preview();
  }, 180);
}

function bridgePanel() {
  $('bridgeHeading').focus({ preventScroll: true });
  $('bridgePanel').scrollIntoView({ block: 'start' });
}

function syncUI() {
  const locked = restoring || captureBusy || sharing || !!buildController;
  const capturing = openingCamera || !!stream;
  $('start').disabled = locked || !!pending || capturing;
  $('take').disabled = locked || !!pending || !stream || $('camera').readyState < 2;
  $('takeArchive').hidden = preferences.get().archiveMode !== 'bridge' || !bridge.verified || !bridge.canWrite();
  $('takeArchive').disabled = $('take').disabled;
  $('bridgeArchive').disabled = locked || !pendingStored || !bridge.canWrite();
  const prefersBridge = preferences.get().archiveMode === 'bridge' && bridge.verified;
  $('bridgeArchive').classList.toggle('secondary', !prefersBridge);
  $('archive').classList.toggle('secondary', prefersBridge);
  $('stop').disabled = !capturing;
  $('native').disabled = locked || !!pending || openingCamera;
  $('start').classList.toggle('secondary', preferences.get().captureMode === 'native');
  for (const id of ['archive', 'recover', 'confirm', 'discard', 'usePending']) $(id).disabled = locked || !pending;
  $('align').disabled = locked || previewBusy || !selected;
  $('saveCrop').disabled = locked || !previewFile;
  $('build').disabled = locked || previewBusy || files.length < 2;
  $('cancel').disabled = !buildController || buildController.signal.aborted;
  $('saveVideo').disabled = locked || !videoResult;
  $('import').disabled = locked;
  $('resetImports').disabled = locked || !files.length;
  $('photos').disabled = locked || !files.length;
  for (const id of ['eye', 'x', 'y', 'res', 'fps']) $(id).disabled = !!buildController;
}

function stopCamera() {
  cameraRequest++;
  openingCamera = false;
  stream?.getTracks().forEach(track => track.stop());
  stream = undefined;
  $('camera').srcObject = null;
  $('camera').hidden = true;
  live.stop();
  $('placeholder').hidden = !!pending;
  syncUI();
}

function showPending() {
  if (shotURL) URL.revokeObjectURL(shotURL);
  shotURL = pending && URL.createObjectURL(pending);
  const shot = $('shot');
  shot.hidden = !pending;
  if (shotURL) shot.src = shotURL;
  else shot.removeAttribute('src');
  $('placeholder').hidden = !!pending || !!stream;
  message(pending ? `${pending.name} — ${Math.ceil(pending.size / 1024)} Kio` : 'Aucune photo en attente.', 'pending');
  syncUI();
}

async function keepCapture(file) {
  pending = file;
  pendingStored = false;
  bridge.invalidatePhoto();
  stopCamera();
  showPending();
  try {
    pendingStored = await savePending(file);
    message(pendingStored
      ? 'Capture prête. Archive-la dans iCloud Drive.'
      : 'Une autre capture occupe le cache local. Archive celle-ci avant de fermer cette fenêtre.');
    if (pendingStored) navigator.storage?.persist?.().catch(() => {});
  } catch {
    message('Cache local indisponible. Archive cette photo avant de fermer l’application.');
  }
}

$('start').onclick = async () => {
  const request = ++cameraRequest;
  openingCamera = true;
  syncUI();
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Caméra indisponible. Utilise HTTPS ou la capture iOS.');
    const feed = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'user' }, width: { ideal: 1920 }, height: { ideal: 1440 } },
      audio: false,
    });
    if (request !== cameraRequest || document.hidden) {
      feed.getTracks().forEach(track => track.stop());
      return;
    }
    stream = feed;
    for (const track of feed.getVideoTracks()) track.addEventListener('ended', () => {
      if (stream !== feed) return;
      stopCamera();
      message('Le flux caméra a été interrompu.');
    });
    const camera = $('camera');
    camera.srcObject = feed;
    camera.hidden = false;
    $('placeholder').hidden = true;
    await camera.play();
    if (request === cameraRequest) {
      live.start();
      message('Regarde l’objectif, garde de la marge.');
    }
  } catch (error) {
    if (request === cameraRequest) {
      stopCamera();
      report(error);
    }
  } finally {
    if (request === cameraRequest) openingCamera = false;
    syncUI();
  }
};

$('camera').addEventListener('loadeddata', syncUI);
$('camera').addEventListener('playing', syncUI);
$('stop').onclick = stopCamera;
$('take').onclick = () => capture(false);
$('takeArchive').onclick = () => capture(true);
async function capture(prepareArchive) {
  if ($('take').disabled) return;
  const time = new Date();
  captureBusy = true;
  syncUI();
  try {
    const blob = await captureFrame($('camera'), preferences.get().mirror);
    await keepCapture(new File([blob], captureName('.jpg', time), { type: blob.type, lastModified: +time }));
    if (prepareArchive && pendingStored) {
      bridgePanel();
      await bridge.prepare('archivePhoto');
    }
  } catch (error) {
    report(error);
  } finally {
    captureBusy = false;
    syncUI();
  }
}

$('native').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file || pending || restoring || captureBusy || buildController) return;
  captureBusy = true;
  syncUI();
  try {
    await keepCapture(originalFile(file, new Date()));
  } catch (error) {
    report(error);
  } finally {
    captureBusy = false;
    syncUI();
  }
};

function download(file) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = file.name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

async function share(file, id, archive = false) {
  if (!file || sharing) return;
  sharing = true;
  syncUI();
  try {
    if (navigator.share && navigator.canShare?.({ files: [file] })) {
      await navigator.share({ files: [file] });
      if (archive) message('Ouvre Fichiers et vérifie ce nom et cette photo avant de valider.', id);
    } else {
      download(file);
      if (archive) message('Téléchargement demandé. Place le fichier dans iCloud Drive et vérifie-le avant de valider.', id);
    }
  } catch (error) {
    if (archive) {
      message(error.name === 'AbortError'
        ? 'Partage annulé ou sans destination. La capture reste en attente.'
        : `Partage impossible. Réessaie ou télécharge l’original. ${error.message}`, id);
    } else {
      report(error, id);
    }
  } finally {
    sharing = false;
    syncUI();
  }
}

$('archive').onclick = () => share(pending, 'status', true);
$('bridgeArchive').onclick = () => {
  bridgePanel();
  void bridge.prepare('archivePhoto');
};
$('recover').onclick = () => {
  download(pending);
  message('Téléchargement demandé. Vérifie la copie dans Fichiers avant de valider.');
};

async function finishCapture(verified) {
  const file = pending;
  if (!file) return;
  const question = verified
    ? `As-tu ouvert et vérifié ${file.name} dans iCloud Drive ?`
    : `Abandonner la copie en attente de ${file.name} ? Cette action retire cette copie locale.`;
  if (!window.confirm(question)) return;
  captureBusy = true;
  syncUI();
  try {
    pending = pendingStored ? await removePending(file) : await loadPending().catch(() => undefined);
    pendingStored = !!pending;
    bridge.invalidatePhoto();
    showPending();
    if (verified) addImports([file]);
    else if (selected === file) choose(files[0]);
    message(`${verified ? 'Archivage confirmé manuellement.' : 'Copie en attente abandonnée.'}${pending ? ' Une autre capture est en attente.' : ''}`);
  } catch (error) {
    report(error);
  } finally {
    captureBusy = false;
    syncUI();
  }
}

$('confirm').onclick = () => finishCapture(true);
$('discard').onclick = () => finishCapture(false);

function refreshFiles() {
  const options = document.createDocumentFragment();
  for (const [index, file] of files.entries()) options.append(new Option(file.name, String(index)));
  $('photos').replaceChildren(options);
  $('photos').selectedIndex = files.indexOf(selected);
  message(`${files.length} photo(s) disponible(s) pour cette session`, 'count');
  syncUI();
}

function addImports(incoming) {
  const result = mergeImports(files, incoming);
  files = result.files;
  if (!selected && files.length) choose(files[0]);
  refreshFiles();
  message(`${result.added} ajoutée(s), ${result.duplicates.length} doublon(s), ${result.invalid.length} invalide(s).`, 'importSummary');
  const detail = $('importDetails');
  const entries = document.createDocumentFragment();
  for (const { skipped, kept } of result.duplicates) {
    const item = document.createElement('li');
    item.textContent = `${skipped} — ${kept} retenu pour cette date.`;
    entries.append(item);
  }
  for (const name of result.invalid) {
    const item = document.createElement('li');
    item.textContent = `${name} — date, format ou contenu invalide.`;
    entries.append(item);
  }
  $('importIssues').replaceChildren(entries);
  detail.hidden = !result.duplicates.length && !result.invalid.length;
}

$('import').onchange = event => {
  const incoming = [...event.target.files];
  event.target.value = '';
  if (incoming.length) addImports(incoming);
};
$('resetImports').onclick = () => {
  files = [];
  choose(undefined);
  addImports([]);
};
$('photos').onchange = () => choose(files[$('photos').selectedIndex]);
$('usePending').onclick = () => choose(pending);

function choose(file) {
  selected = file;
  previewVersion++;
  previewFile = undefined;
  if (originalURL) URL.revokeObjectURL(originalURL);
  originalURL = file && URL.createObjectURL(file);
  const original = $('original');
  original.hidden = !file;
  if (file) original.src = originalURL;
  else original.removeAttribute('src');
  $('photos').selectedIndex = files.indexOf(selected);
  const canvas = $('preview');
  canvas.getContext('2d').clearRect(0, 0, canvas.width, canvas.height);
  message(file ? 'Prêt à recadrer.' : '', 'cropStatus');
  syncUI();
}

async function preview() {
  if (!selected || buildController || previewBusy) return;
  if (stream) stopCamera();
  const version = previewVersion;
  const file = selected;
  const canvas = makeCanvas(1080);
  previewFile = undefined;
  previewBusy = true;
  syncUI();
  message('Détection et recadrage…', 'cropStatus');
  try {
    const ok = await render(file, canvas, alignmentSettings(preferences.get()));
    if (version !== previewVersion) return;
    const display = $('preview');
    display.getContext('2d').drawImage(canvas, 0, 0, display.width, display.height);
    if (!ok) {
      message('Marge insuffisante (zones rouges). Agrandis le visage ou ajuste la position.', 'cropStatus');
      return;
    }
    const blob = await jpeg(canvas);
    if (version !== previewVersion) return;
    previewFile = new File([blob], `aligned-${file.name.replace(/\.[^.]+$/, '')}.jpg`, { type: blob.type });
    message('Recadrage réussi.', 'cropStatus');
  } catch (error) {
    if (version === previewVersion) report(error, 'cropStatus');
  } finally {
    canvas.width = canvas.height = 0;
    previewBusy = false;
    syncUI();
    if (version !== previewVersion && previewTimer === undefined && file === selected) void preview();
  }
}

$('align').onclick = preview;
$('saveCrop').onclick = () => share(previewFile, 'cropStatus');

async function replaceVideo(result) {
  const previous = videoResult;
  const video = $('result');
  if (videoURL) URL.revokeObjectURL(videoURL);
  videoResult = undefined;
  video.removeAttribute('src');
  video.load();
  video.hidden = true;
  if (previous) await Promise.resolve().then(previous.dispose).catch(() => {});
  videoURL = URL.createObjectURL(result.file);
  videoResult = result;
  video.src = videoURL;
  video.hidden = false;
}

$('build').onclick = async () => {
  buildController = new AbortController();
  clearTimeout(previewTimer);
  previewTimer = undefined;
  stopCamera();
  // Drop the full-sized display decodes while the encoder processes the batch.
  for (const id of ['shot', 'original']) {
    $(id).hidden = true;
    $(id).removeAttribute('src');
  }
  $('placeholder').hidden = false;
  $('progress').value = 0;
  message('Préparation de l’encodeur…', 'buildStatus');
  const snapshot = preferences.get();
  const { res: size, fps } = snapshot;
  let result;
  try {
    const { buildVideo } = await import('./video.js');
    result = await buildVideo({
      files: [...files], size, fps, settings: alignmentSettings(snapshot),
      name: `everyday-${localDate()}-${size}p-${fps}fps.mp4`,
      signal: buildController.signal,
      onProgress(index, file) {
        $('progress').value = index / files.length;
        message(`${index + 1} / ${files.length} — ${file.name}`, 'buildStatus');
      },
    });
    buildController.signal.throwIfAborted();
    await replaceVideo(result);
    $('progress').value = 1;
    message(`MP4 prêt — ${(files.length / fps).toFixed(2)} s. Exporte-le dans Fichiers.`, 'buildStatus');
  } catch (error) {
    if (result && !videoResult) await Promise.resolve().then(result.dispose).catch(() => {});
    report(error, 'buildStatus');
  } finally {
    buildController = undefined;
    if (originalURL) {
      $('original').src = originalURL;
      $('original').hidden = false;
    }
    showPending();
  }
};

$('cancel').onclick = () => {
  buildController.abort(new Error('Build annulé.'));
  message('Annulation demandée…', 'buildStatus');
  syncUI();
};
$('saveVideo').onclick = () => share(videoResult?.file, 'buildStatus');
window.addEventListener('pageshow', calendar.draw);
window.addEventListener('pagehide', () => {
  stopCamera();
  buildController?.abort(new Error('Build interrompu par la fermeture de la page.'));
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera();
});

live.refresh(preferences.get());
calendar.draw();
bridge.init();
syncUI();
void installOffline(state => message(state, 'offline'));
void restore();

async function restore() {
  try {
    pending = await loadPending();
    pendingStored = !!pending;
    if (pending) {
      showPending();
      message('Capture restaurée. Vérifie son nom dans Fichiers ou réarchive-la si nécessaire.');
    }
  } catch {
    message('Cache local indisponible. Archive chaque photo avant de fermer l’application.');
  } finally {
    restoring = false;
    syncUI();
  }
}
