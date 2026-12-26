/**
 * editor-commands.js -- explicit formatting commands over the run model.
 * Marks only change through these commands (keyboard shortcuts, context menu,
 * beforeinput format requests). Collapsed selections toggle a pending mark for
 * the next insertion.
 */

import { getParagraphs } from './paragraphs.js';
import { readRuns, renderParagraph } from './inline-dom.js';
import {
  MARKS,
  makeRun,
  markAt,
  normalizeRuns,
  plainLength,
  splitRuns,
  concatRuns,
} from './inline-model.js';
import { getSelectionInfo, setSelectionRange } from './caret.js';
import { getPending, setPending, clearPending } from './rich-edit.js';
import { serializedOffset } from './search.js';

function applyRangeValue(runs, from, to, mark, value) {
  const [left, rest] = splitRuns(runs, from);
  const [middle, right] = splitRuns(rest, to - from);
  const nextMiddle = middle.map((run) => makeRun(run.text, { ...run, [mark]: value }));
  return normalizeRuns([...left, ...nextMiddle, ...right]);
}

function selectionSpans(info) {
  const startIndex = info.start.paragraphIndex;
  const endIndex = info.end.paragraphIndex;
  const spans = [];
  for (let i = startIndex; i <= endIndex; i += 1) {
    spans.push({
      index: i,
      from: i === startIndex ? info.start.charOffset : 0,
      to: i === endIndex ? info.end.charOffset : null,
    });
  }
  return spans;
}

function flagsEqual(a, b) {
  return Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.underline) === Boolean(b.underline)
    && Boolean(a.accent) === Boolean(b.accent);
}

function runsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i].text !== b[i].text || !flagsEqual(a[i], b[i])) return false;
  }
  return true;
}

/** Effective marks at the current selection (pending marks win when collapsed). */
export function activeMarks(editor) {
  const result = { bold: false, italic: false, underline: false, accent: false };
  const info = getSelectionInfo(editor);
  if (!info) return result;
  const pending = getPending(editor);
  if (info.collapsed) {
    const p = info.start.paragraph;
    const runs = readRuns(p);
    const flags = runs.length ? markAt(runs, info.start.charOffset) : null;
    for (const mark of MARKS) {
      if (pending && typeof pending[mark] === 'boolean') result[mark] = pending[mark];
      else result[mark] = Boolean(flags && flags[mark]);
    }
    return result;
  }
  const paragraphs = getParagraphs(editor);
  const spans = selectionSpans(info);
  for (const mark of MARKS) {
    let all = true;
    let any = false;
    for (const span of spans) {
      const p = paragraphs[span.index];
      if (!p) continue;
      const runs = readRuns(p);
      const to = span.to == null ? plainLength(runs) : span.to;
      if (to <= span.from) continue;
      const [left, rest] = splitRuns(runs, span.from);
      void left;
      const [middle] = splitRuns(rest, to - span.from);
      for (const run of middle) {
        any = true;
        if (!run[mark]) all = false;
      }
    }
    result[mark] = any && all;
  }
  return result;
}

/**
 * Toggles `mark` at the current selection. Returns true when the document
 * text/DOM changed (false for a collapsed pending-mark toggle or no selection).
 */
export function applyMark(editor, mark) {
  if (!MARKS.includes(mark)) return false;
  const info = getSelectionInfo(editor);
  if (!info) return false;

  if (info.collapsed) {
    const pending = getPending(editor) || {};
    const runs = readRuns(info.start.paragraph);
    const base = runs.length ? markAt(runs, info.start.charOffset) : {};
    const current = typeof pending[mark] === 'boolean' ? pending[mark] : Boolean(base[mark]);
    const next = !current;
    const nextPending = { ...pending };
    if (next === Boolean(base[mark])) delete nextPending[mark];
    else nextPending[mark] = next;
    if (Object.keys(nextPending).length === 0) clearPending(editor);
    else setPending(editor, nextPending);
    return false;
  }

  const paragraphs = getParagraphs(editor);
  const lengths = paragraphs.map((p) => plainLength(readRuns(p)));
  const absStart = serializedOffset(lengths, info.start.paragraphIndex, info.start.charOffset);
  const absEnd = serializedOffset(lengths, info.end.paragraphIndex, info.end.charOffset);
  const spans = selectionSpans(info);

  // The toggle applies when any selected character is unmarked.
  let allMarked = true;
  let anyChar = false;
  for (const span of spans) {
    const p = paragraphs[span.index];
    if (!p) continue;
    const runs = readRuns(p);
    const to = span.to == null ? plainLength(runs) : span.to;
    if (to <= span.from) continue;
    const [, rest] = splitRuns(runs, span.from);
    const [middle] = splitRuns(rest, to - span.from);
    for (const run of middle) {
      anyChar = true;
      if (!run[mark]) allMarked = false;
    }
  }
  if (!anyChar) return false;
  const target = !allMarked;

  let changed = false;
  for (const span of spans) {
    const p = paragraphs[span.index];
    if (!p) continue;
    const runs = readRuns(p);
    const to = span.to == null ? plainLength(runs) : span.to;
    if (to <= span.from) continue;
    const next = applyRangeValue(runs, span.from, to, mark, target);
    if (!runsEqual(next, runs)) {
      renderParagraph(p, next);
      changed = true;
    }
  }
  clearPending(editor);
  if (changed) setSelectionRange(editor, absStart, absEnd);
  return changed;
}
