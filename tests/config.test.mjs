import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, sanitizeConfig } from '../src/js/core/store.js';

test('defaults include the Iteration 2 typography and behaviour keys', () => {
  assert.equal(DEFAULT_CONFIG.fontFamily, 'system-serif');
  assert.equal(DEFAULT_CONFIG.lineHeight, 1.7);
  assert.equal(DEFAULT_CONFIG.sideMargin, 6);
  assert.equal(DEFAULT_CONFIG.autosave, true);
  assert.equal(DEFAULT_CONFIG.smartTypography, true);
  assert.equal('columnWidth' in DEFAULT_CONFIG, false);
});

test('missing or invalid input resolves to a complete default config', () => {
  assert.deepEqual(sanitizeConfig(null), { ...DEFAULT_CONFIG });
  assert.deepEqual(sanitizeConfig('nope'), { ...DEFAULT_CONFIG });
  assert.deepEqual(sanitizeConfig({ theme: 'neon', fontFamily: 'comic-sans', focusUnit: 'word' }), {
    ...DEFAULT_CONFIG,
  });
});

test('numeric ranges are clamped on both ends', () => {
  const low = sanitizeConfig({ fontSize: 1, lineHeight: 0, sideMargin: -5, dim: 0 });
  assert.equal(low.fontSize, 12);
  assert.equal(low.lineHeight, 1.1);
  assert.equal(low.sideMargin, 0);
  assert.equal(low.dim, 0.1);

  const high = sanitizeConfig({ fontSize: 100, lineHeight: 9, sideMargin: 99, dim: 5 });
  assert.equal(high.fontSize, 36);
  assert.equal(high.lineHeight, 2.5);
  assert.equal(high.sideMargin, 25);
  assert.equal(high.dim, 0.9);
});

test('statusBar defaults to true and only accepts booleans', () => {
  assert.equal(DEFAULT_CONFIG.statusBar, true);
  assert.equal('topPadding' in DEFAULT_CONFIG, false);
  assert.equal(sanitizeConfig({ statusBar: false }).statusBar, false);
  assert.equal(sanitizeConfig({ statusBar: 'yes' }).statusBar, true);
});

test('sessionStats defaults off and only accepts booleans', () => {
  assert.equal(DEFAULT_CONFIG.sessionStats, false);
  assert.equal(sanitizeConfig({ sessionStats: true }).sessionStats, true);
  assert.equal(sanitizeConfig({ sessionStats: 'yes' }).sessionStats, false);
});

test('legacy topPadding is dropped from persisted config', () => {
  const config = sanitizeConfig({ topPadding: 40, lineHeight: 1.7 });
  assert.equal('topPadding' in config, false);
  assert.equal(config.lineHeight, 1.7);
});

test('valid values are preserved and legacy columnWidth is dropped', () => {
  const config = sanitizeConfig({
    theme: 'dark',
    fontFamily: 'georgia',
    lineHeight: 1.8,
    sideMargin: 8,
    autosave: false,
    smartTypography: false,
    typewriter: true,
    columnWidth: 40,
  });
  assert.equal(config.theme, 'dark');
  assert.equal(config.fontFamily, 'georgia');
  assert.equal(config.lineHeight, 1.8);
  assert.equal(config.sideMargin, 8);
  assert.equal(config.autosave, false);
  assert.equal(config.smartTypography, false);
  assert.equal(config.typewriter, true);
  assert.equal('columnWidth' in config, false);
});

test('boolean settings only accept booleans', () => {
  const config = sanitizeConfig({
    typewriter: 'yes',
    muted: 1,
    spellcheck: null,
    smartTypography: 'true',
    autosave: 0,
  });
  assert.equal(config.typewriter, DEFAULT_CONFIG.typewriter);
  assert.equal(config.muted, DEFAULT_CONFIG.muted);
  assert.equal(config.spellcheck, DEFAULT_CONFIG.spellcheck);
  assert.equal(config.smartTypography, DEFAULT_CONFIG.smartTypography);
  assert.equal(config.autosave, DEFAULT_CONFIG.autosave);
});

test('paragraph lengths keep their legacy clamping', () => {
  const config = sanitizeConfig({ pGap: 10, pIndent: '8em' });
  assert.equal(config.pGap, '3em');
  assert.equal(config.pIndent, '5em');
});
