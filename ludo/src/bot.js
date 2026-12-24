// Computer player: scores every legal move and picks the best.
import { legalMoves, absPos, isSafeAbs, isOut, HOME, LAST_TRACK, START, winRule, applyMove, applyRoll } from './rules.js?v=81';

// How many squares behind `abs` (1..6) an opponent token sits, on the main track.
function threatsAt(s, color, abs, extra = 0) {
  if (abs < 0 || isSafeAbs(abs)) return 0;
  // v74: a pair holds against one piece
  if (s.tokens[color].filter(p => p >= 0 && absPos(color, p) === abs).length + extra >= 2) return 0;
  let n = 0;
  for (const c of s.colors) {
    if (s.teams[c] === s.teams[color] || isOut(s, c)) continue;
    for (const p of s.tokens[c]) {
      if (p === -1) {
        // a yard token can come out onto its start square, then needs another roll
        continue;
      }
      const a = absPos(c, p);
      if (a < 0) continue;
      const d = (abs - a + 52) % 52;
      // the opponent must not have turned into its home column before reaching abs
      if (d >= 1 && d <= 6 && p + d <= LAST_TRACK) n++;
    }
  }
  return n;
}

// v61: opponents my piece could catch on the next roll from abs (for the hard AI)
function preyAhead(s, color, abs) {
  if (abs < 0) return 0;
  let n = 0;
  for (const c of s.colors) {
    if (s.teams[c] === s.teams[color] || isOut(s, c)) continue;
    for (const p of s.tokens[c]) {
      const a = absPos(c, p);
      if (a < 0 || isSafeAbs(a)) continue;
      const d = (a - abs + 52) % 52;
      if (d >= 1 && d <= 6) n++;
    }
  }
  return n;
}

// ---- v66: the hard AI looks one turn ahead ----
// It plays each move on a copy of the board and weighs the result: how far every piece has come
// (its own side against the others), how likely each of its pieces is to be caught on the next
// rolls, and which of the others' pieces it could catch. It sees only the board, like a person.
const P_HIT = 1 / 6;
function pieceValue(p) { return p === HOME ? 120 : p > LAST_TRACK ? 82 + (p - LAST_TRACK) * 3 : p < 0 ? 0 : 18 + p * 1.15; }
// chance that a piece on `abs` is caught before its owner moves again (each attacker in reach: 1 in 6)
function hitChance(tokens, s, team, abs) {
  if (abs < 0 || isSafeAbs(abs)) return 0;
  let miss = 1;
  for (const c of s.colors) {
    if (s.teams[c] === team || isOut(s, c)) continue;
    const seen = new Set();
    tokens[c].forEach(p => {
      if (p === -1) { if (START[c] === abs) miss *= 1 - P_HIT * 0.5; return; }   // a yard piece needs a six first
      const a = absPos(c, p);
      if (a < 0) return;
      const d = (abs - a + 52) % 52;
      if (d >= 1 && d <= 6 && p + d <= LAST_TRACK && !seen.has(d)) { seen.add(d); miss *= 1 - P_HIT; }
      else if (d >= 7 && d <= 12 && p + d <= LAST_TRACK && !seen.has(d)) { seen.add(d); miss *= 1 - P_HIT * P_HIT; }   // a six, then the rest
    });
  }
  return 1 - miss;
}
function evaluate(s, tokens, team, rule) {
  let v = 0;
  for (const c of s.colors) {
    const mine = s.teams[c] === team;
    let best = 0;
    for (const p of tokens[c]) {
      const val = pieceValue(p);
      best = Math.max(best, val);
      if (!mine) { v -= val; continue; }
      v += val;
      if (p >= 0 && p <= LAST_TRACK) {
        const risk = tokens[c].filter(q => q === p).length >= 2 ? 0 : hitChance(tokens, s, team, absPos(c, p));   // v74: a pair holds
        v -= risk * (rule === 'kill1' ? 900 : val + 14);
      }
    }
    if (rule === 'home1') v += (mine ? 1 : -1) * best * 1.5;   // one piece home wins: the leading piece counts most
  }
  return v;
}
function lookAhead(s, m, rule) {
  const tokens = {};
  for (const c of s.colors) tokens[c] = s.tokens[c].slice();
  tokens[m.color][m.token] = m.to;
  for (const x of m.captures) tokens[x.color][x.token] = -1;
  for (const x of m.lost || []) tokens[x.color][x.token] = -1;   // v74: splitting a pair beside an opponent
  const team = s.teams[m.color];
  let v = evaluate(s, tokens, team, rule);
  if (m.captures.length || m.to === HOME) v += 22;   // a capture or a piece home earns another roll
  // pieces of the others it can catch next turn (they may run first, so half weight)
  if (m.to <= LAST_TRACK) {
    const abs = absPos(m.color, m.to);
    for (const c of s.colors) {
      if (s.teams[c] === team || isOut(s, c)) continue;
      for (const p of tokens[c]) {
        const a = absPos(c, p);
        if (a < 0 || isSafeAbs(a)) continue;
        const d = (a - abs + 52) % 52;
        if (d >= 1 && d <= 6) v += (rule === 'kill1' ? 250 : pieceValue(p) * 0.35) * P_HIT;
      }
    }
  }
  return v;
}

export function scoreMove(s, m, level = 2) {
  let score = 0;
  const rule = winRule(s);
  // the quick-win rules: the winning move beats everything, and in "first capture" safety counts for much more
  if (rule === 'kill1' && m.captures.length) return 10000;
  if (rule === 'home1' && m.to === HOME) return 10000;
  if (level === 3) return lookAhead(s, m, rule);
  const absTo = absPos(m.color, m.to);
  const absFrom = absPos(m.color, m.from);
  if (m.captures.length) score += 60 + 0.4 * Math.max(...m.captures.map(c => s.tokens[c.color][c.token]));
  if (m.to === HOME) score += 45;
  if (m.from === -1) score += 35;
  if (m.from <= LAST_TRACK && m.to > LAST_TRACK && m.to !== HOME) score += 25; // into the home column, safe
  for (const x of m.lost || []) score -= 55 + 0.5 * s.tokens[x.color][x.token];   // v74: the piece left behind is cut
  const dangerNow = m.from >= 0 && m.from <= LAST_TRACK ? threatsAt(s, m.color, absFrom) : 0;
  const dangerNext = m.to <= LAST_TRACK ? threatsAt(s, m.color, absTo, 1) : 0;
  const careful = rule === 'kill1' ? 4 : 1;
  score += dangerNow * (12 + m.from * 0.3) * careful;
  score -= dangerNext * (14 + m.to * 0.35) * careful;
  if (rule === 'home1') score += Math.max(m.from, 0) * 0.6;   // race one piece home
  if (level === 3) {
    // hard: line up the next capture, don't step onto an opponent's start square, finish what's close
    if (m.to <= LAST_TRACK) score += preyAhead(s, m.color, absTo) * (rule === 'kill1' ? 20 : 6);
    for (const c of s.colors) if (s.teams[c] !== s.teams[m.color] && absTo === START[c] && s.tokens[c].some(p => p === -1)) score -= 10;
    if (m.to > LAST_TRACK) score += 6;
    if (m.from >= 0 && m.from <= LAST_TRACK && isSafeAbs(absFrom) && dangerNext) score -= 8;
  }
  if (absTo >= 0 && isSafeAbs(absTo)) score += 8;
  // block an opponent's start square only lightly
  score += (m.to - Math.max(m.from, 0)) * 0.5;
  // prefer moving tokens further ahead so they finish
  score += Math.max(m.from, 0) * 0.08;
  return score;
}

// level: 1 easy (often careless), 2 normal, 3 hard (always the best move it sees)
export const BOT_LEVELS = { 1: 'সহজ', 2: 'মাঝারি', 3: 'কঠিন' };

// v66: the hard AI plays each of its moves, then each roll the next player could get (with that player
// moving the way a normal player would), and keeps the move that leaves it best off on average.
function stateValue(st, team, rule) {
  if (st.phase === 'over') return st.winnerTeam === team ? 1e6 : -1e6;
  return evaluate(st, st.tokens, team, rule);
}
const W = { k: 24, h: 6 };   // 24 play-outs of the next 6 moves (tested: more or longer was no better)
// the next few turns, played out with the same rolls for every move it weighs
function greedy(st) {
  let om = null, os = -Infinity;
  for (const x of legalMoves(st)) { const sc = scoreMove(st, x, 2); if (sc > os) { os = sc; om = x; } }
  return om;
}
function hardMove(s, moves, rand) {
  const rule = winRule(s), team = s.teams[s.colors[s.turn]];
  const rolls = [];
  for (let k = 0; k < W.k; k++) { const r = []; for (let i = 0; i < W.h * 2; i++) r.push(1 + Math.floor(rand() * 6)); rolls.push(r); }
  let best = null, bestV = -Infinity;
  for (const m of moves) {
    if (rule === 'kill1' && m.captures.length) return m;
    if (rule === 'home1' && m.to === HOME) return m;
    let s1;
    try { s1 = applyMove(s, m); } catch { continue; }
    if (s1.phase === 'over') return m;
    let v = 0;
    for (const r of rolls) {
      let st = s1, i = 0, plies = 0;
      while (st.phase !== 'over' && plies < W.h && i < r.length) {
        if (st.phase === 'roll') { st = applyRoll(st, r[i++]); continue; }
        const x = greedy(st);
        if (!x) break;
        st = applyMove(st, x); plies++;
      }
      v += stateValue(st, team, rule);
    }
    v = v / rolls.length + scoreMove(s, m, 2) * 0.05;
    if (v > bestV) { bestV = v; best = m; }
  }
  return best || moves[0];
}

export function chooseMove(s, rand = Math.random, level = 2) {
  const moves = legalMoves(s);
  if (!moves.length) return null;
  level = level === 1 || level === 3 ? level : 2;
  // easy: most of the time it just moves any piece (v61: clearly easier than before)
  if (level === 1 && rand() < 0.7) return moves[Math.floor(rand() * moves.length)];
  if (level === 3 && moves.length > 1) return hardMove(s, moves, rand);
  const noise = level === 1 ? 40 : level === 2 ? 2 : 0;
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    const sc = scoreMove(s, m, level) + rand() * noise;
    if (sc > bestScore) { bestScore = sc; best = m; }
  }
  return best;
}
