/**
 * Staff screen: who is tracked, what they are entitled to, and the year-end rollover.
 */

import {
  el, section, table, button, field, modal, confirmDialog, readForm, showErrors, pill,
} from './components.js';
import { makeStaff, ensureAllowance, newId } from '../model/schema.js';
import { balanceFor, proRataEntitlement, carryOverFor, workingDaysFor } from '../core/leave.js';
import { WEEKDAYS, formatDays, formatShort } from '../core/dates.js';
import { update, state } from './app.js';

function workingDaysLabel(person, settings) {
  const days = workingDaysFor(person, settings);
  const standard = [1, 2, 3, 4, 5];
  const isStandard = days.length === 5 && standard.every((d) => days.includes(d));
  if (isStandard) return 'Mon–Fri';
  return WEEKDAYS.filter((day) => days.includes(day.index)).map((day) => day.short).join(', ');
}

/** The add/edit form. `person` is null when adding. */
function staffForm(person, year) {
  const { settings } = state.doc;
  const isNew = !person;
  const draft = person ?? makeStaff('', settings, year);
  const allowance = draft.allowances[String(year)] ?? {
    entitlement: settings.defaultAllowance, carriedIn: 0, adjustment: 0, note: '',
  };
  const selectedDays = new Set(workingDaysFor(draft, settings));

  const nameInput = el('input', { class: 'input', name: 'name', value: draft.name, required: true, maxLength: 80 });

  const dayChecks = WEEKDAYS.map((day) => el(
    'label', { class: 'checkbox-label' },
    el('input', {
      type: 'checkbox',
      name: 'workingDays',
      value: String(day.index),
      checked: selectedDays.has(day.index),
      'data-group': 'workingDays',
    }),
    day.short,
  ));

  const entitlementInput = el('input', {
    class: 'input', name: 'entitlement', type: 'number', step: '0.5', min: '0', max: '365',
    value: String(allowance.entitlement),
  });

  const startDateInput = el('input', { class: 'input', name: 'startDate', type: 'date', value: draft.startDate });
  const endDateInput = el('input', { class: 'input', name: 'endDate', type: 'date', value: draft.endDate });

  const proRataButton = button('Suggest pro-rata', () => {
    const candidate = {
      ...draft,
      startDate: startDateInput.value,
      endDate: endDateInput.value,
      workingDays: [...form.querySelectorAll('[name="workingDays"]:checked')].map((box) => Number(box.value)),
    };
    const suggested = proRataEntitlement(candidate, year, settings, settings.defaultAllowance);
    entitlementInput.value = String(suggested);
  }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' });

  const form = el(
    'div', {},
    field('Name', nameInput),
    el('div', { class: 'field-row' },
      field('Job title', el('input', { class: 'input', name: 'jobTitle', value: draft.jobTitle, maxLength: 80 })),
      field('Email', el('input', { class: 'input', name: 'email', type: 'email', value: draft.email, maxLength: 120 }))),

    el('div', { class: 'field' },
      el('label', { class: 'field-label' }, 'Working days'),
      el('div', { class: 'checkbox-row' }, dayChecks),
      el('p', { class: 'field-hint' },
        'Days annual leave is deducted for. Leave this as Mon–Fri even for staff who work '
        + 'the occasional Saturday, since those Saturdays are overtime rather than leave.')),

    el('div', { class: 'field-row' },
      field('Start date', startDateInput, 'Only needed for someone who joined part-way through a year.'),
      field('Leaving date', endDateInput, 'Leave blank for current staff.')),

    el('hr', { style: { border: 0, borderTop: '1px solid var(--border)', margin: '1rem 0' } }),
    el('h3', { class: 'field-label' }, `Allowance for ${year}`),

    el('div', { class: 'field-row' },
      field('Entitlement (days)', entitlementInput, null),
      field('Carried in', el('input', {
        class: 'input', name: 'carriedIn', type: 'number', step: '0.5', min: '0',
        value: String(allowance.carriedIn),
      }), 'Days brought forward from last year.'),
      field('Adjustment', el('input', {
        class: 'input', name: 'adjustment', type: 'number', step: '0.5',
        value: String(allowance.adjustment),
      }), 'Any extra or deducted days, e.g. long-service.')),

    el('div', { style: { marginTop: '-0.5rem', marginBottom: '0.85rem' } }, proRataButton),

    field('Note', el('textarea', { class: 'input', name: 'note', maxLength: 300 }, allowance.note)),
  );

  // textarea value has to be set as a property, not as a child, to survive re-render.
  form.querySelector('[name="note"]').value = allowance.note ?? '';

  return { form, draft, isNew };
}

function openStaffDialog(person, year) {
  const { form, draft, isNew } = staffForm(person, year);

  const submit = () => {
    const values = readForm(form);
    const errors = [];
    if (!values.name?.trim()) errors.push('Enter a name.');
    const workingDays = (values.workingDays ?? []).map(Number);
    if (!workingDays.length) errors.push('Choose at least one working day.');
    if (values.startDate && values.endDate && values.endDate < values.startDate) {
      errors.push('The leaving date is before the start date.');
    }
    if (showErrors(form, errors)) return;

    update((doc) => {
      const target = isNew
        ? (doc.staff[doc.staff.push({ ...draft, id: newId('staff'), allowances: {} }) - 1])
        : doc.staff.find((candidate) => candidate.id === person.id);

      target.name = values.name.trim();
      target.jobTitle = values.jobTitle.trim();
      target.email = values.email.trim();
      target.workingDays = workingDays.sort();
      target.startDate = values.startDate;
      target.endDate = values.endDate;

      const record = ensureAllowance(target, year, doc.settings);
      record.entitlement = Number(values.entitlement) || 0;
      record.carriedIn = Number(values.carriedIn) || 0;
      record.adjustment = Number(values.adjustment) || 0;
      record.note = values.note.trim();
    }, { message: isNew ? `${values.name.trim()} added.` : 'Staff details saved.' });

    handle.close();
  };

  const handle = modal(isNew ? 'Add staff member' : `Edit ${person.name}`, form, {
    actions: [
      button('Cancel', () => handle.close(), { variant: 'ghost' }),
      button(isNew ? 'Add' : 'Save', submit, { variant: 'primary' }),
    ],
  });
}

/**
 * Year-end rollover. Creates next year's allowance for everyone, carrying forward what
 * is left up to the cap, and shows exactly what it will do before committing.
 */
function openRolloverDialog(state) {
  const { doc, year, holidays, today } = state;
  const nextYear = year + 1;
  const active = doc.staff.filter((person) => !person.archived);

  const rows = active.map((person) => {
    const balance = balanceFor(person, year, doc.bookings, doc.settings, holidays, today);
    const existing = person.allowances[String(nextYear)];
    return {
      person,
      remaining: balance.remaining,
      carry: carryOverFor(balance, doc.settings),
      existing,
    };
  });

  const body = el(
    'div', {},
    el('p', {},
      `This sets up ${nextYear} for everyone: a ${formatDays(doc.settings.defaultAllowance)}-day entitlement, `
      + `plus whatever they have left from ${year} up to the ${formatDays(doc.settings.carryOverCap)}-day carry-over cap.`),
    table(
      [
        { header: 'Name', cell: (row) => row.person.name },
        { header: `Left in ${year}`, align: 'right', cell: (row) => el('span', { class: 'num' }, formatDays(row.remaining)) },
        { header: `Carries into ${nextYear}`, align: 'right', cell: (row) => el('span', { class: 'num strong' }, formatDays(row.carry)) },
        {
          header: '',
          cell: (row) => (row.existing
            ? pill('will be overwritten', 'warn')
            : el('span', { class: 'faint small' }, 'new')),
        },
      ],
      rows,
      { empty: 'No active staff to roll over.' },
    ),
  );

  const handle = modal(`Roll over into ${nextYear}`, body, {
    wide: true,
    actions: [
      button('Cancel', () => handle.close(), { variant: 'ghost' }),
      button(`Set up ${nextYear}`, () => {
        update((doc) => {
          for (const row of rows) {
            const target = doc.staff.find((candidate) => candidate.id === row.person.id);
            const record = ensureAllowance(target, nextYear, doc.settings);
            record.entitlement = doc.settings.defaultAllowance;
            record.carriedIn = row.carry;
          }
        }, { message: `${nextYear} set up for ${rows.length} staff.` });
        handle.close();
      }, { variant: 'primary' }),
    ],
  });
}

export function renderStaff(state) {
  const { doc, year, holidays, today } = state;
  const { settings } = doc;

  const active = doc.staff.filter((person) => !person.archived);
  const archived = doc.staff.filter((person) => person.archived);

  const columns = [
    {
      header: 'Name',
      cell: (person) => el(
        'div', {},
        el('div', { class: 'strong' }, person.name),
        person.jobTitle && el('div', { class: 'small muted' }, person.jobTitle),
      ),
    },
    { header: 'Working days', cell: (person) => el('span', { class: 'nowrap' }, workingDaysLabel(person, settings)) },
    {
      header: `${year} entitlement`,
      align: 'right',
      cell: (person) => {
        const record = person.allowances[String(year)];
        return record
          ? el('span', { class: 'num' }, formatDays(record.entitlement))
          : el('span', { class: 'faint', title: `No allowance set for ${year}; the default is used.` },
            formatDays(settings.defaultAllowance), ' *');
      },
    },
    {
      header: 'Remaining',
      align: 'right',
      cell: (person) => {
        const balance = balanceFor(person, year, doc.bookings, settings, holidays, today);
        return el('span', { class: `num strong${balance.overBooked ? ' ' : ''}` }, formatDays(balance.remaining));
      },
    },
    {
      header: 'Dates',
      cell: (person) => {
        if (!person.startDate && !person.endDate) return el('span', { class: 'faint' }, '—');
        const parts = [];
        if (person.startDate) parts.push(`from ${formatShort(person.startDate)}`);
        if (person.endDate) parts.push(`until ${formatShort(person.endDate)}`);
        return el('span', { class: 'small muted nowrap' }, parts.join(', '));
      },
    },
    {
      header: '',
      align: 'right',
      cell: (person) => el(
        'div', { class: 'row-actions' },
        button('Edit', () => openStaffDialog(person, year), { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
        button(person.archived ? 'Restore' : 'Archive', async () => {
          if (!person.archived) {
            const ok = await confirmDialog(
              `Archive ${person.name}?`,
              'They will be hidden from the dashboard and wallchart, but their leave history is kept. '
              + 'You can restore them at any time.',
              { confirmLabel: 'Archive' },
            );
            if (!ok) return;
          }
          update((doc) => {
            const target = doc.staff.find((candidate) => candidate.id === person.id);
            target.archived = !target.archived;
          }, { message: person.archived ? `${person.name} restored.` : `${person.name} archived.` });
        }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
        button('Delete', async () => {
          const count = doc.bookings.filter((booking) => booking.staffId === person.id).length;
          const ok = await confirmDialog(
            `Delete ${person.name}?`,
            count
              ? `This also deletes their ${count} leave ${count === 1 ? 'booking' : 'bookings'}. `
                + 'Archiving keeps the history instead. This cannot be undone.'
              : 'This cannot be undone.',
            { confirmLabel: 'Delete', danger: true },
          );
          if (!ok) return;
          update((doc) => {
            doc.staff = doc.staff.filter((candidate) => candidate.id !== person.id);
            doc.bookings = doc.bookings.filter((booking) => booking.staffId !== person.id);
          }, { message: `${person.name} deleted.`, tone: 'warn' });
        }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
      ),
    },
  ];

  return el(
    'div', {},
    section(
      'Staff',
      [
        button(`Roll over into ${year + 1}`, () => openRolloverDialog(state)),
        button('Add staff member', () => openStaffDialog(null, year), { variant: 'primary' }),
      ],
      el('p', { class: 'panel-note' },
        'Everyone is on Mon–Fri for leave purposes. Saturdays worked are overtime and are '
        + 'not tracked here.'),
      table(columns, active, { rowKey: (person) => person.id, empty: 'No staff yet.' }),
      active.some((person) => !person.allowances[String(year)])
        && el('p', { class: 'small muted', style: { marginTop: '0.6rem' } },
          `* No allowance has been set for ${year} yet, so the ${formatDays(settings.defaultAllowance)}-day `
          + 'default is being used. Edit the person, or use the rollover button, to fix it in place.'),
    ),

    archived.length > 0 && section(
      `Archived (${archived.length})`,
      null,
      table(columns, archived, { rowKey: (person) => person.id }),
    ),
  );
}
