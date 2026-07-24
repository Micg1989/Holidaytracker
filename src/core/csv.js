/**
 * CSV export, for anyone who wants the figures in a spreadsheet — payroll, or a record
 * outside the browser.
 */

import { formatDays } from './dates.js';
import { balancesFor, expandBooking, bookingDays } from './leave.js';

/** Quote a field only when it needs it, and double any embedded quotes. */
function cell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** UTF-8 byte order mark. Without it Excel mangles any non-ASCII character in a name. */
const BOM = '\ufeff';

function toCsv(rows) {
  return `${BOM}${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}

/** One row per person: entitlement, carry-over, what they have used and what is left. */
export function balancesCsv(staff, year, bookings, settings, holidays, asOf) {
  const balances = balancesFor(staff, year, bookings, settings, holidays, asOf);
  const extraTypes = settings.leaveTypes.filter((type) => !type.deductsAllowance);

  const header = [
    'Name', 'Job title', 'Leave year', 'Entitlement', 'Carried in', 'Adjustment',
    'Total allowance', 'Taken', 'Booked', 'Used', 'Remaining', 'Carry-over lapsed',
    ...extraTypes.map((type) => `${type.label} (days)`),
    'Note',
  ];

  const rows = balances.map((balance) => {
    const person = staff.find((candidate) => candidate.id === balance.staffId);
    return [
      person?.name ?? '',
      person?.jobTitle ?? '',
      year,
      formatDays(balance.entitlement),
      formatDays(balance.carriedIn),
      formatDays(balance.adjustment),
      formatDays(balance.allowance),
      formatDays(balance.taken),
      formatDays(balance.booked),
      formatDays(balance.used),
      formatDays(balance.remaining),
      formatDays(balance.carry.lapsed),
      ...extraTypes.map((type) => formatDays(balance.byType[type.id] ?? 0)),
      balance.note,
    ];
  });

  return toCsv([header, ...rows]);
}

/** One row per booking, with the day cost already worked out. */
export function bookingsCsv(bookings, staff, settings, holidays, { yearStart = null, yearEnd = null } = {}) {
  const byId = new Map(staff.map((person) => [person.id, person]));
  const typeLabel = (id) => settings.leaveTypes.find((type) => type.id === id)?.label ?? id;

  const header = ['Name', 'Leave type', 'From', 'To', 'First day', 'Last day', 'Days', 'Deducts allowance', 'Note'];
  const describeHalf = (value) => (value === 'am' ? 'Morning only' : value === 'pm' ? 'Afternoon only' : 'Full day');

  const rows = bookings
    .filter((booking) => (!yearStart || booking.end >= yearStart) && (!yearEnd || booking.start <= yearEnd))
    .filter((booking) => byId.has(booking.staffId))
    .sort((a, b) => (a.start < b.start ? -1 : 1))
    .map((booking) => {
      const person = byId.get(booking.staffId);
      const type = settings.leaveTypes.find((candidate) => candidate.id === booking.typeId);
      return [
        person.name,
        typeLabel(booking.typeId),
        booking.start,
        booking.end,
        describeHalf(booking.startHalf),
        booking.start === booking.end ? '' : describeHalf(booking.endHalf),
        formatDays(bookingDays(booking, person, holidays, settings)),
        type?.deductsAllowance ? 'Yes' : 'No',
        booking.note ?? '',
      ];
    });

  return toCsv([header, ...rows]);
}

/** One row per day actually taken — the most useful shape for payroll or auditing. */
export function daysCsv(bookings, staff, settings, holidays, { yearStart = null, yearEnd = null } = {}) {
  const byId = new Map(staff.map((person) => [person.id, person]));
  const typeLabel = (id) => settings.leaveTypes.find((type) => type.id === id)?.label ?? id;

  const header = ['Date', 'Name', 'Leave type', 'Amount', 'Part of day'];
  const rows = [];

  for (const booking of bookings) {
    const person = byId.get(booking.staffId);
    if (!person) continue;
    for (const day of expandBooking(booking, person, holidays, settings)) {
      if (yearStart && day.date < yearStart) continue;
      if (yearEnd && day.date > yearEnd) continue;
      rows.push([
        day.date,
        person.name,
        typeLabel(booking.typeId),
        formatDays(day.amount),
        day.period === 'full' ? 'Full day' : day.period === 'am' ? 'Morning' : 'Afternoon',
      ]);
    }
  }

  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return toCsv([header, ...rows]);
}
