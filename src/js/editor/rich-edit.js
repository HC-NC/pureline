/**
 * rich-edit.js -- model-first text editing over inline runs.
 *
 * Typing, deleting, IME reconciliation and formatting all edit the run model
 * instead of letting the browser mutate rich HTML. Literal marker characters
 * are never promoted to formatting: marks only change through explicit
 * commands (keyboard shortcuts / context menu).
 */

import { readRuns, renderParagraph } from './inline-dom.js';
import {
  markAt,
  insertText,
  deleteRange,
  plainLength,
  splitRuns,
  concatRuns,
  makeRun,
  normalizeRuns,
} from './inline-model.js';
import { getSelectionInfo, setCaret } from './caret.js';
import { getParagraphs, paragraphText } from './paragraphs.js';
import { insertPlainText } from './text-edit.js';
import { applyTypographicInsert } from './typography.js';

const EMPTY_FLAGS = Object.freeze({ bold: false, italic: false, underline: false, accent: false });

const pendingByEditor = new WeakMap();

export function getPending(editor) {
  return pendingByEditor.get(editor) || null;
}

export function setPending(editor, flags) {
  if (!flags) pendingByEditor.delete(editor);
  else pendingByEditor.set(editor, { ...flags });
}

export function clearPending(editor) {
  pendingByEditor.delete(editor);
}

function mergeFlags(base, pending) {
  if (!pending) return base;
  const out = { ...base };
  for (const key of Object.keys(pending)) {
    if (typeof pending[key] === 'boolean') out[key] = pending[key];
  }
  return out;
}

/** Flags an insertion at `offset` should inherit (pending marks override). */
export function insertFlagsAt(editor, runs, offset) {
  const base = runs.length > 0 ? markAt(runs, offset) : EMPTY_FLAGS;
  return mergeFlags(base, getPending(editor));
}

function plainOf(runs) {
  let out = '';
  for (const run of runs) out += run.text;
  return out;
}

function diffRange(before, after) {
  let start = 0;
  const max = Math.min(before.length, after.length);
  while (start < max && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  let beforeEnd = before.length;
  let afterEnd = after.length;
  while (
    beforeEnd > start
    && afterEnd > start
    && before.charCodeAt(beforeEnd - 1) === after.charCodeAt(afterEnd - 1)
  ) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }
  return {
    from: start,
    to: beforeEnd,
    inserted: after.slice(start, afterEnd),
  };
}

function sameRuns(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].text !== b[i].text) return false;
    if (a[i].bold !== b[i].bold || a[i].italic !== b[i].italic
      || a[i].underline !== b[i].underline || a[i].accent !== b[i].accent) return false;
  }
  return true;
}

/**
 * Inserts literal text at the current selection inside one paragraph. Uses
 * the pending marks (if any) or the marks of the character at the caret.
 */
export function applyTextInput(editor, data, { smart = false } = {}) {
  const value = String(data == null ? '' : data);
  const info = getSelectionInfo(editor);
  if (!info) return false;
  const { start, end } = info;

  if (start.paragraph !== end.paragraph || value.includes('\n')) {
    const flags = mergeFlags(markAt(readRuns(start.paragraph), start.charOffset), getPending(editor));
    clearPending(editor);
    return insertPlainText(editor, value, { flags });
  }

  const p = start.paragraph;
  const runs = readRuns(p);
  const from = start.charOffset;
  const to = end.charOffset;
  const flags = insertFlagsAt(editor, runs, from);
  clearPending(editor);

  if (smart && value.length === 1) {
    const plain = plainOf(runs);
    const result = applyTypographicInsert({
      paragraphText: plain,
      start: from,
      end: to,
      data: value,
      smart: true,
    });
    if (result) {
      const edit = diffRange(plain, result.text);
      const editFlags = edit.from < plain.length
        ? markAt(runs, edit.from)
        : flags;
      const next = insertText(runs, edit.from, edit.to, edit.inserted, editFlags).runs;
      if (!sameRuns(next, runs)) renderParagraph(p, next);
      setCaret(editor, p, result.caretOffset);
      return true;
    }
  }

  const outcome = insertText(runs, from, to, value, flags);
  if (!sameRuns(outcome.runs, runs)) renderParagraph(p, outcome.runs);
  else if (from !== to) renderParagraph(p, outcome.runs);
  setCaret(editor, p, outcome.caret);
  return true;
}

function wordBoundaryBackward(text, offset) {
  let i = offset;
  while (i > 0 && /\s/.test(text[i - 1])) i -= 1;
  while (i > 0 && !/\s/.test(text[i - 1])) i -= 1;
  return i;
}

function wordBoundaryForward(text, offset) {
  let i = offset;
  while (i < text.length && /\s/.test(text[i])) i += 1;
  while (i < text.length && !/\s/.test(text[i])) i += 1;
  return i;
}

function deleteWithinParagraph(editor, p, from, to) {
  if (from === to) return false;
  const runs = readRuns(p);
  const next = deleteRange(runs, from, to);
  renderParagraph(p, next);
  setCaret(editor, p, from);
  return true;
}

function mergeBackward(editor, info) {
  const paragraphs = getParagraphs(editor);
  const index = info.paragraphIndex;
  if (index <= 0) return false;
  const previous = paragraphs[index - 1];
  const current = info.paragraph;
  const prevRuns = readRuns(previous);
  const curRuns = readRuns(current);
  const offset = plainLength(prevRuns);
  renderParagraph(previous, concatRuns(prevRuns, curRuns));
  current.remove();
  setCaret(editor, previous, offset);
  return true;
}

function mergeForward(editor, info) {
  const paragraphs = getParagraphs(editor);
  const index = info.paragraphIndex;
  if (index >= paragraphs.length - 1) return false;
  const current = info.paragraph;
  const next = paragraphs[index + 1];
  const currentRuns = readRuns(current);
  const offset = plainLength(currentRuns);
  renderParagraph(current, concatRuns(currentRuns, readRuns(next)));
  next.remove();
  setCaret(editor, current, offset);
  return true;
}

/**
 * Handles a delete* beforeinput type over the current selection. Returns true
 * when the model (and DOM) changed.
 */
export function applyDeletion(editor, inputType) {
  const info = getSelectionInfo(editor);
  if (!info) return false;
  const { start, end, collapsed } = info;

  if (!collapsed) {
    if (start.paragraph === end.paragraph) {
      return deleteWithinParagraph(editor, start.paragraph, start.charOffset, end.charOffset);
    }
    const startRuns = readRuns(start.paragraph);
    const endRuns = readRuns(end.paragraph);
    const left = splitRuns(startRuns, start.charOffset)[0];
    const right = splitRuns(endRuns, end.charOffset)[1];
    const all = getParagraphs(editor);
    const from = all.indexOf(start.paragraph);
    const to = all.indexOf(end.paragraph);
    for (let i = to; i > from; i -= 1) all[i].remove();
    renderParagraph(start.paragraph, concatRuns(left, right));
    setCaret(editor, start.paragraph, start.charOffset);
    return true;
  }

  const p = start.paragraph;
  const runs = readRuns(p);
  const plain = plainOf(runs);
  const offset = start.charOffset;
  const backward = !/Forward$/.test(inputType) && inputType !== 'deleteByCut';

  if (backward) {
    if (/Word/.test(inputType)) {
      return deleteWithinParagraph(editor, p, wordBoundaryBackward(plain, offset), offset);
    }
    if (/Line/.test(inputType)) {
      return deleteWithinParagraph(editor, p, 0, offset);
    }
    if (offset === 0) return mergeBackward(editor, start);
    return deleteWithinParagraph(editor, p, offset - 1, offset);
  }

  if (/Word/.test(inputType)) {
    return deleteWithinParagraph(editor, p, offset, wordBoundaryForward(plain, offset));
  }
  if (/Line/.test(inputType)) {
    return deleteWithinParagraph(editor, p, offset, plain.length);
  }
  if (offset >= plain.length) return mergeForward(editor, start);
  return deleteWithinParagraph(editor, p, offset, offset + 1);
}

/** Runs for plain text with the given flags (helper for structural edits). */
export function plainRuns(text, flags) {
  const value = String(text == null ? '' : text);
  return value ? [makeRun(value, flags || EMPTY_FLAGS)] : [];
}
