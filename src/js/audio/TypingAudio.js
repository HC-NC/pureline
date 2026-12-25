/**
 * TypingAudio.js — procedural keystroke sound with Web Audio.
 *
 * Nothing touches the audio system until the first user gesture unlocks the
 * context. At that point one shared white-noise buffer, a master chain and a
 * small pool of reusable filter/gain voices are built. A keystroke only
 * allocates a fresh AudioBufferSourceNode (single-use by design) and points
 * it at a pooled voice; envelopes and filter frequencies are rescheduled on
 * the existing nodes. Muting is persisted in the config store and reflected
 * live on the master gain.
 */

import { emitter } from '../core/emitter.js';
import { VOICE_PROFILES } from './voices.js';

const MASTER_LEVEL = 0.5;
const POOL_SIZE = 8;
const LAYER_COUNT = 3;
const NOISE_SECONDS = 0.6;
const LOOKAHEAD = 0.002;

const KEY_KINDS = {
  Enter: 'enter',
  Backspace: 'delete',
  Delete: 'delete',
  Tab: 'tab',
};

function createNoiseBuffer(ctx) {
  const sampleRate = ctx.sampleRate || 44100;
  const frames = Math.max(1, Math.floor(sampleRate * NOISE_SECONDS));
  const buffer = ctx.createBuffer(1, frames, sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i += 1) data[i] = Math.random() * 2 - 1;
  return buffer;
}

export class TypingAudio {
  constructor({ editor = null, store = null } = {}) {
    this.editor = editor;
    this.store = store;
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.voices = [];
    this.unavailable = false;
    this.destroyed = false;
    this.muted = Boolean(store && store.get('muted'));

    this._onGesture = () => this.unlock();
    this._onKeyDown = (event) => this.handleKeyDown(event);
    this._offs = [];
    this._install();
  }

  _install() {
    const passiveCapture = { capture: true, passive: true };
    window.addEventListener('pointerdown', this._onGesture, passiveCapture);
    window.addEventListener('mousedown', this._onGesture, passiveCapture);
    window.addEventListener('touchstart', this._onGesture, passiveCapture);
    window.addEventListener('keydown', this._onGesture, passiveCapture);
    if (this.editor) this.editor.addEventListener('keydown', this._onKeyDown);
    this._offs.push(emitter.on('config', (config) => this.setMuted(Boolean(config.muted))));
  }

  /** Creates/resumes the AudioContext from a user gesture. */
  unlock() {
    if (this.destroyed || this.unavailable) return false;
    try {
      if (!this.ctx) this._initContext();
      if (!this.ctx) return false;
      if (this.ctx.state === 'suspended' && typeof this.ctx.resume === 'function') {
        const pending = this.ctx.resume();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      }
      return true;
    } catch (err) {
      this.unavailable = true;
      return false;
    }
  }

  _initContext() {
    const Ctor = typeof window !== 'undefined'
      ? window.AudioContext || window.webkitAudioContext
      : null;
    if (typeof Ctor !== 'function') {
      this.unavailable = true;
      return;
    }
    const ctx = new Ctor();
    this.ctx = ctx;
    this.noise = createNoiseBuffer(ctx);
    this._buildMaster(ctx);
    this._buildVoices(ctx);
  }

  _buildMaster(ctx) {
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : MASTER_LEVEL;
    this.master = master;
    if (typeof ctx.createDynamicsCompressor === 'function') {
      const comp = ctx.createDynamicsCompressor();
      if (comp.threshold) comp.threshold.value = -18;
      if (comp.knee) comp.knee.value = 18;
      if (comp.ratio) comp.ratio.value = 6;
      if (comp.attack) comp.attack.value = 0.002;
      if (comp.release) comp.release.value = 0.08;
      master.connect(comp);
      comp.connect(ctx.destination);
    } else {
      master.connect(ctx.destination);
    }
  }

  _buildVoices(ctx) {
    for (let i = 0; i < POOL_SIZE; i += 1) {
      const bus = ctx.createGain();
      bus.gain.value = 1;
      bus.connect(this.master);
      const layers = [];
      for (let j = 0; j < LAYER_COUNT; j += 1) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'bandpass';
        filter.frequency.value = 1000;
        filter.Q.value = 1;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        filter.connect(gain);
        gain.connect(bus);
        layers.push({ filter, gain });
      }
      this.voices.push({ bus, layers, source: null, busyUntil: 0 });
    }
  }

  setMuted(muted) {
    const next = Boolean(muted);
    const changed = this.muted !== next;
    this.muted = next;
    if (!changed || !this.ctx || !this.master) return;
    const now = this.ctx.currentTime || 0;
    const param = this.master.gain;
    if (typeof param.cancelScheduledValues === 'function') param.cancelScheduledValues(now);
    const target = next ? 0 : MASTER_LEVEL;
    if (typeof param.setTargetAtTime === 'function') param.setTargetAtTime(target, now, 0.015);
    else param.value = target;
  }

  handleKeyDown(event) {
    if (this.destroyed || this.muted || !event) return;
    if (event.isComposing || event.keyCode === 229) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key;
    if (!key) return;

    let kind = null;
    if (key.length === 1) kind = key === ' ' ? 'space' : 'key';
    else if (Object.prototype.hasOwnProperty.call(KEY_KINDS, key)) kind = KEY_KINDS[key];
    if (!kind) return;

    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state === 'closed') return;
    this._play(kind, key);
  }

  _play(kind, key) {
    const ctx = this.ctx;
    const profile = VOICE_PROFILES[kind] || VOICE_PROFILES.key;
    const t0 = (ctx.currentTime || 0) + LOOKAHEAD;

    // Per-key pitch class + per-press jitter gives every press a natural
    // signature without touching the profile objects.
    let keyTone = 0;
    if (kind === 'key' && key && key.length === 1) {
      keyTone = ((key.charCodeAt(0) % 9) - 4) * 0.007;
    }
    const tone = 1 + (Math.random() * 2 - 1) * 0.055 + keyTone;
    const gainScale = 0.92 + Math.random() * 0.16;

    let voice = null;
    for (let i = 0; i < this.voices.length; i += 1) {
      const candidate = this.voices[i];
      if (candidate.busyUntil <= t0) {
        voice = candidate;
        break;
      }
      if (!voice || candidate.busyUntil < voice.busyUntil) voice = candidate;
    }
    if (!voice) return;

    if (voice.source && voice.busyUntil > t0) {
      try { voice.source.stop(t0); } catch (err) { /* already stopped */ }
    }

    const source = ctx.createBufferSource();
    source.buffer = this.noise;

    const layers = profile.layers;
    for (let i = 0; i < layers.length && i < voice.layers.length; i += 1) {
      const def = layers[i];
      const slot = voice.layers[i];
      const frequency = Math.max(40, def.frequency * tone);
      slot.filter.frequency.setValueAtTime(frequency, t0);
      slot.filter.Q.setValueAtTime(def.q, t0);

      const env = slot.gain.gain;
      env.cancelScheduledValues(t0);
      env.setValueAtTime(0.0001, t0);
      env.linearRampToValueAtTime(def.gain * gainScale, t0 + def.attack);
      env.exponentialRampToValueAtTime(0.0001, t0 + def.decay);
      source.connect(slot.filter);
    }

    const maxOffset = Math.max(0, this.noise.duration - profile.duration);
    const offset = Math.random() * maxOffset;
    source.start(t0, offset, profile.duration);
    voice.source = source;
    voice.busyUntil = t0 + profile.duration + 0.02;
  }

  destroy() {
    if (this.destroyed) return;
    this.destroyed = true;
    const passiveCapture = { capture: true, passive: true };
    window.removeEventListener('pointerdown', this._onGesture, passiveCapture);
    window.removeEventListener('mousedown', this._onGesture, passiveCapture);
    window.removeEventListener('touchstart', this._onGesture, passiveCapture);
    window.removeEventListener('keydown', this._onGesture, passiveCapture);
    if (this.editor) this.editor.removeEventListener('keydown', this._onKeyDown);
    for (const off of this._offs.splice(0)) off();
    if (this.ctx && typeof this.ctx.close === 'function' && this.ctx.state !== 'closed') {
      try {
        const pending = this.ctx.close();
        if (pending && typeof pending.catch === 'function') pending.catch(() => {});
      } catch (err) { /* ignore */ }
    }
    this.ctx = null;
    this.master = null;
    this.noise = null;
    this.voices = [];
  }
}
