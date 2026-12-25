import test from 'node:test';
import assert from 'node:assert/strict';
import { ACTIVE_ATTRIBUTE, isAllowedParagraphAttribute } from '../src/js/editor/paragraphs.js';

test('the focus marker is the only allowed paragraph attribute', () => {
  assert.equal(ACTIVE_ATTRIBUTE, 'data-active');
  assert.equal(isAllowedParagraphAttribute('data-active'), true);
  assert.equal(isAllowedParagraphAttribute('class'), false);
  assert.equal(isAllowedParagraphAttribute('style'), false);
  assert.equal(isAllowedParagraphAttribute('contenteditable'), false);
});
