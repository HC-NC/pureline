/**
 * inline-dom.js -- DOM <-> inline run rendering.
 *
 * Maps runs from inline-model.js to semantic inline tags (<strong>, <em>,
 * <u>, <mark class="pl-accent">) and back. renderParagraph patches text nodes
 * in place whenever the run/tag shape is unchanged, preserving node identity
 * for WebKit's keyboard context and caret.
 */

import { normalizeRuns } from './inline-model.js';

const TEXT_NODE = 3;
const ELEMENT_NODE = 1;

const FLAG_TAGS = [
  { flag: 'accent', tag: 'MARK', className: 'pl-accent' },
  { flag: 'bold', tag: 'STRONG' },
  { flag: 'italic', tag: 'EM' },
  { flag: 'underline', tag: 'U' },
];

const TAG_FLAGS = {
  STRONG: 'bold',
  B: 'bold',
  EM: 'italic',
  I: 'italic',
  U: 'underline',
  MARK: 'accent',
};

export function isInlineTag(node) {
  return Boolean(node) && node.nodeType === ELEMENT_NODE
    && (node.tagName === 'STRONG' || node.tagName === 'EM' || node.tagName === 'U' || node.tagName === 'MARK');
}

function isCanonicalElement(el) {
  if (!isInlineTag(el)) return false;
  for (const attr of Array.from(el.attributes)) {
    if (el.tagName === 'MARK' && attr.name === 'class' && attr.value === 'pl-accent') continue;
    return false;
  }
  for (const child of el.childNodes) {
    if (child.nodeType === ELEMENT_NODE && !isCanonicalElement(child)) return false;
  }
  return true;
}

function isCanonicalDom(p) {
  for (const child of p.childNodes) {
    if (child.nodeType === TEXT_NODE) continue;
    if (child.nodeType === ELEMENT_NODE && (child.tagName === 'BR' || isCanonicalElement(child))) continue;
    return false;
  }
  return true;
}

function flagsFromAncestors(stack) {
  const flags = { bold: false, italic: false, underline: false, accent: false };
  for (const name of stack) {
    const flag = TAG_FLAGS[name];
    if (flag) flags[flag] = true;
  }
  return flags;
}

function walkTextNodes(p, flags, out) {
  for (const child of p.childNodes) {
    if (child.nodeType === TEXT_NODE) {
      if (child.data.length > 0) out.push({ node: child, flags: { ...flags }, text: child.data.replace(/\u00a0/g, ' ') });
      continue;
    }
    if (child.nodeType !== ELEMENT_NODE) continue;
    if (child.tagName === 'BR') continue;
    const flag = TAG_FLAGS[child.tagName];
    const next = flag ? { ...flags, [flag]: true } : flags;
    walkTextNodes(child, next, out);
  }
}

/** Reads a paragraph into canonical runs (unknown wrappers are flattened). */
export function readRuns(p) {
  const slots = [];
  walkTextNodes(p, { bold: false, italic: false, underline: false, accent: false }, slots);
  return normalizeRuns(slots.map((slot) => ({ text: slot.text, ...slot.flags })));
}

function sameFlags(a, b) {
  return Boolean(a.bold) === Boolean(b.bold)
    && Boolean(a.italic) === Boolean(b.italic)
    && Boolean(a.underline) === Boolean(b.underline)
    && Boolean(a.accent) === Boolean(b.accent);
}

function diffData(prev, next) {
  if (prev === next) return null;
  let start = 0;
  const max = Math.min(prev.length, next.length);
  while (start < max && prev.charCodeAt(start) === next.charCodeAt(start)) start += 1;
  let beforeEnd = prev.length;
  let afterEnd = next.length;
  while (
    beforeEnd > start
    && afterEnd > start
    && prev.charCodeAt(beforeEnd - 1) === next.charCodeAt(afterEnd - 1)
  ) {
    beforeEnd -= 1;
    afterEnd -= 1;
  }
  return { start, removeCount: beforeEnd - start, insert: next.slice(start, afterEnd) };
}

function updateTextNode(node, next) {
  const edit = diffData(node.data, next);
  if (!edit) return false;
  if (typeof node.replaceData === 'function') node.replaceData(edit.start, edit.removeCount, edit.insert);
  else node.data = next;
  return true;
}

function createTextNode(text) {
  return document.createTextNode(text);
}

function createRunElement(text, flags) {
  let inner = createTextNode(text);
  for (let i = FLAG_TAGS.length - 1; i >= 0; i -= 1) {
    const { flag, tag, className } = FLAG_TAGS[i];
    if (!flags[flag]) continue;
    const el = document.createElement(tag.toLowerCase());
    if (className) el.className = className;
    el.appendChild(inner);
    inner = el;
  }
  return inner;
}

/** Canonical DOM node for a run (unmarked runs become a bare text node). */
export function createRunNode(run) {
  return createRunElement(run.text, run);
}

/**
 * Renders runs into a paragraph, patching text nodes in place when the
 * tag/run shape matches so caret and keyboard context survive edits.
 */
export function renderParagraph(p, runs) {
  const list = normalizeRuns(runs);
  if (list.length === 0) {
    const only = p.childNodes.length === 1 ? p.firstChild : null;
    if (only && only.nodeType === ELEMENT_NODE && only.tagName === 'BR') return p;
    p.textContent = '';
    p.appendChild(document.createElement('br'));
    return p;
  }

  if (isCanonicalDom(p)) {
    const slots = [];
    walkTextNodes(p, { bold: false, italic: false, underline: false, accent: false }, slots);
    if (slots.length === list.length && slots.every((slot, i) => sameFlags(slot.flags, list[i]))) {
      for (let i = 0; i < list.length; i += 1) updateTextNode(slots[i].node, list[i].text);
      return p;
    }
  }

  const fragment = document.createDocumentFragment();
  for (const run of list) fragment.appendChild(createRunNode(run));
  p.textContent = '';
  p.appendChild(fragment);
  return p;
}
