/**
 * Dashboard: where everyone stands this leave year, and what is coming up.
 */

import { el, section, table, pill, button } from './components.js';
import { balancesFor, expandBooking, findClashes, leaveYearRange } from '../core/leave.js';
import { formatDays, formatRange, formatShort, addDays } from '../core/dates.js';
import { go, setView } from './app.js';
import { activeStaff } from '../model/schema.js';
import { leaveTypeSwatch } from './leave-types.js';
import { openBookingDialog } from './bookings.js';

function stat(label, value, sub = null) {
  return el(
    'div', { class: 'stat' },
    el('div', { class: 'stat-label' }, label),
    el('div', { class: 'stat-value' }, value),
    sub && el('div', { class: 'stat-sub' }, sub),
  );
}

/** A small bar showing the share of the allowance used. */
function meter(balance) {
  const used = balance.allowance > 0 ? balance.used / balance.allowance : 0;
  const clamped = Math.max(0, Math.min(1, used));
  const tone = balance.remaining < 0 ? ' is-full' : used > 0.85 ? ' is-high' : '';
  return el(
    'div', { class: 'meter', title: `${formatDays(balance.used)} of ${formatDays(balance.allowance)} days used` },
    el('div', { class: `meter-fill${tone}`, style: { width: `${clamped * 100}%` } }),
  );
}

function remainingPill(balance) {
  if (balance.overBooked) return pill(`${formatDays(balance.remaining)} over`, 'danger');
  if (balance.remaining === 0) return pill('All used', 'neutral');
  if (balance.carry.atRisk > 0) return pill(`${formatDays(balance.carry.atRisk)} expiring`, 'warn');
  return pill(`${formatDays(balance.remaining)} left`, 'ok');
}

export function renderDashboard(state) {
  const { doc, year, holidays, today } = state;
  const { settings } = doc;
  const staff = activeStaff(doc);
  const balances = balancesFor(staff, year, doc.bookings, settings, holidays, today);
  const byId = new Map(staff.map((person) => [person.id, person]));

  const totals = balances.reduce(
    (acc, balance) => ({
      allowance: acc.allowance + balance.allowance,
      used: acc.used + balance.used,
      remaining: acc.remaining + balance.remaining,
      atRisk: acc.atRisk + balance.carry.atRisk,
    }),
    { allowance: 0, used: 0, remaining: 0, atRisk: 0 },
  );

  const { start: yearStart, end: yearEnd } = leaveYearRange(year, settings);
  const horizon = addDays(today, 30);

  // Everything happening in the next 30 days, so nobody is caught out by cover.
  const upcoming = [];
  for (const booking of doc.bookings) {
    const person = byId.get(booking.staffId);
    if (!person) continue;
    const days = expandBooking(booking, person, holidays, settings)
      .filter((day) => day.date >= today && day.date <= horizon);
    if (days.length) {
      upcoming.push({ booking, person, next: days[0].date, days: days.reduce((n, d) => n + d.amount, 0) });
    }
  }
  upcoming.sort((a, b) => (a.next < b.next ? -1 : 1));

  const inYear = doc.bookings.filter((b) => b.end >= yearStart && b.start <= yearEnd);
  const clashes = findClashes(inYear, staff, settings, holidays, year)
    .filter((clash) => clash.date >= today);

  return el(
    'div', {},

    !staff.length && el(
      'div', { class: 'banner banner-info' },
      'No staff yet. ',
      button('Add the first person', () => go('staff'), { variant: 'primary', class: 'btn btn-primary btn-sm' }),
    ),

    el(
      'div', { class: 'card-grid' },
      stat('Staff', String(staff.length), staff.length === 1 ? 'active' : 'active people'),
      stat('Days allowed', formatDays(totals.allowance), `across the team in ${year}`),
      stat('Days used', formatDays(totals.used), 'taken or booked'),
      stat('Days left', formatDays(totals.remaining), 'still to book'),
      totals.atRisk > 0 && stat('Expiring', formatDays(totals.atRisk), 'carried-over days at risk'),
    ),

    section(
      `Balances for ${year}`,
      [
        button('Manage staff', () => go('staff')),
        button('Book leave', () => openBookingDialog(null, state), { variant: 'primary' }),
      ],
      el('p', { class: 'panel-note' },
        'Allowance is 23 days plus bank holidays, so bank holidays are never deducted. '
        + 'Half-days count as 0.5.'),
      table(
        [
          {
            header: 'Name',
            cell: (b) => el('span', { class: 'strong' }, byId.get(b.staffId)?.name ?? '—'),
          },
          { header: 'Entitlement', align: 'right', cell: (b) => el('span', { class: 'num' }, formatDays(b.entitlement)) },
          {
            header: 'Carried in',
            align: 'right',
            cell: (b) => (b.carriedIn
              ? el('span', { class: 'num', title: b.carry.lapsed ? `${formatDays(b.carry.lapsed)} lapsed unused` : null },
                formatDays(b.carriedIn),
                b.carry.lapsed > 0 && el('span', { class: 'faint small' }, ` (−${formatDays(b.carry.lapsed)})`))
              : el('span', { class: 'faint' }, '—')),
          },
          { header: 'Total', align: 'right', cell: (b) => el('span', { class: 'num strong' }, formatDays(b.allowance)) },
          { header: 'Taken', align: 'right', cell: (b) => el('span', { class: 'num' }, formatDays(b.taken)) },
          { header: 'Booked', align: 'right', cell: (b) => el('span', { class: 'num' }, formatDays(b.booked)) },
          {
            header: 'Remaining',
            align: 'right',
            cell: (b) => el('span', { class: 'num strong' }, formatDays(b.remaining)),
          },
          { header: 'Used', cell: (b) => meter(b) },
          { header: 'Status', cell: (b) => remainingPill(b) },
        ],
        balances,
        { rowKey: (b) => b.staffId, empty: 'No active staff. Add people on the Staff tab.' },
      ),
    ),

    section(
      'Next 30 days',
      [button('See wallchart', () => go('wallchart'))],
      upcoming.length
        ? table(
          [
            { header: 'Who', cell: (row) => el('span', { class: 'strong' }, row.person.name) },
            { header: 'Type', cell: (row) => leaveTypeSwatch(settings, row.booking.typeId) },
            { header: 'Dates', cell: (row) => el('span', { class: 'nowrap' }, formatRange(row.booking.start, row.booking.end)) },
            { header: 'Days in window', align: 'right', cell: (row) => el('span', { class: 'num' }, formatDays(row.days)) },
          ],
          upcoming,
          { empty: 'Nobody is off in the next 30 days.' },
        )
        : el('p', { class: 'empty' }, 'Nobody is off in the next 30 days.'),
    ),

    clashes.length > 0 && section(
      'Days with more than one person off',
      [button('Open wallchart', () => setView({ view: 'wallchart', month: Number(clashes[0].date.slice(5, 7)) }))],
      el('p', { class: 'panel-note' },
        'Not necessarily a problem — just the days worth checking cover for.'),
      table(
        [
          { header: 'Date', cell: (clash) => el('span', { class: 'nowrap' }, formatShort(clash.date)) },
          { header: 'Who', cell: (clash) => clash.staff.map((person) => person.name).join(', ') },
        ],
        clashes.slice(0, 20),
        { empty: 'No overlaps.' },
      ),
      clashes.length > 20 && el('p', { class: 'small muted' }, `and ${clashes.length - 20} more.`),
    ),
  );
}
