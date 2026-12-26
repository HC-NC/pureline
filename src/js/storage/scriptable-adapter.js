/**
 * scriptable-adapter.js — page side of the Scriptable WebView bridge.
 *
 * Requests travel to the native launcher as navigations to a custom scheme
 * (pureline://action?type=...&...). The launcher cancels those navigations in
 * WebView.shouldAllowRequest and answers through:
 *
 *   window.__pureline.pushBegin(name, length)   start a document push
 *   window.__pureline.pushChunk(offset, text)   chunk of the document
 *   window.__pureline.pushEnd()                 commit and resolve the waker
 *   window.__pureline.pull()                    current serialized document
 *   window.__pureline.nativeOpenCanceled()      open picker cancelled
 *   window.__pureline.nativeSaveCanceled()      save dialog cancelled
 *   window.__pureline.nativeLoadEmpty()         no last file to restore
 *   window.__pureline.nativeSaved(name, time)   save finished
 *   window.__pureline.nativeRecentList(json)    recent entries loaded
 *   window.__pureline.nativeRecentRemoved()     recent entry removed
 *   window.__pureline.nativeDraftMeta(name, t)  metadata for the next push
 *   window.__pureline.nativeDraftSaved()        draft write finished
 *   window.__pureline.nativeDraftCleared()      draft clear finished
 *   window.__pureline.nativeDraftEmpty()        no draft to recover
 *   window.__pureline.nativeCapture(t, n, m)    Share Sheet/Shortcuts capture
 *   window.__pureline.nativeError(operation, message)
 *
 * The IPC handlers are installed as soon as the adapter is created so the
 * launcher can call them before boot() finishes wiring the rest of the app.
 */

import { storageError } from './contract.js';

const ACTION_SCHEME = 'pureline://action?type=';

function ipcTarget() {
  if (!window.__pureline) window.__pureline = {};
  return window.__pureline;
}

function signal(action) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.display = 'none';
  frame.src = ACTION_SCHEME + action;
  const parent = document.body || document.documentElement;
  parent.appendChild(frame);
  window.setTimeout(() => {
    if (frame.parentNode) frame.parentNode.removeChild(frame);
  }, 60);
}

const waiters = { load: [], open: [], save: [], recent: [], draft: [] };
const pendingPush = [];
const captureListeners = [];
const pendingCaptures = [];
let incoming = null;
let pendingDraftMeta = null;
let pendingConfig = null;
let configPending = false;
let configTimer = 0;

function flushConfig() {
  if (configTimer) {
    window.clearTimeout(configTimer);
    configTimer = 0;
  }
  if (!configPending) return;
  configPending = false;
  signal('config-save');
}

function removePendingPush(entry) {
  const index = pendingPush.indexOf(entry);
  if (index !== -1) pendingPush.splice(index, 1);
}

function takeWaiter(kind) {
  const list = waiters[kind];
  while (list.length > 0) {
    const entry = list.shift();
    if (!entry.done) return entry;
  }
  return null;
}

function startRequest(kind, action) {
  return new Promise((resolve, reject) => {
    const entry = { kind, done: false };
    entry.resolve = (value) => {
      if (entry.done) return;
      entry.done = true;
      removePendingPush(entry);
      resolve(value);
    };
    entry.reject = (error) => {
      if (entry.done) return;
      entry.done = true;
      removePendingPush(entry);
      reject(error);
    };
    waiters[kind].push(entry);
    if (kind === 'open' || kind === 'load' || action === 'draft-read') pendingPush.push(entry);
    signal(action);
  });
}

function installIpc() {
  const api = ipcTarget();

  api.pushBegin = (name, length) => {
    incoming = {
      name: String(name == null ? '' : name),
      length: Number(length) || 0,
      parts: [],
    };
  };

  api.pushChunk = (offset, text) => {
    if (!incoming) return;
    incoming.parts.push({ offset: Number(offset) || 0, text: String(text == null ? '' : text) });
  };

  api.pushEnd = () => {
    if (!incoming) return;
    const doc = incoming;
    const meta = pendingDraftMeta;
    incoming = null;
    pendingDraftMeta = null;
    doc.parts.sort((a, b) => a.offset - b.offset);
    let content = '';
    for (const part of doc.parts) content += part.text;
    while (pendingPush.length > 0) {
      const entry = pendingPush.shift();
      if (!entry.done) {
        entry.resolve({
          name: doc.name || (meta && meta.name) || 'untitled.txt',
          content,
          updatedAt: meta ? meta.updatedAt : 0,
          draftName: meta ? meta.name : null,
        });
        break;
      }
    }
  };

  api.nativeOpenCanceled = () => {
    const entry = takeWaiter('open');
    if (entry) entry.resolve(null);
  };

  api.nativeSaveCanceled = () => {
    const entry = takeWaiter('save');
    if (entry) entry.resolve(null);
  };

  api.nativeLoadEmpty = () => {
    const entry = takeWaiter('load');
    if (entry) entry.resolve(null);
  };

  api.nativeSaved = (name, savedAt) => {
    const entry = takeWaiter('save');
    if (!entry) return;
    entry.resolve({
      name: String(name || 'untitled.txt'),
      savedAt: Number(savedAt) || Date.now(),
    });
  };

  api.nativeRecentList = (json) => {
    const entry = takeWaiter('recent');
    if (!entry) return;
    let list = [];
    try {
      list = JSON.parse(json);
    } catch (err) {
      list = [];
    }
    entry.resolve(Array.isArray(list) ? list : []);
  };

  api.nativeRecentRemoved = () => {
    const entry = takeWaiter('recent');
    if (entry) entry.resolve(true);
  };

  api.nativeDraftMeta = (name, updatedAt) => {
    pendingDraftMeta = {
      name: String(name == null ? '' : name),
      updatedAt: Number(updatedAt) || 0,
    };
  };

  api.nativeDraftSaved = () => {
    const entry = takeWaiter('draft');
    if (entry) entry.resolve(true);
  };

  api.nativeDraftCleared = () => {
    const entry = takeWaiter('draft');
    if (entry) entry.resolve(true);
  };

  api.nativeDraftEmpty = () => {
    const entry = takeWaiter('draft');
    if (entry) entry.resolve(null);
  };

  api.nativeCapture = (text, name, mode) => {
    const content = String(text == null ? '' : text);
    if (!content) return;
    const action = mode === 'new' || mode === 'append' ? mode : null;
    const capture = {
      text: content,
      name: name ? String(name) : null,
      mode: action,
    };
    if (captureListeners.length === 0) {
      pendingCaptures.push(capture);
      return;
    }
    for (const listener of captureListeners.slice()) {
      try {
        listener(capture);
      } catch (err) {
        /* one bad listener must not drop the capture for others */
      }
    }
  };

  api.nativeConfigSaved = () => {
    /* persistence is fire-and-forget */
  };

  api.takeConfig = () => {
    const value = pendingConfig;
    pendingConfig = null;
    return value;
  };

  api.saveConfig = (json) => {
    pendingConfig = String(json == null ? '' : json);
    configPending = true;
    if (configTimer) window.clearTimeout(configTimer);
    configTimer = window.setTimeout(() => {
      configTimer = 0;
      flushConfig();
    }, 150);
  };

  api.nativeError = (operation, message) => {
    const op = String(operation || 'save');
    let kind = 'save';
    if (op === 'open' || op === 'recent-open') kind = 'open';
    else if (op === 'load' || op === 'ready') kind = 'load';
    else if (op === 'recent-list' || op === 'recent-remove') kind = 'recent';
    else if (op.indexOf('draft') === 0) kind = 'draft';
    const entry = takeWaiter(kind);
    if (entry) entry.reject(storageError(`native-${op}`, message || 'Native storage error'));
  };
}

export function createScriptableAdapter() {
  installIpc();
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('pagehide', flushConfig);
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') flushConfig();
      });
    }
  }

  return {
    kind: 'scriptable',

    openFile() {
      return startRequest('open', 'open');
    },

    saveFile(content, options = {}) {
      const action = options && options.mode === 'saveAs' ? 'saveAs' : 'save';
      return startRequest('save', action);
    },

    loadLastFile() {
      return startRequest('load', 'ready');
    },

    detach() {
      signal('new');
      return Promise.resolve(true);
    },

    async listRecent() {
      try {
        const result = await startRequest('recent', 'recent-list');
        return Array.isArray(result) ? result : [];
      } catch (err) {
        return [];
      }
    },

    async openRecent(id) {
      try {
        const result = await startRequest('open', `recent-open&id=${encodeURIComponent(String(id))}`);
        if (!result) return { error: 'unavailable', message: 'The file is no longer available.' };
        return { name: result.name, content: result.content };
      } catch (err) {
        return {
          error: 'unavailable',
          message: err && err.message ? err.message : String(err),
        };
      }
    },

    async removeRecent(id) {
      try {
        await startRequest('recent', `recent-remove&id=${encodeURIComponent(String(id))}`);
      } catch (err) {
        /* removing a stale entry is best-effort */
      }
    },

    async readDraft() {
      try {
        const result = await startRequest('draft', 'draft-read');
        if (!result) return null;
        return {
          name: result.draftName || null,
          content: result.content == null ? '' : result.content,
          updatedAt: result.updatedAt || 0,
        };
      } catch (err) {
        return null;
      }
    },

    async writeDraft(draft) {
      const name = draft && draft.name ? draft.name : '';
      try {
        await startRequest('draft', `draft-save&name=${encodeURIComponent(String(name))}`);
      } catch (err) {
        /* best-effort */
      }
    },

    async clearDraft() {
      try {
        await startRequest('draft', 'draft-clear');
      } catch (err) {
        /* best-effort */
      }
    },

    /** Receives Share Sheet / Shortcuts captures; queued until a listener attaches. */
    onCapture(listener) {
      if (typeof listener !== 'function') return () => {};
      captureListeners.push(listener);
      while (pendingCaptures.length > 0) {
        const capture = pendingCaptures.shift();
        try {
          listener(capture);
        } catch (err) {
          /* ignore listener failure; next capture still delivers */
        }
      }
      return () => {
        const index = captureListeners.indexOf(listener);
        if (index !== -1) captureListeners.splice(index, 1);
      };
    },
  };
}
