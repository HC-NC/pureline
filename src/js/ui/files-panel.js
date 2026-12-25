/**
 * files-panel.js — Files drawer content: New / Open / Save / Save As and the
 * recent-files list. Recent storage is injected so this module stays UI-only.
 */

import { emitter } from '../core/emitter.js';

const REPO = 'HC-NC/pureline';
const RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const UPDATE_TIMEOUT_MS = 4000;
const STATUS_CLEAR_MS = 4000;

/** Semver-ish numeric comparison; returns >0 when a is newer than b. */
export function compareVersions(a, b) {
  const parts = (value) => String(value == null ? '' : value)
    .replace(/^v/i, '')
    .split(/[^0-9]+/)
    .filter(Boolean)
    .map(Number);
  const pa = parts(a);
  const pb = parts(b);
  const length = Math.max(pa.length, pb.length);
  for (let i = 0; i < length; i += 1) {
    const x = pa[i] || 0;
    const y = pb[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

async function fetchLatestRelease() {
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  let timer = 0;
  if (controller && typeof window !== 'undefined') {
    timer = window.setTimeout(() => controller.abort(), UPDATE_TIMEOUT_MS);
  }
  try {
    const response = await fetch(RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller ? controller.signal : undefined,
    });
    if (!response || !response.ok) throw new Error(`HTTP ${response ? response.status : 'error'}`);
    return await response.json();
  } finally {
    if (timer) window.clearTimeout(timer);
  }
}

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

export function attachFilesPanel({ container, actions = {}, bridge = null, close, recent = null }) {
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

  // Universal version footer: shown on every platform. Scriptable hands the
  // check to its native launcher (Alert + download + self-write); everywhere
  // else the page checks GitHub Releases and links to the release page.
  const rawVersion = typeof window !== 'undefined' && window.__purelineVersion
    ? String(window.__purelineVersion).replace(/^v/i, '')
    : '';
  const isScriptable = Boolean(
    (bridge && bridge.kind === 'scriptable')
    || (typeof window !== 'undefined' && window.__purelineHost === 'scriptable')
  );

  const updateSection = el('section', 'files-update');
  const updateRow = el('div', 'files-update__row');
  updateRow.append(el('span', 'files-update__brand', rawVersion ? `pureline v${rawVersion}` : 'pureline'));
  const updateButton = el('button', 'files-update__check', 'Check for updates');
  updateButton.type = 'button';
  updateButton.dataset.fileAction = 'update';
  updateRow.append(updateButton);
  const updateStatus = el('p', 'files-update__status', '');
  updateStatus.setAttribute('aria-live', 'polite');
  updateSection.append(updateRow, updateStatus);
  body.append(updateSection);

  let statusTimer = 0;
  let checking = false;

  function clearStatus() {
    if (statusTimer) {
      window.clearTimeout(statusTimer);
      statusTimer = 0;
    }
    updateStatus.textContent = '';
  }

  function setStatus(text, clearAfter = 0) {
    clearStatus();
    updateStatus.textContent = text;
    if (clearAfter > 0) {
      statusTimer = window.setTimeout(() => {
        statusTimer = 0;
        updateStatus.textContent = '';
      }, clearAfter);
    }
  }

  function showUpdateAvailable(tag, url) {
    clearStatus();
    updateStatus.textContent = 'Update available: ';
    const link = el('a', 'files-update__link', tag);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    updateStatus.append(link);
  }

  function signalNativeUpdate() {
    const frame = document.createElement('iframe');
    frame.setAttribute('aria-hidden', 'true');
    frame.style.display = 'none';
    frame.src = 'pureline://action?type=update';
    (document.body || document.documentElement).appendChild(frame);
    window.setTimeout(() => {
      if (frame.parentNode) frame.parentNode.removeChild(frame);
    }, 120);
  }

  function refreshServiceWorker() {
    try {
      if (!navigator.serviceWorker || typeof navigator.serviceWorker.getRegistration !== 'function') return;
      navigator.serviceWorker.getRegistration().then((registration) => {
        if (registration && typeof registration.update === 'function') {
          Promise.resolve(registration.update()).catch(() => {});
        }
      }).catch(() => {});
    } catch (err) {
      /* service workers are optional */
    }
  }

  async function checkForUpdates() {
    if (checking) return;
    checking = true;
    if (isScriptable) {
      checking = false;
      if (typeof close === 'function') close();
      signalNativeUpdate();
      return;
    }
    updateButton.disabled = true;
    setStatus('Checking…');
    try {
      const release = await fetchLatestRelease();
      const tag = release && release.tag_name ? String(release.tag_name) : '';
      if (!tag) throw new Error('No release tag');
      const local = rawVersion || '0.0.0';
      if (compareVersions(tag, local) > 0) {
        const url = typeof release.html_url === 'string' && release.html_url
          ? release.html_url
          : `https://github.com/${REPO}/releases/latest`;
        showUpdateAvailable(tag, url);
        refreshServiceWorker();
      } else {
        setStatus('Up to date', STATUS_CLEAR_MS);
      }
    } catch (err) {
      setStatus('Offline / check failed', STATUS_CLEAR_MS);
    } finally {
      checking = false;
      updateButton.disabled = false;
    }
  }

  updateButton.addEventListener('click', checkForUpdates);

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
