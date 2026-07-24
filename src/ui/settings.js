/**
 * Settings: company policy, leave types, bank holiday overrides, and — most importantly
 * — backup. The data lives only in this browser, so export/import is the safety net and
 * is given top billing rather than being buried at the bottom.
 */

import {
  el, section, button, field, select, modal, confirmDialog, readForm, showErrors, table, toast,
} from './components.js';
import { exportJson, importJson, downloadText, backupFilename } from '../model/storage.js';
import { seedDocument, activeStaff } from '../model/schema.js';
import { holidaysForYear } from '../core/holidays.js';
import { buildIcs, describeIcs } from '../core/ics.js';
import { balancesCsv, bookingsCsv, daysCsv } from '../core/csv.js';
import { leaveYearRange } from '../core/leave.js';
import { MONTH_NAMES, formatShort, isIsoDate } from '../core/dates.js';
import { update } from './app.js';

/* ------------------------------------------------------------------ policy -------- */

function policyPanel(state) {
  const { settings } = state.doc;

  const form = el(
    'div', {},
    el('div', { class: 'field-row' },
      field('Company name', el('input', { class: 'input', name: 'companyName', value: settings.companyName, maxLength: 80 })),
      field('Location', el('input', { class: 'input', name: 'companyLocation', value: settings.companyLocation, maxLength: 120 }))),

    el('div', { class: 'field-row' },
      field(
        'Default allowance (days)',
        el('input', {
          class: 'input', name: 'defaultAllowance', type: 'number', step: '0.5', min: '0', max: '365',
          value: String(settings.defaultAllowance),
        }),
        'Used for new staff and new leave years. Bank holidays are on top of this.',
      ),
      field(
        'Leave year starts',
        select(
          MONTH_NAMES.map((name, index) => ({ value: String(index + 1), label: name })),
          String(settings.leaveYearStart.month),
          null,
          { name: 'leaveYearStartMonth' },
        ),
        'Currently January, so the leave year matches the calendar year.',
      )),

    el('div', { class: 'field-row' },
      field(
        'Carry-over cap (days)',
        el('input', {
          class: 'input', name: 'carryOverCap', type: 'number', step: '0.5', min: '0', max: '365',
          value: String(settings.carryOverCap),
        }),
        'The most anyone can bring into the next year.',
      ),
      field(
        'Carried days expire',
        select(
          [
            { value: '', label: 'Never expire' },
            ...MONTH_NAMES.map((name, index) => ({ value: String(index + 1), label: `End of ${name}` })),
          ],
          settings.carryOverExpiry ? String(settings.carryOverExpiry.month) : '',
          null,
          { name: 'carryOverExpiryMonth' },
        ),
        'Carried days are used before this year’s, and anything left lapses on this date.',
      )),
  );

  const save = () => {
    const values = readForm(form);
    const errors = [];
    const allowance = Number(values.defaultAllowance);
    const cap = Number(values.carryOverCap);
    if (!Number.isFinite(allowance) || allowance < 0) errors.push('Default allowance must be a number of days.');
    if (!Number.isFinite(cap) || cap < 0) errors.push('Carry-over cap must be a number of days.');
    if (!values.companyName.trim()) errors.push('Enter a company name.');
    if (showErrors(form, errors)) return;

    update((doc) => {
      doc.settings.companyName = values.companyName.trim();
      doc.settings.companyLocation = values.companyLocation.trim();
      doc.settings.defaultAllowance = allowance;
      doc.settings.carryOverCap = cap;
      doc.settings.leaveYearStart = { month: Number(values.leaveYearStartMonth), day: 1 };

      if (!values.carryOverExpiryMonth) {
        doc.settings.carryOverExpiry = null;
      } else {
        const month = Number(values.carryOverExpiryMonth);
        // "End of March" means the last day of March, whatever length it is.
        doc.settings.carryOverExpiry = { month, day: new Date(Date.UTC(2001, month, 0)).getUTCDate() };
      }
    }, { message: 'Policy saved.' });
  };

  return section('Company policy', [button('Save policy', save, { variant: 'primary' })], form);
}

/* ------------------------------------------------------------- leave types -------- */

function leaveTypesPanel(state) {
  const { settings } = state.doc;

  const openTypeDialog = (type) => {
    const isNew = !type;
    const colours = [
      { value: '--leave-annual', label: 'Blue' },
      { value: '--leave-sick', label: 'Amber' },
      { value: '--leave-unpaid', label: 'Grey' },
      { value: '--leave-toil', label: 'Teal' },
      { value: '--leave-other', label: 'Purple' },
    ];

    const form = el(
      'div', {},
      field('Name', el('input', { class: 'input', name: 'label', value: type?.label ?? '', maxLength: 40 })),
      field('Colour', select(colours, type?.colour ?? '--leave-other', null, { name: 'colour' })),
      el('div', { class: 'field' },
        el('label', { class: 'checkbox-label' },
          el('input', { type: 'checkbox', name: 'deductsAllowance', checked: type?.deductsAllowance ?? false }),
          'Deducts from the annual leave allowance'),
        el('p', { class: 'field-hint' },
          'Leave this off for sick leave, unpaid leave and TOIL so they are recorded '
          + 'without eating into the 23 days.')),
    );

    const submit = () => {
      const values = readForm(form);
      if (showErrors(form, values.label.trim() ? [] : ['Enter a name for the leave type.'])) return;

      update((doc) => {
        if (isNew) {
          const id = values.label.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
            || `type-${doc.settings.leaveTypes.length + 1}`;
          const unique = doc.settings.leaveTypes.some((candidate) => candidate.id === id) ? `${id}-2` : id;
          doc.settings.leaveTypes.push({
            id: unique,
            label: values.label.trim(),
            colour: values.colour,
            deductsAllowance: values.deductsAllowance,
          });
        } else {
          const target = doc.settings.leaveTypes.find((candidate) => candidate.id === type.id);
          target.label = values.label.trim();
          target.colour = values.colour;
          target.deductsAllowance = values.deductsAllowance;
        }
      }, { message: isNew ? 'Leave type added.' : 'Leave type saved.' });

      handle.close();
    };

    const handle = modal(isNew ? 'Add leave type' : `Edit ${type.label}`, form, {
      actions: [
        button('Cancel', () => handle.close(), { variant: 'ghost' }),
        button(isNew ? 'Add' : 'Save', submit, { variant: 'primary' }),
      ],
    });
  };

  return section(
    'Leave types',
    [button('Add type', () => openTypeDialog(null), { variant: 'primary' })],
    table(
      [
        {
          header: 'Type',
          cell: (type) => el('span', {},
            el('span', { class: 'swatch', style: { background: `var(${type.colour})` } }), type.label),
        },
        {
          header: 'Uses allowance',
          cell: (type) => (type.deductsAllowance
            ? el('span', { class: 'strong' }, 'Yes')
            : el('span', { class: 'muted' }, 'No')),
        },
        {
          header: 'In use',
          align: 'right',
          cell: (type) => {
            const count = state.doc.bookings.filter((booking) => booking.typeId === type.id).length;
            return el('span', { class: count ? 'num' : 'num faint' }, String(count));
          },
        },
        {
          header: '',
          align: 'right',
          cell: (type) => el(
            'div', { class: 'row-actions' },
            button('Edit', () => openTypeDialog(type), { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
            button('Delete', async () => {
              const count = state.doc.bookings.filter((booking) => booking.typeId === type.id).length;
              if (state.doc.settings.leaveTypes.length === 1) {
                toast('There has to be at least one leave type.', 'warn');
                return;
              }
              const ok = await confirmDialog(
                `Delete "${type.label}"?`,
                count
                  ? `${count} ${count === 1 ? 'booking uses' : 'bookings use'} this type and will be `
                    + `moved to "${state.doc.settings.leaveTypes.find((t) => t.id !== type.id).label}".`
                  : 'This cannot be undone.',
                { confirmLabel: 'Delete', danger: true },
              );
              if (!ok) return;
              update((doc) => {
                const fallback = doc.settings.leaveTypes.find((candidate) => candidate.id !== type.id).id;
                doc.settings.leaveTypes = doc.settings.leaveTypes.filter((candidate) => candidate.id !== type.id);
                for (const booking of doc.bookings) {
                  if (booking.typeId === type.id) booking.typeId = fallback;
                }
              }, { message: 'Leave type deleted.', tone: 'warn' });
            }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
          ),
        },
      ],
      settings.leaveTypes,
      { rowKey: (type) => type.id },
    ),
  );
}

/* ---------------------------------------------------------- bank holidays -------- */

function holidaysPanel(state) {
  const { doc, year } = state;
  const { settings } = doc;
  const holidays = holidaysForYear(year, settings.holidayOverrides);
  const removed = settings.holidayOverrides.removed.filter((date) => date.startsWith(String(year)));

  const openAddDialog = () => {
    const form = el(
      'div', {},
      field('Date', el('input', { class: 'input', name: 'date', type: 'date', value: `${year}-01-01` })),
      field('Name', el('input', { class: 'input', name: 'name', value: '', maxLength: 60 }),
        'For example a company shutdown day, or a one-off holiday like a coronation.'),
    );

    const submit = () => {
      const values = readForm(form);
      const errors = [];
      if (!isIsoDate(values.date)) errors.push('Choose a date.');
      if (!values.name.trim()) errors.push('Enter a name.');
      if (showErrors(form, errors)) return;

      update((doc) => {
        doc.settings.holidayOverrides.removed = doc.settings.holidayOverrides.removed
          .filter((date) => date !== values.date);
        doc.settings.holidayOverrides.added.push({ date: values.date, name: values.name.trim() });
      }, { message: 'Holiday added. It will no longer be deducted from anyone’s allowance.' });

      handle.close();
    };

    const handle = modal('Add a holiday', form, {
      actions: [
        button('Cancel', () => handle.close(), { variant: 'ghost' }),
        button('Add', submit, { variant: 'primary' }),
      ],
    });
  };

  return section(
    `Bank holidays in ${year}`,
    [button('Add a holiday', openAddDialog, { variant: 'primary' })],
    el('p', { class: 'panel-note' },
      'England & Wales dates, worked out automatically including weekend substitutions. '
      + 'Nobody’s allowance is deducted for these days. Remove one if the business '
      + 'works through it.'),

    el('ul', { class: 'holiday-list' }, holidays.map((holiday) => el(
      'li', {},
      el('span', { class: 'holiday-date' }, formatShort(holiday.date)),
      el('span', { class: 'holiday-name' }, holiday.name),
      holiday.custom && el('span', { class: 'pill pill-neutral' }, 'added'),
      button(holiday.custom ? 'Remove' : 'Not a holiday here', () => {
        update((doc) => {
          const overrides = doc.settings.holidayOverrides;
          overrides.added = overrides.added.filter((candidate) => candidate.date !== holiday.date);
          if (!holiday.custom) overrides.removed.push(holiday.date);
        }, { message: 'Holiday removed. It now counts as a normal working day.', tone: 'warn' });
      }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
    ))),

    removed.length > 0 && el(
      'div', { style: { marginTop: '0.9rem' } },
      el('p', { class: 'small muted' }, 'Removed, so treated as ordinary working days:'),
      el('ul', { class: 'holiday-list' }, removed.map((date) => el(
        'li', {},
        el('span', { class: 'holiday-date' }, formatShort(date)),
        el('span', { class: 'holiday-name faint' }, 'counts as a working day'),
        button('Restore', () => {
          update((doc) => {
            doc.settings.holidayOverrides.removed = doc.settings.holidayOverrides.removed
              .filter((candidate) => candidate !== date);
          }, { message: 'Holiday restored.' });
        }, { variant: 'ghost', class: 'btn btn-ghost btn-sm' }),
      ))),
    ),
  );
}

/* ---------------------------------------------------------------- export -------- */

function exportPanel(state) {
  const { doc, year, holidays, today } = state;
  const staff = activeStaff(doc);
  const { start: yearStart, end: yearEnd } = leaveYearRange(year, doc.settings);
  const inYear = doc.bookings.filter((booking) => booking.end >= yearStart && booking.start <= yearEnd);

  const openIcsDialog = () => {
    const scope = select(
      [{ value: '', label: 'Everyone' }, ...staff.map((person) => ({ value: person.id, label: person.name }))],
      '', null, { name: 'staffId' },
    );
    const summary = el('p', { class: 'small muted' });

    const refresh = () => {
      const chosen = scope.value ? inYear.filter((booking) => booking.staffId === scope.value) : inYear;
      summary.textContent = describeIcs(chosen, new Map(doc.staff.map((p) => [p.id, p])));
    };
    scope.addEventListener('change', refresh);

    const form = el(
      'div', {},
      el('p', {}, 'Creates a calendar file you can import into Outlook or Google Calendar. '
        + 'It is a snapshot — later changes here will not update the calendar.'),
      field('Who to include', scope),
      summary,
    );
    refresh();

    const handle = modal('Export to calendar', form, {
      actions: [
        button('Cancel', () => handle.close(), { variant: 'ghost' }),
        button('Download .ics', () => {
          const chosen = scope.value ? inYear.filter((booking) => booking.staffId === scope.value) : inYear;
          if (!chosen.length) {
            toast('There is nothing to export for that selection.', 'warn');
            return;
          }
          const person = doc.staff.find((candidate) => candidate.id === scope.value);
          const text = buildIcs(chosen, {
            staffById: new Map(doc.staff.map((p) => [p.id, p])),
            leaveTypes: doc.settings.leaveTypes,
            calendarName: person ? `${person.name} — leave ${year}` : `${doc.settings.companyName} leave ${year}`,
          });
          downloadText(
            `arrow-leave-${person ? person.name.toLowerCase().replace(/\s+/g, '-') : 'all'}-${year}.ics`,
            text,
            'text/calendar',
          );
          toast('Calendar file downloaded.');
          handle.close();
        }, { variant: 'primary' }),
      ],
    });
  };

  return section(
    'Export',
    null,
    el('p', { class: 'panel-note' }, `Exports cover ${year} using the figures currently on screen.`),
    el(
      'div', { class: 'panel-actions', style: { marginLeft: '0' } },
      button('Balances (CSV)', () => {
        downloadText(
          `arrow-balances-${year}.csv`,
          balancesCsv(staff, year, doc.bookings, doc.settings, holidays, today),
          'text/csv',
        );
        toast('Balances exported.');
      }),
      button('Bookings (CSV)', () => {
        downloadText(
          `arrow-bookings-${year}.csv`,
          bookingsCsv(doc.bookings, doc.staff, doc.settings, holidays, { yearStart, yearEnd }),
          'text/csv',
        );
        toast('Bookings exported.');
      }),
      button('Day-by-day (CSV)', () => {
        downloadText(
          `arrow-leave-days-${year}.csv`,
          daysCsv(doc.bookings, doc.staff, doc.settings, holidays, { yearStart, yearEnd }),
          'text/csv',
        );
        toast('Day-by-day export downloaded.');
      }),
      button('Calendar (.ics)', openIcsDialog),
    ),
  );
}

/* ---------------------------------------------------------------- backup -------- */

function backupPanel(state) {
  const { doc } = state;

  const fileInput = el('input', {
    class: 'input', type: 'file', accept: 'application/json,.json', style: { display: 'none' },
  });

  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    if (!file) return;
    const text = await file.text();
    fileInput.value = '';

    const result = importJson(text);
    if (!result.ok) {
      toast(result.error, 'danger');
      return;
    }
    const ok = await confirmDialog(
      'Restore this backup?',
      `The file contains ${result.staffCount} staff and ${result.bookingCount} bookings. `
      + 'Everything currently in the tracker will be replaced. This cannot be undone, so export '
      + 'the current data first if you might need it.',
      { confirmLabel: 'Replace everything', danger: true },
    );
    if (!ok) return;

    update((doc) => {
      doc.settings = result.doc.settings;
      doc.staff = result.doc.staff;
      doc.bookings = result.doc.bookings;
    }, { message: 'Backup restored.' });
  });

  return section(
    'Backup and restore',
    null,
    el('p', { class: 'panel-note' },
      'Everything is stored in this browser only. Clearing site data, switching browser or '
      + 'using a different computer means the tracker will look empty. Export a backup '
      + 'regularly and keep it somewhere safe — that file is the only copy.'),

    el(
      'div', { class: 'panel-actions', style: { marginLeft: '0' } },
      button('Export backup', () => {
        downloadText(backupFilename(), exportJson(doc));
        toast('Backup downloaded.');
      }, { variant: 'primary' }),
      button('Restore from backup', () => fileInput.click()),
      fileInput,
      button('Start again', async () => {
        const ok = await confirmDialog(
          'Delete everything and start again?',
          'All staff and all bookings will be deleted and the tracker reset to the five original '
          + 'staff on the default allowance. Export a backup first if there is anything worth keeping.',
          { confirmLabel: 'Delete everything', danger: true },
        );
        if (!ok) return;
        update((doc) => {
          const fresh = seedDocument(state.year);
          doc.settings = fresh.settings;
          doc.staff = fresh.staff;
          doc.bookings = fresh.bookings;
        }, { message: 'Tracker reset.', tone: 'warn' });
      }, { variant: 'danger' }),
    ),

    el('p', { class: 'small muted', style: { marginTop: '0.75rem' } },
      `Currently holding ${doc.staff.length} staff and ${doc.bookings.length} bookings.`),
  );
}

export function renderSettings(state) {
  return el(
    'div', {},
    backupPanel(state),
    exportPanel(state),
    policyPanel(state),
    leaveTypesPanel(state),
    holidaysPanel(state),
  );
}
