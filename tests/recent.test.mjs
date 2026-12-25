import test from 'node:test';
import assert from 'node:assert/strict';
import { emitter } from '../src/js/core/emitter.js';
import { attachRecent, normalizeRecent, upsertRecent } from '../src/js/storage/recent.js';

test('normalizeRecent sorts newest first, dedupes ids, and caps the list', () => {
  const entries = [
    { id: 'a', name: 'a.txt', openedAt: 10 },
    { id: 'b', name: 'b.txt', openedAt: 30 },
    { id: 'a', name: 'a.txt', openedAt: 20 },
    { id: 'c', name: 'c.txt', openedAt: 25 },
    { id: 'bad' },
    null,
  ];
  assert.deepEqual(normalizeRecent(entries, 2), [
    { id: 'b', name: 'b.txt', openedAt: 30, unavailable: false },
    { id: 'c', name: 'c.txt', openedAt: 25, unavailable: false },
  ]);
});

test('upsertRecent moves an existing entry to the top and caps at 8', () => {
  let list = [];
  for (let i = 0; i < 10; i += 1) {
    list = upsertRecent(list, { id: `id-${i}`, name: `${i}.txt`, openedAt: i });
  }
  assert.equal(list.length, 8);
  assert.equal(list[0].id, 'id-9');
  assert.equal(list[7].id, 'id-2');

  list = upsertRecent(list, { id: 'id-2', name: '2.txt', openedAt: 100 });
  assert.equal(list.length, 8);
  assert.equal(list[0].id, 'id-2');
  assert.equal(list[0].openedAt, 100);
});

test('attachRecent loads, opens, marks unavailable, and removes entries', async () => {
  const calls = { removed: [] };
  const bridge = {
    async listRecent() {
      return [{ id: 'one', name: 'one.txt', openedAt: 5 }];
    },
    async openRecent(id) {
      if (id === 'one') return { name: 'one.txt', content: 'hello' };
      if (id === 'denied') return { error: 'permission', message: 'nope' };
      return null;
    },
    async removeRecent(id) {
      calls.removed.push(id);
    },
  };
  const errors = [];
  const offError = emitter.on('storage:error', (info) => errors.push(info));
  const recent = attachRecent({ bridge });
  await recent.init();
  assert.deepEqual(recent.list(), [{ id: 'one', name: 'one.txt', openedAt: 5, unavailable: false }]);

  const opened = await recent.open('one');
  assert.deepEqual(opened, { name: 'one.txt', content: 'hello' });

  const denied = await recent.open('denied');
  assert.equal(denied.error, 'permission');
  const missing = await recent.open('missing');
  assert.equal(missing.error, 'unavailable');
  assert.equal(errors.length, 2);

  await recent.remove('one');
  assert.deepEqual(calls.removed, ['one']);
  assert.deepEqual(recent.list(), []);
  offError();
});

test('attachRecent degrades to an empty list without recent support', async () => {
  const recent = attachRecent({ bridge: {} });
  await recent.init();
  assert.deepEqual(recent.list(), []);
});
