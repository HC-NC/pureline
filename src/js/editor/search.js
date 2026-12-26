/**
 * search.js — pure find & replace helpers over the serialized plain text
 * (paragraphs joined with "\n"). No DOM access.
 */

function escapeRegExp(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Literal, non-overlapping matches with optional case sensitivity. */
export function findMatches(text, query, { caseSensitive = false } = {}) {
  const source = String(text == null ? '' : text);
  const needle = String(query == null ? '' : query);
  if (!needle || !source) return [];
  const pattern = new RegExp(escapeRegExp(needle), caseSensitive ? 'g' : 'gi');
  const matches = [];
  let match;
  while ((match = pattern.exec(source)) !== null) {
    if (match[0].length === 0) {
      pattern.lastIndex += 1;
      continue;
    }
    matches.push({ start: match.index, end: match.index + match[0].length });
  }
  return matches;
}

/** First match whose end lies past the offset, wrapping to the top on miss. */
export function matchIndexAtOrAfter(matches, offset) {
  if (!Array.isArray(matches) || matches.length === 0) return -1;
  const position = Math.max(0, Number(offset) || 0);
  for (let i = 0; i < matches.length; i += 1) {
    if (matches[i].end > position) return i;
  }
  return 0;
}

/** Next (direction 1) or previous (direction -1) match index, wrapping. */
export function stepMatch(matches, index, direction = 1) {
  if (!Array.isArray(matches) || matches.length === 0) return -1;
  const count = matches.length;
  const dir = direction < 0 ? -1 : 1;
  const current = Number.isFinite(index) && index >= 0 ? Math.floor(index) % count : (dir > 0 ? -1 : 0);
  let next = (current + dir) % count;
  if (next < 0) next += count;
  return next;
}

/** Literal replacement across every match; returns the new text and count. */
export function replaceAllMatches(text, query, replacement, options = {}) {
  const source = String(text == null ? '' : text);
  const insert = String(replacement == null ? '' : replacement);
  const matches = findMatches(source, query, options);
  if (matches.length === 0) return { text: source, count: 0 };
  let out = '';
  let cursor = 0;
  for (const match of matches) {
    out += source.slice(cursor, match.start) + insert;
    cursor = match.end;
  }
  out += source.slice(cursor);
  return { text: out, count: matches.length };
}

/** Maps (paragraphIndex, charOffset) to a serialized text offset. */
export function serializedOffset(paragraphLengths, paragraphIndex, charOffset) {
  if (!Array.isArray(paragraphLengths) || paragraphLengths.length === 0) return 0;
  const index = Math.min(Math.max(Math.floor(paragraphIndex) || 0, 0), paragraphLengths.length - 1);
  let offset = 0;
  for (let i = 0; i < index; i += 1) offset += paragraphLengths[i] + 1;
  return offset + Math.max(0, Math.floor(charOffset) || 0);
}

/** Maps a serialized text offset to { paragraphIndex, charOffset }. */
export function locateTextOffset(text, offset) {
  const source = String(text == null ? '' : text);
  const target = Math.min(Math.max(Math.floor(Number(offset) || 0), 0), source.length);
  const lines = source.split('\n');
  let remaining = target;
  for (let i = 0; i < lines.length; i += 1) {
    if (remaining <= lines[i].length) return { paragraphIndex: i, charOffset: remaining };
    remaining -= lines[i].length + 1;
  }
  const last = lines.length - 1;
  return { paragraphIndex: last, charOffset: lines[last].length };
}
