/**
 * The shape of the stored document, its defaults, and the migrations that carry old
 * saved data forward. Kept free of any DOM references so it can be unit-tested.
 */

import { today } from '../core/dates.js';

export const SCHEMA_VERSION = 1;
export const STORAGE_KEY = 'arrow-holiday-tracker';

/** The five people at Arrow, seeded on first run so the app is usable immediately. */
export const SEED_STAFF = ['Michael', 'Adam', 'Marc', 'James', 'Michael Broad'];

/**
 * Leave types. Only types with `deductsAllowance` reduce the 23-day balance; the rest
 * are recorded and reported separately. `colour` is a CSS custom property name so the
 * palette stays in assets/theme.css and swaps with the rest of the branding.
 */
export const DEFAULT_LEAVE_TYPES = [
  { id: 'annual', label: 'Annual leave', colour: '--leave-annual', deductsAllowance: true },
  { id: 'sick', label: 'Sick leave', colour: '--leave-sick', deductsAllowance: false },
  { id: 'unpaid', label: 'Unpaid leave', colour: '--leave-unpaid', deductsAllowance: false },
  { id: 'toil', label: 'TOIL', colour: '--leave-toil', deductsAllowance: false },
  { id: 'other', label: 'Other', colour: '--leave-other', deductsAllowance: false },
];

export function defaultSettings() {
  return {
    companyName: 'Arrow Motor Company',
    companyLocation: 'Mandale Road, Thornaby, TS17 6AF',
    // Arrow's allowance is 23 days plus bank holidays, so bank holidays never deduct.
    defaultAllowance: 23,
    defaultWorkingDays: [1, 2, 3, 4, 5],
    leaveYearStart: { month: 1, day: 1 },
    region: 'england-and-wales',
    carryOverCap: 5,
    carryOverExpiry: { month: 3, day: 31 },
    leaveTypes: DEFAULT_LEAVE_TYPES.map((type) => ({ ...type })),
    holidayOverrides: { added: [], removed: [] },
  };
}

let idCounter = 0;

/** Short unique id. Time-based plus a counter so a burst of calls can't collide. */
export function newId(prefix = 'id') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}${idCounter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

export function makeStaff(name, settings = defaultSettings(), year = Number(today().slice(0, 4))) {
  return {
    id: newId('staff'),
    name,
    email: '',
    jobTitle: '',
    archived: false,
    workingDays: [...settings.defaultWorkingDays],
    startDate: '',
    endDate: '',
    allowances: {
      [year]: { entitlement: settings.defaultAllowance, carriedIn: 0, adjustment: 0, note: '' },
    },
  };
}

/** A fresh document with the Arrow staff already set up on 23 days each. */
export function seedDocument(year = Number(today().slice(0, 4))) {
  const settings = defaultSettings();
  return {
    schemaVersion: SCHEMA_VERSION,
    settings,
    staff: SEED_STAFF.map((name) => makeStaff(name, settings, year)),
    bookings: [],
  };
}

export function emptyDocument() {
  return { schemaVersion: SCHEMA_VERSION, settings: defaultSettings(), staff: [], bookings: [] };
}

const isObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * Coerce whatever came out of storage (or an imported file) into a valid document.
 *
 * This is deliberately forgiving: a backup file that is a year old, hand-edited, or
 * missing fields added since should still load rather than leaving someone staring at
 * an error. Anything unrecognisable is replaced with a default.
 */
export function normaliseDocument(raw) {
  if (!isObject(raw)) return seedDocument();

  const defaults = defaultSettings();
  const rawSettings = isObject(raw.settings) ? raw.settings : {};

  const settings = {
    ...defaults,
    ...rawSettings,
    leaveYearStart: { ...defaults.leaveYearStart, ...(rawSettings.leaveYearStart ?? {}) },
    carryOverExpiry: rawSettings.carryOverExpiry === null
      ? null
      : { ...defaults.carryOverExpiry, ...(rawSettings.carryOverExpiry ?? {}) },
    defaultWorkingDays: normaliseWorkingDays(rawSettings.defaultWorkingDays, defaults.defaultWorkingDays),
    leaveTypes: normaliseLeaveTypes(rawSettings.leaveTypes),
    holidayOverrides: {
      added: (rawSettings.holidayOverrides?.added ?? [])
        .filter((h) => isObject(h) && typeof h.date === 'string')
        .map((h) => ({ date: h.date, name: String(h.name ?? 'Company holiday') })),
      removed: (rawSettings.holidayOverrides?.removed ?? []).filter((d) => typeof d === 'string'),
    },
  };

  const staff = (Array.isArray(raw.staff) ? raw.staff : [])
    .filter(isObject)
    .map((person) => normaliseStaff(person, settings));

  const knownStaff = new Set(staff.map((person) => person.id));
  const knownTypes = new Set(settings.leaveTypes.map((type) => type.id));
  const fallbackType = settings.leaveTypes[0]?.id ?? 'annual';

  const bookings = (Array.isArray(raw.bookings) ? raw.bookings : [])
    .filter((booking) => isObject(booking) && typeof booking.start === 'string' && typeof booking.end === 'string')
    // Bookings whose staff member no longer exists would be invisible and undeletable.
    .filter((booking) => knownStaff.has(booking.staffId))
    .map((booking) => ({
      id: typeof booking.id === 'string' ? booking.id : newId('bk'),
      staffId: booking.staffId,
      typeId: knownTypes.has(booking.typeId) ? booking.typeId : fallbackType,
      start: booking.start,
      end: booking.end < booking.start ? booking.start : booking.end,
      startHalf: normaliseHalf(booking.startHalf),
      endHalf: normaliseHalf(booking.endHalf),
      note: String(booking.note ?? ''),
    }));

  return { schemaVersion: SCHEMA_VERSION, settings, staff, bookings };
}

function normaliseHalf(value) {
  return value === 'am' || value === 'pm' ? value : 'none';
}

function normaliseWorkingDays(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  const days = [...new Set(value.map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6))];
  return days.length ? days.sort() : [...fallback];
}

function normaliseLeaveTypes(value) {
  if (!Array.isArray(value) || !value.length) return DEFAULT_LEAVE_TYPES.map((type) => ({ ...type }));
  const types = value
    .filter((type) => isObject(type) && typeof type.id === 'string' && type.id)
    .map((type) => ({
      id: type.id,
      label: String(type.label ?? type.id),
      colour: typeof type.colour === 'string' ? type.colour : '--leave-other',
      deductsAllowance: Boolean(type.deductsAllowance),
    }));
  if (!types.length) return DEFAULT_LEAVE_TYPES.map((t) => ({ ...t }));
  // Something has to draw down the allowance, or every balance would read 23 forever.
  if (!types.some((type) => type.deductsAllowance)) types[0].deductsAllowance = true;
  return types;
}

function normaliseStaff(person, settings) {
  const allowances = {};
  if (isObject(person.allowances)) {
    for (const [year, record] of Object.entries(person.allowances)) {
      if (!/^\d{4}$/.test(year) || !isObject(record)) continue;
      allowances[year] = {
        entitlement: Number(record.entitlement ?? settings.defaultAllowance) || 0,
        carriedIn: Number(record.carriedIn ?? 0) || 0,
        adjustment: Number(record.adjustment ?? 0) || 0,
        note: String(record.note ?? ''),
      };
    }
  }
  return {
    id: typeof person.id === 'string' ? person.id : newId('staff'),
    name: String(person.name ?? 'Unnamed'),
    email: String(person.email ?? ''),
    jobTitle: String(person.jobTitle ?? ''),
    archived: Boolean(person.archived),
    workingDays: normaliseWorkingDays(person.workingDays, settings.defaultWorkingDays),
    startDate: typeof person.startDate === 'string' ? person.startDate : '',
    endDate: typeof person.endDate === 'string' ? person.endDate : '',
    allowances,
  };
}

/**
 * The allowance record for a year, created from the defaults if this is the first time
 * anyone has looked at that year. Returns the record so callers can mutate it.
 */
export function ensureAllowance(staff, year, settings) {
  const key = String(year);
  if (!staff.allowances[key]) {
    staff.allowances[key] = {
      entitlement: settings.defaultAllowance,
      carriedIn: 0,
      adjustment: 0,
      note: '',
    };
  }
  return staff.allowances[key];
}

/** Staff who are still employed — everything except the archived ones. */
export function activeStaff(doc) {
  return doc.staff.filter((person) => !person.archived);
}

/** Years that appear anywhere in the data, so the year picker only offers real options. */
export function knownYears(doc, currentYear = Number(today().slice(0, 4))) {
  const years = new Set([currentYear, currentYear + 1]);
  for (const person of doc.staff) {
    for (const year of Object.keys(person.allowances)) years.add(Number(year));
  }
  for (const booking of doc.bookings) {
    years.add(Number(booking.start.slice(0, 4)));
    years.add(Number(booking.end.slice(0, 4)));
  }
  return [...years].filter(Number.isFinite).sort((a, b) => a - b);
}
