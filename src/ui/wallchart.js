/**
 * Wallchart: staff down the side, days of the month across the top.
 *
 * This is the view for answering "who is off that week, and is anyone covering?" at a
 * glance. It prints on one landscape page, which is the point — it is meant to go on a
 * wall as well as a screen.
 */

import { el, section, button, select } from './components.js';
import { expandBooking, balanceFor } from '../core/leave.js';
import {
  MONTH_NAMES, WEEKDAYS, daysInMonth, iso, dayOfWeek, formatDays, formatShort,
  SATURDAY, SUNDAY,
} from '../core/dates.js';
import { holidaysForYear } from '../core/holidays.js';
import { setView } from './app.js';
import { activeStaff } from '../model/schema.js';
import { findLeaveType } from './leave-types.js';

const isWeekend = (date) => [SATURDAY, SUNDAY].includes(dayOfWeek(date));

export function renderWallchart(state) {
  const { doc, year, month, holidays, today } = state;
  const { settings } = doc;
  const staff = activeStaff(doc);

  const dayCount = daysInMonth(year, month);
  const dates = Array.from({ length: dayCount }, (_, index) => iso(year, month, index + 1));

  // date -> { amount, period, type } for each person, built once per render.
  const marksByStaff = new Map();
  for (const person of staff) {
    const marks = new Map();
    for (const booking of doc.bookings) {
      if (booking.staffId !== person.id) continue;
      if (booking.end < dates[0] || booking.start > dates[dayCount - 1]) continue;
      for (const day of expandBooking(booking, person, holidays, settings)) {
        if (day.date >= dates[0] && day.date <= dates[dayCount - 1]) {
          marks.set(day.date, { ...day, type: findLeaveType(settings, booking.typeId), booking });
        }
      }
    }
    marksByStaff.set(person.id, marks);
  }

  const headerCells = dates.map((date) => {
    const holidayName = holidays.get(date);
    const classes = [
      'wc-day',
      isWeekend(date) ? 'is-weekend' : '',
      holidayName ? 'is-holiday' : '',
      date === today ? 'is-today' : '',
    ].filter(Boolean).join(' ');

    return el(
      'th', { class: classes, scope: 'col', title: holidayName ?? formatShort(date) },
      el('div', { class: 'wc-dow' }, WEEKDAYS.find((w) => w.index === dayOfWeek(date)).short.charAt(0)),
      el('div', { class: 'wc-dom' }, String(Number(date.slice(8, 10)))),
    );
  });

  const rows = staff.map((person) => {
    const marks = marksByStaff.get(person.id);
    const balance = balanceFor(person, year, doc.bookings, settings, holidays, today);
    const monthTotal = [...marks.values()]
      .filter((mark) => mark.type?.deductsAllowance)
      .reduce((sum, mark) => sum + mark.amount, 0);

    return el(
      'tr', {},
      el('th', { class: 'wc-name', scope: 'row' }, person.name),
      dates.map((date) => {
        const holidayName = holidays.get(date);
        const mark = marks.get(date);
        const classes = [
          'wc-day',
          isWeekend(date) ? 'is-weekend' : '',
          holidayName ? 'is-holiday' : '',
          date === today ? 'is-today' : '',
        ].filter(Boolean).join(' ');

        if (!mark) {
          return el('td', { class: classes, title: holidayName ? `${formatShort(date)} — ${holidayName}` : null });
        }

        const period = mark.period === 'am' ? 'is-half-am' : mark.period === 'pm' ? 'is-half-pm' : 'is-full';
        const label = mark.period === 'full' ? '' : mark.period === 'am' ? ' (morning)' : ' (afternoon)';
        return el(
          'td',
          { class: classes, title: `${person.name} — ${mark.type?.label ?? 'Leave'}, ${formatShort(date)}${label}` },
          el('span', {
            class: `wc-mark ${period}`,
            style: { color: `var(${mark.type?.colour ?? '--leave-other'})` },
          }),
        );
      }),
      el('td', { class: 'wc-total' }, formatDays(monthTotal)),
      el('td', { class: 'wc-total muted' }, formatDays(balance.remaining)),
    );
  });

  const monthHolidays = holidaysForYear(year, settings.holidayOverrides)
    .filter((holiday) => Number(holiday.date.slice(5, 7)) === month);

  const goMonth = (delta) => {
    let nextMonth = month + delta;
    let nextYear = year;
    if (nextMonth < 1) { nextMonth = 12; nextYear -= 1; }
    if (nextMonth > 12) { nextMonth = 1; nextYear += 1; }
    setView({ month: nextMonth, year: nextYear });
  };

  return el(
    'div', {},
    section(
      `${MONTH_NAMES[month - 1]} ${year}`,
      [
        el('div', { class: 'month-nav' },
          button('‹', () => goMonth(-1), { 'aria-label': 'Previous month' }),
          select(
            MONTH_NAMES.map((name, i) => ({ value: String(i + 1), label: name })),
            String(month),
            (value) => setView({ month: Number(value) }),
            { style: 'width:auto' },
          ),
          button('›', () => goMonth(1), { 'aria-label': 'Next month' })),
        button('Today', () => setView({ year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) })),
        button('Print', () => window.print()),
      ],

      staff.length
        ? el(
          'div', { class: 'wallchart-scroll' },
          el(
            'table', { class: 'wallchart' },
            el('thead', {}, el(
              'tr', {},
              el('th', { class: 'wc-name', scope: 'col' }, 'Staff'),
              headerCells,
              el('th', { class: 'wc-total' }, 'Month'),
              el('th', { class: 'wc-total' }, 'Left'),
            )),
            el('tbody', {}, rows),
          ),
        )
        : el('p', { class: 'empty' }, 'No active staff to show.'),

      el(
        'div', { class: 'legend' },
        settings.leaveTypes.map((type) => el(
          'span', { class: 'legend-item' },
          el('span', { class: 'legend-box', style: { background: `var(${type.colour})` } }),
          type.label,
        )),
        el('span', { class: 'legend-item' },
          el('span', { class: 'legend-box', style: { background: 'var(--weekend-bg)' } }), 'Weekend'),
        el('span', { class: 'legend-item' },
          el('span', { class: 'legend-box', style: { background: 'var(--holiday-bg)' } }), 'Bank holiday'),
        el('span', { class: 'legend-item' }, 'Half-days are shown as half-height blocks.'),
      ),
    ),

    monthHolidays.length > 0 && section(
      `Bank holidays in ${MONTH_NAMES[month - 1]}`,
      null,
      el('ul', { class: 'holiday-list' }, monthHolidays.map((holiday) => el(
        'li', {},
        el('span', { class: 'holiday-date' }, formatShort(holiday.date)),
        el('span', { class: 'holiday-name' }, holiday.name),
        el('span', { class: 'small faint' }, 'not deducted'),
      ))),
    ),
  );
}
