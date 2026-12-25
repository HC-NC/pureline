/**
 * bridge.js — selects and installs window.StorageBridge.
 *
 * Priority:
 *   1. A bridge already installed by the host (e.g. the Scriptable launcher).
 *   2. The desktop File System Access adapter (Chromium).
 *   3. The session-only memory fallback.
 *
 * Stage 5 will add native Scriptable detection ahead of the desktop branch.
 */

import { isStorageBridge } from './contract.js';
import { createMemoryAdapter } from './memory-adapter.js';
import { createWebFsAdapter } from '../../../adapters/web-fs.js';

export function supportsFileSystemAccess() {
  return typeof window.showOpenFilePicker === 'function' && typeof window.showSaveFilePicker === 'function';
}

export function installStorageBridge() {
  if (isStorageBridge(window.StorageBridge)) return window.StorageBridge;
  const adapter = supportsFileSystemAccess() ? createWebFsAdapter() : createMemoryAdapter();
  window.StorageBridge = adapter;
  return adapter;
}
