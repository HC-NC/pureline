/**
 * typewriter-math.js — pure scroll arithmetic for typewriter centring.
 * All coordinates share the same layout-viewport space: the caret line centre
 * and the scroller's top edge come from getBoundingClientRect(). The scroller
 * spans the whole frame, so the visible band is narrowed by the top and bottom
 * bar heights (bandTop / bandBottom, relative to scrollerTop).
 */

export function computeCenteredScrollTop({
  scrollTop,
  scrollerTop,
  clientHeight,
  caretCenter,
  scrollHeight,
  bandTop = 0,
  bandBottom = 0,
}) {
  const max = Math.max(0, scrollHeight - clientHeight);
  const visibleHeight = Math.max(0, clientHeight - bandTop - bandBottom);
  const bandCenter = scrollerTop + bandTop + visibleHeight / 2;
  const desired = scrollTop + (caretCenter - bandCenter);
  return Math.min(max, Math.max(0, desired));
}
