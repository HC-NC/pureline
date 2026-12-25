/**
 * memory-adapter.js — session-only fallback used when no native file picker
 * is available (and no host bridge was injected). Nothing is written to disk;
 * saving keeps the latest document in memory so autosave/status still work.
 */

export function createMemoryAdapter() {
  let last = null;

  return {
    kind: 'memory',

    async openFile() {
      return null;
    },

    async saveFile(content, options = {}) {
      const name = options.name || (last && last.name) || 'untitled.txt';
      const savedAt = Date.now();
      last = { name, content: String(content == null ? '' : content), savedAt };
      return { name, savedAt };
    },

    async loadLastFile() {
      return last ? { name: last.name, content: last.content } : null;
    },

    async detach() {
      last = null;
    },
  };
}
