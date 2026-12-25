/**
 * controls.js — small accessible form-row builders for the Settings drawer.
 * Every control owns its DOM, exposes set(value) for external sync, and calls
 * onChange only for user interaction.
 */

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

export function rangeRow({ label, min, max, step, value, format, onChange }) {
  const { row, label: labelEl, id } = labelledRow(label, 'range');
  const head = el('div', 'setting__head');
  const valueEl = el('output', 'setting__value');
  const input = el('input', 'setting__range');
  input.type = 'range';
  input.min = String(min);
  input.max = String(max);
  input.step = String(step);
  input.setAttribute('aria-labelledby', id);

  const formatValue = typeof format === 'function' ? format : (v) => String(v);

  function set(next) {
    const numeric = Number(next);
    const clamped = Number.isFinite(numeric)
      ? Math.min(Number(max), Math.max(Number(min), numeric))
      : Number(min);
    input.value = String(clamped);
    valueEl.textContent = formatValue(clamped);
  }

  input.addEventListener('input', () => {
    const numeric = Number(input.value);
    valueEl.textContent = formatValue(numeric);
    if (typeof onChange === 'function') onChange(numeric);
  });

  set(value);
  head.append(labelEl, valueEl);
  row.append(head, input);
  return { el: row, set };
}

export function selectRow({ label, options = [], value, onChange }) {
  const { row, label: labelEl, id } = labelledRow(label, 'select');
  const select = el('select', 'setting__select');
  select.setAttribute('aria-labelledby', id);
  for (const option of options) {
    const node = el('option', null, option.label);
    node.value = String(option.value);
    select.append(node);
  }

  function set(next) {
    const wanted = String(next);
    select.value = wanted;
    if (select.value !== wanted && select.options.length > 0) select.selectedIndex = 0;
  }

  select.addEventListener('change', () => {
    if (typeof onChange === 'function') onChange(select.value);
  });

  set(value);
  row.append(labelEl, select);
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
