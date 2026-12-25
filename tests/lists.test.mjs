import test from 'node:test';
import assert from 'node:assert/strict';
import { listContinuation } from '../src/js/editor/lists.js';

test('bullet and hyphen lists are recognised', () => {
  assert.deepEqual(listContinuation('• item'), {
    prefix: '• ',
    indent: '',
    marker: '•',
    content: 'item',
    isMarkerOnly: false,
  });
  assert.deepEqual(listContinuation('- item'), {
    prefix: '- ',
    indent: '',
    marker: '-',
    content: 'item',
    isMarkerOnly: false,
  });
});

test('leading indentation is preserved and tabs normalise to two spaces', () => {
  assert.equal(listContinuation('  • nested').prefix, '  • ');
  assert.equal(listContinuation('  • nested').indent, '  ');
  assert.equal(listContinuation('\t- nested').prefix, '  - ');
});

test('marker-only lines are detected for list exit', () => {
  assert.equal(listContinuation('• ').isMarkerOnly, true);
  assert.equal(listContinuation('- ').isMarkerOnly, true);
  assert.equal(listContinuation('  •   ').isMarkerOnly, true);
  assert.equal(listContinuation('• item').isMarkerOnly, false);
});

test('non-list text and malformed markers are ignored', () => {
  assert.equal(listContinuation('plain text'), null);
  assert.equal(listContinuation('•item'), null);
  assert.equal(listContinuation('-- item'), null);
  assert.equal(listContinuation('1. item'), null);
  assert.equal(listContinuation(''), null);
});
