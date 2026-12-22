// One shared AudioContext with three volume buses: sound effects, music, voice.
const KEY = 'ludo:audio';
const defaults = { sfxOn: true, sfxVol: 1, musicOn: true, musicVol: 0.5, voiceVol: 1, gameMusic: false, aiVoice: true, funVoice: true, aiLevel: 0 };
export const settings = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem(KEY)) || {}; } catch {}
  if (localStorage.getItem('ludo:sound') === '0') s.sfxOn = s.sfxOn ?? false; // older setting
  return { ...defaults, ...s };
})();

let ctx = null;
export const bus = { sfx: null, music: null, master: null };
const listeners = new Set();

export function audioCtx() {
  if (!ctx) {
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    ctx = new C();
    bus.master = ctx.createGain(); bus.master.connect(ctx.destination);
    // sound effects run louder than before; the compressor keeps loud moments from crackling
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 6; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
    comp.connect(bus.master);
    bus.sfx = ctx.createGain(); bus.sfx.connect(comp);
    bus.music = ctx.createGain(); bus.music.connect(bus.master);
    apply();
  }
  if (ctx.state === 'suspended' && !away) ctx.resume().catch(() => {});
  return ctx;
}
// v64: nothing plays while the game is off the screen (another app, the home screen, the screen off,
// the tab hidden); everything carries on when it comes back
let away = false;
export function setAway(on) {
  if (on === away) return;
  away = on;
  if (!ctx) return;
  if (on) ctx.suspend().catch(() => {}); else ctx.resume().catch(() => {});
}
export const isAway = () => away;

let duck = 1;
function apply() {
  if (!ctx) return;
  const t = ctx.currentTime;
  bus.sfx.gain.setTargetAtTime(settings.sfxOn ? settings.sfxVol * 1.7 : 0, t, 0.05);
  bus.music.gain.setTargetAtTime(settings.musicOn ? settings.musicVol * 0.55 * duck : 0, t, 0.2);
}

export function setSetting(k, v) {
  settings[k] = v;
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch {}
  apply();
  listeners.forEach(f => f(settings));
}
export function onSettings(f) { listeners.add(f); }

// lower the music while voice chat is open, so people can hear each other
export function duckMusic(on) { duck = on ? 0.35 : 1; apply(); }
