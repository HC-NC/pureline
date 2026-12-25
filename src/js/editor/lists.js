/**
 * lists.js — pure detection of simple bullet/number-free list markers.
 * Supported markers: "• " and "- " with optional leading indentation.
 * Tabs in the leading whitespace are normalised to two spaces.
 */

const LIST_RE = /^([ ]*)([•-]) /;

export function listContinuation(paragraphText) {
  const text = String(paragraphText == null ? '' : paragraphText).replace(/\t/g, '  ');
  const match = LIST_RE.exec(text);
  if (!match) return null;
  const prefix = match[0];
  const content = text.slice(prefix.length);
  return {
    prefix,
    indent: match[1],
    marker: match[2],
    content,
    isMarkerOnly: content.trim().length === 0,
  };
}
