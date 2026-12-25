/**
 * files-panel.js — Files drawer content: New / Open / Save / Save As and the
 * recent-files list. Recent storage is injected so this module stays UI-only.
 */

import { emitter } from '../core/emitter.js';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function formatRelativeTime(timestamp) {
  if (!timestamp) return '';
  const diff = Math.max(0, Date.now() - Number(timestamp));
  const minute = 60 * 1000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'just now';
  if (diff < hour) return `${Math.floor(diff / minute)} min ago`;
  if (diff < day) return `${Math.floor(diff / hour)} h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)} d ago`;
  try {
    return new Date(Number(timestamp)).toLocaleDateString();
  } catch (err) {
    return '';
  }
}

export function attachFilesPanel({ container, actions = {}, close, recent = null }) {
  if (!container) return null;
  container.textContent = '';
  const body = el('div', 'drawer__body');
  container.append(body);

  const actionsEl = el('div', 'files-actions');
  const actionDefs = [
    { id: 'new', label: 'New' },
    { id: 'open', label: 'Open' },
    { id: 'save', label: 'Save' },
    { id: 'saveAs', label: 'Save As' },
  ];
  for (const def of actionDefs) {
    const button = el('button', 'files-action', def.label);
    button.type = 'button';
    button.dataset.fileAction = def.id;
    button.addEventListener('click', () => {
      if (typeof close === 'function') close();
      const run = actions[def.id];
      if (typeof run === 'function') run();
    });
    actionsEl.append(button);
  }

  const recentSection = el('section', 'files-recent');
  const recentTitle = el('h3', 'files__heading', 'Recent');
  const recentList = el('ul', 'recent-list');
  recentSection.append(recentTitle, recentList);
  body.append(actionsEl, recentSection);

  function renderRecent() {
    recentList.textContent = '';
    const entries = recent && typeof recent.list === 'function' ? recent.list() : [];
    if (!entries || entries.length === 0) {
      const empty = el('li', 'files-empty', 'No recent files');
      recentList.append(empty);
      return;
    }
    for (const entry of entries) {
      const li = el('li', 'recent-row');
      const openButton = el('button', 'recent-item');
      openButton.type = 'button';
      openButton.dataset.id = String(entry.id);
      const name = el('span', 'recent-item__name', entry.name || 'untitled.txt');
      name.title = entry.name || '';
      const meta = el('span', 'recent-item__meta', entry.unavailable ? 'Unavailable' : formatRelativeTime(entry.openedAt));
      openButton.append(name, meta);
      if (entry.unavailable) {
        openButton.disabled = true;
        openButton.setAttribute('aria-disabled', 'true');
        li.append(openButton);
        const remove = el('button', 'recent-remove', 'Remove');
        remove.type = 'button';
        remove.addEventListener('click', () => {
          if (recent && typeof recent.remove === 'function') recent.remove(entry.id);
        });
        li.append(remove);
      } else {
        openButton.addEventListener('click', () => {
          if (typeof close === 'function') close();
          if (recent && typeof recent.open === 'function') recent.open(entry.id);
        });
        li.append(openButton);
      }
      recentList.append(li);
    }
  }

  renderRecent();

  // Scriptable only: self-update from the latest GitHub Release. The native
  // launcher performs the fetch, confirmation Alert, download and file write.
  if (typeof window !== 'undefined' && window.__purelineHost === 'scriptable') {
    const updateSection = el('section', 'files-update');
    const updateButton = el('button', 'files-action files-update__button', 'Check for updates');
    updateButton.type = 'button';
    updateButton.dataset.fileAction = 'update';
    const rawVersion = typeof window.__purelineVersion === 'string' ? window.__purelineVersion.replace(/^v/i, '') : '';
    if (rawVersion) updateButton.append(el('span', 'files-update__version', `v${rawVersion}`));
    updateButton.addEventListener('click', () => {
      if (typeof close === 'function') close();
      const frame = document.createElement('iframe');
      frame.setAttribute('aria-hidden', 'true');
      frame.style.display = 'none';
      frame.src = 'pureline://action?type=update';
      (document.body || document.documentElement).appendChild(frame);
      window.setTimeout(() => {
        if (frame.parentNode) frame.parentNode.removeChild(frame);
      }, 120);
    });
    updateSection.append(updateButton);
    body.append(updateSection);
  }

  const offs = [
    emitter.on('recent:changed', renderRecent),
    emitter.on('storage:saved', renderRecent),
    emitter.on('storage:opened', renderRecent),
    emitter.on('storage:new', renderRecent),
  ];

  return {
    el: container,
    refresh: renderRecent,
    destroy() {
      for (const off of offs) off();
      container.textContent = '';
    },
  };
}
