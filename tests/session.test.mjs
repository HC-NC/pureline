import test from 'node:test';
import assert from 'node:assert/strict';
import { needsUnsavedGuard, resolveCaptureAction, suggestFileName } from '../src/js/storage/document-session.js';

test('a clean document never needs an unsaved-changes guard', () => {
  assert.equal(needsUnsavedGuard({ dirty: false, name: null, autosave: true, hasText: true }), false);
  assert.equal(needsUnsavedGuard({ dirty: false, name: 'notes.txt', autosave: false, hasText: true }), false);
});

test('untitled buffers guard only when they contain text', () => {
  assert.equal(needsUnsavedGuard({ dirty: true, name: null, autosave: true, hasText: true }), true);
  assert.equal(needsUnsavedGuard({ dirty: true, name: null, autosave: false, hasText: true }), true);
  assert.equal(needsUnsavedGuard({ dirty: true, name: null, autosave: true, hasText: false }), false);
});

test('bound files guard only when autosave is disabled', () => {
  assert.equal(needsUnsavedGuard({ dirty: true, name: 'notes.txt', autosave: true, hasText: true }), false);
  assert.equal(needsUnsavedGuard({ dirty: true, name: 'notes.txt', autosave: false, hasText: true }), true);
  assert.equal(needsUnsavedGuard({ dirty: true, name: 'notes.txt', autosave: false, hasText: false }), true);
});

test('suggestFileName derives a safe txt name from the first non-empty line', () => {
  assert.equal(suggestFileName('\n  Hello / world: test?  \nmore'), 'Hello world test.txt');
  assert.equal(suggestFileName('   \n'), 'untitled.txt');
  assert.equal(suggestFileName(''), 'untitled.txt');
});

test('capture action defaults to append with an open document and honours explicit mode', () => {
  assert.equal(resolveCaptureAction(null, true), 'append');
  assert.equal(resolveCaptureAction(null, false), 'new');
  assert.equal(resolveCaptureAction('new', true), 'new');
  assert.equal(resolveCaptureAction('append', false), 'append');
  assert.equal(resolveCaptureAction('bogus', true), 'append');
});
