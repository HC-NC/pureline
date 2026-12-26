/**
 * Editor.js — public facade over the editable <article>. Owns the element,
 * installs input/paste rules, emits shared-bus events, and exposes plain-text
 * get/set plus caret placement for the rest of the app.
 *
 * Events (via core/emitter):
 *   'editor:change' { editor, source, inputType? }  — document may have changed
 *   'editor:load'   { editor, text }                — programmatic setText
 */

import { emitter } from '../core/emitter.js';
import { createParagraph, getParagraphs, normalizeEditor, paragraphText } from './paragraphs.js';
import { locateOffset, setCaret, setSelectionRange } from './caret.js';
import { attachInputRules } from './input-rules.js';
import { attachPaste } from './paste.js';
import { insertPlainText } from './text-edit.js';
import { editorToText, setEditorText } from './serialize.js';

export class Editor {
  constructor(el) {
    this.el = el;
    this._cleanups = [];

    if (getParagraphs(el).length === 0) el.appendChild(createParagraph(''));
    normalizeEditor(el);

    const onModification = (meta) => {
      emitter.emit('editor:change', { editor: this, ...meta });
    };
    this._cleanups.push(attachInputRules(el, { onChange: onModification }));
    this._cleanups.push(attachPaste(el, { onChange: onModification }));
  }

  /** Canonical plain text (paragraphs joined with "\n"). */
  getText() {
    return editorToText(this.el);
  }

  /**
   * Replaces the document with plain text, builds clean <p> blocks, and puts
   * the caret at the start or end (without focusing — no keyboard on load).
   */
  setText(text, { caret = 'end' } = {}) {
    setEditorText(this.el, text);
    const paragraphs = getParagraphs(this.el);
    if (paragraphs.length > 0) {
      const p = caret === 'start' ? paragraphs[0] : paragraphs[paragraphs.length - 1];
      setCaret(this.el, p, caret === 'start' ? 0 : paragraphText(p).length);
      const scroller = this.el.closest('.scroller');
      if (scroller) scroller.scrollTop = 0;
    }
    emitter.emit('editor:load', { editor: this });
  }

  /** Focuses the article and places the caret at the start or end. */
  focus({ at = 'end' } = {}) {
    const paragraphs = getParagraphs(this.el);
    if (paragraphs.length === 0) return;
    const p = at === 'start' ? paragraphs[0] : paragraphs[paragraphs.length - 1];
    this.el.focus({ preventScroll: true });
    setCaret(this.el, p, at === 'start' ? 0 : paragraphText(p).length);
  }

  /** Selects the serialized text range [start, end) without moving DOM focus. */
  selectRange(start, end = start) {
    return setSelectionRange(this.el, start, end);
  }

  /**
   * Replaces the serialized text range [start, end) with plain text while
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
    if (changed) emitter.emit('editor:change', { editor: this, source: 'replace' });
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
