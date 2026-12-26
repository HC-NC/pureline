import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createSessionTracker,
  formatActiveTime,
  formatSessionStats,
  IDLE_GAP_MS,
} from '../src/js/editor/session-stats.js';

test('session tracker reports word delta against the baseline', () => {
  const tracker = createSessionTracker({ now: () => 0 });
  tracker.reset('one two three');
  assert.deepEqual(tracker.snapshot('one two three'), { wordsDelta: 0, activeMs: 0 });
  tracker.noteInput();
  assert.equal(tracker.snapshot('one two three four five').wordsDelta, 2);
  assert.equal(tracker.snapshot('one').wordsDelta, -2);
  tracker.reset('fresh start');
  assert.equal(tracker.snapshot('fresh start').wordsDelta, 0);
});

test('session tracker counts active time only for gaps within the idle cutoff', () => {
  let clock = 1000;
  const tracker = createSessionTracker({ now: () => clock });
  tracker.reset('');
  tracker.noteInput();
  clock += 5000;
  tracker.noteInput();
  clock += 15000;
  tracker.noteInput();
  assert.equal(tracker.snapshot('').activeMs, 20000);
  // A long pause is not writing time and resets the chain.
  clock += IDLE_GAP_MS + 1;
  tracker.noteInput();
  clock += 10000;
  tracker.noteInput();
  assert.equal(tracker.snapshot('').activeMs, 30000);
});

test('session tracker ignores out-of-order clock samples', () => {
  let clock = 5000;
  const tracker = createSessionTracker({ now: () => clock });
  tracker.reset('');
  tracker.noteInput();
  clock = 4000;
  tracker.noteInput();
  assert.equal(tracker.snapshot('').activeMs, 0);
});

test('formatActiveTime renders compact durations', () => {
  assert.equal(formatActiveTime(0), '0s');
  assert.equal(formatActiveTime(42_000), '42s');
  assert.equal(formatActiveTime(60_000), '1m');
  assert.equal(formatActiveTime(-5), '0s');
  assert.equal(formatActiveTime(3_600_000), '1h 0m');
  assert.equal(formatActiveTime(4_320_000), '1h 12m');
});

test('formatSessionStats shows signed word gains and active time', () => {
  assert.equal(formatSessionStats({ wordsDelta: 12, activeMs: 180_000 }), '+12 words \u00b7 3m');
  assert.equal(formatSessionStats({ wordsDelta: -4, activeMs: 0 }), '-4 words \u00b7 0s');
  assert.equal(formatSessionStats({ wordsDelta: 0, activeMs: 12_000 }), '0 words \u00b7 12s');
  assert.equal(formatSessionStats(), '0 words \u00b7 0s');
});
