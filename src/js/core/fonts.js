/**
 * fonts.js — curated system font stacks available on Windows and iOS.
 * Pure data: no DOM access, safe to import from tests.
 */

export const DEFAULT_FONT_ID = 'system-serif';

export const FONT_FAMILIES = Object.freeze([
  Object.freeze({
    id: 'system-serif',
    label: 'System Serif',
    stack: 'ui-serif, "New York", "Iowan Old Style", "Palatino Linotype", Palatino, Georgia, "Times New Roman", serif',
  }),
  Object.freeze({
    id: 'georgia',
    label: 'Georgia',
    stack: 'Georgia, "Times New Roman", serif',
  }),
  Object.freeze({
    id: 'charter',
    label: 'Charter',
    stack: 'Charter, "Bitstream Charter", "Sitka Text", Cambria, Georgia, serif',
  }),
  Object.freeze({
    id: 'iowan',
    label: 'Iowan Old Style',
    stack: '"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif',
  }),
  Object.freeze({
    id: 'palatino',
    label: 'Palatino',
    stack: '"Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif',
  }),
  Object.freeze({
    id: 'system-sans',
    label: 'System Sans',
    stack: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  }),
  Object.freeze({
    id: 'consolas',
    label: 'Consolas',
    stack: 'Consolas, Menlo, "SF Mono", "Courier New", monospace',
  }),
  Object.freeze({
    id: 'menlo',
    label: 'Menlo',
    stack: 'Menlo, Consolas, "Courier New", monospace',
  }),
]);

const BY_ID = new Map(FONT_FAMILIES.map((font) => [font.id, font]));

export function isFontId(id) {
  return BY_ID.has(id);
}

export function fontStack(id) {
  const font = BY_ID.get(id) || BY_ID.get(DEFAULT_FONT_ID);
  return font.stack;
}
