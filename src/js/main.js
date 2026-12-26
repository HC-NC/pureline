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
import { attachStatusbar } from './ui/statusbar.js';
import { attachDrawer } from './ui/drawer.js';
import { attachDrawerGestures } from './ui/drawer-gestures.js';
import { attachFilesPanel } from './ui/files-panel.js';
import { attachSettingsPanel } from './ui/settings-panel.js';
import { attachFindBar } from './ui/find.js';
import { attachContextMenu } from './ui/context-menu.js';
import { attachZen } from './ui/zen.js';
import { attachShortcuts } from './ui/shortcuts.js';
import { applyModeClasses, isZen, setZen, toggleAudio, toggleFocus, toggleTypewriter } from './ui/modes.js';
import { toggleTheme } from './ui/theme.js';
import { installStorageBridge } from './storage/bridge.js';
import { attachDocumentSession } from './storage/document-session.js';
import { createDraftStore } from './storage/draft.js';
import { attachRecent } from './storage/recent.js';
import { confirmRecovery, confirmUnsaved } from './ui/dialog.js';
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
  const recentStore = attachRecent({ bridge });
  let draftStorage = null;
  try {
    draftStorage = window.localStorage;
  } catch (err) {
    draftStorage = null;
  }
  const draft = createDraftStore({ bridge, storage: draftStorage });

  const actions = {
    new: () => {},
    open: () => {},
    save: () => {},
    saveAs: () => {},
    theme: () => toggleTheme(),
    focus: () => toggleFocus(),
    audio: () => toggleAudio(),
    find: () => {},
    format: (mark) => { if (editor) editor.toggleMark(mark); },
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

  const zen = attachZen({ drawer });
  const statusbar = attachStatusbar({ editor, store });
  const findBar = attachFindBar({ editor });
  if (findBar) actions.find = () => findBar.toggle();
  const contextMenu = attachContextMenu({
    editor: article,
    editorApi: editor,
    onFormat: (mark) => { if (editor) editor.toggleMark(mark); },
    onFind: (options) => { if (findBar) findBar.open(options); },
  });

  let session = null;
  const recentUi = {
    list: () => recentStore.list(),
    open: (id) => (session ? session.openRecent(id) : null),
    remove: (id) => recentStore.remove(id),
  };
  const filesPanel = attachFilesPanel({
    container: document.getElementById('files-panel'),
    actions,
    close: () => drawer.close(),
    recent: recentUi,
  });
  const settingsPanel = attachSettingsPanel({
    container: document.getElementById('settings-panel'),
    bridge,
    close: () => drawer.close(),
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

  attachShortcuts({
    actions,
    onEscape: () => {
      if (findBar && findBar.close()) return;
      if (isZen()) {
        setZen(false);
        return;
      }
      drawer.close();
    },
  });

  let restoreReady = false;
  const queuedCaptures = [];

  if (editor) {
    const promptUnsaved = (info) => {
      drawer.close();
      return confirmUnsaved(info);
    };
    const promptRecovery = (info) => {
      drawer.close();
      return confirmRecovery(info);
    };
    session = attachDocumentSession({
      editor,
      topbar,
      bridge,
      draft,
      recent: recentStore,
      store,
      promptUnsaved,
      promptRecovery,
    });
    actions.new = () => session.new();
    actions.open = () => session.open();
    actions.save = () => session.save();
    actions.saveAs = () => session.saveAs();

    // Share Sheet / Shortcuts captures wait for restore() so appends land in
    // the restored document rather than being overwritten by it.
    if (bridge && typeof bridge.onCapture === 'function') {
      bridge.onCapture((capture) => {
        if (!restoreReady) {
          queuedCaptures.push(capture);
          return;
        }
        session.capture(capture);
      });
    }
  }

  Object.assign(pureline, {
    editor,
    topbar,
    statusbar,
    drawer,
    filesPanel,
    settingsPanel,
    findBar,
    contextMenu,
    zen,
    gestures,
    actions,
    typewriter,
    bridge,
    session,
    draft,
    recent: recentStore,
    audio,
    store,
  });

  recentStore.init();
  if (session) {
    Promise.resolve(session.restore())
      .catch(() => {})
      .then(() => {
        restoreReady = true;
        for (const capture of queuedCaptures.splice(0)) session.capture(capture);
      });
  }

  document.documentElement.dataset.booted = 'true';
  // The editor is hidden until boot completes, so focus must wait for it.
  if (editor) editor.focusFirstParagraph();
}

boot();
