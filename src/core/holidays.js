/**
 * England & Wales bank holidays.
 *
 * Computed rather than hardcoded so the tracker keeps working in future years without
 * anyone having to maintain a list. One-off holidays (jubilees, coronations, state
 * funerals) can't be derived from a rule, so the known ones are listed and anything
 * new can be added by hand in Settings.
 */

import {
  addDays, dayOfWeek, iso, lastWeekdayOfMonth, nextWeekday, nthWeekdayOfMonth,
  SATURDAY, SUNDAY, MONDAY,
} from './dates.js';

/**
 * Easter Sunday, via the Meeus/Jones/Butcher algorithm for the Gregorian calendar.
 * Valid for any year from 1583 onwards.
 */
export function easterSunday(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return iso(year, month, day);
}

/**
 * One-off changes that no rule can produce. Each entry either adds a holiday or
 * replaces one of the computed ones for that year.
 */
const ONE_OFFS = {
  2022: {
    // The spring bank holiday moved to sit beside the Platinum Jubilee.
    replace: { spring: { date: '2022-06-02', name: 'Spring bank holiday' } },
    add: [
      { date: '2022-06-03', name: 'Platinum Jubilee bank holiday' },
      { date: '2022-09-19', name: 'State Funeral of Queen Elizabeth II' },
    ],
  },
  2023: {
    add: [{ date: '2023-05-08', name: "Coronation of King Charles III" }],
  },
};

function weekend(isoDate) {
  const d = dayOfWeek(isoDate);
  return d === SATURDAY || d === SUNDAY;
}

/**
 * The statutory England & Wales bank holidays for a year, before any user overrides.
 *
 * Fixed-date holidays that land on a weekend move to the next weekday that is not
 * already a bank holiday — which is why New Year 2022 became Monday 3 January, and why
 * Christmas 2022 was observed on Tuesday 27th while Boxing Day kept Monday 26th.
 */
export function statutoryHolidays(year) {
  const easter = easterSunday(year);

  // Holidays that are always on a weekday by construction need no substitution.
  const fixedToWeekday = [
    { key: 'goodFriday', date: addDays(easter, -2), name: 'Good Friday' },
    { key: 'easterMonday', date: addDays(easter, 1), name: 'Easter Monday' },
    { key: 'earlyMay', date: nthWeekdayOfMonth(year, 5, MONDAY, 1), name: 'Early May bank holiday' },
    { key: 'spring', date: lastWeekdayOfMonth(year, 5, MONDAY), name: 'Spring bank holiday' },
    { key: 'summer', date: lastWeekdayOfMonth(year, 8, MONDAY), name: 'Summer bank holiday' },
  ];

  // Holidays pinned to a calendar date, which may need moving off a weekend.
  const pinned = [
    { key: 'newYear', date: iso(year, 1, 1), name: "New Year's Day" },
    { key: 'christmas', date: iso(year, 12, 25), name: 'Christmas Day' },
    { key: 'boxingDay', date: iso(year, 12, 26), name: 'Boxing Day' },
  ];

  const taken = new Set(fixedToWeekday.map((h) => h.date));
  const resolved = [...fixedToWeekday];

  // First pass: anything already on a free weekday keeps its date. Doing this before
  // substitution is what keeps Boxing Day on Monday 26 Dec 2022 rather than displacing it.
  const needsMoving = [];
  for (const holiday of pinned) {
    if (!weekend(holiday.date) && !taken.has(holiday.date)) {
      taken.add(holiday.date);
      resolved.push(holiday);
    } else {
      needsMoving.push(holiday);
    }
  }

  // Second pass: push each remaining holiday to the next free weekday.
  for (const holiday of needsMoving) {
    let candidate = nextWeekday(holiday.date);
    while (taken.has(candidate)) candidate = nextWeekday(addDays(candidate, 1));
    taken.add(candidate);
    resolved.push({ ...holiday, date: candidate, name: `${holiday.name} (substitute day)` });
  }

  const oneOff = ONE_OFFS[year];
  if (oneOff) {
    for (const [key, replacement] of Object.entries(oneOff.replace ?? {})) {
      const target = resolved.find((h) => h.key === key);
      if (target) Object.assign(target, replacement);
    }
    for (const extra of oneOff.add ?? []) {
      resolved.push({ key: extra.date, ...extra });
    }
  }

  return resolved.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * Bank holidays for a year with the user's Settings overrides applied.
 * `overrides` is `{ added: [{date, name}], removed: ['2026-05-04'] }`.
 */
export function holidaysForYear(year, overrides = {}) {
  const removed = new Set(overrides.removed ?? []);
  const holidays = statutoryHolidays(year).filter((h) => !removed.has(h.date));

  for (const extra of overrides.added ?? []) {
    if (Number(extra.date.slice(0, 4)) !== year) continue;
    if (removed.has(extra.date)) continue;
    if (holidays.some((h) => h.date === extra.date)) continue;
    holidays.push({ key: extra.date, date: extra.date, name: extra.name, custom: true });
  }

  return holidays.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
}

/**
 * A lookup of ISO date -> holiday name spanning the given years. Building this once and
 * passing it around keeps the per-day cost of counting leave down to a Map hit.
 */
export function holidayMap(years, overrides = {}) {
  const map = new Map();
  for (const year of new Set(years)) {
    for (const holiday of holidaysForYear(year, overrides)) {
      map.set(holiday.date, holiday.name);
    }
  }
  return map;
}

/** Convenience for a date range: builds the map covering every year it touches. */
export function holidayMapForRange(startIso, endIso, overrides = {}) {
  const from = Number(startIso.slice(0, 4));
  const to = Number(endIso.slice(0, 4));
  const years = [];
  for (let y = from; y <= to; y += 1) years.push(y);
  return holidayMap(years, overrides);
}
