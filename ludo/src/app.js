// লুডু আড্ডা: screens, local play and online play over PeerJS (WebRTC).
import * as R from './rules.js?v=13';
import { HostCore, ClientCore, SEAT_COLORS, makeCode, DEFAULT_TIMING } from './net.js?v=13';
import { Board, PAL } from './board.js?v=13';
import { sfx, sound, setSound } from './sound.js?v=13';
import { chooseMove } from './bot.js?v=13';
import { AVATARS, loadProfile, saveProfile, recordGame, providers, isNativeApp, levelOf } from './profile.js?v=13';
import { settings, setSetting, duckMusic, audioCtx } from './audio.js?v=13';
import { music } from './music.js?v=13';
import { VoiceHost, VoiceClient } from './voice.js?v=13';

const $ = s => document.querySelector(s);
// 3D dice: a cube with six faces; PIPS lists which of the 3x3 dots each face shows
const PIPS = { 1: [5], 2: [1, 9], 3: [1, 5, 9], 4: [1, 3, 7, 9], 5: [1, 3, 5, 7, 9], 6: [1, 3, 4, 6, 7, 9] };
const CUBE = '<div class="cube">' + [1, 2, 3, 4, 5, 6].map(n => `<div class="f f${n}">` + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => `<i${PIPS[n].includes(i) ? ' class="p"' : ''}></i>`).join('') + '</div>').join('') + '</div>';
const FACE_ROT = { 1: [0, 0], 2: [0, -90], 3: [-90, 0], 4: [90, 0], 5: [0, 90], 6: [0, 180] };
function cubeTo(d, v, spins = 0, ms = 0) {
  const cube = d.querySelector('.cube');
  if (!cube) return;
  const [x, y] = FACE_ROT[v];
  d._sx = (d._sx || 0) + spins * 360 * (Math.random() < 0.5 ? 1 : 2);
  d._sy = (d._sy || 0) + spins * 360;
  cube.style.transition = ms ? `transform ${ms}ms cubic-bezier(.2,.7,.25,1.05)` : 'none';
  cube.style.transform = `rotateX(${x + d._sx}deg) rotateY(${y + d._sy}deg)`;
  d.dataset.v = v;
}
const $$ = s => [...document.querySelectorAll(s)];
const PEER_PREFIX = 'ludoadda-v1-';
const COLOR_BN = { red: 'লাল', green: 'সবুজ', yellow: 'হলুদ', blue: 'নীল' };
const EMOJIS = ['😂', '😎', '😡', '😭', '👍', '🔥', '🙏', '😱', 'ভালো চাল!', 'তাড়াতাড়ি চালো', 'হা হা, কেটে দিলাম', 'এইবার জিতবো', 'ধুর!', 'ভালো খেলা'];

// ---------- storage ----------
function rid(n = 12) { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(v => 'abcdefghijkmnpqrstuvwxyz23456789'[v % 32]).join(''); }
const store = {
  get(k, d = null) { try { const v = localStorage.getItem('ludo:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('ludo:' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('ludo:' + k); } catch {} },
};
const PARAMS = new URLSearchParams(location.search);
const TAB = (PARAMS.get('tab') || '').replace(/[^a-z0-9]/gi, '').slice(0, 8);
const AUTO = !!TAB && PARAMS.has('auto'); // test only: this tab plays itself
let PID = TAB ? 'tab' + TAB : store.get('pid');
if (!PID) { PID = rid(); store.set('pid', PID); }
let PROFILE = loadProfile();
function myName() {
  const v = $('#in-name').value.trim().slice(0, 16);
  if (v) { store.set('name', v); if (PROFILE.name !== v) { PROFILE.name = v; saveProfile(PROFILE); renderProfile(); } return v; }
  return PROFILE.name || store.get('name') || 'খেলোয়াড়';
}
function me() { return { pid: PID, name: myName(), avatar: PROFILE.avatar }; }

// ---------- screens ----------
let curScreen = 'home';
// menu music always; game music only if the player turned it on in settings
function playMusic() { music.play(curScreen === 'game' ? (settings.gameMusic ? 'game' : null) : 'menu'); }
function show(id) {
  $$('.screen').forEach(s => {
    const on = s.id === 'scr-' + id;
    if (on && s.classList.contains('hidden')) { s.classList.remove('enter'); void s.offsetWidth; s.classList.add('enter'); }
    s.classList.toggle('hidden', !on);
  });
  $('#emoji-pop').classList.add('hidden');
  curScreen = id;
  playMusic();
  if (id === 'home') refreshHome();
  voiceUI();
}
function overlay(id, on) { $('#ov-' + id).classList.toggle('hidden', !on); }
function message(text, then) {
  $('#msg-text').textContent = text;
  overlay('msg', true);
  $('#msg-ok').onclick = () => { overlay('msg', false); then && then(); };
}
let netTimer = null;
function netbar(text, ok = false, ms = 0) {
  const b = $('#netbar');
  clearTimeout(netTimer);
  if (!text) { b.classList.add('hidden'); return; }
  b.textContent = text;
  b.classList.toggle('ok', ok);
  b.classList.remove('hidden');
  if (ms) netTimer = setTimeout(() => b.classList.add('hidden'), ms);
}

// ---------- session ----------
// One active session: {kind: 'local'|'host'|'client', host?, client?, peer?}
let S = null;

function lobbyOf() { return S.kind === 'client' ? S.client.lobby : S.host.lobbyMsg(); }
function stateOf() { return S.kind === 'client' ? S.client.state : S.host.state; }
function deadlineOf() { return S.kind === 'client' ? S.client.deadline : (S.host.turnDeadline || 0); }
/** seat indices this device plays */
function mySeats() {
  const lb = lobbyOf();
  if (!lb) return [];
  return lb.seats.map((s, i) => (s.pid === PID || (S.kind === 'local' && s.kind === 'human')) ? i : -1).filter(i => i >= 0);
}
function seatPid(i) { return lobbyOf().seats[i].pid; }

function act(seat, action) {
  if (S.kind === 'client') {
    if (action.type === 'roll') S.client.roll(); else S.client.move(action.color, action.token);
  } else {
    S.host.act(seatPid(seat), action);
  }
}
function sendEmoji(e) {
  if (S.kind === 'client') S.client.emoji(e);
  else S.host.emoji(S.kind === 'local' ? seatPid(game.lastMine ?? mySeats()[0]) : PID, e);
}

function endSession() {
  if (!S) return;
  voiceStop();
  try { S.host && S.host.destroy(); } catch {}
  try { S.net && S.net.destroy(); } catch {}
  S = null;
  game.stop();
  netbar('');
}

// ---------- the game view ----------
const game = {
  board: null,
  queue: [],
  busy: false,
  shownSeq: -1,
  gameId: null,
  sentFor: -1,
  lastMine: null,
  timerRaf: 0,
  init() {
    this.board = new Board($('#board'));
    this.board.onTap = m => this.tapMove(m);
    $$('.pbar').forEach(b => {
      b.innerHTML = '<div class="av"><span></span><div class="ring"></div></div><div class="info"><div class="nm"></div><div class="sub"></div></div><button class="dice" aria-label="ছক্কা চালো">' + CUBE + '</button>';
      b.querySelector('.dice').addEventListener('click', () => this.tapDice(b));
    });
  },
  stop() { this.queue = []; this.busy = false; this.shownSeq = -1; this.gameId = null; cancelAnimationFrame(this.timerRaf); },
  bar(color) { return $(`.pbar[data-corner="${this.board.screenCorner(color)}"]`); },

  begin(state) {
    this.stop();
    this.gameId = state.colors.join() + ':' + Date.now();
    const mine = mySeats();
    const myColor = mine.length ? state.colors[mine[0]] : 'red';
    this.board.setRotation((3 - { red: 0, green: 1, yellow: 2, blue: 3 }[myColor] + 4) % 4);
    this.board.reset(state);
    this.board.setHints([]);
    const bw = $('.board-wrap');
    bw.classList.remove('enter'); void bw.offsetWidth; bw.classList.add('enter');
    if (state.seq <= 1) { this.intro = this.board.intro(); }
    this.shownSeq = state.seq;
    this.dice = {};
    this.renderBars(state);
    overlay('result', false);
    show('game');
    this.tick();
    this.afterState(state, true);
  },

  push(state) {
    if (!state) return;
    if (state.seq <= 1 && this.shownSeq > 1) { this.begin(state); return; }
    if (state.seq <= this.shownSeq) return;
    this.queue.push(state);
    this.pump();
  },

  async pump() {
    if (this.busy) return;
    this.busy = true;
    while (this.queue.length) {
      const st = this.queue.shift();
      if (st.seq <= this.shownSeq) continue;
      const gid = this.gameId;
      await this.play(st);
      if (gid !== this.gameId) break;
      this.shownSeq = st.seq;
      this.afterState(st, !this.queue.length);
    }
    this.busy = false;
  },

  async play(st) {
    const e = st.last;
    this.board.setHints([]);
    if (!e) return;
    if (e.type === 'roll' || e.type === 'noMove' || e.type === 'threeSixes') {
      const bar = this.bar(e.color);
      this.renderBars(st, e.color);
      const d = bar.querySelector('.dice');
      d.classList.remove('mine', 'idle');
      d.classList.add('rolling');
      sfx.dice();
      cubeTo(d, e.dice, 2, DEFAULT_TIMING.diceMs - 120);
      await wait(DEFAULT_TIMING.diceMs - 80);
      d.classList.remove('rolling');
      d.classList.add('landed');
      setTimeout(() => d.classList.remove('landed'), 400);
      this.dice[e.color] = e.dice;
      if (e.dice === 6) { sfx.six(); d.classList.add('six'); setTimeout(() => d.classList.remove('six'), 900); }
      if (e.type === 'noMove') { toast(e.dice === 6 ? 'চালার মতো গুটি নেই' : 'চাল নেই'); await wait(650); }
      if (e.type === 'threeSixes') { toast('পরপর তিন ছক্কা! পালা বাতিল'); await wait(900); }
    } else if (e.type === 'move') {
      await this.board.animateTo(st, {
        stepMs: DEFAULT_TIMING.stepMs,
        onStep: p => sfx.step(p),
        onHiss: () => sfx.hiss(),
        onCapture: () => { sfx.bite(); toast('🐍 সাপে কেটে দিল!'); vibrate(80); shake(); if (mySeats().includes(e.player)) this.myCaps = (this.myCaps || 0) + 1; },
        onHome: () => { sfx.home(); toast('গুটি ঘরে পৌঁছাল!'); },
      });
    }
  },

  face(d, v) { cubeTo(d, v); },

  renderBars(st, rolling = null) {
    const lb = lobbyOf();
    $$('.pbar').forEach(b => { b.classList.add('empty'); b.classList.remove('active', 'away'); });
    this.board.setActive(st.phase === 'over' ? null : (rolling || st.colors[st.turn]));
    const mine = mySeats();
    st.colors.forEach((c, i) => {
      const b = this.bar(c);
      const seat = lb && lb.seats[i];
      b.classList.remove('empty');
      b.style.setProperty('--pc', PAL[c].main);
      b.dataset.color = c;
      b.dataset.seat = i;
      const home = st.tokens[c].filter(p => p === R.HOME).length;
      b.querySelector('.av span').textContent = seat && seat.kind === 'bot' ? '🤖' : (seat && seat.avatar) || [...(st.players[i].name || '?')][0];
      b.querySelector('.nm').textContent = (seat ? seat.name : st.players[i].name) + (mine.includes(i) && S.kind !== 'local' ? ' (তুমি)' : '');
      let sub = `${COLOR_BN[c]} · ঘরে ${bn(home)}/৪`;
      if (st.mode === '2v2') sub = (st.teams[c] === 0 ? 'দল ১' : 'দল ২') + ' · ' + sub;
      if (seat && seat.kind === 'human' && !seat.connected) { sub = 'সংযোগ নেই, কম্পিউটার খেলছে'; b.classList.add('away'); }
      b.querySelector('.sub').textContent = sub;
      const active = st.phase !== 'over' && (rolling ? rolling === c : st.turn === i);
      b.classList.toggle('active', active);
      b.classList.toggle('mic', !!(seat && seat.mic && seat.connected !== false));
      if (active) this.board.setActive(c);
      const d = b.querySelector('.dice');
      if (!d.dataset.v) this.face(d, this.dice?.[c] || 6);
    });
  },

  afterState(st, last) {
    this.renderBars(st);
    if (!last) return;
    if (st.phase === 'over') { setTimeout(() => this.result(st), 600); return; }
    const mine = mySeats();
    const myTurn = mine.includes(st.turn);
    const color = st.colors[st.turn];
    const bar = this.bar(color);
    const d = bar.querySelector('.dice');
    $$('.dice').forEach(x => x.classList.remove('mine', 'idle'));
    const lb = lobbyOf();
    const name = lb.seats[st.turn].name;
    if (myTurn) this.lastMine = st.turn;
    if (myTurn && AUTO) setTimeout(() => {
      if (this.shownSeq !== st.seq) return;
      if (st.phase === 'roll') this.tapDice(bar); else { const m = chooseMove(st); if (m) this.tapMove(m); }
    }, 250);
    const who = S.kind === 'local' && mine.length > 1 ? `${name}, ` : '';
    if (st.phase === 'roll') {
      if (myTurn) {
        d.classList.add('mine');
        setBanner(`${who}তোমার পালা: ছক্কা চালো 🎲`);
        if (this.sentFor !== st.seq) { sfx.myTurn(); vibrate(40); }
      } else {
        d.classList.add('idle');
        setBanner(`${name}-এর পালা`);
      }
    } else if (st.phase === 'move') {
      if (myTurn) {
        const moves = R.legalMoves(st);
        this.board.setHints(moves);
        setBanner(`${who}কোন গুটি চালবে? (${bn(st.dice)})`);
        // only one real choice: play it
        const distinct = new Set(moves.map(m => m.color + m.from));
        if (distinct.size === 1) setTimeout(() => { if (this.shownSeq === st.seq && !this.busy) this.tapMove(moves[0]); }, 380);
      } else setBanner(`${name} চাল দিচ্ছে…`);
    }
  },

  tapDice(bar) {
    const st = stateOf();
    if (!st || this.busy || st.seq !== this.shownSeq || st.phase !== 'roll') return;
    const seat = +bar.dataset.seat;
    if (seat !== st.turn || !mySeats().includes(seat) || this.sentFor === st.seq) return;
    this.sentFor = st.seq;
    sfx.unlock();
    bar.querySelector('.dice').classList.remove('mine');
    act(seat, { type: 'roll' });
  },

  tapMove(m) {
    const st = stateOf();
    if (!st || this.busy || st.seq !== this.shownSeq || st.phase !== 'move') return;
    if (!mySeats().includes(st.turn) || this.sentFor === st.seq) return;
    this.sentFor = st.seq;
    this.board.setHints([]);
    act(st.turn, { type: 'move', color: m.color, token: m.token });
  },

  tick() {
    // turn timer ring for online games
    cancelAnimationFrame(this.timerRaf);
    const loop = () => {
      const st = stateOf && S ? stateOf() : null;
      $$('.pbar .ring').forEach(r => r.style.background = '');
      if (st && st.phase !== 'over' && S && S.kind !== 'local' && !this.busy) {
        const dl = deadlineOf();
        if (dl) {
          const left = Math.max(0, dl - Date.now());
          const frac = Math.min(1, left / DEFAULT_TIMING.turnMs);
          const ring = this.bar(st.colors[st.turn]).querySelector('.ring');
          const col = frac < 0.3 ? '#ff5a4f' : '#ffffffcc';
          ring.style.background = `conic-gradient(${col} ${frac * 360}deg, transparent 0)`;
          ring.style.mask = ring.style.webkitMask = 'radial-gradient(circle, transparent 62%, #000 64%)';
        }
      }
      this.timerRaf = requestAnimationFrame(loop);
    };
    this.timerRaf = requestAnimationFrame(loop);
  },

  result(st) {
    if (stateOf() !== st && stateOf()?.seq !== st.seq) return;
    const lb = lobbyOf();
    const mine = mySeats();
    const winners = st.colors.filter(c => st.teams[c] === st.winnerTeam);
    const iWon = S.kind !== 'local' && winners.some(c => mine.includes(st.colors.indexOf(c)));
    const names = winners.map(c => lb.seats[st.colors.indexOf(c)].name);
    let title;
    if (S.kind === 'local' && mine.length > 1) title = `${names.join(' আর ')} জিতেছে!`;
    else if (iWon || (S.kind === 'local' && winners.some(c => mine.includes(st.colors.indexOf(c))))) title = st.mode === '2v2' ? 'তোমার দল জিতেছে! 🎉' : 'তুমি জিতেছ! 🎉';
    else title = `${names.join(' আর ')} জিতেছে`;
    const won = title.includes('🎉') || (S.kind === 'local' && mine.length > 1);
    const gameKey = (S.code || 'local') + ':' + st.seq + ':' + st.winnerTeam;
    if (!(S.kind === 'local' && mine.length > 1) && mine.length && this.recorded !== gameKey) {
      this.recorded = gameKey;
      const homes = mine.reduce((a, i) => a + st.tokens[st.colors[i]].filter(p => p === R.HOME).length, 0);
      const got = recordGame(PROFILE, { won, online: S.kind !== 'local', captures: this.myCaps || 0, homes });
      $('#res-coins').innerHTML = `<span class="coin"></span> +${bn(got)} কয়েন`;
      $('#res-coins').classList.remove('hidden');
      setTimeout(() => sfx.coin(), 700);
      renderProfile();
    }
    this.myCaps = 0;
    won ? sfx.win() : sfx.lose();
    if (won) confetti();
    $('.trophy').textContent = won ? '🏆' : '🎲';
    $('#res-title').textContent = title;
    // order: finished first, then by progress
    const prog = c => st.tokens[c].reduce((a, p) => a + (p < 0 ? 0 : p + 1), 0);
    const order = st.finished.concat(st.colors.filter(c => !st.finished.includes(c)).sort((a, b) => prog(b) - prog(a)));
    $('#res-list').innerHTML = order.map(c => {
      const i = st.colors.indexOf(c);
      const home = st.tokens[c].filter(p => p === R.HOME).length;
      return `<li><span class="dot" style="background:${PAL[c].main}"></span>${esc(lb.seats[i].name)} <small>(${COLOR_BN[c]}, ঘরে ${bn(home)}/৪)</small></li>`;
    }).join('');
    const canAgain = S.kind !== 'client';
    $('#btn-again').classList.toggle('hidden', !canAgain);
    $('#btn-again').textContent = S.kind === 'host' ? 'আবার খেলো (রুমে ফেরো)' : 'আবার খেলো';
    if (!canAgain) $('#res-list').insertAdjacentHTML('afterend', '');
    overlay('result', true);
    setBanner(S.kind === 'client' ? 'হোস্ট চাইলে আবার শুরু করবে' : 'খেলা শেষ');
  },

  emoji(msg) {
    const st = stateOf();
    if (!st) return;
    const c = st.colors[msg.seat];
    if (!c) return;
    const b = this.bar(c);
    b.querySelector('.bubble')?.remove();
    b.classList.remove('wiggle'); void b.offsetWidth; b.classList.add('wiggle');
    const el = document.createElement('div');
    el.className = 'bubble';
    el.textContent = msg.e;
    b.appendChild(el);
    sfx.emoji();
    setTimeout(() => el.remove(), 2600);
  },
};

function bn(n) { return String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]); }
function wait(ms) { return new Promise(r => setTimeout(r, ms)); }
function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function vibrate(ms) { try { navigator.vibrate && navigator.vibrate(ms); } catch {} }
function confetti() {
  const cv = document.createElement('canvas');
  cv.className = 'confetti';
  document.body.appendChild(cv);
  const dpr = Math.min(2, devicePixelRatio || 1);
  cv.width = innerWidth * dpr; cv.height = innerHeight * dpr;
  const g = cv.getContext('2d');
  const cols = ['#e5484d', '#2fa36b', '#f2b62c', '#3b7be0', '#ffffff', '#ff9ad5'];
  const ps = Array.from({ length: 160 }, () => ({
    x: Math.random() * cv.width, y: -Math.random() * cv.height * 0.6, w: (6 + Math.random() * 8) * dpr, h: (8 + Math.random() * 10) * dpr,
    vx: (Math.random() - 0.5) * 3 * dpr, vy: (2 + Math.random() * 4) * dpr, r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.3, c: cols[Math.floor(Math.random() * cols.length)],
  }));
  const t0 = performance.now();
  const step = now => {
    g.clearRect(0, 0, cv.width, cv.height);
    for (const p of ps) {
      p.x += p.vx + Math.sin((now + p.r * 1000) / 400) * dpr; p.y += p.vy; p.r += p.vr;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2))); g.restore();
    }
    if (now - t0 < 4500) requestAnimationFrame(step); else cv.remove();
  };
  requestAnimationFrame(step);
}
function shake() { const b = $('.board-wrap'); b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
let toastT = null;
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('show'); void el.offsetWidth; el.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('show'), 1300); }
function setBanner(t) {
  const b = $('#banner');
  if (b.textContent === t) return;
  b.textContent = t;
  b.classList.remove('swap'); void b.offsetWidth; b.classList.add('swap');
}

// ---------- common change handler ----------
function onChange() {
  if (!S) return;
  const lb = lobbyOf();
  const st = stateOf();
  if (S.kind === 'local') store.set('local', S.host.snapshot());
  if (S.kind === 'host') store.set('host', { code: S.code, t: Date.now(), snap: S.host.snapshot() });
  if (st) {
    if (game.gameId == null) game.begin(st);
    else game.push(st);
    if (!game.busy) game.renderBars(game.queue.length ? stateOf() : st);
  } else if (S.kind !== 'local') {
    if (game.gameId != null) { game.stop(); overlay('result', false); }
    renderLobby(lb);
    if ($('#scr-lobby').classList.contains('hidden')) show('lobby');
  }
}

// ---------- seat cards (lobby and setup) ----------
let seatKeys = {};
function seatCard(s, i, mode, extra = {}, where = '') {
  const key = s.kind + ':' + (s.pid || '') + ':' + s.color;
  const pop = seatKeys[where + i] !== key ? ' pop' : '';
  seatKeys[where + i] = key;
  const team = mode === '2v2' ? `<span class="team">দল ${i % 2 ? '২' : '১'}</span>` : '';
  let nm, sub;
  if (s.kind === 'open') { nm = 'খালি'; sub = extra.openSub || 'বন্ধুর অপেক্ষায়'; }
  else if (s.kind === 'bot') { nm = 'কম্পিউটার'; sub = extra.botSub || ''; }
  else { nm = esc(s.name || 'খেলোয়াড়'); sub = s.connected === false ? 'সংযোগ নেই' : (extra.humanSub || 'তৈরি'); }
  const me = s.pid === PID ? ' me' : '';
  return `<button style="--d:${i * 70}ms" class="seat${pop} ${s.color} ${s.kind}${me}${s.mic ? ' mic' : ''}${s.connected === false && s.kind === 'human' ? ' away' : ''}" data-seat="${i}">${team}<div class="pawn" style="background:${PAL[s.color].main}">${s.kind === 'bot' ? '🤖' : s.kind === 'human' ? esc(s.avatar || '') : ''}</div><div class="nm">${nm}</div><div class="sub">${sub}</div></button>`;
}

function renderLobby(lb) {
  if (!lb) return;
  const isHost = S.kind === 'host';
  $('#room-code').textContent = S.code || lb.code || '-----';
  $('#seg-lobby-mode').classList.toggle('hidden', !isHost);
  $$('#seg-lobby-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === lb.mode));
  const open = lb.seats.filter(s => s.kind === 'open').length;
  $('#lobby-seats').innerHTML = lb.seats.map((s, i) => seatCard(s, i, lb.mode, isHost ? { openSub: 'ছুঁলে কম্পিউটার বসবে', botSub: 'ছুঁলে খালি হবে' } : { openSub: 'ছুঁলে এখানে বসবে' }, 'l')).join('');
  $$('#lobby-seats .seat').forEach(b => b.onclick = () => {
    const i = +b.dataset.seat, s = lb.seats[i];
    if (isHost) { if (s.kind === 'open') S.host.setSeatKind(i, 'bot'); else if (s.kind === 'bot') S.host.setSeatKind(i, 'open'); }
    else if (s.kind === 'open') S.client.sit(i);
  });
  $('#btn-start').classList.toggle('hidden', !isHost);
  $('#btn-start').disabled = open > 0;
  const modeTxt = lb.mode === '2v2' ? '2 vs 2: মুখোমুখি দুজন এক দল।' : '1 vs 1।';
  $('#lobby-hint').textContent = isHost
    ? (open ? `${modeTxt} বন্ধুদের কোড বা লিংক পাঠাও। খালি ঘরে কম্পিউটারও বসাতে পারো।` : `${modeTxt} সবাই তৈরি, শুরু করো!`)
    : `${modeTxt} হোস্ট খেলা শুরু করবে।`;
}

// ---------- local and computer games ----------
let setupKind = 'bot', setupMode = '1v1', setupSeats = [];
function openSetup(kind) {
  seatKeys = {};
  setupKind = kind;
  $('#setup-title').textContent = kind === 'bot' ? 'কম্পিউটারের সাথে' : 'এক ফোনে সবাই';
  buildSetupSeats();
  show('setup');
}
function buildSetupSeats() {
  $$('#seg-setup-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === setupMode));
  const colors = SEAT_COLORS[setupMode];
  const name = myName();
  setupSeats = colors.map((c, i) => i === 0
    ? { color: c, kind: 'human', pid: PID, name, avatar: PROFILE.avatar, connected: true }
    : setupKind === 'bot' ? { color: c, kind: 'bot', name: 'কম্পিউটার' } : { color: c, kind: 'human', name: 'খেলোয়াড় ' + (i + 1), connected: true });
  renderSetupSeats();
}
function renderSetupSeats() {
  $('#setup-hint').textContent = (setupMode === '2v2' ? 'মুখোমুখি দুজন এক দল। ' : '') + 'অন্য ঘর ছুঁলে কম্পিউটার আর মানুষ বদলায়।';
  $('#setup-seats').innerHTML = setupSeats.map((s, i) => seatCard(s, i, setupMode, { humanSub: i === 0 ? 'প্রস্তুত' : 'এই ফোনে' }, 's')).join('');
  $$('#setup-seats .seat').forEach(b => b.onclick = () => {
    const i = +b.dataset.seat;
    if (i === 0) return;
    const s = setupSeats[i];
    setupSeats[i] = s.kind === 'bot' ? { color: s.color, kind: 'human', name: 'খেলোয়াড় ' + (i + 1), connected: true } : { color: s.color, kind: 'bot', name: 'কম্পিউটার' };
    renderSetupSeats();
  });
}
function startLocal(restore = null) {
  endSession();
  const host = new HostCore({ me: me(), mode: setupMode, local: true, restore, onChange: () => onChange(), onEmoji: m => game.emoji(m) });
  S = { kind: 'local', host };
  if (!restore) {
    setupSeats.forEach((s, i) => {
      if (i === 0) return;
      if (s.kind === 'bot') host.setSeatKind(i, 'bot');
      else { host.setSeatKind(i, 'local'); host.seats[i].name = s.name; }
    });
    host.start();
  } else onChange();
}

// ---------- online: PeerJS transport ----------
const dbgLines = [];
function dbg(t) {
  if (!TAB) return;
  dbgLines.push(new Date().toISOString().slice(14, 19) + ' ' + t);
  const el = $('#lobby-status'); if (el) el.textContent = dbgLines.slice(-6).join(' | ');
}
const ICE_HINT = 'ইন্টারনেট চেক করো। মোবাইল ডেটা আর ওয়াই-ফাই দুটোতেই চলে।';

class PeerHostNet {
  constructor(code, cb) {
    this.code = code; this.cb = cb; this.conns = new Map(); this.seen = new Map(); this.dead = false;
    this.open();
    this.ping = setInterval(() => this.heartbeat(), 4000);
  }
  open() {
    this.peer = new Peer(PEER_PREFIX + this.code, { debug: 0 });
    this.peer.on('open', id => { dbg('host open ' + id); this.cb.onOpen(); });
    this.peer.on('connection', conn => { dbg('incoming ' + conn.peer); this.attach(conn); });
    this.peer.on('disconnected', () => { if (!this.dead) setTimeout(() => { try { this.peer.reconnect(); } catch {} }, 1500); });
    this.peer.on('error', e => { dbg('host err ' + e.type); this.cb.onError(e.type, e); });
  }
  attach(conn) {
    let pid = null;
    conn.on('data', m => {
      if (!m || typeof m !== 'object') return;
      if (m.t === 'hello' && typeof m.pid === 'string') {
        pid = m.pid.slice(0, 24);
        const old = this.conns.get(pid);
        if (old && old !== conn) { try { old.close(); } catch {} }
        this.conns.set(pid, conn);
      }
      if (!pid) return;
      this.seen.set(pid, Date.now());
      if (m.t === 'pong') return;
      this.cb.onData(pid, m);
    });
    conn.on('close', () => { if (pid && this.conns.get(pid) === conn) { this.conns.delete(pid); this.cb.onClose(pid); } });
    conn.on('error', () => {});
  }
  heartbeat() {
    const now = Date.now();
    for (const [pid, conn] of this.conns) {
      if (now - (this.seen.get(pid) || now) > 15000) { this.conns.delete(pid); try { conn.close(); } catch {} this.cb.onClose(pid); continue; }
      this.send(pid, { t: 'ping' });
    }
  }
  send(pid, m) { const c = this.conns.get(pid); if (c && c.open) try { c.send(m); } catch {} }
  broadcast(m) { for (const pid of this.conns.keys()) this.send(pid, m); }
  destroy() { this.dead = true; clearInterval(this.ping); this.broadcast({ t: 'closed' }); setTimeout(() => { try { this.peer.destroy(); } catch {} }, 300); }
}

class PeerClientNet {
  constructor(code, cb) {
    this.code = code; this.cb = cb; this.dead = false; this.tries = 0; this.conn = null; this.last = 0;
    this.peer = new Peer({ debug: 0 });
    this.peer.on('open', id => { dbg('client open ' + id); this.connect(); });
    this.peer.on('disconnected', () => { if (!this.dead) setTimeout(() => { try { this.peer.reconnect(); } catch {} }, 1500); });
    this.peer.on('error', e => {
      dbg('client err ' + e.type);
      if (e.type === 'peer-unavailable') { this.cb.onStatus('nohost'); this.retry(); }
      else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'socket-closed') { this.cb.onStatus('net'); this.retry(); }
      else this.cb.onStatus('error', e.type);
    });
    this.watch = setInterval(() => {
      if (this.conn && this.conn.open && Date.now() - this.last > 15000) { try { this.conn.close(); } catch {} }
    }, 3000);
  }
  connect() {
    if (this.dead) return;
    if (this.peer.disconnected) { try { this.peer.reconnect(); } catch {} }
    const conn = this.peer.connect(PEER_PREFIX + this.code, { reliable: true, serialization: 'json' });
    this.conn = conn;
    dbg('connecting…');
    const to = setTimeout(() => { if (!conn.open) { dbg('conn timeout'); this.fails = (this.fails || 0) + 1; if (this.fails >= 2) this.cb.onStatus('p2p'); try { conn.close(); } catch {} this.retry(); } }, 12000);
    conn.on('open', () => { dbg('conn open'); clearTimeout(to); this.tries = 0; this.fails = 0; this.last = Date.now(); this.cb.onOpen(); });
    conn.on('data', m => {
      this.last = Date.now();
      if (m && m.t === 'ping') { try { conn.send({ t: 'pong' }); } catch {} return; }
      if (m && m.t === 'closed') { this.cb.onStatus('closed'); return; }
      this.cb.onData(m);
    });
    conn.on('close', () => { clearTimeout(to); if (this.conn === conn && !this.dead) { this.cb.onStatus('lost'); this.retry(); } });
    conn.on('error', () => {});
  }
  retry() {
    if (this.dead || this.retryT) return;
    this.tries++;
    if (this.tries > 40) { this.cb.onStatus('giveup'); return; }
    this.retryT = setTimeout(() => { this.retryT = null; this.connect(); }, Math.min(3000, 800 + this.tries * 400));
  }
  send(m) { if (this.conn && this.conn.open) try { this.conn.send(m); } catch {} }
  destroy() { this.dead = true; clearInterval(this.watch); clearTimeout(this.retryT); this.send({ t: 'bye' }); setTimeout(() => { try { this.peer.destroy(); } catch {} }, 300); }
}

const WEB_URL = 'https://cityfashionpro.github.io/racinggame/ludo/';
function roomUrl(code) { return (isNativeApp() ? WEB_URL : location.origin + location.pathname) + '?r=' + code; }
function setUrl(code) { history.replaceState(null, '', code ? '?r=' + code + (TAB ? '&tab=' + TAB : '') : location.pathname + (TAB ? '?tab=' + TAB : '')); }

function startHost(mode, restore = null, code = null) {
  if (typeof Peer === 'undefined') { message('অনলাইন খেলার ফাইল লোড হয়নি। পেজটা আবার খোলো।'); return; }
  endSession();
  code = code || makeCode();
  let host;
  const net = new PeerHostNet(code, {
    onOpen: () => { netbar('রুম তৈরি, বন্ধুদের অপেক্ষায়', true, 2500); if (!V || V.peer !== net.peer) voiceStart(net, 'host', net.code); },
    onData: (pid, m) => host.handle(pid, m),
    onClose: pid => host.leave(pid),
    onError: (type) => {
      if (type === 'unavailable-id') {
        if (restore) { netbar('আগের রুম আবার খুলছি…'); setTimeout(() => { try { net.peer.destroy(); } catch {} net.open(); }, 4000); }
        else { const nc = makeCode(); net.code = nc; S.code = nc; host.code = nc; try { net.peer.destroy(); } catch {} net.open(); setUrl(nc); onChange(); }
      } else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
        netbar('সার্ভারের সাথে সংযোগ নেই। ' + ICE_HINT);
      } else if (type === 'browser-incompatible') {
        message('এই ব্রাউজারে অনলাইন খেলা চলে না। Chrome দিয়ে খোলো।');
      }
    },
  });
  host = new HostCore({
    me: me(), mode, code, restore,
    send: (pid, m) => net.send(pid, m), broadcast: m => net.broadcast(m),
    onChange: () => onChange(), onEmoji: m => game.emoji(m),
  });
  S = { kind: 'host', host, net, code };
  setUrl(code);
  $('#btn-share2').classList.remove('hidden');
  if (restore && restore.state) { netbar('খেলা আবার চালু হলো', true, 2500); }
  onChange();
}

function startClient(code) {
  if (typeof Peer === 'undefined') { message('অনলাইন খেলার ফাইল লোড হয়নি। পেজটা আবার খোলো।'); return; }
  endSession();
  let client;
  const net = new PeerClientNet(code, {
    onOpen: () => { netbar('সংযুক্ত', true, 1500); client.hello(); if (!V || V.peer !== net.peer) voiceStart(net, 'client', code); },
    onData: m => client.handle(m),
    onStatus: (s, x) => {
      if (s === 'nohost') netbar(S && S.client && S.client.lobby ? 'হোস্টের সাথে সংযোগ নেই, আবার চেষ্টা করছি…' : `রুম ${code} খুঁজছি… হোস্টের পেজ খোলা আছে তো?`);
      else if (s === 'lost') netbar('সংযোগ কেটে গেছে, আবার জোড়া লাগাচ্ছি…');
      else if (s === 'net') netbar('ইন্টারনেট নেই? আবার চেষ্টা করছি…');
      else if (s === 'p2p') netbar('রুম পাওয়া গেছে, কিন্তু সরাসরি জোড়া লাগছে না। আবার চেষ্টা করছি… না হলে ওয়াই-ফাই বা মোবাইল ডেটা বদলে দেখো।');
      else if (s === 'closed') { endSession(); store.del('room'); message('হোস্ট রুম বন্ধ করে দিয়েছে।', goHome); }
      else if (s === 'giveup') { endSession(); message('রুমের সাথে জোড়া লাগানো গেল না। কোডটা ঠিক আছে কিনা দেখো।', goHome); }
      else netbar('সমস্যা: ' + x);
    },
  });
  client = new ClientCore({
    me: me(),
    send: m => net.send(m),
    onChange: () => onChange(),
    onEmoji: m => game.emoji(m),
    onFull: m => { endSession(); store.del('room'); message(m.started ? 'এই রুমে খেলা শুরু হয়ে গেছে।' : 'রুমে আর জায়গা নেই।', goHome); },
    onRematch: () => overlay('result', false),
  });
  S = { kind: 'client', client, net, code };
  store.set('room', { code, t: Date.now() });
  setUrl(code);
  $('#room-code').textContent = code;
  $('#lobby-seats').innerHTML = '';
  $('#lobby-hint').textContent = 'রুমে ঢুকছি…';
  $('#btn-start').classList.add('hidden');
  $('#seg-lobby-mode').classList.add('hidden');
  $('#btn-share2').classList.remove('hidden');
  show('lobby');
  netbar(`রুম ${code}-এ যোগ দিচ্ছি…`);
}

function goHome() {
  endSession();
  overlay('result', false); overlay('menu', false);
  setUrl(null);
  refreshResume();
  show('home');
}

function quitGame() {
  if (S && S.kind === 'host') store.del('host');
  if (S && S.kind === 'client') store.del('room');
  if (S && S.kind === 'local') store.del('local');
  goHome();
}

async function share(code) {
  const url = roomUrl(code);
  const text = `লুডু আড্ডায় আমার সাথে খেলো! রুম কোড: ${code}`;
  if (navigator.share) { try { await navigator.share({ title: 'লুডু আড্ডা', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  copy(url, 'লিংক কপি হয়েছে');
}
async function copy(text, done) {
  try { await navigator.clipboard.writeText(text); netbar(done, true, 1800); }
  catch { prompt('কপি করো:', text); }
}

function refreshResume() {
  const loc = store.get('local');
  const ok = loc && loc.state && loc.state.phase !== 'over';
  $('#btn-resume').classList.toggle('hidden', !ok);
  if (ok) $('#btn-resume .sub').textContent = (loc.mode === '2v2' ? '2 vs 2' : '1 vs 1') + ', এই ফোনে';
}

// ---------- profile ----------
const PAWN_SVG = c => `<svg viewBox="0 0 40 56" class="hpawn hp-${c}"><ellipse cx="20" cy="52" rx="14" ry="4" fill="#0006"/><path d="M7 50 Q7 40 14.5 36 Q11.5 31 12.5 27 Q13.5 20 20 20 Q26.5 20 27.5 27 Q28.5 31 25.5 36 Q33 40 33 50 Z" fill="url(#hg-${c})"/><circle cx="20" cy="13" r="9" fill="url(#hg-${c})"/><ellipse cx="16.5" cy="9.5" rx="3.2" ry="2.2" fill="#fff9"/><ellipse cx="14" cy="40" rx="2.5" ry="5" fill="#fff5"/></svg>`;
const HERO_COL = { red: ['#ffb3ba', '#e8384f', '#8f1328'], green: ['#a8f0c8', '#1fae68', '#0b5e36'], yellow: ['#fff0a8', '#f5b40b', '#a35f00'], blue: ['#b5d3ff', '#2f74e6', '#123c8c'] };
function heroStage() {
  const grads = Object.entries(HERO_COL).map(([c, [l, m, d]]) => `<radialGradient id="hg-${c}" cx="35%" cy="30%" r="80%"><stop offset="0" stop-color="${l}"/><stop offset=".45" stop-color="${m}"/><stop offset="1" stop-color="${d}"/></radialGradient>`).join('');
  $('#hero-stage').innerHTML = `<svg width="0" height="0" style="position:absolute"><defs>${grads}</defs></svg>
    <div class="hero-board"><i class="q red"></i><i class="q green"></i><i class="q yellow"></i><i class="q blue"></i><i class="mid"></i></div>
    ${Object.keys(HERO_COL).map(PAWN_SVG).join('')}
    <div class="hero-shadow"></div><div class="hero-dice">${CUBE}</div>`;
}
function refreshHome() {
  $('#pc-av').textContent = PROFILE.avatar;
  $('#pc-name').textContent = PROFILE.name || 'নাম দাও';
  const lv = levelOf(PROFILE);
  $('#pc-lvl').textContent = bn(lv.level);
  $('#pc-xp').style.width = Math.round(lv.frac * 100) + '%';
  $('#pc-coins b').textContent = bn((PROFILE.coins || 0).toLocaleString('en-US'));
}
function renderProfile() {
  refreshHome();
  const st = PROFILE.stats;
  const lv = levelOf(PROFILE);
  $('#prof-stats').innerHTML = `<span><b>লেভেল ${bn(lv.level)}</b> (${bn(lv.into)}/${bn(lv.need)})</span>` + (st.played
    ? `<span><b>${bn(st.played)}</b> খেলা</span><span><b>${bn(st.won)}</b> জয়</span><span><b>${bn(st.captures)}</b> কাটা</span><span><b>${bn(st.best)}</b> টানা জয়</span>`
    : '<span>প্রথম খেলাটা খেলো, এখানে তোমার হিসাব জমবে</span>');
  const acc = PROFILE.account;
  const pg = $('#btn-pg');
  pg.classList.toggle('hidden', !providers.playgames.available());
  pg.classList.toggle('on', !!acc);
  pg.querySelector('.tx').textContent = acc ? `Play Games: ${acc.name || 'লগইন করা'}` : 'Google Play Games দিয়ে লগইন';
}
function openProfile() {
  const g = $('#avatar-grid');
  g.innerHTML = AVATARS.map(a => `<button class="${a === PROFILE.avatar ? 'on' : ''}">${a}</button>`).join('');
  g.querySelectorAll('button').forEach(b => b.onclick = () => {
    sfx.click();
    PROFILE.avatar = b.textContent; saveProfile(PROFILE); renderProfile();
    g.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b));
  });
  renderProfile();
  overlay('profile', true);
}
function closeProfile() { myName(); renderProfile(); overlay('profile', false); }

// ---------- settings ----------
function renderSettings() {
  $('#vol-music').value = settings.musicVol; $('#vol-sfx').value = settings.sfxVol; $('#vol-voice').value = settings.voiceVol;
  document.querySelectorAll('#ov-settings input[type=range]').forEach(r => r.style.setProperty('--p', r.value * 100 + '%'));
  $('#tog-music').classList.toggle('on', settings.musicOn); $('#tog-sfx').classList.toggle('on', settings.sfxOn);
  $('#tog-gmusic').classList.toggle('on', settings.gameMusic);
}
function wireSettings() {
  $('#btn-settings').onclick = () => { sfx.unlock(); renderSettings(); overlay('settings', true); };
  $('#btn-settings2').onclick = () => { overlay('menu', false); renderSettings(); overlay('settings', true); };
  $('#btn-close-settings').onclick = () => overlay('settings', false);
  $('#ov-settings').onclick = e => { if (e.target.id === 'ov-settings') overlay('settings', false); };
  $('#tog-music').onclick = () => { audioCtx(); setSetting('musicOn', !settings.musicOn); renderSettings(); };
  $('#tog-sfx').onclick = () => { setSetting('sfxOn', !settings.sfxOn); renderSettings(); sfx.click(); };
  $('#tog-gmusic').onclick = () => { audioCtx(); setSetting('gameMusic', !settings.gameMusic); renderSettings(); playMusic(); };
  $('#vol-music').oninput = e => setSetting('musicVol', +e.target.value);
  $('#vol-sfx').oninput = e => setSetting('sfxVol', +e.target.value);
  $('#vol-sfx').onchange = () => sfx.click();
  document.querySelectorAll('#ov-settings input[type=range]').forEach(r => r.addEventListener('input', () => r.style.setProperty('--p', r.value * 100 + '%')));
  $('#vol-voice').oninput = e => { setSetting('voiceVol', +e.target.value); V && V.setVolume(+e.target.value); };
}

// ---------- voice chat ----------
let V = null; // VoiceHost or VoiceClient while in an online room
function voiceStart(net, kind, code) {
  voiceStop();
  try {
    if (!net || !net.peer || !window.RTCPeerConnection) return;
    V = kind === 'host' ? new VoiceHost(net.peer, voiceUI) : new VoiceClient(net.peer, PEER_PREFIX + code, PID, voiceUI);
    V.setVolume(settings.voiceVol);
  } catch (e) { V = null; }
  voiceUI();
}
function voiceStop() { if (V) { try { V.destroy(); } catch {} V = null; } voiceUI(); }
async function toggleMic() {
  if (!V) return;
  sfx.unlock(); V.resume();
  const want = !V.micOn;
  try {
    const on = await V.setMic(want);
    if (S && S.kind === 'host') S.host.setMic(PID, on); else if (S && S.kind === 'client') S.client.mic(on);
    if (on) netbar('মাইক চালু: সবাই তোমার কথা শুনছে', true, 2200);
  } catch (e) {
    netbar('মাইক চালু করা যায়নি (অনুমতি দেওয়া হয়নি)। খেলা আগের মতোই চলবে।', false, 4000);
  }
  voiceUI();
}
function toggleSpk() { if (!V) return; sfx.unlock(); V.resume(); V.setSpeaker(!V.speaker); voiceUI(); }
function voiceUI() {
  const on = !!V;
  duckMusic(!!(V && (V.micOn || V.connected())));
  ['#btn-mic', '#btn-spk'].forEach(id => $(id).classList.toggle('hidden', !on));
  $('#lobby-voice').classList.toggle('hidden', !on);
  if (!on) return;
  $('#btn-mic').classList.toggle('off', !V.micOn);
  $('#btn-spk').classList.toggle('off', !V.speaker);
  $('#btn-mic2').classList.toggle('on', V.micOn);
  $('#btn-mic2 b').textContent = V.micOn ? 'মাইক বন্ধ করো' : 'মাইক চালু করো';
  $('#btn-spk2').classList.toggle('on', V.speaker);
  $('#btn-spk2 span').textContent = V.speaker ? '🔊' : '🔇';
  $('#btn-spk2 b').textContent = V.speaker ? 'শুনছি' : 'শব্দ বন্ধ';
}

async function playGamesSignIn(silent) {
  try {
    const acc = await providers.playgames.signIn(silent);
    if (!acc) { if (!silent) netbar('Play Games লগইন হয়নি', false, 3000); return; }
    PROFILE.account = acc;
    if (!PROFILE.name && acc.name) { PROFILE.name = acc.name.slice(0, 16); $('#in-name').value = PROFILE.name; store.set('name', PROFILE.name); }
    saveProfile(PROFILE); renderProfile();
    if (!silent) netbar('Play Games-এ লগইন হয়েছে', true, 2500);
  } catch (e) { if (!silent) netbar('Play Games পাওয়া যাচ্ছে না', false, 3000); }
}

// ---------- wiring ----------
function wire() {
  $('#in-name').value = PROFILE.name || store.get('name') || '';
  $('#btn-profile').onclick = () => { sfx.unlock(); sfx.click(); openProfile(); };
  $('#btn-profile-ok').onclick = () => closeProfile();
  $('#ov-profile').onclick = e => { if (e.target.id === 'ov-profile') closeProfile(); };
  $('#in-name').addEventListener('keydown', e => { if (e.key === 'Enter') closeProfile(); });
  wireSettings();
  $('#btn-mic').onclick = $('#btn-mic2').onclick = () => toggleMic();
  $('#btn-spk').onclick = $('#btn-spk2').onclick = () => toggleSpk();
  // first tap anywhere: browsers allow sound only after it
  const first = () => { audioCtx(); music.wake(); V && V.resume(); };
  document.addEventListener('pointerdown', first, { passive: true });
  $$('.mega, .minib, .round-btn').forEach(b => b.addEventListener('click', () => sfx.click()));
  $('#btn-pg').onclick = () => { sfx.unlock(); playGamesSignIn(false); };
  $('#in-name').addEventListener('change', () => myName());
  $$('[data-go]').forEach(b => b.addEventListener('click', () => {
    sfx.unlock();
    const g = b.dataset.go;
    if (g === 'online') show('online');
    else if (g === 'bot' || g === 'local') openSetup(g);
    else if (g === 'rules') show('rules');
    else goHome();
  }));
  let onlineMode = '1v1';
  $$('#seg-online-mode button').forEach(b => b.onclick = () => { onlineMode = b.dataset.mode; $$('#seg-online-mode button').forEach(x => x.classList.toggle('on', x === b)); });
  $$('#seg-setup-mode button').forEach(b => b.onclick = () => { setupMode = b.dataset.mode; buildSetupSeats(); });
  $$('#seg-lobby-mode button').forEach(b => b.onclick = () => S && S.kind === 'host' && S.host.setMode(b.dataset.mode));
  $('#btn-create').onclick = () => { sfx.unlock(); myName(); startHost(onlineMode); };
  $('#in-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  $('#btn-join').onclick = () => {
    sfx.unlock(); myName();
    const code = $('#in-code').value.trim().toUpperCase();
    if (code.length !== 5) { message('৫ অক্ষরের রুম কোড লেখো।'); return; }
    startClient(code);
  };
  $('#in-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-join').click(); });
  $('#btn-setup-start').onclick = () => { sfx.unlock(); setupSeats[0].name = myName(); store.del('local'); startLocal(); };
  $('#btn-resume').onclick = () => { sfx.unlock(); const snap = store.get('local'); if (snap) { setupMode = snap.mode; startLocal(snap); } };
  $('#btn-start').onclick = () => { sfx.unlock(); S && S.kind === 'host' && S.host.start(); };
  $('#btn-share').onclick = () => S && share(S.code);
  $('#btn-share2').onclick = () => { overlay('menu', false); S && S.code && share(S.code); };
  $('#btn-copy').onclick = () => S && copy(S.code, 'কোড কপি হয়েছে');
  $('#btn-lobby-leave').onclick = () => quitGame();
  $('#btn-menu').onclick = () => { $('#btn-share2').classList.toggle('hidden', !(S && S.code)); overlay('menu', true); };
  $('#btn-close-menu').onclick = () => overlay('menu', false);
  $('#btn-rules2').onclick = () => message($$('.rules li').map(l => '• ' + l.textContent).join('\n'));
  $('#btn-quit').onclick = () => {
    overlay('menu', false);
    const online = S && S.kind !== 'local';
    if (S && S.kind === 'host') message('তুমি হোস্ট। তুমি বেরোলে সবার খেলা বন্ধ হবে।', () => quitGame());
    else if (online) quitGame();
    else quitGame();
  };
  $('#btn-again').onclick = () => {
    overlay('result', false);
    if (!S) return goHome();
    if (S.kind === 'local') { S.host.rematch(); S.host.start(); }
    else if (S.kind === 'host') S.host.rematch();
  };
  $('#btn-home').onclick = () => quitGame();
  const pop = $('#emoji-pop');
  pop.innerHTML = EMOJIS.map(e => `<button class="${e.length > 3 ? 'txt' : ''}">${e}</button>`).join('');
  pop.querySelectorAll('button').forEach(b => b.onclick = () => { pop.classList.add('hidden'); S && sendEmoji(b.textContent); });
  $('#btn-emoji').onclick = () => pop.classList.toggle('hidden');
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S && S.kind === 'client' && S.client.lobby) S.net.send({ t: 'sync' }); });
}

function boot() {
  heroStage();
  renderProfile();
  if (providers.playgames.available()) playGamesSignIn(true);
  game.init();
  wire();
  refreshResume();
  const code = (new URLSearchParams(location.search).get('r') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (code.length === 5) {
    const h = store.get('host');
    if (!TAB && h && h.code === code && Date.now() - h.t < 3 * 3600e3) { startHost(h.snap.mode, h.snap, code); return; }
    $('#in-code').value = code;
    if (store.get('name')) { startClient(code); return; }
    show('online');
    netbar('নাম লিখে "যোগ দাও" চাপো', true, 4000);
    $('#in-name').focus();
    // the name box is on the home screen; put a copy here
    const card = $('#btn-join').parentElement;
    if (!card.querySelector('.name-copy')) {
      const inp = document.createElement('input');
      inp.className = 'name-copy'; inp.placeholder = 'তোমার নাম'; inp.maxLength = 16;
      inp.oninput = () => { $('#in-name').value = inp.value; };
      card.insertBefore(inp, $('#in-code'));
      setTimeout(() => inp.focus(), 50);
    }
    return;
  }
  show('home');
  if (!PROFILE.name) setTimeout(openProfile, 900);
}

window.__ludo = { get S() { return S; }, game, R };
boot();
