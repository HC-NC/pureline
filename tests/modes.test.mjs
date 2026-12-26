import test from 'node:test';
import assert from 'node:assert/strict';
import { emitter } from '../src/js/core/emitter.js';
import { applyModeClasses, isZen, setZen, toggleZen } from '../src/js/ui/modes.js';

test('reading mode toggles the ephemeral zen class and emits events', () => {
  const classes = new Map();
  const previousDocument = globalThis.document;
  globalThis.document = {
    documentElement: {
      classList: {
        toggle(name, on) {
          classes.set(name, Boolean(on));
        },
      },
    },
  };
  const events = [];
  const off = emitter.on('zen:change', (payload) => events.push(payload.zen));
  try {
    assert.equal(isZen(), false);
    assert.equal(setZen(true), true);
    assert.equal(isZen(), true);
    assert.equal(classes.get('zen-mode'), true);
    assert.deepEqual(events, [true]);
    // Re-setting the same state does not re-emit.
    setZen(true);
    assert.deepEqual(events, [true]);
    assert.equal(toggleZen(), false);
    assert.equal(isZen(), false);
    assert.equal(classes.get('zen-mode'), false);
    assert.deepEqual(events, [true, false]);
    // Config/mode sync preserves the current zen state.
    setZen(true);
    applyModeClasses({ focusUnit: 'off', typewriter: true, muted: false });
    assert.equal(classes.get('zen-mode'), true);
    assert.equal(classes.get('typewriter-mode'), true);
    assert.equal(classes.get('focus-mode'), false);
    setZen(false);
  } finally {
    off();
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});
