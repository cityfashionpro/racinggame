// node ludo/test/rules.test.mjs
import assert from 'node:assert/strict';
import * as R from '../src/rules.js';
import { chooseMove } from '../src/bot.js';

let pass = 0;
function t(name, fn) { try { fn(); pass++; } catch (e) { console.error('FAIL', name, e); process.exitCode = 1; } }

const P2 = [{ name: 'A', kind: 'human' }, { name: 'B', kind: 'bot' }];
const P4 = [1, 2, 3, 4].map(i => ({ name: 'P' + i, kind: 'bot' }));

t('track entry squares line up', () => {
  for (const c of R.COLORS) {
    assert.equal(R.absPos(c, 0), R.START[c]);
    assert.equal(R.absPos(c, 50), (R.START[c] + 50) % 52);
    assert.equal(R.absPos(c, 51), -1);
  }
});

t('need a six to leave the yard; no-move passes turn', () => {
  let s = R.createGame('1v1', P2);
  s = R.applyRoll(s, 3);
  assert.equal(s.last.type, 'noMove');
  assert.equal(R.currentColor(s), 'yellow');
  assert.equal(s.phase, 'roll');
});

t('six enters, gives extra roll', () => {
  let s = R.createGame('1v1', P2);
  s = R.applyRoll(s, 6);
  assert.equal(s.phase, 'move');
  assert.equal(R.legalMoves(s).length, 1); // four yard tokens collapse to one move
  s = R.applyMove(s, { color: 'red', token: 0 });
  assert.equal(s.tokens.red[0], 0);
  assert.equal(R.currentColor(s), 'red');
  assert.equal(s.phase, 'roll');
});

t('three sixes forfeits', () => {
  let s = R.createGame('1v1', P2);
  s.tokens.red = [5, -1, -1, -1];
  s = R.applyRoll(s, 6); s = R.applyMove(s, { color: 'red', token: 0 });
  s = R.applyRoll(s, 6); s = R.applyMove(s, { color: 'red', token: 0 });
  s = R.applyRoll(s, 6);
  assert.equal(s.last.type, 'threeSixes');
  assert.equal(R.currentColor(s), 'yellow');
  assert.equal(s.tokens.red[0], 17);
});

t('capture sends home and gives bonus; safe squares protect', () => {
  let s = R.createGame('1v1', P2);
  // yellow token at rel 0 (abs 26) is on a safe square: red cannot capture there
  s.tokens.yellow = [0, -1, -1, -1];
  s.tokens.red = [23, -1, -1, -1]; // abs 23
  s = R.applyRoll(s, 3);
  let mv = R.legalMoves(s)[0];
  assert.equal(mv.captures.length, 0);
  // yellow at rel 2 (abs 28) is not safe
  s = R.createGame('1v1', P2);
  s.tokens.yellow = [2, -1, -1, -1];
  s.tokens.red = [24, -1, -1, -1];
  s = R.applyRoll(s, 4);
  mv = R.legalMoves(s)[0];
  assert.equal(mv.captures.length, 1);
  s = R.applyMove(s, mv);
  assert.equal(s.tokens.yellow[0], -1);
  assert.equal(R.currentColor(s), 'red');
  assert.equal(s.phase, 'roll');
});

t('exact roll needed for home; home gives bonus; win', () => {
  let s = R.createGame('1v1', P2);
  s.tokens.red = [53, 56, 56, 56];
  s = R.applyRoll(s, 5);
  assert.equal(s.last.type, 'noMove');
  assert.equal(R.currentColor(s), 'yellow');
  s = R.applyRoll(s, 1); // yellow can't move
  s = R.applyRoll(s, 3);
  s = R.applyMove(s, { color: 'red', token: 0 });
  assert.equal(s.phase, 'over');
  assert.equal(s.winnerTeam, 0);
  assert.deepEqual(s.finished, ['red']);
});

t('teammates do not capture each other in 2v2', () => {
  let s = R.createGame('2v2', P4);
  s.tokens.red = [24, -1, -1, -1];
  s.tokens.yellow = [2, -1, -1, -1]; // abs 28, partner of red
  s = R.applyRoll(s, 4);
  assert.equal(R.legalMoves(s)[0].captures.length, 0);
});

t('finished player moves partner tokens in 2v2', () => {
  let s = R.createGame('2v2', P4);
  s.tokens.red = [56, 56, 56, 56];
  s.finished = ['red'];
  s.tokens.yellow = [10, -1, -1, -1];
  assert.deepEqual(R.controlledColors(s, 'red'), ['yellow']);
  s = R.applyRoll(s, 2);
  const mv = R.legalMoves(s);
  assert.equal(mv[0].color, 'yellow');
  s = R.applyMove(s, mv[0]);
  assert.equal(s.tokens.yellow[0], 12);
});

t('illegal moves are rejected', () => {
  let s = R.createGame('1v1', P2);
  s = R.applyRoll(s, 6);
  assert.throws(() => R.applyMove(s, { color: 'yellow', token: 0 }));
  assert.throws(() => R.applyRoll(s, 4));
});

function playOut(mode, seed) {
  let x = seed;
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  let s = R.createGame(mode, mode === '1v1' ? P2 : P4);
  let steps = 0;
  while (s.phase !== 'over' && steps < 20000) {
    const d = 1 + Math.floor(rnd() * 6);
    s = R.applyRoll(s, d);
    if (s.phase === 'move') s = R.applyMove(s, chooseMove(s, rnd));
    // invariants
    for (const c of s.colors) for (const p of s.tokens[c]) assert.ok(p >= -1 && p <= 56);
    steps++;
  }
  return { s, steps };
}

t('bot games finish (1v1 and 2v2)', () => {
  const stats = { '1v1': [], '2v2': [] };
  for (const mode of ['1v1', '2v2']) {
    for (let seed = 1; seed <= 200; seed++) {
      const { s, steps } = playOut(mode, seed * 7919);
      assert.equal(s.phase, 'over', mode + ' seed ' + seed);
      if (mode === '2v2') {
        const team = s.colors.filter(c => s.teams[c] === s.winnerTeam);
        assert.ok(team.every(c => R.allHome(s, c)));
      }
      stats[mode].push(steps);
    }
  }
  const avg = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length);
  console.log('avg rolls per game', '1v1', avg(stats['1v1']), '2v2', avg(stats['2v2']));
});

t('bot beats a random mover most of the time', () => {
  let wins = 0, N = 300;
  for (let g = 0; g < N; g++) {
    let s = R.createGame('1v1', P2);
    while (s.phase !== 'over') {
      s = R.applyRoll(s, R.randomDice());
      if (s.phase === 'move') {
        const ms = R.legalMoves(s);
        s = R.applyMove(s, R.currentColor(s) === 'red' ? chooseMove(s) : ms[Math.floor(Math.random() * ms.length)]);
      }
    }
    if (s.winnerTeam === 0) wins++;
  }
  console.log('bot vs random win rate', (wins / N).toFixed(2));
  assert.ok(wins / N > 0.6);
});

t('3 and 4 players each alone: games finish, the first home wins', () => {
  for (const mode of ['3p', '4p']) {
    for (let seed = 1; seed <= 100; seed++) {
      const { s } = playOut(mode, seed * 104729);
      assert.equal(s.phase, 'over', mode + ' seed ' + seed);
      const winner = s.colors.find(c => s.teams[c] === s.winnerTeam);
      assert.ok(R.allHome(s, winner), mode + ' winner has all home');
      assert.equal(s.colors.filter(c => s.teams[c] === s.winnerTeam).length, 1);
    }
  }
});

t('v84: with 3 or 4 each alone, the game goes on after the first home until one is left', () => {
  for (const mode of ['3p', '4p']) {
    for (let seed = 1; seed <= 60; seed++) {
      const { s } = playOut(mode, seed * 7919);
      assert.equal(s.phase, 'over');
      assert.equal(s.finished.length, s.colors.length - 1, mode + ' all but one finished');
      assert.equal(s.places.length, s.colors.length);
      assert.deepEqual(s.places.slice(0, s.finished.length), s.finished);
      assert.equal(s.winnerTeam, s.teams[s.finished[0]]);
      assert.equal(R.placeOf(s, s.finished[0]), 1);
    }
  }
  // the first home gets place 1 and the game goes on with the next player
  let s = R.createGame('3p', []);
  s.tokens.red = [53, 56, 56, 56];
  s = R.applyRoll(s, 3);
  s = R.applyMove(s, { color: 'red', token: 0 });
  assert.equal(s.phase, 'roll'); assert.equal(s.last.place, 1); assert.equal(R.currentColor(s), 'green');
  assert.equal(R.placeOf(s, 'red'), 1); assert.equal(R.placeOf(s, 'green'), 0);
  // a player who is home keeps their place when they leave
  const kept = R.forfeit(s, 'red');
  assert.equal(kept, s);
  // the others leave: the game ends, red 1st, the last to leave 2nd
  s = R.forfeit(s, 'yellow');
  assert.equal(s.phase, 'over'); assert.deepEqual(s.places, ['red', 'green', 'yellow']); assert.equal(s.winnerTeam, s.teams.red);
});

t('leaving: 1v1 and 2v2 side loses at once; with 4 the others play on', () => {
  let s = R.createGame('1v1', []);
  s = R.forfeit(s, 'yellow');
  assert.equal(s.phase, 'over'); assert.equal(s.winnerTeam, s.teams.red);
  s = R.createGame('2v2', []);
  s = R.forfeit(s, 'green');
  assert.equal(s.phase, 'over'); assert.equal(s.winnerTeam, s.teams.red);
  s = R.createGame('4p', []);
  s = R.forfeit(s, 'red');            // red's turn: passes on
  assert.equal(s.phase, 'roll'); assert.equal(s.colors[s.turn], 'green');
  assert.deepEqual(R.controlledColors(s, 'red'), []);
  s = R.forfeit(s, 'yellow');
  s = R.forfeit(s, 'blue');
  assert.equal(s.phase, 'over'); assert.equal(s.winnerTeam, s.teams.green);
  // an out player's tokens can't be captured and they never get a turn
  s = R.createGame('3p', []);
  s.tokens.yellow = [10, -1, -1, -1];
  s = R.forfeit(s, 'yellow');
  for (let i = 0; i < 200 && s.phase !== 'over'; i++) {
    assert.notEqual(s.colors[s.turn], 'yellow');
    if (s.phase === 'roll') s = R.applyRoll(s, 1 + (i * 5) % 6);
    else { const m = R.legalMoves(s)[0]; assert.ok(m.captures.every(c => c.color !== 'yellow')); s = R.applyMove(s, m); }
  }
});

t('computer levels: hard beats easy most of the time', () => {
  let wins = 0; const N = 60;
  for (let g = 0; g < N; g++) {
    let seed = g * 7 + 1; const rnd = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    let s = R.createGame('1v1', []);
    for (let i = 0; i < 4000 && s.phase !== 'over'; i++) {
      if (s.phase === 'roll') s = R.applyRoll(s, 1 + Math.floor(rnd() * 6));
      else s = R.applyMove(s, chooseMove(s, rnd, s.turn === 0 ? 3 : 1));
    }
    if (s.winnerTeam === s.teams.red) wins++;
  }
  console.log('hard vs easy win rate', (wins / N).toFixed(2));
  assert.ok(wins / N > 0.6);
});

t('dice is fair', () => {
  const c = [0, 0, 0, 0, 0, 0];
  for (let i = 0; i < 60000; i++) c[R.randomDice() - 1]++;
  for (const v of c) assert.ok(Math.abs(v - 10000) < 500, c.join(','));
});

console.log(pass, 'tests passed');
