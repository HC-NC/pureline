import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStats, formatStats } from '../src/js/editor/stats.js';

test('empty document yields zero metrics and omits reading time', () => {
  const stats = computeStats('');
  assert.deepEqual(stats, { words: 0, chars: 0, paragraphs: 0, minutes: 0 });
  assert.equal(formatStats(stats), '0 words \u00b7 0 chars \u00b7 0 \u00b6');
  assert.deepEqual(computeStats(null), stats);
});

test('characters exclude newlines and paragraphs count non-empty lines', () => {
  const stats = computeStats('Hello world\n\nSecond para');
  assert.equal(stats.words, 4);
  assert.equal(stats.chars, 'Hello worldSecond para'.length);
  assert.equal(stats.paragraphs, 2);
});

test('reading time is at least one minute for any text', () => {
  assert.equal(computeStats('one two three').minutes, 1);
  const long = Array.from({ length: 401 }, () => 'word').join(' ');
  assert.equal(computeStats(long).minutes, 2);
});

test('formatted line matches the status bar format', () => {
  const stats = { words: 142, chars: 890, paragraphs: 3, minutes: 1 };
  assert.equal(formatStats(stats), '142 words \u00b7 890 chars \u00b7 3 \u00b6 \u00b7 1 min');
});
