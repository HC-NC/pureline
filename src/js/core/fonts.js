/**
 * fonts.js — curated system font stacks plus custom / installed font names.
 * Pure data and helpers: no DOM access, safe to import from tests.
 */

export const DEFAULT_FONT_ID = 'system-serif';
export const CUSTOM_FONT_ID = 'custom';
export const LOCAL_FONT_PREFIX = 'local:';
export const CUSTOM_FONT_MAX = 64;

const DEFAULT_STACK = 'ui-serif, "New York", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif';

export const FONT_FAMILIES = Object.freeze([
  Object.freeze({ id: 'system-serif', label: 'System Serif', stack: DEFAULT_STACK }),
  Object.freeze({ id: 'georgia', label: 'Georgia', stack: 'Georgia, "Times New Roman", serif' }),
  Object.freeze({ id: 'charter', label: 'Charter', stack: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif' }),
  Object.freeze({ id: 'iowan', label: 'Iowan Old Style', stack: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif' }),
  Object.freeze({ id: 'palatino', label: 'Palatino', stack: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif' }),
  Object.freeze({ id: 'baskerville', label: 'Baskerville', stack: 'Baskerville, "Libre Baskerville", "Times New Roman", serif' }),
  Object.freeze({ id: 'didot', label: 'Didot', stack: 'Didot, "Bodoni 72", "Times New Roman", serif' }),
  Object.freeze({ id: 'hoefler', label: 'Hoefler Text', stack: '"Hoefler Text", "Palatino Linotype", Georgia, serif' }),
  Object.freeze({ id: 'times', label: 'Times New Roman', stack: '"Times New Roman", Times, serif' }),
  Object.freeze({ id: 'system-sans', label: 'System Sans', stack: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif' }),
  Object.freeze({ id: 'avenir', label: 'Avenir Next', stack: '"Avenir Next", Avenir, "Helvetica Neue", Arial, sans-serif' }),
  Object.freeze({ id: 'helvetica', label: 'Helvetica Neue', stack: '"Helvetica Neue", Helvetica, Arial, sans-serif' }),
  Object.freeze({ id: 'futura', label: 'Futura', stack: 'Futura, "Trebuchet MS", Arial, sans-serif' }),
  Object.freeze({ id: 'optima', label: 'Optima', stack: 'Optima, "Segoe UI", Arial, sans-serif' }),
  Object.freeze({ id: 'gill-sans', label: 'Gill Sans', stack: '"Gill Sans", "Gill Sans MT", Calibri, sans-serif' }),
  Object.freeze({ id: 'consolas', label: 'Consolas', stack: 'Consolas, Menlo, "SF Mono", "Courier New", monospace' }),
  Object.freeze({ id: 'menlo', label: 'Menlo', stack: 'Menlo, Consolas, "Courier New", monospace' }),
  Object.freeze({ id: 'sf-mono', label: 'SF Mono', stack: '"SF Mono", Menlo, Consolas, monospace' }),
  Object.freeze({ id: 'courier', label: 'Courier', stack: 'Courier, "Courier New", monospace' }),
  Object.freeze({ id: 'custom', label: 'Custom…', stack: DEFAULT_STACK }),
]);

const BY_ID = new Map(FONT_FAMILIES.map((font) => [font.id, font]));

/** Strips characters that could break a CSS font-family string. */
export function sanitizeCustomFont(raw) {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\\"'`;{}<>()]/g, '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CUSTOM_FONT_MAX)
    .trim();
}

/** Returns a valid curated id, 'custom', or 'local:<family>'; otherwise null. */
export function sanitizeFontFamily(raw) {
  if (typeof raw !== 'string') return null;
  const value = raw.trim();
  if (BY_ID.has(value)) return value;
  if (value.startsWith(LOCAL_FONT_PREFIX)) {
    const rawFamily = value.slice(LOCAL_FONT_PREFIX.length);
    const family = sanitizeCustomFont(rawFamily);
    return family && family === rawFamily.trim() ? LOCAL_FONT_PREFIX + family : null;
  }
  return null;
}

export function isFontId(id) {
  return sanitizeFontFamily(id) !== null;
}

function quoteFamily(family) {
  return `"${family.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

export function fontStack(id, customFont = '') {
  const value = sanitizeFontFamily(id);
  if (value === CUSTOM_FONT_ID) {
    const name = sanitizeCustomFont(customFont);
    return name ? `${quoteFamily(name)}, ${DEFAULT_STACK}` : DEFAULT_STACK;
  }
  if (value && value.startsWith(LOCAL_FONT_PREFIX)) {
    const family = value.slice(LOCAL_FONT_PREFIX.length);
    return `${quoteFamily(family)}, ${DEFAULT_STACK}`;
  }
  const font = BY_ID.get(value) || BY_ID.get(DEFAULT_FONT_ID);
  return font.stack;
}
