import test from 'node:test';
import assert from 'node:assert/strict';
import { canOpenExternally, compareVersions, openExternalUrl } from '../src/js/ui/version-footer.js';

test('version comparison handles leading v, missing parts and numeric ordering', () => {
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0.1', '1.0.0'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('v1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('2.0.0', '10.0.0'), -1);
});

test('standard browsers leave update links to default anchor navigation', () => {
  assert.equal(canOpenExternally({}), false);
  assert.equal(canOpenExternally({ win: {} }), false);
  assert.equal(openExternalUrl({ url: 'https://github.com/HC-NC/pureline/releases/tag/v1.1.1' }), false);
});

test('Tauri adapter openExternal handles update links', () => {
  const opened = [];
  const bridge = {
    kind: 'tauri',
    openExternal(url) {
      opened.push(url);
      return Promise.resolve();
    },
  };
  const url = 'https://github.com/HC-NC/pureline/releases/tag/v1.1.1';
  assert.equal(canOpenExternally({ bridge }), true);
  assert.equal(openExternalUrl({ url, bridge }), true);
  assert.deepEqual(opened, [url]);
});

test('Tauri internals fall back to plugin:opener|open_url when bridge lacks openExternal', () => {
  const calls = [];
  const win = {
    __TAURI_INTERNALS__: {
      invoke(cmd, args) {
        calls.push({ cmd, args });
        return Promise.resolve();
      },
    },
  };
  const url = 'https://github.com/HC-NC/pureline/releases/latest';
  assert.equal(canOpenExternally({ win }), true);
  assert.equal(openExternalUrl({ url, win }), true);
  assert.deepEqual(calls, [{ cmd: 'plugin:opener|open_url', args: { url } }]);
});

test('non-http URLs are never handed to the Tauri opener', () => {
  const opened = [];
  const bridge = {
    kind: 'tauri',
    openExternal(url) {
      opened.push(url);
      return Promise.resolve();
    },
  };
  assert.equal(openExternalUrl({ url: 'javascript:alert(1)', bridge }), false);
  assert.equal(openExternalUrl({ url: 'file:///etc/passwd', bridge }), false);
  assert.equal(openExternalUrl({ url: '', bridge }), false);
  assert.equal(opened.length, 0);
});
