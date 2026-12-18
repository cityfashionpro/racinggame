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

console.log(pass, 'net tests passed');
