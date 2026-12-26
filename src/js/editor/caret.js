/**
 * caret.js — maps between DOM Selection points and the logical model
 * ({ paragraphIndex, charOffset }) and restores carets without re-rendering
 * paragraph text.
 */

import { getParagraphs, paragraphText } from './paragraphs.js';

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/** Nearest direct-child paragraph of editor for a DOM node (or null). */
export function ownerParagraph(editor, node) {
  let el = node;
  if (el && el.nodeType === TEXT_NODE) el = el.parentElement;
  if (!el || !el.closest) return null;
  const p = el.closest('p');
  return p && p.parentElement === editor ? p : null;
}

/** Number of logical text characters in p before the boundary (node, offset). */
export function offsetInParagraph(p, node, offset) {
  if (node === p) {
    let total = 0;
    let index = 0;
    for (const child of p.childNodes) {
      if (index >= offset) break;
      if (child.nodeType === TEXT_NODE) total += child.data.length;
      else if (child.nodeType === ELEMENT_NODE && child.tagName !== 'BR') total += (child.textContent || '').length;
      index += 1;
    }
    return total;
  }
  const range = document.createRange();
  range.selectNodeContents(p);
  try {
    range.setEnd(node, offset);
  } catch (err) {
    return paragraphText(p).length;
  }
  const fragment = range.cloneContents();
  let total = 0;
  for (const child of fragment.childNodes) {
    if (child.nodeType === TEXT_NODE) total += child.data.length;
    else if (child.nodeType === ELEMENT_NODE && child.tagName !== 'BR') total += (child.textContent || '').length;
  }
  return total;
}

/** Converts a DOM boundary point inside editor to { paragraph, index, charOffset }. */
export function pointInfo(editor, node, offset) {
  const paragraphs = getParagraphs(editor);
  if (paragraphs.length === 0) return null;

  const p = ownerParagraph(editor, node);
  if (p) {
    const index = paragraphs.indexOf(p);
    if (index === -1) return null;
    const length = paragraphText(p).length;
    return { paragraph: p, paragraphIndex: index, charOffset: clamp(offsetInParagraph(p, node, offset), 0, length) };
  }

  if (node === editor) {
    const children = editor.childNodes;
    const before = Array.from(children).slice(0, clamp(offset, 0, children.length));
    let index = 0;
    for (const child of before) {
      if (child.nodeType === ELEMENT_NODE && child.tagName === 'P') index += 1;
    }
    if (index >= paragraphs.length) {
      const last = paragraphs[paragraphs.length - 1];
      return { paragraph: last, paragraphIndex: paragraphs.length - 1, charOffset: paragraphText(last).length };
    }
    return { paragraph: paragraphs[index], paragraphIndex: index, charOffset: 0 };
  }

  return null;
}

/** Current selection start as { paragraph, paragraphIndex, charOffset }, or null. */
export function getCaretInfo(editor) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  return pointInfo(editor, range.startContainer, range.startOffset);
}

/**
 * Current selection clamped to the editor's paragraphs.
 * Returns null when the selection is not inside the editor at all.
 */
export function getSelectionInfo(editor) {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const anchor = sel.anchorNode;
  if (!anchor || (anchor !== editor && !editor.contains(anchor))) return null;
  const range = sel.getRangeAt(0);
  const start = pointInfo(editor, range.startContainer, range.startOffset);
  const end = pointInfo(editor, range.endContainer, range.endOffset);
  if (!start || !end) return null;
  const ordered = start.paragraphIndex < end.paragraphIndex
    || (start.paragraphIndex === end.paragraphIndex && start.charOffset <= end.charOffset);
  const s = ordered ? start : end;
  const e = ordered ? end : start;
  return {
    start: s,
    end: e,
    collapsed: s.paragraphIndex === e.paragraphIndex && s.charOffset === e.charOffset,
  };
}

/** Maps a serialized text offset (paragraphs joined by "\n") to a paragraph + char offset. */
export function locateOffset(editor, offset) {
  const paragraphs = getParagraphs(editor);
  if (paragraphs.length === 0) return null;
  let remaining = Math.max(0, Math.floor(Number(offset) || 0));
  for (let i = 0; i < paragraphs.length; i += 1) {
    const length = paragraphText(paragraphs[i]).length;
    if (remaining <= length) {
      return { paragraph: paragraphs[i], paragraphIndex: i, charOffset: remaining };
    }
    remaining -= length + 1;
  }
  const lastIndex = paragraphs.length - 1;
  const last = paragraphs[lastIndex];
  return { paragraph: last, paragraphIndex: lastIndex, charOffset: paragraphText(last).length };
}

/** All descendant text nodes of p in document order (inline markup aware). */
function descendantTextNodes(p) {
  const out = [];
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === TEXT_NODE) out.push(child);
      else if (child.nodeType === ELEMENT_NODE && child.tagName !== 'BR') walk(child);
    }
  };
  walk(p);
  return out;
}

/** DOM boundary point for a logical character offset within p. */
function textPoint(p, charOffset) {
  const target = clamp(Math.floor(charOffset) || 0, 0, paragraphText(p).length);
  const nodes = descendantTextNodes(p);
  if (nodes.length === 0) return { node: p, offset: 0 };
  let remaining = target;
  for (const node of nodes) {
    if (remaining <= node.data.length) return { node, offset: remaining };
    remaining -= node.data.length;
  }
  const last = nodes[nodes.length - 1];
  return { node: last, offset: last.data.length };
}

/** Builds a DOM Range for the plain/serialized range [start, end), or null. */
export function rangeForOffsets(editor, start, end = start) {
  const from = locateOffset(editor, start);
  const to = locateOffset(editor, end);
  if (!from || !to) return null;
  const startPoint = textPoint(from.paragraph, from.charOffset);
  const endPoint = textPoint(to.paragraph, to.charOffset);
  const range = document.createRange();
  try {
    range.setStart(startPoint.node, startPoint.offset);
    range.setEnd(endPoint.node, endPoint.offset);
  } catch (err) {
    return null;
  }
  return range;
}

/**
 * Selects the serialized text range [start, end) in the editor (may span
 * paragraphs). Returns false when the editor has no paragraphs.
 */
export function setSelectionRange(editor, start, end = start) {
  const sel = window.getSelection();
  const from = locateOffset(editor, start);
  const to = locateOffset(editor, end);
  if (!sel || !from || !to) return false;
  const startPoint = textPoint(from.paragraph, from.charOffset);
  const endPoint = textPoint(to.paragraph, to.charOffset);
  const range = document.createRange();
  try {
    range.setStart(startPoint.node, startPoint.offset);
    range.setEnd(endPoint.node, endPoint.offset);
  } catch (err) {
    return false;
  }
  sel.removeAllRanges();
  sel.addRange(range);
  return true;
}

/** Places a collapsed selection in p at a logical character offset. */
export function setCaret(editor, p, offset) {
  const sel = window.getSelection();
  if (!sel || !p || !p.isConnected) return;
  const length = paragraphText(p).length;
  const target = clamp(Math.floor(offset) || 0, 0, length);
  const range = document.createRange();
  const only = p.childNodes.length === 1 ? p.firstChild : null;

  if (only && only.nodeType === ELEMENT_NODE && only.tagName === 'BR') {
    range.setStart(p, 0);
  } else {
    const nodes = descendantTextNodes(p);
    let remaining = target;
    let placed = false;
    for (const node of nodes) {
      if (remaining <= node.data.length) {
        range.setStart(node, remaining);
        placed = true;
        break;
      }
      remaining -= node.data.length;
    }
    if (!placed) {
      const last = nodes.length > 0 ? nodes[nodes.length - 1] : null;
      if (last) range.setStart(last, last.data.length);
      else range.setStart(p, 0);
    }
  }
  range.collapse(true);
  sel.removeAllRanges();
  sel.addRange(range);
  if (!editor.contains(sel.anchorNode)) {
    // Some engines normalise an empty-paragraph caret to the <br>; re-apply.
    range.setStart(p, 0);
    range.collapse(true);
    sel.removeAllRanges();
    sel.addRange(range);
  }
}

/** Logical caret snapshot { paragraphIndex, charOffset } or null. */
export function saveCaret(editor) {
  const info = getCaretInfo(editor);
  if (!info) return null;
  return { paragraphIndex: info.paragraphIndex, charOffset: info.charOffset };
}

/** Restores a caret snapshot, clamping to the current paragraph/text lengths. */
export function restoreCaret(editor, saved) {
  if (!saved) return false;
  const paragraphs = getParagraphs(editor);
  if (paragraphs.length === 0) return false;
  const index = clamp(saved.paragraphIndex, 0, paragraphs.length - 1);
  const p = paragraphs[index];
  setCaret(editor, p, clamp(saved.charOffset, 0, paragraphText(p).length));
  return true;
}
