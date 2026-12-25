/**
 * bridge.js — selects and installs window.StorageBridge.
 *
 * Priority:
 *   1. A bridge already installed by the host (e.g. the Scriptable launcher).
 *   2. The Tauri v2 native wrapper (window.__TAURI_INTERNALS__).
 *   3. The native Scriptable WebView bridge.
 *   4. The desktop File System Access adapter (Chromium).
 *   5. The session-only memory fallback.
 */

import { isStorageBridge } from './contract.js';
import { createMemoryAdapter } from './memory-adapter.js';
import { createScriptableAdapter } from './scriptable-adapter.js';
import { createWebFsAdapter } from '../../../adapters/web-fs.js';
import { createTauriAdapter } from '../../../adapters/tauri.js';

export function supportsFileSystemAccess() {
  return typeof window.showOpenFilePicker === 'function' && typeof window.showSaveFilePicker === 'function';
}

export function isTauriHost() {
  return Boolean(typeof window !== 'undefined' && window.__TAURI_INTERNALS__);
}

export function isScriptableHost() {
  return window.__purelineHost === 'scriptable';
}

export function installStorageBridge() {
  if (isStorageBridge(window.StorageBridge)) return window.StorageBridge;
  let adapter;
  if (isTauriHost()) adapter = createTauriAdapter();
  else if (isScriptableHost()) adapter = createScriptableAdapter();
  else if (supportsFileSystemAccess()) adapter = createWebFsAdapter();
  else adapter = createMemoryAdapter();
  window.StorageBridge = adapter;
  return adapter;
}
