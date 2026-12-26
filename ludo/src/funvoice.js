// v60: the recorded fun lines. Each game moment has a few takes per language (src/voicepack.js);
// one is picked at random, never the same take twice in a row. Only one line plays at a time,
// lines keep a gap between them, and an important moment (a win, a capture) can cut in over a small one.
import { PACK, WORDS } from './voicepack.js?v=91';
import { audioCtx, bus, settings } from './audio.js?v=91';

// a moment with no take in this language uses the closest one
const FALLBACK = { one_left: 'home', comeback: 'win', six_streak: 'six', good_move: 'capture', hurry_2: 'hurry_1' };
// higher wins; a line only cuts in over one that is well below it
const PRIO = {
  win: 100, lose: 100, comeback: 100, captured: 90, capture: 88, good_move: 86, one_left: 75, home: 72,
  need_1: 66, need_2: 66, need_3: 66, need_4: 66, need_5: 66, need_6: 66, near_win: 64,
  six_streak: 60, danger: 58, safe: 55, six: 52, threat: 50, token_out: 46, no_six: 44,
  mistake: 40, brag: 36, hurry_1: 34, hurry_2: 34, start: 30,
};
// the least time between two lines of the same moment, so nothing gets repeated over and over
const COOL = {
  six: 14000, six_streak: 20000, no_six: 25000, token_out: 30000, safe: 22000, danger: 25000, threat: 25000,
  mistake: 40000, brag: 45000, need: 12000, near_win: 40000, hurry_1: 30000, hurry_2: 30000, home: 8000,
};
const GAP = 2200;   // quiet time after a line before a small one may play
// v75: each AI at the table speaks the same recordings in its own voice, changed only a little so it stays
// natural: the first AI is the recording as it is, the second a little deeper and heavier, the third a
// little thinner and quicker. rate moves pitch and pace together; the shelf gives the weight or the brightness.
export const VOICES = [
  { rate: 1, shelf: null },
  { rate: 0.91, shelf: { type: 'lowshelf', freq: 260, gain: 4 } },
  { rate: 1.09, shelf: { type: 'highshelf', freq: 3200, gain: 3 } },
];
// the chain for one line: source -> (shelf) -> gain -> out
function voiceChain(ctx, src, v, vol) {
  const V = VOICES[v] || VOICES[0];
  src.playbackRate.value = V.rate;
  const g = ctx.createGain();
  g.gain.value = vol;
  if (V.shelf && ctx.createBiquadFilter) {
    const f = ctx.createBiquadFilter();
    f.type = V.shelf.type; f.frequency.value = V.shelf.freq; f.gain.value = V.shelf.gain;
    src.connect(f); f.connect(g);
  } else src.connect(g);
  g.connect(bus.master || ctx.destination);
  return V.rate;
}

let lang = 'bn';
const bufs = new Map(), loading = new Map(), lastTake = {}, lastAt = {};
let cur = null, curPrio = 0, busyUntil = 0, endAt = 0;

export function setFunLang(l) { if (PACK[l] && l !== lang) { lang = l; bufs.clear(); loading.clear(); } }

// which language and moment actually has takes: Hindi falls back to Urdu, which sounds the same when spoken
function find(ev) {
  const chain = [ev];
  for (let e = ev; FALLBACK[e];) { e = FALLBACK[e]; chain.push(e); }
  const langs = lang === 'hi' ? ['hi', 'ur'] : [lang];
  for (const L of langs) for (const e of chain) if (PACK[L] && PACK[L][e] && PACK[L][e].length) return [L, e];
  return null;
}
export function has(ev) { return !!find(ev); }
/** The recorded lines are on and this language has them (the AI players then speak with them). */
export function active() { return on() && !!PACK[lang === 'hi' ? 'hi' : lang]; }

const url = (L, e, i) => `voice/${L}/${e}_${i + 1}.mp3`;
function load(u) {
  if (bufs.has(u)) return Promise.resolve(bufs.get(u));
  if (loading.has(u)) return loading.get(u);
  const ctx = audioCtx();
  if (!ctx) return Promise.resolve(null);
  const p = fetch(u).then(r => r.ok ? r.arrayBuffer() : null)
    .then(a => a && new Promise((res, rej) => ctx.decodeAudioData(a, res, rej)))
    .then(b => { if (b) bufs.set(u, b); loading.delete(u); return b || null; })
    .catch(() => { loading.delete(u); return null; });
  loading.set(u, p);
  return p;
}
/** Fetch this language's lines in the background (a game is about to start). */
export function preload() {
  if (!on()) return;
  const list = [];
  const langs = lang === 'hi' ? ['hi', 'ur'] : [lang];
  for (const L of langs) for (const [e, takes] of Object.entries(PACK[L] || {})) takes.forEach((_, i) => list.push(url(L, e, i)));
  let k = 0;
  const next = () => { if (k < list.length) load(list[k++]).then(next); };
  for (let n = 0; n < 4; n++) next();
}

const on = () => settings.funVoice !== false && settings.sfxOn;
/** A line is playing (the AI players keep quiet meanwhile). */
export function busy() { return performance.now() < busyUntil; }
export function stop() { try { cur && cur.stop(); } catch {} cur = null; busyUntil = 0; curPrio = 0; endAt = 0; }

/** v65: say one given take (a watcher's cheer). It waits for nothing: if a line is playing it is skipped. */
export async function sayTake(L, e, i) {
  if (!on() || !PACK[L] || !PACK[L][e] || !PACK[L][e][i]) return false;
  if (performance.now() < busyUntil) return false;
  if (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking) return false;
  const buf = await load(url(L, e, i));
  const ctx = audioCtx();
  if (!buf || !ctx || !on() || performance.now() < busyUntil) return false;
  stop();
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain();
  g.gain.value = Math.max(0, Math.min(1.4, (settings.sfxVol ?? 1) * 1.05));
  src.connect(g); g.connect(bus.master || ctx.destination);
  src.start();
  if (window.__fvlog) window.__fvlog.push(`cheer ${L}/${e}_${i + 1}`);
  cur = src; curPrio = 60;
  busyUntil = endAt = performance.now() + buf.duration * 1000;
  src.onended = () => { if (cur === src) { cur = null; curPrio = 0; } };
  return true;
}

/**
 * Say the line for this moment, maybe. chance: how often it is said at all; a line too late to fit
 * the moment (still loading after `late` ms) is dropped instead of playing out of place.
 */
export async function say(ev, { chance = 1, late = 700, cool, onPlay, voice = 0 } = {}) {
  if (window.__fvsure) chance = 1;   // tests only
  if (!on() || Math.random() > chance) return false;
  const f = find(ev);
  if (!f) return false;
  const [L, e] = f;
  const now = performance.now();
  const ck = ev.startsWith('need_') ? 'need' : ev;
  const cd = cool ?? COOL[ck] ?? 0;
  if (lastAt[ck] && now - lastAt[ck] < cd) return false;
  const p = PRIO[ev] || 30;
  if (now < busyUntil && p < curPrio + 25) return false;
  if (now >= busyUntil && now - endAt < GAP && p < 80) return false;
  if (typeof speechSynthesis !== 'undefined' && speechSynthesis.speaking) { if (p < 80) return false; try { speechSynthesis.cancel(); } catch {} }
  const takes = PACK[L][e];
  let i = Math.floor(Math.random() * takes.length);
  const lk = L + '/' + e;
  if (takes.length > 1 && i === lastTake[lk]) i = (i + 1 + Math.floor(Math.random() * (takes.length - 1))) % takes.length;
  lastAt[ck] = now;   // counted even if it ends up too late, so a missed moment isn't said later
  const t0 = performance.now();
  const buf = await load(url(L, e, i));
  if (!buf || performance.now() - t0 > late || !on()) return false;
  const ctx = audioCtx();
  if (!ctx) return false;
  if (performance.now() < busyUntil && p < curPrio + 25) return false;
  stop();
  lastTake[lk] = i;
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const rate = voiceChain(ctx, src, voice, Math.max(0, Math.min(1.4, (settings.sfxVol ?? 1) * 1.15)));
  src.start();
  const ms = buf.duration * 1000 / rate;
  if (window.__fvlog) window.__fvlog.push(`${L}/${e}_${i + 1}` + (voice ? ` voice${voice + 1}` : ''));
  cur = src; curPrio = p;
  busyUntil = performance.now() + ms;
  endAt = busyUntil;
  src.onended = () => { if (cur === src) { cur = null; curPrio = 0; } };
  // v63: the words go in the speaking AI's bubble, only when the voice is in the game's own language
  const words = L === lang && WORDS[L] && WORDS[L][e] ? WORDS[L][e][i] : '';
  try { onPlay && onPlay({ ev: e, words, ms }); } catch {}
  return { ev: e, words };
}
