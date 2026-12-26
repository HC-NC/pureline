/**
 * controls.js — small accessible form-row builders for the Settings drawer.
 * Every control owns its DOM, exposes set(value) for external sync, and calls
 * onChange only for user interaction.
 */

import { sanitizeHexColor } from '../core/store.js';

let uid = 0;

function nextId(prefix) {
  uid += 1;
  return `pl-${prefix}-${uid}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function labelledRow(labelText, prefix) {
  const row = el('div', 'setting');
  const label = el('span', 'setting__label', labelText);
  const id = nextId(prefix);
  label.id = id;
  return { row, label, id };
}

export function toggleRow({ label, value = false, onChange }) {
  const row = el('div', 'setting setting--toggle');
  const labelEl = el('span', 'setting__label', label);
  const id = nextId('toggle');
  labelEl.id = id;

  const button = el('button', 'switch');
  button.type = 'button';
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-labelledby', id);

  function set(next) {
    button.setAttribute('aria-checked', next ? 'true' : 'false');
  }

  button.addEventListener('click', () => {
    const next = button.getAttribute('aria-checked') !== 'true';
    set(next);
    if (typeof onChange === 'function') onChange(next);
  });

  set(Boolean(value));
  row.append(labelEl, button);
  return { el: row, set };
}

function decimalsOf(step) {
  const text = String(step);
  const dot = text.indexOf('.');
  return dot === -1 ? 0 : text.length - dot - 1;
}

/**
 * Compact numeric input with -/+ stepper buttons. Values are clamped to
 * [min, max] and snapped to the step grid on user commit.
 */
export function numberRow({ label, min, max, step, unit = '', value, onChange }) {
  const row = el('div', 'setting setting--number');
  const labelEl = el('span', 'setting__label', label);
  const id = nextId('number');
  labelEl.id = id;

  const wrap = el('div', 'stepper');
  const dec = el('button', 'stepper__btn', '\u2212');
  dec.type = 'button';
  dec.setAttribute('aria-label', `Decrease ${label}`);
  const input = el('input', 'stepper__input');
  input.type = 'number';
  input.inputMode = 'decimal';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.setAttribute('aria-labelledby', id);
  const inc = el('button', 'stepper__btn', '+');
  inc.type = 'button';
  inc.setAttribute('aria-label', `Increase ${label}`);

  const digits = decimalsOf(step);
  const lo = Number(min);
  const hi = Number(max);
  const stride = Number(step);
  let current = lo;

  function normalize(raw) {
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return current;
    const snapped = Math.round((numeric - lo) / stride) * stride + lo;
    const clamped = Math.min(hi, Math.max(lo, snapped));
    return Number(clamped.toFixed(Math.max(digits, 0)));
  }

  function format(numeric) {
    return String(Number(numeric.toFixed(Math.max(digits, 0))));
  }

  function set(next) {
    const numeric = Number(next);
    current = Number.isFinite(numeric) ? Math.min(hi, Math.max(lo, numeric)) : lo;
    input.value = format(current);
  }

  function commit(raw) {
    const next = normalize(raw);
    const changed = next !== current;
    current = next;
    input.value = format(current);
    if (changed && typeof onChange === 'function') onChange(current);
  }

  input.addEventListener('change', () => commit(input.value));
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      commit(input.value);
    }
  });
  dec.addEventListener('click', () => commit(current - stride));
  inc.addEventListener('click', () => commit(current + stride));

  set(value);
  if (unit) {
    const unitEl = el('span', 'stepper__unit', unit);
    wrap.append(dec, input, unitEl, inc);
  } else {
    wrap.append(dec, input, inc);
  }
  row.append(labelEl, wrap);
  return { el: row, set };
}

export function selectRow({ label, options = [], value, onChange }) {
  const { row, label: labelEl, id } = labelledRow(label, 'select');
  const select = el('select', 'setting__select');
  select.setAttribute('aria-labelledby', id);
  let current = value;

  function setOptions(nextOptions) {
    select.textContent = '';
    for (const option of nextOptions) {
      const node = el('option', null, option.label);
      node.value = String(option.value);
      select.append(node);
    }
    set(current);
  }

  function set(next) {
    current = String(next);
    select.value = current;
    if (select.value !== current && select.options.length > 0) select.selectedIndex = 0;
  }

  select.addEventListener('change', () => {
    current = select.value;
    if (typeof onChange === 'function') onChange(select.value);
  });

  setOptions(options);
  row.append(labelEl, select);
  return { el: row, set, setOptions };
}

/**
 * Color picker row: a native color swatch plus an editable hex field. Only
 * valid #rgb/#rrggbb values are committed; invalid hex text reverts.
 */
export function colorRow({ label, value = '#000000', onChange }) {
  const row = el('div', 'setting setting--color');
  const labelEl = el('span', 'setting__label', label);
  const id = nextId('color');
  labelEl.id = id;

  const wrap = el('div', 'color-field');
  const picker = el('input', 'color-field__picker');
  picker.type = 'color';
  picker.setAttribute('aria-labelledby', id);
  const hex = el('input', 'color-field__hex');
  hex.type = 'text';
  hex.inputMode = 'text';
  hex.maxLength = 7;
  hex.spellcheck = false;
  hex.autocomplete = 'off';
  hex.setAttribute('aria-labelledby', id);

  let current = sanitizeHexColor(value) || '#000000';

  function set(next) {
    const clean = sanitizeHexColor(next) || current;
    current = clean;
    if (document.activeElement !== picker) picker.value = clean;
    if (document.activeElement !== hex) hex.value = clean;
  }

  function commit(next, source) {
    const clean = sanitizeHexColor(next);
    if (!clean) {
      hex.value = current;
      picker.value = current;
      return;
    }
    current = clean;
    picker.value = clean;
    hex.value = clean;
    if (source === 'picker' && typeof onChange === 'function') onChange(clean);
  }

  picker.addEventListener('input', () => commit(picker.value, 'picker'));
  hex.addEventListener('change', () => {
    const clean = sanitizeHexColor(hex.value);
    if (!clean) {
      hex.value = current;
      return;
    }
    hex.value = clean;
    if (clean !== current) {
      current = clean;
      picker.value = clean;
      if (typeof onChange === 'function') onChange(clean);
    }
  });
  hex.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      hex.blur();
    }
  });

  set(value);
  wrap.append(picker, hex);
  row.append(labelEl, wrap);
  return { el: row, set };
}

export function segmentedRow({ label, options = [], value, onChange }) {
  const { row, label: labelEl, id } = labelledRow(label, 'segmented');
  const group = el('div', 'segmented');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-labelledby', id);

  const buttons = options.map((option) => {
    const button = el('button', 'segmented__btn', option.label);
    button.type = 'button';
    button.dataset.value = String(option.value);
    button.addEventListener('click', () => {
      if (button.getAttribute('aria-pressed') === 'true') return;
      set(option.value);
      if (typeof onChange === 'function') onChange(option.value);
    });
    group.append(button);
    return button;
  });

  function set(next) {
    const wanted = String(next);
    for (const button of buttons) {
      button.setAttribute('aria-pressed', button.dataset.value === wanted ? 'true' : 'false');
    }
  }

  set(value);
  row.append(labelEl, group);
  return { el: row, set };
}
