import test from 'node:test';
import assert from 'node:assert/strict';

import { buildIcs, describeIcs } from '../src/core/ics.js';
import { balancesCsv, bookingsCsv, daysCsv } from '../src/core/csv.js';
import { holidayMap } from '../src/core/holidays.js';

const HOLIDAYS = holidayMap([2026]);

const SETTINGS = {
  defaultAllowance: 23,
  defaultWorkingDays: [1, 2, 3, 4, 5],
  leaveYearStart: { month: 1, day: 1 },
  carryOverCap: 5,
  carryOverExpiry: { month: 3, day: 31 },
  leaveTypes: [
    { id: 'annual', label: 'Annual leave', deductsAllowance: true },
    { id: 'sick', label: 'Sick leave', deductsAllowance: false },
  ],
};

const staff = [
  {
    id: 's1', name: 'Michael', jobTitle: 'Sales', workingDays: [1, 2, 3, 4, 5],
    allowances: { 2026: { entitlement: 23, carriedIn: 0, adjustment: 0, note: '' } },
  },
  {
    id: 's2', name: 'Michael Broad', jobTitle: 'Workshop', workingDays: [1, 2, 3, 4, 5],
    allowances: { 2026: { entitlement: 23, carriedIn: 0, adjustment: 0, note: '' } },
  },
];
const staffById = new Map(staff.map((person) => [person.id, person]));

const bookings = [
  { id: 'b1', staffId: 's1', typeId: 'annual', start: '2026-08-03', end: '2026-08-07', startHalf: 'none', endHalf: 'none', note: 'Cornwall' },
  { id: 'b2', staffId: 's2', typeId: 'annual', start: '2026-09-14', end: '2026-09-14', startHalf: 'am', endHalf: 'none', note: '' },
];

const ics = () => buildIcs(bookings, { staffById, leaveTypes: SETTINGS.leaveTypes, now: new Date('2026-07-01T09:00:00Z') });

test('the calendar has a well-formed envelope', () => {
  const text = ics();
  assert.ok(text.startsWith('BEGIN:VCALENDAR\r\n'));
  assert.ok(text.trimEnd().endsWith('END:VCALENDAR'));
  assert.ok(text.includes('VERSION:2.0'));
  assert.equal((text.match(/BEGIN:VEVENT/g) ?? []).length, 2);
});

test('every line ends with CRLF, as iCalendar requires', () => {
  const text = ics();
  const bareNewlines = text.split('\r\n').join('').includes('\n');
  assert.equal(bareNewlines, false);
});

test('DTEND is exclusive, so a week off ends on the following day', () => {
  const text = ics();
  assert.ok(text.includes('DTSTART;VALUE=DATE:20260803'));
  // The booking ends Friday 7 August, so DTEND is Saturday the 8th.
  assert.ok(text.includes('DTEND;VALUE=DATE:20260808'));
});

test('a single day exports as one day, not zero', () => {
  const text = ics();
  assert.ok(text.includes('DTSTART;VALUE=DATE:20260914'));
  assert.ok(text.includes('DTEND;VALUE=DATE:20260915'));
});

test('half days are flagged in the title', () => {
  assert.ok(ics().includes('Michael Broad — Annual leave (AM)'));
});

test('special characters in notes are escaped', () => {
  const text = buildIcs(
    [{ ...bookings[0], note: 'Cornwall; with a comma, and a\nnewline' }],
    { staffById, leaveTypes: SETTINGS.leaveTypes },
  );
  assert.ok(text.includes('\\;'));
  assert.ok(text.includes('\\,'));
  assert.ok(text.includes('\\n'));
});

test('long lines are folded to 75 octets with a leading space', () => {
  const longNote = 'x'.repeat(300);
  const text = buildIcs([{ ...bookings[0], note: longNote }], { staffById, leaveTypes: SETTINGS.leaveTypes });
  for (const line of text.split('\r\n')) {
    assert.ok(Buffer.byteLength(line, 'utf8') <= 75, `line too long: ${line.slice(0, 40)}…`);
  }
  assert.ok(text.includes('\r\n x'), 'continuation lines start with a space');
});

test('bookings for unknown staff are skipped rather than exported blank', () => {
  const text = buildIcs(
    [{ ...bookings[0], staffId: 'ghost' }],
    { staffById, leaveTypes: SETTINGS.leaveTypes },
  );
  assert.ok(!text.includes('BEGIN:VEVENT'));
});

test('describeIcs summarises what will be exported', () => {
  assert.match(describeIcs(bookings, staffById), /2 bookings for 2 people/);
  assert.equal(describeIcs([], staffById), 'Nothing to export.');
});

test('the balances CSV has a row per person with the right remaining figure', () => {
  const csv = balancesCsv(staff, 2026, bookings, SETTINGS, HOLIDAYS, '2026-01-01');
  // trimEnd, not trim: U+FEFF counts as whitespace, so trim() would strip the BOM
  // and quietly defeat the assertion below.
  const lines = csv.trimEnd().split('\r\n');
  assert.equal(lines.length, 3, 'header plus two people');
  assert.ok(lines[0].startsWith('\ufeffName,Job title'), 'BOM so Excel reads UTF-8');
  assert.ok(lines[1].includes('Michael,Sales,2026,23'));
  assert.ok(lines[1].endsWith(',18,0,0,'), 'five days used leaves 18');
});

test('CSV fields containing commas are quoted', () => {
  const withComma = [{ ...bookings[0], note: 'Cornwall, then home' }];
  const csv = bookingsCsv(withComma, staff, SETTINGS, HOLIDAYS);
  assert.ok(csv.includes('"Cornwall, then home"'));
});

test('the day-by-day CSV lists one row per day actually deducted', () => {
  const csv = daysCsv(bookings, staff, SETTINGS, HOLIDAYS);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 7, 'header, five days for Michael, one half day for Michael Broad');
  assert.ok(lines[1].startsWith('2026-08-03,Michael,Annual leave,1,Full day'));
  assert.ok(lines.at(-1).startsWith('2026-09-14,Michael Broad,Annual leave,0.5,Morning'));
});

test('the day-by-day CSV can be limited to a leave year', () => {
  const spanning = [{
    id: 'b3', staffId: 's1', typeId: 'annual', start: '2026-12-29', end: '2027-01-06',
    startHalf: 'none', endHalf: 'none', note: '',
  }];
  const csv = daysCsv(spanning, staff, SETTINGS, holidayMap([2026, 2027]), {
    yearStart: '2026-01-01', yearEnd: '2026-12-31',
  });
  const lines = csv.trim().split('\r\n');
  assert.deepEqual(lines.slice(1).map((line) => line.split(',')[0]), ['2026-12-29', '2026-12-30', '2026-12-31']);
});
