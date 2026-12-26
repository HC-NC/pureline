/**
 * input-rules.js -- keeps the editor inside the paragraph/run model. Typing,
 * deletion and formatting are driven through rich-edit.js so the run model is
 * the single source of truth; structural operations (Enter, Tab, boundary
 * merges, paste/drop) operate on runs while preserving marks. Literal marker
 * characters are never promoted to formatting.
 */

import { createParagraph, getParagraphs, isAllowedParagraphAttribute, normalizeEditor, paragraphText, setParagraphText } from './paragraphs.js';
import { getSelectionInfo, restoreCaret, saveCaret, setCaret } from './caret.js';
import { readRuns, renderParagraph } from './inline-dom.js';
import { concatRuns, makeRun, plainLength, splitRuns } from './inline-model.js';
import { insertPlainText } from './text-edit.js';
import { sanitizePlainText } from './paste.js';
import { listContinuation } from './lists.js';
import { getPending, clearPending, applyTextInput, applyDeletion } from './rich-edit.js';
import { store } from '../core/store.js';

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);

function hasCommandModifier(event) {
  return event.altKey || event.ctrlKey || event.metaKey;
}

const DELETE_TYPES = new Set([
  'deleteContentBackward',
  'deleteContentForward',
  'deleteWordBackward',
  'deleteWordForward',
  'deleteSoftLineBackward',
  'deleteSoftLineForward',
  'deleteHardLineBackward',
  'deleteHardLineForward',
  'deleteByCut',
  'deleteByDrag',
]);

function isCleanInline(el) {
  for (const child of el.childNodes) {
    if (child.nodeType === 3) continue;
    if (child.nodeType !== 1) return false;
    const tag = child.tagName;
    if (tag !== 'STRONG' && tag !== 'EM' && tag !== 'U' && tag !== 'MARK') return false;
    for (const attr of Array.from(child.attributes)) {
      if (tag === 'MARK' && attr.name === 'class' && attr.value === 'pl-accent') continue;
      return false;
    }
    if (!isCleanInline(child)) return false;
  }
  return true;
}

/** True when the DOM has drifted from the <p> + text/inline-run invariants. */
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
    }
    for (const k of kids) {
      if (k.nodeType === 3) {
        if (k.data.length === 0) return true;
        continue;
      }
      if (k.nodeType !== 1) return true;
      if (k.tagName === 'BR') return true;
      if (k.tagName !== 'STRONG' && k.tagName !== 'EM' && k.tagName !== 'U' && k.tagName !== 'MARK') return true;
      for (const attr of Array.from(k.attributes)) {
        if (k.tagName === 'MARK' && attr.name === 'class' && attr.value === 'pl-accent') continue;
        return true;
      }
      if (!isCleanInline(k)) return true;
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

function setParagraphRuns(p, runs) {
  renderParagraph(p, runs);
}

/** Enter: split at the selection, preserving inline marks on both sides. */
function splitAtCaret(editor) {
  const info = getSelectionInfo(editor);
  if (!info) return false;
  const { start, end } = info;
  const all = getParagraphs(editor);
  const from = all.indexOf(start.paragraph);
  const to = all.indexOf(end.paragraph);
  if (from === -1 || to === -1) return false;

  const startRuns = readRuns(start.paragraph);
  const endRuns = start.paragraph === end.paragraph ? startRuns : readRuns(end.paragraph);
  const left = splitRuns(startRuns, start.charOffset)[0];
  const right = splitRuns(endRuns, end.charOffset)[1];

  for (let i = to; i > from; i -= 1) all[i].remove();
  setParagraphRuns(start.paragraph, left);
  const next = createParagraph('');
  setParagraphRuns(next, right);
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
      const plain = (value) => (value ? [makeRun(value, {})] : []);
      if (continuation.isMarkerOnly) {
        setParagraphRuns(p, []);
        const next = createParagraph('');
        p.after(next);
        setCaret(editor, next, 0);
        return true;
      }
      const offset = selection.start.charOffset;
      if (offset >= continuation.prefix.length) {
        setParagraphRuns(p, plain(text.slice(0, offset)));
        const next = createParagraph('');
        setParagraphRuns(next, plain(continuation.prefix + text.slice(offset)));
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
  const prevRuns = readRuns(previous);
  const offset = plainLength(prevRuns);
  setParagraphRuns(previous, concatRuns(prevRuns, readRuns(current)));
  current.remove();
  setCaret(editor, previous, offset);
  return true;
}

/** Delete at paragraph end: merge the next paragraph into this one. */
function mergeForward(editor, info) {
  const paragraphs = getParagraphs(editor);
  const index = info.paragraphIndex;
  if (index >= paragraphs.length - 1) return false;
  const current = info.paragraph;
  const next = paragraphs[index + 1];
  const currentRuns = readRuns(current);
  const offset = plainLength(currentRuns);
  setParagraphRuns(current, concatRuns(currentRuns, readRuns(next)));
  next.remove();
  setCaret(editor, current, offset);
  return true;
}

/** Attaches all editing listeners to the article. Returns a cleanup function. */
export function attachInputRules(editor, { onChange, onUndo, onRedo, onFormat }) {
  let composing = false;

  const onKeydown = (event) => {
    if (event.defaultPrevented || event.isComposing || composing || event.keyCode === 229) return;
    if (MODIFIER_KEYS.has(event.key)) return;
    const command = hasCommandModifier(event);

    if ((event.metaKey || event.ctrlKey) && !event.altKey) {
      const lower = (event.key || '').toLowerCase();
      if (lower === 'z') {
        event.preventDefault();
        if (event.shiftKey) { if (typeof onRedo === 'function') onRedo(); }
        else if (typeof onUndo === 'function') onUndo();
        return;
      }
      if (lower === 'y' && event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        if (typeof onRedo === 'function') onRedo();
        return;
      }
    }

    if (event.key === 'Escape') {
      clearPending(editor);
      return;
    }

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
      if (!selection || !selection.collapsed) return; // beforeinput handles range deletion
      const info = selection.start;
      const atStart = info.charOffset === 0;
      const atEnd = info.charOffset === plainLength(readRuns(info.paragraph));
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

    if (type === 'insertText' || type === 'insertReplacementText') {
      let data = event.data;
      if (typeof data !== 'string') {
        try {
          data = event.dataTransfer ? event.dataTransfer.getData('text/plain') : null;
        } catch (err) {
          data = null;
        }
      }
      if (typeof data !== 'string') return;
      event.preventDefault();
      if (applyTextInput(editor, data, { smart: Boolean(store.get('smartTypography')) })) {
        onChange({ source: 'input', inputType: type });
      }
      return;
    }

    if (DELETE_TYPES.has(type)) {
      event.preventDefault();
      if (applyDeletion(editor, type)) {
        onChange({ source: 'input', inputType: type });
      }
      return;
    }

    if (type === 'historyUndo' || type === 'historyRedo') {
      event.preventDefault();
      if (type === 'historyUndo') { if (typeof onUndo === 'function') onUndo(); }
      else if (typeof onRedo === 'function') onRedo();
      return;
    }

    if (type.startsWith('format')) {
      event.preventDefault();
      event.stopPropagation();
      const map = { formatBold: 'bold', formatItalic: 'italic', formatUnderline: 'underline' };
      const mark = map[type];
      if (mark && typeof onFormat === 'function') onFormat(mark);
      return;
    }

    if (type === 'insertOrderedList' || type === 'insertUnorderedList' || type === 'insertHorizontalRule') {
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
    clearPending(editor);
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
