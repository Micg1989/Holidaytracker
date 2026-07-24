/**
 * Leave screen: the full list of bookings, and the form for adding and editing them.
 *
 * The booking form shows what the dates will actually cost as you type, including which
 * days are free because they are weekends or bank holidays. That live feedback is the
 * point of the screen — it is where "is that week four days or five?" gets answered.
 */

import {
  el, section, table, button, field, select, modal, confirmDialog, readForm, showErrors, pill,
} from './components.js';
import { newId } from '../model/schema.js';
import {
  expandBooking, bookingDays, validateBooking, balanceFor, leaveYearRange,
} from '../core/leave.js';
import { formatDays, formatRange, eachDay, today as todayIso } from '../core/dates.js';
import { update, setView } from './app.js';
import { findLeaveType, leaveTypeSwatch } from './leave-types.js';

const HALF_OPTIONS = [
  { value: 'none', label: 'Full day' },
  { value: 'am', label: 'Morning only' },
  { value: 'pm', label: 'Afternoon only' },
];

/**
 * The booking dialog. Rebuilds a small preview panel on every change so the day cost,
 * and the reason for it, is always visible before saving.
 *
 * Exported so the dashboard's "Book leave" button opens the form directly rather than
 * dropping the user on another screen to press a second button.
 */
export function openBookingDialog(booking, state) {
  const { doc, holidays, year } = state;
  const { settings } = doc;
  const isNew = !booking;
  const people = doc.staff.filter((person) => !person.archived || person.id === booking?.staffId);

  if (!people.length) {
    const handle = modal('No staff yet', el('p', {}, 'Add a staff member before booking leave.'), {
      actions: [button('Close', () => handle.close(), { variant: 'primary' })],
    });
    return;
  }

  const defaults = booking ?? {
    staffId: people[0].id,
    typeId: settings.leaveTypes[0]?.id ?? 'annual',
    start: todayIso(),
    end: todayIso(),
    startHalf: 'none',
    endHalf: 'none',
    note: '',
  };

  const staffSelect = select(
    people.map((person) => ({ value: person.id, label: person.name })),
    defaults.staffId, null, { name: 'staffId' },
  );
  const typeSelect = select(
    settings.leaveTypes.map((type) => ({
      value: type.id,
      label: type.deductsAllowance ? type.label : `${type.label} (does not use allowance)`,
    })),
    defaults.typeId, null, { name: 'typeId' },
  );
  const startInput = el('input', { class: 'input', name: 'start', type: 'date', value: defaults.start });
  const endInput = el('input', { class: 'input', name: 'end', type: 'date', value: defaults.end });
  const startHalfSelect = select(HALF_OPTIONS, defaults.startHalf ?? 'none', null, { name: 'startHalf' });
  const endHalfSelect = select(HALF_OPTIONS, defaults.endHalf ?? 'none', null, { name: 'endHalf' });
  const noteInput = el('textarea', { class: 'input', name: 'note', maxLength: 300 });
  noteInput.value = defaults.note ?? '';

  const preview = el('div', { class: 'cost-preview' });
  const startHalfField = field('First day', startHalfSelect);
  const endHalfField = field('Last day', endHalfSelect);
  const startHalfLabel = startHalfField.querySelector('.field-label');

  const currentDraft = () => {
    const values = readForm(formBody);
    return {
      ...values,
      startHalf: values.startHalf ?? 'none',
      endHalf: values.endHalf ?? 'none',
    };
  };

  function refreshPreview() {
    const draft = currentDraft();
    const person = doc.staff.find((candidate) => candidate.id === draft.staffId);
    const singleDay = draft.start && draft.start === draft.end;

    // A single day can only be a morning or an afternoon, so the second control is
    // meaningless there — hide it rather than let someone build a contradiction.
    endHalfField.style.display = singleDay ? 'none' : '';
    startHalfLabel.textContent = singleDay ? 'Part of day' : 'First day';

    const errors = validateBooking(draft);
    if (errors.length) {
      preview.className = 'cost-preview';
      preview.replaceChildren(el('span', { class: 'muted' }, errors[0]));
      return;
    }

    const expanded = expandBooking(draft, person, holidays, settings);
    const cost = expanded.reduce((total, day) => total + day.amount, 0);
    const type = findLeaveType(settings, draft.typeId);

    // Name any bank holidays inside the range, so a shorter-than-expected cost explains itself.
    const counted = new Set(expanded.map((day) => day.date));
    const freeDays = eachDay(draft.start, draft.end)
      .filter((date) => !counted.has(date))
      .map((date) => holidays.get(date))
      .filter(Boolean);

    // The balance excludes this booking, so editing an existing one does not count it twice.
    const others = doc.bookings.filter((candidate) => candidate.id !== booking?.id);
    const balance = person
      ? balanceFor(person, Number(draft.start.slice(0, 4)), others, settings, holidays, state.today)
      : null;

    preview.replaceChildren(
      el('div', {},
        el('span', { class: 'cost-value' }, formatDays(cost)),
        ` ${cost === 1 ? 'day' : 'days'}`,
        type && !type.deductsAllowance
          ? el('span', { class: 'muted' }, ` of ${type.label.toLowerCase()} — does not use the annual allowance`)
          : null),
      freeDays.length
        ? el('div', { class: 'small muted', style: { marginTop: '0.25rem' } },
          `Not deducted: ${[...new Set(freeDays)].join(', ')}.`)
        : null,
      balance && type?.deductsAllowance
        ? el('div', { class: 'small muted', style: { marginTop: '0.25rem' } },
          `${person.name} would have ${formatDays(balance.remaining - cost)} of `
          + `${formatDays(balance.allowance)} days left.`)
        : null,
    );
  }

  const formBody = el(
    'div', {},
    el('div', { class: 'field-row' },
      field('Staff member', staffSelect),
      field('Leave type', typeSelect)),
    el('div', { class: 'field-row' },
      field('From', startInput),
      field('To', endInput)),
    el('div', { class: 'field-row' }, startHalfField, endHalfField),
    field('Note', noteInput),
  );

  for (const control of [staffSelect, typeSelect, startInput, endInput, startHalfSelect, endHalfSelect]) {
    control.addEventListener('change', refreshPreview);
    control.addEventListener('input', refreshPreview);
  }

  // Keep the end date from silently sitting behind the start date.
  startInput.addEventListener('change', () => {
    if (endInput.value && endInput.value < startInput.value) endInput.value = startInput.value;
    refreshPreview();
  });

  const body = el('div', {}, preview, formBody);
  refreshPreview();

  const submit = () => {
    const draft = currentDraft();
    const errors = validateBooking(draft);
    const person = doc.staff.find((candidate) => candidate.id === draft.staffId);
    if (person && !errors.length && bookingDays(draft, person, holidays, settings) === 0) {
      errors.push('That range costs no days — it is entirely weekends or bank holidays.');
    }
    if (showErrors(formBody, errors)) return;

    update((doc) => {
      const record = {
        id: booking?.id ?? newId('bk'),
        staffId: draft.staffId,
        typeId: draft.typeId,
        start: draft.start,
        end: draft.end,
        startHalf: draft.startHalf,
        endHalf: draft.start === draft.end ? 'none' : draft.endHalf,
        note: (draft.note ?? '').trim(),
      };
      if (booking) {
        const index = doc.bookings.findIndex((candidate) => candidate.id === booking.id);
        doc.bookings[index] = record;
      } else {
        doc.bookings.push(record);
      }
    }, { message: isNew ? 'Leave booked.' : 'Booking updated.' });

    handle.close();
  };

  const handle = modal(isNew ? 'Book leave' : 'Edit booking', body, {
    actions: [
      button('Cancel', () => handle.close(), { variant: 'ghost' }),
      button(isNew ? 'Book' : 'Save', submit, { variant: 'primary' }),
    ],
  });
}

export function renderBookings(state) {
  const { doc, year, holidays, filters, today } = state;
  const { settings } = doc;
  const { start: yearStart, end: yearEnd } = leaveYearRange(year, settings);
  const byId = new Map(doc.staff.map((person) => [person.id, person]));

  const rows = doc.bookings
    .filter((booking) => booking.end >= yearStart && booking.start <= yearEnd)
    .filter((booking) => !filters.staffId || booking.staffId === filters.staffId)
    .filter((booking) => !filters.typeId || booking.typeId === filters.typeId)
    .filter((booking) => {
      if (!filters.search) return true;
      const person = byId.get(booking.staffId);
      const haystack = `${person?.name ?? ''} ${booking.note ?? ''}`.toLowerCase();
      return haystack.includes(filters.search.toLowerCase());
    })
    .map((booking) => {
      const person = byId.get(booking.staffId);
      return {
        booking,
        person,
        days: bookingDays(booking, person, holidays, settings),
        past: booking.end < today,
      };
    })
    .sort((a, b) => (a.booking.start < b.booking.start ? 1 : -1));

  const totalDays = rows
    .filter((row) => findLeaveType(settings, row.booking.typeId)?.deductsAllowance)
    .reduce((sum, row) => sum + row.days, 0);

  const searchInput = el('input', {
    class: 'input', type: 'search', value: filters.search, placeholder: 'Name or note',
  });
  searchInput.addEventListener('input', () => {
    setView({ filters: { ...filters, search: searchInput.value } });
    // Re-rendering replaces the node, so restore focus and caret position.
    const restored = document.querySelector('.filters input[type="search"]');
    if (restored) {
      restored.focus();
      restored.setSelectionRange(restored.value.length, restored.value.length);
    }
  });

  return el(
    'div', {},
    section(
      `Leave in ${year}`,
      [button('Book leave', () => openBookingDialog(null, state), { variant: 'primary' })],

      el(
        'div', { class: 'filters' },
        field('Staff member', select(
          [{ value: '', label: 'Everyone' }, ...doc.staff.map((p) => ({ value: p.id, label: p.name }))],
          filters.staffId,
          (value) => setView({ filters: { ...filters, staffId: value } }),
        )),
        field('Type', select(
          [{ value: '', label: 'All types' }, ...settings.leaveTypes.map((t) => ({ value: t.id, label: t.label }))],
          filters.typeId,
          (value) => setView({ filters: { ...filters, typeId: value } }),
        )),
        field('Search', searchInput),
        (filters.staffId || filters.typeId || filters.search)
          && el('div', { class: 'field' }, el('label', { class: 'field-label' }, ' '),
            button('Clear', () => setView({ filters: { staffId: '', typeId: '', search: '' } }))),
      ),

      el('p', { class: 'panel-note' },
        `${rows.length} ${rows.length === 1 ? 'booking' : 'bookings'}`,
        totalDays > 0 ? `, ${formatDays(totalDays)} days against allowances.` : '.'),

      table(
        [
          {
            header: 'Who',
            cell: (row) => el('span', { class: 'strong' }, row.person?.name ?? '—'),
          },
          { header: 'Type', cell: (row) => leaveTypeSwatch(settings, row.booking.typeId) },
          {
            header: 'Dates',
            cell: (row) => el(
              'div', {},
              el('div', { class: 'nowrap' }, formatRange(row.booking.start, row.booking.end)),
              (row.booking.startHalf !== 'none' || row.booking.endHalf !== 'none')
                && el('div', { class: 'small muted' },
                  row.booking.start === row.booking.end
                    ? (row.booking.startHalf === 'am' ? 'Morning only' : 'Afternoon only')
                    : [
                      row.booking.startHalf !== 'none' && 'starts midday',
                      row.booking.endHalf !== 'none' && 'ends midday',
                    ].filter(Boolean).join(', ')),
            ),
          },
          { header: 'Days', align: 'right', cell: (row) => el('span', { class: 'num strong' }, formatDays(row.days)) },
          {
            header: 'Status',
            cell: (row) => (row.past ? pill('Taken', 'neutral') : pill('Booked', 'ok')),
          },
          {
            header: 'Note',
            cell: (row) => (row.booking.note
              ? el('span', { class: 'small muted' }, row.booking.note)
              : el('span', { class: 'faint' }, '—')),
          },
          {
            header: '',
            align: 'right',
            cell: (row) => el(
              'div', { class: 'row-actions' },
              button('Edit', () => openBookingDialog(row.booking, state), { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
              button('Delete', async () => {
                const ok = await confirmDialog(
                  'Delete this booking?',
                  `${row.person?.name ?? 'This person'}, ${formatRange(row.booking.start, row.booking.end)} `
                  + `(${formatDays(row.days)} days). This cannot be undone.`,
                  { confirmLabel: 'Delete', danger: true },
                );
                if (!ok) return;
                update((doc) => {
                  doc.bookings = doc.bookings.filter((candidate) => candidate.id !== row.booking.id);
                }, { message: 'Booking deleted.', tone: 'warn' });
              }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
            ),
          },
        ],
        rows,
        {
          rowKey: (row) => row.booking.id,
          empty: doc.bookings.length
            ? 'No bookings match these filters.'
            : `No leave booked for ${year} yet.`,
        },
      ),
    ),
  );
}
