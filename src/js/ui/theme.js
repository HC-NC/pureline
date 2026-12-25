/**
 * theme.js — switches explicitly between the two themes. The choice is
 * persisted by the store (theme: 'light' | 'dark'); 'auto' remains the
 * default used by the first-paint guard and store resolution.
 */

import { store } from '../core/store.js';

export function toggleTheme() {
  const current = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  store.set({ theme: current === 'dark' ? 'light' : 'dark' });
}
