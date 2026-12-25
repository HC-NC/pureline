/**
 * paragraphs.js — owns the DOM invariants of the editor:
 *
 *   <article> direct children are only <p> elements.
 *   Each <p> is either a single text node (non-empty text) or a single <br>
 *   (empty paragraph, so the browser still has a caret line box).
 *   Paragraph text never contains structural newlines; breaks are <p> siblings.
 */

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

/** Replaces a paragraph's contents with plain text (or a <br> placeholder when empty). */
export function setParagraphText(p, text) {
  const value = text == null ? '' : String(text);
  if (value === '') {
    if (p.childNodes.length === 1 && p.firstChild.nodeName === 'BR') return;
    p.textContent = '';
    p.appendChild(document.createElement('br'));
    return;
  }
  if (p.childNodes.length === 1 && p.firstChild.nodeType === TEXT_NODE && p.firstChild.data === value) return;
  p.textContent = value;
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

/** Collapses one paragraph back to the single-text-node (or single-<br>) invariant. */
export function sanitizeParagraph(p) {
  const text = paragraphText(p);
  const only = p.childNodes.length === 1 ? p.firstChild : null;
  if (text === '') {
    if (!(only && only.nodeType === ELEMENT_NODE && only.tagName === 'BR')) {
      p.textContent = '';
      p.appendChild(document.createElement('br'));
    }
  } else if (!(only && only.nodeType === TEXT_NODE && only.data === text)) {
    p.textContent = text;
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
