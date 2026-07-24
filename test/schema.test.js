import test from 'node:test';
import assert from 'node:assert/strict';

import {
  seedDocument, emptyDocument, normaliseDocument, defaultSettings,
  makeStaff, ensureAllowance, knownYears, newId, SEED_STAFF,
} from '../src/model/schema.js';

test('a seeded document contains the five Arrow staff on 23 days', () => {
  const doc = seedDocument(2026);
  assert.deepEqual(doc.staff.map((s) => s.name), SEED_STAFF);
  for (const person of doc.staff) {
    assert.equal(person.allowances['2026'].entitlement, 23);
    assert.deepEqual(person.workingDays, [1, 2, 3, 4, 5], 'leave runs Mon–Fri for everyone');
  }
  assert.equal(doc.bookings.length, 0);
  assert.equal(doc.settings.companyName, 'Arrow Motor Company');
});

test('ids are unique even when generated in a tight loop', () => {
  const ids = new Set(Array.from({ length: 500 }, () => newId('x')));
  assert.equal(ids.size, 500);
});

test('rubbish input falls back to a usable document', () => {
  assert.equal(normaliseDocument(null).staff.length, 5);
  assert.equal(normaliseDocument('nonsense').staff.length, 5);
  assert.equal(normaliseDocument(42).staff.length, 5);
});

test('an empty but valid document is left empty rather than reseeded', () => {
  const doc = normaliseDocument(emptyDocument());
  assert.equal(doc.staff.length, 0);
});

test('missing fields are filled in from the defaults', () => {
  const doc = normaliseDocument({ staff: [{ name: 'Adam' }], bookings: [] });
  const [adam] = doc.staff;
  assert.equal(adam.name, 'Adam');
  assert.ok(adam.id, 'given an id');
  assert.deepEqual(adam.workingDays, [1, 2, 3, 4, 5]);
  assert.equal(adam.archived, false);
  assert.equal(doc.settings.defaultAllowance, 23);
});

test('bookings whose staff member has gone are dropped', () => {
  const doc = normaliseDocument({
    staff: [{ id: 's1', name: 'Michael' }],
    bookings: [
      { id: 'b1', staffId: 's1', typeId: 'annual', start: '2026-08-03', end: '2026-08-07' },
      { id: 'b2', staffId: 'ghost', typeId: 'annual', start: '2026-08-03', end: '2026-08-07' },
    ],
  });
  assert.deepEqual(doc.bookings.map((b) => b.id), ['b1']);
});

test('an unknown leave type falls back rather than vanishing', () => {
  const doc = normaliseDocument({
    staff: [{ id: 's1', name: 'Michael' }],
    bookings: [{ id: 'b1', staffId: 's1', typeId: 'made-up', start: '2026-08-03', end: '2026-08-03' }],
  });
  assert.equal(doc.bookings[0].typeId, 'annual');
});

test('a reversed booking range is repaired on load', () => {
  const doc = normaliseDocument({
    staff: [{ id: 's1', name: 'Michael' }],
    bookings: [{ id: 'b1', staffId: 's1', typeId: 'annual', start: '2026-08-07', end: '2026-08-03' }],
  });
  assert.equal(doc.bookings[0].end, '2026-08-07');
});

test('half-day flags are restricted to known values', () => {
  const doc = normaliseDocument({
    staff: [{ id: 's1', name: 'Michael' }],
    bookings: [{ id: 'b1', staffId: 's1', typeId: 'annual', start: '2026-08-03', end: '2026-08-03', startHalf: 'evening' }],
  });
  assert.equal(doc.bookings[0].startHalf, 'none');
});

test('at least one leave type always draws down the allowance', () => {
  const doc = normaliseDocument({
    settings: { leaveTypes: [{ id: 'annual', label: 'Annual', deductsAllowance: false }] },
    staff: [],
  });
  assert.equal(doc.settings.leaveTypes[0].deductsAllowance, true);
});

test('an empty leave type list is replaced with the defaults', () => {
  const doc = normaliseDocument({ settings: { leaveTypes: [] }, staff: [] });
  assert.ok(doc.settings.leaveTypes.length >= 4);
});

test('an empty working pattern falls back rather than making leave free', () => {
  const doc = normaliseDocument({ staff: [{ id: 's1', name: 'Michael', workingDays: [] }] });
  assert.deepEqual(doc.staff[0].workingDays, [1, 2, 3, 4, 5]);
});

test('holiday overrides survive a round trip', () => {
  const doc = normaliseDocument({
    settings: { holidayOverrides: { added: [{ date: '2026-07-10', name: 'Shutdown' }], removed: ['2026-05-04'] } },
    staff: [],
  });
  assert.deepEqual(doc.settings.holidayOverrides.added, [{ date: '2026-07-10', name: 'Shutdown' }]);
  assert.deepEqual(doc.settings.holidayOverrides.removed, ['2026-05-04']);
});

test('ensureAllowance creates a year on first use and then returns it', () => {
  const settings = defaultSettings();
  const staff = makeStaff('James', settings, 2026);
  const created = ensureAllowance(staff, 2027, settings);
  assert.equal(created.entitlement, 23);
  created.carriedIn = 4;
  assert.equal(ensureAllowance(staff, 2027, settings).carriedIn, 4, 'not reset on a second call');
});

test('knownYears covers allowances, bookings and the year ahead', () => {
  const doc = seedDocument(2026);
  doc.bookings.push({
    id: 'b1', staffId: doc.staff[0].id, typeId: 'annual',
    start: '2024-12-30', end: '2025-01-03', startHalf: 'none', endHalf: 'none', note: '',
  });
  assert.deepEqual(knownYears(doc, 2026), [2024, 2025, 2026, 2027]);
});
