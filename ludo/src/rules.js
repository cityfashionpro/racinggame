// লুডু আড্ডা: game rules. Pure functions, no DOM, so the host, the bot and
// the node tests all use the same code.
//
// Board: 15x15 grid, 52-square main track, clockwise.
// Colours (physical corners): red top-left, green top-right,
// yellow bottom-right, blue bottom-left. Turn order is clockwise.
// Token position (relative to its own colour):
//   -1      in the yard
//   0..50   on the main track (0 = own start square)
//   51..55  own home column
//   56      home (finished)

export const COLORS = ['red', 'green', 'yellow', 'blue'];
export const START = { red: 0, green: 13, yellow: 26, blue: 39 };
export const HOME = 56;
export const LAST_TRACK = 50;
// v39: how long a cut pawn takes to walk home: hops = squares back + the hop into the yard.
// About 150 ms a square so everyone can follow it, 1.0 to 6.0 seconds (a tap on the board hurries it).
export const walkHomeMs = hops => Math.min(1700, 350 + 42 * Math.max(1, hops));   // v67: a captured piece walks home fast (was 700 + 150 ms a square, up to 6 s)
export const SAFE_ABS = new Set([0, 8, 13, 21, 26, 34, 39, 47]);

export const MODES = {
  '1v1': { colors: ['red', 'yellow'], teams: { red: 0, yellow: 1 } },
  '2v2': { colors: ['red', 'green', 'yellow', 'blue'], teams: { red: 0, green: 1, yellow: 0, blue: 1 } },
  '3p': { colors: ['red', 'green', 'yellow'], teams: { red: 0, green: 1, yellow: 2 } },              // three, each alone
  '4p': { colors: ['red', 'green', 'yellow', 'blue'], teams: { red: 0, green: 1, yellow: 2, blue: 3 } }, // four, each alone
};
export const MODE_NAME = { '1v1': '1 vs 1', '2v2': '2 vs 2', '3p': '৩ জন', '4p': '৪ জন' };
export const isTeamMode = mode => mode === '2v2';

export function absPos(color, rel) {
  if (rel < 0 || rel > LAST_TRACK) return -1;
  return (START[color] + rel) % 52;
}

export function isSafeAbs(abs) { return SAFE_ABS.has(abs); }

/**
 * players: [{name, kind:'human'|'bot', id}] in seat order matching MODES[mode].colors
 */
export function createGame(mode, players, opts = {}) {
  const m = MODES[mode];
  if (!m) throw new Error('bad mode ' + mode);
  const tokens = {};
  for (const c of m.colors) tokens[c] = [-1, -1, -1, -1];
  return {
    mode,
    colors: m.colors.slice(),
    teams: { ...m.teams },
    players: m.colors.map((c, i) => ({ color: c, name: (players[i] && players[i].name) || c, kind: (players[i] && players[i].kind) || 'bot', id: players[i] && players[i].id || null })),
    tokens,
    turn: 0,            // index into colors
    phase: 'roll',      // 'roll' | 'move' | 'over'
    dice: null,
    sixes: 0,
    finished: [],       // colours in the order they got all 4 home
    out: [],            // colours that left an online game and did not come back
    winnerTeam: null,
    seq: 0,             // increases on every change
    last: null,         // last event, for the UI
    opts: { threeSixes: opts.threeSixes !== false, partnerPlay: opts.partnerPlay !== false, variant: VARIANTS[opts.variant] ? opts.variant : 'classic', sixPct: sixPctOf(opts), win: ['kill1', 'home1'].includes(opts.win) ? opts.win : 'classic' },
    // live counts for everyone to see (and for the admin): rolls, sixes, captures by colour
    stats: { rolls: {}, sixes: {}, caps: {} },
  };
}

export function clone(s) { return JSON.parse(JSON.stringify(s)); }

export function currentColor(s) { return s.colors[s.turn]; }

export function allHome(s, color) { return s.tokens[color].every(p => p === HOME); }

export function isOut(s, color) { return !!(s.out && s.out.includes(color)); }

export function partnerOf(s, color) {
  if (s.mode !== '2v2') return null;
  return s.colors.find(c => c !== color && s.teams[c] === s.teams[color]);
}

// Colours whose tokens the current player moves this turn.
export function controlledColors(s, color = currentColor(s)) {
  if (isOut(s, color)) return [];
  if (!allHome(s, color)) return [color];
  const p = partnerOf(s, color);
  if (p && s.opts.partnerPlay && !allHome(s, p) && !isOut(s, p)) return [p];
  return [];
}

function teammates(s, a, b) { return s.teams[a] === s.teams[b]; }

// Which opponent tokens sit on absolute square `abs`.
function opponentsAt(s, color, abs) {
  const out = [];
  for (const c of s.colors) {
    if (teammates(s, c, color) || isOut(s, c)) continue;
    s.tokens[c].forEach((p, i) => { if (absPos(c, p) === abs) out.push({ color: c, token: i }); });
  }
  return out;
}

// v74: who is cut on a square where `color` will have `add` more pieces: every opponent whose pieces there
// are no more than color's own pieces there. A pair is cut by a pair, one piece by one.
function leftBehindCut(s, color, abs) {
  const left = [];
  s.tokens[color].forEach((q, j) => { if (q >= 0 && q !== HOME && absPos(color, q) === abs) left.push({ color, token: j }); });
  left.shift();   // the one that moves
  if (!left.length) return [];
  const byColor = {};
  for (const o of opponentsAt(s, color, abs)) byColor[o.color] = (byColor[o.color] || 0) + 1;
  return Object.values(byColor).some(n => n >= left.length) ? left : [];
}
function cutsAt(s, color, abs, add) {
  const mine = s.tokens[color].filter(p => p >= 0 && p !== HOME && absPos(color, p) === abs).length + add;
  const byColor = {};
  for (const o of opponentsAt(s, color, abs)) (byColor[o.color] = byColor[o.color] || []).push(o);
  return Object.values(byColor).filter(l => l.length <= mine).flat();
}
export function legalMoves(s, dice = s.dice) {
  if (s.phase === 'over' || dice == null) return [];
  const moves = [];
  for (const color of controlledColors(s)) {
    const seen = new Set();
    s.tokens[color].forEach((p, i) => {
      let to;
      if (p === -1) { if (dice !== 6) return; to = 0; }
      else if (p === HOME) return;
      else { to = p + dice; if (to > HOME) return; }
      // two tokens on the same square give the same move; keep one
      const key = p + ':' + to;
      if (seen.has(key)) return;
      seen.add(key);
      const abs = absPos(color, to);
      // v74: a pair holds: a player's pieces there are cut only when the landing player then has at least as
      // many pieces on that square (one cuts one, a second piece brought next to the first cuts a pair)
      const captures = abs >= 0 && !isSafeAbs(abs) ? cutsAt(s, color, abs, 1) : [];
      // v74: splitting a pair that an opponent's piece sits beside: the piece left behind is cut at once
      // (no extra roll for anyone from that; the mover's turn goes on as usual)
      const fromAbs = p >= 0 ? absPos(color, p) : -1;
      const lost = fromAbs >= 0 && !isSafeAbs(fromAbs) ? leftBehindCut(s, color, fromAbs) : [];
      moves.push({ color, token: i, from: p, to, captures, lost });
    });
  }
  return moves;
}

function nextTurn(s) {
  s.sixes = 0;
  s.dice = null;
  s.phase = 'roll';
  const n = s.colors.length;
  for (let k = 1; k <= n; k++) {
    const t = (s.turn + k) % n;
    const c = s.colors[t];
    if (controlledColors(s, c).length) { s.turn = t; return; }
  }
}

function checkOver(s) {
  if (s.phase === 'over') return true;
  // teams still in the game (a team is out when all its players left)
  const teams = [...new Set(s.colors.map(c => s.teams[c]))];
  const alive = teams.filter(t => s.colors.some(c => s.teams[c] === t && !isOut(s, c)));
  if (!isTeamMode(s.mode)) {
    // every player for themselves. v84: the first to bring all four home wins, but the game goes on
    // until only one player is left, so every place (1st, 2nd, 3rd, last) is decided
    const playing = s.colors.filter(c => !isOut(s, c) && !s.finished.includes(c));
    if (playing.length <= 1) {
      s.phase = 'over';
      if (s.finished.length) s.winnerTeam = s.teams[s.finished[0]];
      else { s.winnerTeam = s.teams[playing[0] || s.colors.find(c => !isOut(s, c))]; s.byForfeit = true; }
      s.places = placesOf(s);
    }
  } else if (alive.length === 1) { s.phase = 'over'; s.winnerTeam = alive[0]; s.byForfeit = true; return true; }
  else {
    for (const team of teams) {
      const cs = s.colors.filter(c => s.teams[c] === team);
      if (cs.every(c => allHome(s, c))) { s.phase = 'over'; s.winnerTeam = team; break; }
    }
  }
  return s.phase === 'over';
}

/** v84: every colour in its final order: home in the order they finished, then the one still playing
 * (furthest along first), then those who left (the last to leave ranks highest) */
export function placesOf(s) {
  const prog = c => s.tokens[c].reduce((a, p) => a + (p < 0 ? 0 : p + 1), 0);
  const rest = s.colors.filter(c => !s.finished.includes(c) && !isOut(s, c)).sort((a, b) => prog(b) - prog(a));
  const gone = (s.out || []).filter(c => !s.finished.includes(c)).slice().reverse();
  return s.finished.concat(rest, gone);
}
/** v84: the 1-based place a colour has so far (0 while still playing) */
export function placeOf(s, color) {
  if (s.places) return s.places.indexOf(color) + 1;
  const i = s.finished.indexOf(color);
  return i < 0 ? 0 : i + 1;
}

/** v68: the player whose turn it is has lost the connection: the turn passes to the next player, nothing moves. */
export function skipTurn(state) {
  if (state.phase === 'over') return state;
  const s = clone(state);
  const color = currentColor(s);
  s.seq++;
  s.last = { type: 'skip', color };
  s.sixes = 0;
  nextTurn(s);
  return s;
}

/**
 * A player left an online game and did not come back in time.
 * In 1 vs 1 and 2 vs 2 their side loses. With three or four players they
 * drop out and the others play on; the last one left wins.
 */
export function forfeit(state, color) {
  if (state.phase === 'over' || !state.colors.includes(color) || isOut(state, color)) return state;
  // v84: a player who already brought all four home keeps their place when they leave
  if (!isTeamMode(state.mode) && state.finished.includes(color)) return state;
  const s = clone(state);
  s.out = s.out || [];
  if (isTeamMode(s.mode)) for (const c of s.colors) { if (s.teams[c] === s.teams[color] && !s.out.includes(c)) s.out.push(c); }
  else s.out.push(color);
  s.seq++;
  s.last = { type: 'out', color };
  if (checkOver(s)) { s.dice = null; return s; }
  if (isOut(s, currentColor(s))) nextTurn(s);
  return s;
}

/** Returns a new state after the current player rolls `value` (1..6). */
export function applyRoll(state, value) {
  if (state.phase !== 'roll') throw new Error('not roll phase');
  if (!(value >= 1 && value <= 6)) throw new Error('bad dice');
  const s = clone(state);
  const color = currentColor(s);
  s.seq++;
  s.dice = value;
  if (value === 6) s.sixes++;
  count(s, 'rolls', color); if (value === 6) count(s, 'sixes', color);
  if (value === 6 && s.sixes >= 3 && s.opts.threeSixes) {
    s.last = { type: 'threeSixes', color, dice: value };
    nextTurn(s);
    return s;
  }
  const moves = legalMoves(s, value);
  if (!moves.length) {
    s.last = { type: 'noMove', color, dice: value };
    if (value === 6) { s.phase = 'roll'; s.dice = null; } // still gets the extra roll
    else nextTurn(s);
    return s;
  }
  s.phase = 'move';
  s.last = { type: 'roll', color, dice: value };
  return s;
}

/** move: {color, token} (from legalMoves). Returns new state. */
export function applyMove(state, move) {
  if (state.phase !== 'move') throw new Error('not move phase');
  const legal = legalMoves(state).find(m => m.color === move.color && m.token === move.token)
    // a token on the same square as a listed one is also fine
    || legalMoves(state).find(m => m.color === move.color && m.from === state.tokens[move.color][move.token]);
  if (!legal) throw new Error('illegal move');
  const s = clone(state);
  const player = currentColor(s);
  const { color, to, captures } = legal;
  const from = s.tokens[color][move.token];
  // v74: the pieces left behind when a pair splits beside an opponent: the moving one is this token,
  // the rest of the same square go home
  const lost = (legal.lost || []).length ? s.tokens[color].map((q, j) => ({ color, token: j, q })).filter(x => x.q === from && x.token !== move.token).map(({ color, token }) => ({ color, token })) : [];
  s.tokens[color][move.token] = to;
  for (const c of captures) s.tokens[c.color][c.token] = -1;
  for (const c of lost) s.tokens[c.color][c.token] = -1;
  if (captures.length) count(s, 'caps', color, captures.length);
  s.seq++;
  let bonus = s.dice === 6;
  if (captures.length) bonus = true;
  if (to === HOME) bonus = true;
  s.last = { type: 'move', player, color, token: move.token, from, to, dice: s.dice, captures };
  if (lost.length) s.last.lost = lost;
  if (allHome(s, color) && !s.finished.includes(color)) { s.finished.push(color); if (!isTeamMode(s.mode)) s.last.place = s.finished.length; }
  // v61: the quick-win rules end the game at the first capture, or the first piece home
  const rule = winRule(s);
  if ((rule === 'kill1' && captures.length) || (rule === 'home1' && to === HOME)) {
    s.phase = 'over'; s.winnerTeam = s.teams[player]; s.winBy = rule; s.dice = null; return s;
  }
  if (checkOver(s)) { s.dice = null; return s; }
  if (bonus && controlledColors(s, player).length) {
    s.phase = 'roll';
    if (state.dice !== 6) s.sixes = 0; // a capture/home bonus starts a fresh six count
    s.dice = null;
  } else {
    nextTurn(s);
  }
  return s;
}

// Game modes. Every mode's rule is the same for every player at the table and is
// shown before joining. Quick ludo: a six comes up more often (for everyone alike).
// The admin sets each mode's six chance (17 to 33 %); it is fixed when a game starts
// and is the same for every player at the table for the whole game.
export const VARIANTS = { classic: { name: 'সাধারণ লুডু' }, quick: { name: 'দ্রুত লুডু' } };
// v61: how a game is won. classic: all four pieces home. kill1: the first to capture any piece wins.
// home1: the first to bring one piece home wins. The same rule for everyone at the table, set before the start.
export const WIN_RULES = { classic: { name: 'সাধারণ নিয়ম', short: 'সাধারণ' }, kill1: { name: 'এক কাটায় জয়', short: '🗡️ এক কাটায় জয়' }, home1: { name: 'এক ঘরে জয়', short: '🏠 এক ঘরে জয়' } };
export const winRule = s => (s && s.opts && WIN_RULES[s.opts.win] ? s.opts.win : 'classic');
export const SIX_MIN = 17, SIX_MAX = 33;
function sixPctOf(opts) {
  const p = Number(opts.sixPct);
  if (!isFinite(p) || p <= SIX_MIN) return null;   // a fair die
  return Math.min(SIX_MAX, Math.round(p));
}
function count(s, k, color, n = 1) {
  if (!s.stats) s.stats = { rolls: {}, sixes: {}, caps: {} };
  s.stats[k][color] = (s.stats[k][color] || 0) + n;
}
function rand01() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) { const a = new Uint32Array(1); crypto.getRandomValues(a); return a[0] / 4294967296; }
  return Math.random();
}
/** a roll for this game: fair, or the mode's six chance (the same for every player) */
export function rollFor(state) {
  const p = state && state.opts && state.opts.sixPct;
  if (!p) return randomDice();
  return rand01() < p / 100 ? 6 : 1 + Math.floor(rand01() * 5);
}

export function randomDice() {
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const a = new Uint8Array(1);
    // reject 252..255 so every face has the same chance
    do { crypto.getRandomValues(a); } while (a[0] >= 252);
    return (a[0] % 6) + 1;
  }
  return 1 + Math.floor(Math.random() * 6);
}

export function teamName(team) { return team === 0 ? 'লাল দল' : 'সবুজ দল'; }
