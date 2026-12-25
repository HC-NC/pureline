import test from 'node:test';
import assert from 'node:assert/strict';
import { compareVersions } from '../src/js/ui/version-footer.js';

test('version comparison handles leading v, missing parts and numeric ordering', () => {
  assert.equal(compareVersions('v1.0.0', '1.0.0'), 0);
  assert.equal(compareVersions('1.0.1', '1.0.0'), 1);
  assert.equal(compareVersions('1.0.0', '1.0.1'), -1);
  assert.equal(compareVersions('v1.10.0', '1.9.9'), 1);
  assert.equal(compareVersions('1.0', '1.0.0'), 0);
  assert.equal(compareVersions('2.0.0', '10.0.0'), -1);
});
