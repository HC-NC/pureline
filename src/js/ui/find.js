/**
 * find.js — quiet floating find & replace bar (Mod+F / top-bar trigger).
 * Matches come from editor/search.js; replacements go through
 * Editor.replaceRange so paragraph nodes and caret handling stay intact.
 * Esc closes the bar before the drawer shortcut sees it.
 */

import { emitter } from '../core/emitter.js';
import { store } from '../core/store.js';
import { getParagraphs, paragraphText } from '../editor/paragraphs.js';
import { getSelectionInfo } from '../editor/caret.js';
import { clearMatchHighlights, matchRect, paintMatchHighlights } from './highlights.js';
import {
  findMatches,
  matchIndexAtOrAfter,
  serializedOffset,
  stepMatch,
} from '../editor/search.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function button(className, text, label) {
  const node = el('button', className, text);
  node.type = 'button';
  if (label) node.setAttribute('aria-label', label);
  return node;
}

export function attachFindBar({ editor } = {}) {
  if (!editor) return null;
  const article = editor.el;
  const scroller = article.closest('.scroller');
  const trigger = document.getElementById('find-trigger');

  const bar = el('section', 'findbar');
  bar.id = 'findbar';
  bar.hidden = true;
  bar.dataset.open = 'false';
  bar.setAttribute('role', 'search');
  bar.setAttribute('aria-label', 'Find and replace');

  const findRow = el('div', 'findbar__row');
  const queryInput = el('input', 'findbar__input findbar__input--find');
  queryInput.type = 'text';
  queryInput.id = 'find-query';
  queryInput.placeholder = 'Find';
  queryInput.setAttribute('aria-label', 'Find');
  queryInput.setAttribute('autocomplete', 'off');
  queryInput.setAttribute('autocorrect', 'off');
  queryInput.setAttribute('autocapitalize', 'off');
  queryInput.setAttribute('spellcheck', 'false');
  queryInput.setAttribute('enterkeyhint', 'search');

  const countEl = el('span', 'findbar__count', '');
  countEl.id = 'find-count';
  countEl.setAttribute('aria-live', 'polite');

  const caseBtn = button('findbar__btn', 'Aa', 'Match case');
  caseBtn.id = 'find-case';
  caseBtn.setAttribute('aria-pressed', 'false');
  caseBtn.title = 'Match case';

  const prevBtn = button('findbar__btn', '\u2191', 'Previous match');
  prevBtn.id = 'find-prev';
  prevBtn.title = 'Previous match (Shift+Enter)';

  const nextBtn = button('findbar__btn', '\u2193', 'Next match');
  nextBtn.id = 'find-next';
  nextBtn.title = 'Next match (Enter)';

  const closeBtn = button('findbar__btn findbar__close', '\u00d7', 'Close find');
  closeBtn.id = 'find-close';
  closeBtn.title = 'Close (Esc)';

  findRow.append(queryInput, countEl, caseBtn, prevBtn, nextBtn, closeBtn);

  const replaceRow = el('div', 'findbar__row');
  const replaceInput = el('input', 'findbar__input findbar__input--replace');
  replaceInput.type = 'text';
  replaceInput.id = 'find-replace';
  replaceInput.placeholder = 'Replace';
  replaceInput.setAttribute('aria-label', 'Replace with');
  replaceInput.setAttribute('autocomplete', 'off');
  replaceInput.setAttribute('autocorrect', 'off');
  replaceInput.setAttribute('autocapitalize', 'off');
  replaceInput.setAttribute('spellcheck', 'false');

  const replaceBtn = button('findbar__btn findbar__btn--text', 'Replace');
  replaceBtn.id = 'find-replace-one';
  const replaceAllBtn = button('findbar__btn findbar__btn--text', 'All', 'Replace all');
  replaceAllBtn.id = 'find-replace-all';
  replaceAllBtn.title = 'Replace all';
  replaceBtn.title = 'Replace current match';
  replaceRow.append(replaceInput, replaceBtn, replaceAllBtn);

  bar.append(findRow, replaceRow);
  (document.body || document.documentElement).appendChild(bar);

  let isOpen = false;
  let applying = false;
  let matches = [];
  let activeIndex = -1;
  let caseSensitive = false;
  let lastMatchStart = null;
  let focusFrame = 0;

  function selectionOffsets() {
    const info = getSelectionInfo(article);
    if (!info) return null;
    const lengths = getParagraphs(article).map((p) => paragraphText(p).length);
    return {
      start: serializedOffset(lengths, info.start.paragraphIndex, info.start.charOffset),
      end: serializedOffset(lengths, info.end.paragraphIndex, info.end.charOffset),
      collapsed: info.collapsed,
    };
  }

  function revealActive() {
    if (!scroller || store.get('typewriter')) return;
    const match = matches[activeIndex];
    if (!match) return;
    let rect = matchRect(article, match);
    if (!rect) {
      const selection = window.getSelection();
      if (!selection || selection.rangeCount === 0) return;
      rect = selection.getRangeAt(0).getBoundingClientRect();
    }
    if (!rect || !(rect.height > 0)) return;
    const box = scroller.getBoundingClientRect();
    const styles = window.getComputedStyle(document.documentElement);
    const bandTop = parseFloat(styles.getPropertyValue('--topbar-h')) || 0;
    const bandBottom = parseFloat(styles.getPropertyValue('--statusbar-h')) || 0;
    const topLimit = box.top + bandTop + 12;
    const bottomLimit = box.bottom - bandBottom - 12;
    if (rect.top < topLimit) scroller.scrollTop -= topLimit - rect.top;
    else if (rect.bottom > bottomLimit) scroller.scrollTop += rect.bottom - bottomLimit;
  }

  function selectActive() {
    const match = matches[activeIndex];
    if (!match) {
      clearMatchHighlights();
      return;
    }
    if (paintMatchHighlights(article, matches, activeIndex)) {
      // CSS Custom Highlight paints matches without touching window selection,
      // so keyboard focus stays wherever the user is typing.
      revealActive();
      return;
    }
    const active = document.activeElement;
    if (active && active !== article && active !== document.body
      && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
      return;
    }
    editor.selectRange(match.start, match.end);
    revealActive();
  }

  function updateUi() {
    const query = queryInput.value;
    if (!query) countEl.textContent = '';
    else if (matches.length === 0) countEl.textContent = '0/0';
    else countEl.textContent = `${activeIndex + 1}/${matches.length}`;
    const hasMatches = matches.length > 0 && activeIndex >= 0;
    prevBtn.disabled = !hasMatches;
    nextBtn.disabled = !hasMatches;
    replaceBtn.disabled = !hasMatches;
    replaceAllBtn.disabled = !hasMatches;
  }

  function refresh({ anchor = null, select = true } = {}) {
    const text = editor.getPlainText();
    matches = findMatches(text, queryInput.value, { caseSensitive });
    if (matches.length === 0) {
      activeIndex = -1;
      lastMatchStart = null;
      clearMatchHighlights();
      updateUi();
      return;
    }
    let target = anchor;
    if (target == null) target = lastMatchStart != null ? lastMatchStart : 0;
    activeIndex = matchIndexAtOrAfter(matches, target);
    lastMatchStart = activeIndex >= 0 ? matches[activeIndex].start : null;
    updateUi();
    if (select) selectActive();
    else paintMatchHighlights(article, matches, activeIndex);
  }

  function step(direction) {
    if (matches.length === 0) return;
    activeIndex = stepMatch(matches, activeIndex, direction);
    lastMatchStart = matches[activeIndex].start;
    selectActive();
    updateUi();
  }

  function replaceCurrent() {
    if (matches.length === 0 || activeIndex < 0) return;
    const match = matches[activeIndex];
    const insert = replaceInput.value;
    applying = true;
    const changed = editor.replaceRange(match.start, match.end, insert);
    applying = false;
    if (!changed) {
      refresh({ anchor: match.start });
      return;
    }
    lastMatchStart = null;
    refresh({ anchor: match.start + insert.length });
  }

  function replaceAll() {
    const text = editor.getPlainText();
    const all = findMatches(text, queryInput.value, { caseSensitive });
    if (all.length === 0) return;
    const insert = replaceInput.value;
    applying = true;
    for (let i = all.length - 1; i >= 0; i -= 1) {
      editor.replaceRange(all[i].start, all[i].end, insert);
    }
    applying = false;
    lastMatchStart = null;
    refresh({ anchor: 0 });
  }

  function focusQuery() {
    try {
      queryInput.focus({ preventScroll: true });
    } catch (err) {
      queryInput.focus();
    }
    try {
      queryInput.select();
    } catch (err) {
      /* selection is best-effort */
    }
  }

  function focusQueryNextFrame() {
    if (focusFrame && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(focusFrame);
      focusFrame = 0;
    }
    focusQuery();
    if (typeof window.requestAnimationFrame !== 'function') return;
    focusFrame = window.requestAnimationFrame(() => {
      focusFrame = 0;
      if (isOpen) focusQuery();
    });
  }

  function validPrefill(value) {
    if (typeof value !== 'string') return '';
    const text = value.trim();
    if (!text || text.includes('\n') || text.length > 160) return '';
    return text;
  }

  function openBar(options = {}) {
    const prefill = validPrefill(options && options.prefill);
    if (isOpen) {
      if (prefill) {
        queryInput.value = prefill;
        lastMatchStart = null;
        refresh({ anchor: 0 });
      }
      focusQueryNextFrame();
      return;
    }
    isOpen = true;
    bar.hidden = false;
    bar.dataset.open = 'true';
    if (trigger) trigger.setAttribute('aria-expanded', 'true');
    const offsets = selectionOffsets();
    let anchor = offsets ? offsets.start : 0;
    if (prefill) {
      queryInput.value = prefill;
    } else if (offsets && !offsets.collapsed) {
      const selected = editor.getPlainText().slice(offsets.start, offsets.end);
      if (selected && !selected.includes('\n') && selected.length <= 160) queryInput.value = selected;
    }
    lastMatchStart = null;
    refresh({ anchor });
    focusQueryNextFrame();
  }

  function closeBar() {
    if (!isOpen) return false;
    isOpen = false;
    if (focusFrame && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(focusFrame);
      focusFrame = 0;
    }
    bar.hidden = true;
    bar.dataset.open = 'false';
    if (trigger) trigger.setAttribute('aria-expanded', 'false');
    clearMatchHighlights();
    const match = matches[activeIndex];
    if (match) {
      editor.focusAt(match.start);
    } else {
      try {
        article.focus({ preventScroll: true });
      } catch (err) {
        article.focus();
      }
    }
    return true;
  }

  function toggle() {
    if (isOpen) closeBar();
    else openBar();
  }

  function onQueryInput() {
    // Never move the editor selection while the user is typing in the query
    // input: writing window.getSelection() inside <article> moves keyboard
    // focus out of the input in WKWebView. Navigation keys handle selection.
    const offsets = selectionOffsets();
    refresh({ anchor: offsets ? offsets.start : 0, select: false });
  }

  function onFindKeyDown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeBar();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      step(event.shiftKey ? -1 : 1);
    }
  }

  function onReplaceKeyDown(event) {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      closeBar();
      return;
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      replaceCurrent();
    }
  }

  function onCaseClick() {
    caseSensitive = !caseSensitive;
    caseBtn.setAttribute('aria-pressed', caseSensitive ? 'true' : 'false');
    const offsets = selectionOffsets();
    refresh({ anchor: offsets ? offsets.start : 0 });
  }

  function onPrevClick() {
    step(-1);
  }

  function onNextClick() {
    step(1);
  }

  function onCloseClick() {
    closeBar();
  }

  function onReplaceClick() {
    replaceCurrent();
  }

  function onReplaceAllClick() {
    replaceAll();
  }

  function onTriggerClick() {
    toggle();
  }

  const offs = [
    emitter.on('editor:change', () => {
      if (!isOpen || applying) return;
      refresh({ select: false });
    }),
    emitter.on('editor:load', () => {
      if (isOpen) refresh({ anchor: 0 });
    }),
  ];

  queryInput.addEventListener('input', onQueryInput);
  queryInput.addEventListener('keydown', onFindKeyDown);
  replaceInput.addEventListener('keydown', onReplaceKeyDown);
  caseBtn.addEventListener('click', onCaseClick);
  prevBtn.addEventListener('click', onPrevClick);
  nextBtn.addEventListener('click', onNextClick);
  closeBtn.addEventListener('click', onCloseClick);
  replaceBtn.addEventListener('click', onReplaceClick);
  replaceAllBtn.addEventListener('click', onReplaceAllClick);
  if (trigger) trigger.addEventListener('click', onTriggerClick);

  updateUi();

  return {
    el: bar,
    open: openBar,
    close: closeBar,
    toggle,
    isOpen: () => isOpen,
    destroy() {
      closeBar();
      clearMatchHighlights();
      for (const off of offs) off();
      queryInput.removeEventListener('input', onQueryInput);
      queryInput.removeEventListener('keydown', onFindKeyDown);
      replaceInput.removeEventListener('keydown', onReplaceKeyDown);
      caseBtn.removeEventListener('click', onCaseClick);
      prevBtn.removeEventListener('click', onPrevClick);
      nextBtn.removeEventListener('click', onNextClick);
      closeBtn.removeEventListener('click', onCloseClick);
      replaceBtn.removeEventListener('click', onReplaceClick);
      replaceAllBtn.removeEventListener('click', onReplaceAllClick);
      if (trigger) trigger.removeEventListener('click', onTriggerClick);
      bar.remove();
    },
  };
}
