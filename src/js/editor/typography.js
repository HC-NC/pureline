/**
 * typography.js — pure smart-typography insert rules. No DOM access.
 * Operates on logical paragraph text so callers can replace the paragraph
 * atomically and keep the <p> text-only invariant.
 */

const OPENING_CONTEXT = /[\s([{«—–]$/;

function clampOffset(value, length, fallback) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(length, Math.max(0, Math.trunc(value)));
}

/**
 * Applies a smart-typography rule for a single insertText operation.
 * Returns { text, caretOffset } when a rule fires, or null to let the browser
 * perform the insertion unchanged.
 */
export function applyTypographicInsert({ paragraphText, start, end, data, smart = true }) {
  if (!smart) return null;
  if (typeof data !== 'string' || data.length !== 1) return null;
  if (data !== '-' && data !== '.' && data !== '"') return null;

  const text = String(paragraphText == null ? '' : paragraphText);
  const from = clampOffset(start, text.length, text.length);
  const to = clampOffset(end, text.length, from);
  const before = text.slice(0, from);
  const after = text.slice(to);
  const collapsed = from === to;

  if (data === '-') {
    if (!collapsed || !before.endsWith('-')) return null;
    const nextBefore = `${before.slice(0, -1)}—`;
    return { text: nextBefore + after, caretOffset: nextBefore.length };
  }

  if (data === '.') {
    if (!collapsed || !before.endsWith('..')) return null;
    const nextBefore = `${before.slice(0, -2)}…`;
    return { text: nextBefore + after, caretOffset: nextBefore.length };
  }

  // Straight double quote -> contextual guillemets. The decision is based on
  // the text immediately before the insertion point (or selection start).
  const opening = before.length === 0 || OPENING_CONTEXT.test(before);
  const quote = opening ? '«' : '»';
  const nextText = before + quote + after;
  return { text: nextText, caretOffset: before.length + 1 };
}
