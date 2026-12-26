/**
 * text-edit.js -- inserts literal plain text over the current selection while
 * preserving inline run marks. Multi-line text becomes paragraph blocks.
 * Inserted text is always literal: marker characters are never parsed into
 * formatting here.
 */

import { createParagraph, getParagraphs } from './paragraphs.js';
import { readRuns, renderParagraph } from './inline-dom.js';
import { concatRuns, makeRun, markAt, plainLength, splitRuns } from './inline-model.js';
import { getSelectionInfo, setCaret } from './caret.js';

function insertedRuns(text, flags) {
  return text ? [makeRun(text, flags)] : [];
}

/**
 * Replaces the selection (clamped to the editor) with literal text. If there
 * is no selection inside the editor, text is appended to the last paragraph.
 * Returns true when the DOM was modified.
 */
export function insertPlainText(editor, rawText, options = {}) {
  const paragraphs = getParagraphs(editor);
  if (paragraphs.length === 0) return false;

  const text = String(rawText == null ? '' : rawText).replace(/\r\n?/g, '\n');
  const info = getSelectionInfo(editor);

  let start;
  let end;
  if (info) {
    start = info.start;
    end = info.end;
  } else {
    const last = paragraphs[paragraphs.length - 1];
    const length = plainLength(readRuns(last));
    start = end = { paragraph: last, paragraphIndex: paragraphs.length - 1, charOffset: length };
  }

  const startRuns = readRuns(start.paragraph);
  const endRuns = start.paragraph === end.paragraph ? startRuns : readRuns(end.paragraph);
  const startLeft = splitRuns(startRuns, start.charOffset)[0];
  const endRight = splitRuns(endRuns, end.charOffset)[1];
  const flags = options.flags || markAt(startRuns, start.charOffset);

  if (start.paragraph !== end.paragraph) {
    const all = getParagraphs(editor);
    const from = all.indexOf(start.paragraph);
    const to = all.indexOf(end.paragraph);
    for (let i = to; i > from; i -= 1) all[i].remove();
  }

  const lines = text.split('\n');
  let caretParagraph = start.paragraph;
  let caretOffset;

  if (lines.length === 1) {
    const merged = concatRuns(
      concatRuns(startLeft, insertedRuns(lines[0], flags)),
      endRight,
    );
    renderParagraph(start.paragraph, merged);
    caretOffset = plainLength(startLeft) + lines[0].length;
  } else {
    renderParagraph(start.paragraph, concatRuns(startLeft, insertedRuns(lines[0], flags)));
    let anchor = start.paragraph;
    for (let i = 1; i < lines.length; i += 1) {
      const isLast = i === lines.length - 1;
      const runs = concatRuns(
        insertedRuns(lines[i], flags),
        isLast ? endRight : [],
      );
      const p = createParagraph('');
      renderParagraph(p, runs);
      anchor.after(p);
      anchor = p;
      caretParagraph = p;
      caretOffset = lines[i].length;
    }
  }

  setCaret(editor, caretParagraph, caretOffset);
  return true;
}
