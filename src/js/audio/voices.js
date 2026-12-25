/**
 * voices.js — switch profiles for the procedural keyboard synthesiser.
 *
 * Every press is built from the same shared white-noise buffer, sculpted by
 * three parallel band-pass stages: a fast high "click", a mid "tap" and a
 * low "thock". The profiles below only describe frequencies, envelopes and
 * relative gains; TypingAudio applies per-key and per-press variation without
 * allocating anything on the typing hot path.
 */

export const VOICE_PROFILES = {
  key: {
    duration: 0.1,
    layers: [
      { frequency: 2650, q: 1.25, gain: 0.42, attack: 0.002, decay: 0.022 },
      { frequency: 1050, q: 1.05, gain: 0.26, attack: 0.003, decay: 0.038 },
      { frequency: 315, q: 0.9, gain: 0.4, attack: 0.004, decay: 0.065 },
    ],
  },
  space: {
    duration: 0.13,
    layers: [
      { frequency: 1750, q: 1.1, gain: 0.36, attack: 0.003, decay: 0.028 },
      { frequency: 720, q: 0.95, gain: 0.3, attack: 0.004, decay: 0.05 },
      { frequency: 205, q: 0.85, gain: 0.52, attack: 0.005, decay: 0.085 },
    ],
  },
  enter: {
    duration: 0.14,
    layers: [
      { frequency: 2100, q: 1.2, gain: 0.4, attack: 0.002, decay: 0.03 },
      { frequency: 840, q: 0.95, gain: 0.33, attack: 0.004, decay: 0.055 },
      { frequency: 240, q: 0.8, gain: 0.55, attack: 0.005, decay: 0.095 },
    ],
  },
  delete: {
    duration: 0.085,
    layers: [
      { frequency: 3100, q: 1.35, gain: 0.4, attack: 0.0015, decay: 0.019 },
      { frequency: 1300, q: 1.05, gain: 0.22, attack: 0.002, decay: 0.03 },
      { frequency: 380, q: 0.9, gain: 0.28, attack: 0.003, decay: 0.048 },
    ],
  },
  tab: {
    duration: 0.095,
    layers: [
      { frequency: 2350, q: 1.25, gain: 0.38, attack: 0.002, decay: 0.024 },
      { frequency: 920, q: 1, gain: 0.28, attack: 0.003, decay: 0.042 },
      { frequency: 270, q: 0.9, gain: 0.36, attack: 0.004, decay: 0.07 },
    ],
  },
};
