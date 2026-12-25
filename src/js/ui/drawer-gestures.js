/**
 * drawer-gestures.js — desktop edge-dwell peek and touch edge-swipe gestures
 * for the Files and Settings drawers.
 *
 * Desktop: hovering the extreme edge for a short dwell reveals the drawer
 * without stealing focus; moving away closes it, clicking inside keeps it.
 * Touch: a horizontal swipe anywhere on the screen opens the drawer matching
 * its direction (right -> Files, left -> Settings); releasing past a threshold
 * (or with enough velocity) commits it. Closing drags work anywhere on the
 * open panel. Vertical drags and text-selection drags are ignored.
 */

import { emitter } from '../core/emitter.js';

const PEEK_DELAY = 250;
const PEEK_LEAVE = 300;
const TOUCH_SLOP = 8;
const SWIPE_START = 24;
const SWIPE_RATIO = 1.8;
const OPEN_FRACTION = 0.3;
const FLICK_VELOCITY = 0.4;

function now() {
  return window.performance && performance.now ? performance.now() : Date.now();
}

function selectionInEditor() {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || sel.rangeCount === 0 || !sel.anchorNode) return false;
  const article = document.getElementById('editor');
  if (!article) return false;
  const node = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
  return Boolean(node && article.contains(node));
}

export function attachDrawerGestures({ drawer, zones = {}, panels = {} }) {
  let hoverSide = null;
  let peekSide = null;
  let peekLocked = false;
  let peekTimer = 0;
  let peekLeaveTimer = 0;
  let gesture = null;

  function clearPeekTimer() {
    if (peekTimer) {
      window.clearTimeout(peekTimer);
      peekTimer = 0;
    }
  }

  function clearPeekLeaveTimer() {
    if (peekLeaveTimer) {
      window.clearTimeout(peekLeaveTimer);
      peekLeaveTimer = 0;
    }
  }

  function resetPeekState() {
    clearPeekTimer();
    clearPeekLeaveTimer();
    hoverSide = null;
    peekSide = null;
    peekLocked = false;
  }

  function modalOpen() {
    return document.documentElement.dataset.modal === 'true';
  }

  function schedulePeekClose(side) {
    clearPeekLeaveTimer();
    peekLeaveTimer = window.setTimeout(() => {
      peekLeaveTimer = 0;
      if (peekSide !== side || peekLocked) return;
      peekSide = null;
      if (drawer.current() === side) drawer.close();
    }, PEEK_LEAVE);
  }

  // --- desktop edge dwell -------------------------------------------------

  const zoneHandlers = new Map();
  for (const side of Object.keys(zones)) {
    const zone = zones[side];
    if (!zone) continue;

    const onEnter = (event) => {
      if (event.pointerType !== 'mouse' || event.buttons !== 0) return;
      if (modalOpen() || drawer.current()) return;
      hoverSide = side;
      clearPeekTimer();
      peekTimer = window.setTimeout(() => {
        peekTimer = 0;
        if (hoverSide !== side || modalOpen() || drawer.current()) return;
        if (drawer.open(side, { source: 'peek' })) {
          peekSide = side;
          peekLocked = false;
        }
      }, PEEK_DELAY);
    };

    const onLeave = (event) => {
      if (event.pointerType !== 'mouse') return;
      if (hoverSide === side) {
        hoverSide = null;
        clearPeekTimer();
      }
      if (peekSide === side && !peekLocked) schedulePeekClose(side);
    };

    zone.addEventListener('pointerenter', onEnter);
    zone.addEventListener('pointerleave', onLeave);
    zoneHandlers.set(side, { zone, onEnter, onLeave });
  }

  const panelHandlers = new Map();
  for (const side of Object.keys(panels)) {
    const panel = panels[side];
    if (!panel) continue;

    const onEnter = (event) => {
      if (event.pointerType !== 'mouse') return;
      if (peekSide === side) clearPeekLeaveTimer();
    };
    const onLeave = (event) => {
      if (event.pointerType !== 'mouse') return;
      if (peekSide === side && !peekLocked) schedulePeekClose(side);
    };
    const onDown = (event) => {
      if (event.pointerType !== 'mouse') return;
      if (peekSide !== side) return;
      peekLocked = true;
      clearPeekLeaveTimer();
      drawer.promote(side);
    };

    panel.addEventListener('pointerenter', onEnter);
    panel.addEventListener('pointerleave', onLeave);
    panel.addEventListener('pointerdown', onDown);
    panelHandlers.set(side, { panel, onEnter, onLeave, onDown });
  }

  // --- touch edge swipe ---------------------------------------------------

  function removeGestureListeners() {
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerCancel);
  }

  function cancelGesture() {
    removeGestureListeners();
    gesture = null;
  }

  function startGesture(event, side, fromOpen) {
    if (gesture || modalOpen()) return;
    const panel = side ? panels[side] : null;
    const width = panel ? panel.getBoundingClientRect().width : Math.min(320, window.innerWidth * 0.86);
    const target = event.target;
    gesture = {
      side,
      fromOpen,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      startTime: now(),
      width: width || 1,
      mode: 'pending',
      progress: fromOpen ? 1 : 0,
      fromEditor: Boolean(target && target.closest && target.closest('#editor')),
    };
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  }

  function resolveSide(dx) {
    return dx > 0 ? 'files' : 'settings';
  }

  function assignSide(side) {
    gesture.side = side;
    const panel = panels[side];
    const width = panel ? panel.getBoundingClientRect().width : Math.min(320, window.innerWidth * 0.86);
    gesture.width = width || 1;
  }

  function onPointerMove(event) {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const dx = event.clientX - gesture.startX;
    const dy = event.clientY - gesture.startY;
    const ax = Math.abs(dx);
    const ay = Math.abs(dy);

    if (gesture.mode === 'pending') {
      if (gesture.side == null) {
        // Full-screen swipe: clear horizontal intent, no edge requirement.
        if (ay > SWIPE_START && ay >= ax) {
          cancelGesture();
          return;
        }
        if (ax <= SWIPE_START) return;
        if (ax <= ay * SWIPE_RATIO) {
          cancelGesture();
          return;
        }
        if (gesture.fromEditor && selectionInEditor()) {
          cancelGesture();
          return;
        }
        assignSide(resolveSide(dx));
        gesture.mode = 'drag';
      } else {
        if (ay > ax && ay > TOUCH_SLOP) {
          cancelGesture();
          return;
        }
        if (ax <= TOUCH_SLOP || ax <= ay * 1.5) return;
        const towardEdge = gesture.side === 'files' ? dx : -dx;
        const intended = gesture.fromOpen ? -towardEdge : towardEdge;
        if (intended <= 0) {
          cancelGesture();
          return;
        }
        gesture.mode = 'drag';
      }
    }

    event.preventDefault();
    const width = gesture.width || 1;
    const progress = gesture.side === 'files'
      ? (gesture.fromOpen ? 1 + dx / width : dx / width)
      : (gesture.fromOpen ? 1 - dx / width : -dx / width);
    gesture.progress = Math.min(1, Math.max(0, progress));
    drawer.drag(gesture.side, gesture.progress, { fromOpen: gesture.fromOpen });
  }

  function onPointerUp(event) {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const g = gesture;
    cancelGesture();
    if (g.mode !== 'drag') return;
    const elapsed = Math.max(1, now() - g.startTime);
    if (g.fromOpen) {
      const distance = (1 - g.progress) * g.width;
      const shouldClose = distance > g.width * OPEN_FRACTION || distance / elapsed > FLICK_VELOCITY;
      drawer.endDrag(g.side, !shouldClose, { fromOpen: true, source: 'gesture' });
    } else {
      const distance = g.progress * g.width;
      const shouldOpen = g.progress > OPEN_FRACTION || distance / elapsed > FLICK_VELOCITY;
      drawer.endDrag(g.side, shouldOpen, { fromOpen: false, source: 'gesture' });
    }
  }

  function onPointerCancel(event) {
    if (!gesture || event.pointerId !== gesture.pointerId) return;
    const g = gesture;
    cancelGesture();
    if (g.mode === 'drag') {
      drawer.endDrag(g.side, g.fromOpen, { fromOpen: g.fromOpen, source: 'gesture' });
    }
  }

  // Full-screen touch/pen swipe: any horizontal drag opens the drawer that
  // matches its direction (right -> Files, left -> Settings). Vertical drags
  // are left to the scroller; active text selection drags are ignored.
  const onDocumentPointerDown = (event) => {
    if (event.pointerType === 'mouse' || event.isPrimary === false) return;
    if (modalOpen() || drawer.current()) return;
    const target = event.target;
    if (target && target.closest && target.closest('.drawer, .modal-root')) return;
    if (target && target.closest && target.closest('#editor') && selectionInEditor()) return;
    startGesture(event, null, false);
  };
  document.addEventListener('pointerdown', onDocumentPointerDown);

  const panelGestureHandlers = new Map();
  for (const side of Object.keys(panels)) {
    const panel = panels[side];
    if (!panel) continue;
    const onDown = (event) => {
      if (event.pointerType === 'mouse' || drawer.current() !== side) return;
      if (event.target && event.target.closest && event.target.closest('button, input, select, textarea, a')) return;
      startGesture(event, side, true);
    };
    panel.addEventListener('pointerdown', onDown);
    panelGestureHandlers.set(side, { panel, onDown });
  }

  const offDrawer = emitter.on('drawer:change', ({ side, source }) => {
    if (side == null) {
      resetPeekState();
      return;
    }
    if (peekSide && (side !== peekSide || source !== 'peek')) {
      clearPeekLeaveTimer();
      peekSide = null;
      peekLocked = false;
    }
  });

  return {
    destroy() {
      resetPeekState();
      if (gesture) {
        removeGestureListeners();
        gesture = null;
      }
      for (const { zone, onEnter, onLeave } of zoneHandlers.values()) {
        zone.removeEventListener('pointerenter', onEnter);
        zone.removeEventListener('pointerleave', onLeave);
      }
      for (const { panel, onEnter, onLeave, onDown } of panelHandlers.values()) {
        panel.removeEventListener('pointerenter', onEnter);
        panel.removeEventListener('pointerleave', onLeave);
        panel.removeEventListener('pointerdown', onDown);
      }
      for (const { panel, onDown } of panelGestureHandlers.values()) {
        panel.removeEventListener('pointerdown', onDown);
      }
      document.removeEventListener('pointerdown', onDocumentPointerDown);
      offDrawer();
    },
  };
}
