/**
 * drawer.js — generic overlay drawer controller for the Files and Settings
 * panels. Only one drawer is open at a time. The editor is made inert while a
 * normal (non-peek) drawer is open; closing restores the logical caret.
 */

import { emitter } from '../core/emitter.js';
import { restoreCaret, saveCaret } from '../editor/caret.js';

const FOCUSABLE = [
  'button:not([disabled])',
  '[href]',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

export function attachDrawer({ panels = {}, scrim, editor }) {
  let openSide = null;
  let source = null;
  let savedCaret = null;
  let previousFocus = null;

  function panelFor(side) {
    return panels[side] || null;
  }

  function setElementInert(element, value) {
    if (!element) return;
    if ('inert' in element) element.inert = value;
    if (value) element.setAttribute('inert', '');
    else element.removeAttribute('inert');
  }

  function setPanelOpen(side, open) {
    const panel = panelFor(side);
    if (!panel) return;
    panel.dataset.open = open ? 'true' : 'false';
    panel.setAttribute('aria-hidden', open ? 'false' : 'true');
    setElementInert(panel, !open);
  }

  function setScrim(visible, progress) {
    if (!scrim) return;
    scrim.dataset.visible = visible ? 'true' : 'false';
    scrim.setAttribute('aria-hidden', visible ? 'false' : 'true');
    scrim.style.opacity = typeof progress === 'number' ? String(progress) : '';
  }

  function setInert(value) {
    setElementInert(editor, value);
  }

  function focusPanel(side) {
    const panel = panelFor(side);
    if (!panel) return;
    const focusable = panel.querySelector(FOCUSABLE);
    const target = focusable || panel;
    try {
      target.focus({ preventScroll: true });
    } catch (err) {
      target.focus();
    }
  }

  function open(side, options = {}) {
    const panel = panelFor(side);
    if (!panel) return false;
    if (openSide === side) return true;

    const nextSource = options.source || 'pointer';
    const wasOpen = openSide != null;
    if (!wasOpen) {
      savedCaret = editor ? saveCaret(editor) : null;
      previousFocus = document.activeElement;
    } else {
      setPanelOpen(openSide, false);
      clearDrag(openSide);
    }

    openSide = side;
    source = nextSource;
    setPanelOpen(side, true);
    setScrim(true);

    if (nextSource === 'peek') {
      // Hover-peek reveals the panel without stealing focus or blocking typing.
      setInert(false);
    } else {
      setInert(true);
      focusPanel(side);
    }

    emitter.emit('drawer:change', { side, source });
    return true;
  }

  function close() {
    if (!openSide) return false;
    const side = openSide;
    const closingSource = source;
    clearDrag(side);
    setPanelOpen(side, false);
    setScrim(false);
    setInert(false);
    openSide = null;
    source = null;
    emitter.emit('drawer:change', { side: null });

    if (closingSource !== 'peek') {
      if (closingSource === 'keyboard' && previousFocus && previousFocus.isConnected) {
        try {
          previousFocus.focus({ preventScroll: true });
        } catch (err) {
          /* fall back to the editor below */
        }
      } else if (editor) {
        if (savedCaret) restoreCaret(editor, savedCaret);
        try {
          editor.focus({ preventScroll: true });
        } catch (err) {
          /* focus is best-effort */
        }
      }
    }
    return true;
  }

  function toggle(side, options) {
    if (openSide === side) return close();
    return open(side, options);
  }

  /** Turns a hover-peek drawer into a normal interactive one after a click. */
  function promote(side) {
    if (openSide !== side || source !== 'peek') return;
    source = 'pointer';
    setInert(true);
    emitter.emit('drawer:change', { side, source });
  }

  function drag(side, progress, options = {}) {
    const panel = panelFor(side);
    if (!panel) return;
    const fromOpen = Boolean(options.fromOpen);
    if (fromOpen && openSide !== side) return;
    if (!fromOpen && openSide) return;

    const clamped = Math.min(1, Math.max(0, progress));
    panel.dataset.dragging = 'true';
    panel.setAttribute('aria-hidden', 'false');
    setElementInert(panel, false);
    // Floating sheets are inset from the edge: travel the full distance from
    // their off-screen rest position so progress 0..1 tracks the finger 1:1.
    const closedOffset = side === 'files'
      ? -(panel.offsetLeft + panel.offsetWidth)
      : window.innerWidth - panel.offsetLeft;
    panel.style.transform = `translateX(${(closedOffset * (1 - clamped)).toFixed(2)}px)`;
    setScrim(true, clamped);
  }

  function clearDrag(side) {
    const panel = panelFor(side);
    if (!panel) return;
    panel.dataset.dragging = 'false';
    panel.style.transform = '';
  }

  function endDrag(side, shouldOpen, options = {}) {
    const panel = panelFor(side);
    if (!panel) return;
    const fromOpen = Boolean(options.fromOpen);
    clearDrag(side);
    if (fromOpen) {
      if (shouldOpen) {
        setPanelOpen(side, true);
        setScrim(true);
      } else {
        close();
      }
      return;
    }
    if (shouldOpen) {
      open(side, { source: options.source || 'gesture' });
      return;
    }
    setPanelOpen(side, false);
    setScrim(false);
  }

  const onScrimClick = () => close();

  const panelClickHandlers = new Map();
  for (const side of Object.keys(panels)) {
    const panel = panels[side];
    if (!panel) continue;
    setPanelOpen(side, false);
    const handler = (event) => {
      const target = event.target && event.target.closest ? event.target.closest('[data-drawer-close]') : null;
      if (target && panel.contains(target)) close();
    };
    panel.addEventListener('click', handler);
    panelClickHandlers.set(side, handler);
  }

  if (scrim) scrim.addEventListener('click', onScrimClick);

  return {
    open,
    close,
    toggle,
    promote,
    drag,
    endDrag,
    current: () => openSide,
    isOpen: (side) => openSide === side,
    destroy() {
      if (scrim) scrim.removeEventListener('click', onScrimClick);
      for (const [side, handler] of panelClickHandlers) {
        const panel = panels[side];
        if (panel) panel.removeEventListener('click', handler);
      }
      if (openSide) close();
    },
  };
}
