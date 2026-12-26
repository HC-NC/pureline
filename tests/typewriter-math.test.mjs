import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCenteredScrollTop } from '../src/js/editor/typewriter-math.js';

test('already-centred caret keeps the current scroll position', () => {
  const top = computeCenteredScrollTop({
    scrollTop: 500,
    scrollerTop: 50,
    clientHeight: 600,
    caretCenter: 350,
    scrollHeight: 4000,
  });
  assert.equal(top, 500);
});

test('caret below centre scrolls down by the exact distance', () => {
  const top = computeCenteredScrollTop({
    scrollTop: 500,
    scrollerTop: 0,
    clientHeight: 600,
    caretCenter: 450,
    scrollHeight: 4000,
  });
  assert.equal(top, 650);
});

test('caret above centre scrolls up by the exact distance', () => {
  const top = computeCenteredScrollTop({
    scrollTop: 500,
    scrollerTop: 20,
    clientHeight: 600,
    caretCenter: 200,
    scrollHeight: 4000,
  });
  assert.equal(top, 380);
});

test('the target is clamped to the scrollable range', () => {
  const atTop = computeCenteredScrollTop({
    scrollTop: 0,
    scrollerTop: 0,
    clientHeight: 600,
    caretCenter: 30,
    scrollHeight: 4000,
  });
  assert.equal(atTop, 0);

  const atBottom = computeCenteredScrollTop({
    scrollTop: 3000,
    scrollerTop: 0,
    clientHeight: 600,
    caretCenter: 900,
    scrollHeight: 4000,
  });
  assert.equal(atBottom, 3400);
});

test('band insets centre the caret between the bars, not the full frame', () => {
  // Frame 0..700; top bar 50, status bar 40 → band centre at 50 + 610/2 = 355.
  const top = computeCenteredScrollTop({
    scrollTop: 500,
    scrollerTop: 0,
    clientHeight: 700,
    caretCenter: 455,
    scrollHeight: 4000,
    bandTop: 50,
    bandBottom: 40,
  });
  assert.equal(top, 600);
});

test('keyboard-open band centres inside the shortened visible area', () => {
  // Keyboard open: the scroller is only 400px tall (visual viewport) and the
  // bottom safe-area inset is dropped, so the status bar is just 26px.
  // Band: top 50, bottom 26 over a 400px box => centre at 50 + 324/2 = 212.
  // Caret at layout y=512 must sit at 212 after scrolling down by 300.
  const top = computeCenteredScrollTop({
    scrollTop: 300,
    scrollerTop: 0,
    clientHeight: 400,
    caretCenter: 512,
    scrollHeight: 4000,
    bandTop: 50,
    bandBottom: 26,
  });
  assert.equal(top, 600);
});

test('keyboard-open caret near the bottom clamps to the scrollable range', () => {
  const top = computeCenteredScrollTop({
    scrollTop: 3950,
    scrollerTop: 20,
    clientHeight: 400,
    caretCenter: 3000,
    scrollHeight: 4400,
    bandTop: 50,
    bandBottom: 26,
  });
  assert.equal(top, 4000);
});

test('short documents cannot scroll', () => {
  const top = computeCenteredScrollTop({
    scrollTop: 0,
    scrollerTop: 0,
    clientHeight: 600,
    caretCenter: 300,
    scrollHeight: 300,
  });
  assert.equal(top, 0);
});
