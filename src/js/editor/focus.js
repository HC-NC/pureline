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
import { ACTIVE_ATTRIBUTE, getParagraphs } from './paragraphs.js';
import { getCaretInfo, ownerParagraph } from './caret.js';

export function attachFocus(article) {
  let active = null;
  let frame = 0;

  function mark(p) {
    if (p === active) return;
    if (active) active.removeAttribute(ACTIVE_ATTRIBUTE);
    active = p && p.parentElement === article && p.tagName === 'P' ? p : null;
    if (active) active.setAttribute(ACTIVE_ATTRIBUTE, 'true');
  }

  /** Deterministically resolves the paragraph that should be active. */
  function resolveActive() {
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && sel.anchorNode && article.contains(sel.anchorNode)) {
      const p = ownerParagraph(article, sel.anchorNode);
      if (p) return p;
    }
    // Focus left the editor: keep the last active paragraph if it still exists.
    if (active && active.isConnected && active.parentElement === article) return active;
    const caret = getCaretInfo(article);
    if (caret && caret.paragraph && caret.paragraph.parentElement === article) return caret.paragraph;
    return getParagraphs(article)[0] || null;
  }

  function sync() {
    frame = 0;
    mark(resolveActive());
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(sync);
  }

  function reset() {
    mark(resolveActive());
  }

  const offs = [
    () => document.removeEventListener('selectionchange', schedule),
    emitter.on('editor:change', schedule),
    emitter.on('editor:load', () => {
      mark(null);
      reset();
    }),
  ];

  document.addEventListener('selectionchange', schedule);
  article.addEventListener('focusin', schedule);
  article.addEventListener('input', schedule);
  reset();

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    article.removeEventListener('focusin', schedule);
    article.removeEventListener('input', schedule);
    for (const off of offs) off();
    if (active) active.removeAttribute(ACTIVE_ATTRIBUTE);
    active = null;
  };
}
