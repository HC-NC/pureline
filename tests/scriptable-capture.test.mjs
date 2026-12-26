import test from 'node:test';
import assert from 'node:assert/strict';
import { createScriptableAdapter } from '../src/js/storage/scriptable-adapter.js';

test('native captures queue until a listener attaches and then deliver live', () => {
  const previousWindow = globalThis.window;
  globalThis.window = { __pureline: {} };
  try {
    const adapter = createScriptableAdapter();
    const api = globalThis.window.__pureline;
    api.nativeCapture('from share', '', '');
    api.nativeCapture('', '', 'new'); // empty captures are ignored
    api.nativeCapture('second', 'note.txt', 'new');

    const seen = [];
    const off = adapter.onCapture((capture) => seen.push(capture));
    assert.deepEqual(seen, [
      { text: 'from share', name: null, mode: null },
      { text: 'second', name: 'note.txt', mode: 'new' },
    ]);

    api.nativeCapture('live', '', 'append');
    assert.deepEqual(seen[2], { text: 'live', name: null, mode: 'append' });

    off();
    api.nativeCapture('queued again', '', 'bogus');
    const next = [];
    const offNext = adapter.onCapture((capture) => next.push(capture));
    assert.deepEqual(next, [{ text: 'queued again', name: null, mode: null }]);
    offNext();
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});
