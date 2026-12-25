/**
 * focus.js — tracks the paragraph containing the caret and keeps a single
 * `.is-active` class on it for focus mode. Works for both the caret paragraph
 * and any selection inside a paragraph; keeps the last active paragraph when
 * focus leaves the editor (so opening the HUD never dims the whole page).
 *
 * focusUnit is reserved as 'paragraph' | 'sentence' | 'off'. v1 implements
 * paragraph focus; 'sentence' is accepted in config but behaves like
 * 'paragraph' until a CSS Custom Highlight based implementation is added.
 */

import { emitter } from '../core/emitter.js';
import { getParagraphs } from './paragraphs.js';
import { getCaretInfo, ownerParagraph } from './caret.js';

export function attachFocus(article) {
  let active = null;
  let frame = 0;

  function mark(p) {
    if (p === active) return;
    if (active) active.classList.remove('is-active');
    active = p && p.parentElement === article && p.tagName === 'P' ? p : null;
    if (active) active.classList.add('is-active');
  }

  function sync() {
    frame = 0;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && sel.anchorNode && article.contains(sel.anchorNode)) {
      const p = ownerParagraph(article, sel.anchorNode);
      if (p) mark(p);
    }
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(sync);
  }

  function reset() {
    const caret = getCaretInfo(article);
    const paragraphs = getParagraphs(article);
    mark(caret && caret.paragraph ? caret.paragraph : paragraphs[0] || null);
  }

  const offs = [
    () => document.removeEventListener('selectionchange', schedule),
    emitter.on('editor:change', () => {
      // Structural edits may replace/merge the active paragraph; if so, move
      // the class to the paragraph now holding the caret. Otherwise leave it
      // untouched (no class churn on ordinary typing).
      if (active && (!active.isConnected || active.parentElement !== article)) {
        const caret = getCaretInfo(article);
        mark(caret && caret.paragraph ? caret.paragraph : getParagraphs(article)[0] || null);
      }
      schedule();
    }),
    emitter.on('editor:load', () => {
      mark(null);
      reset();
    }),
  ];

  document.addEventListener('selectionchange', schedule);
  article.addEventListener('focusin', schedule);
  reset();

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    article.removeEventListener('focusin', schedule);
    for (const off of offs) off();
    if (active) active.classList.remove('is-active');
    active = null;
  };
}
