/**
 * main.js — composition root. Wires config, editor core, viewport/typewriter,
 * focus tracking, HUD, shortcuts and modes. Storage (Stage 4), the Scriptable
 * bridge (Stage 5) and typing audio (Stage 6) plug in here afterwards.
 */

import { store } from './core/store.js';
import { emitter } from './core/emitter.js';
import { Editor } from './editor/Editor.js';
import { attachViewport } from './editor/viewport.js';
import { attachTypewriter } from './editor/typewriter.js';
import { attachFocus } from './editor/focus.js';
import { attachHud } from './ui/hud.js';
import { attachShortcuts } from './ui/shortcuts.js';
import { applyModeClasses, toggleAudio, toggleFocus, toggleTypewriter } from './ui/modes.js';
import { toggleTheme } from './ui/theme.js';

function boot() {
  store.init();
  applyModeClasses(store.get());
  emitter.on('config', (config) => applyModeClasses(config));

  document.execCommand('defaultParagraphSeparator', false, 'p');

  const article = document.getElementById('editor');
  const scroller = document.getElementById('scroller');
  const editor = article ? new Editor(article) : null;

  const actions = {
    open: () => {},
    save: () => {},
    theme: () => toggleTheme(),
    focus: () => toggleFocus(),
    audio: () => toggleAudio(),
  };

  attachViewport();
  let typewriter = null;
  if (article) {
    attachFocus(article);
    if (scroller) typewriter = attachTypewriter({ editor: article, scroller, store });
  }

  const hud = attachHud({ actions });
  if (hud) hud.setSaveState('new');
  attachShortcuts({ actions, hideHud: () => hud && hud.hide() });

  window.__pureline = {
    editor,
    hud,
    actions,
    typewriter,
    getText: () => (editor ? editor.getText() : ''),
    setText: (text) => {
      if (editor) editor.setText(String(text == null ? '' : text));
    },
  };

  document.documentElement.dataset.booted = 'true';
}

boot();
