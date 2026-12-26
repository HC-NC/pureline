/**
 * session-stats.js — pure tracking of writing gains for the current session:
 * word delta against the baseline captured when a document loads (or resets),
 * and active writing time. Time between edits counts only when consecutive
 * edits are at most IDLE_GAP_MS apart (long pauses are not writing time).
 */

import { computeStats } from './stats.js';

export const IDLE_GAP_MS = 60 * 1000;

function countWords(text) {
  return computeStats(text).words;
}

/**
 * @param {{ idleGapMs?: number, now?: () => number }} [options]
 */
export function createSessionTracker({ idleGapMs = IDLE_GAP_MS, now = () => Date.now() } = {}) {
  let baselineWords = 0;
  let lastInputAt = null;
  let activeMs = 0;

  return {
    /** Clears the baseline and active time for a freshly loaded document. */
    reset(text = '') {
      baselineWords = countWords(text);
      lastInputAt = null;
      activeMs = 0;
    },

    /** Records an edit at the current time; gaps beyond idleGapMs are ignored. */
    noteInput() {
      const at = now();
      if (lastInputAt != null) {
        const gap = at - lastInputAt;
        if (gap > 0 && gap <= idleGapMs) activeMs += gap;
      }
      lastInputAt = at;
    },

    snapshot(text = '') {
      return {
        wordsDelta: countWords(text) - baselineWords,
        activeMs,
      };
    },
  };
}

/** Compact duration for the status bar: 42s, 3m, 1h 12m. */
export function formatActiveTime(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m`;
}

/** "+12 words · 3m" / "-4 words · 0s" / "0 words · 12s". */
export function formatSessionStats({ wordsDelta = 0, activeMs = 0 } = {}) {
  const delta = Number(wordsDelta) || 0;
  const words = delta > 0 ? `+${delta} words` : `${delta} words`;
  return `${words} \u00b7 ${formatActiveTime(activeMs)}`;
}
