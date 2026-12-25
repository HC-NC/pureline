/**
 * web-fs.js — desktop StorageBridge adapter built on the File System Access
 * API (Chromium): showOpenFilePicker / showSaveFilePicker, with the last
 * FileSystemFileHandle remembered in IndexedDB for loadLastFile().
 *
 * The adapter only handles plain-text files and writes the serialized
 * document string verbatim (no transformation). Saves run through a small
 * promise queue so writes can never reorder.
 */

import { isAbortError, storageError } from '../src/js/storage/contract.js';

const DB_NAME = 'pureline';
const DB_VERSION = 1;
const HANDLE_STORE = 'handles';
const LAST_FILE_KEY = 'lastFile';
const PICKER_TYPES = [{ description: 'Plain text', accept: { 'text/plain': ['.txt'] } }];

function openDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = window.indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(HANDLE_STORE)) db.createObjectStore(HANDLE_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}

async function idbGet(key) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readonly');
      const request = tx.objectStore(HANDLE_STORE).get(key);
      request.onsuccess = () => resolve(request.result == null ? null : request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

async function idbSet(key, value) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
      tx.objectStore(HANDLE_STORE).put(value, key);
    });
  } finally {
    db.close();
  }
}

async function idbDelete(key) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(HANDLE_STORE, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB delete aborted'));
      tx.objectStore(HANDLE_STORE).delete(key);
    });
  } finally {
    db.close();
  }
}

async function ensurePermission(handle, mode) {
  if (!handle || typeof handle.queryPermission !== 'function') return true;
  const options = { mode };
  if ((await handle.queryPermission(options)) === 'granted') return true;
  if (typeof handle.requestPermission !== 'function') return false;
  return (await handle.requestPermission(options)) === 'granted';
}

export function createWebFsAdapter() {
  let currentHandle = null;
  let memoryHandle = null;
  let queue = Promise.resolve();

  async function remember(handle) {
    currentHandle = handle;
    memoryHandle = handle;
    try {
      await idbSet(LAST_FILE_KEY, handle);
    } catch (err) {
      // Some environments cannot structured-clone handles into IndexedDB;
      // keep the handle for this session only.
    }
  }

  async function recall() {
    try {
      const stored = await idbGet(LAST_FILE_KEY);
      if (stored && typeof stored.getFile === 'function') return stored;
    } catch (err) {
      // fall through to the session handle
    }
    return memoryHandle;
  }

  async function writeFile(content, { name, mode }) {
    let handle = currentHandle;
    if (mode === 'saveAs' || !handle) {
      try {
        handle = await window.showSaveFilePicker({
          suggestedName: name || 'untitled.txt',
          types: PICKER_TYPES,
        });
      } catch (err) {
        if (isAbortError(err)) return null;
        throw storageError('save-failed', `Could not choose a save location: ${err && err.message ? err.message : err}`, err);
      }
    }
    if (!handle) return null;

    let writable = null;
    try {
      const allowed = await ensurePermission(handle, 'readwrite');
      if (!allowed) throw storageError('permission-denied', 'Write permission was not granted');
      writable = await handle.createWritable();
      await writable.write(content);
      await writable.close();
      writable = null;
    } catch (err) {
      if (writable && typeof writable.abort === 'function') {
        try { await writable.abort(); } catch (abortErr) { /* ignore */ }
      }
      if (err && err.code) throw err;
      throw storageError('save-failed', `Could not save file: ${err && err.message ? err.message : err}`, err);
    }

    await remember(handle);
    return { name: handle.name || name || 'untitled.txt', savedAt: Date.now() };
  }

  function saveFile(content, options = {}) {
    const opts = {
      name: options.name,
      mode: options.mode === 'saveAs' ? 'saveAs' : 'save',
    };
    const run = queue.then(() => writeFile(content == null ? '' : String(content), opts));
    queue = run.then(() => {}, () => {});
    return run;
  }

  async function openFile() {
    let handles;
    try {
      handles = await window.showOpenFilePicker({
        multiple: false,
        types: PICKER_TYPES,
        excludeAcceptAllOption: false,
      });
    } catch (err) {
      if (isAbortError(err)) return null;
      throw storageError('open-failed', `Could not open file: ${err && err.message ? err.message : err}`, err);
    }
    const handle = Array.isArray(handles) ? handles[0] : handles;
    if (!handle) return null;
    try {
      const file = await handle.getFile();
      const content = await file.text();
      await remember(handle);
      return { name: handle.name || file.name || 'untitled.txt', content };
    } catch (err) {
      throw storageError('read-failed', `Could not read file: ${err && err.message ? err.message : err}`, err);
    }
  }

  async function loadLastFile() {
    const handle = await recall();
    if (!handle) return null;
    try {
      if (typeof handle.queryPermission === 'function') {
        const state = await handle.queryPermission({ mode: 'read' });
        if (state !== 'granted') return null; // needs a user gesture; Open will prompt again
      }
      const file = await handle.getFile();
      const content = await file.text();
      currentHandle = handle;
      return { name: handle.name || file.name || 'untitled.txt', content };
    } catch (err) {
      return null;
    }
  }

  /** Forgets the active file/handle so the next explicit save prompts for a location. */
  function detach() {
    const run = queue.then(async () => {
      currentHandle = null;
      memoryHandle = null;
      try {
        await idbDelete(LAST_FILE_KEY);
      } catch (err) {
        // IndexedDB unavailable: the in-memory handle is already detached.
      }
    });
    queue = run.then(() => {}, () => {});
    return run;
  }

  return { kind: 'web-fs', openFile, saveFile, loadLastFile, detach };
}
