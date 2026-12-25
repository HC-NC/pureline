import test from 'node:test';
import assert from 'node:assert/strict';
import { applyTypographicInsert } from '../src/js/editor/typography.js';

function insert(paragraphText, start, data, end = start, smart = true) {
  return applyTypographicInsert({ paragraphText, start, end, data, smart });
}

test('smart typography can be disabled', () => {
  assert.equal(insert('a-', 2, '-', 2, false), null);
});

test('double hyphen becomes an em dash', () => {
  assert.deepEqual(insert('a-', 2, '-'), { text: 'a—', caretOffset: 2 });
  assert.deepEqual(insert('-', 1, '-'), { text: '—', caretOffset: 1 });
  assert.equal(insert('a', 1, '-'), null);
  assert.equal(insert('a-', 0, '-', 2), null);
});

test('three dots become an ellipsis', () => {
  assert.deepEqual(insert('a..', 3, '.'), { text: 'a…', caretOffset: 2 });
  assert.equal(insert('a.', 2, '.'), null);
  assert.equal(insert('a..', 0, '.', 3), null);
});

test('straight quotes become contextual guillemets', () => {
  assert.deepEqual(insert('', 0, '"'), { text: '«', caretOffset: 1 });
  assert.deepEqual(insert('Hello ', 6, '"'), { text: 'Hello «', caretOffset: 7 });
  assert.deepEqual(insert('(', 1, '"'), { text: '(«', caretOffset: 2 });
  assert.deepEqual(insert('—', 1, '"'), { text: '—«', caretOffset: 2 });
  assert.deepEqual(insert('Hello', 5, '"'), { text: 'Hello»', caretOffset: 6 });
  assert.deepEqual(insert('(hi)', 4, '"'), { text: '(hi)»', caretOffset: 5 });
});

test('a quote replaces a selection and uses the text before it for context', () => {
  assert.deepEqual(insert('say hello', 4, '"', 9), { text: 'say «', caretOffset: 5 });
  assert.deepEqual(insert('say "hello"', 5, '"', 11), { text: 'say "»', caretOffset: 6 });
});

test('unrelated input is left to the browser', () => {
  assert.equal(insert('abc', 3, 'd'), null);
  assert.equal(insert('abc', 3, '--'), null);
});
