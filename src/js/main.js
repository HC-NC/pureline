/**
 * main.js — composition root. Stage 1: applies persisted config and guarantees
 * the editor starts with one paragraph. Later stages wire editor, modes, HUD,
 * storage and audio here.
 */

import { store } from './core/store.js';

function ensureFirstParagraph(editor) {
  if (editor.querySelector(':scope > p')) return;
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  editor.appendChild(p);
}

function boot() {
  store.init();
  const editor = document.getElementById('editor');
  if (editor) ensureFirstParagraph(editor);
  document.documentElement.dataset.booted = 'true';
}

boot();
