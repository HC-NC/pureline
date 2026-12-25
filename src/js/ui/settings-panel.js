/**
 * settings-panel.js — collapsible accordion of settings controls grouped by
 * topic. Writes directly to the persisted store; the config/theme events keep
 * every control in sync when shortcuts or other UI change a value. Section
 * open/closed state is ephemeral (Typography open by default).
 */

import { emitter } from '../core/emitter.js';
import { store } from '../core/store.js';
import { FONT_FAMILIES } from '../core/fonts.js';
import { numberRow, segmentedRow, selectRow, toggleRow } from './controls.js';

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
  const sizeRow = numberRow({
    label: 'Font size',
    min: 12,
    max: 36,
    step: 1,
    unit: 'px',
    onChange: (value) => store.set({ fontSize: value }),
  });
  const lineHeightRow = numberRow({
    label: 'Line height',
    min: 1,
    max: 2.5,
    step: 0.05,
    onChange: (value) => store.set({ lineHeight: value }),
  });
  const marginRow = numberRow({
    label: 'Side margins',
    min: 0,
    max: 25,
    step: 1,
    unit: 'vw',
    onChange: (value) => store.set({ sideMargin: value }),
  });
  const paddingRow = numberRow({
    label: 'Top padding',
    min: 12,
    max: 120,
    step: 4,
    unit: 'px',
    onChange: (value) => store.set({ topPadding: value }),
  });
  const indentRow = numberRow({
    label: 'Paragraph indent',
    min: 0,
    max: 5,
    step: 0.25,
    unit: 'em',
    onChange: (value) => store.set({ pIndent: `${value}em` }),
  });
  const gapRow = numberRow({
    label: 'Paragraph spacing',
    min: 0,
    max: 3,
    step: 0.1,
    unit: 'em',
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
  const dimRow = numberRow({
    label: 'Dimming opacity',
    min: 10,
    max: 90,
    step: 5,
    unit: '%',
    onChange: (value) => store.set({ dim: value / 100 }),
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
  const statusRow = toggleRow({
    label: 'Status bar',
    onChange: (checked) => store.set({ statusBar: checked }),
  });

  function addGroup(title, rows, open = false) {
    const section = document.createElement('section');
    section.className = 'settings-group';
    const heading = document.createElement('button');
    heading.type = 'button';
    heading.className = 'settings-group__toggle';
    heading.setAttribute('aria-expanded', open ? 'true' : 'false');
    const label = document.createElement('span');
    label.className = 'settings-group__title';
    label.textContent = title;
    const chevron = document.createElement('span');
    chevron.className = 'settings-group__chevron';
    chevron.setAttribute('aria-hidden', 'true');
    chevron.textContent = '\u25b8';
    heading.append(label, chevron);
    const panel = document.createElement('div');
    panel.className = 'settings-group__body';
    panel.hidden = !open;
    heading.addEventListener('click', () => {
      const next = heading.getAttribute('aria-expanded') !== 'true';
      heading.setAttribute('aria-expanded', next ? 'true' : 'false');
      panel.hidden = !next;
    });
    for (const row of rows) panel.append(row.el);
    section.append(heading, panel);
    body.append(section);
  }

  addGroup('Typography', [fontRow, sizeRow, lineHeightRow], true);
  addGroup('Paragraphs & Spacing', [indentRow, gapRow]);
  addGroup('Page Margins', [marginRow, paddingRow]);
  addGroup('Modes & Appearance', [themeRow, typewriterRow, focusRow, dimRow]);
  addGroup('Behavior & Audio', [spellcheckRow, smartRow, autosaveRow, audioRow, statusRow]);

  function sync(config = store.get()) {
    fontRow.set(config.fontFamily);
    sizeRow.set(config.fontSize);
    lineHeightRow.set(config.lineHeight);
    marginRow.set(config.sideMargin);
    paddingRow.set(config.topPadding);
    indentRow.set(parseEm(config.pIndent, 1.5));
    gapRow.set(parseEm(config.pGap, 0.25));
    spellcheckRow.set(Boolean(config.spellcheck));
    themeRow.set(resolvedTheme());
    typewriterRow.set(Boolean(config.typewriter));
    focusRow.set(config.focusUnit === 'off' ? 'off' : 'paragraph');
    dimRow.set(Math.round(config.dim * 100));
    smartRow.set(Boolean(config.smartTypography));
    autosaveRow.set(Boolean(config.autosave));
    audioRow.set(!config.muted);
    statusRow.set(Boolean(config.statusBar));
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
