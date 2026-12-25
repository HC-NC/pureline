/**
 * autosave.js — DocumentSession: connects the Editor and HUD to StorageBridge.
 *
 * Owns the active file name, dirty/revision tracking, idle-debounced autosave
 * (only after the document has a file), explicit open/save, restore-on-boot,
 * and serializes all writes through one promise chain so saves never overlap.
 *
 * Events (shared bus):
 *   'storage:saved'  { name, savedAt, auto }
 *   'storage:opened' { name, restored? }
 *   'storage:error'  { operation, code, message }
 */

import { emitter } from '../core/emitter.js';

export const AUTOSAVE_DELAY_MS = 800;

/** Derives a friendly .txt name from the first non-empty line. */
export function suggestFileName(text) {
  const firstLine = String(text == null ? '' : text)
    .split('\n')
    .map((line) => line.trim())
    .find(Boolean) || '';
  const cleaned = firstLine
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32)
    .trim();
  return `${cleaned || 'untitled'}.txt`;
}

export function attachDocumentSession({ editor, hud, bridge, autosaveDelay = AUTOSAVE_DELAY_MS }) {
  let name = null;
  let dirty = false;
  let revision = 0;
  let lastSavedAt = 0;
  let timer = 0;
  let chain = Promise.resolve();
  let destroyed = false;

  const setState = (state) => {
    if (hud) hud.setSaveState(state);
  };
  const setFileName = (next) => {
    if (hud) hud.setFileName(next || 'Untitled');
  };
  const idleState = () => (dirty ? 'dirty' : name ? 'clean' : 'new');

  function clearTimer() {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
  }

  function scheduleAutosave() {
    clearTimer();
    if (!name || destroyed) return;
    timer = window.setTimeout(() => {
      timer = 0;
      if (destroyed || !dirty || !name) return;
      runSave({ mode: 'save', auto: true });
    }, autosaveDelay);
  }

  function onChange() {
    if (destroyed) return;
    revision += 1;
    dirty = true;
    setState('dirty');
    scheduleAutosave();
  }

  async function executeSave({ mode, auto }) {
    if (destroyed) return null;
    if (auto && !name) return null;

    clearTimer();
    const content = editor.getText();
    const revAtStart = revision;
    const suggestedName = name || suggestFileName(content);

    setState('saving');
    let result = null;
    try {
      result = await bridge.saveFile(content, { name: suggestedName, mode });
    } catch (err) {
      if (destroyed) return null;
      setState('error');
      emitter.emit('storage:error', {
        operation: 'save',
        code: err && err.code ? err.code : 'save-failed',
        message: err && err.message ? err.message : String(err),
      });
      return null;
    }
    if (destroyed) return null;

    if (!result) {
      // Picker cancelled or save declined: report the truthful current state.
      setState(idleState());
      return null;
    }

    name = result.name || suggestedName;
    lastSavedAt = result.savedAt || Date.now();
    setFileName(name);
    if (revision === revAtStart) {
      dirty = false;
      setState('clean');
    } else {
      // More edits arrived while the write was in flight.
      dirty = true;
      setState('dirty');
      scheduleAutosave();
    }
    emitter.emit('storage:saved', { name, savedAt: lastSavedAt, auto });
    return { name, savedAt: lastSavedAt };
  }

  function runSave(options) {
    const job = chain.then(() => executeSave(options), () => executeSave(options));
    chain = job.then(() => {}, () => {});
    return job;
  }

  /** Explicit save (Mod+S). Prompts for a location when the document has no file yet. */
  function save({ mode = 'save' } = {}) {
    clearTimer();
    return runSave({ mode: mode === 'saveAs' ? 'saveAs' : 'save', auto: false });
  }

  /** Writes pending changes now (autosave path; never prompts for a new document). */
  function flush() {
    clearTimer();
    if (!dirty || !name) return Promise.resolve(null);
    return runSave({ mode: 'save', auto: true });
  }

  /** Opens a file through the bridge, flushing pending autosave first. */
  async function open() {
    if (destroyed) return null;
    clearTimer();
    if (dirty && name) await flush();
    await chain;
    if (destroyed) return null;
    if (dirty && name) return null; // previous flushes failed — do not discard changes
    if (dirty && !name && typeof window.confirm === 'function') {
      if (!window.confirm('Discard unsaved changes?')) return null;
    }

    let result = null;
    try {
      result = await bridge.openFile();
    } catch (err) {
      emitter.emit('storage:error', {
        operation: 'open',
        code: err && err.code ? err.code : 'open-failed',
        message: err && err.message ? err.message : String(err),
      });
      return null;
    }
    if (destroyed || !result) return null;

    clearTimer();
    revision += 1; // invalidate any earlier in-flight save expectation
    editor.setText(result.content == null ? '' : String(result.content));
    name = result.name || 'untitled.txt';
    dirty = false;
    lastSavedAt = 0;
    setFileName(name);
    setState('clean');
    emitter.emit('storage:opened', { name });
    return { name };
  }

  /** Loads the last file on boot. Never overwrites edits begun while loading. */
  async function restore() {
    if (destroyed) return null;
    setState('new');
    let result = null;
    try {
      result = await bridge.loadLastFile();
    } catch (err) {
      result = null;
    }
    if (destroyed) return null;
    if (!result || revision !== 0) {
      setState(idleState());
      return null;
    }
    editor.setText(result.content == null ? '' : String(result.content));
    name = result.name || 'untitled.txt';
    dirty = false;
    lastSavedAt = 0;
    setFileName(name);
    setState('clean');
    emitter.emit('storage:opened', { name, restored: true });
    return { name };
  }

  const offChange = emitter.on('editor:change', onChange);

  const onVisibility = () => {
    if (document.visibilityState === 'hidden' && dirty && name) runSave({ mode: 'save', auto: true });
  };
  const onPageHide = () => {
    if (dirty && name) runSave({ mode: 'save', auto: true });
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);

  return {
    save,
    saveAs: () => save({ mode: 'saveAs' }),
    flush,
    open,
    restore,
    getState: () => ({ name, dirty }),
    destroy() {
      destroyed = true;
      clearTimer();
      offChange();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    },
  };
}
