/**
 * App shell: holds the single source of truth, routes between screens, and saves after
 * every change. Screens are pure render functions given `state` — they never reach into
 * storage themselves, so there is exactly one place where data is written.
 */

import { clear, el, select, toast } from './components.js';
import { load, save, isEphemeral } from '../model/storage.js';
import { knownYears } from '../model/schema.js';
import { holidayMap } from '../core/holidays.js';
import { today } from '../core/dates.js';

import { renderDashboard } from './dashboard.js';
import { renderWallchart } from './wallchart.js';
import { renderBookings } from './bookings.js';
import { renderStaff } from './staff.js';
import { renderSettings } from './settings.js';

const VIEWS = [
  { id: 'dashboard', label: 'Dashboard', render: renderDashboard },
  { id: 'wallchart', label: 'Wallchart', render: renderWallchart },
  { id: 'bookings', label: 'Leave', render: renderBookings },
  { id: 'staff', label: 'Staff', render: renderStaff },
  { id: 'settings', label: 'Settings', render: renderSettings },
];

const loaded = load();
const now = today();

/**
 * The whole application state. `holidays` is derived from settings and recomputed on
 * save so that editing a bank holiday override immediately affects every calculation.
 */
export const state = {
  doc: loaded.doc,
  view: 'dashboard',
  year: Number(now.slice(0, 4)),
  month: Number(now.slice(5, 7)),
  today: now,
  holidays: new Map(),
  filters: { staffId: '', typeId: '', search: '' },
};

/** Recompute the bank holiday lookup for every year the data touches, plus neighbours. */
function refreshHolidays() {
  const years = new Set(knownYears(state.doc, state.year));
  years.add(state.year - 1);
  years.add(state.year + 1);
  state.holidays = holidayMap([...years], state.doc.settings.holidayOverrides);
}

/** Apply a change to the document, persist it, and re-render. */
export function update(mutator, { message = null, tone = 'success' } = {}) {
  mutator(state.doc);
  refreshHolidays();
  const result = save(state.doc);
  if (!result.ok) {
    toast(`Could not save: ${result.error}. Export a backup before making more changes.`, 'danger');
  } else if (message) {
    toast(message, tone);
  }
  render();
}

/** Change view state that is not part of the saved document (tabs, filters, month). */
export function setView(changes) {
  Object.assign(state, changes);
  if (changes.year !== undefined) refreshHolidays();
  render();
}

export function go(viewId) {
  setView({ view: viewId });
  document.getElementById('view')?.focus();
}

function renderNav() {
  const nav = clear(document.getElementById('nav'));
  for (const view of VIEWS) {
    nav.append(el(
      'button',
      {
        class: 'nav-tab',
        type: 'button',
        'aria-current': state.view === view.id ? 'page' : null,
        onclick: () => go(view.id),
      },
      view.label,
    ));
  }
}

function renderYearPicker() {
  const host = clear(document.getElementById('year-select-host'));
  const years = knownYears(state.doc, Number(state.today.slice(0, 4)));
  if (!years.includes(state.year)) years.push(state.year);
  years.sort((a, b) => a - b);

  host.append(select(
    years.map((year) => ({ value: String(year), label: String(year) })),
    String(state.year),
    (value) => setView({ year: Number(value) }),
    { id: 'year-select' },
  ));
}

function renderFooter() {
  const footer = document.getElementById('footer-note');
  const { companyName, companyLocation } = state.doc.settings;
  footer.textContent = `${companyName} — ${companyLocation}. `
    + 'Data is stored in this browser only; export a backup from Settings to keep a copy.';
}

export function render() {
  document.getElementById('company-name').textContent = state.doc.settings.companyName;
  document.title = `Annual Leave Tracker — ${state.doc.settings.companyName}`;

  renderNav();
  renderYearPicker();
  renderFooter();

  const main = clear(document.getElementById('view'));

  if (isEphemeral()) {
    main.append(el(
      'div', { class: 'banner banner-danger' },
      'This browser is blocking local storage, so nothing entered here will be saved. '
      + 'Check that the page is being served over http:// rather than opened as a file, '
      + 'and that private browsing is off.',
    ));
  }

  const view = VIEWS.find((candidate) => candidate.id === state.view) ?? VIEWS[0];
  main.append(view.render(state));
}

refreshHolidays();
render();

if (loaded.recovered) {
  toast('Saved data could not be read, so the tracker has been reset. Restore a backup from Settings.', 'danger');
} else if (loaded.seeded) {
  toast('Set up with the five staff on 23 days each. Adjust anything in Staff or Settings.', 'success');
}
