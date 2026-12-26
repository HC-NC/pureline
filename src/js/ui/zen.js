/**
 * zen.js — reading-mode chrome. Adds a quiet top-edge restore strip (visible
 * only while reading mode is on) and keeps it in sync with modes.js. The
 * shortcut (Mod+Shift+.) and Escape restore the bars as well.
 */

import { emitter } from '../core/emitter.js';
import { isZen, setZen } from './modes.js';

export function attachZen({ drawer } = {}) {
  const restore = document.createElement('button');
  restore.type = 'button';
  restore.id = 'zen-restore';
  restore.className = 'zen-restore';
  restore.setAttribute('aria-label', 'Show top and status bars');
  restore.title = 'Show bars (Esc)';
  restore.hidden = !isZen();
  (document.body || document.documentElement).appendChild(restore);

  function onRestore() {
    setZen(false);
  }

  function onDocumentClick() {
    if (!isZen()) return;
    if (document.documentElement.dataset.modal === 'true') return;
    setZen(false);
  }

  const offZen = emitter.on('zen:change', ({ zen }) => {
    restore.hidden = !zen;
    if (zen && drawer && typeof drawer.close === 'function') drawer.close();
  });

  restore.addEventListener('click', onRestore);
  document.addEventListener('click', onDocumentClick, true);

  return {
    el: restore,
    restore: () => setZen(false),
    destroy() {
      offZen();
      restore.removeEventListener('click', onRestore);
      document.removeEventListener('click', onDocumentClick, true);
      restore.remove();
    },
  };
}
