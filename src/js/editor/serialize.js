/**
 * serialize.js — the canonical plain-text <-> DOM conversion.
 * The serialized string is the document of record for saving and storage.
 */

import { createParagraph, getParagraphs, paragraphText } from './paragraphs.js';

/** DOM -> plain text. Paragraphs are joined with a single "\n". */
export function editorToText(editor) {
  const paragraphs = getParagraphs(editor);
  if (paragraphs.length === 0) return '';
  return paragraphs
    .map((p) => paragraphText(p).replace(/\r\n?/g, '\n'))
    .join('\n');
}

/** Plain text -> clean DOM paragraphs, replacing everything in the editor. */
export function setEditorText(editor, text) {
  const normalized = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const fragment = document.createDocumentFragment();
  for (const line of lines) fragment.appendChild(createParagraph(line));
  editor.textContent = '';
  editor.appendChild(fragment);
  return editor;
}
