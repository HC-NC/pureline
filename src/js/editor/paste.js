/**
 * paste.js — plain-text-only paste and drop. Rich clipboard payloads never
 * reach the DOM: only text/plain is read and sanitized, then inserted through
 * the paragraph-aware plain-text primitive.
 */

import { insertPlainText } from './text-edit.js';

// Control characters other than \t and \n, plus zero-width formatting marks.
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;
const INVISIBLE_RE = /[\u200B-\u200D\u2060\uFEFF]/g;

/** Normalises clipboard text to LF newlines, plain spaces, no control/invisible marks. */
export function sanitizePlainText(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return '';
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u00a0/g, ' ')
    .replace(CONTROL_RE, '')
    .replace(INVISIBLE_RE, '');
}

function readTransferText(transfer) {
  if (!transfer || typeof transfer.getData !== 'function') return '';
  try {
    return sanitizePlainText(transfer.getData('text/plain') || '');
  } catch (err) {
    return '';
  }
}

/** Attaches paste/drop handlers to the editor. Returns a cleanup function. */
export function attachPaste(editor, { onChange }) {
  const onPaste = (event) => {
    const data = event.clipboardData || window.clipboardData;
    if (!data) return;
    event.preventDefault();
    const text = readTransferText(data);
    if (!text) return;
    if (insertPlainText(editor, text)) onChange({ source: 'paste' });
  };

  const onDrop = (event) => {
    event.preventDefault();
    const text = readTransferText(event.dataTransfer);
    if (!text) return;
    if (insertPlainText(editor, text)) onChange({ source: 'drop' });
  };

  editor.addEventListener('paste', onPaste);
  editor.addEventListener('drop', onDrop);
  return () => {
    editor.removeEventListener('paste', onPaste);
    editor.removeEventListener('drop', onDrop);
  };
}
