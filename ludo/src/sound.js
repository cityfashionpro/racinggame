// Small synthesized sounds (no audio files).
import { audioCtx, bus, settings, setSetting } from './audio.js?v=32';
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
