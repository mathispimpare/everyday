import { listedDate, validListedName } from './bridge-protocol.js';
import { isDate } from './settings.js';

const dayMs = 86_400_000;

export function shiftDate(date, days) {
  return new Date(Date.parse(date) + days * dayMs).toISOString().slice(0, 10);
}

export function summarize(files, today, projectStart = '') {
  const names = files.filter(validListedName);
  const dates = new Set(names.map(listedDate).filter(Boolean).sort());
  const start = projectStart || dates.values().next().value;
  const length = start && start <= today ? Math.round((Date.parse(today) - Date.parse(start)) / dayMs) + 1 : 0;
  const completed = [...dates].filter(date => date >= start && date <= today).length;
  let cursor = dates.has(today) ? today : shiftDate(today, -1);
  let streak = 0;
  while (length && cursor >= start && dates.has(cursor)) {
    streak++;
    cursor = shiftDate(cursor, -1);
  }
  return { dates, today: dates.has(today), unique: dates.size, total: names.length, start, missing: length - completed, streak };
}

export function calendarMonth(month) {
  const first = month + '-01';
  if (!isDate(first)) throw new Error('Mois invalide.');
  const offset = (new Date(first).getUTCDay() + 6) % 7;
  const start = shiftDate(first, -offset);
  return Array.from({ length: 42 }, (_, index) => shiftDate(start, index));
}

export function shiftMonth(month, offset) {
  const date = new Date(month + '-01');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}
