// Player profile: name, avatar, stats, and an optional signed-in account.
// Sign-in goes through "providers" so another one (for example a Google
// account on the web) can be added later without touching the game.
//
// Providers:
//   guest     - always available, profile lives in this browser only
//   playgames - Google Play Games; only inside the Android app, where the
//               native PlayGames plugin (android-app/) is present

export const AVATARS = ['🐯', '🦁', '🐼', '🦊', '🐸', '🐵', '🐱', '🐶', '🦄', '🐲', '🐧', '🦉', '🐨', '🐰', '🐻', '🐮'];
const KEY = 'ludo:profile';

const blank = () => ({
  name: '', avatar: AVATARS[Math.floor(Math.random() * AVATARS.length)],
  stats: { played: 0, won: 0, online: 0, onlineWon: 0, captures: 0, homes: 0, streak: 0, best: 0 },
  coins: 500, xp: 0, // for fun only: no buying, no real money
  account: null, // { provider, id, name }
  country: '',
});

export function loadProfile() {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(KEY)); } catch {}
  const b = blank();
  if (!p || typeof p !== 'object') {
    // carry over the name saved by older versions
    try { const n = JSON.parse(localStorage.getItem('ludo:name')); if (n) b.name = n; } catch {}
    return b;
  }
  return { ...b, ...p, stats: { ...b.stats, ...(p.stats || {}) } };
}

export function saveProfile(p) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch {} }

// Called once per finished game with the colours this player controlled.
// With an online account (src/cloud.js) the server pays the coins: pass noCoins.
export function recordGame(p, { won, online, captures = 0, homes = 0, noCoins = false, coinsOff = false }) {
  const s = p.stats;
  s.played++; if (online) s.online++;
  if (won) { s.won++; if (online) s.onlineWon++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
  s.captures += captures; s.homes += homes;
  if (noCoins) { saveProfile(p); return 0; }
  const coins = coinsOff ? 0 : 10 + (won ? 40 : 0) + captures * 5 + homes * 2;
  p.coins = (p.coins || 0) + coins;
  p.xp = (p.xp || 0) + 20 + (won ? 50 : 0) + captures * 5;
  saveProfile(p);
  return coins;
}

// level from experience points: each level needs a little more than the last
export function levelOf(p) {
  const xp = p.xp || 0;
  let lv = 1, need = 100, base = 0;
  while (xp >= base + need) { base += need; lv++; need = 100 + (lv - 1) * 40; }
  return { level: lv, into: xp - base, need, frac: (xp - base) / need };
}

// ---------- sign-in providers ----------
function nativePlugin(name) {
  const C = globalThis.Capacitor;
  if (!C || !(C.isNativePlatform ? C.isNativePlatform() : C.isNative)) return null;
  if (C.isPluginAvailable && !C.isPluginAvailable(name)) return null;
  try { return C.registerPlugin ? C.registerPlugin(name) : (C.Plugins && C.Plugins[name]) || null; } catch { return (C.Plugins && C.Plugins[name]) || null; }
}

export const providers = {
  playgames: {
    label: 'Google Play Games',
    available() { return !!nativePlugin('PlayGames'); },
    // silent: only check whether Play Games already signed the player in
    // v77: Play Games is a way into the game's own account: is it built into this app, and is the player in
    async status() { const pg = nativePlugin('PlayGames'); if (!pg || !pg.status) return { configured: false }; try { return await pg.status(); } catch { return { configured: false }; } },
    // a one-time code for the game's server (signs in to Play Games first if needed)
    async serverCode(clientId) { const pg = nativePlugin('PlayGames'); if (!pg) throw new Error('unavailable'); const r = await pg.serverCode({ clientId }); return r && r.code; },
  },
};

export function isNativeApp() {
  const C = globalThis.Capacitor;
  return !!(C && (C.isNativePlatform ? C.isNativePlatform() : C.isNative));
}
