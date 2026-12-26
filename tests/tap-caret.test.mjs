import test from 'node:test';
import assert from 'node:assert/strict';
import { correctedTapOffset, TAP_MAX_MOVE, TAP_MAX_DURATION } from '../src/js/editor/tap-caret.js';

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
