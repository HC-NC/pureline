/**
 * settings-panel.js — collapsible accordion of settings controls grouped by
 * topic. Writes directly to the persisted store; the config/theme events keep
 * every control in sync when shortcuts or other UI change a value. Section
 * open/closed state is ephemeral (Typography open by default).
 */

import { emitter } from '../core/emitter.js';
import { store, THEME_PRESETS, resolveTheme } from '../core/store.js';
import { FONT_FAMILIES, LOCAL_FONT_PREFIX, sanitizeCustomFont } from '../core/fonts.js';
import { isZen, toggleZen } from './modes.js';
import { colorRow, numberRow, segmentedRow, selectRow, toggleRow } from './controls.js';
import { attachVersionFooter } from './version-footer.js';

const BASE_FONT_OPTIONS = FONT_FAMILIES.map((font) => ({ value: font.id, label: font.label }));

function sortFontOptions(options) {
  return options.slice().sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
}

function parseEm(value, fallback) {
  const numeric = parseFloat(value);
  return Number.isFinite(numeric) ? numeric : fallback;
}

const CUSTOM_COLOR_ROWS = [
  { key: 'bg', label: 'Background' },
  { key: 'text', label: 'Text' },
  { key: 'muted', label: 'Muted text' },
  { key: 'accent', label: 'Accent' },
  { key: 'surface', label: 'Surface' },
];

const THEME_OPTIONS = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'paper', label: 'Paper' },
  { value: 'dark', label: 'Dark' },
  { value: 'oled', label: 'OLED' },
  { value: 'custom', label: 'Custom' },
];

function selectTheme(value) {
  const current = store.get();
  if (value === 'custom' && current.theme !== 'custom') {
    // Seed the custom builder from the theme currently on screen so entering
    // Custom mode is not a jarring jump.
    const preset = THEME_PRESETS[resolveTheme(current.theme)];
    store.set({
      theme: 'custom',
      customTheme: preset
        ? { bg: preset.bg, text: preset.text, muted: preset.muted, accent: preset.accent, surface: preset.surface }
        : current.customTheme,
    });
    return;
  }
  store.set({ theme: value });
}

export function attachSettingsPanel({ container, bridge = null, close } = {}) {
  if (!container) return null;
  container.textContent = '';
  const body = document.createElement('div');
  body.className = 'drawer__body';
  container.append(body);

  const fontRow = selectRow({
    label: 'Font family',
    options: sortFontOptions(BASE_FONT_OPTIONS),
    onChange: (value) => store.set({ fontFamily: value }),
  });

  // Optional custom font name for iOS/Safari where installed fonts cannot be
  // enumerated. Entering a name selects it immediately.
  const customFontRow = (() => {
    const row = document.createElement('div');
    row.className = 'setting setting--text';
    const label = document.createElement('span');
    label.className = 'setting__label';
    label.textContent = 'Custom font name';
    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'setting__input';
    input.placeholder = 'e.g. New York';
    input.setAttribute('aria-label', 'Custom font name');
    input.addEventListener('change', () => {
      const name = sanitizeCustomFont(input.value);
      input.value = name;
      if (name) {
        store.set({ fontFamily: 'custom', customFont: name });
      } else {
        const config = store.get();
        if (config.fontFamily === 'custom') store.set({ fontFamily: 'system-serif', customFont: '' });
        else store.set({ customFont: '' });
      }
    });
    row.append(label, input);
    return {
      el: row,
      set(value) {
        const name = sanitizeCustomFont(value);
        if (document.activeElement !== input) input.value = name;
      },
    };
  })();

  // Desktop Chromium/Tauri: discover installed families on demand, the first
  // time the font selector is opened (queryLocalFonts prompts for permission).
  let localFontsRequested = false;
  async function loadInstalledFonts() {
    if (localFontsRequested || typeof window.queryLocalFonts !== 'function') return;
    localFontsRequested = true;
    try {
      const fonts = await window.queryLocalFonts();
      const families = Array.from(new Set(
        (fonts || [])
          .map((font) => sanitizeCustomFont(font && font.family))
          .filter(Boolean)
      ));
      if (families.length === 0) return;
      const installed = families.map((family) => ({ value: `${LOCAL_FONT_PREFIX}${family}`, label: family }));
      fontRow.setOptions(sortFontOptions([...BASE_FONT_OPTIONS, ...installed]));
      fontRow.set(store.get().fontFamily);
    } catch (err) {
      localFontsRequested = false; // permission dismissed: allow retry next open
    }
  }
  const fontSelect = fontRow.el.querySelector('select');
  if (fontSelect) {
    fontSelect.addEventListener('pointerdown', loadInstalledFonts);
    fontSelect.addEventListener('focus', loadInstalledFonts);
  }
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
    min: 1.1,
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

  const themeRow = selectRow({
    label: 'Theme',
    options: THEME_OPTIONS,
    onChange: (value) => selectTheme(value),
  });
  const customColorRows = CUSTOM_COLOR_ROWS.map(({ key, label }) => colorRow({
    label,
    onChange: (value) => {
      const current = store.get();
      store.set({ customTheme: { ...current.customTheme, [key]: value } });
    },
  }));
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
  const sessionStatsRow = toggleRow({
    label: 'Session gains',
    onChange: (checked) => store.set({ sessionStats: checked }),
  });

  const resetSessionRow = (() => {
    const row = document.createElement('div');
    row.className = 'setting setting--toggle';
    const label = document.createElement('span');
    label.className = 'setting__label';
    label.textContent = 'Session baseline';
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'setting__btn';
    action.textContent = 'Reset session';
    action.addEventListener('click', () => {
      emitter.emit('session-stats:reset');
    });
    row.append(label, action);
    return { el: row };
  })();

  const zenRow = (() => {
    const row = document.createElement('div');
    row.className = 'setting setting--toggle';
    const label = document.createElement('span');
    label.className = 'setting__label';
    label.textContent = 'Reading mode';
    const action = document.createElement('button');
    action.type = 'button';
    action.className = 'setting__btn';
    action.textContent = 'Hide bars';
    action.addEventListener('click', () => {
      toggleZen();
      if (typeof close === 'function') close();
    });
    row.append(label, action);
    return {
      el: row,
      set(active) {
        action.textContent = active ? 'Show bars' : 'Hide bars';
      },
    };
  })();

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
    return section;
  }

  addGroup('Typography', [fontRow, customFontRow, sizeRow, lineHeightRow], true);
  addGroup('Paragraphs & Spacing', [indentRow, gapRow]);
  addGroup('Page Margins', [marginRow]);
  addGroup('Modes & Appearance', [themeRow, typewriterRow, focusRow, dimRow, zenRow]);
  const customGroup = addGroup('Custom Theme', customColorRows);
  customGroup.dataset.group = 'custom-theme';
  addGroup('Behavior & Audio', [spellcheckRow, smartRow, autosaveRow, audioRow, statusRow, sessionStatsRow, resetSessionRow]);

  const versionFooter = attachVersionFooter({ container: body, bridge, close });

  function sync(config = store.get()) {
    fontRow.set(config.fontFamily);
    customFontRow.set(config.customFont);
    sizeRow.set(config.fontSize);
    lineHeightRow.set(config.lineHeight);
    marginRow.set(config.sideMargin);
    indentRow.set(parseEm(config.pIndent, 1.5));
    gapRow.set(parseEm(config.pGap, 0.25));
    spellcheckRow.set(Boolean(config.spellcheck));
    themeRow.set(config.theme);
    const custom = config.customTheme;
    CUSTOM_COLOR_ROWS.forEach(({ key }, index) => customColorRows[index].set(custom[key]));
    customGroup.hidden = config.theme !== 'custom';
    typewriterRow.set(Boolean(config.typewriter));
    focusRow.set(config.focusUnit === 'off' ? 'off' : 'paragraph');
    dimRow.set(Math.round(config.dim * 100));
    smartRow.set(Boolean(config.smartTypography));
    autosaveRow.set(Boolean(config.autosave));
    audioRow.set(!config.muted);
    statusRow.set(Boolean(config.statusBar));
    sessionStatsRow.set(Boolean(config.sessionStats));
    zenRow.set(isZen());
  }

  sync();
  const offConfig = emitter.on('config', (config) => sync(config));
  const offTheme = emitter.on('theme', () => sync(store.get()));
  const offZen = emitter.on('zen:change', () => sync(store.get()));

  return {
    el: container,
    sync,
    destroy() {
      offConfig();
      offTheme();
      offZen();
      if (versionFooter) versionFooter.destroy();
      container.textContent = '';
    },
  };
}
