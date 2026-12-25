/**
 * recent.js — main-side cache and orchestration for recent files. The pure
 * normalisation/upsert helpers are shared by adapters and unit tests.
 */

import { emitter } from '../core/emitter.js';

export const MAX_RECENT = 8;

function normalizeEntry(entry) {
  if (!entry || typeof entry !== 'object') return null;
  const id = entry.id == null ? '' : String(entry.id);
  if (!id) return null;
  const openedAt = Number(entry.openedAt);
  return {
    id,
    name: entry.name == null ? 'untitled.txt' : String(entry.name),
    openedAt: Number.isFinite(openedAt) ? openedAt : 0,
    unavailable: Boolean(entry.unavailable),
  };
}

export function normalizeRecent(entries, max = MAX_RECENT) {
  const source = Array.isArray(entries) ? entries : [];
  const sorted = source
    .map(normalizeEntry)
    .filter(Boolean)
    .sort((a, b) => b.openedAt - a.openedAt);
  const seen = new Set();
  const out = [];
  for (const entry of sorted) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    out.push(entry);
    if (out.length >= max) break;
  }
  return out;
}

export function upsertRecent(entries, entry, max = MAX_RECENT) {
  const normalized = normalizeEntry(entry);
  if (!normalized) return normalizeRecent(entries, max);
  const rest = (Array.isArray(entries) ? entries : []).filter(
    (item) => item && String(item.id) !== normalized.id
  );
  return normalizeRecent([normalized, ...rest], max);
}

export function attachRecent({ bridge } = {}) {
  let entries = [];
  let refreshSeq = 0;

  function list() {
    return entries.map((entry) => ({ ...entry }));
  }

  function emit() {
    emitter.emit('recent:changed', { entries: list() });
  }

  async function refresh() {
    refreshSeq += 1;
    const seq = refreshSeq;
    if (!bridge || typeof bridge.listRecent !== 'function') {
      entries = [];
      emit();
      return list();
    }
    let next = [];
    try {
      next = normalizeRecent(await bridge.listRecent());
    } catch (err) {
      next = [];
    }
    if (seq !== refreshSeq) return list();
    entries = next;
    emit();
    return list();
  }

  async function open(id) {
    const key = String(id);
    const existing = entries.find((entry) => String(entry.id) === key) || null;
    let result = null;
    if (bridge && typeof bridge.openRecent === 'function') {
      try {
        result = await bridge.openRecent(key);
      } catch (err) {
        result = {
          error: 'unavailable',
          message: err && err.message ? err.message : String(err),
        };
      }
    }
    if (!result) {
      result = { error: 'unavailable', name: existing && existing.name, message: 'The file is no longer available.' };
    }
    if (result.error) {
      entries = entries.map((entry) => (
        String(entry.id) === key ? { ...entry, unavailable: true } : entry
      ));
      emit();
      emitter.emit('storage:error', {
        operation: 'recent-open',
        code: result.error,
        message: result.message || 'Could not open recent file',
      });
      return {
        error: result.error,
        name: result.name || (existing && existing.name) || 'untitled.txt',
        message: result.message,
      };
    }
    const nextEntry = {
      id: key,
      name: result.name || (existing && existing.name) || 'untitled.txt',
      openedAt: Date.now(),
      unavailable: false,
    };
    entries = upsertRecent(entries, nextEntry);
    emit();
    return {
      name: nextEntry.name,
      content: result.content == null ? '' : String(result.content),
    };
  }

  async function remove(id) {
    const key = String(id);
    if (bridge && typeof bridge.removeRecent === 'function') {
      try {
        await bridge.removeRecent(key);
      } catch (err) {
        /* removing locally still keeps the list usable */
      }
    }
    entries = entries.filter((entry) => String(entry.id) !== key);
    emit();
  }

  return {
    init: refresh,
    refresh,
    list,
    open,
    remove,
  };
}
