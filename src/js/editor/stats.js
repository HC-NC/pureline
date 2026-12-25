/**
 * stats.js — pure document metrics for the status bar. No DOM access.
 *
 *   words       whitespace-separated tokens
 *   chars       all characters except newlines
 *   paragraphs  non-empty lines (the editor serialises blocks as "\n")
 *   minutes     reading time at ~200 wpm (0 for an empty document)
 */

const WORDS_PER_MINUTE = 200;

export function computeStats(text) {
  const source = String(text == null ? '' : text);
  const trimmed = source.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const chars = source.replace(/\n/g, '').length;
  const paragraphs = source.split('\n').filter((line) => line.trim().length > 0).length;
  const minutes = words === 0 ? 0 : Math.max(1, Math.round(words / WORDS_PER_MINUTE));
  return { words, chars, paragraphs, minutes };
}

export function formatStats(stats) {
  const s = stats || { words: 0, chars: 0, paragraphs: 0, minutes: 0 };
  const parts = [`${s.words} words`, `${s.chars} chars`, `${s.paragraphs} \u00b6`];
  if (s.words > 0) parts.push(`${s.minutes} min`);
  return parts.join(' \u00b7 ');
}
