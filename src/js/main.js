/**
 * main.js — composition root. Wires config, editor core, viewport/typewriter,
 * focus tracking, top bar/drawers/settings, shortcuts, modes, storage/autosave,
 * the Scriptable bridge and procedural typing audio.
 */

import { store } from './core/store.js';
import { emitter } from './core/emitter.js';
import { Editor } from './editor/Editor.js';
import { attachViewport } from './editor/viewport.js';
import { attachTypewriter } from './editor/typewriter.js';
import { attachFocus } from './editor/focus.js';
import { attachTopbar } from './ui/topbar.js';
import { attachDrawer } from './ui/drawer.js';
import { attachDrawerGestures } from './ui/drawer-gestures.js';
import { attachFilesPanel } from './ui/files-panel.js';
import { attachSettingsPanel } from './ui/settings-panel.js';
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
    saveAs: () => {},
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

  const drawer = attachDrawer({
    panels: {
      files: document.getElementById('drawer-files'),
      settings: document.getElementById('drawer-settings'),
    },
    scrim: document.getElementById('drawer-scrim'),
    editor: article,
  });

  const topbar = attachTopbar({
    onToggle: (side, options) => drawer.toggle(side, options),
  });
  if (topbar) topbar.setSaveState('new');

  const filesPanel = attachFilesPanel({
    container: document.getElementById('files-panel'),
    actions,
    close: () => drawer.close(),
  });
  const settingsPanel = attachSettingsPanel({
    container: document.getElementById('settings-panel'),
  });

  const gestures = attachDrawerGestures({
    drawer,
    zones: {
      files: document.getElementById('hotzone-left'),
      settings: document.getElementById('hotzone-right'),
    },
    panels: {
      files: document.getElementById('drawer-files'),
      settings: document.getElementById('drawer-settings'),
    },
  });

  attachShortcuts({ actions, onEscape: () => drawer.close() });

  let session = null;
  if (editor) {
    session = attachDocumentSession({ editor, hud: topbar, bridge });
    actions.new = () => session.new();
    actions.open = () => session.open();
    actions.save = () => session.save();
    actions.saveAs = () => session.saveAs();
  }

  Object.assign(pureline, {
    editor,
    topbar,
    drawer,
    filesPanel,
    settingsPanel,
    gestures,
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
