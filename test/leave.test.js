import test from 'node:test';
import assert from 'node:assert/strict';

import { holidayMap } from '../src/core/holidays.js';
import {
  expandBooking, bookingDays, validateBooking, balanceFor, proRataEntitlement,
  carryOverFor, leaveYearRange, findClashes,
} from '../src/core/leave.js';

const HOLIDAYS = holidayMap([2025, 2026, 2027]);

const SETTINGS = {
  defaultAllowance: 23,
  defaultWorkingDays: [1, 2, 3, 4, 5],
  leaveYearStart: { month: 1, day: 1 },
  carryOverCap: 5,
  carryOverExpiry: { month: 3, day: 31 },
  leaveTypes: [
    { id: 'annual', label: 'Annual leave', deductsAllowance: true },
    { id: 'sick', label: 'Sick leave', deductsAllowance: false },
    { id: 'toil', label: 'TOIL', deductsAllowance: false },
  ],
};

const michael = {
  id: 's1',
  name: 'Michael',
  workingDays: [1, 2, 3, 4, 5],
  allowances: { 2026: { entitlement: 23, carriedIn: 0, adjustment: 0 } },
};

const booking = (over) => ({ id: 'b1', staffId: 's1', typeId: 'annual', start: '2026-08-03', end: '2026-08-07', ...over });
const days = (over) => bookingDays(booking(over), michael, HOLIDAYS, SETTINGS);

test('a plain working week costs five days', () => {
  assert.equal(days({ start: '2026-08-03', end: '2026-08-07' }), 5);
});

test('weekends inside a range are free', () => {
  // Monday to the following Friday, spanning a weekend.
  assert.equal(days({ start: '2026-08-03', end: '2026-08-14' }), 10);
});

test('a booking that is only a weekend costs nothing', () => {
  assert.equal(days({ start: '2026-08-08', end: '2026-08-09' }), 0);
});

test('bank holidays are not deducted, because the allowance is 23 days plus', () => {
  // Easter Monday 2026 is 6 April, so this week off costs four days rather than five.
  assert.equal(days({ start: '2026-04-06', end: '2026-04-10' }), 4);
  // The week before contains Good Friday, 3 April.
  assert.equal(days({ start: '2026-03-30', end: '2026-04-03' }), 4);
  // Both together: ten weekdays less two bank holidays.
  assert.equal(days({ start: '2026-03-30', end: '2026-04-10' }), 8);
});

test('the Christmas shutdown only costs the non-holiday days', () => {
  // 25 Dec 2026 is a Friday; Boxing Day moves to Monday 28 Dec.
  // Weekdays 24 Dec–1 Jan are 24, 25, 28, 29, 30, 31, 1 Jan — less three bank holidays.
  assert.equal(days({ start: '2026-12-24', end: '2027-01-01' }), 4);
});

test('a single half day costs half a day', () => {
  assert.equal(days({ start: '2026-08-03', end: '2026-08-03', startHalf: 'am' }), 0.5);
  assert.equal(days({ start: '2026-08-03', end: '2026-08-03', startHalf: 'pm' }), 0.5);
});

test('half days at each end of a range', () => {
  assert.equal(days({ start: '2026-08-03', end: '2026-08-07', startHalf: 'pm' }), 4.5);
  assert.equal(days({ start: '2026-08-03', end: '2026-08-07', endHalf: 'am' }), 4.5);
  assert.equal(days({ start: '2026-08-03', end: '2026-08-07', startHalf: 'pm', endHalf: 'am' }), 4);
});

test('a half day on a bank holiday or weekend costs nothing', () => {
  assert.equal(days({ start: '2026-04-06', end: '2026-04-06', startHalf: 'am' }), 0);
  assert.equal(days({ start: '2026-08-08', end: '2026-08-08', startHalf: 'pm' }), 0);
});

test('expandBooking marks which half of the day is taken', () => {
  const expanded = expandBooking(
    booking({ start: '2026-08-03', end: '2026-08-05', startHalf: 'pm', endHalf: 'am' }),
    michael, HOLIDAYS, SETTINGS,
  );
  assert.deepEqual(expanded, [
    { date: '2026-08-03', amount: 0.5, period: 'pm' },
    { date: '2026-08-04', amount: 1, period: 'full' },
    { date: '2026-08-05', amount: 0.5, period: 'am' },
  ]);
});

test('expandBooking skips weekends and bank holidays entirely', () => {
  const dates = expandBooking(
    booking({ start: '2026-04-03', end: '2026-04-07' }), michael, HOLIDAYS, SETTINGS,
  ).map((d) => d.date);
  assert.deepEqual(dates, ['2026-04-07']); // Fri 3rd and Mon 6th are bank holidays
});

test('part-time staff only lose their own working days', () => {
  const marc = { ...michael, id: 's2', workingDays: [1, 2, 3] }; // Mon–Wed
  assert.equal(bookingDays(booking({ staffId: 's2' }), marc, HOLIDAYS, SETTINGS), 3);
});

test('a reversed range costs nothing rather than throwing', () => {
  assert.equal(days({ start: '2026-08-07', end: '2026-08-03' }), 0);
});

test('validation rejects contradictory half days', () => {
  assert.deepEqual(validateBooking(booking({})), []);
  assert.match(
    validateBooking(booking({ start: '2026-08-03', end: '2026-08-03', startHalf: 'am', endHalf: 'pm' }))[0],
    /morning or an afternoon/,
  );
  assert.match(
    validateBooking(booking({ startHalf: 'am' }))[0],
    /cannot start with a morning/,
  );
  assert.match(
    validateBooking(booking({ endHalf: 'pm' }))[0],
    /cannot end with an afternoon/,
  );
  assert.match(validateBooking(booking({ start: '2026-08-09', end: '2026-08-03' }))[0], /end date is before/);
});

test('a week off over Easter leaves 19 of 23 days', () => {
  const bookings = [booking({ start: '2026-04-06', end: '2026-04-10' })];
  const balance = balanceFor(michael, 2026, bookings, SETTINGS, HOLIDAYS, '2026-01-15');
  assert.equal(balance.allowance, 23);
  assert.equal(balance.used, 4);
  assert.equal(balance.remaining, 19);
  assert.equal(balance.booked, 4, 'still in the future on 15 January');
  assert.equal(balance.taken, 0);
});

test('leave in the past counts as taken rather than booked', () => {
  const bookings = [booking({ start: '2026-04-06', end: '2026-04-10' })];
  const balance = balanceFor(michael, 2026, bookings, SETTINGS, HOLIDAYS, '2026-06-01');
  assert.equal(balance.taken, 4);
  assert.equal(balance.booked, 0);
});

test('sick and TOIL are recorded but do not touch the allowance', () => {
  const bookings = [
    booking({ id: 'b1', typeId: 'sick', start: '2026-02-02', end: '2026-02-06' }),
    booking({ id: 'b2', typeId: 'toil', start: '2026-02-09', end: '2026-02-09' }),
    booking({ id: 'b3', typeId: 'annual', start: '2026-02-16', end: '2026-02-20' }),
  ];
  const balance = balanceFor(michael, 2026, bookings, SETTINGS, HOLIDAYS, '2026-12-01');
  assert.equal(balance.used, 5, 'only the annual leave');
  assert.equal(balance.remaining, 18);
  assert.deepEqual(balance.byType, { sick: 5, toil: 1, annual: 5 });
});

test('only the part of a booking inside the leave year is counted', () => {
  const bookings = [booking({ start: '2026-12-28', end: '2027-01-08' })];
  const balance2026 = balanceFor(michael, 2026, bookings, SETTINGS, HOLIDAYS, '2026-01-01');
  // 28 Dec is a bank holiday, leaving 29, 30, 31 December in 2026.
  assert.equal(balance2026.used, 3);
});

test('unused carry-over lapses once the expiry passes', () => {
  const staff = { ...michael, allowances: { 2026: { entitlement: 23, carriedIn: 3 } } };
  const bookings = [booking({ start: '2026-02-02', end: '2026-02-02' })];

  const beforeExpiry = balanceFor(staff, 2026, bookings, SETTINGS, HOLIDAYS, '2026-02-10');
  assert.equal(beforeExpiry.allowance, 26);
  assert.equal(beforeExpiry.carry.used, 1);
  assert.equal(beforeExpiry.carry.atRisk, 2, 'two carried days still to use before 31 March');
  assert.equal(beforeExpiry.carry.lapsed, 0);
  assert.equal(beforeExpiry.remaining, 25);

  const afterExpiry = balanceFor(staff, 2026, bookings, SETTINGS, HOLIDAYS, '2026-06-01');
  assert.equal(afterExpiry.carry.lapsed, 2);
  assert.equal(afterExpiry.carry.atRisk, 0);
  assert.equal(afterExpiry.remaining, 23, '26 less the day taken less the two lapsed');
});

test('carry-over used in full before expiry loses nothing', () => {
  const staff = { ...michael, allowances: { 2026: { entitlement: 23, carriedIn: 3 } } };
  const bookings = [booking({ start: '2026-02-02', end: '2026-02-04' })];
  const balance = balanceFor(staff, 2026, bookings, SETTINGS, HOLIDAYS, '2026-06-01');
  assert.equal(balance.carry.used, 3);
  assert.equal(balance.carry.lapsed, 0);
  assert.equal(balance.remaining, 23);
});

test('over-booking is flagged rather than silently allowed', () => {
  const bookings = [booking({ start: '2026-01-05', end: '2026-03-31' })];
  const balance = balanceFor(michael, 2026, bookings, SETTINGS, HOLIDAYS, '2026-01-01');
  assert.ok(balance.overBooked);
  assert.ok(balance.remaining < 0);
});

test('carry-over into next year is capped', () => {
  assert.equal(carryOverFor({ remaining: 8 }, SETTINGS), 5);
  assert.equal(carryOverFor({ remaining: 3 }, SETTINGS), 3);
  assert.equal(carryOverFor({ remaining: -2 }, SETTINGS), 0);
});

test('pro-rata entitlement for a mid-year starter', () => {
  const fullYear = proRataEntitlement(michael, 2026, SETTINGS, 23);
  assert.equal(fullYear, 23);

  const julyStarter = { ...michael, startDate: '2026-07-01' };
  assert.equal(proRataEntitlement(julyStarter, 2026, SETTINGS, 23), 11.5);

  const leaver = { ...michael, endDate: '2026-06-30' };
  assert.equal(proRataEntitlement(leaver, 2026, SETTINGS, 23), 11.5);

  const notYetStarted = { ...michael, startDate: '2027-01-01' };
  assert.equal(proRataEntitlement(notYetStarted, 2026, SETTINGS, 23), 0);
});

test('the leave year runs January to December by default', () => {
  assert.deepEqual(leaveYearRange(2026, SETTINGS), { start: '2026-01-01', end: '2026-12-31' });
});

test('an April leave year runs to the end of the following March', () => {
  const april = { ...SETTINGS, leaveYearStart: { month: 4, day: 1 } };
  assert.deepEqual(leaveYearRange(2026, april), { start: '2026-04-01', end: '2027-03-31' });
});

test('clashes report the days two people are off together', () => {
  const adam = { ...michael, id: 's2', name: 'Adam' };
  const bookings = [
    booking({ id: 'b1', staffId: 's1', start: '2026-08-03', end: '2026-08-05' }),
    booking({ id: 'b2', staffId: 's2', start: '2026-08-05', end: '2026-08-07' }),
  ];
  const clashes = findClashes(bookings, [michael, adam], SETTINGS, HOLIDAYS, 2026);
  assert.equal(clashes.length, 1);
  assert.equal(clashes[0].date, '2026-08-05');
  assert.deepEqual(clashes[0].staff.map((s) => s.name).sort(), ['Adam', 'Michael']);
});

test('one person booked twice over the same day is not a clash', () => {
  const bookings = [
    booking({ id: 'b1', start: '2026-08-03', end: '2026-08-05' }),
    booking({ id: 'b2', start: '2026-08-05', end: '2026-08-07' }),
  ];
  assert.deepEqual(findClashes(bookings, [michael], SETTINGS, HOLIDAYS, 2026), []);
});
