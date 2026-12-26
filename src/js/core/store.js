/**
 * store.js — single persisted JSON config plus application of its values to
 * CSS custom properties and the document theme. UI state only; no document
 * text lives here.
 *
 * Config shape (pureline.config.v1):
 *   theme           'auto' | 'light' | 'paper' | 'dark' | 'oled' | 'custom'
 *   customTheme     { bg, text, muted, accent, surface } hex colors (theme 'custom')
 *   fontFamily      id from core/fonts.js, 'custom' or 'local:<family>' (default 'system-serif')
 *   customFont      custom CSS font-family name used when fontFamily is 'custom'
 *   pGap            CSS length (default '0.25em')
 *   pIndent         CSS length (default '1.5em', first-line indent on every paragraph)
 *   fontSize        number, px
 *   lineHeight      number, 1.1..2.5
 *   sideMargin      number, 0..25 vw
 *   dim             number, 0.1..0.9 (opacity of inactive paragraphs in focus mode)
 *   focusUnit       'paragraph' | 'sentence' | 'off'  (sentence reserved; v1 implements paragraph)
 *   typewriter      boolean
 *   muted           boolean
 *   spellcheck      boolean (default false)
 *   smartTypography boolean (default true)
 *   autosave        boolean (default true; bound files only)
 *   statusBar       boolean (default true)
 *   sessionStats    boolean (default false; show session word/time gains)
 */

import { emitter } from './emitter.js';
import { DEFAULT_FONT_ID, fontStack, sanitizeCustomFont, sanitizeFontFamily } from './fonts.js';

export const STORAGE_KEY = 'pureline.config.v1';

/** Built-in theme presets; mirrored by the first-paint guard in index.html. */
export const THEME_PRESETS = Object.freeze({
  light: Object.freeze({ scheme: 'light', bg: '#f3efe6', surface: '#ebe6da', text: '#26231e', muted: '#7b7468', accent: '#8c5a2c' }),
  paper: Object.freeze({ scheme: 'light', bg: '#f2e7d5', surface: '#e9dcc6', text: '#33291c', muted: '#7a6a55', accent: '#9c5b24' }),
  dark: Object.freeze({ scheme: 'dark', bg: '#1b1c1e', surface: '#242629', text: '#dad6cd', muted: '#8f8b82', accent: '#d39a6a' }),
  oled: Object.freeze({ scheme: 'dark', bg: '#000000', surface: '#0c0c0d', text: '#f0efe9', muted: '#96948e', accent: '#d39a6a' }),
});

/** Order used by the Mod+Shift+D theme cycle shortcut. */
export const THEME_CYCLE = Object.freeze(['light', 'paper', 'dark', 'oled']);

export const CUSTOM_THEME_DEFAULTS = Object.freeze({
  bg: '#f3efe6',
  text: '#26231e',
  muted: '#7b7468',
  accent: '#8c5a2c',
  surface: '#ebe6da',
});

export const CUSTOM_THEME_PROPS = Object.freeze([
  '--bg',
  '--bg-raised',
  '--ink',
  '--ink-soft',
  '--ink-faint',
  '--rule',
  '--accent',
  '--selection',
  '--danger',
]);

export const DEFAULT_CONFIG = Object.freeze({
  theme: 'auto',
  customTheme: CUSTOM_THEME_DEFAULTS,
  fontFamily: DEFAULT_FONT_ID,
  customFont: '',
  pGap: '0.25em',
  pIndent: '1.5em',
  fontSize: 19,
  lineHeight: 1.7,
  sideMargin: 6,
  dim: 0.28,
  focusUnit: 'off',
  typewriter: false,
  muted: false,
  spellcheck: false,
  smartTypography: true,
  autosave: true,
  statusBar: true,
  sessionStats: false,
});

const LENGTH_LIMITS = {
  pGap: { em: 3 },
  pIndent: { em: 5 },
};

const RANGES = {
  fontSize: [12, 36],
  lineHeight: [1.1, 2.5],
  sideMargin: [0, 25],
  dim: [0.1, 0.9],
};

const BOOLEAN_KEYS = ['typewriter', 'muted', 'spellcheck', 'smartTypography', 'autosave', 'statusBar', 'sessionStats'];

const THEMES = new Set(['auto', 'light', 'paper', 'dark', 'oled', 'custom']);
const LEGACY_THEME_ALIASES = { system: 'auto', sepia: 'paper' };
const FOCUS_UNITS = new Set(['paragraph', 'sentence', 'off']);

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

/** Normalizes #rgb/#rrggbb to lowercase #rrggbb, or returns null. */
export function sanitizeHexColor(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (/^#[0-9a-f]{6}$/i.test(trimmed)) return trimmed.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

/** Sanitizes custom theme colors, falling back per-key to the defaults. */
export function sanitizeCustomTheme(raw) {
  const out = { ...CUSTOM_THEME_DEFAULTS };
  if (!raw || typeof raw !== 'object') return out;
  for (const key of Object.keys(CUSTOM_THEME_DEFAULTS)) {
    const normalized = sanitizeHexColor(raw[key]);
    if (normalized) out[key] = normalized;
  }
  return out;
}

function relativeLuminance(hex) {
  const value = sanitizeHexColor(hex) || '#ffffff';
  const channel = (start) => {
    const c = parseInt(value.slice(start, start + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
}

/**
 * Resolves a config theme to the concrete theme applied to the document.
 * 'auto' follows the system light/dark preference; presets and 'custom' pass
 * through unchanged.
 */
export function resolveTheme(theme, prefersDarkValue = prefersDark()) {
  if (theme === 'auto') return prefersDarkValue ? 'dark' : 'light';
  if (THEMES.has(theme)) return theme;
  return prefersDarkValue ? 'dark' : 'light';
}

/**
 * Returns the CSS custom properties, color-scheme and theme-color for a
 * resolved theme. Presets rely on tokens.css; custom computes inline overrides.
 */
export function themeApplication(theme, customTheme) {
  if (theme === 'custom') {
    const colors = sanitizeCustomTheme(customTheme);
    const scheme = relativeLuminance(colors.bg) < 0.35 ? 'dark' : 'light';
    return {
      scheme,
      metaColor: colors.bg,
      vars: {
        '--bg': colors.bg,
        '--bg-raised': colors.surface,
        '--ink': colors.text,
        '--ink-soft': colors.muted,
        '--ink-faint': `color-mix(in srgb, ${colors.muted} 62%, ${colors.bg})`,
        '--rule': `color-mix(in srgb, ${colors.text} 12%, transparent)`,
        '--accent': colors.accent,
        '--selection': `color-mix(in srgb, ${colors.accent} 24%, transparent)`,
        '--danger': scheme === 'dark' ? '#e07a66' : '#b3412f',
      },
    };
  }
  const preset = THEME_PRESETS[theme] || THEME_PRESETS.light;
  return { scheme: preset.scheme, metaColor: preset.bg, vars: {} };
}

/** Returns a clean, complete config object; unknown keys are dropped. */
export function sanitizeConfig(raw) {
  const out = { ...DEFAULT_CONFIG };
  if (!raw || typeof raw !== 'object') return out;
  const rawTheme = LEGACY_THEME_ALIASES[raw.theme] || raw.theme;
  if (THEMES.has(rawTheme)) out.theme = rawTheme;
  out.customTheme = sanitizeCustomTheme(raw.customTheme);
  const fontFamily = sanitizeFontFamily(raw.fontFamily);
  if (fontFamily) out.fontFamily = fontFamily;
  out.customFont = sanitizeCustomFont(raw.customFont);
  out.pGap = sanitizeLength(raw.pGap, 'pGap');
  out.pIndent = sanitizeLength(raw.pIndent, 'pIndent');
  for (const key of Object.keys(RANGES)) {
    const value = raw[key];
    if (typeof value === 'number' && Number.isFinite(value)) {
      out[key] = clamp(value, RANGES[key]);
    }
  }
  if (FOCUS_UNITS.has(raw.focusUnit)) out.focusUnit = raw.focusUnit;
  for (const key of BOOLEAN_KEYS) {
    if (typeof raw[key] === 'boolean') out[key] = raw[key];
  }
  return out;
}

function read() {
  try {
    if (typeof window !== 'undefined' && typeof window.__purelineInitialConfig === 'string' && window.__purelineInitialConfig) {
      return sanitizeConfig(JSON.parse(window.__purelineInitialConfig));
    }
  } catch (err) {
    /* fall through to localStorage */
  }
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return sanitizeConfig(raw ? JSON.parse(raw) : null);
  } catch (err) {
    return { ...DEFAULT_CONFIG };
  }
}

function persist() {
  const serialized = JSON.stringify(config);
  try {
    localStorage.setItem(STORAGE_KEY, serialized);
  } catch (err) {
    /* storage unavailable (private mode, file:// restrictions) — run in memory */
  }
  try {
    const api = typeof window !== 'undefined' ? window.__pureline : null;
    if (api && typeof api.saveConfig === 'function') api.saveConfig(serialized);
  } catch (err) {
    /* host config persistence is best-effort */
  }
}

function prefersDark() {
  return Boolean(typeof window !== 'undefined' && window.matchMedia
    && window.matchMedia('(prefers-color-scheme: dark)').matches);
}

/**
 * Writes config to CSS custom properties / data-theme. Returns the resolved
 * concrete theme ('light' | 'paper' | 'dark' | 'oled' | 'custom').
 */
export function applyConfig(next = config) {
  const root = document.documentElement;
  const resolved = resolveTheme(next.theme);
  const theme = themeApplication(resolved, next.customTheme);
  root.dataset.theme = resolved;
  if (resolved === 'custom') {
    for (const prop of CUSTOM_THEME_PROPS) root.style.removeProperty(prop);
    for (const [prop, value] of Object.entries(theme.vars)) root.style.setProperty(prop, value);
    root.style.colorScheme = theme.scheme;
  } else {
    for (const prop of CUSTOM_THEME_PROPS) root.style.removeProperty(prop);
    root.style.colorScheme = '';
  }
  root.style.setProperty('--font-editor', fontStack(next.fontFamily, next.customFont));
  root.style.setProperty('--p-gap', next.pGap);
  root.style.setProperty('--p-indent', next.pIndent);
  root.style.setProperty('--font-size', `${next.fontSize}px`);
  root.style.setProperty('--line-height', String(next.lineHeight));
  root.style.setProperty('--side-margin', `${next.sideMargin}vw`);
  root.style.setProperty('--dim', String(next.dim));
  const editor = document.getElementById('editor');
  if (editor) {
    const spellcheck = Boolean(next.spellcheck);
    editor.spellcheck = spellcheck;
    editor.setAttribute('spellcheck', spellcheck ? 'true' : 'false');
  }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme.metaColor);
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
    const next = sanitizeConfig({ ...config, ...patch });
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
