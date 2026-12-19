// Small synthesized sounds (no audio files).
import { audioCtx, bus, settings, setSetting } from './audio.js?v=26';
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

export const sfx = {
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
