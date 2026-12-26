import test from 'node:test';
import assert from 'node:assert/strict';
import {
  findMatches,
  locateTextOffset,
  matchIndexAtOrAfter,
  replaceAllMatches,
  serializedOffset,
  stepMatch,
} from '../src/js/editor/search.js';

test('findMatches matches literally and skips regex metacharacters', () => {
  assert.deepEqual(findMatches('a.b axb', 'a.b'), [{ start: 0, end: 3 }]);
  assert.deepEqual(findMatches('aaaa', 'aa'), [{ start: 0, end: 2 }, { start: 2, end: 4 }]);
  assert.deepEqual(findMatches('hello', ''), []);
});

test('findMatches is case-insensitive by default and respects caseSensitive', () => {
  assert.deepEqual(findMatches('Hello hello', 'HELLO'), [{ start: 0, end: 5 }, { start: 6, end: 11 }]);
  assert.deepEqual(findMatches('Hello hello', 'hello', { caseSensitive: true }), [{ start: 6, end: 11 }]);
  assert.deepEqual(findMatches('Привет мир', 'привет'), [{ start: 0, end: 6 }]);
});

test('findMatches spans paragraph newlines', () => {
  assert.deepEqual(findMatches('one\ntwo\nthree', 'one\ntwo'), [{ start: 0, end: 7 }]);
  assert.deepEqual(findMatches('aaa', 'aaaa'), []);
});

test('matchIndexAtOrAfter selects the match at or after an offset and wraps', () => {
  const matches = [{ start: 0, end: 3 }, { start: 10, end: 13 }];
  assert.equal(matchIndexAtOrAfter(matches, 0), 0);
  assert.equal(matchIndexAtOrAfter(matches, 3), 1);
  assert.equal(matchIndexAtOrAfter(matches, 11), 1);
  assert.equal(matchIndexAtOrAfter(matches, 20), 0);
  assert.equal(matchIndexAtOrAfter([], 0), -1);
});

test('stepMatch moves both ways with wrapping', () => {
  const matches = [{ start: 0, end: 1 }, { start: 2, end: 3 }, { start: 4, end: 5 }];
  assert.equal(stepMatch(matches, -1, 1), 0);
  assert.equal(stepMatch(matches, 0, 1), 1);
  assert.equal(stepMatch(matches, 2, 1), 0);
  assert.equal(stepMatch(matches, 0, -1), 2);
  assert.equal(stepMatch(matches, 1, -1), 0);
  assert.equal(stepMatch(matches, -1, -1), 2);
  assert.equal(stepMatch([], 0, 1), -1);
});

test('replaceAllMatches replaces literally and counts matches', () => {
  const result = replaceAllMatches('foo bar foo', 'foo', '$&');
  assert.equal(result.text, '$& bar $&');
  assert.equal(result.count, 2);
  assert.deepEqual(replaceAllMatches('same', 'missing', 'x'), { text: 'same', count: 0 });
  assert.deepEqual(replaceAllMatches('A a', 'a', 'b', { caseSensitive: true }), { text: 'A b', count: 1 });
});

test('serialized offset conversion round-trips across paragraphs', () => {
  const lines = [3, 0, 4];
  assert.equal(serializedOffset(lines, 0, 1), 1);
  assert.equal(serializedOffset(lines, 1, 0), 4);
  assert.equal(serializedOffset(lines, 2, 2), 7);
  const text = 'abc\n\ndefg';
  assert.deepEqual(locateTextOffset(text, 0), { paragraphIndex: 0, charOffset: 0 });
  assert.deepEqual(locateTextOffset(text, 4), { paragraphIndex: 1, charOffset: 0 });
  assert.deepEqual(locateTextOffset(text, 5), { paragraphIndex: 2, charOffset: 0 });
  assert.deepEqual(locateTextOffset(text, 99), { paragraphIndex: 2, charOffset: 4 });
});
