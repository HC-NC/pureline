/**
 * typewriter.js — keeps the caret line vertically centred in the visible
 * viewport. The visible area comes from window.visualViewport (height and
 * offsetTop), which is what accounts for the iOS on-screen keyboard; the
 * .app frame is sized from the same values by editor/viewport.js.
 *
 * Re-centres are coalesced into one animation frame and tweened smoothly.
 * User scrolling (wheel / touch drag) suppresses centring so the page never
 * fights the finger; the next caret/typing/viewport event resumes it.
 */

import { emitter } from '../core/emitter.js';
import { ownerParagraph } from './caret.js';
import { paragraphText } from './paragraphs.js';

const TEXT_NODE = 3;

function rectInfo(rect) {
  if (!rect || !(rect.height > 0)) return null;
  return { top: rect.top, bottom: rect.bottom, height: rect.height };
}

function emptyParagraphRect(activeParagraph, range) {
  let rects = [];
  try {
    rects = typeof range.getClientRects === 'function' ? Array.from(range.getClientRects()) : [];
  } catch (err) {
    rects = [];
  }
  for (const clientRect of rects) {
    const info = rectInfo(clientRect);
    if (info) return info;
  }
  const pRect = activeParagraph.getBoundingClientRect();
  const info = rectInfo(pRect);
  if (info) return info;
  const lineHeight = parseFloat(window.getComputedStyle(activeParagraph).lineHeight) || pRect.height || 24;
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
 * the placeholder <br> / paragraph line box for an empty paragraph.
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
 * Attaches typewriter centring.
 * @param {{ editor: HTMLElement, scroller: HTMLElement, store: object }} deps
 */
export function attachTypewriter({ editor, scroller, store }) {
  const now = () => (window.performance && performance.now ? performance.now() : Date.now());
  let enabled = Boolean(store.get('typewriter'));
  let raf = 0;
  let tween = null;
  let suppressUntil = 0;

  /**
   * Target scrollTop that puts the caret line's centre at the centre of the
   * visual viewport. Layout coordinates: visual viewport spans
   * [offsetTop, offsetTop + height]; caret rect is in layout-viewport coords.
   */
  function targetScrollTop() {
    const rect = getCaretRect(editor);
    if (!rect) return null;
    const vv = window.visualViewport;
    const vvHeight = vv ? vv.height : window.innerHeight;
    const vvTop = vv ? vv.offsetTop : 0;
    const caretCenter = (rect.top + rect.bottom) / 2;
    const viewCenter = vvTop + vvHeight / 2;
    return scroller.scrollTop + (caretCenter - viewCenter);
  }

  function step(frameTime) {
    raf = 0;
    if (!enabled) {
      tween = null;
      return;
    }
    if (tween) {
      const progress = Math.min(1, (frameTime - tween.start) / tween.duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      scroller.scrollTop = tween.from + (tween.to - tween.from) * eased;
      if (progress < 1) {
        raf = window.requestAnimationFrame(step);
        return;
      }
      tween = null;
    }
    if (now() < suppressUntil) return;

    const target = targetScrollTop();
    if (target == null) return;
    const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const goal = Math.min(max, Math.max(0, target));
    const from = scroller.scrollTop;
    const delta = goal - from;
    if (Math.abs(delta) < 0.5) return;

    const reduced = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    if (reduced || Math.abs(delta) > scroller.clientHeight * 2.5) {
      scroller.scrollTop = goal;
      return;
    }
    tween = { from, to: goal, start: frameTime, duration: 140 };
    raf = window.requestAnimationFrame(step);
  }

  function schedule() {
    if (!enabled) return;
    if (now() < suppressUntil) return;
    tween = null; // recompute from the current scroll position on the next frame
    if (!raf) raf = window.requestAnimationFrame(step);
  }

  function suppress(ms = 400) {
    suppressUntil = Math.max(suppressUntil, now() + ms);
    tween = null;
  }

  // Typing and structural edits (Enter, Tab, paste, merges) always resume
  // centring immediately, even if a wheel/touch scroll just suppressed it.
  function resume() {
    suppressUntil = 0;
    schedule();
  }

  const onEditorInput = () => resume();
  const onSelectionChange = () => {
    const sel = window.getSelection();
    if (!sel || !sel.anchorNode || !editor.contains(sel.anchorNode)) return;
    schedule();
  };
  const onWheel = () => suppress(400);
  const onTouchMove = () => suppress(400);
  const onViewportChange = () => {
    // Keyboard show/hide, rotation, pinch: the desired centre moved, so stale
    // scroll suppression must not block the re-centre.
    suppressUntil = 0;
    schedule();
  };

  editor.addEventListener('input', onEditorInput);
  document.addEventListener('selectionchange', onSelectionChange);
  scroller.addEventListener('wheel', onWheel, { passive: true });
  scroller.addEventListener('touchmove', onTouchMove, { passive: true });
  window.addEventListener('resize', onViewportChange);
  const vv = window.visualViewport;
  if (vv) {
    vv.addEventListener('resize', onViewportChange);
    vv.addEventListener('scroll', onViewportChange);
  }

  const offChange = emitter.on('editor:change', () => resume());
  const offLoad = emitter.on('editor:load', () => resume());
  const offViewport = emitter.on('viewport:resize', () => {
    // viewport.js has already written --vvh/--vv-top for this frame.
    suppressUntil = 0;
    schedule();
  });
  const offConfig = emitter.on('config', (config) => {
    const next = Boolean(config.typewriter);
    if (next === enabled) return;
    enabled = next;
    if (!enabled) {
      tween = null;
      if (raf) {
        window.cancelAnimationFrame(raf);
        raf = 0;
      }
      return;
    }
    suppressUntil = 0;
    schedule();
  });

  return {
    /** Cancels suppression and re-centres on the next frame. */
    refresh() {
      suppressUntil = 0;
      schedule();
    },
    /** Current desired scrollTop for the caret (used by tests/diagnostics). */
    computeTarget: targetScrollTop,
    destroy() {
      if (raf) window.cancelAnimationFrame(raf);
      editor.removeEventListener('input', onEditorInput);
      document.removeEventListener('selectionchange', onSelectionChange);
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
      offConfig();
    },
  };
}
