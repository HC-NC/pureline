/**
 * focus.js — tracks the paragraph containing the caret and keeps a single
 * `data-active` marker on it for focus mode. Works for both the caret paragraph
 * and any selection inside a paragraph; keeps the last active paragraph when
 * focus leaves the editor (so opening a drawer never dims the whole page).
 * Manual scrolling temporarily lifts dimming (data-scrolling) so the user can
 * read freely; typing, tapping, or moving the caret restores it.
 *
 * focusUnit is reserved as 'paragraph' | 'sentence' | 'off'. v1 implements
 * paragraph focus; 'sentence' is accepted in config but behaves like
 * 'paragraph' until a CSS Custom Highlight based implementation is added.
 */

import { emitter } from '../core/emitter.js';
import { ACTIVE_ATTRIBUTE, getParagraphs } from './paragraphs.js';
import { getCaretInfo, ownerParagraph } from './caret.js';

const MODIFIER_KEYS = new Set(['Shift', 'Control', 'Alt', 'Meta', 'CapsLock', 'AltGraph']);

export function attachFocus(article) {
  let active = null;
  let frame = 0;
  let scrolling = false;
  const scroller = article.closest('.scroller');

  function setScrolling(on) {
    if (on === scrolling) return;
    scrolling = on;
    if (on) article.dataset.scrolling = 'true';
    else article.removeAttribute('data-scrolling');
  }

  function restoreDimming() {
    setScrolling(false);
  }

  function selectionInEditor() {
    const sel = window.getSelection();
    return Boolean(sel && sel.rangeCount > 0 && sel.anchorNode && article.contains(sel.anchorNode));
  }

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
    () => document.removeEventListener('selectionchange', onSelectionChange),
    emitter.on('editor:change', () => {
      restoreDimming();
      schedule();
    }),
    emitter.on('editor:load', () => {
      restoreDimming();
      mark(null);
      reset();
    }),
  ];

  function onSelectionChange() {
    if (selectionInEditor()) restoreDimming();
    schedule();
  }

  function onInput() {
    restoreDimming();
    schedule();
  }

  const onWheel = () => setScrolling(true);
  const onTouchMove = () => setScrolling(true);

  const onKeyDown = (event) => {
    if (MODIFIER_KEYS.has(event.key)) return;
    restoreDimming();
  };

  document.addEventListener('selectionchange', onSelectionChange);
  article.addEventListener('focusin', schedule);
  article.addEventListener('input', onInput);
  article.addEventListener('keydown', onKeyDown);
  article.addEventListener('pointerup', restoreDimming);
  if (scroller) {
    scroller.addEventListener('wheel', onWheel, { passive: true });
    scroller.addEventListener('touchmove', onTouchMove, { passive: true });
  }
  reset();

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    article.removeEventListener('focusin', schedule);
    article.removeEventListener('input', onInput);
    article.removeEventListener('keydown', onKeyDown);
    article.removeEventListener('pointerup', restoreDimming);
    if (scroller) {
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('touchmove', onTouchMove);
    }
    for (const off of offs) off();
    if (active) active.removeAttribute(ACTIVE_ATTRIBUTE);
    active = null;
    article.removeAttribute('data-scrolling');
    scrolling = false;
  };
}
