/**
 * Leave arithmetic: what a booking costs, and what each person has left.
 *
 * The single rule everything else is built on: a day is deducted only if it is one of
 * that person's working days AND is not a bank holiday. Arrow's allowance is 23 days
 * *plus* bank holidays, so a week off over Easter costs 4 days, not 5 — that falls out
 * of the rule rather than being special-cased.
 */

import { eachDay, dayOfWeek, isWithin, rangesOverlap, today } from './dates.js';

export const HALF_NONE = 'none';
export const HALF_AM = 'am';
export const HALF_PM = 'pm';

export const DEFAULT_WORKING_DAYS = [1, 2, 3, 4, 5];

/** A person's working pattern, falling back to the company default. */
export function workingDaysFor(staff, settings = {}) {
  const days = staff?.workingDays ?? settings.defaultWorkingDays ?? DEFAULT_WORKING_DAYS;
  return Array.isArray(days) && days.length ? days : DEFAULT_WORKING_DAYS;
}

/**
 * Expand a booking into the individual days it actually costs.
 *
 * Returns `[{ date, amount, period }]` where amount is 1 or 0.5 and period is
 * 'full' | 'am' | 'pm'. Non-working days and bank holidays are omitted entirely, so the
 * caller never has to think about them again. Used both for costing a booking and for
 * drawing it on the wallchart, which keeps the two permanently in agreement.
 */
export function expandBooking(booking, staff, holidays = new Map(), settings = {}) {
  if (!booking?.start || !booking?.end || booking.end < booking.start) return [];

  const working = new Set(workingDaysFor(staff, settings));
  const isCounted = (date) => working.has(dayOfWeek(date)) && !holidays.has(date);

  const counted = eachDay(booking.start, booking.end).filter(isCounted);
  if (!counted.length) return [];

  const singleDay = booking.start === booking.end;
  const startHalf = booking.startHalf ?? HALF_NONE;
  const endHalf = booking.endHalf ?? HALF_NONE;

  return counted.map((date, index) => {
    // Half-days only ever apply to the first and last counted days of the booking. If
    // the booked start date is a weekend or bank holiday, the half applies to the first
    // day that actually counts, which is what someone means by "back in on the Monday
    // afternoon" when the Monday is the first working day of the range.
    const isFirst = index === 0;
    const isLast = index === counted.length - 1;

    if (singleDay || (isFirst && isLast)) {
      if (startHalf !== HALF_NONE) return { date, amount: 0.5, period: startHalf };
      if (endHalf !== HALF_NONE) return { date, amount: 0.5, period: endHalf };
      return { date, amount: 1, period: 'full' };
    }
    if (isFirst && startHalf !== HALF_NONE) return { date, amount: 0.5, period: HALF_PM };
    if (isLast && endHalf !== HALF_NONE) return { date, amount: 0.5, period: HALF_AM };
    return { date, amount: 1, period: 'full' };
  });
}

/** Total days a booking costs. */
export function bookingDays(booking, staff, holidays, settings) {
  return expandBooking(booking, staff, holidays, settings)
    .reduce((total, day) => total + day.amount, 0);
}

/** Days a booking costs that fall inside [rangeStart, rangeEnd]. */
export function bookingDaysWithin(booking, staff, holidays, settings, rangeStart, rangeEnd) {
  return expandBooking(booking, staff, holidays, settings)
    .filter((day) => isWithin(day.date, rangeStart, rangeEnd))
    .reduce((total, day) => total + day.amount, 0);
}

/** Problems that should stop a booking being saved. Empty array means it's fine. */
export function validateBooking(booking) {
  const errors = [];
  if (!booking.staffId) errors.push('Choose a staff member.');
  if (!booking.typeId) errors.push('Choose a leave type.');
  if (!booking.start) errors.push('Enter a start date.');
  if (!booking.end) errors.push('Enter an end date.');
  if (booking.start && booking.end && booking.end < booking.start) {
    errors.push('The end date is before the start date.');
  }

  const singleDay = booking.start && booking.start === booking.end;
  const startHalf = booking.startHalf ?? HALF_NONE;
  const endHalf = booking.endHalf ?? HALF_NONE;

  if (singleDay && startHalf !== HALF_NONE && endHalf !== HALF_NONE) {
    errors.push('A single day can be a morning or an afternoon, not both.');
  }
  if (!singleDay && startHalf === HALF_AM) {
    errors.push('A booking of more than one day cannot start with a morning only — use an afternoon.');
  }
  if (!singleDay && endHalf === HALF_PM) {
    errors.push('A booking of more than one day cannot end with an afternoon only — use a morning.');
  }
  return errors;
}

/** Leave-year bounds for a year, honouring a non-January start if one is configured. */
export function leaveYearRange(year, settings = {}) {
  const startMonth = settings.leaveYearStart?.month ?? 1;
  const startDay = settings.leaveYearStart?.day ?? 1;
  const pad = (n) => String(n).padStart(2, '0');
  const start = `${year}-${pad(startMonth)}-${pad(startDay)}`;

  if (startMonth === 1 && startDay === 1) return { start, end: `${year}-12-31` };

  // A leave year starting in, say, April runs to the day before the same date next year.
  const nextStart = new Date(Date.UTC(year + 1, startMonth - 1, startDay));
  nextStart.setUTCDate(nextStart.getUTCDate() - 1);
  const end = nextStart.toISOString().slice(0, 10);
  return { start, end };
}

/** The date carried-over days expire, or null when carry-over never expires. */
export function carryOverExpiry(year, settings = {}) {
  const expiry = settings.carryOverExpiry;
  if (!expiry || !expiry.month) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(expiry.month)}-${pad(expiry.day ?? 1)}`;
}

function allowanceRecord(staff, year, settings = {}) {
  const record = staff?.allowances?.[String(year)] ?? {};
  return {
    entitlement: Number(record.entitlement ?? settings.defaultAllowance ?? 0),
    carriedIn: Number(record.carriedIn ?? 0),
    adjustment: Number(record.adjustment ?? 0),
    note: record.note ?? '',
  };
}

function typeById(settings, typeId) {
  return (settings.leaveTypes ?? []).find((type) => type.id === typeId);
}

/**
 * A full picture of one person's leave year: what they are entitled to, what they have
 * used, what is still booked ahead, and how much carry-over is at risk.
 *
 * Carry-over uses a first-used-first rule — days taken before the expiry date draw down
 * the carried-over balance before touching this year's entitlement. Whatever is left
 * when the expiry passes lapses. The dashboard shows each figure separately so the
 * arithmetic is always explainable to whoever asks.
 */
export function balanceFor(staff, year, bookings, settings = {}, holidays = new Map(), asOf = today()) {
  const { start, end } = leaveYearRange(year, settings);
  const { entitlement, carriedIn, adjustment, note } = allowanceRecord(staff, year, settings);

  const mine = bookings.filter(
    (booking) => booking.staffId === staff.id && rangesOverlap(booking.start, booking.end, start, end),
  );

  const byType = new Map();
  let deductedTaken = 0;
  let deductedBooked = 0;
  let deductedBeforeExpiry = 0;
  const expiry = carryOverExpiry(year, settings);

  for (const booking of mine) {
    const days = expandBooking(booking, staff, holidays, settings)
      .filter((day) => isWithin(day.date, start, end));
    if (!days.length) continue;

    const total = days.reduce((sum, day) => sum + day.amount, 0);
    byType.set(booking.typeId, (byType.get(booking.typeId) ?? 0) + total);

    if (!typeById(settings, booking.typeId)?.deductsAllowance) continue;

    for (const day of days) {
      if (day.date <= asOf) deductedTaken += day.amount;
      else deductedBooked += day.amount;
      if (expiry && day.date <= expiry) deductedBeforeExpiry += day.amount;
    }
  }

  const carryUsed = expiry ? Math.min(carriedIn, deductedBeforeExpiry) : carriedIn;
  const carryUnused = Math.max(0, carriedIn - carryUsed);
  const carryExpired = Boolean(expiry) && asOf > expiry;
  const carryLapsed = carryExpired ? carryUnused : 0;
  const carryAtRisk = carryExpired ? 0 : carryUnused;

  const allowance = entitlement + carriedIn + adjustment;
  const used = deductedTaken + deductedBooked;
  const remaining = allowance - used - carryLapsed;

  return {
    staffId: staff.id,
    year,
    start,
    end,
    entitlement,
    carriedIn,
    adjustment,
    note,
    allowance,
    taken: deductedTaken,
    booked: deductedBooked,
    used,
    remaining,
    carry: { expiry, used: carryUsed, lapsed: carryLapsed, atRisk: carryAtRisk, expired: carryExpired },
    byType: Object.fromEntries(byType),
    overBooked: remaining < 0,
  };
}

/** Balances for everyone, in the order given. */
export function balancesFor(staffList, year, bookings, settings, holidays, asOf) {
  return staffList.map((staff) => balanceFor(staff, year, bookings, settings, holidays, asOf));
}

/**
 * A suggested pro-rata entitlement for someone who joins or leaves mid-year, based on
 * the share of the year's working days they are actually employed for. Rounded to the
 * nearest half day, and always offered as a suggestion the operator can overrule.
 */
export function proRataEntitlement(staff, year, settings = {}, fullEntitlement = null) {
  const { start, end } = leaveYearRange(year, settings);
  const full = fullEntitlement ?? settings.defaultAllowance ?? 0;

  const employedStart = staff?.startDate && staff.startDate > start ? staff.startDate : start;
  const employedEnd = staff?.endDate && staff.endDate < end ? staff.endDate : end;
  if (employedStart === start && employedEnd === end) return full;
  if (employedEnd < employedStart) return 0;

  const working = new Set(workingDaysFor(staff, settings));
  const countWorking = (from, to) => eachDay(from, to).filter((d) => working.has(dayOfWeek(d))).length;

  const wholeYear = countWorking(start, end);
  if (!wholeYear) return 0;

  const employed = countWorking(employedStart, employedEnd);
  return Math.round((full * employed) / wholeYear * 2) / 2;
}

/** Days to carry into next year under the configured cap. */
export function carryOverFor(balance, settings = {}) {
  const cap = Number(settings.carryOverCap ?? 0);
  return Math.max(0, Math.min(cap, balance.remaining));
}

/**
 * Pairs of bookings whose days collide, so the wallchart and dashboard can warn about
 * two people being off at once. Only bookings from different people are compared.
 */
export function findClashes(bookings, staffList, settings = {}, holidays = new Map(), year = null) {
  const staffById = new Map(staffList.map((staff) => [staff.id, staff]));
  const dayOwners = new Map();

  for (const booking of bookings) {
    const staff = staffById.get(booking.staffId);
    if (!staff) continue;
    for (const day of expandBooking(booking, staff, holidays, settings)) {
      if (year && Number(day.date.slice(0, 4)) !== year) continue;
      if (!dayOwners.has(day.date)) dayOwners.set(day.date, []);
      dayOwners.get(day.date).push({ booking, staff });
    }
  }

  const clashes = [];
  for (const [date, owners] of dayOwners) {
    const people = new Set(owners.map((o) => o.staff.id));
    if (people.size > 1) {
      clashes.push({ date, staff: owners.map((o) => o.staff), bookings: owners.map((o) => o.booking) });
    }
  }
  return clashes.sort((a, b) => (a.date < b.date ? -1 : 1));
}
