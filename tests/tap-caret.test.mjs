import test from 'node:test';
import assert from 'node:assert/strict';
import {
  correctedTapOffset,
  DOUBLE_TAP_DISTANCE,
  DOUBLE_TAP_MS,
  isConsecutiveTap,
  TAP_MAX_MOVE,
  TAP_MAX_DURATION,
} from '../src/js/editor/tap-caret.js';

const base = {
  pointerType: 'touch',
  moved: 2,
  duration: 120,
  composing: false,
  hasNativeSelection: true,
  nativeCollapsed: true,
  nativeParagraph: 0,
  nativeOffset: 9,
  resolvedParagraph: 0,
  resolvedOffset: 4,
  gestureIntervened: false,
};

test('corrects a tap where the native caret jumped to the end of the word', () => {
  assert.equal(correctedTapOffset(base), 4);
});

test('leaves the caret alone when native and resolved offsets agree', () => {
  assert.equal(correctedTapOffset({ ...base, nativeOffset: 4 }), null);
});

test('ignores mouse pointers and composition', () => {
  assert.equal(correctedTapOffset({ ...base, pointerType: 'mouse' }), null);
  assert.equal(correctedTapOffset({ ...base, composing: true }), null);
});

test('ignores drags, long presses, and non-collapsed selections', () => {
  assert.equal(correctedTapOffset({ ...base, moved: TAP_MAX_MOVE + 1 }), null);
  assert.equal(correctedTapOffset({ ...base, duration: TAP_MAX_DURATION + 1 }), null);
  assert.equal(correctedTapOffset({ ...base, gestureIntervened: true }), null);
  assert.equal(correctedTapOffset({ ...base, nativeCollapsed: false }), null);
  assert.equal(correctedTapOffset({ ...base, hasNativeSelection: false }), null);
});

test('ignores taps whose point cannot be resolved', () => {
  assert.equal(correctedTapOffset({ ...base, resolvedOffset: null }), null);
  assert.equal(correctedTapOffset({ ...base, resolvedParagraph: null }), null);
});

test('suppresses correction on the second and third tap of a multi-tap gesture', () => {
  assert.equal(correctedTapOffset({ ...base, multiTap: true }), null);

  const first = { x: 100, y: 100, time: 1000 };
  const second = { x: 104, y: 103, time: 1000 + DOUBLE_TAP_MS };
  const third = { x: 106, y: 102, time: 1000 + DOUBLE_TAP_MS * 2 };
  assert.equal(isConsecutiveTap(null, first), false);
  assert.equal(isConsecutiveTap(first, second), true);
  assert.equal(isConsecutiveTap(second, third), true);

  const tooLate = { x: 104, y: 103, time: 1000 + DOUBLE_TAP_MS + 1 };
  assert.equal(isConsecutiveTap(first, tooLate), false);
  const tooFar = { x: 100 + DOUBLE_TAP_DISTANCE, y: 100, time: 1100 };
  assert.equal(isConsecutiveTap(first, tooFar), false);
  const justInside = { x: 100 + DOUBLE_TAP_DISTANCE - 1, y: 100, time: 1100 };
  assert.equal(isConsecutiveTap(first, justInside), true);
});
