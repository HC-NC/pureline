/**
 * modes.js — view-mode toggles persisted in the store, plus the sync between
 * persisted config and the root mode classes used by CSS.
 *
 * focusUnit 'paragraph' | 'sentence' | 'off': v1 implements paragraph focus;
 * 'sentence' is reserved (focus.js treats any non-off value as paragraph
 * focus for now).
 */

import { store } from '../core/store.js';

export function toggleFocus() {
  store.set({ focusUnit: store.get('focusUnit') === 'off' ? 'paragraph' : 'off' });
}

export function toggleTypewriter() {
  store.set({ typewriter: !store.get('typewriter') });
}

export function toggleAudio() {
  store.set({ muted: !store.get('muted') });
}

export function applyModeClasses(config = store.get()) {
  const root = document.documentElement;
  root.classList.toggle('focus-mode', config.focusUnit !== 'off');
  root.classList.toggle('typewriter-mode', Boolean(config.typewriter));
  root.classList.toggle('audio-muted', Boolean(config.muted));
}
