import { applyCallback, bridgeVersion, commands, recordIsFresh, shortcutURL, validateReceipt } from './bridge-protocol.js';

const journalKey = 'everyday:bridge:request';
const states = ['prepared', 'awaiting', 'returned', 'complete', 'cancelled', 'failed'];

export function bridgeSession(storage, { now = Date.now } = {}) {
  function current() {
    try {
      const value = JSON.parse(storage.getItem(journalKey));
      if (value?.v === bridgeVersion && commands.includes(value.command) && states.includes(value.state)
        && recordIsFresh(value, now())) return value;
    } catch {
      // A different context or unavailable storage is an uncorrelated return.
    }
  }

  function write(value) {
    storage.setItem(journalKey, JSON.stringify(value));
    return value;
  }

  return {
    current,
    prepare({ record }) {
      if (!recordIsFresh(record, now()) || record.state !== 'prepared') throw new Error('Requête périmée.');
      write(record);
    },
    // Call immediately from a click. The journal is written synchronously
    // before clipboard activation can be lost or Shortcuts can read it.
    copy(prepared, clipboard) {
      const record = current();
      if (record?.id !== prepared.record.id || !['prepared', 'awaiting'].includes(record.state)) {
        throw new Error('Prépare une nouvelle requête avant de copier.');
      }
      write({ ...record, state: 'awaiting' });
      return clipboard.writeText(prepared.clipboard);
    },
    launch(id, pageURL) {
      const record = current();
      if (record?.id !== id || record.state !== 'awaiting') return;
      return shortcutURL(record, pageURL);
    },
    callback(value) {
      const next = applyCallback(current(), value, now());
      return next && write(next);
    },
    async receipt(text) {
      const record = current();
      const decoded = await validateReceipt(text, record, now());
      const latest = current();
      if (latest?.id !== record.id || !['awaiting', 'returned'].includes(latest.state)) {
        throw new Error('Requête remplacée ou déjà traitée.');
      }
      write({ ...latest, state: 'complete' });
      return { ...decoded, command: record.command, expected: record.expected };
    },
  };
}
