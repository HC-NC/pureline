/**
 * input-rules.js — keeps the editor inside the paragraph model while leaving
 * ordinary typing to the browser (so native undo, autocorrect, IME and
 * selection all keep working). Only structural/multi-line operations are
 * intercepted: Enter, Tab, boundary Backspace/Delete, paste/drop fallbacks,
 * rich-formatting commands, and post-input invariant repair.
 */

import { createParagraph, getParagraphs, isAllowedParagraphAttribute, normalizeEditor, paragraphText, setParagraphText } from './paragraphs.js';
import { getCaretInfo, getSelectionInfo, restoreCaret, saveCaret, setCaret } from './caret.js';
import { insertPlainText } from './text-edit.js';
import { sanitizePlainText } from './paste.js';
import { applyTypographicInsert } from './typography.js';
import { listContinuation } from './lists.js';
import { store } from '../core/store.js';

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);

function hasCommandModifier(event) {
  return event.altKey || event.ctrlKey || event.metaKey;
}

/** True when the DOM has drifted from the <p> + text/single-<br> invariants. */
export function needsRepair(editor) {
  if (editor.childNodes.length === 0) return true;
  for (const child of editor.childNodes) {
    if (child.nodeType === 3) {
      if (child.data.length > 0) return true;
      continue;
    }
    if (child.nodeType !== 1 || child.tagName !== 'P') return true;
    const kids = child.childNodes;
    if (kids.length === 0) return true;
    if (kids.length === 1) {
      const only = kids[0];
      if (only.nodeType === 3) continue;
      if (only.nodeType === 1 && only.tagName === 'BR') continue;
      return true;
    }
    for (const k of kids) {
      if (k.nodeType !== 3) return true;
    }
  }
  for (const p of editor.children) {
    for (const attr of Array.from(p.attributes)) {
      if (!isAllowedParagraphAttribute(attr.name)) return true;
    }
  }
  return false;
}

function repairEditor(editor) {
  const saved = saveCaret(editor);
  normalizeEditor(editor);
  restoreCaret(editor, saved);
}

/** Enter: replace the selection with a paragraph break at the selection start. */
function splitAtCaret(editor) {
  const info = getSelectionInfo(editor);
  if (!info) return false;
  const { start, end } = info;
  const startText = paragraphText(start.paragraph);
  const endText = paragraphText(end.paragraph);
  const all = getParagraphs(editor);
  const from = all.indexOf(start.paragraph);
  const to = all.indexOf(end.paragraph);
  if (from === -1 || to === -1) return false;

  const before = startText.slice(0, start.charOffset);
  const after = endText.slice(end.charOffset);

  for (let i = to; i > from; i -= 1) all[i].remove();
  setParagraphText(start.paragraph, before);
  const next = createParagraph(after);
  start.paragraph.after(next);
  setCaret(editor, next, 0);
  return true;
}

/** Enter with optional list continuation / list exit, then normal splitting. */
function handleEnter(editor) {
  const selection = getSelectionInfo(editor);
  if (store.get('smartTypography') && selection && selection.collapsed) {
    const p = selection.start.paragraph;
    const text = paragraphText(p);
    const continuation = listContinuation(text);
    if (continuation) {
      if (continuation.isMarkerOnly) {
        setParagraphText(p, '');
        const next = createParagraph('');
        p.after(next);
        setCaret(editor, next, 0);
        return true;
      }
      const offset = selection.start.charOffset;
      if (offset >= continuation.prefix.length) {
        setParagraphText(p, text.slice(0, offset));
        const next = createParagraph(continuation.prefix + text.slice(offset));
        p.after(next);
        setCaret(editor, next, continuation.prefix.length);
        return true;
      }
    }
  }
  return splitAtCaret(editor);
}

/** Backspace at paragraph start: merge this paragraph into the previous one. */
function mergeBackward(editor, info) {
  const paragraphs = getParagraphs(editor);
  const index = info.paragraphIndex;
  if (index <= 0) return false;
  const previous = paragraphs[index - 1];
  const current = info.paragraph;
  const previousText = paragraphText(previous);
  const combined = previousText + paragraphText(current);
  setParagraphText(previous, combined);
  current.remove();
  setCaret(editor, previous, previousText.length);
  return true;
}

/** Delete at paragraph end: merge the next paragraph into this one. */
function mergeForward(editor, info) {
  const paragraphs = getParagraphs(editor);
  const index = info.paragraphIndex;
  if (index >= paragraphs.length - 1) return false;
  const current = info.paragraph;
  const next = paragraphs[index + 1];
  const currentText = paragraphText(current);
  setParagraphText(current, currentText + paragraphText(next));
  next.remove();
  setCaret(editor, current, currentText.length);
  return true;
}

/** Attaches all editing listeners to the article. Returns a cleanup function. */
export function attachInputRules(editor, { onChange }) {
  let composing = false;

  const onKeydown = (event) => {
    if (event.defaultPrevented || event.isComposing || composing || event.keyCode === 229) return;
    if (MODIFIER_KEYS.has(event.key)) return;
    const command = hasCommandModifier(event);

    if (event.key === 'Enter') {
      if (command) return;
      event.preventDefault();
      if (handleEnter(editor)) onChange({ source: 'enter' });
      return;
    }

    if (event.key === 'Tab') {
      if (command) return;
      event.preventDefault();
      if (insertPlainText(editor, '  ')) onChange({ source: 'tab' });
      return;
    }

    if (event.key === 'Backspace' || event.key === 'Delete') {
      if (command) return;
      const selection = getSelectionInfo(editor);
      if (!selection || !selection.collapsed) return; // native range deletion, repaired on input
      const info = selection.start;
      const atStart = info.charOffset === 0;
      const atEnd = info.charOffset === paragraphText(info.paragraph).length;
      if (event.key === 'Backspace' && atStart && mergeBackward(editor, info)) {
        event.preventDefault();
        onChange({ source: 'merge-backward' });
      } else if (event.key === 'Delete' && atEnd && mergeForward(editor, info)) {
        event.preventDefault();
        onChange({ source: 'merge-forward' });
      }
    }
  };

  const onBeforeInput = (event) => {
    if (event.defaultPrevented || composing) return;
    const type = event.inputType || '';

    if (type === 'insertParagraph' || type === 'insertLineBreak') {
      event.preventDefault();
      if (handleEnter(editor)) onChange({ source: 'enter' });
      return;
    }

    if (type === 'insertText' && typeof event.data === 'string' && event.data.length === 1) {
      if (!store.get('smartTypography')) return;
      const selection = getSelectionInfo(editor);
      if (!selection || selection.start.paragraph !== selection.end.paragraph) return;
      const paragraph = selection.start.paragraph;
      const result = applyTypographicInsert({
        paragraphText: paragraphText(paragraph),
        start: selection.start.charOffset,
        end: selection.end.charOffset,
        data: event.data,
        smart: true,
      });
      if (result) {
        event.preventDefault();
        setParagraphText(paragraph, result.text);
        setCaret(editor, paragraph, result.caretOffset);
        onChange({ source: 'smart-typography' });
      }
      return;
    }

    if (type.startsWith('format') || type === 'insertOrderedList' || type === 'insertUnorderedList' || type === 'insertHorizontalRule') {
      event.preventDefault();
      return;
    }

    if ((type === 'insertFromPaste' || type === 'insertFromDrop') && event.dataTransfer) {
      event.preventDefault();
      const raw = event.dataTransfer.getData('text/plain') || '';
      const text = sanitizePlainText(raw);
      if (text && insertPlainText(editor, text)) onChange({ source: type === 'insertFromPaste' ? 'paste' : 'drop' });
    }
  };

  const onInput = (event) => {
    if (composing || event.isComposing) return;
    if (needsRepair(editor)) repairEditor(editor);
    onChange({ source: 'input', inputType: event.inputType || '' });
  };

  const onCompositionStart = () => {
    composing = true;
  };

  const onCompositionEnd = () => {
    composing = false;
    window.setTimeout(() => {
      if (composing || !editor.isConnected) return;
      if (needsRepair(editor)) {
        repairEditor(editor);
        onChange({ source: 'composition' });
      }
    }, 0);
  };

  editor.addEventListener('keydown', onKeydown);
  editor.addEventListener('beforeinput', onBeforeInput);
  editor.addEventListener('input', onInput);
  editor.addEventListener('compositionstart', onCompositionStart);
  editor.addEventListener('compositionend', onCompositionEnd);

  return () => {
    editor.removeEventListener('keydown', onKeydown);
    editor.removeEventListener('beforeinput', onBeforeInput);
    editor.removeEventListener('input', onInput);
    editor.removeEventListener('compositionstart', onCompositionStart);
    editor.removeEventListener('compositionend', onCompositionEnd);
  };
}
