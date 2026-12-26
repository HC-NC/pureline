/**
 * statusbar.js — minimal bottom metrics bar (words · chars · paragraphs ·
 * reading time). Lives inside the .app frame so it tracks visualViewport and
 * rides above the iOS keyboard. Purely presentational: pointer-events: none.
 */

import { emitter } from '../core/emitter.js';
import { store } from '../core/store.js';
import { computeStats, formatStats } from '../editor/stats.js';
import { createSessionTracker, formatSessionStats } from '../editor/session-stats.js';

export function attachStatusbar({ editor, store: configStore = store } = {}) {
  const app = document.getElementById('app');
  let el = document.getElementById('statusbar');
  if (!el) {
    el = document.createElement('footer');
    el.id = 'statusbar';
    el.className = 'statusbar';
    el.setAttribute('aria-hidden', 'true');
    (app || document.body).appendChild(el);
  }
  let textEl = el.querySelector('.statusbar__text');
  if (!textEl) {
    textEl = document.createElement('span');
    textEl.className = 'statusbar__text';
    el.append(textEl);
  }

  let frame = 0;
  const tracker = createSessionTracker();

  function currentText() {
    if (editor && typeof editor.getPlainText === 'function') return editor.getPlainText();
    if (editor && typeof editor.getText === 'function') return editor.getText();
    const article = document.getElementById('editor');
    return article ? article.innerText : '';
  }

  function render() {
    frame = 0;
    const text = currentText();
    let line = formatStats(computeStats(text));
    if (configStore.get('sessionStats')) {
      line += ` \u00b7 ${formatSessionStats(tracker.snapshot(text))}`;
    }
    textEl.textContent = line;
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(render);
  }

  function syncVisibility(config = configStore.get()) {
    el.dataset.visible = config && config.statusBar === false ? 'false' : 'true';
  }

  const offs = [
    emitter.on('editor:change', () => {
      tracker.noteInput();
      schedule();
    }),
    emitter.on('editor:load', () => {
      tracker.reset(currentText());
      schedule();
    }),
    emitter.on('session-stats:reset', () => {
      tracker.reset(currentText());
      schedule();
    }),
    emitter.on('config', (config) => {
      syncVisibility(config);
      schedule();
    }),
  ];

  tracker.reset(currentText());
  syncVisibility();
  render();

  return {
    el,
    render,
    destroy() {
      if (frame) window.cancelAnimationFrame(frame);
      for (const off of offs) off();
    },
  };
}
