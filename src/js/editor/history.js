/**
 * history.js -- pure snapshot undo/redo stack for the editor.
 *
 * Snapshots are { text, start, end } where text is the serialized document and
 * start/end are plain serialized offsets. Consecutive typing within the same
 * paragraph inside the coalesce window collapses into one undo step.
 */

export const HISTORY_LIMIT = 200;
export const COALESCE_MS = 750;

function cloneState(state) {
  return {
    text: String(state && state.text != null ? state.text : ''),
    start: Math.max(0, Math.floor(Number(state && state.start) || 0)),
    end: Math.max(0, Math.floor(Number(state && state.end) || 0)),
  };
}

export function createHistory({ limit = HISTORY_LIMIT, coalesceMs = COALESCE_MS } = {}) {
  let current = null;
  let undoStack = [];
  let redoStack = [];
  let lastKey = null;
  let lastAt = 0;

  function reset(state) {
    current = state ? cloneState(state) : null;
    undoStack = [];
    redoStack = [];
    lastKey = null;
    lastAt = 0;
  }

  function record(state, options = {}) {
    const next = cloneState(state);
    if (!current) {
      current = next;
      return false;
    }
    if (next.text === current.text) {
      // Selection-only move: keep the latest caret without creating a step.
      current = next;
      return false;
    }
    const key = options.key || '';
    const now = typeof options.now === 'number' ? options.now : Date.now();
    const coalesce = Boolean(options.coalesce) && key !== '' && lastKey === key && now - lastAt <= coalesceMs;
    if (!coalesce) {
      undoStack.push(current);
      if (undoStack.length > limit) undoStack.shift();
      redoStack = [];
    }
    current = next;
    lastKey = options.coalesce ? key : null;
    lastAt = now;
    return true;
  }

  function undo() {
    if (undoStack.length === 0) return null;
    redoStack.push(current);
    current = undoStack.pop();
    lastKey = null;
    return current;
  }

  function redo() {
    if (redoStack.length === 0) return null;
    undoStack.push(current);
    current = redoStack.pop();
    lastKey = null;
    return current;
  }

  return {
    reset,
    record,
    undo,
    redo,
    canUndo: () => undoStack.length > 0,
    canRedo: () => redoStack.length > 0,
    current: () => (current ? cloneState(current) : null),
    size: () => ({ undo: undoStack.length, redo: redoStack.length }),
  };
}
