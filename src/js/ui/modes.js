/**
 * modes.js — view-mode toggles persisted in the store, plus the sync between
 * persisted config and the root mode classes used by CSS.
 *
 * focusUnit 'paragraph' | 'sentence' | 'off': v1 implements paragraph focus;
 * 'sentence' is reserved (focus.js treats any non-off value as paragraph
 * focus for now).
 *
 * Reading mode (zen) is intentionally ephemeral: a reload always restores the
 * chrome so nobody can get stranded in a hidden-bar state.
 */

import { emitter } from '../core/emitter.js';
import { store } from '../core/store.js';

let zen = false;

export function isZen() {
  return zen;
}

export function setZen(enabled) {
  const next = Boolean(enabled);
  if (next === zen) return zen;
  zen = next;
  document.documentElement.classList.toggle('zen-mode', zen);
  emitter.emit('zen:change', { zen });
  return zen;
}

export function toggleZen() {
  return setZen(!zen);
}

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
  root.classList.toggle('zen-mode', zen);
}
