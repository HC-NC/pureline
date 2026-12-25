/**
 * text-edit.js — inserts logical plain text over the current selection.
 * Multi-line text becomes paragraph blocks; everything is built with DOM
 * nodes (never innerHTML) and the caret is restored at the logical end of the
 * inserted text.
 */

import { createParagraph, getParagraphs, paragraphText, setParagraphText } from './paragraphs.js';
import { getSelectionInfo, setCaret } from './caret.js';

/**
 * Replaces the selection (clamped to the editor) with plain text. If there is
 * no selection inside the editor, text is appended to the last paragraph.
 * Returns true when the DOM was modified.
 */
export function insertPlainText(editor, rawText) {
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
    start = end = { paragraph: last, charOffset: paragraphText(last).length };
  }

  const before = paragraphText(start.paragraph).slice(0, start.charOffset);
  const after = paragraphText(end.paragraph).slice(end.charOffset);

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
    setParagraphText(start.paragraph, before + lines[0] + after);
    caretOffset = before.length + lines[0].length;
  } else {
    setParagraphText(start.paragraph, before + lines[0]);
    let anchor = start.paragraph;
    for (let i = 1; i < lines.length; i += 1) {
      const isLast = i === lines.length - 1;
      const p = createParagraph(isLast ? lines[i] + after : lines[i]);
      anchor.after(p);
      anchor = p;
      caretParagraph = p;
      caretOffset = lines[i].length;
    }
  }

  setCaret(editor, caretParagraph, caretOffset);
  return true;
}
