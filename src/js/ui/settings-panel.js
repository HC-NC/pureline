/**
 * settings-panel.js — grouped Typography and Appearance & Modes controls.
 * Writes directly to the persisted store; the config/theme events keep every
 * control in sync when shortcuts or other UI change a value.
 */

import { emitter } from '../core/emitter.js';
import { store } from '../core/store.js';
import { FONT_FAMILIES } from '../core/fonts.js';
import { rangeRow, segmentedRow, selectRow, toggleRow } from './controls.js';

const FONT_OPTIONS = FONT_FAMILIES.map((font) => ({ value: font.id, label: font.label }));

function parseEm(value, fallback) {
  const numeric = parseFloat(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

function resolvedTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}

function makeHeader() {
  const header = document.createElement('div');
  header.className = 'drawer__header';
  const title = document.createElement('h2');
  title.className = 'drawer__title';
  title.textContent = 'Settings';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'drawer__close';
  close.dataset.drawerClose = '';
  close.setAttribute('aria-label', 'Close settings');
  close.textContent = '\u00d7';
  header.append(title, close);
  return header;
}

export function attachSettingsPanel({ container }) {
  if (!container) return null;
  container.textContent = '';
  const header = makeHeader();
  const body = document.createElement('div');
  body.className = 'drawer__body';
  container.append(header, body);

  const fontRow = selectRow({
    label: 'Font family',
    options: FONT_OPTIONS,
    onChange: (value) => store.set({ fontFamily: value }),
  });
  const sizeRow = rangeRow({
    label: 'Font size',
    min: 15,
    max: 28,
    step: 1,
    format: (v) => `${v}px`,
    onChange: (value) => store.set({ fontSize: value }),
  });
  const lineHeightRow = rangeRow({
    label: 'Line height',
    min: 1.2,
    max: 2.2,
    step: 0.01,
    format: (v) => v.toFixed(2),
    onChange: (value) => store.set({ lineHeight: value }),
  });
  const marginRow = rangeRow({
    label: 'Side margins',
    min: 2,
    max: 16,
    step: 0.5,
    format: (v) => `${v}vw`,
    onChange: (value) => store.set({ sideMargin: value }),
  });
  const indentRow = rangeRow({
    label: 'Paragraph indent',
    min: 0,
    max: 4,
    step: 0.1,
    format: (v) => `${v}em`,
    onChange: (value) => store.set({ pIndent: `${value}em` }),
  });
  const gapRow = rangeRow({
    label: 'Paragraph spacing',
    min: 0,
    max: 2,
    step: 0.05,
    format: (v) => `${v}em`,
    onChange: (value) => store.set({ pGap: `${value}em` }),
  });
  const spellcheckRow = toggleRow({
    label: 'Spellcheck',
    onChange: (value) => store.set({ spellcheck: value }),
  });

  const themeRow = segmentedRow({
    label: 'Theme',
    options: [
      { value: 'light', label: 'Light' },
      { value: 'dark', label: 'Dark' },
    ],
    onChange: (value) => store.set({ theme: value }),
  });
  const typewriterRow = toggleRow({
    label: 'Typewriter mode',
    onChange: (value) => store.set({ typewriter: value }),
  });
  const focusRow = segmentedRow({
    label: 'Focus mode',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'paragraph', label: 'Paragraph' },
    ],
    onChange: (value) => store.set({ focusUnit: value }),
  });
  const dimRow = rangeRow({
    label: 'Dimming opacity',
    min: 0.1,
    max: 0.8,
    step: 0.02,
    format: (v) => `${Math.round(v * 100)}%`,
    onChange: (value) => store.set({ dim: value }),
  });
  const smartRow = toggleRow({
    label: 'Smart typography',
    onChange: (value) => store.set({ smartTypography: value }),
  });
  const autosaveRow = toggleRow({
    label: 'Autosave',
    onChange: (value) => store.set({ autosave: value }),
  });
  const audioRow = toggleRow({
    label: 'Typing audio',
    onChange: (checked) => store.set({ muted: !checked }),
  });

  function addGroup(title, rows) {
    const section = document.createElement('section');
    section.className = 'settings-group';
    const heading = document.createElement('h3');
    heading.className = 'settings-group__title';
    heading.textContent = title;
    section.append(heading);
    for (const row of rows) section.append(row.el);
    body.append(section);
  }

  addGroup('Typography', [
    fontRow,
    sizeRow,
    lineHeightRow,
    marginRow,
    indentRow,
    gapRow,
    spellcheckRow,
  ]);
  addGroup('Appearance & Modes', [
    themeRow,
    typewriterRow,
    focusRow,
    dimRow,
    smartRow,
    autosaveRow,
    audioRow,
  ]);

  function sync(config = store.get()) {
    fontRow.set(config.fontFamily);
    sizeRow.set(config.fontSize);
    lineHeightRow.set(config.lineHeight);
    marginRow.set(config.sideMargin);
    indentRow.set(parseEm(config.pIndent, 1.5));
    gapRow.set(parseEm(config.pGap, 0.25));
    spellcheckRow.set(Boolean(config.spellcheck));
    themeRow.set(resolvedTheme());
    typewriterRow.set(Boolean(config.typewriter));
    focusRow.set(config.focusUnit === 'off' ? 'off' : 'paragraph');
    dimRow.set(config.dim);
    smartRow.set(Boolean(config.smartTypography));
    autosaveRow.set(Boolean(config.autosave));
    audioRow.set(!config.muted);
  }

  sync();
  const offConfig = emitter.on('config', (config) => sync(config));
  const offTheme = emitter.on('theme', () => sync(store.get()));

  return {
    el: container,
    sync,
    destroy() {
      offConfig();
      offTheme();
      container.textContent = '';
    },
  };
}
