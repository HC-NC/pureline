/**
 * highlights.js -- CSS Custom Highlight API search highlights. Falls back
 * gracefully (returns false) when the engine lacks CSS.highlights.
 */

import { rangeForOffsets } from '../editor/caret.js';

export const SEARCH_HIGHLIGHT = 'pureline-search';
export const ACTIVE_HIGHLIGHT = 'pureline-search-active';

export function highlightsSupported() {
  return typeof CSS !== 'undefined'
    && CSS !== null
    && 'highlights' in CSS
    && typeof Highlight === 'function'
    && typeof Range === 'function';
}

/** Paints all matches, with the active one in a separate highlight layer. */
export function paintMatchHighlights(article, matches, activeIndex) {
  if (!highlightsSupported()) return false;
  try {
    const rest = new Highlight();
    const active = new Highlight();
    const list = Array.isArray(matches) ? matches : [];
    for (let i = 0; i < list.length; i += 1) {
      const match = list[i];
      const range = rangeForOffsets(article, match.start, match.end);
      if (!range) continue;
      if (i === activeIndex) active.add(range);
      else rest.add(range);
    }
    CSS.highlights.set(SEARCH_HIGHLIGHT, rest);
    CSS.highlights.set(ACTIVE_HIGHLIGHT, active);
    return true;
  } catch (err) {
    return false;
  }
}

export function clearMatchHighlights() {
  if (!highlightsSupported()) return false;
  try {
    CSS.highlights.delete(SEARCH_HIGHLIGHT);
    CSS.highlights.delete(ACTIVE_HIGHLIGHT);
    return true;
  } catch (err) {
    return false;
  }
}

/** Bounding rect of a match range for scroll-into-view, or null. */
export function matchRect(article, match) {
  if (!match) return null;
  const range = rangeForOffsets(article, match.start, match.end);
  if (!range) return null;
  const rect = range.getBoundingClientRect();
  return rect && rect.height > 0 ? rect : null;
}
