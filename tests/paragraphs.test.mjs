import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_ATTRIBUTE,
  diffTextEdit,
  isAllowedParagraphAttribute,
} from '../src/js/editor/paragraphs.js';

test('the focus marker is the only allowed paragraph attribute', () => {
  assert.equal(ACTIVE_ATTRIBUTE, 'data-active');
  assert.equal(isAllowedParagraphAttribute('data-active'), true);
  assert.equal(isAllowedParagraphAttribute('class'), false);
  assert.equal(isAllowedParagraphAttribute('style'), false);
  assert.equal(isAllowedParagraphAttribute('contenteditable'), false);
});

test('diffTextEdit returns only the changed span, preserving surrounding text', () => {
  assert.equal(diffTextEdit('same', 'same'), null);
  assert.deepEqual(diffTextEdit('', 'a'), { start: 0, removeCount: 0, insert: 'a' });
  assert.deepEqual(diffTextEdit('hel', 'hello'), { start: 3, removeCount: 0, insert: 'lo' });
  assert.deepEqual(diffTextEdit('hello', 'hel'), { start: 3, removeCount: 2, insert: '' });
  // Smart typography rewrites the trailing trigger in place (-- -> em dash).
  assert.deepEqual(diffTextEdit('a --', 'a \u2014'), { start: 2, removeCount: 2, insert: '\u2014' });
  // Mid-word replacement keeps the prefix and suffix untouched.
  assert.deepEqual(diffTextEdit('word', 'ward'), { start: 1, removeCount: 1, insert: 'a' });
  // Insertion in the middle keeps the suffix.
  assert.deepEqual(diffTextEdit('ab', 'acb'), { start: 1, removeCount: 0, insert: 'c' });
  // Grapheme/UTF-16 changes are exact at code-unit level.
  assert.deepEqual(diffTextEdit('\u0431\u0443\u043a', '\u0431\u0443\u043a\u0432'), {
    start: 3,
    removeCount: 0,
    insert: '\u0432',
  });
});

test('diffTextEdit edit always reconstructs the next text', () => {
  const cases = [
    ['', ''],
    ['a', 'a'],
    ['abc', 'axc'],
    ['abc', 'abcabc'],
    ['abcabc', 'abc'],
    ['\u2014', '--'],
    ['hello world', 'hello brave world'],
  ];
  for (const [before, after] of cases) {
    const edit = diffTextEdit(before, after);
    if (!edit) {
      assert.equal(before, after);
      continue;
    }
    const rebuilt = before.slice(0, edit.start) + edit.insert + before.slice(edit.start + edit.removeCount);
    assert.equal(rebuilt, after, `${before} -> ${after}`);
  }
});
