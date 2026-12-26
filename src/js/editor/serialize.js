/**
 * serialize.js -- the canonical serialized-text <-> DOM conversion.
 * The serialized string (hidden markdown markers in plain .txt) is the
 * document of record for saving and storage.
 */

import { createParagraph, getParagraphs } from './paragraphs.js';
import { parseLine, serializeLine } from './inline-model.js';
import { readRuns, renderParagraph } from './inline-dom.js';

/** DOM -> serialized text. Paragraphs are joined with a single "\n". */
export function editorToText(editor) {
  const paragraphs = getParagraphs(editor);
  if (paragraphs.length === 0) return '';
  return paragraphs
    .map((p) => serializeLine(readRuns(p)).replace(/\r\n?/g, '\n'))
    .join('\n');
}

/** Serialized text -> clean DOM paragraphs, replacing everything in the editor. */
export function setEditorText(editor, text) {
  const normalized = String(text == null ? '' : text).replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const fragment = document.createDocumentFragment();
  for (const line of lines) {
    const runs = parseLine(line);
    const p = createParagraph('');
    renderParagraph(p, runs);
    fragment.appendChild(p);
  }
  editor.textContent = '';
  editor.appendChild(fragment);
  return editor;
}
