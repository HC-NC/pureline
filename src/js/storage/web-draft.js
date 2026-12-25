/**
 * web-draft.js — localStorage-backed crash-recovery draft for web builds.
 * The storage object is injected so the module can be unit-tested with a
 * simple in-memory stub.
 */

export const DRAFT_KEY = 'pureline.draft.v1';
export const DRAFT_MAX_CHARS = 4 * 1024 * 1024;

export function createWebDraft(storage) {
  const usable = Boolean(
    storage
    && typeof storage.getItem === 'function'
    && typeof storage.setItem === 'function'
    && typeof storage.removeItem === 'function'
  );

  return {
    read() {
      if (!usable) return null;
      try {
        const raw = storage.getItem(DRAFT_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.content !== 'string' || parsed.content.length === 0) return null;
        const updatedAt = Number(parsed.updatedAt);
        return {
          name: typeof parsed.name === 'string' && parsed.name ? parsed.name : null,
          content: parsed.content,
          updatedAt: Number.isFinite(updatedAt) ? updatedAt : 0,
        };
      } catch (err) {
        return null;
      }
    },

    write(draft) {
      if (!usable) return;
      try {
        const content = draft && draft.content != null ? String(draft.content) : '';
        if (!content || content.length > DRAFT_MAX_CHARS) {
          storage.removeItem(DRAFT_KEY);
          return;
        }
        const updatedAt = Number(draft.updatedAt);
        const payload = {
          v: 1,
          name: draft.name ? String(draft.name) : null,
          content,
          updatedAt: Number.isFinite(updatedAt) && updatedAt > 0 ? updatedAt : Date.now(),
        };
        storage.setItem(DRAFT_KEY, JSON.stringify(payload));
      } catch (err) {
        /* quota or private mode — recovery is best-effort */
      }
    },

    clear() {
      if (!usable) return;
      try {
        storage.removeItem(DRAFT_KEY);
      } catch (err) {
        /* ignore */
      }
    },
  };
}
