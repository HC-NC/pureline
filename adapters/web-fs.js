/**
 * web-fs.js — desktop StorageBridge adapter built on the File System Access
 * API (Chromium): showOpenFilePicker / showSaveFilePicker, with the active
 * FileSystemFileHandle remembered in IndexedDB and a capped recent-file list
 * (also FileSystemFileHandle entries) stored alongside it.
 *
 * The adapter only handles plain-text files and writes the serialized
 * document string verbatim (no transformation). Saves run through a small
 * promise queue so writes can never reorder.
 */

import { isAbortError, storageError } from '../src/js/storage/contract.js';
import { normalizeRecent, upsertRecent } from '../src/js/storage/recent.js';

const DB_NAME = 'pureline';
const DB_VERSION = 2;
const HANDLE_STORE = 'handles';
const RECENT_STORE = 'recent';
const LAST_FILE_KEY = 'lastFile';
// The File System Access API rejects '*' extensions; setting
// excludeAcceptAllOption: false on open already offers a native "All files"
// entry, and save dialogs fall back to the user's chosen extension.
const PICKER_TYPES = [
  { description: 'Plain text', accept: { 'text/plain': ['.txt', '.text'] } },
];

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
      if (!db.objectStoreNames.contains(RECENT_STORE)) db.createObjectStore(RECENT_STORE);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB open failed'));
  });
}

async function idbGet(storeName, key) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const request = tx.objectStore(storeName).get(key);
      request.onsuccess = () => resolve(request.result == null ? null : request.result);
      request.onerror = () => reject(request.error || new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

async function idbGetAll(storeName) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readonly');
      const request = tx.objectStore(storeName).getAll();
      request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : []);
      request.onerror = () => reject(request.error || new Error('IndexedDB read failed'));
    });
  } finally {
    db.close();
  }
}

async function idbSet(storeName, key, value) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB write failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB write aborted'));
      tx.objectStore(storeName).put(value, key);
    });
  } finally {
    db.close();
  }
}

async function idbDelete(storeName, key) {
  const db = await openDb();
  try {
    await new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('IndexedDB delete failed'));
      tx.onabort = () => reject(tx.error || new Error('IndexedDB delete aborted'));
      tx.objectStore(storeName).delete(key);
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

function makeRecentId() {
  return `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function createWebFsAdapter() {
  let currentHandle = null;
  let memoryHandle = null;
  let queue = Promise.resolve();

  async function rememberRecent(handle) {
    const entries = await idbGetAll(RECENT_STORE);
    const name = handle.name || 'untitled.txt';
    let existing = null;
    for (const entry of entries) {
      if (!entry || !entry.handle) continue;
      if (typeof handle.isSameEntry === 'function' && typeof entry.handle.isSameEntry === 'function') {
        try {
          if (await handle.isSameEntry(entry.handle)) {
            existing = entry;
            break;
          }
        } catch (err) {
          /* treat an unusable stored handle as not matching */
        }
      } else if (entry.name === name) {
        existing = entry;
        break;
      }
    }
    const id = existing ? existing.id : makeRecentId();
    const entry = { id, handle, name, openedAt: Date.now() };
    const next = upsertRecent(entries, entry);
    await idbSet(RECENT_STORE, id, entry);
    const keep = new Set(next.map((item) => item.id));
    for (const old of entries) {
      if (old && !keep.has(old.id)) {
        try {
          await idbDelete(RECENT_STORE, old.id);
        } catch (err) {
          /* best-effort pruning */
        }
      }
    }
  }

  async function remember(handle) {
    currentHandle = handle;
    memoryHandle = handle;
    try {
      await idbSet(HANDLE_STORE, LAST_FILE_KEY, handle);
    } catch (err) {
      // Some environments cannot structured-clone handles into IndexedDB;
      // keep the handle for this session only.
    }
    try {
      await rememberRecent(handle);
    } catch (err) {
      // Recents are a convenience; saving/opening still succeeds without them.
    }
  }

  async function recall() {
    try {
      const stored = await idbGet(HANDLE_STORE, LAST_FILE_KEY);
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

  async function listRecent() {
    try {
      const entries = await idbGetAll(RECENT_STORE);
      const byId = new Map(entries.map((entry) => [String(entry.id), entry]));
      return normalizeRecent(entries).map((entry) => {
        const original = byId.get(String(entry.id));
        return {
          id: entry.id,
          name: entry.name || 'untitled.txt',
          openedAt: entry.openedAt || 0,
          unavailable: !original || !original.handle || typeof original.handle.getFile !== 'function',
        };
      });
    } catch (err) {
      return [];
    }
  }

  async function openRecent(id) {
    let entry = null;
    try {
      entry = await idbGet(RECENT_STORE, String(id));
    } catch (err) {
      return { error: 'unavailable', message: 'The recent-file list is unavailable.' };
    }
    if (!entry || !entry.handle) {
      return { error: 'unavailable', name: entry && entry.name, message: 'The file is no longer available.' };
    }
    try {
      const allowed = await ensurePermission(entry.handle, 'read');
      if (!allowed) {
        return {
          error: 'permission',
          name: entry.name || 'untitled.txt',
          message: 'Read permission for this file was not granted.',
        };
      }
      const file = await entry.handle.getFile();
      const content = await file.text();
      const nextEntry = {
        ...entry,
        name: entry.handle.name || entry.name || file.name || 'untitled.txt',
        openedAt: Date.now(),
      };
      try {
        await idbSet(RECENT_STORE, entry.id, nextEntry);
      } catch (err) {
        /* recency timestamp is optional */
      }
      currentHandle = entry.handle;
      memoryHandle = entry.handle;
      try {
        await idbSet(HANDLE_STORE, LAST_FILE_KEY, entry.handle);
      } catch (err) {
        /* last-file handle is optional */
      }
      return { name: nextEntry.name, content };
    } catch (err) {
      return {
        error: 'unavailable',
        name: entry.name || 'untitled.txt',
        message: err && err.message ? err.message : String(err),
      };
    }
  }

  async function removeRecent(id) {
    try {
      await idbDelete(RECENT_STORE, String(id));
    } catch (err) {
      /* removing a stale entry is best-effort */
    }
  }

  /** Forgets the active file/handle so the next explicit save prompts for a location. */
  function detach() {
    const run = queue.then(async () => {
      currentHandle = null;
      memoryHandle = null;
      try {
        await idbDelete(HANDLE_STORE, LAST_FILE_KEY);
      } catch (err) {
        // IndexedDB unavailable: the in-memory handle is already detached.
      }
    });
    queue = run.then(() => {}, () => {});
    return run;
  }

  return {
    kind: 'web-fs',
    openFile,
    saveFile,
    loadLastFile,
    detach,
    listRecent,
    openRecent,
    removeRecent,
  };
}
