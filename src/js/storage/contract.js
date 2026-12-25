/**
 * contract.js — the StorageBridge shape and error helpers shared by every
 * adapter (desktop File System Access, Scriptable native, in-memory fallback).
 *
 *   window.StorageBridge = {
 *     kind: 'web-fs' | 'scriptable' | 'memory',
 *     openFile(): Promise<{ name, content } | null>,          // null = cancelled
 *     saveFile(content, { name?, mode? }): Promise<{ name, savedAt } | null>,
 *     loadLastFile(): Promise<{ name, content } | null>,
 *     detach?(): Promise<void>,                                // forget active file (New)
 *     onStatus?(callback): () => void                          // optional lifecycle events
 *   }
 *
 * Failures reject with an Error carrying a stable `code` (see storageError).
 * `null` resolutions mean the user cancelled a picker and are never errors.
 */

export const STORAGE_BRIDGE_VERSION = 1;

export function storageError(code, message, cause) {
  const error = new Error(message || code);
  error.name = 'StorageError';
  error.code = code;
  if (cause) error.cause = cause;
  return error;
}

export function isStorageBridge(candidate) {
  return Boolean(candidate)
    && typeof candidate.openFile === 'function'
    && typeof candidate.saveFile === 'function'
    && typeof candidate.loadLastFile === 'function';
}

export function isAbortError(error) {
  if (!error) return false;
  if (error.name === 'AbortError') return true;
  if (error.code === 20) return true; // DOMException ABORT_ERR
  return /abort|cancel/i.test(String(error.message || ''));
}
