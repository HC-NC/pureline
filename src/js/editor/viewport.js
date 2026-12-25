/**
 * viewport.js — mirrors window.visualViewport into CSS custom properties on
 * :root so the app frame follows the iOS on-screen keyboard:
 *
 *   --vvh : visual viewport height (px)
 *   --vvw : visual viewport width (px)
 *   --vv-top : visual viewport offsetTop (px)
 *
 * Emits 'viewport:resize' { height, width, top } on the shared bus after each
 * update (coalesced to one animation frame).
 */

import { emitter } from '../core/emitter.js';

export function attachViewport() {
  const root = document.documentElement;
  const vv = window.visualViewport;
  let frame = 0;

  function apply() {
    frame = 0;
    const height = Math.round(vv ? vv.height : window.innerHeight);
    const width = Math.round(vv ? vv.width : window.innerWidth);
    const top = Math.round(vv ? vv.offsetTop : 0);
    root.style.setProperty('--vvh', `${height}px`);
    root.style.setProperty('--vvw', `${width}px`);
    root.style.setProperty('--vv-top', `${top}px`);
    emitter.emit('viewport:resize', { height, width, top });
  }

  function schedule() {
    if (frame) return;
    frame = window.requestAnimationFrame(apply);
  }

  if (vv) {
    vv.addEventListener('resize', schedule);
    vv.addEventListener('scroll', schedule);
  }
  window.addEventListener('resize', schedule);
  window.addEventListener('orientationchange', schedule);

  apply();

  return () => {
    if (frame) window.cancelAnimationFrame(frame);
    if (vv) {
      vv.removeEventListener('resize', schedule);
      vv.removeEventListener('scroll', schedule);
    }
    window.removeEventListener('resize', schedule);
    window.removeEventListener('orientationchange', schedule);
  };
}
