/**
 * emitter.js — tiny synchronous event bus.
 * Listeners are isolated: one throwing listener never blocks the others.
 */

const listeners = new Map();

function on(type, listener) {
  let set = listeners.get(type);
  if (!set) {
    set = new Set();
    listeners.set(type, set);
  }
  set.add(listener);
  return () => off(type, listener);
}

function off(type, listener) {
  const set = listeners.get(type);
  if (set) set.delete(listener);
}

function emit(type, detail) {
  const set = listeners.get(type);
  if (!set) return;
  for (const listener of Array.from(set)) {
    try {
      listener(detail);
    } catch (err) {
      console.error(`pureline: listener for "${type}" failed`, err);
    }
  }
}

export const emitter = { on, off, emit };
