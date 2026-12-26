/**
 * theme.js — cycles the explicit theme presets and persists the choice.
 * Mod+Shift+D walks light → paper → dark → oled → light; a custom theme
 * returns to light. 'auto' remains the default in the store and Settings.
 */

import { store } from '../core/store.js';
import { THEME_CYCLE } from '../core/store.js';

/** Next concrete theme in the Mod+Shift+D cycle. */
export function nextTheme(current) {
  const index = THEME_CYCLE.indexOf(current);
  if (index === -1) return THEME_CYCLE[0];
  return THEME_CYCLE[(index + 1) % THEME_CYCLE.length];
}

export function toggleTheme() {
  const current = store.get().theme;
  store.set({ theme: nextTheme(current) });
}
