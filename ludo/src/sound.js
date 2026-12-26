// Small synthesized sounds (no audio files).
import { audioCtx, bus, settings, setSetting } from './audio.js?v=91';
export const sound = { get on() { return settings.sfxOn; } };

function ac() {
  const a = audioCtx();
  if (!a || !settings.sfxOn) return null;
  return a;
}

function tone(freq, dur, { type = 'sine', vol = 0.18, at = 0, slide = 0 } = {}) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  o.connect(g).connect(bus.sfx);
  o.start(t); o.stop(t + dur + 0.02);
}

function noise(dur, { vol = 0.15, at = 0, freq = 1800 } = {}) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + at;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource(); src.buffer = buf;
  const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = a.createGain(); g.gain.value = vol;
  src.connect(f).connect(g).connect(bus.sfx);
  src.start(t);
}

// a big cobra: a breathy hiss with a soft rattle and a low growl that keeps going
// until fadeOut() lets it die away slowly
function cobraHiss() {
  const a = ac(); if (!a) return { fadeOut() {}, swell() {} };
  const t = a.currentTime;
  const len = Math.floor(a.sampleRate * 2);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource(); src.buffer = buf; src.loop = true;
  const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2600;
  const bp = a.createBiquadFilter(); bp.type = 'peaking'; bp.frequency.value = 6200; bp.gain.value = 8; bp.Q.value = 0.9;
  const trem = a.createGain(); trem.gain.value = 0.75;
  const lfo = a.createOscillator(); lfo.frequency.value = 6.5;
  const lfoAmt = a.createGain(); lfoAmt.gain.value = 0.25;
  lfo.connect(lfoAmt).connect(trem.gain);
  const out = a.createGain();
  out.gain.setValueAtTime(0.0001, t);
  out.gain.exponentialRampToValueAtTime(0.26, t + 0.35);
  // the growl underneath
  const g1 = a.createOscillator(); g1.type = 'sawtooth'; g1.frequency.setValueAtTime(58, t); g1.frequency.linearRampToValueAtTime(74, t + 0.6);
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 260;
  const gg = a.createGain(); gg.gain.value = 0.18;
  src.connect(hp).connect(bp).connect(trem).connect(out);
  g1.connect(lp).connect(gg).connect(out);
  out.connect(bus.sfx);
  src.start(t); lfo.start(t); g1.start(t);
  let ended = false;
  const stopAt = at => { try { src.stop(at); lfo.stop(at); g1.stop(at); } catch {} };
  return {
    // louder for the strike
    swell() { if (ended) return; const n = a.currentTime; out.gain.cancelScheduledValues(n); out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), n); out.gain.linearRampToValueAtTime(0.34, n + 0.08); lfo.frequency.setValueAtTime(11, n); },
    // dies away slowly while the snake leaves
    fadeOut(ms = 1500) {
      if (ended) return; ended = true;
      const n = a.currentTime, end = n + ms / 1000;
      out.gain.cancelScheduledValues(n);
      out.gain.setValueAtTime(Math.max(0.0001, out.gain.value), n);
      out.gain.exponentialRampToValueAtTime(0.0001, end);
      lfo.frequency.linearRampToValueAtTime(3, end);
      g1.frequency.linearRampToValueAtTime(40, end);
      stopAt(end + 0.05);
    },
  };
}

// v33: sounds for things thrown at a player's picture
function wobble(f0, f1, dur, { type = 'sine', vol = 0.12, at = 0, rate = 9, depth = 30 } = {}) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + at;
  const o = a.createOscillator(), g = a.createGain(), l = a.createOscillator(), la = a.createGain();
  o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f1, t + dur);
  l.frequency.value = rate; la.gain.value = depth; l.connect(la).connect(o.frequency);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.03); g.gain.setValueAtTime(vol, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
  o.connect(g).connect(bus.sfx); o.start(t); l.start(t); o.stop(t + dur + 0.02); l.stop(t + dur + 0.02);
}
function boom(at = 0) {
  const a = ac(); if (!a) return;
  const t = a.currentTime + at;
  const len = Math.floor(a.sampleRate * 1.1);
  const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.2);
  const src = a.createBufferSource(); src.buffer = buf;
  const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(2400, t); lp.frequency.exponentialRampToValueAtTime(180, t + 0.9);
  const g = a.createGain(); g.gain.value = 0.6;
  src.connect(lp).connect(g).connect(bus.sfx); src.start(t);
  tone(90, 0.7, { type: 'sine', vol: 0.45, at, slide: -50 });
}
export const throwSfx = {
  whoosh() { noise(0.32, { freq: 900, vol: 0.12 }); noise(0.22, { freq: 1900, vol: 0.06, at: 0.08 }); },
  egg() { noise(0.04, { freq: 3200, vol: 0.3 }); tone(500, 0.05, { type: 'triangle', vol: 0.1 }); noise(0.25, { freq: 700, vol: 0.28, at: 0.04 }); wobble(380, 220, 0.5, { type: 'sawtooth', vol: 0.05, at: 0.35, rate: 5, depth: 25 }); },
  bombFuse() { noise(0.7, { freq: 5200, vol: 0.09 }); },
  bomb() { boom(); for (let i = 0; i < 7; i++) noise(0.05, { at: 0.55 + i * 0.07 + Math.random() * 0.03, freq: 900 + Math.random() * 1200, vol: 0.12 }); },
  rebuild() { [520, 660, 880, 1170].forEach((f, i) => tone(f, 0.14, { type: 'triangle', vol: 0.09, at: i * 0.06 })); },
  tomato() { noise(0.2, { freq: 500, vol: 0.35 }); tone(160, 0.18, { type: 'sine', vol: 0.2, slide: -70 }); noise(0.12, { freq: 1400, vol: 0.12, at: 0.12 }); },
  slipper() { noise(0.05, { freq: 2200, vol: 0.5 }); tone(240, 0.08, { type: 'square', vol: 0.18, slide: -120 }); [2400, 2900, 2600, 3100].forEach((f, i) => tone(f, 0.09, { type: 'sine', vol: 0.05, at: 0.3 + i * 0.11, slide: -500 })); },
  cry() { wobble(620, 420, 0.7, { vol: 0.1, rate: 7, depth: 40 }); wobble(560, 360, 0.9, { vol: 0.09, at: 0.75, rate: 6, depth: 45 }); },
  angry() { wobble(110, 90, 0.8, { type: 'sawtooth', vol: 0.09, rate: 18, depth: 14 }); noise(0.4, { freq: 4800, vol: 0.06, at: 0.3 }); },
  kiss() { noise(0.03, { freq: 2600, vol: 0.25 }); tone(900, 0.06, { type: 'sine', vol: 0.12, slide: 500 }); [1320, 1760, 2090].forEach((f, i) => tone(f, 0.22, { type: 'triangle', vol: 0.06, at: 0.15 + i * 0.09 })); },
  laugh() { [0, 1, 2, 3, 4].forEach(i => wobble(700 - i * 30, 540 - i * 30, 0.12, { type: 'triangle', vol: 0.1, at: i * 0.15, rate: 30, depth: 60 })); },
  // v39: more things to throw
  cake() { noise(0.18, { freq: 420, vol: 0.32 }); tone(200, 0.16, { type: 'sine', vol: 0.18, slide: -90 }); wobble(520, 300, 0.35, { type: 'triangle', vol: 0.07, at: 0.3, rate: 14, depth: 50 }); },
  balloon() { noise(0.03, { freq: 4200, vol: 0.4 }); noise(0.45, { freq: 1100, vol: 0.3, at: 0.02 }); for (let i = 0; i < 5; i++) tone(1400 + Math.random() * 900, 0.05, { type: 'sine', vol: 0.05, at: 0.25 + i * 0.09, slide: -600 }); },
  snow() { noise(0.12, { freq: 3000, vol: 0.28 }); [2600, 3100, 3500].forEach((f, i) => tone(f, 0.18, { type: 'sine', vol: 0.05, at: 0.12 + i * 0.07 })); wobble(240, 210, 0.9, { type: 'square', vol: 0.04, at: 0.5, rate: 26, depth: 30 }); },
  banana() { tone(900, 0.5, { type: 'sine', vol: 0.12, at: 0.05, slide: -760 }); noise(0.1, { freq: 300, vol: 0.4, at: 0.6 }); tone(110, 0.16, { type: 'sine', vol: 0.25, at: 0.6, slide: -40 }); },
  pillow() { noise(0.16, { freq: 350, vol: 0.38 }); tone(140, 0.12, { type: 'sine', vol: 0.2 }); noise(0.6, { freq: 2600, vol: 0.03, at: 0.15 }); },
  buzz() { wobble(620, 680, 1.1, { type: 'sawtooth', vol: 0.035, rate: 22, depth: 40 }); },
  smack() { noise(0.05, { freq: 2400, vol: 0.45 }); tone(260, 0.07, { type: 'square', vol: 0.14, slide: -120 }); },
  rose() { [784, 988, 1175, 1568, 1976].forEach((f, i) => tone(f, 0.5, { type: 'sine', vol: 0.07, at: i * 0.09 })); },
  party() { noise(0.05, { freq: 3800, vol: 0.4 }); wobble(330, 660, 0.5, { type: 'sawtooth', vol: 0.06, at: 0.12, rate: 10, depth: 20 }); for (let i = 0; i < 6; i++) noise(0.03, { freq: 5000, vol: 0.05, at: 0.2 + i * 0.08 }); },
  clap() { for (let i = 0; i < 6; i++) { noise(0.06, { freq: 1600, vol: 0.32, at: i * 0.2 }); noise(0.03, { freq: 3400, vol: 0.12, at: i * 0.2 + 0.01 }); } },
  crown() { [523, 659, 784, 1047].forEach((f, i) => tone(f, i === 3 ? 0.45 : 0.14, { type: 'square', vol: 0.06, at: i * 0.12 })); [1568, 2093, 2637].forEach((f, i) => tone(f, 0.25, { type: 'sine', vol: 0.04, at: 0.55 + i * 0.08 })); },
  sleepy() { [0, 1].forEach(k => { noise(0.6, { freq: 260, vol: 0.12, at: k * 1.1 }); wobble(90, 80, 0.6, { type: 'sawtooth', vol: 0.05, at: k * 1.1, rate: 30, depth: 8 }); tone(1500, 0.3, { type: 'sine', vol: 0.04, at: k * 1.1 + 0.65, slide: 600 }); }); },
  // v40: the laughing tab
  chicken() { [0, 1, 2].forEach(i => { tone(880, 0.07, { type: 'square', vol: 0.06, at: i * 0.18, slide: 300 }); tone(700, 0.09, { type: 'square', vol: 0.05, at: i * 0.18 + 0.07, slide: -200 }); }); tone(1100, 0.35, { type: 'square', vol: 0.05, at: 0.6, slide: -500 }); },
  frog() { [0, 0.45].forEach(at => wobble(180, 140, 0.25, { type: 'sawtooth', vol: 0.08, at, rate: 30, depth: 40 })); },
  duck() { [0, 0.3, 0.6].forEach(at => wobble(520, 380, 0.18, { type: 'sawtooth', vol: 0.06, at, rate: 40, depth: 60 })); },
  cat() { wobble(700, 1000, 0.25, { vol: 0.08, rate: 6, depth: 20 }); tone(1000, 0.35, { type: 'sine', vol: 0.07, at: 0.25, slide: -450 }); noise(0.12, { freq: 3800, vol: 0.12, at: 0.7 }); },
  ghost() { wobble(400, 700, 0.6, { vol: 0.08, rate: 5, depth: 60 }); tone(900, 0.15, { type: 'square', vol: 0.08, at: 0.65, slide: -600 }); },
  glasses() { tone(120, 0.25, { type: 'sine', vol: 0.18 }); [1568, 2093, 2637, 3136].forEach((f, i) => tone(f, 0.18, { type: 'sine', vol: 0.05, at: 0.2 + i * 0.06 })); },
  mustache() { tone(300, 0.08, { type: 'triangle', vol: 0.12 }); wobble(220, 520, 0.45, { type: 'triangle', vol: 0.08, at: 0.1, rate: 10, depth: 40 }); },
  clown() { [0, 0.32].forEach(at => { tone(420, 0.18, { type: 'square', vol: 0.09, at }); tone(316, 0.18, { type: 'square', vol: 0.07, at }); }); },
  tickle() { [0, 1, 2, 3, 4, 5].forEach(i => wobble(900 + (i % 2) * 120, 820, 0.1, { type: 'triangle', vol: 0.08, at: i * 0.13, rate: 35, depth: 70 })); },
  disco() { for (let i = 0; i < 8; i++) { tone(60, 0.12, { type: 'sine', vol: 0.22, at: i * 0.25, slide: -20 }); noise(0.04, { freq: 7000, vol: 0.06, at: i * 0.25 + 0.125 }); } [523, 659, 784, 659].forEach((f, i) => tone(f, 0.2, { type: 'square', vol: 0.04, at: i * 0.5 })); },
  // v42: the festival pack
  firework() { for (let k = 0; k < 3; k++) { wobble(400, 1400, 0.35, { type: 'sine', vol: 0.05, at: k * 0.6, rate: 30, depth: 40 }); noise(0.25, { freq: 900, vol: 0.3, at: k * 0.6 + 0.35 }); for (let i = 0; i < 5; i++) noise(0.03, { freq: 6000, vol: 0.06, at: k * 0.6 + 0.45 + i * 0.05 }); } },
  trophy() { [392, 523, 659, 784].forEach((f, i) => tone(f, i === 3 ? 0.6 : 0.16, { type: 'triangle', vol: 0.09, at: i * 0.15 })); [659, 784, 1047].forEach(f => tone(f, 0.7, { type: 'sine', vol: 0.04, at: 0.6 })); },
  rainbow() { [523, 587, 659, 784, 880, 1047, 1175].forEach((f, i) => tone(f, 0.3, { type: 'sine', vol: 0.06, at: i * 0.09 })); },
  giftbox() { noise(0.06, { freq: 2500, vol: 0.2 }); tone(220, 0.1, { type: 'square', vol: 0.05, at: 0.05 }); noise(0.12, { freq: 4000, vol: 0.12, at: 0.6 }); [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.18, { type: 'triangle', vol: 0.06, at: 0.65 + i * 0.08 })); },
  chili() { noise(0.9, { freq: 5600, vol: 0.07 }); tone(1200, 0.5, { type: 'sine', vol: 0.08, at: 0.2, slide: 900 }); wobble(300, 340, 0.5, { type: 'sawtooth', vol: 0.05, at: 0.6, rate: 12, depth: 30 }); },
};

export const sfx = {
  cobra() { return cobraHiss(); },
  strike() {
    noise(0.08, { freq: 3200, vol: 0.45 });
    tone(110, 0.2, { type: 'square', vol: 0.22, slide: -60 });
    tone(1250, 0.05, { type: 'triangle', vol: 0.14, at: 0.01 });
    tone(700, 0.36, { type: 'sawtooth', vol: 0.08, at: 0.14, slide: -420 });
  },
  unlock() { audioCtx(); },
  click() { tone(900, 0.05, { type: 'triangle', vol: 0.08 }); tone(1350, 0.06, { type: 'sine', vol: 0.05, at: 0.03 }); },
  coin() { [1320, 1760].forEach((f, i) => tone(f, 0.12, { type: 'square', vol: 0.05, at: i * 0.07 })); },
  dice() { for (let i = 0; i < 6; i++) noise(0.05, { at: i * 0.07 + Math.random() * 0.02, freq: 1400 + Math.random() * 1600, vol: 0.22 }); },
  step(p) { tone(520 + (p % 6) * 40, 0.07, { type: 'triangle', vol: 0.12 }); },
  capture() { tone(660, 0.12, { type: 'square', vol: 0.08 }); tone(330, 0.35, { type: 'sawtooth', vol: 0.08, at: 0.1, slide: -200 }); },
  // the snake: a rising hiss, then a snapping bite and a little wail from the pawn
  hiss() { noise(0.5, { freq: 6500, vol: 0.16 }); noise(0.35, { freq: 4200, vol: 0.08, at: 0.12 }); },
  bite() {
    noise(0.05, { freq: 2600, vol: 0.4 });
    tone(150, 0.14, { type: 'square', vol: 0.22, slide: -80 });
    tone(1100, 0.04, { type: 'triangle', vol: 0.12, at: 0.01 });
    tone(620, 0.32, { type: 'sawtooth', vol: 0.09, at: 0.12, slide: -380 });
  },
  home() { [660, 880, 1100].forEach((f, i) => tone(f, 0.2, { type: 'triangle', vol: 0.14, at: i * 0.09 })); },
  six() { tone(880, 0.1, { type: 'triangle', vol: 0.12 }); tone(1320, 0.18, { type: 'triangle', vol: 0.1, at: 0.08 }); },
  myTurn() { tone(740, 0.12, { vol: 0.12 }); tone(990, 0.16, { vol: 0.1, at: 0.1 }); },
  // turn clock: a wooden tick, higher and sharper in the last seconds
  tick(hurry) {
    if (hurry) { tone(1500, 0.05, { type: 'square', vol: 0.09 }); noise(0.03, { freq: 3800, vol: 0.12 }); }
    else { tone(1050, 0.04, { type: 'triangle', vol: 0.1 }); noise(0.025, { freq: 2600, vol: 0.08 }); }
  },
  emoji() { tone(1200, 0.08, { type: 'triangle', vol: 0.08 }); },
  win() { [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, 0.28, { type: 'triangle', vol: 0.14, at: i * 0.14 })); },
  lose() { [440, 392, 330].forEach((f, i) => tone(f, 0.3, { type: 'sine', vol: 0.12, at: i * 0.18 })); },
};

export function setSound(on) { setSetting('sfxOn', !!on); }
