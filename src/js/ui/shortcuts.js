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

function matchesLetter(event, letter) {
  const key = (event.key || '').toLowerCase();
  if (key === letter) return true;
  return (event.code || '') === `Key${letter.toUpperCase()}`;
}

export function attachShortcuts({ actions = {}, onEscape } = {}) {
  const onKeyDown = (event) => {
    if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
    if (document.documentElement.dataset.modal === 'true') return;

    if (event.key === 'Escape' && !event.metaKey && !event.ctrlKey && !event.altKey) {
      if (typeof onEscape === 'function') onEscape();
      return;
    }

    const key = (event.key || '').toLowerCase();
    if (event.altKey && !event.metaKey && !event.ctrlKey && matchesLetter(event, 'n')) {
      event.preventDefault();
      if (typeof actions.new === 'function') actions.new();
      return;
    }

    const mod = event.metaKey || event.ctrlKey;
    if (!mod || event.altKey) return;

    if (matchesLetter(event, 's')) {
      event.preventDefault();
      if (typeof actions.save === 'function') actions.save();
      return;
    }
    if (matchesLetter(event, 'o')) {
      event.preventDefault();
      if (typeof actions.open === 'function') actions.open();
      return;
    }
    if (matchesLetter(event, 'f') && !event.shiftKey) {
      event.preventDefault();
      if (typeof actions.find === 'function') actions.find();
      return;
    }
    const target = event.target;
    const inEditor = !target || target === document.body
      || (target.closest && Boolean(target.closest('#editor')));
    if (inEditor && typeof actions.format === 'function') {
      if (event.shiftKey && matchesLetter(event, 'h')) {
        event.preventDefault();
        event.stopPropagation();
        actions.format('accent');
        return;
      }
      if (!event.shiftKey) {
        const mark = matchesLetter(event, 'b') ? 'bold'
          : matchesLetter(event, 'i') ? 'italic'
            : matchesLetter(event, 'u') ? 'underline'
              : null;
        if (mark) {
          event.preventDefault();
          event.stopPropagation();
          actions.format(mark);
          return;
        }
      }
    }
    if (!event.shiftKey) return;

    if (matchesLetter(event, 'n')) {
      event.preventDefault();
      if (typeof actions.new === 'function') actions.new();
      return;
    }
    if (matchesLetter(event, 'f')) {
      event.preventDefault();
      toggleFocus();
      return;
    }
    if (matchesLetter(event, 't')) {
      event.preventDefault();
      toggleTypewriter();
      return;
    }
    if (matchesLetter(event, 'd')) {
      event.preventDefault();
      toggleTheme();
      return;
    }
    if (matchesLetter(event, 'm')) {
      event.preventDefault();
      toggleAudio();
      return;
    }
    switch (key) {
      case '.':
      case '>':
        event.preventDefault();
        toggleZen();
        break;
      default:
        break;
    }
  };

  window.addEventListener('keydown', onKeyDown, true);
  return () => window.removeEventListener('keydown', onKeyDown, true);
}
