import test from 'node:test';
import assert from 'node:assert/strict';
import { createWebDraft, DRAFT_KEY, DRAFT_MAX_CHARS } from '../src/js/storage/web-draft.js';
import { createDraftStore, normalizeDraft } from '../src/js/storage/draft.js';

function memoryStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, String(value)),
    removeItem: (key) => map.delete(key),
  };
}

test('web draft writes, reads, and clears a draft', () => {
  const storage = memoryStorage();
  const draft = createWebDraft(storage);
  assert.equal(draft.read(), null);
  draft.write({ name: 'notes.txt', content: 'hello', updatedAt: 123 });
  assert.deepEqual(draft.read(), { name: 'notes.txt', content: 'hello', updatedAt: 123 });
  draft.clear();
  assert.equal(draft.read(), null);
  assert.equal(storage.getItem(DRAFT_KEY), null);
});

test('web draft clears instead of storing empty or oversized text', () => {
  const storage = memoryStorage();
  const draft = createWebDraft(storage);
  draft.write({ name: null, content: 'keep', updatedAt: 1 });
  draft.write({ name: null, content: '', updatedAt: 2 });
  assert.equal(draft.read(), null);

  draft.write({ name: null, content: 'keep', updatedAt: 1 });
  draft.write({ name: null, content: 'x'.repeat(DRAFT_MAX_CHARS + 1), updatedAt: 2 });
  assert.equal(draft.read(), null);
});

test('web draft tolerates corrupt storage', () => {
  const storage = memoryStorage();
  storage.setItem(DRAFT_KEY, '{not json');
  assert.equal(createWebDraft(storage).read(), null);
  storage.setItem(DRAFT_KEY, JSON.stringify({ content: 42 }));
  assert.equal(createWebDraft(storage).read(), null);
});

test('normalizeDraft rejects empty content and normalises names/timestamps', () => {
  assert.equal(normalizeDraft(null), null);
  assert.equal(normalizeDraft({ content: '' }), null);
  assert.deepEqual(normalizeDraft({ name: '  ', content: 'x', updatedAt: '5' }), {
    name: null,
    content: 'x',
    updatedAt: 5,
  });
  assert.equal(normalizeDraft({ name: 'a.txt', content: 'x', updatedAt: 'bad' }).updatedAt, 0);
});

test('draft store uses localStorage when the bridge has no draft methods', async () => {
  const storage = memoryStorage();
  const store = createDraftStore({ bridge: {}, storage });
  await store.write({ name: null, content: 'hello', updatedAt: 10 });
  assert.deepEqual(await store.read(), { name: null, content: 'hello', updatedAt: 10 });
  await store.clear();
  assert.equal(await store.read(), null);
});

test('draft store prefers native bridge draft methods and clears on empty writes', async () => {
  let stored = null;
  let cleared = 0;
  const bridge = {
    async readDraft() { return stored; },
    async writeDraft(draft) { stored = draft; },
    async clearDraft() { stored = null; cleared += 1; },
  };
  const store = createDraftStore({ bridge, storage: memoryStorage() });
  await store.write({ name: 'a.txt', content: 'text', updatedAt: 0 });
  assert.equal(stored.name, 'a.txt');
  assert.ok(stored.updatedAt > 0);
  await store.write({ name: null, content: '', updatedAt: 0 });
  assert.equal(stored, null);
  assert.equal(cleared, 1);
});
