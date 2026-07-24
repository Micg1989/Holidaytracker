/**
 * iCalendar (.ics) export, so booked leave can be dropped into Outlook or Google
 * Calendar. Written by hand rather than with a library — the format is small and this
 * keeps the app dependency-free.
 */

import { addDays, formatShort } from './dates.js';

/** iCalendar requires CRLF line endings, and lines folded at 75 octets. */
const CRLF = '\r\n';

/** Escape the characters that carry meaning inside a property value. */
function escapeText(value) {
  return String(value)
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/**
 * Fold a content line to 75 octets, continuing with a leading space. Folding counts
 * bytes rather than characters, so a name with an accent in it cannot push a line over.
 */
function fold(line) {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const parts = [];
  let current = '';
  let currentBytes = 0;
  // The continuation space costs a byte, so subsequent lines get 74 of content.
  let limit = 75;

  for (const char of line) {
    const size = encoder.encode(char).length;
    if (currentBytes + size > limit) {
      parts.push(current);
      current = '';
      currentBytes = 0;
      limit = 74;
    }
    current += char;
    currentBytes += size;
  }
  if (current) parts.push(current);
  return parts.join(`${CRLF} `);
}

const dateOnly = (isoDate) => isoDate.replace(/-/g, '');

function timestamp(date = new Date()) {
  return `${date.toISOString().replace(/[-:]/g, '').split('.')[0]}Z`;
}

/**
 * Build an .ics document from bookings.
 *
 * Events are all-day. DTEND in iCalendar is exclusive, so a booking ending on the 7th
 * is written as DTEND 8th — getting this wrong is the classic off-by-one that makes
 * imported holidays look a day short.
 */
export function buildIcs(bookings, { staffById, leaveTypes = [], calendarName = 'Annual leave', now = new Date() } = {}) {
  const typeLabel = (typeId) => leaveTypes.find((type) => type.id === typeId)?.label ?? 'Leave';
  const stamp = timestamp(now);

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Arrow Motor Company//Holiday Tracker//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${escapeText(calendarName)}`,
  ];

  for (const booking of bookings) {
    const person = staffById.get(booking.staffId);
    if (!person) continue;

    const half = booking.start === booking.end && booking.startHalf !== 'none'
      ? (booking.startHalf === 'am' ? ' (AM)' : ' (PM)')
      : '';
    const summary = `${person.name} — ${typeLabel(booking.typeId)}${half}`;

    const description = [
      booking.startHalf !== 'none' && booking.start !== booking.end && 'Starts from midday.',
      booking.endHalf !== 'none' && booking.start !== booking.end && 'Ends at midday.',
      booking.note,
    ].filter(Boolean).join(' ');

    lines.push(
      'BEGIN:VEVENT',
      `UID:${booking.id}@arrow-holiday-tracker`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateOnly(booking.start)}`,
      // Exclusive end date: add one day to the last day actually off.
      `DTEND;VALUE=DATE:${dateOnly(addDays(booking.end, 1))}`,
      `SUMMARY:${escapeText(summary)}`,
      description ? `DESCRIPTION:${escapeText(description)}` : null,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }

  lines.push('END:VCALENDAR');
  return lines.filter(Boolean).map(fold).join(CRLF) + CRLF;
}

/** A human-readable summary of what an export will contain. */
export function describeIcs(bookings, staffById) {
  const people = new Set(bookings.map((b) => b.staffId).filter((id) => staffById.has(id)));
  if (!bookings.length) return 'Nothing to export.';
  const range = bookings.reduce(
    (acc, b) => ({ from: b.start < acc.from ? b.start : acc.from, to: b.end > acc.to ? b.end : acc.to }),
    { from: bookings[0].start, to: bookings[0].end },
  );
  return `${bookings.length} ${bookings.length === 1 ? 'booking' : 'bookings'} for `
    + `${people.size} ${people.size === 1 ? 'person' : 'people'}, `
    + `${formatShort(range.from)} to ${formatShort(range.to)}.`;
}
