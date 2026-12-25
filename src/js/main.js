/**
 * main.js — composition root. Wires config, editor core, viewport/typewriter,
 * focus tracking, HUD, shortcuts, modes, storage/autosave, the Scriptable
 * bridge and procedural typing audio.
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
import { installStorageBridge } from './storage/bridge.js';
import { attachDocumentSession } from './storage/autosave.js';
import { TypingAudio } from './audio/TypingAudio.js';

function boot() {
  store.init();
  applyModeClasses(store.get());
  emitter.on('config', (config) => applyModeClasses(config));

  document.execCommand('defaultParagraphSeparator', false, 'p');

  const article = document.getElementById('editor');
  const scroller = document.getElementById('scroller');
  const editor = article ? new Editor(article) : null;

  // Shared debug/IPC surface. The Scriptable adapter attaches push/pull
  // handlers here while the bridge is installed.
  const pureline = (window.__pureline = window.__pureline || {});
  pureline.pull = () => (editor ? editor.getText() : '');
  pureline.getText = () => (editor ? editor.getText() : '');
  pureline.setText = (text) => {
    if (editor) editor.setText(String(text == null ? '' : text));
  };

  const bridge = installStorageBridge();

  const actions = {
    new: () => {},
    open: () => {},
    save: () => {},
    theme: () => toggleTheme(),
    focus: () => toggleFocus(),
    audio: () => toggleAudio(),
  };

  attachViewport();
  let typewriter = null;
  const audio = article ? new TypingAudio({ editor: article, store }) : null;
  if (article) {
    attachFocus(article);
    if (scroller) typewriter = attachTypewriter({ editor: article, scroller, store });
  }

  const hud = attachHud({ actions });
  if (hud) hud.setSaveState('new');
  attachShortcuts({ actions, hideHud: () => hud && hud.hide() });

  let session = null;
  if (editor) {
    session = attachDocumentSession({ editor, hud, bridge });
    actions.new = () => session.new();
    actions.open = () => session.open();
    actions.save = () => session.save();
  }

  Object.assign(pureline, {
    editor,
    hud,
    actions,
    typewriter,
    bridge,
    session,
    audio,
    store,
  });

  if (session) session.restore();

  document.documentElement.dataset.booted = 'true';
  // The editor is hidden until boot completes, so focus must wait for it.
  if (editor) editor.focusFirstParagraph();
}

boot();
