import test from 'node:test';
import assert from 'node:assert/strict';
import { createTauriAdapter, decodeTextData, openExternalUrl } from '../adapters/tauri.js';

function fakeHost() {
  const files = new Map();
  const key = (path, options) => `${options && options.baseDir ? options.baseDir : ''}:${path}`;
  let pickerResult = null;
  let saveResult;
  const calls = [];
  async function invoke(cmd, args, options) {
    calls.push(cmd);
    if (cmd === 'plugin:dialog|open') return pickerResult;
    if (cmd === 'plugin:dialog|save') {
      return saveResult === undefined ? `/picked/${args.options.defaultPath}` : saveResult;
    }
    if (cmd === 'plugin:fs|read_text_file') {
      const k = key(args.path, args.options);
      if (!files.has(k)) throw new Error(`ENOENT: ${args.path}`);
      return files.get(k);
    }
    if (cmd === 'plugin:fs|write_text_file') {
      const headers = options.headers;
      const path = decodeURIComponent(headers.path);
      const opts = JSON.parse(decodeURIComponent(headers.options));
      files.set(key(path, opts), args);
      return null;
    }
    if (cmd === 'plugin:fs|exists') return files.has(key(args.path, args.options));
    if (cmd === 'plugin:fs|remove') {
      files.delete(key(args.path, args.options));
      return null;
    }
    throw new Error(`unexpected command ${cmd}`);
  }
  return {
    invoke,
    files,
    calls,
    setPicker: (value) => { pickerResult = value; },
    setSavePicker: (value) => { saveResult = value; },
  };
}

test('open, save in place and saveAs keep the state and recents in sync', async () => {
  const host = fakeHost();
  host.files.set(':AppData:pureline-state.json', JSON.stringify({ lastFile: null, recent: [] }));
  host.files.set(':/docs/note.txt', 'hello');
  host.setPicker('/docs/note.txt');

  const bridge = createTauriAdapter({ invoke: host.invoke });
  assert.equal(bridge.kind, 'tauri');

  const opened = await bridge.openFile();
  assert.deepEqual(opened, { name: 'note.txt', content: 'hello' });

  const saved = await bridge.saveFile('hello again');
  assert.equal(saved.name, 'note.txt');
  assert.equal(host.files.get(':/docs/note.txt'), 'hello again');

  const savedAs = await bridge.saveFile('copy', { name: 'copy.txt', mode: 'saveAs' });
  assert.equal(savedAs.name, 'copy.txt');
  assert.equal(host.files.get(':/picked/copy.txt'), 'copy');

  const recent = await bridge.listRecent();
  assert.deepEqual(recent.map((entry) => entry.name), ['copy.txt', 'note.txt']);
  assert.ok(recent.every((entry) => entry.unavailable === false));
  assert.equal(recent[0].id, '/picked/copy.txt');

  const last = await bridge.loadLastFile();
  assert.deepEqual(last, { name: 'copy.txt', content: 'copy' });
});

test('cancelled pickers resolve to null and missing recents report unavailable', async () => {
  const host = fakeHost();
  host.setPicker(null);
  host.setSavePicker(null);
  const bridge = createTauriAdapter({ invoke: host.invoke });

  assert.equal(await bridge.openFile(), null);
  assert.equal(await bridge.saveFile('x', { mode: 'saveAs' }), null);
  host.setSavePicker(undefined);
  assert.equal(await bridge.loadLastFile(), null);

  host.files.set(':/gone.txt', 'x');
  host.setPicker('/gone.txt');
  await bridge.openFile();
  host.files.delete(':/gone.txt');
  const list = await bridge.listRecent();
  assert.equal(list[0].unavailable, true);
  const result = await bridge.openRecent('/gone.txt');
  assert.equal(result.error, 'unavailable');
  await bridge.removeRecent('/gone.txt');
  assert.deepEqual(await bridge.listRecent(), []);
});

test('draft round-trips through app-data and detach forgets the last file', async () => {
  const host = fakeHost();
  const bridge = createTauriAdapter({ invoke: host.invoke });

  await bridge.writeDraft({ name: 'note.txt', content: 'unsaved words', updatedAt: 123 });
  const draft = await bridge.readDraft();
  assert.deepEqual(draft, { name: 'note.txt', content: 'unsaved words', updatedAt: 123 });

  await bridge.clearDraft();
  assert.equal(await bridge.readDraft(), null);

  host.files.set(':/docs/note.txt', 'hello');
  host.setPicker('/docs/note.txt');
  await bridge.openFile();
  await bridge.detach();
  assert.equal(await bridge.loadLastFile(), null);
});

test('ArrayBuffer fs reads are decoded as UTF-8 text regardless of extension', async () => {
  const text = 'pureline — привет, мир\n';
  const bytes = new TextEncoder().encode(text);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  assert.equal(decodeTextData(buffer), text);
  assert.equal(decodeTextData(bytes), text);
  assert.equal(decodeTextData('plain'), 'plain');
  assert.equal(decodeTextData(null), '');
  assert.equal(await decodeTextData(new Blob([text])), text);

  const host = fakeHost();
  host.files.set(':AppData:pureline-state.json', JSON.stringify({ lastFile: null, recent: [] }));
  host.files.set(':/scripts/Pureline.scriptable.js', buffer);
  host.setPicker('/scripts/Pureline.scriptable.js');

  const bridge = createTauriAdapter({ invoke: host.invoke });
  const opened = await bridge.openFile();
  assert.equal(opened.name, 'Pureline.scriptable.js');
  assert.equal(opened.content, text);
  assert.equal(opened.content.includes('[object ArrayBuffer]'), false);

  const last = await bridge.loadLastFile();
  assert.equal(last.content, text);
});

test('ArrayBuffer JSON state reads are decoded too', async () => {
  const host = fakeHost();
  const stateJson = JSON.stringify({ lastFile: '/docs/a.txt', recent: [] });
  const bytes = new TextEncoder().encode(stateJson);
  host.files.set('AppData:pureline-state.json', bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
  host.files.set(':/docs/a.txt', 'hello');
  const bridge = createTauriAdapter({ invoke: host.invoke });
  const last = await bridge.loadLastFile();
  assert.deepEqual(last, { name: 'a.txt', content: 'hello' });
});

test('openExternal routes http(s) URLs through plugin:opener|open_url', async () => {
  const calls = [];
  const invoke = async (cmd, args) => {
    calls.push({ cmd, args });
    return null;
  };
  const bridge = createTauriAdapter({ invoke });
  await bridge.openExternal('https://github.com/HC-NC/pureline/releases/tag/v1.1.1');
  assert.deepEqual(calls, [{
    cmd: 'plugin:opener|open_url',
    args: { url: 'https://github.com/HC-NC/pureline/releases/tag/v1.1.1' },
  }]);
});

test('openExternal rejects non-http(s) URLs without invoking IPC', async () => {
  const calls = [];
  const invoke = async (cmd, args) => { calls.push({ cmd, args }); return null; };
  await assert.rejects(() => openExternalUrl('file:///etc/passwd', invoke), /non-http/);
  await assert.rejects(() => openExternalUrl('javascript:alert(1)', invoke), /non-http/);
  await assert.rejects(() => openExternalUrl('', invoke), /non-http/);
  assert.equal(calls.length, 0);
});
