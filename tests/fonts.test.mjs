import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_FONT_ID, FONT_FAMILIES, fontStack, isFontId } from '../src/js/core/fonts.js';

test('default font id is part of the curated list', () => {
  assert.ok(isFontId(DEFAULT_FONT_ID));
});

test('font families have unique ids, labels, and non-empty stacks', () => {
  const ids = new Set();
  for (const font of FONT_FAMILIES) {
    assert.ok(font.id && !ids.has(font.id), `duplicate or empty id: ${font.id}`);
    ids.add(font.id);
    assert.ok(font.label);
    assert.ok(font.stack.includes(','));
  }
});

test('fontStack resolves known ids and falls back to the default stack', () => {
  const georgia = FONT_FAMILIES.find((font) => font.id === 'georgia');
  assert.equal(fontStack('georgia'), georgia.stack);
  assert.equal(fontStack('missing-font'), fontStack(DEFAULT_FONT_ID));
  assert.equal(fontStack(undefined), fontStack(DEFAULT_FONT_ID));
});

test('custom and installed local families are accepted and quoted', () => {
  assert.equal(isFontId('custom'), true);
  assert.equal(isFontId('local:New York'), true);
  assert.equal(isFontId('local:'), false);
  assert.equal(isFontId('local:bad;name'), false);
  assert.ok(fontStack('custom', 'New York').startsWith('"New York", '));
  assert.equal(fontStack('custom', ''), fontStack(DEFAULT_FONT_ID));
  assert.ok(fontStack('local:Iowan Old Style').startsWith('"Iowan Old Style", '));
});
