/**
 * typewriter-math.js — pure scroll arithmetic for typewriter centring.
 * All coordinates share the same layout-viewport space: the caret line centre
 * and the scroller's top edge come from getBoundingClientRect().
 */

export function computeCenteredScrollTop({
  scrollTop,
  scrollerTop,
  clientHeight,
  caretCenter,
  scrollHeight,
}) {
  const max = Math.max(0, scrollHeight - clientHeight);
  const desired = scrollTop + (caretCenter - scrollerTop) - clientHeight / 2;
  return Math.min(max, Math.max(0, desired));
}
