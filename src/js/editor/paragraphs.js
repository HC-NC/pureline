/**
 * paragraphs.js — owns the DOM invariants of the editor:
 *
 *   <article> direct children are only <p> elements.
 *   Each <p> is either a single text node (non-empty text) or a single <br>
 *   (empty paragraph, so the browser still has a caret line box).
 *   Paragraph text never contains structural newlines; breaks are <p> siblings.
 */

import { readRuns, renderParagraph } from './inline-dom.js';

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

/** UI-only marker for the active focus paragraph. */
export const ACTIVE_ATTRIBUTE = 'data-active';

/**
 * Attributes that may live on a paragraph without being considered DOM drift.
 * The editor model is plain text; only the focus-mode marker is permitted.
 */
export function isAllowedParagraphAttribute(name) {
  return name === ACTIVE_ATTRIBUTE;
}

/** Extracts a paragraph's logical text: NBSP -> space, placeholder <br> ignored. */
export function paragraphText(p) {
  let out = '';
  for (const node of p.childNodes) {
    if (node.nodeType === TEXT_NODE) out += node.data;
    else if (node.nodeType === ELEMENT_NODE && node.tagName !== 'BR') out += node.textContent || '';
  }
  return out.replace(/\u00a0/g, ' ');
}

/**
 * Computes the smallest single CharacterData edit turning `prev` into `next`
 * (common prefix/suffix kept). Returns null when the text is unchanged.
 * Exported for tests: keeping this minimal is what lets iOS retain its
 * autocapitalisation/autocorrect context during smart typography edits.
 */
export function diffTextEdit(prev, next) {
  const before = String(prev == null ? '' : prev);
  const after = String(next == null ? '' : next);
  if (before === after) return null;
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
    start,
    removeCount: beforeEnd - start,
    insert: after.slice(start, afterEnd),
  };
}

/**
 * Applies a text change to an existing text node in place when possible, so
 * the node (and the WebView's keyboard context around it) is never replaced.
 * Returns true when the node was modified.
 */
function updateTextNode(node, next) {
  const edit = diffTextEdit(node.data, next);
  if (!edit) return false;
  if (typeof node.replaceData === 'function') {
    node.replaceData(edit.start, edit.removeCount, edit.insert);
  } else {
    node.data = next;
  }
  return true;
}

function isBr(node) {
  return Boolean(node) && node.nodeType === ELEMENT_NODE && node.tagName === 'BR';
}

function onlyTextNodes(p) {
  let seen = false;
  for (const node of p.childNodes) {
    if (node.nodeType !== TEXT_NODE) return false;
    seen = true;
  }
  return seen;
}

/**
 * Writes `value` into a single existing text node if the paragraph already has
 * only text children (merging any split text nodes into the first one in
 * place); otherwise rebuilds the paragraph content from scratch.
 */
function writeParagraphText(p, value) {
  if (p.childNodes.length === 1 && p.firstChild.nodeType === TEXT_NODE) {
    updateTextNode(p.firstChild, value);
    return;
  }
  if (onlyTextNodes(p)) {
    const first = p.firstChild;
    updateTextNode(first, value);
    let node = first.nextSibling;
    while (node) {
      const next = node.nextSibling;
      p.removeChild(node);
      node = next;
    }
    return;
  }
  p.textContent = '';
  p.appendChild(document.createTextNode(value));
}

/** Replaces a paragraph's contents with plain text (or a <br> placeholder when empty). */
export function setParagraphText(p, text) {
  const value = text == null ? '' : String(text);
  if (value === '') {
    if (p.childNodes.length === 1 && isBr(p.firstChild)) return;
    p.textContent = '';
    p.appendChild(document.createElement('br'));
    return;
  }
  if (p.childNodes.length === 1 && p.firstChild.nodeType === TEXT_NODE && p.firstChild.data === value) return;
  writeParagraphText(p, value);
}

/** Creates a clean <p> with the given plain text. */
export function createParagraph(text = '') {
  const p = document.createElement('p');
  setParagraphText(p, text);
  return p;
}

/** All paragraph blocks belonging directly to the editor, in document order. */
export function getParagraphs(editor) {
  const out = [];
  for (const child of editor.children) {
    if (child.tagName === 'P') out.push(child);
  }
  return out;
}

export function isEmptyParagraph(p) {
  return paragraphText(p) === '';
}

/**
 * Canonicalises one paragraph: empty -> single <br>; plain text stays a single
 * text node; inline runs are re-rendered with canonical semantic tags.
 */
export function sanitizeParagraph(p) {
  const only = p.childNodes.length === 1 ? p.firstChild : null;
  if (only && only.nodeType === TEXT_NODE) {
    const text = only.data.replace(/\u00a0/g, ' ');
    if (text === '') {
      p.textContent = '';
      p.appendChild(document.createElement('br'));
    } else {
      updateTextNode(only, text);
    }
  } else if (onlyTextNodes(p)) {
    const text = paragraphText(p);
    if (text === '') {
      p.textContent = '';
      p.appendChild(document.createElement('br'));
    } else {
      writeParagraphText(p, text);
    }
  } else {
    renderParagraph(p, readRuns(p));
  }
  for (const attr of Array.from(p.attributes)) {
    if (!isAllowedParagraphAttribute(attr.name)) p.removeAttribute(attr.name);
  }
  return p;
}

/**
 * Repairs the whole editor into invariant shape. This rebuilds paragraphs from
 * logical text, so callers should save/restore the caret around it.
 */
export function normalizeEditor(editor) {
  for (const node of Array.from(editor.childNodes)) {
    if (node.nodeType === ELEMENT_NODE && node.tagName === 'P') {
      sanitizeParagraph(node);
      continue;
    }
    if (node.nodeType === TEXT_NODE && node.data === '') {
      node.remove();
      continue;
    }
    const p = createParagraph(node.textContent || '');
    node.replaceWith(p);
  }
  if (getParagraphs(editor).length === 0) {
    editor.appendChild(createParagraph(''));
  }
  return editor;
}
