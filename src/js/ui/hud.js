/**
 * hud.js — the always-visible, subtle top overlay:
 *   filename · subtle save dot/status · text triggers New / Open / Theme / Focus / Audio
 *
 * The HUD stays visible at low opacity and brightens on hover, keyboard focus,
 * or touch; it dims again after inactivity or when tapping/clicking outside.
 * Escape is handled by shortcuts.js.
 */

import { emitter } from '../core/emitter.js';
import { store } from '../core/store.js';

const SAVE_LABELS = {
  new: 'New',
  clean: 'Saved',
  dirty: 'Unsaved',
  saving: 'Saving…',
  error: 'Not saved',
};

const SHOW_MS = 2800;
const TAP_SHOW_MS = 4000;
const HOVER_LEAVE_MS = 700;
const AFTER_ACTION_MS = 1600;

export function attachHud({ actions = {} } = {}) {
  const hud = document.getElementById('hud');
  if (!hud) return null;
  const edge = document.getElementById('hud-edge');
  const nameEl = document.getElementById('doc-name');
  const dotEl = document.getElementById('save-dot');
  const statusEl = document.getElementById('save-status');

  let hideTimer = 0;
  let hovered = false;
  let keyboardFocus = false;
  let keyboardNav = false;

  const isOpen = () => hud.dataset.open === 'true';

  function clearTimer() {
    if (hideTimer) {
      window.clearTimeout(hideTimer);
      hideTimer = 0;
    }
  }

  function scheduleHide(delay = SHOW_MS) {
    clearTimer();
    if (hovered || keyboardFocus) return;
    hideTimer = window.setTimeout(hide, delay);
  }

  function show({ autoHide = true, delay = SHOW_MS } = {}) {
    if (!isOpen()) {
      hud.dataset.open = 'true';
      hud.setAttribute('aria-hidden', 'false');
      emitter.emit('hud:open');
    }
    if (autoHide) scheduleHide(delay);
    else clearTimer();
  }

  function hide() {
    clearTimer();
    hovered = false;
    keyboardFocus = false;
    if (!isOpen()) return;
    hud.dataset.open = 'false';
    const active = document.activeElement;
    if (active && hud.contains(active) && typeof active.blur === 'function') active.blur();
    emitter.emit('hud:close');
  }

  // --- reveal via the top edge strip -------------------------------------
  const onEdgePointerEnter = (event) => {
    if (event.pointerType === 'touch') return;
    show({ autoHide: true });
  };
  const onEdgePointerDown = (event) => {
    event.preventDefault();
    show({ autoHide: true, delay: TAP_SHOW_MS });
  };

  // --- keep bright while pointer is inside / while keyboard focus is inside -
  const onHudPointerEnter = (event) => {
    if (event.pointerType === 'touch') return;
    hovered = true;
    clearTimer();
    show({ autoHide: false });
  };
  const onHudPointerLeave = (event) => {
    if (event.pointerType === 'touch') return;
    hovered = false;
    if (isOpen()) scheduleHide(HOVER_LEAVE_MS);
  };
  const onHudPointerDown = (event) => {
    if (event.pointerType === 'mouse') return;
    show({ autoHide: true, delay: TAP_SHOW_MS });
  };
  const onHudFocusIn = () => {
    if (!keyboardNav) return;
    keyboardFocus = true;
    show({ autoHide: false });
  };
  const onHudFocusOut = (event) => {
    if (hud.contains(event.relatedTarget)) return;
    keyboardFocus = false;
    if (isOpen()) scheduleHide(1200);
  };

  // --- actions ------------------------------------------------------------
  const onClick = (event) => {
    const button = event.target && event.target.closest ? event.target.closest('[data-action]') : null;
    if (!button || !hud.contains(button)) return;
    const action = button.dataset.action;
    if (action === 'open') hide();
    const run = actions[action];
    if (typeof run === 'function') run(button, api);
    if (isOpen()) scheduleHide(AFTER_ACTION_MS);
  };

  const onGlobalKeyDown = () => {
    keyboardNav = true;
  };
  const onGlobalPointerDown = (event) => {
    keyboardNav = false;
    if (!isOpen()) return;
    if (hud.contains(event.target)) return;
    if (edge && edge.contains(event.target)) return;
    hide();
  };

  // --- state reflection ---------------------------------------------------
  function setPressed(action, pressed) {
    const button = hud.querySelector(`[data-action="${action}"]`);
    if (button) button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  }

  function syncButtons() {
    const config = store.get();
    setPressed('focus', config.focusUnit !== 'off');
    setPressed('audio', !config.muted);
    setPressed('theme', document.documentElement.dataset.theme === 'dark');
  }

  if (edge) {
    edge.addEventListener('pointerenter', onEdgePointerEnter);
    edge.addEventListener('pointerdown', onEdgePointerDown);
  }
  hud.addEventListener('pointerenter', onHudPointerEnter);
  hud.addEventListener('pointerleave', onHudPointerLeave);
  hud.addEventListener('pointerdown', onHudPointerDown);
  hud.addEventListener('focusin', onHudFocusIn);
  hud.addEventListener('focusout', onHudFocusOut);
  hud.addEventListener('click', onClick);
  window.addEventListener('keydown', onGlobalKeyDown, true);
  window.addEventListener('pointerdown', onGlobalPointerDown, true);

  const offs = [emitter.on('config', syncButtons), emitter.on('theme', syncButtons)];
  syncButtons();

  const api = {
    show,
    hide,
    toggle() {
      if (isOpen()) hide();
      else show({ autoHide: true });
    },
    isOpen,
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
      clearTimer();
      if (edge) {
        edge.removeEventListener('pointerenter', onEdgePointerEnter);
        edge.removeEventListener('pointerdown', onEdgePointerDown);
      }
      hud.removeEventListener('pointerenter', onHudPointerEnter);
      hud.removeEventListener('pointerleave', onHudPointerLeave);
      hud.removeEventListener('pointerdown', onHudPointerDown);
      hud.removeEventListener('focusin', onHudFocusIn);
      hud.removeEventListener('focusout', onHudFocusOut);
      hud.removeEventListener('click', onClick);
      window.removeEventListener('keydown', onGlobalKeyDown, true);
      window.removeEventListener('pointerdown', onGlobalPointerDown, true);
      for (const off of offs) off();
    },
  };

  return api;
}
