/**
 * tap-caret.js -- iOS WKWebView tap-inside-word caret correction.
 *
 * WKWebView can place the caret at the end of a word after a tap that lands
 * inside it. On touch/pen taps we resolve the DOM point under the finger with
 * caretRangeFromPoint/caretPositionFromPoint and only correct the selection
 * when the native caret disagrees and no user gesture intervened.
 */

import { getCaretInfo, pointInfo, setCaret } from './caret.js';
import { getParagraphs } from './paragraphs.js';

export const TAP_MAX_MOVE = 8;
export const TAP_MAX_DURATION = 350;

/**
 * Pure decision helper: returns the resolved plain offset when the native
 * caret should be corrected for a tap, or null to leave the selection alone.
 */
export function correctedTapOffset({
  pointerType,
  moved,
  duration,
  composing,
  hasNativeSelection,
  nativeCollapsed,
  nativeParagraph,
  nativeOffset,
  resolvedParagraph,
  resolvedOffset,
  gestureIntervened,
} = {}) {
  if (pointerType === 'mouse') return null;
  if (composing) return null;
  if (gestureIntervened) return null;
  if (moved > TAP_MAX_MOVE || duration > TAP_MAX_DURATION) return null;
  if (!hasNativeSelection || nativeCollapsed === false) return null;
  if (resolvedParagraph == null || resolvedOffset == null) return null;
  if (nativeParagraph === resolvedParagraph && nativeOffset === resolvedOffset) return null;
  return resolvedOffset;
}

function caretPointAt(x, y) {
  try {
    if (typeof document.caretRangeFromPoint === 'function') {
      const range = document.caretRangeFromPoint(x, y);
      if (range) return { node: range.startContainer, offset: range.startOffset };
    }
    if (typeof document.caretPositionFromPoint === 'function') {
      const pos = document.caretPositionFromPoint(x, y);
      if (pos) return { node: pos.offsetNode, offset: pos.offset };
    }
  } catch (err) {
    /* point resolution is best-effort */
  }
  return null;
}

export function attachTapCaret(article) {
  let down = null;
  let gestureToken = 0;
  let composing = false;
  let timer = 0;
  let frame = 0;

  function cancelPending() {
    gestureToken += 1;
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
    if (frame) {
      window.cancelAnimationFrame(frame);
      frame = 0;
    }
  }

  function onPointerDown(event) {
    cancelPending();
    if (event.pointerType === 'mouse') return;
    if (!event.target || !article.contains(event.target)) return;
    down = {
      pointerId: event.pointerId,
      pointerType: event.pointerType || 'touch',
      x: event.clientX,
      y: event.clientY,
      time: Date.now(),
      token: gestureToken,
    };
  }

  function settleTap(info) {
    if (info.token !== gestureToken) return;
    if (composing) return;
    const point = caretPointAt(info.x, info.y);
    if (!point) return;
    const resolved = pointInfo(article, point.node, point.offset);
    const native = getCaretInfo(article);
    const sel = window.getSelection();
    const hasNativeSelection = Boolean(sel && sel.rangeCount > 0 && native);
    const nativeCollapsed = Boolean(sel && sel.rangeCount > 0 && sel.isCollapsed);
    const target = correctedTapOffset({
      pointerType: info.pointerType,
      moved: info.moved,
      duration: info.duration,
      composing,
      hasNativeSelection,
      nativeCollapsed,
      nativeParagraph: native ? native.paragraphIndex : null,
      nativeOffset: native ? native.charOffset : null,
      resolvedParagraph: resolved ? resolved.paragraphIndex : null,
      resolvedOffset: resolved ? resolved.charOffset : null,
      gestureIntervened: info.moved > TAP_MAX_MOVE || info.vertical > TAP_MAX_MOVE,
    });
    if (target == null || !resolved) return;
    const paragraphs = getParagraphs(article);
    const p = paragraphs[resolved.paragraphIndex];
    if (!p) return;
    try {
      setCaret(article, p, target);
    } catch (err) {
      /* leave the native caret in place on failure */
    }
  }

  function onPointerUp(event) {
    if (!down || event.pointerId !== down.pointerId) return;
    const info = down;
    down = null;
    const dx = event.clientX - info.x;
    const dy = event.clientY - info.y;
    const moved = Math.sqrt(dx * dx + dy * dy);
    const vertical = Math.abs(dy);
    const duration = Date.now() - info.time;
    if (info.pointerType === 'mouse') return;
    if (moved > TAP_MAX_MOVE || duration > TAP_MAX_DURATION || vertical > TAP_MAX_MOVE) return;
    const payload = {
      pointerType: info.pointerType,
      x: info.x,
      y: info.y,
      moved,
      vertical,
      duration,
      token: info.token,
    };
    // Let WKWebView land its native selection first, then verify one frame later.
    timer = window.setTimeout(() => {
      timer = 0;
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        settleTap(payload);
      });
    }, 0);
  }

  function onPointerCancel() {
    down = null;
    cancelPending();
  }

  function onCompositionStart() {
    composing = true;
  }

  function onCompositionEnd() {
    composing = false;
  }

  function onSelectionFromKey(event) {
    if (event.key && !event.ctrlKey && !event.metaKey && !event.altKey) cancelPending();
  }

  article.addEventListener('pointerdown', onPointerDown);
  article.addEventListener('pointerup', onPointerUp);
  article.addEventListener('pointercancel', onPointerCancel);
  article.addEventListener('compositionstart', onCompositionStart);
  article.addEventListener('compositionend', onCompositionEnd);
  article.addEventListener('keydown', onSelectionFromKey);

  return () => {
    cancelPending();
    article.removeEventListener('pointerdown', onPointerDown);
    article.removeEventListener('pointerup', onPointerUp);
    article.removeEventListener('pointercancel', onPointerCancel);
    article.removeEventListener('compositionstart', onCompositionStart);
    article.removeEventListener('compositionend', onCompositionEnd);
    article.removeEventListener('keydown', onSelectionFromKey);
  };
}
