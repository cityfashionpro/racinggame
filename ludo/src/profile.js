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
  account: null, // { provider, id, name }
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
export function recordGame(p, { won, online, captures = 0, homes = 0 }) {
  const s = p.stats;
  s.played++; if (online) s.online++;
  if (won) { s.won++; if (online) s.onlineWon++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0;
  s.captures += captures; s.homes += homes;
  saveProfile(p);
  return p;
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
    async signIn(silent = false) {
      const pg = nativePlugin('PlayGames');
      if (!pg) throw new Error('unavailable');
      const r = silent ? await pg.isAuthenticated() : await pg.signIn();
      if (!r || !r.authenticated) return null;
      return { provider: 'playgames', id: r.playerId, name: r.displayName || '' };
    },
    async signOut() { /* Play Games v2 has no sign-out; the account stays linked on the device */ },
  },
};

export function isNativeApp() {
  const C = globalThis.Capacitor;
  return !!(C && (C.isNativePlatform ? C.isNativePlatform() : C.isNative));
}
