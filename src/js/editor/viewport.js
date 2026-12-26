/**
 * viewport.js — mirrors window.visualViewport into CSS custom properties on
 * :root so the app frame follows the iOS on-screen keyboard:
 *
 *   --vvh : visual viewport height (px)
 *   --vvw : visual viewport width (px)
 *   --vv-top : visual viewport offsetTop (px)
 *
 * Also toggles data-keyboard="true" on <html> while the on-screen keyboard
 * shrinks the visual viewport below its resting height, so CSS can drop the
 * bottom safe-area inset above the keyboard.
 *
 * Emits 'viewport:resize' { height, width, top } on the shared bus after each
 * update (coalesced to one animation frame). Once the geometry stops changing
 * for SETTLE_MS it also emits 'viewport:settled' { height, width, top } so
 * listeners can recompute layout after iOS has finished its multi-step
 * keyboard animation.
 */

import { emitter } from '../core/emitter.js';

const KEYBOARD_GAP = 80;
const SETTLE_MS = 120;

export function attachViewport() {
  const root = document.documentElement;
  const vv = window.visualViewport;
  let frame = 0;
  let baseline = 0;
  let settleTimer = 0;
  let lastGeometry = '';

  function apply() {
    frame = 0;
    const height = Math.round(vv ? vv.height : window.innerHeight);
    const width = Math.round(vv ? vv.width : window.innerWidth);
    const top = Math.round(vv ? vv.offsetTop : 0);
    const layoutHeight = Math.round(window.innerHeight);
    if (!baseline) baseline = layoutHeight;
    const keyboard = Boolean(vv) && height < baseline - KEYBOARD_GAP;
    if (keyboard) root.dataset.keyboard = 'true';
    else delete root.dataset.keyboard;
    if (!keyboard && layoutHeight > baseline) baseline = layoutHeight;
    root.style.setProperty('--vvh', `${height}px`);
    root.style.setProperty('--vvw', `${width}px`);
    root.style.setProperty('--vv-top', `${top}px`);
    const detail = { height, width, top };
    emitter.emit('viewport:resize', detail);

    const geometry = `${height}:${width}:${top}:${keyboard ? 1 : 0}`;
    if (geometry === lastGeometry) return;
    lastGeometry = geometry;
    if (settleTimer) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      settleTimer = 0;
      emitter.emit('viewport:settled', detail);
    }, SETTLE_MS);
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(apply);
  }

  if (vv) {
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
  }
  function onOrientationChange() {
    baseline = 0;
    schedule();
  }
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', onOrientationChange);

  apply();

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    if (settleTimer) window.clearTimeout(settleTimer);
    settleTimer = 0;
    if (vv) {
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
    }
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', onOrientationChange);
  };
}
