/**
 * files-panel.js вЂ” Files drawer content: New / Open / Save / Save As and the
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

  const SVG_NS = 'http://www.w3.org/2000/svg';
  function createIcon(paths) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('class', 'files-action__icon');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    for (const d of paths) {
      const path = document.createElementNS(SVG_NS, 'path');
      path.setAttribute('d', d);
      path.setAttribute('fill', 'none');
      path.setAttribute('stroke', 'currentColor');
      path.setAttribute('stroke-width', '1.7');
      path.setAttribute('stroke-linecap', 'round');
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
    }
    return svg;
  }

  const actionsEl = el('div', 'sheet-group files-actions');
  actionsEl.setAttribute('role', 'group');
  actionsEl.setAttribute('aria-label', 'File actions');
  const actionDefs = [
    { id: 'new', label: 'New', icon: ['M12 5v14M5 12h14'] },
    {
      id: 'open',
      label: 'Open',
      icon: ['M4 7.5A2.5 2.5 0 0 1 6.5 5h3.2c.7 0 1.3.3 1.8.8l1 1.2h5A2.5 2.5 0 0 1 20 9.5v7A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.5v-9Z'],
    },
    { id: 'save', label: 'Save', icon: ['M12 4v11m0 0-4-4m4 4 4-4M5 19h14'] },
    { id: 'saveAs', label: 'Save As', icon: ['M4 20h4l10-10-4-4L4 16v4Z', 'M13 6l4 4'] },
  ];
  for (const def of actionDefs) {
    const button = el('button', 'files-action');
    button.type = 'button';
    button.dataset.fileAction = def.id;
    const label = el('span', 'files-action__label', def.label);
    button.append(createIcon(def.icon), label);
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
