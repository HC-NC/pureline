/**
 * version-footer.js — app version label and release update check, shown at
 * the bottom of the Settings drawer. Scriptable hands the check to its native
 * launcher (Alert + download + self-write); everywhere else the page checks
 * GitHub Releases and links to the release page.
 */

const REPO = 'HC-NC/pureline';
const RELEASE_API = `https://api.github.com/repos/${REPO}/releases/latest`;
const UPDATE_TIMEOUT_MS = 4000;
const STATUS_CLEAR_MS = 4000;
const HTTP_URL = /^https?:\/\//i;

function tauriInternals(win) {
  const internals = win && win.__TAURI_INTERNALS__;
  return internals && typeof internals.invoke === 'function' ? internals : null;
}

/** True when external links must be routed through Tauri's opener plugin. */
export function canOpenExternally({ bridge = null, win = null } = {}) {
  if (bridge && bridge.kind === 'tauri' && typeof bridge.openExternal === 'function') return true;
  return Boolean(tauriInternals(win));
}

/**
 * Opens an http(s) URL in the system browser when running under Tauri.
 * Returns false when the default anchor navigation should be used instead
 * (standard browsers / Safari / Scriptable).
 */
export function openExternalUrl({ url, bridge = null, win = null } = {}) {
  const target = String(url == null ? '' : url).trim();
  if (!HTTP_URL.test(target)) return false;
  try {
    if (bridge && bridge.kind === 'tauri' && typeof bridge.openExternal === 'function') {
      Promise.resolve(bridge.openExternal(target)).catch(() => {});
      return true;
    }
    const internals = tauriInternals(win);
    if (internals) {
      Promise.resolve(internals.invoke('plugin:opener|open_url', { url: target })).catch(() => {});
      return true;
    }
  } catch (err) {
    /* fall back to the browser link */
  }
  return false;
}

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

export function attachVersionFooter({ container, bridge = null, close } = {}) {
  if (!container) return null;

  const rawVersion = typeof window !== 'undefined' && window.__purelineVersion
    ? String(window.__purelineVersion).replace(/^v/i, '')
    : '';
  const isScriptable = Boolean(
    (bridge && bridge.kind === 'scriptable')
    || (typeof window !== 'undefined' && window.__purelineHost === 'scriptable')
  );
  const win = typeof window !== 'undefined' ? window : null;

  function externalLink(url, className, text) {
    const link = el('a', className, text);
    link.href = url;
    link.target = '_blank';
    link.rel = 'noopener';
    link.addEventListener('click', (event) => {
      if (!canOpenExternally({ bridge, win })) return;
      if (openExternalUrl({ url, bridge, win })) event.preventDefault();
    });
    return link;
  }

  const section = el('section', 'version-footer');
  const row = el('div', 'version-footer__row');
  row.append(el('span', 'version-footer__brand', rawVersion ? `pureline v${rawVersion}` : 'pureline'));
  const checkButton = el('button', 'version-footer__check', 'Check for updates');
  checkButton.type = 'button';
  row.append(checkButton);
  const status = el('p', 'version-footer__status', '');
  status.setAttribute('aria-live', 'polite');
  const meta = el('div', 'version-footer__meta');
  const developer = externalLink(`https://github.com/${REPO.split('/')[0]}`, 'version-footer__meta-link', 'HC-NC');
  const license = externalLink(`https://github.com/${REPO}/blob/main/LICENSE`, 'version-footer__meta-link', 'GPL-3.0');
  meta.append(developer, license);
  section.append(row, status, meta);
  container.append(section);

  let statusTimer = 0;
  let checking = false;

  function clearStatus() {
    if (statusTimer) {
      window.clearTimeout(statusTimer);
      statusTimer = 0;
    }
    status.textContent = '';
  }

  function setStatus(text, clearAfter = 0) {
    clearStatus();
    status.textContent = text;
    if (clearAfter > 0) {
      statusTimer = window.setTimeout(() => {
        statusTimer = 0;
        status.textContent = '';
      }, clearAfter);
    }
  }

  function showUpdateAvailable(tag, url) {
    clearStatus();
    status.textContent = 'Update available: ';
    status.append(externalLink(url, 'version-footer__link', tag));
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
    checkButton.disabled = true;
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
      checkButton.disabled = false;
    }
  }

  checkButton.addEventListener('click', checkForUpdates);

  return {
    el: section,
    destroy() {
      clearStatus();
      checkButton.removeEventListener('click', checkForUpdates);
      section.remove();
    },
  };
}
