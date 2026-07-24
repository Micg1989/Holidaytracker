/**
 * Date helpers.
 *
 * Every date in this app is an ISO day string ('2026-08-03'). We deliberately never
 * store Date objects: they carry a time and a timezone, and both cause off-by-one-day
 * bugs the moment the browser is west of UTC. Dates are parsed to UTC-midnight Date
 * objects only for arithmetic, then formatted straight back to strings.
 */

export const MONDAY = 1;
export const SATURDAY = 6;
export const SUNDAY = 0;

export const WEEKDAYS = [
  { index: 1, short: 'Mon', long: 'Monday' },
  { index: 2, short: 'Tue', long: 'Tuesday' },
  { index: 3, short: 'Wed', long: 'Wednesday' },
  { index: 4, short: 'Thu', long: 'Thursday' },
  { index: 5, short: 'Fri', long: 'Friday' },
  { index: 6, short: 'Sat', long: 'Saturday' },
  { index: 0, short: 'Sun', long: 'Sunday' },
];

export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True if the value is a well-formed ISO day string for a date that actually exists. */
export function isIsoDate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DAY.exec(value);
  if (!match) return false;
  const [, y, m, d] = match;
  const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)));
  // Rejects 2026-02-30, which Date would silently roll forward to 2 March.
  return toIso(date) === value;
}

/** ISO day string -> Date at UTC midnight. Throws on malformed input. */
export function parseIso(iso) {
  if (!isIsoDate(iso)) throw new TypeError(`Not a valid ISO date: ${JSON.stringify(iso)}`);
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

/** Date -> ISO day string, using its UTC components. */
export function toIso(date) {
  const y = String(date.getUTCFullYear()).padStart(4, '0');
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Build an ISO day string from numeric parts (month is 1-based). */
export function iso(year, month, day) {
  return toIso(new Date(Date.UTC(year, month - 1, day)));
}

/** Today in the browser's local timezone, as an ISO day string. */
export function today(now = new Date()) {
  return iso(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function addDays(isoDate, days) {
  const date = parseIso(isoDate);
  date.setUTCDate(date.getUTCDate() + days);
  return toIso(date);
}

/** Day of week: 0 = Sunday .. 6 = Saturday, matching Date#getDay. */
export function dayOfWeek(isoDate) {
  return parseIso(isoDate).getUTCDay();
}

export function year(isoDate) {
  return Number(isoDate.slice(0, 4));
}

export function month(isoDate) {
  return Number(isoDate.slice(5, 7));
}

export function dayOfMonth(isoDate) {
  return Number(isoDate.slice(8, 10));
}

/** Whole days from `a` to `b`; negative when b precedes a. */
export function daysBetween(a, b) {
  return Math.round((parseIso(b) - parseIso(a)) / 86400000);
}

export function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function min(a, b) {
  return a <= b ? a : b;
}

export function max(a, b) {
  return a >= b ? a : b;
}

/** True when `isoDate` falls within [start, end], inclusive of both ends. */
export function isWithin(isoDate, start, end) {
  return isoDate >= start && isoDate <= end;
}

/** True when [aStart, aEnd] and [bStart, bEnd] share at least one day. */
export function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart <= bEnd && bStart <= aEnd;
}

/** Every ISO day from start to end inclusive. Returns [] if end precedes start. */
export function eachDay(start, end) {
  const days = [];
  let cursor = start;
  while (cursor <= end) {
    days.push(cursor);
    cursor = addDays(cursor, 1);
  }
  return days;
}

export function daysInMonth(y, m) {
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** ISO day of the first day of a month. */
export function startOfMonth(y, m) {
  return iso(y, m, 1);
}

export function endOfMonth(y, m) {
  return iso(y, m, daysInMonth(y, m));
}

/**
 * The nth occurrence of a weekday in a month, e.g. nthWeekdayOfMonth(2026, 5, 1, 1)
 * is the first Monday in May 2026.
 */
export function nthWeekdayOfMonth(y, m, weekday, n) {
  const first = startOfMonth(y, m);
  const shift = (weekday - dayOfWeek(first) + 7) % 7;
  return addDays(first, shift + (n - 1) * 7);
}

/** The last occurrence of a weekday in a month, e.g. the last Monday in August. */
export function lastWeekdayOfMonth(y, m, weekday) {
  const last = endOfMonth(y, m);
  const shift = (dayOfWeek(last) - weekday + 7) % 7;
  return addDays(last, -shift);
}

/** Move forward to the next day that is not a Saturday or Sunday. */
export function nextWeekday(isoDate) {
  let cursor = isoDate;
  while (dayOfWeek(cursor) === SATURDAY || dayOfWeek(cursor) === SUNDAY) {
    cursor = addDays(cursor, 1);
  }
  return cursor;
}

/** '2026-08-03' -> '3 Aug 2026'. */
export function formatShort(isoDate) {
  const d = parseIso(isoDate);
  return `${d.getUTCDate()} ${MONTH_NAMES[d.getUTCMonth()].slice(0, 3)} ${d.getUTCFullYear()}`;
}

/** '2026-08-03' -> 'Mon 3 Aug 2026'. */
export function formatLong(isoDate) {
  const weekday = WEEKDAYS.find((w) => w.index === dayOfWeek(isoDate));
  return `${weekday.short} ${formatShort(isoDate)}`;
}

/** A range as a single readable string, collapsing same-day ranges. */
export function formatRange(start, end) {
  if (start === end) return formatShort(start);
  if (start.slice(0, 7) === end.slice(0, 7)) {
    return `${dayOfMonth(start)}–${formatShort(end)}`;
  }
  return `${formatShort(start)} – ${formatShort(end)}`;
}

/** Days rendered without a trailing '.0': 4 -> '4', 4.5 -> '4.5'. */
export function formatDays(value) {
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}
