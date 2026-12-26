import test from 'node:test';
import assert from 'node:assert/strict';
import { createHistory } from '../src/js/editor/history.js';

function state(text, start = text.length, end = start) {
  return { text, start, end };
}

test('record captures prior state and undo/redo walk the stack', () => {
  const h = createHistory();
  h.reset(state(''));
  h.record(state('a'));
  h.record(state('ab'));
  assert.equal(h.canUndo(), true);
  assert.equal(h.canRedo(), false);

  assert.equal(h.undo().text, 'a');
  assert.equal(h.undo().text, '');
  assert.equal(h.undo(), null);
  assert.equal(h.canRedo(), true);

  assert.equal(h.redo().text, 'a');
  assert.equal(h.redo().text, 'ab');
  assert.equal(h.redo(), null);
  assert.equal(h.canUndo(), true);
});

test('typing coalesces within the window and key', () => {
  const h = createHistory({ coalesceMs: 750 });
  h.reset(state(''));
  h.record(state('a'), { coalesce: true, key: 'type:0', now: 1000 });
  h.record(state('ab'), { coalesce: true, key: 'type:0', now: 1200 });
  h.record(state('abc'), { coalesce: true, key: 'type:0', now: 1500 });
  assert.equal(h.size().undo, 1);
  assert.equal(h.current().text, 'abc');

  h.record(state('abcd'), { coalesce: true, key: 'type:0', now: 3000 });
  assert.equal(h.size().undo, 2);
  assert.equal(h.undo().text, 'abc');
  assert.equal(h.undo().text, '');
});

test('non-coalesced edits always create a step and clear redo', () => {
  const h = createHistory({ coalesceMs: 750 });
  h.reset(state(''));
  h.record(state('a'), { coalesce: true, key: 'type:0', now: 1000 });
  h.record(state('ab'), { coalesce: true, key: 'type:0', now: 1100 });
  h.record(state('ab!'), { coalesce: false, now: 1110 });
  assert.equal(h.size().undo, 2);
  assert.deepEqual(h.undo(), state('ab'));
  assert.equal(h.canRedo(), true);
  h.record(state('ab?'), { coalesce: false, now: 1200 });
  assert.equal(h.canRedo(), false);
  assert.equal(h.current().text, 'ab?');
});

test('formatting and paste break typing coalescing', () => {
  const h = createHistory();
  h.reset(state(''));
  h.record(state('a'), { coalesce: true, key: 'type:0', now: 1000 });
  h.record(state('a**b**'), { coalesce: false, now: 1050 });
  h.record(state('a**bc**'), { coalesce: true, key: 'type:0', now: 1100 });
  // The typing after the format did not merge with the typing before it.
  assert.equal(h.size().undo, 3);
  assert.deepEqual(h.undo(), state('a**b**'));
});

test('selection-only updates do not create steps', () => {
  const h = createHistory();
  h.reset(state('abc', 0, 0));
  h.record(state('abc', 2, 2));
  assert.equal(h.size().undo, 0);
  assert.deepEqual(h.current(), state('abc', 2, 2));
});

test('stack size is capped', () => {
  const h = createHistory({ limit: 3 });
  h.reset(state('0'));
  for (let i = 1; i <= 6; i += 1) h.record(state(String(i)));
  assert.equal(h.size().undo, 3);
  assert.equal(h.undo().text, '5');
  assert.equal(h.undo().text, '4');
  assert.equal(h.undo().text, '3');
  assert.equal(h.undo(), null);
});

test('reset clears both stacks', () => {
  const h = createHistory();
  h.reset(state('a'));
  h.record(state('b'));
  h.reset(state('fresh'));
  assert.equal(h.canUndo(), false);
  assert.equal(h.canRedo(), false);
  assert.equal(h.current().text, 'fresh');
});
