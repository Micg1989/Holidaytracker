/**
 * Small DOM helpers. Deliberately not a framework — the app is a handful of screens
 * that each rebuild their own subtree, which is fast enough for five staff and keeps
 * the whole thing dependency-free.
 */

/**
 * Build an element. `props` sets properties (className, value, onclick, …); keys
 * starting with 'data-' or 'aria-' become attributes. Children may be nodes, strings,
 * or nested arrays, and null/false/undefined are skipped so `cond && el(...)` works.
 */
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);

  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === null || value === undefined || value === false) continue;
    if (key === 'class') node.className = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
    else if (key.startsWith('data-') || key.startsWith('aria-') || key === 'role' || key === 'for') {
      node.setAttribute(key === 'for' ? 'for' : key, value);
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value);
    } else {
      node[key] = value;
    }
  }

  appendAll(node, children);
  return node;
}

function appendAll(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false || child === true) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

export function clear(node) {
  while (node.firstChild) node.firstChild.remove();
  return node;
}

/** A labelled form field wrapping any control. */
export function field(labelText, control, hint = null) {
  const id = control.id || `f_${Math.random().toString(36).slice(2, 9)}`;
  control.id = id;
  return el(
    'div', { class: 'field' },
    el('label', { class: 'field-label', for: id }, labelText),
    control,
    hint && el('p', { class: 'field-hint' }, hint),
  );
}

export function select(options, value, onChange, props = {}) {
  const node = el('select', { class: 'input', ...props });
  for (const option of options) {
    node.append(el('option', { value: option.value, selected: option.value === value }, option.label));
  }
  if (onChange) node.addEventListener('change', () => onChange(node.value));
  return node;
}

export function button(label, onClick, { variant = 'default', ...props } = {}) {
  return el('button', { class: `btn btn-${variant}`, type: 'button', onclick: onClick, ...props }, label);
}

/** A coloured status pill. */
export function pill(text, tone = 'neutral') {
  return el('span', { class: `pill pill-${tone}` }, text);
}

/** Table from an array of column definitions and a list of rows. */
export function table(columns, rows, { rowKey = null, empty = 'Nothing to show.' } = {}) {
  if (!rows.length) return el('p', { class: 'empty' }, empty);

  return el(
    'div', { class: 'table-scroll' },
    el(
      'table', { class: 'table' },
      el('thead', {}, el('tr', {}, columns.map((column) => el(
        'th', { class: column.align ? `align-${column.align}` : null, scope: 'col' }, column.header,
      )))),
      el('tbody', {}, rows.map((row) => el(
        'tr', { 'data-key': rowKey ? rowKey(row) : null },
        columns.map((column) => el(
          'td',
          { class: column.align ? `align-${column.align}` : null, 'data-label': column.header },
          column.cell(row),
        )),
      ))),
    ),
  );
}

let openModal = null;

/**
 * A modal dialog. Returns a handle with `close()`. Focus moves into the dialog and
 * Escape closes it, so it is usable without a mouse.
 */
export function modal(title, content, { actions = [], onClose = null, wide = false } = {}) {
  if (openModal) openModal.close();

  const previouslyFocused = document.activeElement;
  const body = el('div', { class: 'modal-body' }, content);
  const footer = actions.length ? el('div', { class: 'modal-footer' }, actions) : null;

  const dialog = el(
    'div', { class: `modal${wide ? ' modal-wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    el('div', { class: 'modal-header' },
      el('h2', { class: 'modal-title' }, title),
      button('✕', () => handle.close(), { variant: 'ghost', 'aria-label': 'Close' })),
    body,
    footer,
  );

  const overlay = el('div', { class: 'overlay', onclick: (event) => {
    if (event.target === overlay) handle.close();
  } }, dialog);

  const onKeyDown = (event) => {
    if (event.key === 'Escape') handle.close();
  };

  const handle = {
    close() {
      if (openModal !== handle) return;
      openModal = null;
      document.removeEventListener('keydown', onKeyDown);
      overlay.remove();
      previouslyFocused?.focus?.();
      onClose?.();
    },
    body,
  };

  document.addEventListener('keydown', onKeyDown);
  document.body.append(overlay);
  openModal = handle;

  // Focus the first control so keyboard users land inside the dialog.
  (dialog.querySelector('input, select, textarea, button:not([aria-label="Close"])') ?? dialog).focus?.();
  return handle;
}

/** Yes/no confirmation. Resolves true when confirmed. */
export function confirmDialog(title, message, { confirmLabel = 'Confirm', danger = false } = {}) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const handle = modal(title, el('p', {}, message), {
      actions: [
        button('Cancel', () => { finish(false); handle.close(); }, { variant: 'ghost' }),
        button(confirmLabel, () => { finish(true); handle.close(); }, { variant: danger ? 'danger' : 'primary' }),
      ],
      onClose: () => finish(false),
    });
  });
}

let toastTimer = null;

/** A brief message in the corner. Tone is 'info' | 'success' | 'warn' | 'danger'. */
export function toast(message, tone = 'success') {
  let host = document.querySelector('.toast-host');
  if (!host) {
    host = el('div', { class: 'toast-host', role: 'status', 'aria-live': 'polite' });
    document.body.append(host);
  }
  clear(host);
  host.append(el('div', { class: `toast toast-${tone}` }, message));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => clear(host), 4000);
}

/** A page section with a heading and optional right-aligned actions. */
export function section(title, actions, ...content) {
  return el(
    'section', { class: 'panel' },
    el('div', { class: 'panel-head' },
      el('h2', { class: 'panel-title' }, title),
      actions && el('div', { class: 'panel-actions' }, actions)),
    ...content,
  );
}

/** Read every named control in a form into a plain object. */
export function readForm(root) {
  const values = {};
  for (const input of root.querySelectorAll('[name]')) {
    if (input.type === 'checkbox') {
      if (input.dataset.group) {
        values[input.name] ??= [];
        if (input.checked) values[input.name].push(input.value);
      } else {
        values[input.name] = input.checked;
      }
    } else {
      values[input.name] = input.value;
    }
  }
  return values;
}

/** Show validation errors above a form, replacing any previous list. */
export function showErrors(container, errors) {
  container.querySelector('.form-errors')?.remove();
  if (!errors.length) return false;
  container.prepend(el(
    'div', { class: 'form-errors', role: 'alert' },
    el('ul', {}, errors.map((error) => el('li', {}, error))),
  ));
  return true;
}
