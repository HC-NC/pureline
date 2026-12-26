/**
 * Editor.js -- public facade over the editable <article>. Owns the element,
 * installs input/paste rules, maintains snapshot history, emits shared-bus
 * events, and exposes serialized get/set plus caret placement for the rest of
 * the app.
 *
 * Events (via core/emitter):
 *   'editor:change' { editor, source, inputType? }  -- document may have changed
 *   'editor:load'   { editor, text }                -- programmatic setText
 */

import { emitter } from '../core/emitter.js';
import { createParagraph, getParagraphs, normalizeEditor, paragraphText } from './paragraphs.js';
import { getSelectionInfo, locateOffset, setCaret, setSelectionRange } from './caret.js';
import { readRuns } from './inline-dom.js';
import { plainLength } from './inline-model.js';
import { serializedOffset } from './search.js';
import { attachInputRules } from './input-rules.js';
import { attachPaste } from './paste.js';
import { insertPlainText } from './text-edit.js';
import { editorToText, setEditorText } from './serialize.js';
import { createHistory } from './history.js';
import { applyMark, activeMarks as readActiveMarks } from './editor-commands.js';
import { attachTapCaret } from './tap-caret.js';

export class Editor {
  constructor(el) {
    this.el = el;
    this._cleanups = [];
    this._history = createHistory();

    if (getParagraphs(el).length === 0) el.appendChild(createParagraph(''));
    normalizeEditor(el);

    const onModification = (meta) => this._recordChange(meta);
    this._cleanups.push(attachInputRules(el, {
      onChange: onModification,
      onUndo: () => this.undo(),
      onRedo: () => this.redo(),
      onFormat: (mark) => this.toggleMark(mark),
    }));
    this._cleanups.push(attachPaste(el, { onChange: onModification }));
    this._cleanups.push(attachTapCaret(el));
    this._history.reset(this._captureState());
  }

  /** Canonical serialized text (paragraphs joined with "\n"). */
  getText() {
    return editorToText(this.el);
  }

  /** Plain projection of the document (marks stripped) for stats/search. */
  getPlainText() {
    return getParagraphs(this.el).map((p) => paragraphText(p)).join('\n');
  }

  _captureState() {
    const text = editorToText(this.el);
    const lengths = getParagraphs(this.el).map((p) => plainLength(readRuns(p)));
    const info = getSelectionInfo(this.el);
    if (!info) return { text, start: text.length, end: text.length };
    return {
      text,
      start: serializedOffset(lengths, info.start.paragraphIndex, info.start.charOffset),
      end: serializedOffset(lengths, info.end.paragraphIndex, info.end.charOffset),
    };
  }

  _restoreState(state) {
    setEditorText(this.el, state.text);
    setSelectionRange(this.el, state.start, state.end);
  }

  _recordChange(meta) {
    const state = this._captureState();
    const typing = meta.source === 'input'
      && (meta.inputType === 'insertText' || !meta.inputType);
    const key = typing ? `type:${state.start}` : '';
    this._history.record(state, { coalesce: typing, key });
    emitter.emit('editor:change', { editor: this, ...meta });
  }

  /** Toggles an inline mark at the selection (or a pending mark when collapsed). */
  toggleMark(mark) {
    const changed = applyMark(this.el, mark);
    if (changed) this._recordChange({ source: 'format', mark });
    emitter.emit('editor:format', { editor: this, mark });
    return changed;
  }

  /** Effective marks at the current selection (for menu checkmarks). */
  activeMarks() {
    return readActiveMarks(this.el);
  }

  undo() {
    const state = this._history.undo();
    if (!state) return false;
    this._restoreState(state);
    emitter.emit('editor:change', { editor: this, source: 'undo' });
    return true;
  }

  redo() {
    const state = this._history.redo();
    if (!state) return false;
    this._restoreState(state);
    emitter.emit('editor:change', { editor: this, source: 'redo' });
    return true;
  }

  /**
   * Replaces the document with serialized text, builds clean <p> blocks, and
   * puts the caret at the start or end (without focusing -- no keyboard on
   * load).
   */
  setText(text, { caret = 'end' } = {}) {
    setEditorText(this.el, text);
    const paragraphs = getParagraphs(this.el);
    if (paragraphs.length > 0) {
      const p = caret === 'start' ? paragraphs[0] : paragraphs[paragraphs.length - 1];
      const length = plainLength(readRuns(p));
      setCaret(this.el, p, caret === 'start' ? 0 : length);
      const scroller = this.el.closest('.scroller');
      if (scroller) scroller.scrollTop = 0;
    }
    this._history.reset(this._captureState());
    emitter.emit('editor:load', { editor: this });
  }

  /** Focuses the article and places the caret at the start or end. */
  focus({ at = 'end' } = {}) {
    const paragraphs = getParagraphs(this.el);
    if (paragraphs.length === 0) return;
    const p = at === 'start' ? paragraphs[0] : paragraphs[paragraphs.length - 1];
    const length = plainLength(readRuns(p));
    this.el.focus({ preventScroll: true });
    setCaret(this.el, p, at === 'start' ? 0 : length);
  }

  /** Selects the serialized text range [start, end) without moving DOM focus. */
  selectRange(start, end = start) {
    return setSelectionRange(this.el, start, end);
  }

  /**
   * Replaces the serialized text range [start, end) with literal text while
   * keeping the paragraph DOM nodes (and caret) intact. Emits editor:change.
   */
  replaceRange(start, end, replacement = '') {
    const text = this.getText();
    const from = Math.min(Math.max(Math.floor(Number(start) || 0), 0), text.length);
    const to = Math.min(Math.max(Math.floor(Number(end) || from), from), text.length);
    const insert = replacement == null ? '' : String(replacement);
    if (from === to && insert === '') return false;
    if (text.slice(from, to) === insert) return false;
    if (!setSelectionRange(this.el, from, to)) return false;
    const changed = insertPlainText(this.el, insert);
    if (changed) this._recordChange({ source: 'replace' });
    return changed;
  }

  /** Focuses the editor with a collapsed caret at a serialized text offset. */
  focusAt(offset) {
    const located = locateOffset(this.el, offset);
    try {
      this.el.focus({ preventScroll: true });
    } catch (err) {
      this.el.focus();
    }
    if (located) setCaret(this.el, located.paragraph, located.charOffset);
  }

  /** Focuses the editor with the caret at the start of the first paragraph. */
  focusFirstParagraph() {
    this.focus({ at: 'start' });
  }

  destroy() {
    for (const cleanup of this._cleanups.splice(0)) cleanup();
  }
}
