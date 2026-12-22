// Computer player: scores every legal move and picks the best.
import { legalMoves, absPos, isSafeAbs, isOut, HOME, LAST_TRACK, START, winRule } from './rules.js?v=64';

// How many squares behind `abs` (1..6) an opponent token sits, on the main track.
function threatsAt(s, color, abs) {
  if (abs < 0 || isSafeAbs(abs)) return 0;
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

export function scoreMove(s, m, level = 2) {
  let score = 0;
  const rule = winRule(s);
  // the quick-win rules: the winning move beats everything, and in "first capture" safety counts for much more
  if (rule === 'kill1' && m.captures.length) return 10000;
  if (rule === 'home1' && m.to === HOME) return 10000;
  const absTo = absPos(m.color, m.to);
  const absFrom = absPos(m.color, m.from);
  if (m.captures.length) score += 60 + 0.4 * Math.max(...m.captures.map(c => s.tokens[c.color][c.token]));
  if (m.to === HOME) score += 45;
  if (m.from === -1) score += 35;
  if (m.from <= LAST_TRACK && m.to > LAST_TRACK && m.to !== HOME) score += 25; // into the home column, safe
  const dangerNow = m.from >= 0 && m.from <= LAST_TRACK ? threatsAt(s, m.color, absFrom) : 0;
  const dangerNext = m.to <= LAST_TRACK ? threatsAt(s, m.color, absTo) : 0;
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

export function chooseMove(s, rand = Math.random, level = 2) {
  const moves = legalMoves(s);
  if (!moves.length) return null;
  level = level === 1 || level === 3 ? level : 2;
  // easy: most of the time it just moves any piece (v61: clearly easier than before)
  if (level === 1 && rand() < 0.7) return moves[Math.floor(rand() * moves.length)];
  const noise = level === 1 ? 40 : level === 2 ? 2 : 0;
  let best = null, bestScore = -Infinity;
  for (const m of moves) {
    const sc = scoreMove(s, m, level) + rand() * noise;
    if (sc > bestScore) { bestScore = sc; best = m; }
  }
  return best;
}
