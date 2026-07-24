import test from 'node:test';
import assert from 'node:assert/strict';

import { easterSunday, statutoryHolidays, holidaysForYear, holidayMap } from '../src/core/holidays.js';

const datesFor = (year) => statutoryHolidays(year).map((h) => h.date);
const named = (year, date) => statutoryHolidays(year).find((h) => h.date === date)?.name;

test('Easter Sunday matches known dates', () => {
  assert.equal(easterSunday(2024), '2024-03-31');
  assert.equal(easterSunday(2025), '2025-04-20');
  assert.equal(easterSunday(2026), '2026-04-05');
  assert.equal(easterSunday(2027), '2027-03-28');
  assert.equal(easterSunday(2038), '2038-04-25'); // latest possible date
  assert.equal(easterSunday(2008), '2008-03-23'); // very early Easter
});

test('a normal year has the eight England & Wales bank holidays', () => {
  assert.deepEqual(datesFor(2026), [
    '2026-01-01', // New Year's Day, a Thursday
    '2026-04-03', // Good Friday
    '2026-04-06', // Easter Monday
    '2026-05-04', // Early May
    '2026-05-25', // Spring
    '2026-08-31', // Summer
    '2026-12-25', // Christmas Day, a Friday
    '2026-12-28', // Boxing Day falls on Saturday, so moves to Monday
  ]);
});

test('Christmas 2021 fell on a Saturday and both days were substituted', () => {
  const dates = datesFor(2021);
  assert.ok(dates.includes('2021-12-27'));
  assert.ok(dates.includes('2021-12-28'));
  assert.ok(!dates.includes('2021-12-25'));
  assert.ok(!dates.includes('2021-12-26'));
  assert.equal(named(2021, '2021-12-27'), 'Christmas Day (substitute day)');
  assert.equal(named(2021, '2021-12-28'), 'Boxing Day (substitute day)');
});

test('Boxing Day 2022 keeps its Monday while Christmas moves past it', () => {
  // 25 Dec 2022 was a Sunday, 26 Dec a Monday. Boxing Day was already on a working day,
  // so it stayed put and Christmas Day was observed on the Tuesday.
  assert.equal(named(2022, '2022-12-26'), 'Boxing Day');
  assert.equal(named(2022, '2022-12-27'), 'Christmas Day (substitute day)');
});

test("New Year's Day 2022 fell on a Saturday and moved to the Monday", () => {
  assert.equal(named(2022, '2022-01-03'), "New Year's Day (substitute day)");
  assert.ok(!datesFor(2022).includes('2022-01-01'));
});

test("New Year's Day 2023 fell on a Sunday and moved to the Monday", () => {
  assert.equal(named(2023, '2023-01-02'), "New Year's Day (substitute day)");
});

test('one-off royal holidays are included', () => {
  const dates2022 = datesFor(2022);
  assert.ok(dates2022.includes('2022-06-02'), 'spring bank holiday moved for the Jubilee');
  assert.ok(dates2022.includes('2022-06-03'), 'Platinum Jubilee');
  assert.ok(dates2022.includes('2022-09-19'), 'state funeral');
  assert.ok(!dates2022.includes('2022-05-30'), 'the usual spring date was vacated');
  assert.ok(datesFor(2023).includes('2023-05-08'), 'Coronation');
});

test('May holidays land on the right Mondays', () => {
  assert.equal(named(2025, '2025-05-05'), 'Early May bank holiday');
  assert.equal(named(2025, '2025-05-26'), 'Spring bank holiday');
  assert.equal(named(2025, '2025-08-25'), 'Summer bank holiday');
});

test('overrides can remove a holiday and add a company one', () => {
  const holidays = holidaysForYear(2026, {
    removed: ['2026-05-04'],
    added: [{ date: '2026-07-10', name: 'Company shutdown' }],
  });
  const dates = holidays.map((h) => h.date);
  assert.ok(!dates.includes('2026-05-04'));
  assert.ok(dates.includes('2026-07-10'));
  assert.ok(holidays.find((h) => h.date === '2026-07-10').custom);
});

test('added holidays outside the year are ignored', () => {
  const dates = holidaysForYear(2026, { added: [{ date: '2027-07-10', name: 'Next year' }] })
    .map((h) => h.date);
  assert.ok(!dates.includes('2027-07-10'));
});

test('holidayMap spans multiple years', () => {
  const map = holidayMap([2025, 2026]);
  assert.equal(map.get('2025-12-25'), 'Christmas Day');
  assert.equal(map.get('2026-01-01'), "New Year's Day");
  assert.equal(map.get('2026-06-15'), undefined);
});
