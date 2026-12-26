/**
 * topbar.js — minimal always-visible top bar: Files trigger, centred filename
 * with save dot/status, and Settings trigger. Owns only identity/status
 * reflection and trigger clicks; drawer state lives in ui/drawer.js.
 */

import { emitter } from '../core/emitter.js';
import { isZen, toggleZen } from './modes.js';

const SAVE_LABELS = {
  new: '',
  clean: 'Saved',
  dirty: 'Unsaved',
  saving: 'Saving…',
  error: 'Not saved',
};

const TYPING_DIM_MS = 1200;

export function attachTopbar({ onToggle } = {}) {
  const bar = document.getElementById('topbar');
  if (!bar) return null;
  const nameEl = document.getElementById('doc-name');
  const dotEl = document.getElementById('save-dot');
  const statusEl = document.getElementById('save-status');
  const docEl = bar.querySelector('.topbar__doc');
  const triggers = Array.from(bar.querySelectorAll('[data-drawer]'));
  const editor = document.getElementById('editor');
  let typingTimer = 0;
  const listeners = new AbortController();

  function reveal() {
    if (typingTimer) {
      window.clearTimeout(typingTimer);
      typingTimer = 0;
    }
    bar.dataset.typing = 'false';
  }

  function onInput() {
    bar.dataset.typing = 'true';
    if (typingTimer) window.clearTimeout(typingTimer);
    typingTimer = window.setTimeout(() => {
      typingTimer = 0;
      bar.dataset.typing = 'false';
    }, TYPING_DIM_MS);
  }

  const onRevealPointer = () => {
    if (bar.dataset.typing === 'true') reveal();
  };
  const onRevealKey = (event) => {
    if (event.key === 'Escape') reveal();
  };

  function onClick(event) {
    const trigger = event.target && event.target.closest ? event.target.closest('[data-drawer]') : null;
    if (!trigger || !bar.contains(trigger)) return;
    const side = trigger.dataset.drawer;
    const source = event.detail === 0 ? 'keyboard' : 'pointer';
    if (typeof onToggle === 'function') onToggle(side, { source });
  }

  function onDocClick(event) {
    event.preventDefault();
    toggleZen();
  }

  function syncZen(zen) {
    if (docEl) docEl.setAttribute('aria-pressed', zen ? 'true' : 'false');
  }

  if (editor) editor.addEventListener('input', onInput);
  if (docEl) {
    docEl.addEventListener('click', onDocClick);
    syncZen(isZen());
  }
  bar.addEventListener('click', onClick);
  window.addEventListener('pointerdown', onRevealPointer, { signal: listeners.signal });
  window.addEventListener('pointermove', onRevealPointer, { passive: true, signal: listeners.signal });
  window.addEventListener('keydown', onRevealKey, { signal: listeners.signal });

  for (const trigger of triggers) trigger.setAttribute('aria-expanded', 'false');

  const offZen = emitter.on('zen:change', ({ zen }) => syncZen(zen));
  const offDrawer = emitter.on('drawer:change', ({ side }) => {
    for (const trigger of triggers) {
      trigger.setAttribute('aria-expanded', trigger.dataset.drawer === side ? 'true' : 'false');
    }
    if (side != null) reveal();
  });

  return {
    el: bar,
    setFileName(name) {
      const label = name && String(name).trim() ? String(name) : 'Untitled';
      if (nameEl) nameEl.textContent = label;
      document.title = label === 'Untitled' ? 'pureline' : `${label} — pureline`;
    },
    setSaveState(state) {
      const key = Object.prototype.hasOwnProperty.call(SAVE_LABELS, state) ? state : 'new';
      if (dotEl) dotEl.dataset.state = key === 'new' || key === 'clean' ? 'idle' : key;
      if (statusEl) {
        statusEl.dataset.state = key;
        statusEl.textContent = SAVE_LABELS[key];
      }
    },
    destroy() {
      if (typingTimer) window.clearTimeout(typingTimer);
      if (editor) editor.removeEventListener('input', onInput);
      if (docEl) docEl.removeEventListener('click', onDocClick);
      listeners.abort();
      bar.removeEventListener('click', onClick);
      offDrawer();
      offZen();
    },
  };
}
