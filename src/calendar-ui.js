import { calendarMonth, shiftMonth, summarize } from './statistics.js';
import { localDate } from './photos.js';
import { maxFiles, validListedName } from './bridge-protocol.js';

const key = 'everyday:archive-inventory';

export function connectCalendar({ $, storage, settings }) {
  let month = localDate().slice(0, 7);
  let snapshot;
  let cached = true;
  try {
    const result = JSON.parse(storage.getItem(key));
    if (result && Number.isFinite(result.time) && Array.isArray(result.files) && result.files.length <= maxFiles
      && result.files.every(validListedName)) snapshot = result;
  } catch { /* No usable archive inventory in this context. */ }

  function draw() {
    const today = localDate();
    const stats = snapshot && summarize(snapshot.files, today, settings().projectStart);
    $('statsSource').textContent = snapshot
      ? `${cached ? 'Copie en cache du dernier inventaire' : 'Inventaire reçu de Raccourcis'} · ${new Date(snapshot.time).toLocaleString('fr-CA')}`
      : 'Aucun inventaire. Actualise depuis Raccourcis.';
    $('statsTotals').textContent = stats
      ? `Aujourd’hui ${stats.today ? '✓' : '–'} · ${stats.unique} jour(s) photographié(s) · ${stats.total} fichier(s) · ${stats.start ? `${stats.missing} jour(s) manquant(s) depuis le ${stats.start}` : 'début du projet à définir'} · série de ${stats.streak} jour(s)`
      : '';
    $('calendarMonth').textContent = new Intl.DateTimeFormat('fr-CA', {
      month: 'long', year: 'numeric', timeZone: 'UTC',
    }).format(new Date(month + '-01'));
    const grid = document.createDocumentFragment();
    for (const date of calendarMonth(month)) {
      const item = document.createElement('li');
      const photographed = stats?.dates.has(date);
      item.textContent = date.slice(8) + (photographed ? ' ✓' : '');
      item.setAttribute('aria-label', date + (photographed ? ' · photo archivée' : ''));
      if (date === today) item.setAttribute('aria-current', 'date');
      item.classList.toggle('outside', !date.startsWith(month));
      item.classList.toggle('photographed', !!photographed);
      grid.append(item);
    }
    $('calendar').replaceChildren(grid);
  }

  $('calendarPrevious').onclick = () => { month = shiftMonth(month, -1); draw(); };
  $('calendarNext').onclick = () => { month = shiftMonth(month, 1); draw(); };
  $('archiveList').ontoggle = () => {
    if ($('archiveList').open) $('archiveNames').value = snapshot?.files.join('\n') ?? '';
  };

  function receive(files) {
    snapshot = { files: [...new Set(files)].sort(), time: Date.now() };
    cached = false;
    try { storage.setItem(key, JSON.stringify(snapshot)); } catch { /* Current session remains usable. */ }
    if ($('archiveList').open) $('archiveNames').value = snapshot.files.join('\n');
    draw();
  }

  return { draw, receive };
}
