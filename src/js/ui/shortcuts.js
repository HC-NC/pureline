/**
 * shortcuts.js — keyboard map (Cmd on Apple platforms, Ctrl elsewhere).
 *
 *   Mod+S          save now
 *   Mod+O          open file
 *   Mod+F          find & replace
 *   Mod+B/I/U      bold / italic / underline
 *   Mod+Shift+H    accent text
 *   Alt+N          new file
 *   Mod+Shift+N    new file
 *   Mod+Shift+F    toggle focus mode
 *   Mod+Shift+T    toggle typewriter mode
 *   Mod+Shift+.    toggle reading (zen) mode — both bars hidden
 *   Mod+Shift+D    cycle theme presets (light → paper → dark → oled)
 *   Mod+Shift+M    toggle typing audio (mute)
 *   Escape         close the topmost dialog/drawer (handled by onEscape)
 */

import { toggleAudio, toggleFocus, toggleTypewriter, toggleZen } from './modes.js';
import { toggleTheme } from './theme.js';

export function attachShortcuts({ actions = {}, onEscape } = {}) {
  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (document.documentElement.dataset.modal === 'true') return;

    if (event.key === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (typeof onEscape === 'function') onEscape();
      return;
    }

    const key = (event.key || '').toLowerCase();
    if (event.altKey && !event.metaKey && !event.ctrlKey && key === 'n') {
      event.preventDefault();
      if (typeof actions.new === 'function') actions.new();
      return;
    }

    const mod = event.metaKey || event.ctrlKey;
    if (!mod || event.altKey) return;

    if (key === 's') {
      event.preventDefault();
      if (typeof actions.save === 'function') actions.save();
      return;
    }
    if (key === 'o') {
      event.preventDefault();
      if (typeof actions.open === 'function') actions.open();
      return;
    }
    if (key === 'f' && !event.shiftKey) {
      event.preventDefault();
      if (typeof actions.find === 'function') actions.find();
      return;
    }
    const target = event.target;
    const inEditor = !target || target === document.body
      || (target.closest && Boolean(target.closest('#editor')));
    if (inEditor && typeof actions.format === 'function') {
      if (event.shiftKey && key === 'h') {
        event.preventDefault();
        actions.format('accent');
        return;
      }
      if (!event.shiftKey) {
        const mark = key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'u' ? 'underline' : null;
        if (mark) {
          event.preventDefault();
          actions.format(mark);
          return;
        }
      }
    }
    if (!event.shiftKey) return;

    switch (key) {
      case 'n':
        event.preventDefault();
        if (typeof actions.new === 'function') actions.new();
        break;
      case 'f':
        event.preventDefault();
        toggleFocus();
        break;
      case 't':
        event.preventDefault();
        toggleTypewriter();
        break;
      case 'd':
        event.preventDefault();
        toggleTheme();
        break;
      case 'm':
        event.preventDefault();
        toggleAudio();
        break;
      case '.':
      case '>':
        event.preventDefault();
        toggleZen();
        break;
      default:
        break;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  return () => window.removeEventListener('keydown', onKeyDown);
}
