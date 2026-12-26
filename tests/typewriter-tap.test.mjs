import test from 'node:test';
import assert from 'node:assert/strict';
import { createTapGate } from '../src/js/editor/typewriter.js';

function fakeClock() {
  let now = 0;
  let nextId = 1;
  const jobs = new Map();
  return {
    schedule(fn, ms) {
      const id = nextId;
      nextId += 1;
      jobs.set(id, { fn, at: now + ms });
      return id;
    },
    cancel(id) {
      jobs.delete(id);
    },
    advance(ms) {
      const target = now + ms;
      for (;;) {
        let upcoming = null;
        for (const [id, job] of jobs) {
          if (job.at <= target && (!upcoming || job.at < upcoming.at)) {
            upcoming = { id, fn: job.fn, at: job.at };
          }
        }
        if (!upcoming) break;
        jobs.delete(upcoming.id);
        now = upcoming.at;
        upcoming.fn();
      }
      now = target;
    },
  };
}

function makeGate(overrides = {}) {
  const clock = fakeClock();
  let settled = 0;
  const gate = createTapGate({
    settleDelay: 90,
    fallbackDelay: 320,
    schedule: (fn, ms) => clock.schedule(fn, ms),
    cancel: (id) => clock.cancel(id),
    onSettle: () => { settled += 1; },
    ...overrides,
  });
  return { gate, clock, settled: () => settled };
}

test('a tap with no selectionchange settles after the fallback deadline', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  assert.equal(gate.isPending(), true);
  gate.up();
  assert.equal(gate.isReleased(), true);
  clock.advance(319);
  assert.equal(settled(), 0);
  clock.advance(1);
  assert.equal(settled(), 1);
  assert.equal(gate.isPending(), false);
});

test('selectionchange after pointerup debounces the settle until the caret lands', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  gate.up();
  clock.advance(100);
  assert.equal(gate.selection(), true);
  clock.advance(89);
  assert.equal(settled(), 0);
  // Another caret update from the native tap restarts the quiet window.
  assert.equal(gate.selection(), true);
  clock.advance(89);
  assert.equal(settled(), 0);
  clock.advance(1);
  assert.equal(settled(), 1);
});

test('selectionchange before pointerup does not settle early', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  assert.equal(gate.selection(), false);
  gate.up();
  clock.advance(319);
  assert.equal(settled(), 0);
  clock.advance(1);
  assert.equal(settled(), 1);
});

test('cancel (manual scroll/drag) drops a pending tap without settling', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  gate.up();
  gate.cancel();
  gate.up();
  clock.advance(1000);
  assert.equal(settled(), 0);
  assert.equal(gate.isPending(), false);
});

test('pointerup without pointerdown is ignored', () => {
  const { gate, clock, settled } = makeGate();
  gate.up();
  clock.advance(1000);
  assert.equal(settled(), 0);
});

test('viewport geometry change during a tap re-arms the settle deadline', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  gate.up();
  clock.advance(200);
  // Keyboard/layout geometry changes while the tap caret is landing.
  assert.equal(gate.geometry(), true);
  clock.advance(319);
  assert.equal(settled(), 0);
  clock.advance(1);
  assert.equal(settled(), 1);
});

test('geometry events debounce with selectionchange during the same tap', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  gate.up();
  clock.advance(250);
  assert.equal(gate.geometry(), true);
  clock.advance(100);
  assert.equal(gate.selection(), true);
  // Selection settle window (90ms) is shorter than the geometry fallback.
  clock.advance(89);
  assert.equal(settled(), 0);
  assert.equal(gate.geometry(), true);
  clock.advance(319);
  assert.equal(settled(), 0);
  clock.advance(1);
  assert.equal(settled(), 1);
});

test('geometry before pointerup is ignored and cancel clears the gate', () => {
  const { gate, clock, settled } = makeGate();
  gate.down();
  assert.equal(gate.geometry(), false);
  gate.up();
  assert.equal(gate.geometry(), true);
  gate.cancel();
  clock.advance(1000);
  assert.equal(settled(), 0);
  assert.equal(gate.isPending(), false);
});
