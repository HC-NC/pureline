/**
 * scriptable-adapter.js — page side of the Scriptable WebView bridge.
 *
 * Requests travel to the native launcher as navigations to a custom scheme
 * (pureline://action?type=open|save|saveAs|ready|new). The launcher cancels those
 * navigations in WebView.shouldAllowRequest and answers through:
 *
 *   window.__pureline.pushBegin(name, length)   start a document push
 *   window.__pureline.pushChunk(offset, text)   chunk of the document
 *   window.__pureline.pushEnd()                 commit and resolve the waker
 *   window.__pureline.pull()                    current serialized document
 *   window.__pureline.nativeOpenCanceled()      open picker cancelled
 *   window.__pureline.nativeSaveCanceled()      save dialog cancelled
 *   window.__pureline.nativeLoadEmpty()         no last file to restore
 *   window.__pureline.nativeSaved(name, time)   save finished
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

function signal(type) {
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.style.display = 'none';
  frame.src = ACTION_SCHEME + type;
  const parent = document.body || document.documentElement;
  parent.appendChild(frame);
  window.setTimeout(() => {
    if (frame.parentNode) frame.parentNode.removeChild(frame);
  }, 60);
}

const waiters = { load: [], open: [], save: [] };
const pendingPush = [];
let incoming = null;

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
    if (kind === 'open' || kind === 'load') pendingPush.push(entry);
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
    incoming = null;
    doc.parts.sort((a, b) => a.offset - b.offset);
    let content = '';
    for (const part of doc.parts) content += part.text;
    while (pendingPush.length > 0) {
      const entry = pendingPush.shift();
      if (!entry.done) {
        entry.resolve({ name: doc.name || 'untitled.txt', content });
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

  api.nativeError = (operation, message) => {
    const op = String(operation || 'save');
    const kind = op === 'open' ? 'open' : op === 'load' || op === 'ready' ? 'load' : 'save';
    const entry = takeWaiter(kind);
    if (entry) entry.reject(storageError(`native-${op}`, message || 'Native storage error'));
  };
}

export function createScriptableAdapter() {
  installIpc();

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
  };
}
