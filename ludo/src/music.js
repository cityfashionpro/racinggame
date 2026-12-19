// Background music, composed for Ludo Adda and played by small synth voices
// (no audio files): a calm menu tune and a livelier in-game tune.
import { audioCtx, bus, settings, onSettings } from './audio.js?v=30';

const NOTE = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };
const midi = s => { const m = /^([A-G]#?)(\d)$/.exec(s); return 12 * (+m[2] + 1) + NOTE[m[1]]; };
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
const CHORD = { // root + triad, as midi
  D: ['D3', 'F#3', 'A3', 'D4'], Bm: ['B2', 'D3', 'F#3', 'B3'], G: ['G2', 'B2', 'D3', 'G3'], A: ['A2', 'C#3', 'E3', 'A3'],
  Em: ['E3', 'G3', 'B3', 'E4'], C: ['C3', 'E3', 'G3', 'C4'],
};

const TRACKS = {
  menu: {
    bpm: 96, lead: 'marimba', vol: 1,
    chords: ['D', 'Bm', 'G', 'A', 'D', 'Bm', 'G', 'A'],
    melody: [
      'F#5 - A5 - B5 A5 F#5 -', 'D5 - E5 F#5 - . . .', 'B4 D5 E5 - D5 B4 A4 -', 'E5 - - F#5 E5 - . .',
      'A5 - B5 A5 F#5 - E5 F#5', 'D5 - - E5 F#5 - A5 -', 'B5 - A5 F#5 E5 - D5 E5', 'D5 - - - . . . .',
    ],
    // 16 steps per bar: k kick, t tabla high, d tabla low, h hat, s snare
    drums: { k: [0, 8], d: [6, 14], t: [4, 11, 12], h: [2, 6, 10, 14] },
  },
  game: {
    bpm: 118, lead: 'pluck', vol: 0.75,
    chords: ['G', 'Em', 'C', 'D', 'G', 'Em', 'C', 'D'],
    melody: [
      'D5 D5 B4 D5 E5 - D5 B4', 'G5 - E5 - D5 B4 A4 -', 'E5 E5 G5 E5 D5 - B4 D5', 'A4 - B4 D5 A4 - . .',
      'B5 - A5 G5 E5 - G5 A5', 'B5 A5 G5 E5 D5 - E5 -', 'G5 - E5 D5 E5 G5 A5 -', 'G5 - - - D5 - . .',
    ],
    drums: { k: [0, 8, 10], s: [4, 12], h: [0, 2, 4, 6, 8, 10, 12, 14], t: [3, 7, 15], d: [11] },
  },
};
for (const t of Object.values(TRACKS)) {
  t.notes = t.melody.map(bar => {
    const tok = bar.split(/\s+/); const out = [];
    tok.forEach((x, i) => {
      if (x === '-' || x === '.') return;
      let len = 1; while (tok[i + len] === '-') len++;
      out.push({ step: i * 2, m: midi(x), len: len * 2 });
    });
    return out;
  });
}

let noiseBuf = null;
function noise(a) {
  if (!noiseBuf) {
    noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate);
    const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  const s = a.createBufferSource(); s.buffer = noiseBuf; return s;
}
function env(a, out, t, peak, dur, attack = 0.005) {
  const g = a.createGain();
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + attack); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  g.connect(out); return g;
}
function osc(a, type, f, t, dur, dest) { const o = a.createOscillator(); o.type = type; o.frequency.setValueAtTime(f, t); o.connect(dest); o.start(t); o.stop(t + dur + 0.05); return o; }

const voices = {
  marimba(a, out, t, f, dur) {
    osc(a, 'sine', f, t, 1.0, env(a, out, t, 0.22, Math.min(1.0, dur + 0.5)));
    osc(a, 'sine', f * 4, t, 0.15, env(a, out, t, 0.05, 0.12));
    osc(a, 'triangle', f * 2, t, 0.4, env(a, out, t, 0.04, 0.35));
  },
  pluck(a, out, t, f, dur) {
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 2;
    lp.frequency.setValueAtTime(f * 6, t); lp.frequency.exponentialRampToValueAtTime(f * 1.5, t + 0.25);
    lp.connect(env(a, out, t, 0.16, Math.min(0.8, dur + 0.25)));
    osc(a, 'square', f, t, 0.9, lp); osc(a, 'triangle', f * 2.005, t, 0.9, lp);
  },
  bass(a, out, t, f, dur) { osc(a, 'triangle', f, t, dur + 0.1, env(a, out, t, 0.32, dur + 0.05, 0.01)); },
  pad(a, out, t, notes, dur) {
    const lp = a.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900; lp.connect(out);
    const g = a.createGain(); g.connect(lp);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.03, t + 0.35); g.gain.setValueAtTime(0.03, t + dur - 0.3); g.gain.linearRampToValueAtTime(0, t + dur + 0.2);
    notes.forEach(m => { osc(a, 'sawtooth', hz(m), t, dur + 0.3, g); osc(a, 'sawtooth', hz(m) * 1.004, t, dur + 0.3, g); });
  },
  k(a, out, t) { const o = osc(a, 'sine', 140, t, 0.2, env(a, out, t, 0.55, 0.18)); o.frequency.exponentialRampToValueAtTime(45, t + 0.14); },
  t(a, out, t) { const o = osc(a, 'sine', 420, t, 0.2, env(a, out, t, 0.16, 0.16)); o.frequency.exponentialRampToValueAtTime(330, t + 0.1); },
  d(a, out, t) { const o = osc(a, 'sine', 190, t, 0.4, env(a, out, t, 0.28, 0.35)); o.frequency.exponentialRampToValueAtTime(110, t + 0.3); },
  h(a, out, t) { const s = noise(a); const hp = a.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7000; s.connect(hp).connect(env(a, out, t, 0.05, 0.04, 0.001)); s.start(t); s.stop(t + 0.06); },
  s(a, out, t) { const s = noise(a); const bp = a.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; s.connect(bp).connect(env(a, out, t, 0.14, 0.13, 0.002)); s.start(t); s.stop(t + 0.15); },
};

// ---------- player ----------
let current = null; // { name, gain, next (time), step }
let want = null;
let timer = null;

function startTrack(name) {
  const a = audioCtx(); if (!a) return;
  if (current) {
    const old = current; const t = a.currentTime;
    old.gain.gain.setTargetAtTime(0, t, 0.25); setTimeout(() => old.gain.disconnect(), 2000);
  }
  current = null;
  if (!name || !TRACKS[name]) return;
  const g = a.createGain(); g.gain.value = 0; g.connect(bus.music);
  g.gain.setTargetAtTime(TRACKS[name].vol, a.currentTime + 0.05, 0.4);
  current = { name, gain: g, next: a.currentTime + 0.1, step: 0 };
}

function tick() {
  if (!current || !settings.musicOn) return;
  const a = audioCtx(); if (!a || a.state !== 'running') return;
  const tr = TRACKS[current.name];
  const sd = 60 / tr.bpm / 4; // one 16th
  if (current.next < a.currentTime - 0.5) current.next = a.currentTime + 0.05; // came back from a pause
  while (current.next < a.currentTime + 0.25) {
    const t = current.next, st = current.step, bar = Math.floor(st / 16) % tr.chords.length, s16 = st % 16, out = current.gain;
    const ch = CHORD[tr.chords[bar]].map(midi);
    if (s16 === 0) voices.pad(a, out, t, ch.slice(1), sd * 16);
    if (s16 === 0 || s16 === 8) voices.bass(a, out, t, hz(ch[0] - 12 + 12), sd * 3);
    if (s16 === 12) voices.bass(a, out, t, hz(ch[0] + 7), sd * 2);
    for (const n of tr.notes[bar]) if (n.step === s16) voices[tr.lead](a, out, t, hz(n.m), n.len * sd);
    for (const [k, steps] of Object.entries(tr.drums)) if (steps.includes(s16)) voices[k](a, out, t);
    current.step++;
    current.next += sd;
  }
}

export const music = {
  play(name) {
    want = name;
    if (current && current.name === name) return;
    if (!timer) timer = setInterval(tick, 60);
    startTrack(name);
  },
  // call after the first tap, when the browser allows sound
  wake() { if (want && (!current || current.name !== want)) startTrack(want); },
};
onSettings(() => { if (settings.musicOn) music.wake(); });
