// node ludo/test/net.test.mjs : host + clients over an in-memory transport
import assert from 'node:assert/strict';
import { HostCore, ClientCore } from '../src/net.js';
import * as R from '../src/rules.js';
import { chooseMove } from '../src/bot.js';

const timing = { diceMs: 1, stepMs: 0, botThink: 1, turnMs: 200, awayMs: 5 };
const sleep = ms => new Promise(r => setTimeout(r, ms));

function setup(mode) {
  const clients = {};
  const host = new HostCore({
    me: { pid: 'H', name: 'হোস্ট' }, mode, timing,
    send: (pid, m) => clients[pid] && clients[pid].up && setTimeout(() => clients[pid].core.handle(JSON.parse(JSON.stringify(m))), 0),
    broadcast: m => { for (const c of Object.values(clients)) if (c.up) setTimeout(() => c.core.handle(JSON.parse(JSON.stringify(m))), 0); },
  });
  function addClient(pid, name, auto = true) {
    const c = { up: true };
    c.core = new ClientCore({
      me: { pid, name },
      send: m => c.up && setTimeout(() => host.handle(pid, JSON.parse(JSON.stringify(m))), 0),
      onChange: cc => {
        if (!auto || !cc.state || cc.state.phase === 'over') return;
        if (cc.state.turn !== cc.seat) return;
        if (cc.state.phase === 'roll') cc.roll();
        else { const m = chooseMove(cc.state); if (m) cc.move(m.color, m.token); }
      },
    });
    clients[pid] = c;
    c.core.hello();
    return c;
  }
  return { host, clients, addClient };
}

let pass = 0;
async function t(name, fn) { try { await fn(); pass++; } catch (e) { console.error('FAIL', name, e); process.exitCode = 1; } }

await t('1v1: friend joins, full game plays to the end, both see the same state', async () => {
  const { host, clients, addClient } = setup('1v1');
  // the host plays too, by reacting to its own changes
  host.onChange = h => {
    const s = h.state; if (!s || s.phase === 'over' || s.turn !== 0) return;
    setTimeout(() => { if (h.state === s) { if (s.phase === 'roll') h.act('H', { type: 'roll' }); else { const m = chooseMove(s); h.act('H', { type: 'move', color: m.color, token: m.token }); } } }, 0);
  };
  const b = addClient('B', 'বন্ধু');
  await sleep(20);
  assert.equal(host.seats[1].pid, 'B');
  assert.equal(b.core.seat, 1);
  assert.ok(host.canStart());
  host.start();
  for (let i = 0; i < 400 && host.state.phase !== 'over'; i++) await sleep(10);
  assert.equal(host.state.phase, 'over');
  await sleep(20);
  assert.deepEqual(b.core.state.tokens, host.state.tokens);
  assert.equal(b.core.state.winnerTeam, host.state.winnerTeam);
  host.destroy();
});

await t('2v2: 3 friends, one drops and the game plays for them, then they come back', async () => {
  const { host, clients, addClient } = setup('2v2');
  host.onChange = h => {
    const s = h.state; if (!s || s.phase === 'over' || s.turn !== 0) return;
    setTimeout(() => { if (h.state === s) { if (s.phase === 'roll') h.act('H', { type: 'roll' }); else { const m = chooseMove(s); h.act('H', { type: 'move', color: m.color, token: m.token }); } } }, 0);
  };
  addClient('A', 'A'); addClient('B', 'B'); addClient('C', 'C');
  await sleep(30);
  assert.deepEqual(host.seats.map(s => s.pid), ['H', 'A', 'B', 'C']);
  // a 5th is turned away
  let full = false;
  const d = addClient('D', 'D'); d.core.onFull = () => { full = true; };
  await sleep(20);
  assert.ok(full);
  host.start();
  await sleep(60);
  // B drops
  clients.B.up = false; host.leave('B');
  assert.equal(host.seats[2].connected, false);
  const seqBefore = host.state.seq;
  await sleep(300);
  assert.ok(host.state.seq > seqBefore, 'game kept going');
  // B comes back with the same id
  const b2 = addClient('B', 'B');
  await sleep(30);
  assert.equal(host.seats[2].connected, true);
  assert.equal(b2.core.seat, 2);
  assert.ok(b2.core.state && b2.core.state.seq >= 1);
  for (let i = 0; i < 1000 && host.state.phase !== 'over'; i++) await sleep(10);
  assert.equal(host.state.phase, 'over');
  host.destroy();
});

await t('a player who does nothing gets auto-played after the turn time', async () => {
  const { host, addClient } = setup('1v1');
  host.timing.turnMs = 60;
  addClient('B', 'B', false); // never acts
  await sleep(20);
  host.start();
  // host also idle; after ~60 ms the game rolls for them
  const s0 = host.state.seq;
  await sleep(200);
  assert.ok(host.state.seq > s0);
  host.destroy();
});

await t('only the player whose turn it is can act; lobby seat switching', async () => {
  const { host, addClient } = setup('2v2');
  const a = addClient('A', 'A', false);
  await sleep(20);
  assert.equal(host.seats[1].pid, 'A');
  a.core.sit(3);
  await sleep(20);
  assert.equal(host.seats[3].pid, 'A');
  assert.equal(host.seats[1].kind, 'open');
  host.setSeatKind(1, 'bot'); host.setSeatKind(2, 'bot');
  assert.ok(host.start());
  assert.equal(host.act('A', { type: 'roll' }), false); // red's turn
  host.destroy();
});

await t('online leave: no return in time = the other side wins; pressing leave = loses at once', async () => {
  let { host, clients, addClient } = setup('1v1');
  host.timing.rejoinMs = 80; host.timing.turnMs = 5000;
  addClient('B', 'B', false);
  await sleep(20);
  host.start();
  clients.B.up = false; host.leave('B');
  assert.ok(host.lobbyMsg().seats[1].away > 0, 'countdown shown');
  await sleep(150);
  assert.equal(host.state.phase, 'over');
  assert.equal(host.state.winnerTeam, host.state.teams.red);
  host.destroy();

  ({ host, clients, addClient } = setup('1v1'));
  host.timing.rejoinMs = 120; host.timing.turnMs = 5000;
  addClient('B', 'B', false);
  await sleep(20);
  host.start();
  clients.B.up = false; host.leave('B');
  await sleep(40);
  addClient('B', 'B', false);     // back in time
  await sleep(150);
  assert.notEqual(host.state.phase, 'over');
  assert.equal(host.lobbyMsg().seats[1].away, 0);
  host.handle('B', { t: 'bye' });  // presses leave
  assert.equal(host.state.phase, 'over');
  host.destroy();
});

await t('4 players each alone: one leaves, the other three play on', async () => {
  const { host, clients, addClient } = setup('4p');
  host.timing.rejoinMs = 30;
  addClient('A', 'A'); addClient('B', 'B'); addClient('C', 'C');
  host.onChange = h => {
    const s = h.state; if (!s || s.phase === 'over' || s.turn !== 0) return;
    setTimeout(() => { if (h.state === s) { if (s.phase === 'roll') h.act('H', { type: 'roll' }); else { const m = chooseMove(s); h.act('H', { type: 'move', color: m.color, token: m.token }); } } }, 0);
  };
  await sleep(30);
  assert.ok(host.start());
  clients.C.up = false; host.leave('C');
  await sleep(80);
  assert.ok(host.state.out.includes('blue'));
  assert.notEqual(host.state.phase, 'over');
  for (let i = 0; i < 1500 && host.state.phase !== 'over'; i++) await sleep(10);
  assert.equal(host.state.phase, 'over');
  assert.notEqual(host.state.winnerTeam, host.state.teams.blue);
  host.destroy();
});


await t('AI players: names from the AI list, talk during the game', async () => {
  const said = [], heard = [];
  const ai = [{ name: 'টেস্ট', avatar: '🦊', level: 3, pitch: 1.2, rate: 1, lines: { start: ['শুরু!'], six: ['ছক্কা!'], capture: ['খেলাম!'], captured: ['উফ!'], home: ['ঘরে!'], win: ['জিতলাম!'], lose: ['হারলাম!'] } }];
  const clients = {};
  const host = new HostCore({ me: { pid: 'H', name: 'হোস্ট' }, mode: '1v1', timing, ai,
    send: (pid, m) => clients[pid] && setTimeout(() => clients[pid].handle(JSON.parse(JSON.stringify(m))), 0),
    broadcast: m => { for (const c of Object.values(clients)) setTimeout(() => c.handle(JSON.parse(JSON.stringify(m))), 0); },
    onSay: m => said.push(m) });
  host.setSeatKind(1, 'bot');
  assert.equal(host.seats[1].name, 'টেস্ট');
  assert.equal(host.seats[1].avatar, '🦊');
  assert.equal(host.lobbyMsg().seats[1].ai, true);
  host.onChange = h => { const s = h.state; if (!s || s.phase === 'over' || s.turn !== 0) return;
    setTimeout(() => { if (h.state === s) { if (s.phase === 'roll') h.act('H', { type: 'roll' }); else { const m = chooseMove(s); h.act('H', { type: 'move', color: m.color, token: m.token }); } } }, 0); };
  host.start();
  for (let i = 0; i < 9000 && host.state.phase !== 'over'; i++) await sleep(10);
  await sleep(2000);
  assert.equal(host.state.phase, 'over', JSON.stringify({ turn: host.state.turn, seats: host.seats.map(x => [x.kind, x.pid, x.connected]), said: said.length }));
  assert.ok(said.length >= 2, 'AI said something');
  assert.ok(said.every(m => m.seat === 1 && typeof m.text === 'string'));
  assert.ok(said.some(m => m.text === 'জিতলাম!' || m.text === 'হারলাম!'), 'AI talks at the end');
  host.destroy();
});
console.log(pass, 'net tests passed');
