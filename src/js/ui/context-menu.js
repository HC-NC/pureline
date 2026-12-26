/**
 * context-menu.js -- floating Apple-style callout with formatting toggles and
 * Find. Triggered by right-click on desktop and long-press / text selection on
 * touch. Menu buttons never take focus or selection away from the editor.
 */

import { emitter } from '../core/emitter.js';
import { getSelectionInfo } from '../editor/caret.js';

const MARGIN = 8;
const GAP = 10;
const LONG_PRESS_MS = 420;
const TOUCH_SLOP = 10;

/** Clamps a point-anchored menu inside the viewport. */
export function clampPointPosition({
  x,
  y,
  menuWidth,
  menuHeight,
  viewportWidth,
  viewportHeight,
  margin = MARGIN,
} = {}) {
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin);
  return {
    left: Math.min(Math.max(x - menuWidth / 2, margin), maxLeft),
    top: Math.min(Math.max(y, margin), maxTop),
  };
}

/** Positions a selection-anchored bar above the rect (or below when no room). */
export function positionNearRect({
  rect,
  menuWidth,
  menuHeight,
  viewportWidth,
  viewportHeight,
  margin = MARGIN,
  gap = GAP,
} = {}) {
  const centerX = rect.left + rect.width / 2;
  const maxLeft = Math.max(margin, viewportWidth - menuWidth - margin);
  const left = Math.min(Math.max(centerX - menuWidth / 2, margin), maxLeft);
  let top = rect.top - menuHeight - gap;
  let placement = 'above';
  if (top < margin) {
    top = rect.bottom + gap;
    placement = 'below';
  }
  const maxTop = Math.max(margin, viewportHeight - menuHeight - margin);
  top = Math.min(Math.max(top, margin), maxTop);
  return { left, top, placement };
}

/**
 * Returns true when a touch/pen pointerup lands on the pressed menu button,
 * so a tap activates the item even when the synthetic click is suppressed.
 */
export function touchActivationTarget({ pressButton, upTarget, pointerId, pressPointerId } = {}) {
  if (!pressButton || !upTarget) return false;
  if (pressPointerId != null && pointerId != null && pressPointerId !== pointerId) return false;
  if (upTarget === pressButton) return true;
  return typeof pressButton.contains === 'function' && pressButton.contains(upTarget);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

const ITEMS = [
  { id: 'bold', label: 'Bold', glyph: 'B', hint: 'B', mark: 'bold' },
  { id: 'italic', label: 'Italic', glyph: 'I', hint: 'I', mark: 'italic' },
  { id: 'underline', label: 'Underline', glyph: 'U', hint: 'U', mark: 'underline' },
  { id: 'accent', label: 'Accent', glyph: 'A', hint: '\u21e7H', mark: 'accent' },
  { id: 'find', label: 'Find', glyph: '\u2315', hint: 'F', action: 'find' },
];

export function attachContextMenu({ editor, editorApi = null, onFormat, onFind } = {}) {
  if (!editor) return null;

  const menu = el('div', 'context-menu');
  menu.id = 'context-menu';
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Text actions');
  menu.dataset.open = 'false';

  let pressItem = null;
  let suppressClickUntil = 0;

  const buttons = [];
  function build() {
    for (const item of ITEMS) {
      if (item.action === 'find') {
        const sep = el('span', 'context-menu__sep');
        sep.setAttribute('aria-hidden', 'true');
        menu.appendChild(sep);
      }
      const button = el('button', 'context-menu__item');
      button.type = 'button';
      button.dataset.id = item.id;
      button.setAttribute('role', item.mark ? 'menuitemcheckbox' : 'menuitem');
      if (item.mark) button.setAttribute('aria-checked', 'false');
      button.setAttribute('aria-label', item.label);
      button.title = `${item.label} (${item.hint})`;
      const glyph = el('span', 'context-menu__glyph', item.glyph);
      glyph.setAttribute('aria-hidden', 'true');
      if (item.mark === 'italic') glyph.classList.add('context-menu__glyph--italic');
      if (item.mark === 'underline') glyph.classList.add('context-menu__glyph--underline');
      const label = el('span', 'context-menu__label', item.label);
      button.append(glyph, label);
      button.addEventListener('click', (event) => {
        event.preventDefault();
        event.stopPropagation();
        if (Date.now() < suppressClickUntil) return;
        activate(item);
      });
      button.addEventListener('pointerdown', (event) => {
        if (event.pointerType === 'mouse') return;
        pressItem = {
          button,
          item,
          pointerId: event.pointerId,
          range: savedRange ? savedRange.cloneRange() : null,
        };
      });
      menu.appendChild(button);
      buttons.push({ button, item });
    }
  }
  build();
  // Mouse presses must not steal focus or selection from the editor. Touch and
  // pen presses are left alone: cancelling touchstart suppresses the synthetic
  // click in iOS WKWebView, so those taps activate on pointerup instead.
  const keepFocus = (event) => {
    if (event.pointerType && event.pointerType !== 'mouse') return;
    event.preventDefault();
  };
  menu.addEventListener('pointerdown', keepFocus);
  menu.addEventListener('mousedown', keepFocus);
  (document.body || document.documentElement).appendChild(menu);

  let open = false;
  let pinned = false;
  let cursor = 0;
  let touchMode = false;
  let downInfo = null;
  let longPressTimer = 0;
  let selectionTimer = 0;
  let suppressSelectionUntil = 0;
  let savedRange = null;

  function captureSelectionRange() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    const node = range.commonAncestorContainer;
    if (!node || (node !== editor && !editor.contains(node))) return null;
    return range.cloneRange();
  }

  function rememberSelection() {
    const current = captureSelectionRange();
    if (!current) return;
    if (!current.collapsed || !savedRange || savedRange.collapsed) savedRange = current;
  }

  function restoreSelectionRange(range) {
    const target = range || savedRange;
    if (!target) return;
    const sel = window.getSelection();
    if (!sel) return;
    if (range) {
      try {
        sel.removeAllRanges();
        sel.addRange(range.cloneRange());
      } catch (err) {
        /* keep the current selection if the snapshot cannot be restored */
      }
      return;
    }
    const inside = sel.rangeCount > 0 && sel.anchorNode
      && (sel.anchorNode === editor || editor.contains(sel.anchorNode));
    const lostRange = !inside || (!savedRange.collapsed && sel.isCollapsed);
    if (!lostRange) return;
    try {
      sel.removeAllRanges();
      sel.addRange(savedRange.cloneRange());
    } catch (err) {
      /* keep the current selection if it cannot be restored */
    }
  }

  function syncMarks() {
    if (!editorApi || typeof editorApi.activeMarks !== 'function') return;
    const marks = editorApi.activeMarks();
    for (const { button, item } of buttons) {
      if (!item.mark) continue;
      button.setAttribute('aria-checked', marks[item.mark] ? 'true' : 'false');
    }
  }

  function place(position) {
    menu.style.left = `${Math.round(position.left)}px`;
    menu.style.top = `${Math.round(position.top)}px`;
  }

  function showAtPoint(x, y, source) {
    hide();
    rememberSelection();
    menu.hidden = false;
    menu.dataset.open = 'true';
    menu.style.left = '0px';
    menu.style.top = '0px';
    const vw = window.innerWidth;
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    const pos = clampPointPosition({
      x,
      y,
      menuWidth: menu.offsetWidth,
      menuHeight: menu.offsetHeight,
      viewportWidth: vw,
      viewportHeight: vh,
    });
    place(pos);
    open = true;
    pinned = source === 'long-press';
    touchMode = source !== 'contextmenu';
    syncMarks();
  }

  function showAtRect(rect, source) {
    hide();
    rememberSelection();
    menu.hidden = false;
    menu.dataset.open = 'true';
    menu.style.left = '0px';
    menu.style.top = '0px';
    const vw = window.innerWidth;
    const vh = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
    const pos = positionNearRect({
      rect,
      menuWidth: menu.offsetWidth,
      menuHeight: menu.offsetHeight,
      viewportWidth: vw,
      viewportHeight: vh,
    });
    place(pos);
    menu.dataset.placement = pos.placement;
    open = true;
    pinned = source === 'long-press';
    touchMode = true;
    syncMarks();
  }

  function hide() {
    pressItem = null;
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = 0;
    }
    if (selectionTimer) {
      window.clearTimeout(selectionTimer);
      selectionTimer = 0;
    }
    if (!open && menu.hidden) return;
    open = false;
    pinned = false;
    menu.hidden = true;
    menu.dataset.open = 'false';
    delete menu.dataset.placement;
  }

  function selectedText(range) {
    let target = range || null;
    if (!target) {
      const sel = window.getSelection();
      if (sel && sel.rangeCount > 0) target = sel.getRangeAt(0);
    }
    if (!target || target.collapsed) return '';
    try {
      return String(target.toString() || '').trim();
    } catch (err) {
      return '';
    }
  }

  function activate(item, range) {
    if (item.mark) {
      restoreSelectionRange(range || null);
      if (typeof onFormat === 'function') onFormat(item.mark);
      savedRange = captureSelectionRange() || savedRange;
      syncMarks();
      return;
    }
    if (item.action === 'find') {
      const prefill = selectedText(range || savedRange);
      // Keep the selectionchange timer from re-showing the menu or hiding it
      // while the Find bar opens and takes focus.
      suppressSelectionUntil = Date.now() + 900;
      hide();
      const openFind = () => {
        if (typeof onFind === 'function') onFind({ prefill });
      };
      if (typeof window.requestAnimationFrame === 'function') {
        window.requestAnimationFrame(openFind);
      } else {
        window.setTimeout(openFind, 0);
      }
    }
  }

  function onContextMenu(event) {
    if (!event.target || !editor.contains(event.target)) return;
    event.preventDefault();
    // Remember the selection before the browser can collapse it to the click.
    const beforeMenu = captureSelectionRange();
    if (beforeMenu && !beforeMenu.collapsed) savedRange = beforeMenu;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed && sel.anchorNode && editor.contains(sel.anchorNode)) {
      showAtPoint(event.clientX, event.clientY, 'contextmenu');
      return;
    }
    if (sel && sel.rangeCount > 0 && !sel.isCollapsed) {
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      showAtRect(rect, 'contextmenu');
      return;
    }
    showAtPoint(event.clientX, event.clientY, 'contextmenu');
  }

  function selectionRect() {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    if (rect && rect.height > 0) return rect;
    const p = sel.anchorNode && (sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement);
    if (p && p.getBoundingClientRect) {
      const pr = p.getBoundingClientRect();
      if (pr.height > 0) return { left: pr.left, right: pr.left, top: pr.top, bottom: pr.top + 20, width: 0, height: 20 };
    }
    return null;
  }

  function onPointerDown(event) {
    if (event.target && menu.contains(event.target)) return;
    if (event.pointerType === 'mouse') {
      touchMode = false;
      if (event.button === 2) {
        const range = captureSelectionRange();
        if (range && !range.collapsed) savedRange = range;
      }
      hide();
      return;
    }
    touchMode = true;
    if (!event.target || !editor.contains(event.target)) {
      hide();
      return;
    }
    downInfo = {
      pointerId: event.pointerId,
      x: event.clientX,
      y: event.clientY,
      time: Date.now(),
    };
    if (longPressTimer) window.clearTimeout(longPressTimer);
    longPressTimer = window.setTimeout(() => {
      longPressTimer = 0;
      if (!downInfo) return;
      const info = downInfo;
      downInfo = null;
      const rect = selectionRect() || {
        left: info.x - 1,
        right: info.x + 1,
        top: info.y,
        bottom: info.y,
        width: 2,
        height: 18,
      };
      showAtRect(rect, 'long-press');
    }, LONG_PRESS_MS);
  }

  function onPointerMove(event) {
    if (!downInfo || event.pointerId !== downInfo.pointerId) return;
    const dx = event.clientX - downInfo.x;
    const dy = event.clientY - downInfo.y;
    if (Math.sqrt(dx * dx + dy * dy) > TOUCH_SLOP) {
      downInfo = null;
      if (longPressTimer) {
        window.clearTimeout(longPressTimer);
        longPressTimer = 0;
      }
    }
  }

  function onPointerUp(event) {
    if (pressItem) {
      const press = pressItem;
      pressItem = null;
      if (touchActivationTarget({
        pressButton: press.button,
        upTarget: event.target,
        pointerId: event.pointerId,
        pressPointerId: press.pointerId,
      })) {
        suppressClickUntil = Date.now() + 600;
        activate(press.item, press.range);
      }
    }
    downInfo = null;
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = 0;
    }
  }

  function onPointerCancel() {
    pressItem = null;
    downInfo = null;
    if (longPressTimer) {
      window.clearTimeout(longPressTimer);
      longPressTimer = 0;
    }
  }

  function onSelectionChange() {
    const remembered = captureSelectionRange();
    if (remembered && !pressItem) savedRange = remembered;
    if (!touchMode) {
      if (open) syncMarks();
      return;
    }
    if (selectionTimer) window.clearTimeout(selectionTimer);
    selectionTimer = window.setTimeout(() => {
      selectionTimer = 0;
      if (pressItem) return;
      if (Date.now() < suppressSelectionUntil) return;
      if (!open && !pinned) {
        const sel = window.getSelection();
        if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return;
        if (!sel.anchorNode || !editor.contains(sel.anchorNode)) return;
        if (document.activeElement !== editor && !editor.contains(document.activeElement)) return;
        const rect = selectionRect();
        if (rect) showAtRect(rect, 'selection');
        return;
      }
      if (open && !pinned) {
        const info = getSelectionInfo(editor);
        if (!info || info.collapsed) {
          hide();
          return;
        }
        const rect = selectionRect();
        if (rect) showAtRect(rect, 'selection');
      } else if (open && pinned) {
        const sel = window.getSelection();
        if (sel && sel.rangeCount === 0) hide();
      }
    }, 140);
  }

  function onKeyDown(event) {
    if (!open) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      hide();
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const dir = event.key === 'ArrowRight' ? 1 : -1;
      cursor = (cursor + dir + buttons.length) % buttons.length;
      buttons[cursor].button.focus({ preventScroll: true });
      return;
    }
    if (event.key === 'Home') {
      event.preventDefault();
      cursor = 0;
      buttons[0].button.focus({ preventScroll: true });
    } else if (event.key === 'End') {
      event.preventDefault();
      cursor = buttons.length - 1;
      buttons[buttons.length - 1].button.focus({ preventScroll: true });
    }
  }

  const offs = [
    emitter.on('editor:format', () => {
      if (open) syncMarks();
    }),
    emitter.on('editor:change', () => {
      if (open && !pinned && touchMode) hide();
    }),
    emitter.on('drawer:change', ({ side }) => {
      if (side != null) hide();
    }),
  ];

  editor.addEventListener('contextmenu', onContextMenu);
  document.addEventListener('pointerdown', onPointerDown, true);
  document.addEventListener('pointermove', onPointerMove, { passive: true });
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', onPointerCancel);
  document.addEventListener('selectionchange', onSelectionChange);
  window.addEventListener('keydown', onKeyDown, true);

  return {
    el: menu,
    showAtPoint,
    showAtRect,
    hide,
    isOpen: () => open,
    destroy() {
      hide();
      if (selectionTimer) window.clearTimeout(selectionTimer);
      for (const off of offs) off();
      editor.removeEventListener('contextmenu', onContextMenu);
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointercancel', onPointerCancel);
      document.removeEventListener('selectionchange', onSelectionChange);
      window.removeEventListener('keydown', onKeyDown, true);
      menu.remove();
    },
  };
}
