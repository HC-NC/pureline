/**
 * memory-adapter.js — session-only fallback used when no native file picker
 * is available (and no host bridge was injected). Nothing is written to disk;
 * saving keeps the latest document in memory so autosave/status still work.
 * A small in-memory recent list mirrors the persistent adapters.
 */

import { MAX_RECENT } from './recent.js';

export function createMemoryAdapter() {
  let last = null;
  let recents = [];
  let counter = 0;

  function rememberRecent(name, content) {
    const existing = recents.find((entry) => entry.name === name);
    const id = existing ? existing.id : `mem-${(counter += 1)}`;
    const entry = { id, name, openedAt: Date.now(), content };
    recents = [entry, ...recents.filter((item) => item.id !== id && item.name !== name)].slice(0, MAX_RECENT);
  }

  return {
    kind: 'memory',

    async openFile() {
      return null;
    },

    async saveFile(content, options = {}) {
      const name = options.name || (last && last.name) || 'untitled.txt';
      const text = String(content == null ? '' : content);
      const savedAt = Date.now();
      last = { name, content: text, savedAt };
      rememberRecent(name, text);
      return { name, savedAt };
    },

    async loadLastFile() {
      return last ? { name: last.name, content: last.content } : null;
    },

    async detach() {
      last = null;
    },

    async listRecent() {
      return recents.map((entry) => ({
        id: entry.id,
        name: entry.name,
        openedAt: entry.openedAt,
        unavailable: false,
      }));
    },

    async openRecent(id) {
      const key = String(id);
      const entry = recents.find((item) => String(item.id) === key);
      if (!entry) return { error: 'unavailable', message: 'The file is no longer available.' };
      const updated = { ...entry, openedAt: Date.now() };
      recents = [updated, ...recents.filter((item) => String(item.id) !== key)].slice(0, MAX_RECENT);
      last = { name: updated.name, content: updated.content, savedAt: Date.now() };
      return { name: updated.name, content: updated.content };
    },

    async removeRecent(id) {
      const key = String(id);
      recents = recents.filter((item) => String(item.id) !== key);
    },
  };
}
