/**
 * dialog.js — minimal modal dialogs for the unsaved-changes guard and
 * crash-recovery prompt. Returns a Promise resolving to the chosen action.
 */

let active = null;
let dialogSeq = 0;

function setBackgroundInert(value) {
  for (const id of ['app', 'topbar']) {
    const element = document.getElementById(id);
    if (!element) continue;
    if ('inert' in element) element.inert = value;
    if (value) element.setAttribute('inert', '');
    else element.removeAttribute('inert');
  }
}

function make(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function formatWhen(timestamp) {
  if (!timestamp) return 'an earlier session';
  try {
    return new Date(Number(timestamp)).toLocaleString();
  } catch (err) {
    return 'an earlier session';
  }
}

function openDialog({ title, message, actions = [], cancelValue = 'cancel', initialValue }) {
  const root = document.getElementById('modal-root');
  if (!root) return Promise.resolve(cancelValue);
  if (active) active.cancel();

  return new Promise((resolve) => {
    dialogSeq += 1;
    const titleId = `pl-dialog-title-${dialogSeq}`;
    const messageId = `pl-dialog-message-${dialogSeq}`;
    const previousFocus = document.activeElement;

    const overlay = make('div', 'modal-overlay');
    const dialog = make('div', 'modal');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.setAttribute('aria-labelledby', titleId);
    dialog.setAttribute('aria-describedby', messageId);

    const titleEl = make('h2', 'modal__title', title);
    titleEl.id = titleId;
    const messageEl = make('p', 'modal__message', message);
    messageEl.id = messageId;
    const actionsEl = make('div', 'modal__actions');

    const buttons = actions.map((action) => {
      const button = make(
        'button',
        `modal__btn${action.primary ? ' modal__btn--primary' : ''}${action.danger ? ' modal__btn--danger' : ''}`,
        action.label
      );
      button.type = 'button';
      button.dataset.value = action.value;
      button.addEventListener('click', () => finish(action.value));
      actionsEl.append(button);
      return button;
    });

    dialog.append(titleEl, messageEl, actionsEl);
    overlay.append(dialog);
    root.append(overlay);

    let done = false;

    function onOverlayClick(event) {
      if (event.target === overlay) finish(cancelValue);
    }

    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        finish(cancelValue);
        return;
      }
      if (event.key === 'Tab') {
        if (buttons.length === 0) return;
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        const current = document.activeElement;
        if (event.shiftKey) {
          if (current === first || !dialog.contains(current)) {
            event.preventDefault();
            last.focus();
          }
        } else if (current === last || !dialog.contains(current)) {
          event.preventDefault();
          first.focus();
        }
        return;
      }
      if (event.key !== 'Enter' && event.key !== ' ') {
        event.stopPropagation();
      }
    }

    function finish(value) {
      if (done) return;
      done = true;
      document.removeEventListener('keydown', onKeyDown, true);
      overlay.removeEventListener('click', onOverlayClick);
      delete document.documentElement.dataset.modal;
      setBackgroundInert(false);
      overlay.remove();
      active = null;
      if (previousFocus && previousFocus.isConnected) {
        try {
          previousFocus.focus({ preventScroll: true });
        } catch (err) {
          /* focus restore is best-effort */
        }
      }
      resolve(value);
    }

    active = { cancel: () => finish(cancelValue), finish };
    document.documentElement.dataset.modal = 'true';
    setBackgroundInert(true);
    overlay.addEventListener('click', onOverlayClick);
    document.addEventListener('keydown', onKeyDown, true);

    const initial = buttons.find((button) => button.dataset.value === initialValue)
      || buttons.find((button) => button.dataset.value === cancelValue)
      || buttons[0];
    if (initial) {
      try {
        initial.focus({ preventScroll: true });
      } catch (err) {
        initial.focus();
      }
    }
  });
}

export function hasOpenDialog() {
  return active != null;
}

export function cancelActiveDialog() {
  if (active) active.cancel();
}

export function confirmUnsaved({ name } = {}) {
  const label = name && name !== 'Untitled' ? `\u201c${name}\u201d` : 'This document';
  return openDialog({
    title: 'Unsaved changes',
    message: `${label} has unsaved changes.`,
    actions: [
      { value: 'save', label: 'Save', primary: true },
      { value: 'discard', label: 'Discard', danger: true },
      { value: 'cancel', label: 'Cancel' },
    ],
    cancelValue: 'cancel',
    initialValue: 'cancel',
  });
}

export function confirmRecovery({ name, updatedAt } = {}) {
  const subject = name ? `Draft of \u201c${name}\u201d` : 'An unsaved draft';
  return openDialog({
    title: 'Recover draft?',
    message: `${subject} from ${formatWhen(updatedAt)} is available.`,
    actions: [
      { value: 'recover', label: 'Recover', primary: true },
      { value: 'discard', label: 'Discard', danger: true },
    ],
    cancelValue: 'cancel',
    initialValue: 'recover',
  });
}
