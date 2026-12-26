/**
 * document-session.js — owns the active document, dirty tracking, explicit
 * open/save, recent-file opening, unsaved-changes guards, idle autosave,
 * crash-recovery drafts, and restore-on-boot.
 *
 * Events (shared bus):
 *   'storage:saved'  { name, savedAt, auto }
 *   'storage:opened' { name, restored?, recovered?, source? }
 *   'storage:new'    {}
 *   'storage:error'  { operation, code, message }
 */

import { emitter } from '../core/emitter.js';

export const AUTOSAVE_DELAY_MS = 800;
/** Scriptable iCloud coordination is slow; wait longer so typing never stutters. */
export const SCRIPTABLE_AUTOSAVE_DELAY_MS = 1800;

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

/**
 * Pure guard decision: should New/Open/Recent ask Save / Discard / Cancel?
 * - Untitled buffers only guard when they actually contain text.
 * - Bound files guard only when autosave is disabled.
 * - Bound + dirty + autosave enabled is flushed first, not guarded.
 */
export function needsUnsavedGuard({ dirty, name, autosave, hasText }) {
  if (!dirty) return false;
  if (!name) return Boolean(hasText);
  return autosave === false;
}

/** Pure decision for an external capture: explicit mode, else append to an open document. */
export function resolveCaptureAction(mode, hasDocument) {
  if (mode === 'new' || mode === 'append') return mode;
  return hasDocument ? 'append' : 'new';
}

export function attachDocumentSession({
  editor,
  topbar,
  bridge,
  draft,
  recent,
  store,
  promptUnsaved,
  promptRecovery,
  autosaveDelay = bridge && bridge.kind === 'scriptable' ? SCRIPTABLE_AUTOSAVE_DELAY_MS : AUTOSAVE_DELAY_MS,
}) {
  let name = null;
  let dirty = false;
  let revision = 0;
  let epoch = 0;
  let lastSavedAt = 0;
  let timer = 0;
  let chain = Promise.resolve();
  let destroyed = false;
  let autosaveWasOn = readAutosave();

  function readAutosave() {
    if (!store || typeof store.get !== 'function') return true;
    return store.get('autosave') !== false;
  }

  const setState = (state) => {
    if (topbar) topbar.setSaveState(state);
  };
  const setFileName = (next) => {
    if (topbar) topbar.setFileName(next || 'Untitled');
  };
  const idleState = () => (dirty ? 'dirty' : name ? 'clean' : 'new');

  function clearTimer() {
    if (timer) {
      window.clearTimeout(timer);
      timer = 0;
    }
  }

  function writeDraftNow(content) {
    if (!draft) return Promise.resolve();
    const snapshot = content == null ? editor.getText() : String(content);
    const draftName = name;
    if (!snapshot) return clearDraft();
    try {
      return Promise.resolve(draft.write({ name: draftName, content: snapshot, updatedAt: Date.now() }))
        .catch(() => {});
    } catch (err) {
      return Promise.resolve();
    }
  }

  function clearDraft() {
    if (!draft) return Promise.resolve();
    try {
      return Promise.resolve(draft.clear()).catch(() => {});
    } catch (err) {
      return Promise.resolve();
    }
  }

  function scheduleIdle() {
    clearTimer();
    if (destroyed || !dirty) return;
    timer = window.setTimeout(() => {
      timer = 0;
      if (destroyed || !dirty) return;
      writeDraftNow(editor.getText());
      if (readAutosave() && name) runSave({ mode: 'save', auto: true });
    }, autosaveDelay);
  }

  function onChange() {
    if (destroyed) return;
    revision += 1;
    dirty = true;
    setState('dirty');
    scheduleIdle();
  }

  async function executeSave({ mode, auto, epoch: jobEpoch }) {
    if (destroyed) return null;
    if (jobEpoch !== epoch) return null;
    if (auto && (!name || !readAutosave())) return null;

    clearTimer();
    const content = editor.getText();
    const revAtStart = revision;
    const nameSource = typeof editor.getPlainText === 'function' ? editor.getPlainText() : content;
    const suggestedName = name || suggestFileName(nameSource);

    setState('saving');
    let result = null;
    try {
      result = await bridge.saveFile(content, { name: suggestedName, mode });
    } catch (err) {
      if (destroyed || jobEpoch !== epoch) return null;
      setState('error');
      emitter.emit('storage:error', {
        operation: 'save',
        code: err && err.code ? err.code : 'save-failed',
        message: err && err.message ? err.message : String(err),
      });
      if (dirty) writeDraftNow(editor.getText());
      return null;
    }
    if (destroyed || jobEpoch !== epoch) return null;

    if (!result) {
      // Picker cancelled or save declined: report the truthful current state.
      setState(idleState());
      if (dirty) writeDraftNow(editor.getText());
      return null;
    }

    name = result.name || suggestedName;
    lastSavedAt = result.savedAt || Date.now();
    setFileName(name);
    if (revision === revAtStart) {
      dirty = false;
      setState('clean');
      clearDraft();
    } else {
      // More edits arrived while the write was in flight.
      dirty = true;
      setState('dirty');
      scheduleIdle();
    }
    emitter.emit('storage:saved', { name, savedAt: lastSavedAt, auto });
    if (recent && typeof recent.refresh === 'function') recent.refresh();
    return { name, savedAt: lastSavedAt };
  }

  function runSave(options) {
    const jobEpoch = epoch;
    const job = chain.then(
      () => executeSave({ ...options, epoch: jobEpoch }),
      () => executeSave({ ...options, epoch: jobEpoch })
    );
    chain = job.then(() => {}, () => {});
    return job;
  }

  /**
   * Explicit save (Mod+S). Uses the Save As flow when the document has no file
   * yet (including right after New) so the first save always prompts.
   */
  function save({ mode = 'save' } = {}) {
    clearTimer();
    const resolvedMode = mode === 'saveAs' || !name ? 'saveAs' : 'save';
    return runSave({ mode: resolvedMode, auto: false });
  }

  /** Writes pending changes now (autosave path; never prompts for a new document). */
  function flush() {
    clearTimer();
    if (!dirty || !name || !readAutosave()) return Promise.resolve(null);
    return runSave({ mode: 'save', auto: true });
  }

  async function confirmLeave() {
    if (destroyed) return false;
    clearTimer();
    const autosave = readAutosave();
    if (dirty && name && autosave) {
      await flush();
      await chain;
      if (destroyed) return false;
      if (!dirty) return true;
    }
    const hasText = editor.getText().length > 0;
    const needs = needsUnsavedGuard({ dirty, name, autosave, hasText });
    if (!needs) return true;

    let choice = 'cancel';
    if (typeof promptUnsaved === 'function') {
      try {
        choice = await promptUnsaved({ name: name || 'Untitled' });
      } catch (err) {
        choice = 'cancel';
      }
    }
    if (destroyed || !choice || choice === 'cancel') {
      if (dirty) writeDraftNow(editor.getText());
      return false;
    }
    if (choice === 'save') {
      const result = await save();
      if (destroyed || !result || dirty) return false;
      return true;
    }
    if (choice === 'discard') {
      await clearDraft();
      return true;
    }
    return false;
  }

  async function loadDocument({ name: nextName, content, source }) {
    clearTimer();
    epoch += 1;
    revision += 1;
    editor.setText(content == null ? '' : String(content));
    name = nextName || 'untitled.txt';
    dirty = false;
    lastSavedAt = 0;
    setFileName(name);
    setState('clean');
    await clearDraft();
    editor.focusFirstParagraph();
    emitter.emit('storage:opened', { name, source });
    if (recent && typeof recent.refresh === 'function') recent.refresh();
  }

  /** Opens a file through the bridge after the unsaved-changes guard. */
  async function open() {
    if (destroyed) return null;
    if (!(await confirmLeave())) return null;
    if (destroyed) return null;
    clearTimer();
    const startEpoch = epoch;
    let result = null;
    try {
      result = await bridge.openFile();
    } catch (err) {
      if (destroyed) return null;
      setState(idleState());
      emitter.emit('storage:error', {
        operation: 'open',
        code: err && err.code ? err.code : 'open-failed',
        message: err && err.message ? err.message : String(err),
      });
      if (dirty) scheduleIdle();
      return null;
    }
    if (destroyed || !result || epoch !== startEpoch) {
      if (dirty) scheduleIdle();
      return null;
    }
    const nextName = result.name || 'untitled.txt';
    await loadDocument({ name: nextName, content: result.content, source: 'open' });
    return { name: nextName };
  }

  /** Opens a recent entry through the recent service after the guard. */
  async function openRecent(id) {
    if (destroyed || !recent) return null;
    if (!(await confirmLeave())) return null;
    if (destroyed) return null;
    clearTimer();
    const startEpoch = epoch;
    let result = null;
    try {
      result = await recent.open(id);
    } catch (err) {
      result = {
        error: 'unavailable',
        message: err && err.message ? err.message : String(err),
      };
    }
    if (destroyed || epoch !== startEpoch) return null;
    if (!result || result.error) {
      if (dirty) scheduleIdle();
      return null;
    }
    const nextName = result.name || 'untitled.txt';
    await loadDocument({ name: nextName, content: result.content, source: 'recent' });
    return { name: nextName };
  }

  /**
   * Clears the editor to a fresh empty document and detaches the active file
   * (handle/path/remembered name) so the next save prompts for a location.
   */
  async function newDocument() {
    if (destroyed) return null;
    if (!(await confirmLeave())) return null;
    if (destroyed) return null;
    clearTimer();
    epoch += 1;
    revision += 1;
    dirty = false;
    name = null;
    lastSavedAt = 0;
    editor.setText('');
    setFileName(null);
    setState('new');
    await clearDraft();

    let detach = Promise.resolve();
    if (bridge && typeof bridge.detach === 'function') {
      try {
        detach = Promise.resolve(bridge.detach()).catch(() => {});
      } catch (err) {
        detach = Promise.resolve();
      }
    }
    editor.focusFirstParagraph();
    emitter.emit('storage:new', {});
    await detach;
    return { name: null, dirty: false };
  }

  /**
   * Applies an external capture (iOS Share Sheet / Shortcuts). Appends to the
   * current document when one is open, otherwise opens the text as a new
   * unsaved document; an explicit mode ('new' | 'append') overrides that.
   */
  async function capture(input = {}) {
    if (destroyed) return null;
    const content = input && input.text != null ? String(input.text) : '';
    if (!content) return null;
    const captureName = input && input.name ? String(input.name) : null;
    const currentText = typeof editor.getPlainText === 'function' ? editor.getPlainText() : editor.getText();
    const hasDocument = Boolean(name) || currentText.length > 0;
    const action = resolveCaptureAction(input.mode, hasDocument);

    if (action === 'append' && hasDocument) {
      const separator = currentText && !currentText.endsWith('\n') ? '\n' : '';
      const insertion = separator + content;
      const base = currentText.length;
      const changed = editor.replaceRange(base, base, insertion);
      if (!changed) return null;
      editor.focusAt(base + insertion.length);
      return { action: 'append', name: captureName };
    }

    if (hasDocument) {
      const created = await newDocument();
      if (!created || destroyed) return null;
    }
    const changed = editor.replaceRange(0, 0, content);
    if (!changed) return null;
    editor.focusAt(content.length);
    return { action: 'new', name: captureName };
  }

  /** Loads the last file and/or offers recovery of a crash draft on boot. */
  async function restore() {
    if (destroyed) return null;
    setState('new');
    const startEpoch = epoch;
    const startRevision = revision;
    let result = null;
    try {
      result = await bridge.loadLastFile();
    } catch (err) {
      result = null;
    }
    if (destroyed || epoch !== startEpoch) return null;
    if (revision !== startRevision) {
      setState(idleState());
      return null;
    }

    let restored = null;
    if (result) {
      epoch += 1;
      revision += 1;
      editor.setText(result.content == null ? '' : String(result.content));
      name = result.name || 'untitled.txt';
      dirty = false;
      lastSavedAt = 0;
      setFileName(name);
      setState('clean');
      restored = { name, content: editor.getText() };
      emitter.emit('storage:opened', { name, restored: true });
      if (recent && typeof recent.refresh === 'function') recent.refresh();
    }

    const baselineRevision = revision;
    let storedDraft = null;
    if (draft && typeof draft.read === 'function') {
      try {
        storedDraft = await draft.read();
      } catch (err) {
        storedDraft = null;
      }
    }
    if (destroyed) return restored;
    if (revision !== baselineRevision) {
      // The user began editing while the draft was loading; leave it alone.
      setState(idleState());
      return restored;
    }

    if (storedDraft && storedDraft.content) {
      if (restored && storedDraft.content === restored.content) {
        await clearDraft();
      } else {
        let choice = 'cancel';
        if (typeof promptRecovery === 'function') {
          try {
            choice = await promptRecovery({
              name: storedDraft.name,
              updatedAt: storedDraft.updatedAt,
            });
          } catch (err) {
            choice = 'cancel';
          }
        }
        if (destroyed) return restored;
        if (choice === 'recover') {
          const keepName = restored && storedDraft.name && storedDraft.name === restored.name
            ? restored.name
            : null;
          epoch += 1;
          revision += 1;
          editor.setText(storedDraft.content);
          name = keepName;
          dirty = true;
          lastSavedAt = 0;
          setFileName(name);
          setState('dirty');
          editor.focusFirstParagraph();
          emitter.emit('storage:opened', { name: name || 'Untitled', recovered: true });
          scheduleIdle();
          return { name, recovered: true };
        }
        if (choice === 'discard') {
          await clearDraft();
        }
        // cancel/dismiss keeps the draft for the next launch
      }
    }

    setState(idleState());
    return restored;
  }

  const offChange = emitter.on('editor:change', onChange);
  const offConfig = emitter.on('config', (config) => {
    const enabled = Boolean(config.autosave);
    if (enabled && !autosaveWasOn && dirty && name) {
      runSave({ mode: 'save', auto: true });
    }
    autosaveWasOn = enabled;
  });

  const onVisibility = () => {
    if (document.visibilityState !== 'hidden' || !dirty) return;
    writeDraftNow(editor.getText());
    if (readAutosave() && name) runSave({ mode: 'save', auto: true });
  };
  const onPageHide = () => {
    if (!dirty) return;
    writeDraftNow(editor.getText());
    if (readAutosave() && name) runSave({ mode: 'save', auto: true });
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);

  return {
    save,
    saveAs: () => save({ mode: 'saveAs' }),
    flush,
    open,
    openRecent,
    new: newDocument,
    capture,
    restore,
    getState: () => ({ name, dirty }),
    destroy() {
      destroyed = true;
      clearTimer();
      offChange();
      offConfig();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    },
  };
}
