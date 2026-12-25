/**
 * store.js — single persisted JSON config plus application of its values to
 * CSS custom properties and the document theme. UI state only; no document
 * text lives here.
 *
 * Config shape (pureline.config.v1):
 *   theme       'auto' | 'light' | 'dark'
 *   pGap        CSS length (default '0.25em')
 *   pIndent     CSS length (default '1.5em', first-line indent on every paragraph)
 *   fontSize    number, px
 *   columnWidth number, rem
 *   dim         number, 0..1 (opacity of inactive paragraphs in focus mode)
 *   focusUnit   'paragraph' | 'sentence' | 'off'  (sentence reserved; v1 implements paragraph)
 *   typewriter  boolean
 *   muted       boolean
 *   spellcheck  boolean (default false)
 */

import { emitter } from './emitter.js';

export const STORAGE_KEY = 'pureline.config.v1';

export const DEFAULT_CONFIG = Object.freeze({
  theme: 'auto',
  pGap: '0.25em',
  pIndent: '1.5em',
  fontSize: 19,
  columnWidth: 34,
  dim: 0.28,
  focusUnit: 'off',
  typewriter: false,
  muted: false,
  spellcheck: false,
});

const LENGTH_LIMITS = {
  pGap: { em: 2 },
  pIndent: { em: 4 },
};

const RANGES = {
  fontSize: [15, 28],
  columnWidth: [24, 52],
  dim: [0.1, 0.8],
};

const THEMES = new Set(['auto', 'light', 'dark']);
const FOCUS_UNITS = new Set(['paragraph', 'sentence', 'off']);
const THEME_COLORS = { light: '#f3efe6', dark: '#1b1c1e' };

let config = { ...DEFAULT_CONFIG };
let mediaQuery = null;

function clamp(value, [min, max]) {
  return Math.min(max, Math.max(min, value));
}

function sanitizeLength(raw, key) {
  const fallback = DEFAULT_CONFIG[key];
  const maxEm = LENGTH_LIMITS[key].em;
  // Legacy numeric config values were interpreted as em.
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    const value = clamp(raw, [0, maxEm]);
    return `${Math.round(value * 10000) / 10000}em`;
  }
  if (typeof raw === 'string') {
    const match = /^\s*(-?\d*\.?\d+)(em|rem|px)\s*$/.exec(raw);
    if (match) {
      const unit = match[2];
      const max = unit === 'px' ? maxEm * 48 : maxEm;
      const value = clamp(Number(match[1]), [0, max]);
      if (Number.isFinite(value)) return `${Math.round(value * 10000) / 10000}${unit}`;
    }
  }
  return fallback;
}

function sanitize(raw) {
  const out = { ...DEFAULT_CONFIG };
  if (!raw || typeof raw !== 'object') return out;
  if (THEMES.has(raw.theme)) out.theme = raw.theme;
  out.pGap = sanitizeLength(raw.pGap, 'pGap');
  out.pIndent = sanitizeLength(raw.pIndent, 'pIndent');
  for (const key of Object.keys(RANGES)) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = clamp(value, RANGES[key]);
    }
  }
  if (FOCUS_UNITS.has(raw.focusUnit)) out.focusUnit = raw.focusUnit;
  if (typeof raw.typewriter === 'boolean') out.typewriter = raw.typewriter;
  if (typeof raw.muted === 'boolean') out.muted = raw.muted;
  if (typeof raw.spellcheck === 'boolean') out.spellcheck = raw.spellcheck;
  return out;
}

function read() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return sanitize(raw ? JSON.parse(raw) : null);
  } catch (err) {
    return { ...DEFAULT_CONFIG };
  }
}

function persist() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    /* storage unavailable (private mode, file:// restrictions) — run in memory */
  }
}

function prefersDark() {
  return Boolean(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

function resolveTheme(theme) {
  if (theme === 'light' || theme === 'dark') return theme;
  return prefersDark() ? 'dark' : 'light';
}

/**
 * Writes config to CSS custom properties / data-theme. Returns the resolved
 * concrete theme ('light' | 'dark').
 */
export function applyConfig(next = config) {
  const root = document.documentElement;
  const resolved = resolveTheme(next.theme);
  root.dataset.theme = resolved;
  root.style.setProperty('--p-gap', next.pGap);
  root.style.setProperty('--p-indent', next.pIndent);
  root.style.setProperty('--font-size', `${next.fontSize}px`);
  root.style.setProperty('--column-width', `${next.columnWidth}rem`);
  root.style.setProperty('--dim', String(next.dim));
  const editor = document.getElementById('editor');
  if (editor) {
    const spellcheck = Boolean(next.spellcheck);
    editor.spellcheck = spellcheck;
    editor.setAttribute('spellcheck', spellcheck ? 'true' : 'false');
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', THEME_COLORS[resolved]);
  return resolved;
}

export const store = {
  get config() {
    return { ...config };
  },

  get(key) {
    return key === undefined ? { ...config } : config[key];
  },

  /** Loads persisted config, applies it, and listens for system theme changes. */
  init() {
    config = read();
    applyConfig(config);
    if (window.matchMedia && !mediaQuery) {
      mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
      const onChange = () => {
        if (config.theme !== 'auto') return;
        applyConfig(config);
        emitter.emit('theme', { theme: document.documentElement.dataset.theme });
      };
      if (mediaQuery.addEventListener) mediaQuery.addEventListener('change', onChange);
      else if (mediaQuery.addListener) mediaQuery.addListener(onChange);
    }
    emitter.emit('config', { ...config });
    return { ...config };
  },

  /** Merges a patch into config, persists it, and emits 'config' (+ 'theme' when the concrete theme changed). */
  set(patch) {
    const next = sanitize({ ...config, ...patch });
    const changed = Object.keys(next).some((key) => next[key] !== config[key]);
    if (!changed) return { ...config };
    const previousTheme = resolveTheme(config.theme);
    config = next;
    const resolved = applyConfig(config);
    persist();
    emitter.emit('config', { ...config });
    if (resolved !== previousTheme) emitter.emit('theme', { theme: resolved });
    return { ...config };
  },
};
