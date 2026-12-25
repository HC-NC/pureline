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
