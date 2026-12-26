/**
 * typewriter.js — keeps the caret line vertically centred in the scroller.
 * The visible area is the scroller itself (which follows visualViewport via
 * editor/viewport.js and the .app frame), so centring uses the scroller's own
 * bounding rect rather than assuming viewport coordinates.
 *
 * Re-centres are coalesced into one animation frame and tweened smoothly.
 * User scrolling (wheel / touch drag / external scroll events) suppresses
 * centring without a timer; the next typing key, caret move, or pointer tap
 * resumes it immediately.
 */

import { emitter } from '../core/emitter.js';
import { getCaretInfo, ownerParagraph } from './caret.js';
import { paragraphText } from './paragraphs.js';
import { computeCenteredScrollTop } from './typewriter-math.js';

const TEXT_NODE = 3;
const RESUME_KEYS = new Set([
  'Enter',
  'Backspace',
  'Delete',
  'Tab',
  'ArrowUp',
  'ArrowDown',
  'ArrowLeft',
  'ArrowRight',
  'Home',
  'End',
  'PageUp',
  'PageDown',
]);

function rectInfo(rect) {
  if (!rect || !(rect.height > 0)) return null;
  return { top: rect.top, bottom: rect.bottom, height: rect.height };
}

function emptyParagraphRect(activeParagraph, range) {
  try {
    const collapsed = document.createRange();
    collapsed.setStart(range.startContainer, range.startOffset);
    collapsed.collapse(true);
    const collapsedInfo = rectInfo(collapsed.getBoundingClientRect());
    if (collapsedInfo) return collapsedInfo;
  } catch (err) {
    /* fall through to the line-box estimate */
  }
  const pRect = activeParagraph.getBoundingClientRect();
  const lineHeight = parseFloat(window.getComputedStyle(activeParagraph).lineHeight) || 24;
  return { top: pRect.top, bottom: pRect.top + lineHeight, height: lineHeight };
}

function stepForward(data, offset) {
  const code = data.charCodeAt(offset);
  if (code >= 0xd800 && code <= 0xdbff && offset + 1 < data.length) {
    const next = data.charCodeAt(offset + 1);
    if (next >= 0xdc00 && next <= 0xdfff) return 2;
  }
  return 1;
}

function stepBackward(data, offset) {
  const code = data.charCodeAt(offset - 1);
  if (code >= 0xdc00 && code <= 0xdfff && offset >= 2) {
    const prev = data.charCodeAt(offset - 2);
    if (prev >= 0xd800 && prev <= 0xdbff) return 2;
  }
  return 1;
}

/**
 * Measures the caret's current line box in layout-viewport coordinates.
 * Uses the adjacent character's client rect (never inserts marker nodes), and
 * the collapsed caret rect / first line box for an empty paragraph.
 */
export function getCaretRect(article) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!range.startContainer || !article.contains(range.startContainer)) return null;
  const p = ownerParagraph(article, range.startContainer);
  if (!p) return null;

  if (paragraphText(p) === '') {
    return emptyParagraphRect(p, range);
  }

  const node = range.startContainer;
  const offset = range.startOffset;
  if (node.nodeType === TEXT_NODE && node.data.length > 0) {
    const data = node.data;
    let start = offset;
    let end = offset;
    if (offset < data.length) end = offset + stepForward(data, offset);
    else if (offset > 0) start = offset - stepBackward(data, offset);

    if (end > start) {
      const charRange = document.createRange();
      charRange.setStart(node, start);
      charRange.setEnd(node, end);
      const direct = rectInfo(charRange.getBoundingClientRect());
      if (direct) return direct;
      for (const clientRect of Array.from(charRange.getClientRects())) {
        const rect = rectInfo(clientRect);
        if (rect) return rect;
      }
    }
  }

  const collapsed = document.createRange();
  collapsed.setStart(range.startContainer, range.startOffset);
  collapsed.collapse(true);
  const fromRange = rectInfo(collapsed.getBoundingClientRect());
  if (fromRange) return fromRange;

  const pr = p.getBoundingClientRect();
  const lineHeight = parseFloat(window.getComputedStyle(p).lineHeight) || pr.height || 24;
  return { top: pr.top, bottom: pr.top + lineHeight, height: lineHeight };
}

/**
 * Tap gate shared by the typewriter mode: pointerdown freezes motion, and the
 * settle fires only once iOS has placed the caret (or a fallback deadline
 * passes). selectionchange events after pointerup debounce the settle so the
 * scroll never moves while the native tap selection is still landing.
 */
export function createTapGate({
  settleDelay = 90,
  fallbackDelay = 320,
  schedule,
  cancel,
  onSettle,
} = {}) {
  const setTimer = schedule || ((fn, ms) => window.setTimeout(fn, ms));
  const clearTimer = cancel || ((id) => window.clearTimeout(id));
  let pending = false;
  let released = false;
  let timer = null;

  function disarm() {
    if (timer != null) {
      clearTimer(timer);
      timer = null;
    }
  }

  function arm(ms) {
    disarm();
    timer = setTimer(() => {
      timer = null;
      pending = false;
      released = false;
      if (typeof onSettle === 'function') onSettle();
    }, ms);
  }

  return {
    down() {
      pending = true;
      released = false;
      disarm();
    },
    up() {
      if (!pending) return;
      released = true;
      arm(fallbackDelay);
    },
    selection() {
      if (!pending || !released) return false;
      arm(settleDelay);
      return true;
    },
    geometry() {
      // iOS reshapes the visual viewport while the tap caret is landing.
      // Keep the gate armed until both the geometry and the selection are
      // quiet, otherwise the first centring frame uses stale box metrics.
      if (!pending || !released) return false;
      arm(fallbackDelay);
      return true;
    },
    cancel() {
      pending = false;
      released = false;
      disarm();
    },
    isPending() {
      return pending;
    },
    isReleased() {
      return released;
    },
  };
}

/**
 * Attaches typewriter centring.
 * @param {{ editor: HTMLElement, scroller: HTMLElement, store: object }} deps
 */
export function attachTypewriter({ editor, scroller, store }) {
  let enabled = Boolean(store.get('typewriter'));
  let raf = 0;
  let tween = null;
  let suppressed = false;
  let programmaticTop = null;
  let lastCaretKey = null;
  let lastLayoutHeight = null;
  const tapGate = createTapGate({ onSettle: () => resume() });

  function cancelFrame() {
    if (raf) {
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
  }

  function writeScroll(top) {
    if (Math.abs(scroller.scrollTop - top) < 0.01) return;
    programmaticTop = top;
    scroller.scrollTop = top;
  }

  /**
   * Target scrollTop that puts the caret line's centre at the centre of the
   * scroller viewport.
   */
  /**
   * Bar heights (px) covering the scroller, measured from the live chrome
   * boxes relative to the scroller box. Measuring the rendered bars (instead
   * of reading --topbar-h / --statusbar-h) keeps the visible band correct in
   * the same frame the keyboard toggles data-keyboard and the safe-area inset.
   */
  function bandInsets(box) {
    const fallback = () => {
      const styles = window.getComputedStyle(document.documentElement);
      const top = parseFloat(styles.getPropertyValue('--topbar-h')) || 0;
      const bottom = parseFloat(styles.getPropertyValue('--statusbar-h')) || 0;
      return { bandTop: top, bandBottom: bottom };
    };
    if (!box) return fallback();
    let bandTop = null;
    let bandBottom = null;
    const topbar = document.getElementById('topbar');
    const statusbar = document.getElementById('statusbar');
    if (topbar) {
      const rect = topbar.getBoundingClientRect();
      if (rect.height > 0) bandTop = Math.max(0, rect.bottom - box.top);
    }
    if (statusbar) {
      const rect = statusbar.getBoundingClientRect();
      if (rect.height > 0) bandBottom = Math.max(0, box.bottom - rect.top);
    }
    if (bandTop != null && bandBottom != null) return { bandTop, bandBottom };
    const css = fallback();
    return {
      bandTop: bandTop != null ? bandTop : css.bandTop,
      bandBottom: bandBottom != null ? bandBottom : css.bandBottom,
    };
  }

  function targetScrollTop() {
    const rect = getCaretRect(editor);
    if (!rect) return null;
    const box = scroller.getBoundingClientRect();
    const caretCenter = (rect.top + rect.bottom) / 2;
    const { bandTop, bandBottom } = bandInsets(box);
    return computeCenteredScrollTop({
      scrollTop: scroller.scrollTop,
      scrollerTop: box.top,
      clientHeight: scroller.clientHeight,
      caretCenter,
      scrollHeight: scroller.scrollHeight,
      bandTop,
      bandBottom,
    });
  }

  function step(frameTime) {
    raf = 0;
    if (!enabled) {
      tween = null;
      return;
    }
    if (suppressed) {
      tween = null;
      return;
    }

    const layoutHeight = scroller.clientHeight;
    const layoutChanged = lastLayoutHeight !== null && layoutHeight !== lastLayoutHeight;
    lastLayoutHeight = layoutHeight;
    if (layoutChanged) tween = null;

    if (tween) {
      const progress = Math.min(1, (frameTime - tween.start) / tween.duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      writeScroll(tween.from + (tween.to - tween.from) * eased);
      if (progress < 1) {
        raf = window.requestAnimationFrame(step);
        return;
      }
      tween = null;
    }

    const target = targetScrollTop();
    if (target == null) return;
    const from = scroller.scrollTop;
    const delta = target - from;
    if (Math.abs(delta) < 0.5) return;

    const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    // A viewport/layout change moves the centre itself: jump straight to the
    // new target instead of tweening against geometry that is still settling.
    if (reduced || layoutChanged || Math.abs(delta) > layoutHeight * 2.5) {
      writeScroll(target);
      return;
    }
    tween = { from, to: target, start: frameTime, duration: 140 };
    raf = window.requestAnimationFrame(step);
  }

  function schedule() {
    if (!enabled || suppressed) return;
    tween = null; // recompute from the current scroll position on the next frame
    if (!raf) raf = window.requestAnimationFrame(step);
  }

  /** Manual scrolling: stop fighting the finger/pointer until the user edits or moves the caret. */
  function suppress() {
    tapGate.cancel();
    suppressed = true;
    tween = null;
    cancelFrame();
  }

  /** Typing, navigation, taps, and caret moves always resume centring immediately. */
  function resume() {
    tapGate.cancel();
    suppressed = false;
    schedule();
  }

  const onEditorInput = () => resume();

  const onKeyDown = (event) => {
    const key = event.key;
    if (RESUME_KEYS.has(key) || (typeof key === 'string' && key.length === 1)) resume();
  };

  // iOS WKWebView places the tap caret just after pointerup. Freeze any
  // in-flight tween on pointerdown so the text cannot slide under the finger,
  // then let the tap gate settle once the native selection has landed.
  const onPointerDown = (event) => {
    if (!editor.contains(event.target)) return;
    tapGate.down();
    tween = null;
    cancelFrame();
  };

  const onPointerUp = (event) => {
    if (!editor.contains(event.target)) return;
    tapGate.up();
  };

  const onPointerCancel = () => {
    tapGate.cancel();
  };

  const onSelectionChange = () => {
    // Ignore selections outside the editor (find input, settings controls):
    // centring must never react to chrome focus changes.
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !sel.anchorNode || !editor.contains(sel.anchorNode)) return;
    const info = getCaretInfo(editor);
    if (!info) return;
    const key = `${info.paragraphIndex}:${info.charOffset}`;
    if (key === lastCaretKey) return;
    lastCaretKey = key;
    if (tapGate.isPending()) {
      // Let the native tap selection land before re-centring.
      tapGate.selection();
      return;
    }
    resume();
  };

  const onWheel = () => suppress();
  const onTouchMove = () => suppress();

  // External scroll events (scrollbar drag, keyboard scroll, momentum) also
  // suppress centring. Scroll events caused by our own writes are ignored.
  const onScroll = () => {
    if (programmaticTop != null && Math.abs(scroller.scrollTop - programmaticTop) <= 0.5) return;
    programmaticTop = null;
    suppress();
  };

  const onViewportChange = () => {
    // Keyboard show/hide, rotation, pinch: the desired centre moved, so stale
    // scroll suppression must not block the re-centre. If a tap caret is still
    // landing, hold centring until the geometry and selection both settle.
    if (tapGate.geometry()) return;
    suppressed = false;
    schedule();
  };

  editor.addEventListener('input', onEditorInput);
  editor.addEventListener('keydown', onKeyDown);
  editor.addEventListener('pointerdown', onPointerDown);
  editor.addEventListener('pointerup', onPointerUp);
  editor.addEventListener('pointercancel', onPointerCancel);
  document.addEventListener('selectionchange', onSelectionChange);
  scroller.addEventListener('scroll', onScroll, { passive: true });
  scroller.addEventListener('wheel', onWheel, { passive: true });
  scroller.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('resize', onViewportChange);
  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', onViewportChange);
    vv.addEventListener('scroll', onViewportChange);
  }

  const offChange = emitter.on('editor:change', () => resume());
  const offLoad = emitter.on('editor:load', () => {
    // Editor.setText may have reset scrollTop before emitting this event.
    programmaticTop = scroller.scrollTop;
    lastCaretKey = null;
    resume();
  });
  const offViewport = emitter.on('viewport:resize', () => {
    // viewport.js has already written --vvh/--vv-top for this frame.
    onViewportChange();
  });
  const offSettled = emitter.on('viewport:settled', () => {
    // The keyboard animation has finished: re-measure the settled layout.
    if (!enabled) return;
    suppressed = false;
    schedule();
  });
  const offConfig = emitter.on('config', (config) => {
    const next = Boolean(config.typewriter);
    if (next === enabled) return;
    enabled = next;
    if (!enabled) {
      tween = null;
      cancelFrame();
      suppressed = false;
      // Normal-mode layout starts at the top; mark the write so it is not
      // mistaken for a user scroll.
      writeScroll(0);
      return;
    }
    resume();
  });

  return {
    /** Cancels suppression and re-centres on the next frame. */
    refresh() {
      resume();
    },
    /** Current desired scrollTop for the caret (used by tests/diagnostics). */
    computeTarget: targetScrollTop,
    destroy() {
      cancelFrame();
      tapGate.cancel();
      editor.removeEventListener('input', onEditorInput);
      editor.removeEventListener('keydown', onKeyDown);
      editor.removeEventListener('pointerdown', onPointerDown);
      editor.removeEventListener('pointerup', onPointerUp);
      editor.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('selectionchange', onSelectionChange);
      scroller.removeEventListener('scroll', onScroll);
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('resize', onViewportChange);
      if (vv) {
        vv.removeEventListener('resize', onViewportChange);
        vv.removeEventListener('scroll', onViewportChange);
      }
      offChange();
      offLoad();
      offViewport();
      offSettled();
      offConfig();
    },
  };
}
