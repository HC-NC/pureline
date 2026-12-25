/**
 * draft.js — crash-recovery draft store. Uses the native bridge when it
 * supports drafts (Scriptable local library file), otherwise localStorage.
 */

import { createWebDraft } from './web-draft.js';

/** Validates a draft shape; returns null for empty/invalid drafts. */
export function normalizeDraft(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = raw.content == null ? '' : String(raw.content);
  if (!content) return null;
  const updatedAt = Number(raw.updatedAt);
  return {
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name : null,
    content,
    updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : 0,
  };
}

export function createDraftStore({ bridge, storage } = {}) {
  const useBridge = Boolean(
    bridge
    && typeof bridge.readDraft === 'function'
    && typeof bridge.writeDraft === 'function'
    && typeof bridge.clearDraft === 'function'
  );
  const web = createWebDraft(storage);

  async function read() {
    if (useBridge) {
      try {
        return normalizeDraft(await bridge.readDraft());
      } catch (err) {
        return null;
      }
    }
    return normalizeDraft(web.read());
  }

  async function clear() {
    if (useBridge) {
      try {
        await bridge.clearDraft();
      } catch (err) {
        /* best-effort */
      }
      return;
    }
    web.clear();
  }

  async function write(draft) {
    const normalized = normalizeDraft(draft);
    if (!normalized) {
      await clear();
      return;
    }
    if (!normalized.updatedAt) normalized.updatedAt = Date.now();
    if (useBridge) {
      try {
        await bridge.writeDraft(normalized);
      } catch (err) {
        /* best-effort */
      }
      return;
    }
    web.write(normalized);
  }

  return { read, write, clear };
}
