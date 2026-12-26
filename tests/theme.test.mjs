import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import {
  DEFAULT_CONFIG,
  THEME_PRESETS,
  THEME_CYCLE,
  sanitizeConfig,
  sanitizeCustomTheme,
  sanitizeHexColor,
  resolveTheme,
  themeApplication,
} from '../src/js/core/store.js';
import { nextTheme } from '../src/js/ui/theme.js';

const html = readFileSync(new URL('../src/index.html', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/styles/tokens.css', import.meta.url), 'utf8');
const match = html.match(/<script>\s*\/\* First-paint theme guard[\s\S]*?<\/script>/);
assert.ok(match, 'first-paint theme guard script exists in index.html');
const scriptSource = match[0].replace(/^<script>/, '').replace(/<\/script>$/, '');

function runGuard(saved, prefersDark) {
  const attrs = {};
  const vars = {};
  let colorScheme = '';
  let metaColor = null;
  const root = {
    setAttribute(name, value) {
      attrs[name] = value;
    },
    style: {
      setProperty(name, value) {
        vars[name] = value;
      },
      get colorScheme() {
        return colorScheme;
      },
      set colorScheme(value) {
        colorScheme = value;
      },
    },
  };
  const sandbox = {
    window: {
      __purelineVersion: '',
      matchMedia: () => ({ matches: prefersDark }),
    },
    document: {
      documentElement: root,
      querySelector: (selector) => (selector === 'meta[name="theme-color"]'
        ? { setAttribute: (name, value) => { if (name === 'content') metaColor = value; } }
        : null),
    },
    localStorage: {
      getItem: (key) => (key === 'pureline.config.v1' && saved != null ? JSON.stringify(saved) : null),
    },
  };
  vm.runInNewContext(scriptSource, sandbox, { filename: 'index-inline-theme.js' });
  return { theme: attrs['data-theme'], vars, colorScheme, metaColor };
}

test('first-paint guard resolves presets and auto exactly like the store', () => {
  for (const prefersDark of [false, true]) {
    for (const rawTheme of [undefined, 'auto', 'light', 'paper', 'dark', 'oled', 'bogus']) {
      const saved = rawTheme === undefined ? null : { theme: rawTheme };
      const config = sanitizeConfig(saved);
      const expected = resolveTheme(config.theme, prefersDark);
      const result = runGuard(saved, prefersDark);
      assert.equal(result.theme, expected, `theme ${rawTheme} dark=${prefersDark}`);
      assert.equal(result.metaColor, THEME_PRESETS[expected].bg);
      assert.equal(result.colorScheme, '');
    }
  }
});

test('first-paint guard migrates legacy theme names like the store', () => {
  assert.equal(runGuard({ theme: 'system' }, true).theme, 'dark');
  assert.equal(runGuard({ theme: 'sepia' }, false).theme, 'paper');
  assert.equal(sanitizeConfig({ theme: 'system' }).theme, 'auto');
  assert.equal(sanitizeConfig({ theme: 'sepia' }).theme, 'paper');
});

test('first-paint guard applies custom colors exactly like themeApplication', () => {
  const cases = [
    {
      theme: 'custom',
      customTheme: { bg: '#101820', text: '#F0F1F2', muted: '#8a9', accent: '#ff8800', surface: '#1c2630' },
    },
    {
      theme: 'custom',
      customTheme: { bg: '#ffffff', text: 'not-a-color', muted: '#12345', accent: '#ABCDEF' },
    },
    { theme: 'custom' },
  ];
  for (const prefersDark of [false, true]) {
    for (const saved of cases) {
      const config = sanitizeConfig(saved);
      const expected = themeApplication('custom', config.customTheme);
      const result = runGuard(saved, prefersDark);
      assert.equal(result.theme, 'custom');
      assert.equal(result.colorScheme, expected.scheme);
      assert.equal(result.metaColor, expected.metaColor);
      assert.deepEqual(result.vars, expected.vars);
    }
  }
});

test('preset palettes in tokens.css match THEME_PRESETS', () => {
  for (const name of ['light', 'paper', 'dark', 'oled']) {
    assert.ok(css.includes(`[data-theme="${name}"]`), `selector for ${name}`);
    const preset = THEME_PRESETS[name];
    assert.ok(css.includes(`--bg: ${preset.bg};`), `${name} bg`);
    assert.ok(css.includes(`--bg-raised: ${preset.surface};`), `${name} surface`);
    assert.ok(css.includes(`--ink: ${preset.text};`), `${name} text`);
    assert.ok(css.includes(`--ink-soft: ${preset.muted};`), `${name} muted`);
    assert.ok(css.includes(`--accent: ${preset.accent};`), `${name} accent`);
  }
});

test('custom theme sanitization accepts only 3/6-digit hex colors', () => {
  assert.equal(sanitizeHexColor('#abc'), '#aabbcc');
  assert.equal(sanitizeHexColor('#A1B2C3'), '#a1b2c3');
  assert.equal(sanitizeHexColor('red'), null);
  assert.equal(sanitizeHexColor('#12345'), null);
  const clean = sanitizeCustomTheme({ bg: '#000', text: 'bad', accent: '#FF0000' });
  assert.equal(clean.bg, '#000000');
  assert.equal(clean.text, DEFAULT_CONFIG.customTheme.text);
  assert.equal(clean.accent, '#ff0000');
  assert.equal(clean.surface, DEFAULT_CONFIG.customTheme.surface);
});

test('theme cycle shortcut walks light → paper → dark → oled → light and custom → light', () => {
  assert.deepEqual([...THEME_CYCLE], ['light', 'paper', 'dark', 'oled']);
  assert.equal(nextTheme('light'), 'paper');
  assert.equal(nextTheme('paper'), 'dark');
  assert.equal(nextTheme('dark'), 'oled');
  assert.equal(nextTheme('oled'), 'light');
  assert.equal(nextTheme('custom'), 'light');
  assert.equal(nextTheme('auto'), 'light');
});
