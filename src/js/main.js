/**
 * main.js — composition root. Stages 1–2: persists UI config, mounts the
 * editor core, and exposes a tiny debug/native bridge on window.__pureline.
 * Later stages wire modes, HUD, storage and audio here.
 */

import { store } from './core/store.js';
import { Editor } from './editor/Editor.js';

function boot() {
  store.init();
  document.execCommand('defaultParagraphSeparator', false, 'p');

  const article = document.getElementById('editor');
  const editor = article ? new Editor(article) : null;

  window.__pureline = {
    editor,
    getText: () => (editor ? editor.getText() : ''),
    setText: (text) => {
      if (editor) editor.setText(String(text == null ? '' : text));
    },
  };

  document.documentElement.dataset.booted = 'true';
}

boot();
