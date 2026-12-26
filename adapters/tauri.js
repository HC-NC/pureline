/**
 * tauri.js — native StorageBridge adapter for the Tauri v2 wrapper.
 *
 * Talks to the Tauri IPC directly (window.__TAURI_INTERNALS__.invoke) so the
 * single-file bundle keeps zero npm runtime dependencies. Uses the dialog
 * plugin for picking paths and the fs plugin for reading/writing text; last
 * file, recents and the recovery draft live as JSON in the app-data dir.
 *
 * Commands follow the plugin wire format used by @tauri-apps/plugin-fs v2:
 *   plugin:dialog|open  { options }
 *   plugin:dialog|save  { options }
 *   plugin:fs|read_text_file  { path, options }
 *   plugin:fs|write_text_file  <text body>  headers: { path, options }
 *   plugin:fs|exists / mkdir / remove  { path, options }
 */

import { isAbortError, storageError } from '../src/js/storage/contract.js';
import { normalizeRecent, upsertRecent } from '../src/js/storage/recent.js';

const STATE_FILE = 'pureline-state.json';
const DRAFT_FILE = 'pureline-draft.json';
const PICKER_TYPES = [
  { name: 'Plain text', extensions: ['txt', 'text'] },
  { name: 'All files', extensions: ['*'] },
];
const APPDATA = { baseDir: 'AppData' };

function tauriInvoke() {
  const internals = typeof window !== 'undefined' ? window.__TAURI_INTERNALS__ : null;
  if (!internals || typeof internals.invoke !== 'function') {
    throw storageError('unavailable', 'Tauri IPC is not available');
  }
  return internals.invoke.bind(internals);
}

const OPEN_URL_COMMAND = 'plugin:opener|open_url';

/**
 * Opens an http(s) URL in the system browser through tauri-plugin-opener.
 * Only web URLs are accepted so the page cannot ask the shell to launch
 * arbitrary URI schemes.
 */
export async function openExternalUrl(url, invoke) {
  const target = String(url == null ? '' : url).trim();
  if (!/^https?:\/\//i.test(target)) {
    throw storageError('invalid-url', `Refusing to open non-http(s) URL: ${target}`);
  }
  const call = typeof invoke === 'function' ? invoke : tauriInvoke();
  return call(OPEN_URL_COMMAND, { url: target });
}

function baseName(path) {
  const parts = String(path || '').split(/[\\/]/);
  return parts[parts.length - 1] || 'untitled.txt';
}

function describe(err) {
  if (!err) return 'unknown error';
  if (typeof err === 'string') return err;
  return err.message ? String(err.message) : String(err);
}

function isArrayBuffer(value) {
  return Object.prototype.toString.call(value) === '[object ArrayBuffer]';
}

function decodeBytes(bytes) {
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes);
  // Minimal UTF-8 fallback for environments without TextDecoder.
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i];
    if (byte < 0x80) out += String.fromCharCode(byte);
    else if (byte < 0xe0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((byte & 0x1f) << 6) | (bytes[i + 1] & 0x3f));
      i += 1;
    } else if (byte < 0xf0 && i + 2 < bytes.length) {
      out += String.fromCharCode(((byte & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f));
      i += 2;
    } else if (i + 3 < bytes.length) {
      let point = ((byte & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      point -= 0x10000;
      out += String.fromCharCode(0xd800 + (point >> 10), 0xdc00 + (point & 0x3ff));
      i += 3;
    }
  }
  return out;
}

/**
 * Tauri's fs plugin can return either a UTF-8 string or the raw IPC body as an
 * ArrayBuffer/typed array (depending on the plugin version and file type).
 * Always normalise to text so the editor never renders "[object ArrayBuffer]".
 */
export function decodeTextData(value) {
  if (value == null) return '';
  if (typeof value === 'string') return value;
  if (isArrayBuffer(value)) return decodeBytes(new Uint8Array(value));
  if (ArrayBuffer.isView(value)) {
    return decodeBytes(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
  }
  if (typeof value === 'object' && typeof value.arrayBuffer === 'function') {
    return Promise.resolve(value.arrayBuffer()).then(decodeTextData);
  }
  return String(value);
}

/**
 * @param {{ invoke?: Function }} [deps] — injectable IPC for unit tests.
 */
export function createTauriAdapter(deps = {}) {
  const invoke = deps.invoke || tauriInvoke();
  let currentPath = null;
  let queue = Promise.resolve();

  async function fsRead(path, options) {
    const raw = await invoke('plugin:fs|read_text_file', { path, options: options || {} });
    return decodeTextData(raw);
  }

  function fsWrite(path, content, options) {
    const opts = options || {};
    return invoke('plugin:fs|write_text_file', String(content), {
      headers: {
        path: encodeURIComponent(path),
        options: encodeURIComponent(JSON.stringify(opts)),
      },
    });
  }

  function fsExists(path, options) {
    return invoke('plugin:fs|exists', { path, options: options || {} });
  }

  function fsRemove(path, options) {
    return invoke('plugin:fs|remove', { path, options: options || {} });
  }

  async function readJson(name) {
    try {
      const raw = await fsRead(name, APPDATA);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (err) {
      return null;
    }
  }

  async function writeJson(name, value) {
    try {
      await fsWrite(name, JSON.stringify(value), APPDATA);
    } catch (err) {
      /* state, recents and drafts are best-effort */
    }
  }

  async function readState() {
    const state = await readJson(STATE_FILE);
    if (!state || typeof state !== 'object') return { lastFile: null, recent: [] };
    return {
      lastFile: typeof state.lastFile === 'string' && state.lastFile ? state.lastFile : null,
      recent: normalizeRecent(state.recent),
    };
  }

  function writeState(state) {
    return writeJson(STATE_FILE, {
      v: 1,
      lastFile: state.lastFile || null,
      recent: normalizeRecent(state.recent),
    });
  }

  async function remember(path) {
    const state = await readState();
    const entry = { id: path, name: baseName(path), openedAt: Date.now() };
    state.lastFile = path;
    state.recent = upsertRecent(state.recent, entry);
    await writeState(state);
  }

  async function pickOpen() {
    const selected = await invoke('plugin:dialog|open', {
      options: { multiple: false, directory: false, filters: PICKER_TYPES },
    });
    if (Array.isArray(selected)) return selected[0] || null;
    return selected || null;
  }

  async function pickSave(suggestedName) {
    const selected = await invoke('plugin:dialog|save', {
      options: { defaultPath: suggestedName || 'untitled.txt', filters: PICKER_TYPES },
    });
    return selected || null;
  }

  async function writeDocument(content, { name, mode }) {
    let path = currentPath;
    if (mode === 'saveAs' || !path) {
      try {
        path = await pickSave(name || (currentPath ? baseName(currentPath) : 'untitled.txt'));
      } catch (err) {
        if (isAbortError(err)) return null;
        throw storageError('save-failed', `Could not choose a save location: ${describe(err)}`, err);
      }
      if (!path) return null;
    }
    try {
      await fsWrite(path, content);
    } catch (err) {
      throw storageError('save-failed', `Could not save file: ${describe(err)}`, err);
    }
    currentPath = path;
    await remember(path);
    return { name: baseName(path), savedAt: Date.now() };
  }

  function saveFile(content, options = {}) {
    const opts = {
      name: options.name,
      mode: options.mode === 'saveAs' ? 'saveAs' : 'save',
    };
    const text = content == null ? '' : String(content);
    const run = queue.then(() => writeDocument(text, opts));
    queue = run.then(() => {}, () => {});
    return run;
  }

  async function openFile() {
    let path;
    try {
      path = await pickOpen();
    } catch (err) {
      if (isAbortError(err)) return null;
      throw storageError('open-failed', `Could not open file: ${describe(err)}`, err);
    }
    if (!path) return null;
    try {
      const content = await fsRead(path);
      currentPath = path;
      await remember(path);
      return { name: baseName(path), content: String(content == null ? '' : content) };
    } catch (err) {
      throw storageError('read-failed', `Could not read file: ${describe(err)}`, err);
    }
  }

  async function loadLastFile() {
    const state = await readState();
    if (!state.lastFile) return null;
    try {
      const content = await fsRead(state.lastFile);
      currentPath = state.lastFile;
      return { name: baseName(state.lastFile), content: String(content == null ? '' : content) };
    } catch (err) {
      return null;
    }
  }

  async function listRecent() {
    const state = await readState();
    const out = [];
    for (const entry of state.recent) {
      let unavailable = false;
      try {
        unavailable = !(await fsExists(entry.id));
      } catch (err) {
        unavailable = true;
      }
      out.push({ id: entry.id, name: entry.name, openedAt: entry.openedAt, unavailable });
    }
    return out;
  }

  async function openRecent(id) {
    const path = String(id);
    const state = await readState();
    const entry = state.recent.find((item) => item.id === path) || null;
    try {
      const content = await fsRead(path);
      currentPath = path;
      const name = baseName(path);
      state.lastFile = path;
      state.recent = upsertRecent(state.recent, { id: path, name, openedAt: Date.now() });
      await writeState(state);
      return { name, content: String(content == null ? '' : content) };
    } catch (err) {
      return {
        error: 'unavailable',
        name: entry ? entry.name : baseName(path),
        message: 'The file is no longer available.',
      };
    }
  }

  async function removeRecent(id) {
    const path = String(id);
    const state = await readState();
    state.recent = state.recent.filter((item) => item.id !== path);
    await writeState(state);
  }

  async function detach() {
    currentPath = null;
    const state = await readState();
    state.lastFile = null;
    await writeState(state);
  }

  async function readDraft() {
    const draft = await readJson(DRAFT_FILE);
    if (!draft || typeof draft.content !== 'string' || !draft.content) return null;
    const updatedAt = Number(draft.updatedAt);
    return {
      name: typeof draft.name === 'string' && draft.name ? draft.name : null,
      content: draft.content,
      updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
    };
  }

  async function writeDraft(draft) {
    const content = draft && draft.content != null ? String(draft.content) : '';
    if (!content) {
      await clearDraft();
      return;
    }
    await writeJson(DRAFT_FILE, {
      v: 1,
      name: draft.name ? String(draft.name) : null,
      content,
      updatedAt: Number(draft.updatedAt) || Date.now(),
    });
  }

  async function clearDraft() {
    try {
      await fsRemove(DRAFT_FILE, APPDATA);
    } catch (err) {
      /* best-effort */
    }
  }

  return {
    kind: 'tauri',
    openFile,
    saveFile,
    loadLastFile,
    detach,
    listRecent,
    openRecent,
    removeRecent,
    readDraft,
    writeDraft,
    clearDraft,
    openExternal(url) {
      return openExternalUrl(url, invoke);
    },
  };
}
