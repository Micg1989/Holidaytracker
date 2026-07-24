/**
 * Persistence. Everything lives in one localStorage key.
 *
 * Because the only copy of the data is in this browser, backup is a first-class
 * feature rather than an afterthought: exportJson/importJson are what stand between a
 * cleared cache and a lost year of records.
 */

import { STORAGE_KEY, SCHEMA_VERSION, normaliseDocument, seedDocument } from './schema.js';
import { today } from '../core/dates.js';

/** localStorage, or an in-memory stand-in when it is unavailable (private mode, file://). */
function backingStore() {
  try {
    const probe = '__arrow_probe__';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return memoryStore();
  }
}

function memoryStore() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
    removeItem: (key) => map.delete(key),
    isMemoryOnly: true,
  };
}

let store = null;
function getStore() {
  if (!store) store = backingStore();
  return store;
}

/** True when we fell back to memory, so the UI can warn that nothing will be saved. */
export function isEphemeral() {
  return Boolean(getStore().isMemoryOnly);
}

/**
 * Load the saved document, seeding the five Arrow staff on first run. A corrupt or
 * half-written value is replaced rather than thrown, so the app always opens.
 */
export function load() {
  const raw = getStore().getItem(STORAGE_KEY);
  if (!raw) {
    const seeded = seedDocument();
    save(seeded);
    return { doc: seeded, seeded: true };
  }
  try {
    return { doc: normaliseDocument(JSON.parse(raw)), seeded: false };
  } catch {
    const seeded = seedDocument();
    return { doc: seeded, seeded: true, recovered: true };
  }
}

export function save(doc) {
  try {
    getStore().setItem(STORAGE_KEY, JSON.stringify(doc));
    return { ok: true };
  } catch (error) {
    // Almost always a full quota. The caller surfaces this so the operator can export.
    return { ok: false, error: error?.message ?? 'Could not save' };
  }
}

export function clearStorage() {
  getStore().removeItem(STORAGE_KEY);
}

/** The document as a pretty-printed backup file, with a little provenance. */
export function exportJson(doc) {
  return JSON.stringify(
    { ...doc, exportedAt: new Date().toISOString(), schemaVersion: SCHEMA_VERSION },
    null,
    2,
  );
}

/**
 * Parse a backup file. Returns `{ ok, doc }` or `{ ok: false, error }` — never throws,
 * because the input is whatever file someone happened to pick.
 */
export function importJson(text) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file is not valid JSON. Choose a backup exported from this app.' };
  }
  if (!parsed || typeof parsed !== 'object' || (!parsed.staff && !parsed.settings)) {
    return { ok: false, error: 'That file does not look like a holiday tracker backup.' };
  }
  const doc = normaliseDocument(parsed);
  return { ok: true, doc, staffCount: doc.staff.length, bookingCount: doc.bookings.length };
}

export function backupFilename(extension = 'json') {
  return `arrow-leave-backup-${today()}.${extension}`;
}

/** Trigger a browser download for generated text. */
export function downloadText(filename, text, mime = 'application/json') {
  const blob = new Blob([text], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Revoking immediately can cancel the download in some browsers.
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
