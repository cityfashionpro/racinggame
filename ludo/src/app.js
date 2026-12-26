// লুডু আড্ডা: screens, local play and online play over PeerJS (WebRTC).
import * as R from './rules.js?v=95';
import { HostCore, ClientCore, SEAT_COLORS, makeCode, DEFAULT_TIMING, THROW_GAP } from './net.js?v=95';
import { Board, PAL } from './board.js?v=95';
import { sfx, sound, setSound } from './sound.js?v=95';
import { chooseMove } from './bot.js?v=95';
import { AVATARS, loadProfile, saveProfile, recordGame, providers, isNativeApp, levelOf } from './profile.js?v=95';
import { settings, setSetting, duckMusic, audioCtx, setAway } from './audio.js?v=95';
import { music } from './music.js?v=95';
import { VoiceHost, VoiceClient } from './voice.js?v=95';
import { cloud } from './cloud.js?v=95';
import { ads, appInfo, appUpdate, billing, push, appNav, nativeAuth, googleOneTap, CLIENT_RX, keepAwake } from './native.js?v=95';
import { normalizeAi, speak, canSpeak, setVoiceLang } from './ai.js?v=95';
import * as FV from './funvoice.js?v=95';
import { CONFIG } from './config.js?v=95';
import { COUNTRIES, TOP_COUNTRIES, flag as ccFlag, countryName, guessCountry } from './countries.js?v=95';
import { LANGS, getLang, setLang, savedLang, tr } from './i18n.js?v=95';
import { fillAbout } from './about.js?v=95';
import { probe, Door } from './match.js?v=95';
import { playThrow, THROW_GROUPS, throwIcon } from './throws.js?v=95';
import { KIND_TABS, preview, setFrame, setDice, cleanSkins } from './closet.js?v=95';
import { cleanChat, wasCleaned, QUICK, CHAT_GAP, CHAT_BURST } from './chat.js?v=95';
import { WatchRoom, forWatchers, CHEERS, CHEER_EMOJI, cheerText, cheerTake, WATCH_QUICK, cleanName, WATCH_MAX } from './watch.js?v=95';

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
if (!PROFILE.country) { PROFILE.country = guessCountry(); saveProfile(PROFILE); }
function myName() {
  const v = $('#in-name').value.trim().slice(0, 16);
  if (v) { store.set('name', v); if (PROFILE.name !== v) { PROFILE.name = v; saveProfile(PROFILE); renderProfile(); } return v; }
  return PROFILE.name || store.get('name') || 'খেলোয়াড়';
}
function me() { return { pid: PID, uid: cloud.ready ? cloud.uid : '', name: myName(), avatar: PROFILE.avatar, cc: PROFILE.country || '', sk: mySk() || undefined, ph: myPhoto() || undefined }; }
// ---------- v54: a player's own photo, or their animal face when there is none ----------
const photosOn = () => !C.on() || (cloud.cfg('photos_enabled', true) !== false && cloud.cfg('photos_enabled', true) !== 'false');
function myPhoto() { return C.on() && photosOn() && cloud.profile && cloud.profile.photo || ''; }
function phUrl(ph) { return photosOn() ? cloud.photoUrl(ph) : ''; }
// HTML for an avatar spot: the photo when there is one, else the emoji (or the fallback)
function avHTML(av, ph, fb = '🙂') {
  const u = phUrl(ph), face = av || fb;
  return u ? `<img class="av-ph" src="${esc(u)}" alt="" loading="lazy" decoding="async" data-fb="${esc(face)}">` : esc(face);
}
function setAv(el, av, ph, fb) { if (el) el.innerHTML = avHTML(av, ph, fb); }
// a photo that can't load (removed, offline) falls back to the face
document.addEventListener('error', e => { const t = e.target; if (t && t.classList && t.classList.contains('av-ph')) t.replaceWith(document.createTextNode(t.dataset.fb || '🙂')); }, true);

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
  keepAwake(id === 'game' || id === 'lobby');
  document.body.classList.toggle('ingame', id === 'game' || id === 'lobby');   // v67: the background stands still while playing   // v56: the screen stays on while a game or its lobby is open
  playMusic();
  if (id === 'home') { refreshHome(); if (cloud.enabled) maybePromo(); if (updWaiting) showUpdate(); startPush(); setTimeout(autoGoogle, 1500); }
  else googleOneTap.webCancel();
  if (id === 'rules') requestAnimationFrame(layoutRules);
  if (id === 'home') requestAnimationFrame(fitHero);
  voiceUI();
  placeAds();
  if (cloud.enabled) cloudUI();
  syncUrl();
}
function overlay(id, on) {
  $('#ov-' + id).classList.toggle('hidden', !on);
  // v70: while a sheet is open, the screen behind it stands still (its moving pictures cost the phone's
  // graphics the most), so the sheet opens in one smooth step
  document.body.classList.toggle('ov-open', !!document.querySelector('.overlay:not(.hidden):not(#ov-cheer)'));
  if (id === 'result') placeAds();
  if (!on && curScreen === 'home' && id !== 'auth') setTimeout(autoGoogle, 900);   // v53: once the sheet on the menu closes
  if (!on && id !== 'promo' && cloud.enabled && curScreen === 'home') maybePromo();   // waiting pop-ups come once the sheet closes
  if (SHEET_OPEN[id]) syncUrl();
}

// ---------- addresses and the back button ----------
// Menu pages and sheets have their own address (#/online, #/shop …), so refresh and bookmarks open them.
// The browser's or the phone's back button closes the open sheet, leaves a page, and in a game asks before quitting.
// A room keeps its own ?r=CODE address, as before.
const SHEET_OPEN = {
  shop: () => openShop(), friends: () => openFriends(), profile: () => openProfile(), notes: () => openNotes(),
  settings: () => { renderSettings(); overlay('settings', true); },
  closet: () => C.on() ? openCloset() : cloud.enabled && !cloud.banned ? cloud.on('ready', function once() { cloud.off && cloud.off('ready', once); if (!openCloset.done) { openCloset.done = 1; openCloset(); } }) : openCloset(),
};
let routeReady = false, applying = false, navPushed = 0, navSkip = 0, gameUrl = '';
const inPlay = () => curScreen === 'game' || curScreen === 'lobby';
function navLevel(h) { return !h ? 0 : SHEET_OPEN[h.slice(2)] ? 2 : 1; }
function wantHash() {
  const sheet = Object.keys(SHEET_OPEN).find(id => !$('#ov-' + id).classList.contains('hidden'));
  if (sheet) return '#/' + sheet;
  if (curScreen === 'online' || curScreen === 'rules') return '#/' + curScreen;
  if (curScreen === 'setup') return setupKind === 'bot' ? '#/ai' : '#/local';
  return '';
}
function syncUrl() {
  if (!routeReady || applying) return;
  if (inPlay()) { gameUrl = location.pathname + location.search; return; }
  const h = wantHash(), cur = location.hash;
  if (h === cur) return;
  const search = new URLSearchParams(location.search); search.delete('r');
  const url = location.pathname + (search.toString() ? '?' + search : '') + h;
  if (navLevel(h) > navLevel(cur)) { history.pushState({ ludo: 1 }, '', url); navPushed++; }
  else if (navLevel(h) < navLevel(cur) && navPushed > 0) { navPushed--; navSkip++; history.back(); }
  else history.replaceState({ ludo: 1 }, '', url);
}
// close whatever sits on top; true if something was closed
function closeTop() {
  const open = $$('.overlay:not(.hidden)');
  if (!open.length) return false;
  const id = open[open.length - 1].id.slice(3);
  if (id === 'msg') $('#msg-ok').click();
  else if (id === 'entry') closeEntry(false);
  else if (id === 'match') $('#btn-mm-cancel').click();
  else overlay(id, false);
  return true;
}
function applyHash(h) {
  applying = true;
  try {
    const id = (h || '').replace(/^#\//, '');
    // sheets the address doesn't name close
    Object.keys(SHEET_OPEN).forEach(k => { if (k !== id && !$('#ov-' + k).classList.contains('hidden')) overlay(k, false); });
    if (!$('#ov-entry').classList.contains('hidden')) closeEntry(false);
    ['auth', 'promo'].forEach(k => { if (!$('#ov-' + k).classList.contains('hidden')) overlay(k, false); });
    if (SHEET_OPEN[id]) { if ($('#ov-' + id).classList.contains('hidden')) SHEET_OPEN[id](); }
    else if (id === 'online' || id === 'rules') { if (curScreen !== id) show(id); }
    else if (id === 'ai' || id === 'local') { if (curScreen !== 'setup' || setupKind !== (id === 'ai' ? 'bot' : 'local')) openSetup(id === 'ai' ? 'bot' : 'local'); }
    else if (curScreen !== 'home') goHome();
  } finally { applying = false; }
}
function appBack() {
  if (closeTop()) return;
  if (inPlay()) { $('#btn-menu').click(); return; }
  if (curScreen !== 'home') { goHome(); return; }
  appNav.exit();
}
window.addEventListener('popstate', () => {
  if (!routeReady) return;
  if (navSkip) { navSkip--; syncUrl(); return; }
  if (navPushed > 0) navPushed--;
  if (inPlay()) {
    // stay in the game: put its address back and ask before quitting
    history.pushState({ ludo: 1 }, '', gameUrl || location.pathname + location.search);
    if (!closeTop()) $('#btn-menu').click();
    return;
  }
  applyHash(location.hash);
});
function message(text, then) {
  $('#msg-text').textContent = text;
  overlay('msg', true);
  $('#msg-ok').onclick = () => { overlay('msg', false); then && then(); };
}
// v87: the game's own question box in place of the browser's confirm() and prompt(), which can't be shown
// in the player's language or styled. Resolves true/false, or with input: the typed text / null.
let askDone = null;
function ask(text, { ok = 'ঠিক আছে', no = 'বাতিল', danger = false, icon = '❓', input = null, copy = null } = {}) {
  if (askDone) askDone(null);
  return new Promise(res => {
    const inp = $('#ask-in'), okb = $('#ask-ok'), nob = $('#ask-no'), field = input != null || copy != null;
    $('#ask-ic').textContent = icon;
    // translated here once, as a whole, so a name inside stays as it is
    { const sp = document.createElement('span'); sp.setAttribute('data-no-tr', ''); sp.textContent = tr(text); $('#ask-text').replaceChildren(sp); }
    okb.textContent = ok; okb.classList.toggle('danger', !!danger); okb.classList.toggle('primary', !danger);
    nob.textContent = no || ''; nob.classList.toggle('hidden', !no);
    inp.classList.toggle('hidden', !field); inp.readOnly = copy != null; inp.value = copy != null ? copy : '';
    inp.placeholder = input || ''; if (input) inp.setAttribute('placeholder', input);
    const done = v => { if (askDone !== done) return; askDone = null; overlay('ask', false); okb.onclick = nob.onclick = inp.onkeydown = null; res(v); };
    askDone = done;
    okb.onclick = () => done(input != null ? inp.value : true);
    nob.onclick = () => done(input != null ? null : false);
    inp.onkeydown = e => { if (e.key === 'Enter') okb.click(); };
    $('#ov-ask').onclick = e => { if (e.target.id === 'ov-ask' && no) nob.click(); };
    overlay('ask', true);
    if (field) setTimeout(() => { inp.focus(); if (copy != null) inp.select(); }, 60);
    else setTimeout(() => okb.focus(), 60);
  });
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

function lobbyOf() { return S.client ? S.client.lobby : S.host.lobbyMsg(); }
// the room code as five letter tiles
function setRoomCode(code) {
  const el = $('#room-code');
  if (el.dataset.code === code) return;
  el.dataset.code = code;
  el.setAttribute('aria-label', code);
  el.innerHTML = [...code].map((ch, i) => `<span style="--i:${i}">${esc(ch)}</span>`).join('');
}

// game-style tiles for picking how many play (same buttons, richer look)
const PAWN = c => `<svg class="pw ${c}" viewBox="0 0 20 26"><circle cx="10" cy="7" r="5.4"/><path d="M3.6 24.5c0-6.4 2.8-10.6 6.4-10.6s6.4 4.2 6.4 10.6z"/></svg>`;
const MODE_TILE = {
  '1v1': { art: PAWN('red') + '<i class="mvs">VS</i>' + PAWN('green'), sub: 'দুজনে' },
  '2v2': { art: '<span class="pair">' + PAWN('red') + PAWN('yellow') + '</span><i class="mvs">VS</i><span class="pair">' + PAWN('green') + PAWN('blue') + '</span>', sub: 'দুই দলে' },
  '3p': { art: PAWN('red') + PAWN('green') + PAWN('yellow'), sub: 'সবাই একা' },
  '4p': { art: PAWN('red') + PAWN('green') + PAWN('yellow') + PAWN('blue'), sub: 'সবাই একা' },
};
function decorateModes() {
  $$('.seg.modes button[data-mode]').forEach((b, i) => {
    const t = MODE_TILE[b.dataset.mode];
    if (!t || b.querySelector('.m-art')) return;
    const label = b.textContent.trim();
    b.innerHTML = `<span class="m-art">${t.art}</span><b>${esc(label)}</b><small>${t.sub}</small><i class="m-ok">✓</i>`;
    b.style.setProperty('--d', (i % 4) * 60 + 'ms');
  });
}

const predKey = s => JSON.stringify([s.tokens, s.turn, s.phase, s.finished, s.winnerTeam || null]);
function stateOf() { return S.client ? S.client.state : S.host.state; }
function deadlineOf() { return S.client ? S.client.deadline : (S.host.turnDeadline || 0); }
const watching = () => !!S && S.kind === 'watch';
/** seat indices this device plays */
function mySeats() {
  const lb = lobbyOf();
  if (!lb) return [];
  return lb.seats.map((s, i) => (s.pid === PID || (S.kind === 'local' && s.kind === 'human')) ? i : -1).filter(i => i >= 0);
}
function seatPid(i) { return lobbyOf().seats[i].pid; }

function act(seat, action) {
  if (watching()) return;   // v65: a watcher never plays
  if (S.kind === 'client') {
    if (action.type === 'roll') { game.preRoll(stateOf()?.colors[seat]); S.client.roll(); } else S.client.move(action.color, action.token);
  } else {
    S.host.act(seatPid(seat), action);
  }
}
// v33: throw something funny at another player's picture
let throwReady = 0;
function throwFromSeat() {
  const st = stateOf(), lb = lobbyOf();
  if (S.kind !== 'local') return mySeats()[0];
  const t = st && lb && lb.seats[st.turn];
  return t && t.kind === 'human' ? st.turn : (game.lastMine ?? mySeats()[0]);
}
function sendThrow(to, item) {
  const now = Date.now();
  if (watching() || now < throwReady) return false;
  throwReady = now + THROW_GAP + 300;
  if (S.kind === 'client') S.client.throwItem(to, item);
  else S.host.throwItem(seatPid(throwFromSeat()), to, item);
  return true;
}
function sendEmoji(e) {
  if (watching()) return;
  if (S.kind === 'client') S.client.emoji(e);
  else S.host.emoji(S.kind === 'local' ? seatPid(game.lastMine ?? mySeats()[0]) : PID, e);
}

function endSession() {
  closeHub();
  if (!S) return;
  if (S.kind === 'host' && cloud.ready) cloud.roomEnd(S.code);
  voiceStop();
  try { S.host && S.host.destroy(); } catch {}
  try { S.net && S.net.destroy(); } catch {}
  S = null;
  game.stop();
  netbar('');
}

// ---------- the game view ----------
// v60/v63: the recorded fun lines
const FUN = {
  // v63: the recorded fun lines are the AI players' own voices. An AI taunts you when it captures your
  // piece, groans when you capture its piece, cheers its own six, asks for the number it needs, nudges
  // you when you're slow, and gloats or sulks at the end. They never speak as if you were talking about
  // your own move. In a game with no AI player, only the nudge to roll plays.
  prev: null, behind: {}, noSix: {}, hurryT: [], saidSeq: -1,
  seatOf(st, c) { const lb = lobbyOf(); const i = st.colors.indexOf(c); return lb && lb.seats[i] ? lb.seats[i] : null; },
  isBot(st, c) { const s = this.seatOf(st, c); return !!(s && s.kind === 'bot'); },
  bots(st) { return st.colors.filter(c => this.isBot(st, c) && !R.isOut(st, c)); },
  isHuman(st, c) { const s = this.seatOf(st, c); return !!(s && s.kind === 'human'); },
  live() { return curScreen === 'game' && !AUTO; },
  pick(a) { return a.length ? a[Math.floor(Math.random() * a.length)] : null; },
  // an AI says a line: its voice, with the words in its speech bubble
  // v75: each AI at the table has its own voice (same recordings, a little deeper or thinner), by its place
  // among the AI players, so the players can tell who is talking
  voiceOf(st, c) { const all = st.colors.filter(x => this.isBot(st, x)); const k = all.indexOf(c); return k < 0 ? 0 : k % FV.VOICES.length; },
  say(st, c, ev, opt = {}) {
    if (!c || !this.live()) return Promise.resolve(false);
    return FV.say(ev, { ...opt, voice: this.isBot(st, c) ? this.voiceOf(st, c) : 0, onPlay: r => { if (r.words && this.isBot(stateOf() || st, c)) game.bubble(c, r.words, r.ms); } });
  },
  // which dice values let `color`'s side capture right now, and whose pieces
  chances(st, color) {
    const idx = st.colors.indexOf(color);
    if (idx < 0 || R.isOut(st, color)) return { ns: [], hit: new Set() };
    const s = { ...st, turn: idx, phase: 'move' }, ns = [], hit = new Set();
    for (let n = 1; n <= 6; n++) {
      let any = false;
      for (const m of R.legalMoves(s, n)) for (const c of m.captures || []) { any = true; hit.add(c.color + ':' + c.token); }
      if (any) ns.push(n);
    }
    return { ns, hit };
  },
  // pieces of `color` that some other side could capture on its next roll
  threatened(st, color) {
    const out = new Set();
    for (const oc of st.colors) {
      if (oc === color || st.teams[oc] === st.teams[color]) continue;
      for (const k of this.chances(st, oc).hit) if (k.startsWith(color + ':')) out.add(+k.split(':')[1]);
    }
    return out;
  },
  homeOf(st, c) { return st.tokens[c].filter(p => p === R.HOME).length; },
  clearHurry() { this.hurryT.forEach(clearTimeout); this.hurryT = []; },
  begin(st) {
    this.prev = st; this.behind = {}; this.noSix = {}; this.saidSeq = -1; this.clearHurry();
    FV.setFunLang(getLang()); FV.preload();
    if (st.seq <= 1) setTimeout(() => { const s = stateOf() || st; const b = this.pick(this.bots(s)); if (b) this.say(s, b, 'start', { chance: 0.8, late: 1500 }); }, 1100);
  },
  roll(st, e) {
    if (!this.live() || e.type === 'threeSixes') return;
    const c = e.color;
    if (this.isBot(st, c)) {
      // the AI's own roll
      if (e.dice === 6) { this.noSix[c] = 0; this.say(st, c, st.sixes >= 2 ? 'six_streak' : 'six', { chance: st.sixes >= 2 ? 1 : 0.6 }); return; }
      if (st.tokens[c].every(p => p === -1)) {
        const n = this.noSix[c] = (this.noSix[c] || 0) + 1;
        if (n >= 3 && n % 3 === 0) this.say(st, c, 'no_six');
      }
    } else if (this.isHuman(st, c) && e.dice === 6 && st.sixes >= 2) {
      // you roll six after six: an AI tells you not to get too excited
      this.say(st, this.pick(this.bots(st)), 'brag', { chance: 0.45 });
    }
  },
  capture(st, e) {
    if (!this.live()) return;
    const victims = [...new Set((e.captures || []).map(c => c.color))];
    if (this.isBot(st, e.player)) {
      // the AI captured: it gloats
      const choices = this.prev ? new Set(R.legalMoves(this.prev).map(m => m.color + m.from)).size : 1;
      this.say(st, e.player, choices >= 2 && Math.random() < 0.35 && FV.has('good_move') ? 'good_move' : 'capture');
    } else {
      // someone captured an AI's piece: that AI groans
      const v = victims.find(c => this.isBot(st, c));
      if (v) this.say(st, v, 'captured');
    }
  },
  home(st, e) {
    if (!this.live()) return;
    const c = e.color;
    if (this.isBot(st, c)) {
      const h = this.homeOf(st, c);
      if (h < 4) this.say(st, c, h === 3 ? 'one_left' : 'home', { chance: h === 3 ? 1 : 0.8 });
    } else if (this.homeOf(st, c) < 4) this.say(st, this.pick(this.bots(st)), 'brag', { chance: 0.3 });
  },
  moved(st, e) {
    const prev = this.prev;
    if (!this.live() || !prev || (e.captures && e.captures.length) || e.to === R.HOME) return;
    const c = e.color;
    if (this.isBot(st, e.player)) {
      if (e.from === -1) { this.say(st, c, 'token_out', { chance: 0.45 }); return; }
      const abs = R.absPos(c, e.to);
      if (abs >= 0 && R.isSafeAbs(abs) && this.threatened(prev, c).has(e.token)) { this.say(st, c, 'safe', { chance: 0.8 }); return; }
      // no 'threat' or 'mistake' lines: they would tell you which piece is in danger,
      // and nobody, AI or watcher, may hint a move (Ludo is a game of mistakes)
    }
  },
  after(st, myTurn) {
    const prev = this.prev;
    this.prev = st;
    if (!this.live() || st.phase === 'over') return;
    const bots = this.bots(st);
    // an AI that was well behind at some point says "what a comeback" if it wins
    for (const b of bots) if (st.colors.some(c => !this.isBot(st, c) && this.homeOf(st, c) - this.homeOf(st, b) >= 2)) this.behind[b] = true;
    if (st.phase !== 'roll' || this.saidSeq === st.seq) return;
    this.saidSeq = st.seq;
    this.clearHurry();
    const c = st.colors[st.turn], seq = st.seq;
    const still = () => this.live() && stateOf() && stateOf().seq === seq;
    if (this.isBot(st, c)) {
      // before the AI rolls: its last piece is near home, it has a target in reach, or its piece is in danger
      setTimeout(() => {
        if (!still()) return;
        const left = st.tokens[c].filter(p => p !== R.HOME);
        if (this.homeOf(st, c) === 3 && left.length === 1 && left[0] >= R.LAST_TRACK) { this.say(st, c, 'near_win', { chance: 0.7 }); return; }
        const ns = this.chances(st, c).ns.filter(n => FV.has('need_' + n));
        if (ns.length) { this.say(st, c, 'need_' + this.pick(ns), { chance: 0.85 }); return; }
        if (this.threatened(st, c).size && (!prev || !this.threatened(prev, c).size || Math.random() < 0.3)) this.say(st, c, 'danger', { chance: 0.55 });
      }, 120);
      return;
    }
    // your turn and you're slow to roll: the AI (or, with no AI at the table, the game) nudges you
    if (!myTurn) return;
    const who = () => this.pick(this.bots(stateOf() || st)) || c;
    this.hurryT.push(setTimeout(() => { if (still() && stateOf().phase === 'roll') this.say(stateOf(), who(), 'hurry_1'); }, 8000));
    this.hurryT.push(setTimeout(() => { if (still() && stateOf().phase === 'roll') this.say(stateOf(), who(), 'hurry_2'); }, 17000));
  },
  // the end: a winning AI gloats (or, after being well behind, calls it a comeback); if you win, an AI sulks
  result(st) {
    this.clearHurry();
    const winners = st.colors.filter(c => st.teams[c] === st.winnerTeam);
    const wBot = winners.find(c => this.isBot(st, c)), lBot = this.pick(this.bots(st).filter(c => !winners.includes(c)));
    const live = () => curScreen === 'game' || !$('#ov-result').classList.contains('hidden');
    setTimeout(() => {
      if (!live()) return;
      if (wBot) FV.say(this.behind[wBot] && FV.has('comeback') && Math.random() < 0.6 ? 'comeback' : 'win', { late: 1500, voice: this.voiceOf(st, wBot) });
      else if (lBot) FV.say('lose', { late: 1500, voice: this.voiceOf(st, lBot) });
    }, 750);
  },
};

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
      b.querySelector('.av').addEventListener('click', e => { e.stopPropagation(); if (b.dataset.seat != null && !b.classList.contains('empty')) openPlayerCard(+b.dataset.seat); });
    });
  },
  stop() { if (this.hissing) { this.hissing.fadeOut(150); this.hissing = null; } this.queue = []; this.busy = false; this.shownSeq = -1; this.gameId = null; cancelAnimationFrame(this.timerRaf); clearTimeout(this.timerT); FUN.clearHurry(); FV.stop(); },
  bar(color) { return $(`.pbar[data-corner="${this.board.screenCorner(color)}"]`); },

  begin(state) {
    this.stop();
    this.gameId = state.colors.join() + ':' + Date.now();
    FUN.begin(state);
    { const w = R.winRule(state); $('#game-rule').textContent = w === 'classic' ? '' : R.WIN_RULES[w].short; $('#game-rule').classList.toggle('hidden', w === 'classic');
      if (w !== 'classic' && state.seq <= 1) setTimeout(() => toast(WIN_HINT[w]), 900); }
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
    if (this.pred && !state.__pred && state.seq >= this.pred.seq) {
      const p = this.pred; this.pred = null;
      if (state.seq === p.seq) {
        if (predKey(state) === p.key) return;   // already shown (or being shown) the moment it was tapped
        this.fixTo = state; if (!this.busy) this.applyFix(); return;
      }
    }
    if (state.seq <= 1 && this.shownSeq > 1) { this.begin(state); return; }
    if (state.seq <= this.shownSeq) return;
    this.queue.push(state);
    this.pump();
  },

  async pump() {
    if (this.busy) return;
    this.busy = true;
    this.busySince = Date.now();
    while (this.queue.length) {
      const st = this.queue.shift();
      if (st.seq <= this.shownSeq) continue;
      const gid = this.gameId;
      this.fast = this.queue.length > 0 && !st.__pred;
      try { await this.play(st); }
      catch (err) {
        // show the board as it now stands and carry on, rather than leave the game stuck
        console.error('show move', err);
        try { this.board.capturing = false; this.board.skip = false; this.board.reset(st); this.board.stack.style.transform = ''; } catch {}
      }
      if (gid !== this.gameId) break;
      this.shownSeq = st.seq;
      // a copy of the same state can arrive while this one animates: it must not hide the end of the game
      this.queue = this.queue.filter(q => q.seq > st.seq);
      this.afterState(st, !this.queue.length);
    }
    this.busy = false;
    if (this.fixTo) this.applyFix();
  },
  // v67: on an online guest's phone its own move is shown at once, worked out from the same rules the host
  // uses, instead of waiting for the host's answer to come back over the internet. The host's answer is
  // then checked: the same board is not shown twice; a different one (the host's timer moved first)
  // replaces it.
  predict(st, m) {
    if (!S || S.kind !== 'client') return;
    let pred;
    try { pred = R.applyMove(st, { color: m.color, token: m.token }); } catch { return; }
    pred.__pred = true;
    this.pred = { seq: pred.seq, key: predKey(pred) };
    this.push(pred);
  },
  applyFix() {
    const fx = this.fixTo; this.fixTo = null;
    if (!fx || this.gameId == null) return;
    const now = stateOf();
    const st = now && now.seq > fx.seq ? now : fx;
    try { this.board.reset(st); } catch {}
    this.queue = this.queue.filter(q => q.seq > st.seq);
    this.shownSeq = st.seq;
    this.renderBars(st);
    this.afterState(st, true);
  },

  // start the dice spin the moment the player taps (online), before the host answers
  preRoll(color) {
    if (!color) return;
    const d = this.bar(color).querySelector('.dice');
    if (!d || d.classList.contains('rolling')) return;
    d.classList.remove('mine', 'idle');
    d.classList.add('rolling');
    sfx.dice();
    const pre = this.pre = { c: color, t: performance.now() };
    setTimeout(() => { if (this.pre === pre) { this.pre = null; d.classList.remove('rolling'); } }, 3000);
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
      // online: the dice already started spinning when the player tapped, so only the rest of the spin is left
      const pre = this.pre && this.pre.c === e.color ? performance.now() - this.pre.t : 0;
      this.pre = null;
      if (!pre || pre > 2500) sfx.dice();
      const spin = this.fast ? 180 : Math.max(240, DEFAULT_TIMING.diceMs - 120 - (pre > 2500 ? 0 : pre));
      cubeTo(d, e.dice, 2, spin);
      await wait(spin + 40);
      d.classList.remove('rolling');
      d.classList.add('landed');
      setTimeout(() => d.classList.remove('landed'), 400);
      this.dice[e.color] = e.dice;
      if (e.dice === 6) { sfx.six(); d.classList.add('six'); setTimeout(() => d.classList.remove('six'), 900); }
      FUN.roll(st, e);   // v60
      if (e.type === 'noMove') { toast(e.dice === 6 ? 'চালার মতো গুটি নেই' : 'চাল নেই'); await wait(650); }
      if (e.type === 'threeSixes') { toast('পরপর তিন ছক্কা! পালা বাতিল'); await wait(900); }
    } else if (e.type === 'out') {
      const lb = lobbyOf(), i = st.colors.indexOf(e.color);
      const who = (lb && lb.seats[i] && lb.seats[i].name) || COLOR_BN[e.color];
      toast(`${who} খেলা ছেড়ে চলে গেছে`);
      netbar(st.phase === 'over' ? `${who} খেলা ছেড়ে চলে গেছে` : `${who} খেলা ছেড়ে চলে গেছে, বাকিরা খেলা চালিয়ে যাচ্ছে`, false, 4500);   // v68: everyone sees it at once
      this.board.reset(st);
      await wait(900);
    } else if (e.type === 'skip') {
      const lb = lobbyOf(), i = st.colors.indexOf(e.color);
      toast(`${(lb && lb.seats[i] && lb.seats[i].name) || COLOR_BN[e.color]}-এর সংযোগ নেই, পালা বাদ`);
      await wait(550);
    } else if (e.type === 'move') {
      await this.board.animateTo(st, {
        stepMs: DEFAULT_TIMING.stepMs * (this.fast ? 0.5 : 1),   // v67: behind the game (moves waiting): catch up
        onStep: p => sfx.step(p),
        onHiss: () => { if (!this.hissing) this.hissing = sfx.cobra(); },
        onRetreat: () => { if (this.hissing) { this.hissing.fadeOut(700); this.hissing = null; } },
        onCapture: () => { if (this.hissing) this.hissing.swell(); sfx.strike(); toast('🐍 সাপে কেটে দিল!'); vibrate([60, 40, 90]); shake(); if (mySeats().includes(e.player)) this.myCaps = (this.myCaps || 0) + 1; FUN.capture(st, e); },
        onHome: () => { sfx.home(); toast('গুটি ঘরে পৌঁছাল!'); FUN.home(st, e); },
      });
      FUN.moved(st, e);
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
      setAv(b.querySelector('.av span'), seat && seat.kind === 'bot' ? (seat.avatar || '🤖') : (seat && seat.avatar) || [...(st.players[i].name || '?')][0], seat && seat.kind === 'human' ? (mine.includes(i) && S.kind !== 'local' ? myPhoto() : seat.ph) : '');
      const cc = seat && seat.kind === 'human' ? (mine.includes(i) && S.kind !== 'local' ? PROFILE.country : seat.cc) : '';
      b.querySelector('.nm').innerHTML = (cc ? '<i class="flag">' + ccFlag(cc) + '</i>' : '') + '<span class="nmt">' + esc((seat ? seat.name : st.players[i].name) + (mine.includes(i) && S.kind !== 'local' ? ' (তুমি)' : '')) + '</span>' + (seat && seat.kind === 'bot' ? AI_BADGE + lvlBadge(seat.level) : '');
      let sub = `${COLOR_BN[c]} · ঘরে ${bn(home)}/৪`;
      if (st.mode === '2v2') sub = (st.teams[c] === 0 ? 'দল ১' : 'দল ২') + ' · ' + sub;
      b.classList.toggle('out', R.isOut(st, c));
      if (R.isOut(st, c)) sub = 'খেলা ছেড়ে চলে গেছে';
      else if (seat && seat.kind === 'human' && !seat.connected) { sub = awayText(seat); b.classList.add('away'); }
      b.querySelector('.sub').textContent = sub;
      const active = st.phase !== 'over' && (rolling ? rolling === c : st.turn === i);
      b.classList.toggle('active', active);
      b.classList.toggle('mic', !!(seat && seat.mic && seat.connected !== false));
      if (active) this.board.setActive(c);
      const d = b.querySelector('.dice');
      if (!d.dataset.v) this.face(d, this.dice?.[c] || 6);
      // v42: what this player wears (dice, token badge, frame); in a one-phone game only the first player is you
      const sk = seat && seat.kind === 'human' ? (S.kind === 'local' ? (i === mine[0] ? mySk() : null) : mine.includes(i) ? mySk() || cleanSkins(seat.sk) : cleanSkins(seat.sk)) : null;
      setDice(d, sk && sk.d);
      this.board.setSkin(c, sk && sk.t);
      setFrame(b.querySelector('.av'), sk && sk.f);
    });
  },

  // the countdown under a player who lost the connection
  awayTick() {
    const lb = lobbyOf(), st = stateOf();
    if (!lb || !st || st.phase === 'over') return;
    st.colors.forEach((c, i) => {
      const seat = lb.seats[i];
      if (!seat || seat.kind !== 'human' || seat.connected || R.isOut(st, c)) return;
      const sub = this.bar(c).querySelector('.sub');
      const t = awayText(seat);
      if (sub.textContent !== t) sub.textContent = t;
    });
  },

  afterState(st, last) {
    this.renderBars(st);
    if (!last) return;
    if (st.phase === 'over') { FUN.prev = st; FUN.clearHurry(); setTimeout(() => this.result(st), 600); return; }
    const mine = mySeats();
    if (last && st.last && st.last.place && st.last.type === 'move' && this.placeSaid !== st.seq) this.placed(st, mine);
    const myTurn = mine.includes(st.turn);
    const color = st.colors[st.turn];
    const bar = this.bar(color);
    const d = bar.querySelector('.dice');
    $$('.dice').forEach(x => x.classList.remove('mine', 'idle'));
    const lb = lobbyOf();
    const name = lb.seats[st.turn].name;
    if (myTurn) this.lastMine = st.turn;
    if (myTurn) chatYield();   // v57: an open chat never hides the dice or the pieces on my turn
    FUN.after(st, myTurn);   // v60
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

  // nothing may leave the board unplayable: a lost tap or a stuck animation is undone after a few seconds
  unstick() {
    const st = S && stateOf();
    if (!st || curScreen !== 'game') return;
    const now = Date.now();
    if (this.busy && this.busySince && now - this.busySince > 12000) {
      console.warn('unstick: animation took too long');
      this.busy = false; this.queue = []; this.board.capturing = false; this.board.skip = false;
      try { this.board.reset(st); this.board.stack.style.transform = ''; } catch {}
      this.shownSeq = st.seq; this.afterState(st, true);
    }
    // a newer state that never got shown (nothing animating, nothing queued): show it now
    if (!this.busy && !this.queue.length && st.seq > this.shownSeq) {
      if (!this.lagAt) this.lagAt = now;
      else if (now - this.lagAt > 3000) { console.warn('unstick: state not shown'); this.lagAt = 0; try { this.board.reset(st); } catch {} this.shownSeq = st.seq; this.afterState(st, true); }
    } else this.lagAt = 0;
    if (this.sentFor === st.seq && st.seq === this.shownSeq) {
      if (!this.sentAt) this.sentAt = now;
      else if (now - this.sentAt > (S.client ? 6000 : 2500)) { this.sentFor = -1; this.sentAt = 0; this.afterState(st, true); }
    } else this.sentAt = 0;
    // a sheet left open over the game (with nothing to do there) is closed when it's my turn
    const mine = mySeats().includes(st.turn) && st.phase !== 'over';
    if (mine && !$('#ov-pcard').classList.contains('hidden') && now - (this.cardAt || 0) > 15000) { cardSeat = null; overlay('pcard', false); }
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
    this.predict(st, m);
  },

  tick() {
    // turn timer ring for online games, with a ticking sound near the end of my turn.
    // v67: five times a second, and the page is only touched when something shows differently
    // (it used to rebuild the ring and the seconds on every frame, which made the game stutter)
    cancelAnimationFrame(this.timerRaf); clearTimeout(this.timerT);
    let lastTick = -1, lastAway = 0, cur = { bar: null, bg: '', secs: -1, hurry: false };
    const clear = () => {
      const b = cur.bar;
      if (b) { b.querySelector('.ring').style.background = ''; b.classList.remove('hurry'); const t = b.querySelector('.tleft'); if (t) t.remove(); }
      cur = { bar: null, bg: '', secs: -1, hurry: false };
    };
    const loop = () => {
      const st = stateOf && S ? stateOf() : null;
      let on = false;
      if (st && st.phase !== 'over' && S && S.kind !== 'local' && !this.busy) {
        const dl = deadlineOf();
        if (dl) {
          on = true;
          const left = Math.max(0, dl - Date.now());
          const total = (S.client ? S.client.turnMs : S.host.timing.turnMs) || DEFAULT_TIMING.turnMs;
          const frac = Math.min(1, left / total);
          const bar = this.bar(st.colors[st.turn]);
          if (bar !== cur.bar) { clear(); cur.bar = bar; }
          const ring = bar.querySelector('.ring');
          const bg = `conic-gradient(${frac < 0.3 ? '#ff5a4f' : '#ffffffcc'} ${Math.round(frac * 180) * 2}deg, transparent 0)`;
          if (bg !== cur.bg) { cur.bg = bg; ring.style.background = bg; if (!ring.style.mask) ring.style.mask = ring.style.webkitMask = 'radial-gradient(circle, transparent 62%, #000 64%)'; }
          const secs = Math.ceil(left / 1000);
          const show = secs <= 10 && left > 0 ? secs : -1;
          if (show !== cur.secs) {
            cur.secs = show;
            let t = bar.querySelector('.tleft');
            if (show < 0) { if (t) t.remove(); }
            else { if (!t) { t = document.createElement('b'); t.className = 'tleft'; bar.querySelector('.av').appendChild(t); } t.textContent = bn(show); }
          }
          const hurry = show > 0 && show <= 5;
          if (hurry !== cur.hurry) { cur.hurry = hurry; bar.classList.toggle('hurry', hurry); }
          if (show > 0 && mySeats().includes(st.turn)) {
            // a tick every second from 10, twice a second in the last 5 (only on my own turn)
            const step = secs <= 5 ? Math.ceil(left / 500) : secs;
            if (step !== lastTick) { lastTick = step; sfx.tick(secs <= 5); if (secs <= 3 && step % 2 === 0) vibrate(30); }
          }
        }
      }
      if (!on && cur.bar) clear();
      if (Date.now() - lastAway > 500) { lastAway = Date.now(); if (S && S.kind !== 'local' && !this.busy) this.awayTick(); }
      this.timerT = setTimeout(loop, 200);
    };
    loop();
  },

  // v84: someone brought all four home and the others play on: everyone sees the place; a player who is
  // done is counted at once and may watch to the end or leave (their place stays)
  placed(st, mine) {
    this.placeSaid = st.seq;
    const c = st.last.color, i = st.colors.indexOf(c), p = st.last.place;
    const lb = lobbyOf(), name = lb && lb.seats[i] ? lb.seats[i].name : '';
    const me = mine.includes(i) && !(S.kind === 'local' && mine.length > 1);
    if (me) {
      netbar(`তুমি ${PLACE[p]} হয়েছ! ${MEDAL[p] || ''} বাকিরা খেলছে, চাইলে শেষ পর্যন্ত দেখো`, true, 6000);
      if (p === 1) { confetti(); sfx.win(); }
      if (mine.every(j => st.finished.includes(st.colors[j]))) this.record(st, p === 1, true);
    } else netbar(`${MEDAL[p] || ''} ${name} ${PLACE[p]} হয়েছে, বাকিরা খেলা চালিয়ে যাচ্ছে`, true, 4500);
  },

  // this player's result: stats, coins and the table's entry fee. v84: with 3 or 4 each alone the game goes on
  // after the first home, so a player whose pieces are all home is counted at once (mid = true: no ad yet)
  record(st, won, mid = false) {
    const lb = lobbyOf(), mine = mySeats();
    const winner = st.winnerTeam != null ? st.winnerTeam : st.teams[st.finished[0]];
    const ad = () => { if (mid) this.adDue = true; else maybeInterstitial(); };
    if (!(S.kind === 'local' && mine.length > 1) && mine.length && this.recorded !== this.gameId) {
      this.recorded = this.gameId;
      const homes = mine.reduce((a, i) => a + st.tokens[st.colors[i]].filter(p => p === R.HOME).length, 0);
      const online = S.kind !== 'local', caps = this.myCaps || 0;
      const people = lb.seats.filter(x => x.kind === 'human').length;
      const staked = STAKE && STAKE.gid === game.gameId && STAKE.state !== 'none' && C.on();
      const pays = staked || !flag('coins_online_only') || (online && people >= 2);
      const noCoinNote = '<span class="nc"><b>কয়েন শুধু অনলাইনে মানুষের সাথে খেলায়</b><small>AI বা এক ফোনের খেলায় কয়েন নেই</small></span>';
      $('#res-coins').classList.toggle('nocoin', !pays);
      if (staked) {
        recordGame(PROFILE, { won, online, captures: caps, homes, noCoins: true });
        cloud.reportGame({ room: S.code, online, won, captures: caps, homes }).then(r => { showBonus(r); renderProfile(); }).catch(() => {});
        stakeResult(st, winner);
        ad();
      } else if (C.on() && !pays) {
        recordGame(PROFILE, { won, online, captures: caps, homes, noCoins: true });
        $('#res-coins').innerHTML = noCoinNote;
        $('#res-coins').classList.remove('hidden');
        cloud.reportGame({ room: S.code, online, won, captures: caps, homes }).then(r => { showBonus(r); renderProfile(); }).catch(() => {});
        ad();
      } else if (!pays) {
        recordGame(PROFILE, { won, online, captures: caps, homes, coinsOff: true });
        $('#res-coins').innerHTML = noCoinNote;
        $('#res-coins').classList.remove('hidden');
      } else if (C.on()) {
        recordGame(PROFILE, { won, online, captures: caps, homes, noCoins: true });
        $('#res-coins').innerHTML = '<span class="coin"></span> কয়েন যোগ হচ্ছে…';
        $('#res-coins').classList.remove('hidden');
        cloud.reportGame({ room: S.code, online, won, captures: caps, homes }).then(r => {
          const note = !r.ok ? (r.reason === 'too_fast' ? ' (খুব তাড়াতাড়ি পরপর খেলা)' : '') : r.capped ? ' (আজকের সীমা শেষ)' : '';
          $('#res-coins').innerHTML = `<span class="coin"></span> +${bn((r.ok && r.reward) || 0)} কয়েন<small>${esc(note)}</small>`;
          if (r.ok && r.reward) sfx.coin();
          showBonus(r);
          renderProfile();
        }).catch(e => { $('#res-coins').textContent = cloudErr(e); });
        ad();
      } else {
        const got = recordGame(PROFILE, { won, online, captures: caps, homes });
        $('#res-coins').innerHTML = `<span class="coin"></span> +${bn(got)} কয়েন`;
        $('#res-coins').classList.remove('hidden');
        setTimeout(() => sfx.coin(), 700);
      }
      renderProfile();
    }
    this.myCaps = 0;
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
    // v84: with 3 or 4 each alone every place is decided; a player who didn't win sees their own place
    const myPlace = S.kind !== 'local' || mine.length === 1 ? R.placeOf(st, st.colors[mine[0]]) : 0;
    if (!title.includes('🎉') && st.places && st.colors.length > 2 && myPlace > 1) title = `তুমি ${PLACE[myPlace]} হয়েছ`;
    if (st.byForfeit && iWon) toast('অন্যরা খেলা ছেড়ে চলে গেছে, তাই তুমি জিতলে');
    const won = title.includes('🎉') || (S.kind === 'local' && mine.length > 1);
    const gameKey = (S.code || 'local') + ':' + st.seq + ':' + st.winnerTeam;
    if (this.recorded !== this.gameId) this.record(st, won);
    else if (this.adDue) { this.adDue = false; maybeInterstitial(); }
    this.myCaps = 0;
    won ? sfx.win() : sfx.lose();
    if (!this.funSaid || this.funSaid !== gameKey) { this.funSaid = gameKey; FUN.result(st); }   // v63
    if (won) confetti();
    $('.trophy').textContent = won ? '🏆' : '🎲';
    $('#res-title').textContent = title;
    // v61: a quick-win rule says how it was won
    const wb = st.winBy && R.WIN_RULES[st.winBy] ? st.winBy : null;
    $('#res-why').textContent = wb === 'kill1' ? '🗡️ এক কাটায় জয়: প্রথম গুটি কেটে খেলা শেষ' : wb === 'home1' ? '🏠 এক ঘরে জয়: প্রথম গুটি ঘরে তুলে খেলা শেষ' : '';
    $('#res-why').classList.toggle('hidden', !wb);
    $('#res-congrats').classList.toggle('hidden', !won);   // v50: a real congratulations page for a win
    mrecWanted = won && isNativeApp() && ads.started && !adsOff() && cfgOn('ad_win_mrec_on');
    if (mrecWanted) adPending = false;   // a win page with its ad strip gets no full-screen ad after it
    // order: finished first, then by progress
    const prog = c => st.tokens[c].reduce((a, p) => a + (p < 0 ? 0 : p + 1), 0);
    const order = st.places || st.finished.concat(st.colors.filter(c => !st.finished.includes(c)).sort((a, b) => prog(b) - prog(a)));
    // v84: each player's place (1st, 2nd, 3rd, last) when every place was played out
    const ranked = !!st.places && !R.isTeamMode(st.mode);
    $('#res-list').classList.toggle('ranked', ranked);
    $('#res-list').innerHTML = order.map((c, k) => {
      const i = st.colors.indexOf(c);
      const home = st.tokens[c].filter(p => p === R.HOME).length;
      const pl = ranked ? `<b class="pl">${MEDAL[k + 1] || ''}${PLACE[k + 1]}</b>` : '';
      const gone = R.isOut(st, c) ? ', খেলা ছেড়ে গেছে' : '';
      return `<li>${pl}<span class="dot" style="background:${PAL[c].main}"></span>${esc(lb.seats[i].name)}${lb.seats[i].kind === 'bot' ? AI_BADGE : ''} <small>(${COLOR_BN[c]}, ঘরে ${bn(home)}/৪${gone})</small></li>`;
    }).join('');
    const canAgain = !S.client;
    $('#btn-again').classList.toggle('hidden', !canAgain);
    $('#btn-again').textContent = S.kind === 'host' ? 'আবার খেলো (রুমে ফেরো)' : 'আবার খেলো';
    if (!canAgain) $('#res-list').insertAdjacentHTML('afterend', '');
    overlay('result', true);
    setBanner(watching() ? 'খেলা শেষ, আবার শুরু হলে এখানেই দেখবে' : S.kind === 'client' ? 'হোস্ট চাইলে আবার শুরু করবে' : 'খেলা শেষ');
  },

  // v63: a speech bubble over a player's picture, for ms milliseconds
  bubble(c, text, ms = 2400) {
    const b = this.bar(c);
    if (!b || !text) return;
    b.querySelector('.bubble')?.remove();
    const el = document.createElement('div');
    el.className = 'bubble say';
    el.setAttribute('data-no-tr', '');
    el.textContent = text;
    const t = Math.min(5000, Math.max(1800, ms + 700));
    el.style.animationDuration = t + 'ms';
    b.appendChild(el);
    setTimeout(() => el.remove(), t);
  },
  // an AI player talks: a speech bubble, and its voice where the phone speaks Bangla
  say(msg) {
    const st = stateOf();
    if (!st || !S) return;
    const c = st.colors[msg.seat];
    const seat = lobbyOf()?.seats[msg.seat];
    if (!c || !seat || seat.kind !== 'bot') return;
    if (FV.active()) return;   // v63: the recorded voices speak for the AI instead of its typed lines
    const b = this.bar(c);
    b.querySelector('.bubble')?.remove();
    const el = document.createElement('div');
    el.className = 'bubble say';
    el.textContent = msg.text;
    const ms = Math.min(5000, 1800 + msg.text.length * 60);
    el.style.animationDuration = ms + 'ms';
    b.appendChild(el);
    setTimeout(() => el.remove(), ms);
    if (settings.aiVoice && settings.sfxOn && !FV.busy()) {
      const [pitch, rate] = seat.voice || [1, 1];
      if (!speak(tr(msg.text), { pitch, rate, volume: settings.sfxVol })) sfx.emoji();   // v56: in the player's own language
    } else sfx.emoji();
  },

  throwFx(msg) {
    const st = stateOf();
    if (!st) return;
    const av = i => { const c = st.colors[i]; return c ? this.bar(c)?.querySelector('.av') : null; };
    playThrow(av(msg.from), av(msg.to), msg.item);
  },

  emoji(msg) {
    const st = stateOf();
    if (!st) return;
    const c = st.colors[msg.seat];
    if (!c) return;
    const lbm = lobbyOf();
    if (lbm && lbm.seats[msg.seat] && S && S.kind !== 'local' && !mySeats().includes(msg.seat) && isMuted(lbm.seats[msg.seat])) return;   // v43: a blocked player
    const b = this.bar(c);
    b.querySelector('.bubble')?.remove();
    b.classList.remove('wiggle'); void b.offsetWidth; b.classList.add('wiggle');
    const el = document.createElement('div');
    el.className = 'bubble' + ([...msg.e].length > 14 ? ' say' : '');
    if (msg.raw) el.setAttribute('data-no-tr', '');   // v56: a player's own chat words stay as they wrote them
    el.textContent = msg.e;
    b.appendChild(el);
    sfx.emoji();
    setTimeout(() => el.remove(), [...msg.e].length > 14 ? 4200 : 2600);
  },
};

// v57: words the admin wrote (news, packs, pop-ups, events) in the player's language, when the admin gave one
// admin-written text (news, packs, pop-ups, events, banners) in the player's language. v87: with no text for
// that language, English is next before the Bangla, so a Hindi, Urdu or Arabic player rarely sees Bangla
function aT(o, f) {
  const l = getLang(), tr = (o && o.tr) || {};
  if (l === 'bn') return (o && o[f]) || '';
  const t = (tr[l] && tr[l][f]) || (tr[l] && tr[l].title ? '' : tr.en && tr.en[f]);
  return t ? String(t) : (o && o[f]) || '';
}
function bn(n) { return getLang() === 'bn' ? String(n).replace(/\d/g, d => '০১২৩৪৫৬৭৮৯'[d]) : String(n); }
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
  if (MM) mmChange();
  chalTick();
  chatReset(); chatBadge();
  const lb = lobbyOf();
  const st = stateOf();
  if (S.kind === 'local') store.set('local', S.host.snapshot());
  if (S.kind === 'host') { store.set('host', { code: S.code, t: Date.now(), snap: S.host.snapshot() }); syncRoom(); }
  if (S.kind === 'client' && lb && !tableGate(lb)) return;
  watchUi();
  if (st) {
    if (game.gameId == null) game.begin(st);
    else game.push(st);
    if (!game.busy) game.renderBars(game.queue.length ? stateOf() : st);
    stakeTick(lb, st);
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
  const team = R.isTeamMode(mode) ? `<span class="team">দল ${i % 2 ? '২' : '১'}</span>` : '';
  let nm, sub;
  if (s.kind === 'open') { nm = 'খালি'; sub = extra.openSub || 'বন্ধুর অপেক্ষায়'; }
  else if (s.kind === 'bot') { nm = esc(s.name || 'AI') + AI_BADGE; sub = extra.botSub || ['', 'সহজ', 'মাঝারি', 'কঠিন'][s.level || 2] || ''; }
  else { nm = esc(s.name || 'খেলোয়াড়'); sub = s.connected === false ? 'সংযোগ নেই' : (extra.humanSub || 'তৈরি'); }
  const me = s.pid === PID ? ' me' : '';
  return `<button style="--d:${i * 70}ms" class="seat${pop} ${s.color} ${s.kind}${me}${s.mic ? ' mic' : ''}${s.connected === false && s.kind === 'human' ? ' away' : ''}" data-seat="${i}">${team}<div class="pawn" style="background:${PAL[s.color].main}">${s.kind === 'bot' ? esc(s.avatar || '🤖') : s.kind === 'human' ? (s.avatar || s.ph ? avHTML(s.avatar, s.pid === PID ? myPhoto() : s.ph) : PAWN(s.color)) : ''}</div><div class="nm">${nm}</div><div class="sub">${sub}</div></button>`;
}

function renderLobby(lb) {
  if (!lb) return;
  const isHost = S.kind === 'host';
  setRoomCode(watching() ? '👁' : S.code || lb.code || '-----');
  $('#seg-lobby-mode').classList.toggle('hidden', !isHost);
  $$('#seg-lobby-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === lb.mode));
  const vq = lb.variant === 'quick';
  $('#seg-lobby-var').classList.toggle('hidden', !isHost || !!MM || !quickOn());
  $$('#seg-lobby-var button').forEach(b => b.classList.toggle('on', b.dataset.v === (lb.variant || 'classic')));
  $('#lobby-var').classList.toggle('hidden', isHost || !vq);
  // v61: how this room is won; the host can change it until the start
  const lw = R.WIN_RULES[lb.win] ? lb.win : 'classic';
  $('#seg-lobby-win').classList.toggle('hidden', !isHost || !!MM);
  $$('#seg-lobby-win button').forEach(b => b.classList.toggle('on', b.dataset.w === lw));
  $('#lobby-win').textContent = (lw === 'classic' ? '' : R.WIN_RULES[lw].short + ': ') + WIN_HINT[lw];
  $('#lobby-win').classList.remove('hidden');
  const open = lb.seats.filter(s => s.kind === 'open').length;
  $('#lobby-seats').innerHTML = lb.seats.map((s, i) => seatCard(s, i, lb.mode, isHost ? { openSub: aiOn() && !(lb.entry > 0) ? 'ছুঁলে AI খেলোয়াড় বসবে' : 'বন্ধুর অপেক্ষায়', botSub: 'ছুঁলে খালি হবে' } : { openSub: 'ছুঁলে এখানে বসবে' }, 'l')).join('');
  $$('#lobby-seats .seat').forEach(b => b.onclick = () => {
    const i = +b.dataset.seat, s = lb.seats[i];
    if (isHost) { if (s.kind === 'open') { if (aiOn() && !(lb.entry > 0)) S.host.setSeatKind(i, 'bot'); } else if (s.kind === 'bot') S.host.setSeatKind(i, 'open'); }
    else if (s.kind === 'open' && !watching()) S.client.sit(i);
  });
  $('#btn-start').classList.toggle('hidden', !isHost);
  $('#btn-start').disabled = open > 0;
  const modeTxt = MODE_HINT[lb.mode] || '';
  $('#lobby-hint').textContent = isHost
    ? (open ? `${modeTxt} বন্ধুদের কোড বা লিংক পাঠাও।${aiOn() && !(lb.entry > 0) ? ' খালি ঘরে AI খেলোয়াড়ও বসাতে পারো।' : ''}` : `${modeTxt} সবাই তৈরি, শুরু করো!`)
    : watching() ? 'তুমি দেখছ। খেলা শুরু হলে বোর্ড দেখা যাবে।' : `${modeTxt} হোস্ট খেলা শুরু করবে।`;
  if (watching()) $('#btn-share2').classList.add('hidden');
  const le = $('#lobby-entry');
  le.classList.toggle('hidden', !(lb.entry > 0));
  if (lb.entry > 0) le.innerHTML = `<span class="coin"></span><b>প্রবেশ ফি ${bn(lb.entry)} কয়েন</b><small>জিতলে পাবে ${bn(tablePay(lb.entry, lb.mode).win)} কয়েন, অ্যাডমিন ফি ${bn(tableCfg().fee)}%। কয়েন টাকায় তোলা যায় না।</small>`;
}

const MODE_HINT = {
  '1v1': '1 vs 1।',
  '2v2': '2 vs 2: মুখোমুখি দুজন এক দল।',
  '3p': '৩ জন, প্রত্যেকে আলাদা। যে আগে চারটা গুটি ঘরে তুলবে সে জিতবে।',
  '4p': '৪ জন, প্রত্যেকে আলাদা। যে আগে চারটা গুটি ঘরে তুলবে সে জিতবে।',
};
function awayText(seat) {
  const left = seat.awayUntil ? Math.max(0, Math.ceil((seat.awayUntil - Date.now()) / 1000)) : 0;
  return left ? `সংযোগ নেই, ফেরার জন্য ${bn(left)} সে.` : 'সংযোগ নেই, তার পালা বাদ যাচ্ছে';
}
// AI players: from the admin panel when the server is set up, otherwise the built-in four
// v34: game modes. The admin sets each mode's six chance (17 to 33 %); 17 is a fair die.
const SIX_DEF = { classic: 17, quick: 25 };
function sixFor(v) {
  const key = v === 'quick' ? 'six_pct_quick' : 'six_pct_classic';
  const p = Number(C.on() ? cloud.cfg(key, SIX_DEF[v] || 17) : SIX_DEF[v] || 17);
  return isFinite(p) ? Math.min(R.SIX_MAX, Math.max(R.SIX_MIN, p)) : SIX_DEF[v] || 17;
}
function quickOn() { return !C.on() || (cloud.cfg('quick_mode_enabled', true) !== false && cloud.cfg('quick_mode_enabled', true) !== 'false'); }
let setupVariant = 'classic', roomVariant = 'classic';
// v61: how online games are won, picked by whoever makes the room (or searches in quick match)
let onlineWin = R.WIN_RULES[store.get('online_win')] ? store.get('online_win') : 'classic';
// v64: the same three ways to win for games against the AI and on one phone
let setupWin = R.WIN_RULES[store.get('setup_win')] ? store.get('setup_win') : 'classic';
function renderSetupWin() { $$('#seg-setup-win button').forEach(b => b.classList.toggle('on', b.dataset.w === setupWin)); }
const WIN_HINT = { classic: 'চারটা গুটি ঘরে তুললে জয়, এখনকার নিয়ম', kill1: 'যে প্রথম কারও গুটি কাটবে, সে জিতবে', home1: 'যে প্রথম একটা গুটি ঘরে তুলবে, সে জিতবে' };
function renderOnlineWin() {
  $$('#seg-online-win button').forEach(b => b.classList.toggle('on', b.dataset.w === onlineWin));
}
// v61: the AI strength the player picked in settings (1 easy, 2 normal, 3 hard)
// until the player picks one, the admin's level for all AI players (if set) or normal
const aiLevel = () => { if ([1, 2, 3].includes(settings.aiLevel)) return settings.aiLevel; const all = C.on() ? +cloud.cfg('ai_level_all', 0) : 0; return all >= 1 && all <= 3 ? all : 2; };
function aiList() {
  const list = normalizeAi(C.on() ? cloud.cfg('ai_players', null) : null);
  const all = C.on() ? +cloud.cfg('ai_level_all', 0) : 0;
  return all >= 1 && all <= 3 ? list.map(a => ({ ...a, level: all })) : list;
}
const AI_BADGE = '<i class="ai-badge">AI</i>';
// v84: the places at the end of a game with three or four players, each alone
const PLACE = ['', '১ম', '২য়', '৩য়', '৪র্থ'], MEDAL = ['', '🥇', '🥈', '🥉', ''];
// v64: how strong an AI player is, shown beside its name in the game
const LVL_BN = ['', 'সহজ', 'মাঝারি', 'কঠিন'];
const lvlBadge = l => LVL_BN[l] ? `<i class="lvl-badge l${l}">${LVL_BN[l]}</i>` : '';

// game settings that the admin panel can change (when the server is set up)
function gameTiming() {
  const n = (k, d, lo, hi) => { const v = Number(C.on() ? cloud.cfg(k, d) : d); return Math.min(hi, Math.max(lo, isFinite(v) ? v : d)); };
  return {
    turnMs: n('turn_seconds', 30, 10, 120) * 1000,
    rejoinMs: n('rejoin_seconds', 60, 10, 600) * 1000,
  };
}

// ---------- local and computer games ----------
let setupKind = 'bot', setupMode = '1v1', setupSeats = [];
function openSetup(kind) {
  if (kind === 'bot' && !botModeOn()) { message('AI-এর সাথে খেলা এখন বন্ধ আছে। অনলাইনে মানুষের সাথে খেলো!'); return; }
  if (kind === 'local' && !localOn()) { message('এক ফোনে খেলা এখন বন্ধ আছে। অনলাইনে বন্ধুদের সাথে খেলো!'); return; }
  seatKeys = {};
  setupKind = kind;
  $('#setup-title').textContent = kind === 'bot' ? 'AI-এর সাথে' : 'এক ফোনে সবাই';
  buildSetupSeats();
  show('setup');
}
function buildSetupSeats() {
  $('#seg-setup-var').classList.toggle('hidden', !quickOn());
  if (!quickOn()) setupVariant = 'classic';
  $$('#seg-setup-var button').forEach(x => x.classList.toggle('on', x.dataset.v === setupVariant));
  $$('#seg-setup-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === setupMode));
  const colors = SEAT_COLORS[setupMode];
  const name = myName();
  setupSeats = [];   // filled one by one so every AI seat gets a different AI player
  colors.forEach((c, i) => setupSeats.push(i === 0
    ? { color: c, kind: 'human', pid: PID, name, avatar: PROFILE.avatar, connected: true }
    : setupKind === 'bot' ? aiSeat(c, i) : { color: c, kind: 'human', name: 'খেলোয়াড় ' + (i + 1), connected: true }));
  renderSetupSeats();
}
function aiSeat(color, i) {
  const ai = aiList();
  const used = new Set(setupSeats.filter((x, k) => k !== i && x && x.kind === 'bot').map(x => x.aiIdx));
  let k = ai.findIndex((_, j) => !used.has(j));
  if (k < 0) k = i % ai.length;
  return { color, kind: 'bot', aiIdx: k, name: ai[k].name, avatar: ai[k].avatar, level: ai[k].level };
}
function renderSetupSeats() {
  $('#setup-hint').textContent = MODE_HINT[setupMode] + (aiOn() ? ' অন্য ঘর ছুঁলে AI খেলোয়াড় আর মানুষ বদলায়।' : '');
  $('#setup-seats').innerHTML = setupSeats.map((s, i) => seatCard(s, i, setupMode, { humanSub: i === 0 ? 'প্রস্তুত' : 'এই ফোনে' }, 's')).join('');
  $$('#setup-seats .seat').forEach(b => b.onclick = () => {
    const i = +b.dataset.seat;
    if (i === 0 || !aiOn()) return;
    const s = setupSeats[i];
    setupSeats[i] = s.kind === 'bot' ? { color: s.color, kind: 'human', name: 'খেলোয়াড় ' + (i + 1), connected: true } : aiSeat(s.color, i);
    renderSetupSeats();
  });
}
function startLocal(restore = null) {
  endSession();
  const host = new HostCore({ me: me(), mode: setupMode, local: true, restore, timing: gameTiming(), ai: aiList(), aiLevel: aiLevel(), variant: quickOn() ? setupVariant : 'classic', win: setupWin, sixFor, broadcast: m => hubFeed(m), onChange: () => onChange(), onEmoji: m => game.emoji(m), onThrow: m => game.throwFx(m), onSay: m => game.say(m) });
  S = { kind: 'local', host };
  hostWatchHooks(host);
  const wc = store.get('wcode');   // a watch link shared before the app restarted keeps working
  if (restore && wc && wc.code && Date.now() - wc.t < 3 * 3600e3) openHub(wc.code);
  if (!restore) {
    setupSeats.forEach((s, i) => {
      if (i === 0) return;
      if (s.kind === 'bot') host.setSeatKind(i, 'bot', s.aiIdx);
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
// connection helpers for players behind strict networks; a TURN server can be added in config.js
const PEER_OPTS = {
  debug: 0,
  config: {
    iceServers: [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
      { urls: 'stun:stun.cloudflare.com:3478' },
      ...((CONFIG.TURN || []).filter(t => t && t.urls)),
    ],
    iceCandidatePoolSize: 4,
  },
};
if (TAB && /^(127\.0\.0\.1|localhost)$/.test(location.hostname) && PARAMS.get('ps')) {
  Object.assign(PEER_OPTS, { host: '127.0.0.1', port: +PARAMS.get('ps') || 9000, path: '/', secure: false });
}
// v34: Cloudflare TURN for strict mobile networks, fetched from our server; STUN alone if it fails
const ICE_BASE = PEER_OPTS.config.iceServers.slice();
let turnUntil = 0, turnBusy = null;
function refreshTurn() {
  if (!C.on() || Date.now() < turnUntil || turnBusy) return turnBusy || Promise.resolve();
  turnBusy = cloud.turn().then(r => {
    if (r && r.iceServers.length) {
      PEER_OPTS.config.iceServers = [...ICE_BASE, ...r.iceServers.filter(x => x && x.urls)];
      turnUntil = Date.now() + Math.max(600, (r.ttl || 3600) - 1800) * 1000;
    } else turnUntil = Date.now() + 10 * 60e3;   // not set up yet: ask again later
  }).catch(() => { turnUntil = Date.now() + 5 * 60e3; }).finally(() => { turnBusy = null; });
  return turnBusy;
}
const ICE_HINT = 'ইন্টারনেট চেক করো। মোবাইল ডেটা আর ওয়াই-ফাই দুটোতেই চলে।';

class PeerHostNet {
  constructor(code, cb) {
    this.code = code; this.cb = cb; this.conns = new Map(); this.seen = new Map(); this.dead = false;
    this.open();
    this.ping = setInterval(() => this.heartbeat(), 4000);
  }
  open() {
    this.peer = new Peer(PEER_PREFIX + this.code, PEER_OPTS);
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
      try { this.cb.onData(pid, m); } catch (e) { console.error('host data', m && m.t, e); }   // v56: a mistake while showing it never breaks the room
    });
    conn.on('close', () => { if (pid && this.conns.get(pid) === conn) { this.conns.delete(pid); this.cb.onClose(pid); } });
    conn.on('error', () => {});
  }
  heartbeat() {
    const now = Date.now();
    for (const [pid, conn] of this.conns) {
      if (now - (this.seen.get(pid) || now) > 12000) { this.conns.delete(pid); try { conn.close(); } catch {} this.cb.onClose(pid); continue; }
      this.send(pid, { t: 'ping' });
    }
  }
  send(pid, m) { const c = this.conns.get(pid); if (c && c.open) try { c.send(m); } catch {} }
  broadcast(m) { for (const pid of this.conns.keys()) this.send(pid, m); }
  destroy() { this.dead = true; clearInterval(this.ping); this.broadcast({ t: 'closed', goesOn: !!this.goesOn }); setTimeout(() => { try { this.peer.destroy(); } catch {} }, 400); }
}

// v56: after the phone sleeps or the app comes back from the background, the game picks up again at once
function wakeUp() {
  if (!S || !S.net || S.kind === 'local') return;
  const n = S.net;
  try {
    if (n.peer && n.peer.disconnected && !n.peer.destroyed) n.peer.reconnect();
  } catch {}
  if (S.kind === 'client') {
    if (n.conn && n.conn.open) n.send({ t: 'sync' });
    else if (!n.dead) { clearTimeout(n.retryT); n.retryT = null; n.tries = 0; n.connect(); }
  } else if (S.host && n.conns) {
    if (n.peer && n.peer.destroyed && !n.dead) { try { n.open(); } catch {} }
    for (const pid of n.conns.keys()) { n.seen.set(pid, Date.now()); try { S.host.handle(pid, { t: 'sync' }); } catch {} }
  }
}

class PeerClientNet {
  constructor(code, cb) {
    this.code = code; this.cb = cb; this.dead = false; this.tries = 0; this.conn = null; this.last = 0;
    this.peer = new Peer(PEER_OPTS);
    this.peer.on('open', id => { dbg('client open ' + id); this.connect(); });
    this.peer.on('disconnected', () => { if (!this.dead) setTimeout(() => { try { this.peer.reconnect(); } catch {} }, 1500); });
    this.peer.on('error', e => {
      dbg('client err ' + e.type);
      if (e.type === 'peer-unavailable') { this.cb.onStatus('nohost'); this.retry(); }
      else if (e.type === 'network' || e.type === 'server-error' || e.type === 'socket-error' || e.type === 'socket-closed') { this.cb.onStatus('net'); this.retry(); }
      else this.cb.onStatus('error', e.type);
    });
    this.watch = setInterval(() => {
      if (this.conn && this.conn.open && Date.now() - this.last > 12000) { try { this.conn.close(); } catch {} }
    }, 3000);
  }
  connect() {
    if (this.dead) return;
    if (this.peer.disconnected) { try { this.peer.reconnect(); } catch {} }
    const conn = this.peer.connect(PEER_PREFIX + this.code, { reliable: true, serialization: 'json' });
    this.conn = conn;
    dbg('connecting…');
    const to = setTimeout(() => { if (!conn.open) { dbg('conn timeout'); this.fails = (this.fails || 0) + 1; if (this.fails >= 2) this.cb.onStatus('p2p'); try { conn.close(); } catch {} this.retry(); } }, 12000);
    conn.on('open', () => { dbg('conn open'); clearTimeout(to); this.hostGone = false; this.tries = 0; this.fails = 0; this.last = Date.now(); this.cb.onOpen(); });
    conn.on('data', m => {
      this.last = Date.now();
      if (m && m.t === 'ping') { try { conn.send({ t: 'pong' }); } catch {} return; }
      if (m && m.t === 'closed') { this.hostGone = true; this.cb.onStatus(m.goesOn ? 'hostleft' : 'closed'); return; }   // v68: no goodbye to a host that already left
      try { this.cb.onData(m); } catch (e) { console.error('client data', m && m.t, e); }   // v56: same on the guest's side
    });
    conn.on('close', () => { clearTimeout(to); if (this.conn === conn && !this.dead) { this.cb.onStatus('lost'); this.retry(); } });
    conn.on('error', () => {});
  }
  retry() {
    if (this.dead || this.retryT) return;
    this.tries++;
    if (this.tries > 220) { this.cb.onStatus('giveup'); return; }
    this.retryT = setTimeout(() => { this.retryT = null; this.connect(); }, Math.min(3000, 800 + this.tries * 400));
  }
  send(m) { if (this.conn && this.conn.open) try { this.conn.send(m); } catch {} }
  destroy() { this.dead = true; clearInterval(this.watch); clearTimeout(this.retryT); if (!this.hostGone) this.send({ t: 'bye' }); setTimeout(() => { try { this.peer.destroy(); } catch {} }, 300); }
}

const WEB_URL = 'https://ludoadda.online/';   // v88: the game's own domain
function roomUrl(code) { return (isNativeApp() ? WEB_URL : location.origin + location.pathname) + '?r=' + code; }
function setUrl(code) { history.replaceState(null, '', code ? '?r=' + code + (TAB ? '&tab=' + TAB : '') : location.pathname + (TAB ? '?tab=' + TAB : '')); }

function startHost(mode, restore = null, code = null) {
  refreshTurn();
  if (typeof Peer === 'undefined') { message('অনলাইন খেলার ফাইল লোড হয়নি। পেজটা আবার খোলো।'); return; }
  endSession();
  code = code || makeCode();
  let host;
  const net = new PeerHostNet(code, {
    onOpen: () => { if (!MM) netbar('রুম তৈরি, বন্ধুদের অপেক্ষায়', true, 2500); if (!V || V.peer !== net.peer) voiceStart(net, 'host', net.code); },
    onData: (pid, m) => host.handle(pid, m),
    onClose: pid => host.leave(pid),
    onError: (type) => {
      if (type === 'unavailable-id') {
        if (restore) { netbar('আগের রুম আবার খুলছি…'); setTimeout(() => { try { net.peer.destroy(); } catch {} net.open(); }, 1500); }
        else { const nc = makeCode(); net.code = nc; S.code = nc; host.code = nc; try { net.peer.destroy(); } catch {} net.open(); setUrl(nc); if (HUB) { closeHub(); openHub(nc); } onChange(); }
      } else if (type === 'network' || type === 'server-error' || type === 'socket-error' || type === 'socket-closed') {
        netbar('সার্ভারের সাথে সংযোগ নেই। ' + ICE_HINT);
      } else if (type === 'browser-incompatible') {
        message('এই ব্রাউজারে অনলাইন খেলা চলে না। Chrome দিয়ে খোলো।');
      }
    },
  });
  host = new HostCore({
    me: me(), mode, code, restore, timing: gameTiming(), ai: aiList(), entry: tableOn() ? onlineEntry : 0, variant: MM || !quickOn() ? 'classic' : roomVariant, sixFor, win: onlineWin, aiLevel: aiLevel(),
    send: (pid, m) => net.send(pid, m), broadcast: m => { net.broadcast(m); hubFeed(m); },
    onChange: () => onChange(), onEmoji: m => game.emoji(m), onThrow: m => game.throwFx(m), onSay: m => game.say(m),
    onChat: m => onChat(m), chat: { on: chatCfgOn(), free: chatFree() },
  });
  host.onTalk = m => { talkSeats = m.seats; showTalking(); };
  S = { kind: 'host', host, net, code };
  hostWatchHooks(host);
  if (!MM && watchOn()) setTimeout(() => { if (S && S.host === host) openHub(S.code); }, 1500);   // v65: anyone with the room code can watch
  setUrl(code);
  $('#btn-share2').classList.remove('hidden');
  if (restore && restore.state) { netbar('খেলা আবার চালু হলো', true, 2500); }
  onChange();
}

function startClient(code) {
  refreshTurn();
  if (typeof Peer === 'undefined') { message('অনলাইন খেলার ফাইল লোড হয়নি। পেজটা আবার খোলো।'); return; }
  endSession();
  let client;
  const net = new PeerClientNet(code, {
    onOpen: () => { netbar('সংযুক্ত', true, 1500); client.hello(); if (!V || V.peer !== net.peer) voiceStart(net, 'client', code); },
    onData: m => client.handle(m),
    onStatus: (s, x) => {
      if (!S || S.net !== net) return;   // v58: an old room's connection says nothing any more
      if (s === 'hostleft') { if (!takeOver()) { S.hostLeft = Date.now(); netbar('হোস্ট খেলা ছেড়ে চলে গেছে, বাকিদের নিয়ে খেলা চালু হচ্ছে…', false, 6000); } return; }
      if (S.hostLeft && Date.now() - S.hostLeft < 45000 && (s === 'nohost' || s === 'lost')) return;   // the new host's room opens in a moment
      if (MM && (s === 'nohost' || s === 'lost')) return;
      if (!['closed', 'giveup'].includes(s) && !inPlay() && curScreen !== 'online') return;   // v58: only on the game, its lobby or the online page
      if (s === 'nohost') netbar(S && S.client && S.client.lobby ? 'হোস্টের সাথে সংযোগ নেই, আবার চেষ্টা করছি…' : `রুম ${code} খুঁজছি… হোস্টের পেজ খোলা আছে তো?`);
      else if (s === 'lost') netbar('সংযোগ কেটে গেছে, আবার জোড়া লাগাচ্ছি…');
      else if (s === 'net') netbar('ইন্টারনেট নেই? আবার চেষ্টা করছি…');
      else if (s === 'p2p') netbar('রুম পাওয়া গেছে, কিন্তু সরাসরি জোড়া লাগছে না। আবার চেষ্টা করছি… না হলে ওয়াই-ফাই বা মোবাইল ডেটা বদলে দেখো।', false, 8000);
      else if (s === 'closed' && S.client.state && S.client.state.phase === 'over') { try { net.destroy(); } catch {} netbar('হোস্ট রুম থেকে বেরিয়ে গেছে', false, 3000); }   // v68: the result stays
      else if ((s === 'closed' || s === 'giveup') && MM) { mmSearch('আগের রুমটা বন্ধ হয়ে গেছে, আরেকটা খুঁজছি'); }
      else if (s === 'closed') { endSession(); store.del('room'); message('হোস্ট রুম বন্ধ করে দিয়েছে।', goHome); }
      else if (s === 'giveup') { endSession(); message('রুমের সাথে জোড়া লাগানো গেল না। কোডটা ঠিক আছে কিনা দেখো।', goHome); }
      else netbar('সমস্যা: ' + x);
    },
  });
  client = new ClientCore({
    me: me(),
    send: m => net.send(m),
    onChange: () => onChange(),
    onEmoji: m => game.emoji(m), onThrow: m => game.throwFx(m),
    onSay: m => game.say(m), onChat: m => onChat(m),
    onFull: m => { if (MM) { mmSearch(); return; } endSession(); store.del('room'); message(m.started ? 'এই রুমে খেলা শুরু হয়ে গেছে।' : 'রুমে আর জায়গা নেই।', goHome); },
    onRematch: () => overlay('result', false),
  });
  client.onTalk = m => { talkSeats = m.seats; showTalking(); };
  client.onCheer = m => showCheer(m);
  S = { kind: 'client', client, net, code };
  store.set('room', { code, t: Date.now() });
  setUrl(code);
  setRoomCode(code);
  $('#lobby-seats').innerHTML = '';
  $('#lobby-hint').textContent = 'রুমে ঢুকছি…';
  $('#btn-start').classList.add('hidden');
  $('#seg-lobby-mode').classList.add('hidden');
  $('#btn-share2').classList.remove('hidden');
  show('lobby');
  if (!MM) netbar(`রুম ${code}-এ যোগ দিচ্ছি…`);
}

// ---------- what the admin has switched on ----------
const FLAG_DEF = { ai_mode_enabled: true, local_mode_enabled: true, ai_players_enabled: true, coins_online_only: true };
let FLAGS = { ...FLAG_DEF, ...(store.get('flags') || {}) };
function flag(k) { return FLAGS[k] !== false; }
function aiOn() { return flag('ai_players_enabled'); }
function botModeOn() { return aiOn() && flag('ai_mode_enabled'); }
function localOn() { return flag('local_mode_enabled'); }
function applyFlags() {
  if (C.on()) {
    const c = {};
    for (const k in FLAG_DEF) { const v = cloud.cfg(k, FLAG_DEF[k]); c[k] = v !== false && v !== 'false'; }
    FLAGS = c; store.set('flags', c);
  }
  $('#scr-home .m-bot').classList.toggle('hidden', !botModeOn());
  $('#scr-home .m-local').classList.toggle('hidden', !localOn());
  $('#scr-home .m-local small').textContent = aiOn() ? '১ থেকে ৪ জন, যেকোনো ঘরে AI' : '২ থেকে ৪ জন, এক ফোনে';
  refreshResume();
  if (curScreen === 'setup' && ((setupKind === 'bot' && !botModeOn()) || (setupKind === 'local' && !localOn()))) goHome();
}

// ---------- coin tables: each player picks an entry, the winner side gets the pot minus the admin fee ----------
// Coins are only for fun inside the game: they can't be cashed out, sold or sent to another player.
let onlineEntry = 0, onlineModeNow = () => '1v1', STAKE = null;
const ENTRY_CHIPS = [0, 10, 50, 100, 500];
function tableCfg() {
  const on = C.on() && cloud.cfg('stakes_enabled', true) !== false && cloud.cfg('stakes_enabled', true) !== 'false';
  return { on, min: +cloud.cfg('stake_min', 10) || 1, max: +cloud.cfg('stake_max', 5000) || 5000, fee: Math.min(50, Math.max(0, +cloud.cfg('stake_fee_pct', 10) || 0)) };
}
function tableOn() { return tableCfg().on && onlineEntry > 0; }
function tablePay(entry, mode) {
  const n = MODE_SEATS[mode] || 2, pot = entry * n, fee = Math.floor(pot * tableCfg().fee / 100);
  return { pot, fee, win: Math.floor((pot - fee) / (mode === '2v2' ? 2 : 1)) };
}
let entryCustom = false;
let entryAction = null;   // what the entry sheet starts: 'quick' (auto match), 'create' (friends' room), 'join' (a room with an entry) or null (only pick)
const MODE_NAME = { '1v1': '1 vs 1', '2v2': '2 vs 2', '3p': '৩ জন', '4p': '৪ জন' };
function renderEntry(chips = true) {
  const sum = $('#entry-sum');
  if (!sum) return;
  const t = tableCfg();
  // the online card shows a short line with the chosen entry, or that the coin tables are still connecting
  const waiting = !t.on && cloud.enabled && !C.on() && cloud.cfg('stakes_enabled', true) !== false && cloud.cfg('stakes_enabled', true) !== 'false';
  sum.classList.toggle('hidden', !t.on && !waiting);
  sum.classList.toggle('wait', waiting);
  if (waiting) { $('#entry-sum-b').textContent = 'কয়েনের টেবিল'; $('#entry-sum-s').textContent = 'সার্ভারের সাথে যুক্ত হচ্ছে, তারপর কয়েন বাছাই করা যাবে'; }
  if (entryAction === 'join') return renderJoinEntry();
  if (!t.on) { onlineEntry = 0; entryCustom = false; return; }
  if (onlineEntry && (onlineEntry < t.min || onlineEntry > t.max) && !entryCustom) onlineEntry = 0;
  const mode = onlineModeNow(), have = PROFILE.coins || 0, e = onlineEntry;
  $('#entry-sum-b').textContent = e ? `প্রবেশ ফি: ${bn(e)} কয়েন` : 'প্রবেশ ফি: ফ্রি';
  $('#entry-sum-s').textContent = e && e >= t.min && e <= t.max ? `জিতলে ${bn(tablePay(e, mode).win)} কয়েন · অ্যাডমিন ফি ${bn(t.fee)}%` : `কয়েন দিয়ে খেলতে বদলাও চাপো · অ্যাডমিন ফি ${bn(t.fee)}%`;
  $('#entry-bal').textContent = bn(have);
  $('#entry-mode').textContent = `প্রবেশ ফি · ${MODE_NAME[mode] || mode}`;
  $('#seg-entry').classList.remove('hidden');
  if (chips) {
    const list = ENTRY_CHIPS.filter(v => v === 0 || (v >= t.min && v <= t.max));
    $('#seg-entry').innerHTML = list.map(v => `<button data-e="${v}" class="${!entryCustom && v === onlineEntry ? 'on' : ''}${v > have ? ' off' : ''}">${v ? bn(v) : 'ফ্রি'}</button>`).join('')
      + `<button data-e="x" class="${entryCustom ? 'on' : ''}">অন্য</button>`;
    $$('#seg-entry button').forEach(b => b.onclick = () => {
      sfx.unlock(); sfx.click();
      entryCustom = b.dataset.e === 'x';
      $('#entry-custom').classList.toggle('hidden', !entryCustom);
      if (entryCustom) { $('#entry-custom').value = onlineEntry || ''; $('#entry-custom').focus(); }
      else onlineEntry = +b.dataset.e;
      renderEntry();
    });
  }
  $('#entry-custom').classList.toggle('hidden', !entryCustom);
  $('#entry-fee').textContent = `অ্যাডমিন ফি ${bn(t.fee)}%`;
  const w = $('#entry-win'), pz = $('#entry-prize');
  let bad = false;
  pz.innerHTML = '';
  if (!e) w.textContent = 'ফ্রি খেলা: কোনো কয়েন লাগবে না, কয়েন জেতাও যাবে না।';
  else if (e < t.min || e > t.max) { w.textContent = `প্রবেশ ফি ${bn(t.min)} থেকে ${bn(t.max)} কয়েনের মধ্যে দাও।`; bad = true; }
  else {
    pz.innerHTML = prizeHtml(e, mode);
    if (have < e) { w.textContent = `তোমার কয়েন ${bn(have)}, এই টেবিলে লাগবে ${bn(e)}। কম ফি বাছো বা দোকান দেখো।`; bad = true; }
    else w.textContent = `খেলা শুরু হলে তোমার ${bn(e)} কয়েন কাটা হবে।`;
  }
  w.classList.toggle('bad', bad);
  const go = $('#entry-go');
  go.disabled = bad;
  go.textContent = entryAction ? (e ? `${bn(e)} কয়েনে খেলো` : 'ফ্রিতে খেলো') : 'ঠিক আছে';
  $('#entry-x').textContent = 'বাতিল';
}
function prizeHtml(e, mode) {
  const p = tablePay(e, mode);
  return `<div><b>${bn(p.pot)}</b><small>সবার মিলে</small></div><div><b>${bn(p.fee)}</b><small>অ্যাডমিন ফি</small></div><div class="win"><b>${bn(p.win)}</b><small>জিতলে পাবে</small></div>`;
}
// someone who joins a room with an entry sees what it costs and agrees before the game starts
let joinLb = null;
function renderJoinEntry() {
  const lb = joinLb || {}, e = lb.entry || 0, mode = lb.mode || '1v1', t = tableCfg();
  $('#entry-title').textContent = 'এই রুমে কয়েন দিয়ে খেলা';
  $('#entry-bal').textContent = bn(PROFILE.coins || 0);
  $('#entry-mode').textContent = `প্রবেশ ফি · ${MODE_NAME[mode] || mode}`;
  $('#entry-fee').textContent = `অ্যাডমিন ফি ${bn(t.fee)}%`;
  $('#seg-entry').classList.add('hidden');
  $('#entry-custom').classList.add('hidden');
  $('#entry-prize').innerHTML = prizeHtml(e, mode);
  $('#entry-win').textContent = `রুমের মালিক প্রবেশ ফি ${bn(e)} কয়েন ঠিক করেছে। খেলা শুরু হলে তোমার ${bn(e)} কয়েন কাটা হবে।`;
  $('#entry-win').classList.remove('bad');
  $('#entry-go').disabled = false;
  $('#entry-go').textContent = `${bn(e)} কয়েনে খেলব`;
  $('#entry-x').textContent = 'খেলব না, বেরিয়ে যাও';
}
function openEntry(action) {
  entryAction = action;
  if (action !== 'join' && !tableCfg().on) { runEntryAction(); return; }
  $('#entry-title').textContent = action ? 'কত কয়েনে খেলবে?' : 'প্রবেশ ফি বাছো';
  renderEntry();
  overlay('entry', true);
}
function closeEntry(go) {
  const a = entryAction;
  if (go && a !== 'join' && !entryOk()) return;
  entryAction = null; joinLb = null;
  overlay('entry', false);
  renderEntry();
  if (a === 'join') { if (!go) { endSession(); store.del('room'); goHome(); } return; }
  if (!go) return;
  if (a === 'quick') mmStart(onlineModeNow());
  else if (a === 'create') { myName(); startHost(onlineModeNow()); }
}
function runEntryAction() { closeEntry(true); }
function entryOk() {
  if (!onlineEntry || !tableCfg().on) { onlineEntry = tableCfg().on ? onlineEntry : 0; return true; }
  const t = tableCfg();
  if (onlineEntry < t.min || onlineEntry > t.max) { message(`প্রবেশ ফি ${bn(t.min)} থেকে ${bn(t.max)} কয়েনের মধ্যে দাও।`); return false; }
  if ((PROFILE.coins || 0) < onlineEntry) { message(`এই টেবিলে ${bn(onlineEntry)} কয়েন লাগবে, তোমার আছে ${bn(PROFILE.coins || 0)}। ফ্রি টেবিলে খেলো বা দোকান দেখো।`); return false; }
  return true;
}
// a player who joins a table must be connected and have the entry
let gateSeen = '';
function tableGate(lb) {
  if (!(lb.entry > 0) || lb.started) return true;
  const key = S.code + ':' + lb.entry;
  if (MM && lb.entry !== MM.entry) { mmSearch(); return false; }
  if (gateSeen === key) return true;
  let why = '';
  if (!tableCfg().on) why = `এই রুমে ${bn(lb.entry)} কয়েনের টেবিল। এতে খেলতে ইন্টারনেটে সার্ভারের সাথে যুক্ত থাকতে হবে।`;
  else if ((PROFILE.coins || 0) < lb.entry) why = `এই রুমে প্রবেশ ফি ${bn(lb.entry)} কয়েন, তোমার আছে ${bn(PROFILE.coins || 0)}।`;
  if (!why) { gateSeen = key; if (!MM) { joinLb = { entry: lb.entry, mode: lb.mode }; openEntry('join'); } return true; }
  if (MM) { mmSearch(); return false; }
  endSession(); store.del('room'); message(why, goHome);
  return false;
}
// hold this player's entry when the game starts (the host's upload can lag a moment)
function stakeTick(lb, st) {
  if (!lb || !(lb.entry > 0) || S.kind === 'local' || watching() || !C.on() || st.phase === 'over') return;
  if (STAKE && STAKE.gid === game.gameId) return;
  const my = STAKE = { gid: game.gameId, code: S.code, entry: lb.entry, state: 'holding' };
  my.done = (async () => {
    for (let i = 0; i < 10 && STAKE === my; i++) {
      let r;
      try { r = await cloud.stakeHold(my.code, my.entry); } catch { r = { reason: 'net' }; }
      if (r.ok) { my.state = 'held'; if (!r.already) toast(`প্রবেশ ফি ${bn(my.entry)} কয়েন কাটা হলো`); return; }
      if (!['no_room', 'no_state', 'not_in_room', 'net'].includes(r.reason)) break;
      await new Promise(ok => setTimeout(ok, 2500));
    }
    my.state = 'none';
    toast('এই খেলায় তোমার প্রবেশ ফি কাটা যায়নি, তাই এটা ফ্রি খেলা হিসেবে গোনা হবে');
  })();
}
async function stakeResult(st, winner = st.winnerTeam) {
  const my = STAKE, el = $('#res-coins');
  el.classList.remove('hidden', 'nocoin');
  el.innerHTML = '<span class="coin"></span> টেবিলের হিসাব হচ্ছে…';
  await my.done;
  if (my.state !== 'held') { el.innerHTML = '<span class="coin"></span> এই খেলায় প্রবেশ ফি কাটা হয়নি'; return; }
  for (let i = 0; i < 14; i++) {
    let r;
    try { r = await cloud.stakeReport(my.code, winner); } catch { r = {}; }
    if (STAKE !== my) return;
    if (r.status === 'won') { el.innerHTML = `<span class="coin"></span> +${bn(r.paid)} কয়েন জিতেছ<small>প্রবেশ ফি ছিল ${bn(r.entry)}</small>`; sfx.coin(); renderProfile(); return; }
    if (r.status === 'lost') { el.innerHTML = `<span class="coin"></span> প্রবেশ ফি ${bn(r.entry)} কয়েন গেছে<small>পরের টেবিলে আবার চেষ্টা করো</small>`; renderProfile(); return; }
    if (r.status === 'refunded') { el.innerHTML = `<span class="coin"></span> প্রবেশ ফি ${bn(r.entry)} কয়েন ফেরত এসেছে<small>খেলার ফল মেলেনি, তাই সবাই ফেরত পেল</small>`; renderProfile(); return; }
    el.innerHTML = '<span class="coin"></span> অন্য খেলোয়াড়দের অপেক্ষায়…<small>সবাই না জানালে ২ মিনিট পর হিসাব হবে</small>';
    await new Promise(ok => setTimeout(ok, 15000));
  }
}

// ---------- auto match ----------
const MODE_SEATS = { '1v1': 2, '2v2': 4, '3p': 3, '4p': 4 };
const MM_WAIT = 40000;   // after this long the player may fill the room with AI
let MM = null;
function mmStart(mode) {
  refreshTurn();
  if (typeof Peer === 'undefined') { message('অনলাইন খেলার ফাইল লোড হয়নি। পেজটা আবার খোলো।'); return; }
  sfx.unlock(); myName();
  mmStop();
  const entry = tableOn() ? onlineEntry : 0;
  const wk = onlineWin === 'classic' ? '' : '-' + onlineWin;   // v61: only people who picked the same way to win meet
  MM = { mode, entry, win: onlineWin, key: (entry ? `${mode}-e${entry}` : mode) + wk, t0: Date.now(), gen: 0, phase: 'search', door: null, until: Date.now() + MM_WAIT, starting: false };
  overlay('match', true);
  MM.tick = setInterval(mmTick, 1000);
  mmSearch();
}
function mmStop() {
  if (!MM) return;
  clearInterval(MM.tick);
  if (MM.door) MM.door.destroy();
  MM = null;
  overlay('match', false);
}
async function mmSearch(note) {
  const my = MM;
  if (!my) return;
  const gen = ++my.gen;
  if (my.door) { my.door.destroy(); my.door = null; }
  endSession();
  my.phase = 'search'; my.starting = false;
  if (note) netbar(note, true, 2500);
  mmRender();
  const r = await probe(Peer, PEER_OPTS, PEER_PREFIX, my.key);
  if (MM !== my || gen !== my.gen) return;
  if (r && r.code) { my.phase = 'join'; my.joinAt = Date.now(); startClient(r.code); mmRender(); return; }
  if (r && r.error) netbar('সার্ভারের সাথে সংযোগ নেই। ' + ICE_HINT);
  my.phase = 'host'; my.hostAt = Date.now();
  startHost(my.mode);
  my.door = new Door(Peer, PEER_OPTS, PEER_PREFIX, my.key, () => ({ code: S && S.code, free: mmFree() }));
  mmRender();
}
function mmLobby() { return S && S.kind !== 'local' ? lobbyOf() : null; }
function mmFree() { const lb = mmLobby(); return lb && S.kind === 'host' ? lb.seats.filter(x => x.kind === 'open').length : 0; }
function mmPeople() { const lb = mmLobby(); return lb ? lb.seats.filter(x => x.kind === 'human').length : 1; }
function mmChange() {
  if (!MM || !S) return;
  if (stateOf()) { mmStop(); return; }   // the game has begun
  if (S.kind === 'host' && MM.phase === 'host' && !MM.starting && mmFree() === 0) {
    MM.starting = true;
    if (MM.door) { MM.door.destroy(); MM.door = null; }
    setTimeout(() => { if (MM && S && S.kind === 'host' && !stateOf() && !S.host.start()) MM.starting = false; }, 1200);
  }
  mmRender();
}
async function mmTick() {
  const my = MM;
  if (!my) return;
  // two players who searched at the same moment can each open a room: the one
  // on the higher door, still alone, moves into the room on the lower door
  if (my.phase === 'host' && my.door && my.door.n > 0 && mmPeople() === 1 && !my.checking && Date.now() - my.hostAt > 4000 && (Date.now() / 1000 | 0) % 5 === 0) {
    my.checking = true;
    const gen = my.gen;
    const r = await probe(Peer, PEER_OPTS, PEER_PREFIX, my.key, { below: my.door.n, waitMs: 2500 });
    my.checking = false;
    if (MM === my && gen === my.gen && my.phase === 'host' && mmPeople() === 1 && r && r.code) {
      my.gen++; my.door.destroy(); my.door = null; endSession();
      my.phase = 'join'; my.joinAt = Date.now(); startClient(r.code);
    }
  }
  if (my.phase === 'join' && !(S && S.client && S.client.lobby) && Date.now() - my.joinAt > 20000) { mmSearch(); return; }
  mmRender();
}
function mmFill() {
  if (!MM || !S || S.kind !== 'host' || !aiOn() || MM.entry) return;
  const lb = lobbyOf();
  lb.seats.forEach((x, i) => { if (x.kind === 'open') S.host.setSeatKind(i, 'bot'); });
  // the room is full now; mmChange starts it
}
function mmRender() {
  const my = MM;
  if (!my) return;
  const lb = mmLobby();
  const total = lb ? lb.seats.length : MODE_SEATS[my.mode];
  const seats = lb ? lb.seats : [{ kind: 'human', avatar: PROFILE.avatar, name: myName() }];
  let html = '';
  for (let i = 0; i < total; i++) {
    const x = seats[i];
    if (!x || x.kind === 'open') html += `<span class="mm-seat open" style="--d:${i * 150}ms"><i>?</i></span>`;
    else html += `<span class="mm-seat ${x.kind === 'bot' ? 'bot' : ''}"><i>${x.kind === 'bot' ? esc(x.avatar || '🙂') : avHTML(x.avatar, x.pid === PID || !lb ? myPhoto() : x.ph)}</i><small>${esc(x.name || '')}${x.kind === 'bot' ? ' ' + AI_BADGE : ''}</small></span>`;
  }
  $('#mm-seats').innerHTML = html;
  setAv($('#mm-me'), PROFILE.avatar, myPhoto());
  const people = mmPeople();
  const full = lb && !lb.seats.some(x => x.kind === 'open');
  let title = 'খেলোয়াড় খুঁজছি…';
  if (full || my.starting) title = 'সবাই এসে গেছে, খেলা শুরু হচ্ছে…';
  else if (my.phase === 'host') title = people > 1 ? `${bn(people)} জন পাওয়া গেছে, আরো খুঁজছি…` : 'খেলোয়াড় খুঁজছি…';
  else if (my.phase === 'join') title = lb ? 'রুম পাওয়া গেছে, বাকিদের অপেক্ষায়…' : 'রুম পাওয়া গেছে, ঢুকছি…';
  $('#mm-title').textContent = title;
  $('#mm-sub').textContent = `${R.MODE_NAME[my.mode]} · অচেনা খেলোয়াড়দের সাথে`;
  $('#mm-rule').textContent = R.WIN_RULES[my.win || 'classic'].short + ': ' + WIN_HINT[my.win || 'classic'];
  $('#mm-rule').classList.toggle('hidden', (my.win || 'classic') === 'classic');
  const sec = Math.floor((Date.now() - my.t0) / 1000);
  $('#mm-time').textContent = bn(Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'));
  const acts = $('#mm-acts');
  const offer = my.phase === 'host' && !full && !my.starting && Date.now() > my.until;
  if (offer && !acts.dataset.on) {
    acts.dataset.on = '1';
    acts.innerHTML = aiOn() && !my.entry
      ? `<p>${people > 1 ? 'আর কাউকে পাওয়া যাচ্ছে না। বাকি ঘরে AI বসিয়ে শুরু করবে?' : 'এখন কাউকে পাওয়া যাচ্ছে না।'}</p>
      <button class="primary green" id="btn-mm-ai"><span class="bi">▶</span>${people > 1 ? 'বাকি ঘরে AI বসিয়ে শুরু' : 'AI-এর সাথে খেলো'}</button>
      <button id="btn-mm-more">আরো খুঁজো</button>`
      : `<p>এখন কাউকে পাওয়া যাচ্ছে না। একটু পরে আরো অনেকে আসতে পারে।</p><button class="primary green" id="btn-mm-more"><span class="bi">⟳</span>আরো খুঁজো</button>`;
    if ($('#btn-mm-ai')) $('#btn-mm-ai').onclick = () => { sfx.unlock(); mmFill(); };
    $('#btn-mm-more').onclick = () => { if (MM) MM.until = Date.now() + MM_WAIT; acts.dataset.on = ''; acts.innerHTML = ''; };
  } else if (!offer && acts.dataset.on) { acts.dataset.on = ''; acts.innerHTML = ''; }
}

function goHome() {
  mmStop();
  endSession();
  overlay('result', false); overlay('menu', false);
  setUrl(null);
  refreshResume();
  show('home');
}

// v68: the host leaves a game in play: its side is out (the others are told at once), and if the game goes on,
// the remaining players are told so that one of them takes the room over
function hostLeaves() {
  if (!S || S.kind !== 'host' || !S.host || S.host.local) return;
  const h = S.host, st = h.state;
  if (!st || st.phase === 'over') return;
  const i = h.seats.findIndex(s => s.pid === h.me.pid);
  if (i >= 0) h.expire(i);
  if (h.state && h.state.phase !== 'over' && S.net) S.net.goesOn = true;
}
// a guest hears that the host left while the game goes on: the first person still playing takes the room
// over on its phone; everyone else just reconnects to the same room code
function takeOver() {
  const c = S && S.client, lb = c && c.lobby, st = c && c.state;
  if (!lb || !st || st.phase === 'over') return false;
  const oldHost = lb.seats.findIndex(s => s.host);
  const live = lb.seats.map((s, i) => ({ s, i })).filter(x => x.i !== oldHost && x.s.kind === 'human' && !x.s.gone && x.s.connected !== false && !R.isOut(st, st.colors[x.i]));
  const next = live[0];
  if (!next || next.s.pid !== PID) return false;
  const code = S.code;
  const restore = { mode: lb.mode, seats: lb.seats.map(s => { const x = { ...s }; delete x.away; delete x.awayUntil; delete x.host; return x; }), state: st, entry: lb.entry || 0, variant: lb.variant, win: lb.win };
  store.set('host', { code, t: Date.now(), snap: { ...restore, code } });
  startHost(lb.mode, restore, code);
  if (oldHost >= 0 && S && S.host && S.host.state && !R.isOut(S.host.state, S.host.state.colors[oldHost])) S.host.expire(oldHost);
  netbar('হোস্ট চলে গেছে, খেলা তোমার ফোনে চালু রাখা হলো', true, 4000);
  return true;
}

function quitGame() {
  if (S && S.kind === 'host') { hostLeaves(); store.del('host'); }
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
  catch { ask('কপি করো:', { copy: text, no: null, icon: '📋' }); }
}

function refreshResume() {
  const loc = store.get('local');
  const seats = (loc && loc.seats) || [], bots = seats.some(x => x.kind === 'bot'), people = seats.length - seats.filter(x => x.kind === 'bot' || x.kind === 'open').length;
  const ok = loc && loc.state && loc.state.phase !== 'over' && (people >= 2 ? localOn() : botModeOn()) && (!bots || aiOn());
  $('#btn-resume').classList.toggle('hidden', !ok);
  if (ok) $('#btn-resume .sub').textContent = (R.MODE_NAME[loc.mode] || '') + ', এই ফোনে';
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
// v34: bonuses from a game: win streak, today's challenge, a new level
function showBonus(r) {
  if (!r || !r.ok) return;
  const lines = [];
  if (r.streak_bonus > 0) lines.push(`🔥 টানা ${bn(r.streak)} জয়! +${bn(r.streak_bonus)} কয়েন`);
  if (r.challenge && r.challenge.coins > 0) lines.push(`🎯 আজকের চ্যালেঞ্জ পূরণ! +${bn(r.challenge.coins)} কয়েন`);
  if (r.level_bonus > 0) lines.push(`⭐ লেভেল ${bn(r.level)}! +${bn(r.level_bonus)} কয়েন`);
  if (!lines.length) return;
  const box = $('#res-coins');
  box.insertAdjacentHTML('beforeend', `<span class="res-bonus">${lines.map(l => `<b>${esc(l)}</b>`).join('')}</span>`);
  box.classList.remove('hidden');
  setTimeout(() => sfx.home(), 400);
}
function renderChallenge() {
  const el = $('#challenge');
  if (!el) return;
  const coins = C.on() ? +cloud.cfg('challenge_coins', 100) : 0, need = +cloud.cfg('challenge_wins', 3) || 3;
  const on = C.on() && coins > 0 && cloud.profile;
  el.classList.toggle('hidden', !on);
  if (!on) return;
  const got = Math.min(need, cloud.profile.cday_wins || 0), done = got >= need;
  const rc = $('#rail-ch'); if (rc) rc.textContent = done ? 'পূরণ ✓' : `${bn(got)}/${bn(need)}`;
  el.classList.toggle('done', done);
  el.innerHTML = `<span class="ch-ic">🎯</span><span class="ch-tx"><b>${done ? 'আজকের চ্যালেঞ্জ পূরণ হয়েছে' : 'আজকের চ্যালেঞ্জ'}</b><small>${done ? `+${bn(coins)} কয়েন পেয়েছ, কাল আবার নতুন` : `অনলাইনে ${bn(need)}টা খেলা জেতো, পাবে ${bn(coins)} কয়েন`}</small></span><span class="ch-n">${bn(got)}/${bn(need)}</span><i class="ch-bar" style="--p:${Math.round(got * 100 / need)}%"></i>`;
}
// v37: the home picture grows or shrinks to fill the space left on this phone, so nothing scrolls
function fitHero() {
  const c = $('#h-center'), w = $('#scr-home .wordmark');
  if (!c || !w || !c.clientHeight) return;
  const free = c.clientHeight - w.offsetHeight - 6, wide = c.clientWidth - 40;
  c.style.setProperty('--hs', Math.max(0.55, Math.min(1.6, free / 214, wide / 250)).toFixed(3));
}
// v37: the rules as pages that fit the screen, with dots and arrows (swipe works too)
let rulesPage = 0, rulesPages = [];
function layoutRules() {
  const scr = $('#scr-rules'), ul = $('#scr-rules .rules'), nav = $('#rules-nav');
  if (!scr || scr.classList.contains('hidden')) return;
  const items = [...ul.children];
  items.forEach(li => { li.style.display = ''; });
  const room = scr.clientHeight - ul.offsetTop - nav.offsetHeight - 24;
  rulesPages = []; let cur = [], used = 0;
  for (const li of items) {
    const hgt = li.offsetHeight + 10;
    if (cur.length && used + hgt > room) { rulesPages.push(cur); cur = []; used = 0; }
    cur.push(li); used += hgt;
  }
  if (cur.length) rulesPages.push(cur);
  rulesPage = Math.min(rulesPage, rulesPages.length - 1);
  showRulesPage();
}
function showRulesPage() {
  const many = rulesPages.length > 1;
  rulesPages.forEach((pg, i) => pg.forEach(li => { li.style.display = i === rulesPage ? '' : 'none'; }));
  $('#rules-nav').classList.toggle('hidden', !many);
  $('#rules-dots').innerHTML = rulesPages.map((_, i) => `<i class="${i === rulesPage ? 'on' : ''}"></i>`).join('');
  $('#rules-prev').disabled = rulesPage === 0;
  $('#rules-next').disabled = rulesPage >= rulesPages.length - 1;
}
function rulesGo(d) { const n = rulesPage + d; if (n < 0 || n >= rulesPages.length) return; rulesPage = n; sfx.click(); showRulesPage(); }
function refreshHome() {
  renderChallenge();
  const tm = $('#tab-me .ti'); if (tm) setAv(tm, PROFILE.avatar, myPhoto());
  setAv($('#pc-av'), PROFILE.avatar, myPhoto());
  setFrame($('#pc-av'), C.on() && myEquip().frame);
  $('#pc-name').textContent = PROFILE.name || 'নাম দাও';
  const lv = levelOf(PROFILE);
  $('#pc-lvl').textContent = bn(lv.level);
  $('#pc-ring').style.setProperty('--p', Math.round(lv.frac * 100));
  $('#pc-sub').textContent = `লেভেল ${bn(lv.level)}`;
  $('#pc-xp').style.width = Math.round(lv.frac * 100) + '%';
  $('#btn-profile').title = `${bn(lv.into)}/${bn(lv.need)} XP`;
  const acc = $('#pc-acc'), online = C.on();
  acc.classList.toggle('hidden', !online);
  if (online) { const g = cloud.isGuest(); acc.className = 'pc-acc ' + (g ? 'guest' : 'saved'); acc.textContent = g ? 'অতিথি' : 'সেভড ✓'; }
  $('#pc-coins b').textContent = bn((PROFILE.coins || 0).toLocaleString('en-US'));
}
function renderProfile() {
  refreshHome();
  const st = PROFILE.stats;
  const lv = levelOf(PROFILE);
  // v54: four tiles; a new player sees zeros and a nudge instead of an empty space
  const tile = (ic, n, t, d) => `<span style="--d:${d}ms"><i>${ic}</i><b>${bn(n || 0)}</b><small>${t}</small></span>`;
  $('#prof-stats').innerHTML = tile('🎲', st.played, 'খেলা', 0) + tile('🏆', st.won, 'জয়', 60) + tile('⚔️', st.captures, 'কাটা', 120) + tile('🔥', st.best, 'টানা জয়', 180)
    + (st.played ? '' : '<p class="pf-nudge">প্রথম খেলাটা খেলো, এখানে তোমার হিসাব জমবে</p>');
  renderProfileHero();
  renderAccountCard();
  renderCountry();
  const acc = PROFILE.account;
  const pg = $('#btn-pg');
  pg.classList.add('hidden');   // v76: Google Play Games is gone from the app; the Google sign-in is in the account sheet
  pg.classList.toggle('on', !!acc);
  pg.querySelector('.tx').textContent = acc ? (acc.name || 'Play Games') : 'Play Games';
  pg.title = acc ? `Play Games: ${acc.name || 'লগইন করা'}` : 'Google Play Games দিয়ে লগইন';
}
function openProfile() {
  renderProfile();
  $('#btn-closet-prof').classList.toggle('hidden', !czOn());
  const sh = $('#ov-profile .profile-sheet'); sh.classList.remove('in'); void sh.offsetWidth; sh.classList.add('in');
  overlay('profile', true);
}
// the big picture, the level bar and the photo buttons in the profile sheet
function renderProfileHero() {
  const ph = myPhoto(), lv = levelOf(PROFILE);
  setAv($('#pf-av'), PROFILE.avatar, ph);
  setFrame($('#pf-av'), C.on() && myEquip().frame);
  $('#pf-lv').textContent = `লেভেল ${bn(lv.level)}`;
  $('#pf-bar').style.width = Math.round(lv.frac * 100) + '%';
  $('#pf-xp').textContent = `${bn(lv.into)}/${bn(lv.need)}`;
  const can = C.on() && photosOn() && !(cloud.profile && cloud.profile.photo_off);
  $('#pf-photo-acts').classList.toggle('hidden', !can);
  $('#pf-cam').classList.toggle('hidden', !can);
  $('#pf-pick').innerHTML = ph ? '📷 ছবি বদলাও' : '📷 নিজের ছবি দাও';
  $('#pf-del').classList.toggle('hidden', !ph);
}
// ---------- v54: picking, framing and saving the photo ----------
const PH = { img: null, z: 1, x: 0, y: 0, busy: false };
function pickPhoto() {
  if (!C.on()) { message('ছবি দিতে অনলাইনে থাকতে হবে।'); return; }
  if (cloud.profile && cloud.profile.photo_off) { message('এডমিন তোমার ছবি দেওয়া বন্ধ রেখেছে।'); return; }
  if (!photosOn()) { message('ছবি দেওয়া এখন বন্ধ আছে।'); return; }
  sfx.click();
  const f = $('#pf-file'); f.value = ''; f.click();
}
function photoFile(file) {
  if (!file) return;
  if (!/^image\//.test(file.type || 'image/')) { message('এটা ছবি না। একটা ছবি বাছো।'); return; }
  if (file.size > 25e6) { message('ছবিটা খুব বড়। একটা ছোট ছবি বাছো।'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { PH.img = img; PH.z = 1; PH.x = 0; PH.y = 0; $('#ph-zoom').value = 1; $('#ph-err').textContent = ''; drawPhoto(); overlay('photo', true); };
  img.onerror = () => { URL.revokeObjectURL(url); message('এই ছবিটা খোলা গেল না। অন্য একটা বাছো।'); };
  img.src = url;
}
function photoClamp() {
  const im = PH.img, W = 560, s = Math.max(W / im.naturalWidth, W / im.naturalHeight) * PH.z;
  const mx = Math.max(0, (im.naturalWidth * s - W) / 2), my = Math.max(0, (im.naturalHeight * s - W) / 2);
  PH.x = Math.max(-mx, Math.min(mx, PH.x)); PH.y = Math.max(-my, Math.min(my, PH.y));
  return s;
}
function drawPhoto() {
  const im = PH.img; if (!im) return;
  const cv = $('#ph-cv'), g = cv.getContext('2d'), W = cv.width, s = photoClamp();
  const w = im.naturalWidth * s, h = im.naturalHeight * s;
  g.clearRect(0, 0, W, W); g.fillStyle = '#fff'; g.fillRect(0, 0, W, W);
  g.drawImage(im, (W - w) / 2 + PH.x, (W - h) / 2 + PH.y, w, h);
}
function photoBlob() {
  const out = document.createElement('canvas'); out.width = out.height = 256;
  out.getContext('2d').drawImage($('#ph-cv'), 0, 0, 256, 256);
  const as = (t, q) => new Promise(res => out.toBlob(b => res(b), t, q));
  return as('image/webp', 0.86).then(b => b && b.type === 'image/webp' ? b : as('image/jpeg', 0.86));
}
async function savePhoto() {
  if (PH.busy || !PH.img) return;
  PH.busy = true; const btn = $('#ph-save'); btn.disabled = true; btn.textContent = 'রাখছি…'; $('#ph-err').textContent = '';
  try {
    const blob = await photoBlob();
    if (!blob || blob.size > 200 * 1024) throw new Error('size');
    await cloud.uploadPhoto(blob);
    overlay('photo', false); sfx.coin();
    renderProfile(); refreshHome();
    netbar('ছবি রাখা হয়েছে, সবাই এখন তোমার ছবি দেখবে', true, 3000);
  } catch (e) {
    const c = e && (e.code || e.message) || '';
    $('#ph-err').textContent = c === 'photo_off' ? 'এডমিন তোমার ছবি দেওয়া বন্ধ রেখেছে।' : c === 'limit' ? 'অনেকবার বদলানো হয়েছে, একটু পরে চেষ্টা করো।'
      : c === 'off' ? 'ছবি দেওয়া এখন বন্ধ আছে।' : c === 'size' ? 'ছবিটা বেশি ভারী হয়ে গেল, আরেকটু বড় করে কাটো।' : 'ছবি রাখা গেল না, ইন্টারনেট দেখে আবার চেষ্টা করো।';
  } finally { PH.busy = false; btn.disabled = false; btn.textContent = '✓ এই ছবি রাখো'; }
}
function wirePhoto() {
  $('#pf-cam').onclick = pickPhoto;
  $('#pf-pick').onclick = pickPhoto;
  $('#pf-file').onchange = e => photoFile(e.target.files && e.target.files[0]);
  $('#pf-del').onclick = async () => {
    if (!(await ask('ছবিটা সরিয়ে দেবে? তখন আবার প্রাণীর মুখটা দেখাবে।', { ok: 'সরাও', icon: '🖼️' }))) return;
    try { await cloud.clearPhoto(); renderProfile(); refreshHome(); } catch { netbar('সরানো গেল না, আবার চেষ্টা করো', false, 2500); }
  };
  $('#ph-cancel').onclick = () => { overlay('photo', false); PH.img = null; };
  $('#ph-save').onclick = savePhoto;
  $('#ph-zoom').oninput = e => { PH.z = +e.target.value || 1; drawPhoto(); };
  // drag to move, two fingers to zoom
  const st = $('#ph-stage'), pts = new Map(); let pinch = 0;
  st.onpointerdown = e => { st.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]) / PH.z; } };
  st.onpointermove = e => {
    const was = pts.get(e.pointerId); if (!was || !PH.img) return;
    const k = $('#ph-cv').width / st.getBoundingClientRect().width;
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2 && pinch) { const [a, b] = [...pts.values()]; PH.z = Math.max(1, Math.min(4, Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch)); $('#ph-zoom').value = PH.z; }
    else { PH.x += (e.clientX - was[0]) * k; PH.y += (e.clientY - was[1]) * k; }
    drawPhoto();
  };
  st.onpointerup = st.onpointercancel = e => { pts.delete(e.pointerId); if (pts.size < 2) pinch = 0; };
  st.onwheel = e => { e.preventDefault(); PH.z = Math.max(1, Math.min(4, PH.z * (e.deltaY < 0 ? 1.08 : 0.93))); $('#ph-zoom').value = PH.z; drawPhoto(); };
  $('#pcd-rep-photo').onclick = async () => {
    const t = $('#pcd-rep-photo').dataset.uid; if (!t || !C.on()) return;
    if (!(await ask('এই খেলোয়াড়ের ছবিটা খারাপ বা অশ্লীল? রিপোর্ট করলে এডমিন দেখে সরিয়ে দেবে।', { ok: 'রিপোর্ট করো', icon: '🚩', danger: true }))) return;
    try { const r = await cloud.reportPhoto(t); netbar(r && r.ok ? 'রিপোর্ট পাঠানো হয়েছে, ধন্যবাদ' : r && r.reason === 'limit' ? 'অনেক রিপোর্ট পাঠিয়েছ, পরে আবার করো' : 'রিপোর্ট পাঠানো গেল না', !!(r && r.ok), 3000); $('#pcd-rep-photo').classList.add('hidden'); }
    catch { netbar('রিপোর্ট পাঠানো গেল না', false, 2500); }
  };
}
// the card of someone with a photo offers to report it (Google Play: what players share can be reported)
function photoReport(uid, ph) {
  const b = $('#pcd-rep-photo'); if (!b) return;
  const on = !!(uid && C.on() && phUrl(ph) && uid !== cloud.uid);
  b.classList.toggle('hidden', !on); b.dataset.uid = on ? uid : '';
}
// ---------- country ----------
function renderCountry() {
  const sel = $('#in-country');
  if (!sel) return;
  if (sel.dataset.lang !== LANG()) {
    // v50: every country with its flag; the usual ones first, then all the rest by name in the player's language
    const opt = c => `<option value="${c[0]}">${ccFlag(c[0])} ${esc(countryName(c[0], LANG()))}</option>`;
    const coll = (() => { try { return new Intl.Collator(LANG()); } catch { return null; } })();
    const rest = COUNTRIES.slice(TOP_COUNTRIES).sort((a, b) => { const x = countryName(a[0], LANG()), y = countryName(b[0], LANG()); return coll ? coll.compare(x, y) : x < y ? -1 : 1; });
    sel.innerHTML = `<option value="">দেশ বাছো</option><optgroup label="★">${COUNTRIES.slice(0, TOP_COUNTRIES).map(opt).join('')}</optgroup><optgroup label="A–Z">${rest.map(opt).join('')}</optgroup>`;
    sel.dataset.lang = LANG();
    sel.onchange = () => { PROFILE.country = sel.value; saveProfile(PROFILE); renderCountry(); if (C.on()) cloud.setCountry(sel.value); };
  }
  sel.value = PROFILE.country || '';
  $('#cc-flag').textContent = ccFlag(PROFILE.country) || '🏳️';
}
const LANG = () => getLang();

// ---------- a player's card, opened by tapping them in a game ----------
let cardSeat = null;
async function openPlayerCard(i) {
  const lb = lobbyOf(), st = stateOf();
  if (!lb || !st) return;
  const seat = lb.seats[i] || {}, mine = mySeats().includes(i) && S.kind !== 'local';
  cardSeat = { i, uid: mine ? (cloud.ready ? cloud.uid : '') : seat.uid || '' };
  game.cardAt = Date.now();
  const name = seat.name || (st.players[i] && st.players[i].name) || 'খেলোয়াড়';
  const cc = mine ? PROFILE.country : seat.cc;
  setAv($('#pcd-av'), seat.kind === 'bot' ? (seat.avatar || '🤖') : seat.avatar || [...name][0], seat.kind === 'human' ? (mine ? myPhoto() : seat.ph) : '');
  photoReport(seat.kind === 'human' && !mine ? cardSeat.uid : '', seat.kind === 'human' && !mine ? seat.ph : '');
  setFrame($('#pcd-av'), seat.kind === 'human' ? (mine ? myEquip().frame : seat.sk && seat.sk.f) : '');
  $('#pcd-gift').classList.add('hidden');
  $('#ov-pcard .pcard-sheet').style.setProperty('--pc', PAL[st.colors[i]].main);
  $('#pcd-friend').textContent = 'বন্ধু হিসেবে যোগ করো';
  $('#pcd-name').innerHTML = esc(name) + (seat.kind === 'bot' ? ' ' + AI_BADGE : '') + (mine ? ' <small>(তুমি)</small>' : '');
  $('#pcd-cc').textContent = cc ? `${ccFlag(cc)} ${countryName(cc, LANG())}` : '';
  const fb = $('#pcd-friend');
  fb.classList.add('hidden'); fb.disabled = false;
  let s = null, note = '';
  if (seat.kind === 'bot') note = 'এটা কম্পিউটার (AI) খেলোয়াড়, মানুষ নয়।';
  else if (mine) s = { played: (cloud.profile && cloud.profile.played) ?? PROFILE.stats.played, won: (cloud.profile && cloud.profile.won) ?? PROFILE.stats.won, xp: PROFILE.xp || 0 };
  else if (!cardSeat.uid || !C.on()) note = S.kind === 'local' ? 'এক ফোনের খেলা: এই খেলোয়াড়ের অনলাইন হিসাব নেই।' : 'এই খেলোয়াড়ের হিসাব দেখা যাচ্ছে না।';
  // v69: a card that still waits for its numbers opens at its full size (the last numbers known, or dashes),
  // and the numbers fill in place, so the card doesn't open, jump and load a second time
  const uid = cardSeat.uid, wait = !s && !note, old = wait && cardCache(uid);
  const fill = r => {
    if (r.country && !cc) $('#pcd-cc').textContent = `${ccFlag(r.country)} ${countryName(r.country, LANG())}`;
    if (r.photo && !mine && r.photo !== seat.ph && $('#pcd-av').dataset.ph !== r.photo) { setAv($('#pcd-av'), seat.avatar, r.photo); $('#pcd-av').dataset.ph = r.photo; photoReport(uid, r.photo); }
    showCardStats({ played: r.played, won: r.won, xp: r.xp }, '');
    const fr = { none: ['বন্ধু হিসেবে যোগ করো', false], sent: ['অনুরোধ পাঠানো আছে', true], incoming: ['অনুরোধ মেনে নাও', false], yes: ['✓ তোমার বন্ধু', true] }[r.friend];
    fb.classList.toggle('wait', false);
    if (fr) { fb.classList.remove('hidden'); fb.textContent = fr[0]; fb.disabled = fr[1]; }
    else fb.classList.add('hidden');
  };
  $('#pcd-av').dataset.ph = '';
  if (old) fill(old);
  else showCardStats(s || (wait ? { wait: true } : null), note);
  if (wait && !old) { fb.classList.remove('hidden'); fb.classList.add('wait'); fb.disabled = true; }
  renderThrows(i);
  overlay('pcard', true);
  if (wait) {
    try {
      const r = await cloud.playerCard(uid);
      if (!cardSeat || cardSeat.i !== i) return;
      if (!r || !r.ok) { fb.classList.add('hidden'); fb.classList.remove('wait'); if (!old) showCardStats(null, 'এই খেলোয়াড়ের হিসাব পাওয়া গেল না।'); return; }
      cardCache(uid, r);
      fill(r);
    } catch { if (cardSeat && cardSeat.i === i && !old) { fb.classList.add('hidden'); fb.classList.remove('wait'); showCardStats(null, 'এখন হিসাব আনা যাচ্ছে না, ইন্টারনেট দেখো।'); } }
  }
}
// v69: the numbers last seen on a player's card, so opening it again shows them at once
const CARD_CACHE = new Map();
function cardCache(uid, r) {
  if (!uid) return null;
  if (r) { CARD_CACHE.set(uid, { r, at: Date.now() }); if (CARD_CACHE.size > 60) CARD_CACHE.delete(CARD_CACHE.keys().next().value); return r; }
  const c = CARD_CACHE.get(uid);
  return c && Date.now() - c.at < 10 * 60e3 ? c.r : null;
}
let throwTab = 0;
function renderThrows(i) {
  const box = $('#pcd-throws'), st = stateOf();
  const allowed = !C.on() || (cloud.cfg('throws_enabled', true) !== false && cloud.cfg('throws_enabled', true) !== 'false');
  const show = allowed && !watching() && st && st.phase !== 'over' && throwFromSeat() !== i && !(S.kind !== 'local' && mySeats().includes(i));
  box.classList.toggle('hidden', !show);
  if (!show) return;
  const tabs = box.querySelector('.pt-tabs'), row = box.querySelector('.pt-row');
  tabs.innerHTML = THROW_GROUPS.map(([t], k) => `<button class="pt-tab${k === throwTab ? ' on' : ''}" role="tab" aria-selected="${k === throwTab}" data-t="${k}"><i>${THROW_GROUPS[k][2] || ''}</i>${t}</button>`).join('');
  if (throwTab >= THROW_GROUPS.length) throwTab = 0;
  const pack = THROW_GROUPS[throwTab][3], locked = !!pack && !(C.on() && owns(pack));   // v42: a pack's throws are for its owners
  row.innerHTML = THROW_GROUPS[throwTab][1].map(([k, label], n) => `<button data-item="${k}" aria-label="${label}" style="--k:${n}"${locked ? ' class="locked"' : ''}>${throwIcon(k)}<span>${label}</span></button>`).join('');
  row.classList.toggle('locked', locked);
  tabs.querySelectorAll('button').forEach(b => b.onclick = () => { throwTab = +b.dataset.t; sfx.click(); renderThrows(i); });
  const wait = () => {
    const left = Math.ceil((throwReady - Date.now()) / 1000);
    box.classList.toggle('cool', left > 0);
    row.dataset.wait = left > 0 ? `আবার ছুড়তে ${bn(left)} সেকেন্ড` : '';
    row.querySelectorAll('button').forEach(b => b.disabled = left > 0);
    if (left > 0 && !box.classList.contains('hidden')) setTimeout(wait, 400);
  };
  if (locked) {
    row.dataset.wait = czOn() ? '🔒 সাজঘর থেকে উৎসবের প্যাক কিনলে ছুড়তে পারবে' : '🔒 অনলাইন একাউন্টে ঢুকে সাজঘর থেকে প্যাকটা নাও';
    box.classList.remove('cool');
    row.querySelectorAll('button').forEach(b => b.onclick = () => { if (!czOn()) return; sfx.click(); cardSeat = null; overlay('pcard', false); openCloset({ tab: 'throws' }); });
    return;
  }
  row.classList.remove('locked');
  wait();
  row.querySelectorAll('button').forEach(b => b.onclick = () => {
    if (!sendThrow(i, b.dataset.item)) return wait();
    sfx.click();
    cardSeat = null; overlay('pcard', false);
  });
}
function showCardStats(s, note) {
  if (s && s.wait) {   // v69: the same rows with dashes while the numbers come
    $('#pcd-lv').classList.add('hidden');
    $('#pcd-stats').innerHTML = [['খেলা'], ['জয়'], ['হার']].map(([l]) => `<span class="wait"><b>–</b><small>${l}</small></span>`).join('');
    $('#pcd-stats').classList.remove('hidden'); $('.pcd-ring').classList.remove('hidden'); $('.pc-sumrow').classList.remove('hidden');
    $('#pcd-pct').textContent = '–'; $('#pcd-arc').style.strokeDasharray = '0 97.4';
    $('#pcd-note').textContent = note || '';
    return;
  }
  const lv = s ? levelOf({ xp: s.xp || 0 }).level : null;
  $('#pcd-lv').textContent = lv ? bn(lv) : '';
  $('#pcd-lv').classList.toggle('hidden', !lv);
  const played = s ? +s.played || 0 : 0, won = s ? +s.won || 0 : 0, lost = Math.max(0, played - won), pct = played ? Math.round(won * 100 / played) : 0;
  $('#pcd-stats').innerHTML = s ? [[bn(played), 'খেলা'], [bn(won), 'জয়'], [bn(lost), 'হার']].map(([v, l]) => `<span><b>${v}</b><small>${l}</small></span>`).join('') : '';
  $('#pcd-stats').classList.toggle('hidden', !s);
  $('.pcd-ring').classList.toggle('hidden', !s);
  $('.pc-sumrow').classList.toggle('hidden', !s);
  $('#pcd-pct').textContent = bn(pct) + '%';
  $('#pcd-arc').style.strokeDasharray = `${(pct / 100 * 97.4).toFixed(1)} 97.4`;
  $('#pcd-note').textContent = note || (s && !played ? 'এখনো কোনো খেলা শেষ করেনি।' : '');
}
// v41: tapping a friend in the friends list opens the same card as in a game
async function openFriendCard(f) {
  if (!f || !C.on()) return;
  const back = { pick: chalPicking };
  cardSeat = { i: -1, uid: f.id, friend: f, back };
  overlay('friends', false);
  const sheet = $('#ov-pcard .pcard-sheet');
  sheet.style.setProperty('--pc', '#8b5cf6');
  setAv($('#pcd-av'), f.avatar, f.photo);
  photoReport(f.id, f.photo);
  setFrame($('#pcd-av'), f.frame);
  $('#pcd-name').textContent = f.name || 'বন্ধু';
  $('#pcd-gift').classList.toggle('hidden', !(f.status === 'accepted' && czOn() && cloud.cfg('gifts_enabled', true) !== false));
  const seen = f.online ? '🟢 অনলাইনে আছে' : f.last_seen ? timeAgo(f.last_seen) + ' দেখা গেছে' : '';
  $('#pcd-cc').textContent = seen;
  $('#pcd-throws').classList.add('hidden');
  const fb = $('#pcd-friend');
  const canChal = f.status === 'accepted' && f.online && !(S && S.code);
  fb.classList.toggle('hidden', f.status !== 'accepted');
  fb.textContent = canChal ? '⚔️ চ্যালেঞ্জ করো' : '✓ তোমার বন্ধু';
  fb.disabled = !canChal;
  const fill = r => {
    const cc = r.country ? `${ccFlag(r.country)} ${countryName(r.country, LANG())}` : '';
    $('#pcd-cc').textContent = [cc, seen].filter(Boolean).join(' · ');
    showCardStats({ played: r.played, won: r.won, xp: r.xp }, r.code ? `বন্ধুর কোড ${r.code}` : '');
    if (r.frame) setFrame($('#pcd-av'), r.frame);
  };
  const old = cardCache(f.id);   // v69: opens at full size, numbers fill in place
  if (old) fill(old); else showCardStats({ wait: true }, ' ');
  overlay('pcard', true);
  try {
    const r = await cloud.playerCard(f.id);
    if (!cardSeat || cardSeat.uid !== f.id) return;
    if (!r || !r.ok) { if (!old) showCardStats(null, 'এই বন্ধুর হিসাব পাওয়া গেল না।'); return; }
    cardCache(f.id, r); fill(r);
  } catch { if (cardSeat && cardSeat.uid === f.id && !old) showCardStats(null, 'এখন হিসাব আনা যাচ্ছে না, ইন্টারনেট দেখো।'); }
}
function closeCard() {
  const back = cardSeat && cardSeat.back;
  cardSeat = null; overlay('pcard', false);
  if (back) openFriends(null, back.pick);   // a friend's card goes back to the list it came from
}
async function cardFriend() {
  if (cardSeat && cardSeat.friend) {   // v41: from the friends list the button challenges an online friend
    const f = cardSeat.friend; cardSeat = null; overlay('pcard', false); openChallenge(f); return;
  }
  if (!cardSeat || !cardSeat.uid) return;
  const fb = $('#pcd-friend');
  fb.disabled = true;
  try {
    const r = await cloud.friendById(cardSeat.uid);
    const why = { not_found: 'খেলোয়াড়কে পাওয়া গেল না', self: 'এটা তুমি নিজে', already: 'আগে থেকেই বন্ধু', pending: 'অনুরোধ আগেই পাঠানো আছে', limit: 'এখন অনেক অনুরোধ পাঠিয়েছ, একটু পরে চেষ্টা করো' };
    if (r.ok) { sfx.coin(); fb.textContent = r.accepted ? '✓ তোমার বন্ধু' : 'অনুরোধ পাঠানো হয়েছে'; netbar(r.accepted ? `${r.name} এখন তোমার বন্ধু` : `${r.name}-কে বন্ধুত্বের অনুরোধ পাঠানো হয়েছে`, true, 3000); }
    else { fb.textContent = why[r.reason] || 'হলো না'; fb.disabled = r.reason === 'already' || r.reason === 'pending'; if (!fb.disabled) fb.disabled = false; }
  } catch (e) { fb.disabled = false; message(cloudErr(e)); }
}

function closeProfile() { myName(); renderProfile(); overlay('profile', false); if (C.on()) cloud.saveProfile({ name: PROFILE.name, avatar: PROFILE.avatar }).catch(() => {}); }

// ---------- settings ----------
function renderSettings() {
  renderLang();
  $('#btn-ad-privacy').classList.toggle('hidden', !(ads.started && ads.privacyNeeded));   // v45: Google's consent choices, where the law needs them
  $('#set-notif-row').classList.toggle('hidden', !pushCan());   // v50: notifications on/off, only in an app that can get them
  $('#tog-notif').classList.toggle('on', push.on && !notifOff());
  $('#set-push-row').classList.toggle('hidden', !(push.on && C.on() && !notifOff()));   // v49: only in the app, once notifications are allowed
  $('#tog-push').classList.toggle('on', !(cloud.profile && cloud.profile.push_offers === false));
  $('#vol-music').value = settings.musicVol; $('#vol-sfx').value = settings.sfxVol; $('#vol-voice').value = settings.voiceVol;
  document.querySelectorAll('#ov-settings input[type=range]').forEach(r => r.style.setProperty('--p', r.value * 100 + '%'));
  $('#tog-music').classList.toggle('on', settings.musicOn); $('#tog-sfx').classList.toggle('on', settings.sfxOn);
  $('#tog-gmusic').classList.toggle('on', settings.gameMusic);
  $('#tog-aivoice').classList.toggle('on', settings.aiVoice);
  $('#tog-funvoice').classList.toggle('on', settings.funVoice !== false);
  $$('#seg-ai-level button').forEach(b => b.classList.toggle('on', +b.dataset.l === aiLevel()));
  $('#aivoice-note').hidden = !settings.aiVoice || settings.funVoice !== false || canSpeak();   // v64: the recorded voices need no phone voice
}
function renderLang() {
  $('#sel-lang').value = getLang();
}
function wireSettings() {
  // v50: a dropdown, so more languages fit
  $('#sel-lang').innerHTML = Object.entries(LANGS).map(([k, l]) => `<option value="${k}">${l.name}</option>`).join('');
  $('#sel-lang').onchange = async () => {
    sfx.click();
    const l = $('#sel-lang').value;
    if (C.on()) cloud.setCountry(null, l);
    await setLang(l);
    setVoiceLang(getLang()); FV.setFunLang(getLang());
    renderLang();
  };
  $('#btn-settings').onclick = () => { sfx.unlock(); renderSettings(); overlay('settings', true); };
  $('#btn-snd').onclick = () => { sfx.unlock(); renderSound(); overlay('sound', true); };
  $('#snd-x').onclick = () => overlay('sound', false);
  $('#ov-sound').onclick = e => { if (e.target.id === 'ov-sound') overlay('sound', false); };
  $('#snd-sfx').onclick = () => { setSetting('sfxOn', !settings.sfxOn); renderSound(); sfx.click(); };
  $('#snd-gmusic').onclick = () => { audioCtx(); const on = !(settings.gameMusic && settings.musicOn); setSetting('gameMusic', on); if (on && !settings.musicOn) setSetting('musicOn', true); renderSound(); playMusic(); };
  // v60: the recorded fun lines, on by default; turning them on plays one so you hear what it is
  const funToggle = after => { setSetting('funVoice', settings.funVoice === false); after(); if (settings.funVoice) { FV.setFunLang(getLang()); FV.say('start', { cool: 0, late: 3000 }); } else FV.stop(); };
  $('#snd-fun').onclick = () => funToggle(renderSound);
  $('#tog-funvoice').onclick = () => funToggle(renderSettings);
  $('#snd-ai').onclick = () => { setSetting('aiVoice', !settings.aiVoice); renderSound(); if (settings.aiVoice) speak(tr('আমি তৈরি!'), { volume: settings.sfxVol }); };
  $('#snd-mic').onclick = async () => { await toggleMic(); renderSound(); };
  $('#snd-spk').onclick = () => { toggleSpk(); renderSound(); };
  $('#btn-settings2').onclick = () => { overlay('menu', false); renderSettings(); overlay('settings', true); };
  $('#btn-close-settings').onclick = () => overlay('settings', false);
  $('#ov-settings').onclick = e => { if (e.target.id === 'ov-settings') overlay('settings', false); };
  $('#tog-music').onclick = () => { audioCtx(); setSetting('musicOn', !settings.musicOn); renderSettings(); };
  $('#tog-sfx').onclick = () => { setSetting('sfxOn', !settings.sfxOn); renderSettings(); sfx.click(); };
  $('#tog-aivoice').onclick = () => { setSetting('aiVoice', !settings.aiVoice); renderSettings(); if (settings.aiVoice) speak(tr('আমি তৈরি!'), { volume: settings.sfxVol }); };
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
    if (!net || !net.peer || !window.RTCPeerConnection || !voiceAllowed()) return;
    V = kind === 'host' ? new VoiceHost(net.peer, voiceUI) : new VoiceClient(net.peer, PEER_PREFIX + code, PID, voiceUI);
    V.setVolume(settings.voiceVol);
    clearInterval(talkTimer); talkTimer = setInterval(talkTick, 180);
  } catch (e) { V = null; }
  voiceUI();
}
// v33: the ring on the picture of whoever is talking
let talkSeats = [], talkTimer = 0;
function showTalking() {
  const st = stateOf();
  const mine = V && V.selfTalking && V.selfTalking() ? mySeats() : [];
  const on = new Set([...talkSeats, ...mine]);
  $$('.pbar').forEach(b => b.classList.toggle('talk', b.dataset.seat != null && on.has(+b.dataset.seat) && !!st));
  $$('#lobby-seats .seat').forEach((el, i) => el.classList.toggle('talk', on.has(i)));
}
function talkTick() {
  if (!V) return;
  if (S && S.kind === 'host' && V.talking) {
    const pids = V.talking(), lb = S.host.seats;
    S.host.setTalking(lb.map((s, i) => (s.pid && (pids.includes(s.pid) || (s.pid === PID && pids.includes('self')))) ? i : -1).filter(i => i >= 0));
  }
  showTalking();
}
function voiceAllowed() { return !C.on() || (cloud.cfg('voice_enabled', true) !== false && cloud.cfg('voice_enabled', true) !== 'false'); }
function voiceStop() { clearInterval(talkTimer); talkSeats = []; if (V) { try { V.destroy(); } catch {} V = null; } voiceUI(); showTalking(); }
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
// v33: one quick sheet in the game for every sound and the voice chat
function renderSound() {
  $('#snd-sfx .tog').classList.toggle('on', settings.sfxOn);
  $('#snd-gmusic .tog').classList.toggle('on', settings.gameMusic && settings.musicOn);
  $('#snd-ai .tog').classList.toggle('on', settings.aiVoice);
  $('#snd-fun .tog').classList.toggle('on', settings.funVoice !== false);
  $('#snd-voice').classList.toggle('hidden', !V);
  $('#snd-novoice').classList.toggle('hidden', !!V);
  if (V) { $('#snd-mic .tog').classList.toggle('on', V.micOn); $('#snd-spk .tog').classList.toggle('on', V.speaker); }
  $('#btn-snd').classList.toggle('off', !settings.sfxOn);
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

// v77: is Play Games built into this app (its project id set), checked once when the app starts
let pgOn = false;
async function playGamesCheck() { if (!isNativeApp() || !providers.playgames.available()) return; const r = await providers.playgames.status(); pgOn = !!(r && r.configured); }

// ---------- online account: coins, daily bonus, friends, notifications, shop ----------
// Everything here stays hidden until src/config.js has the Supabase keys.
const C = {
  on() { return cloud.ready && !cloud.banned; },
  coinAnim(el) { if (!el) return; el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump'); },
};
function cloudProfile(p) {
  if (!p) return;
  // the country follows the account: take the server's, or send ours if the server has none
  if (p.country && p.country !== PROFILE.country) { PROFILE.country = p.country; renderCountry(); }
  else if (!p.country && PROFILE.country && !cloudProfile.sent) { cloudProfile.sent = true; cloud.setCountry(PROFILE.country); }
  // v57: the server keeps this phone's language, so pushes from the admin come in it
  if (p.lang !== getLang() && !cloudProfile.langSent) { cloudProfile.langSent = true; cloud.setCountry(null, getLang()); }
  const before = PROFILE.coins;
  PROFILE.coins = p.coins; PROFILE.xp = Math.max(PROFILE.xp || 0, p.xp || 0);
  if (Array.isArray(p.inv)) PROFILE.inv = p.inv;
  if (p.equip && typeof p.equip === 'object') PROFILE.equip = p.equip;
  saveProfile(PROFILE);
  refreshHome();
  if (before !== p.coins) C.coinAnim($('#pc-coins'));
  $('#qb-daily .dot').classList.toggle('hidden', !p.daily_ready);
  $('#my-code').textContent = p.code || '------';
}
function cloudUI() {
  const on = C.on();
  $('#qbar').classList.toggle('hidden', !on);
  $$('#scr-home .cloud-only, #scr-online .cloud-only').forEach(e => e.classList.toggle('hidden', !on));
  renderLiveCount();
  $('#btn-invite').classList.toggle('hidden', !on || !(S && S.code));
  renderEvent();
}
// v37: real players online now, on the online tile (shown only when there are a few)
function renderLiveCount() {
  const el = $('#live-online'); if (!el) return;
  const n = C.on() && cloud.live ? +cloud.live.online_now || 0 : 0;
  el.textContent = n >= 3 ? `অনলাইনে ${bn(n)} জন` : C.on() ? 'ম্যাচ, রুম বা চ্যালেঞ্জ' : 'অটো ম্যাচ বা রুম কোড';
}
function renderEvent() {
  const ev = C.on() && cloud.event();
  const el = $('#event-strip');
  el.classList.toggle('hidden', !ev);
  if (!ev) return;
  const parts = [];
  if (+ev.coin_multiplier > 1) parts.push(`খেলায় ${bn(ev.coin_multiplier)}× কয়েন`);
  if (+ev.daily_bonus_extra > 0) parts.push(`ডেইলি বোনাসে +${bn(ev.daily_bonus_extra)}`);
  el.innerHTML = `<span class="ev-em">${esc(ev.emoji || '🎉')}</span><span class="ev-tx"><b>${esc(aT(ev, 'title'))}</b><small>${esc([aT(ev, 'body'), parts.join(', ')].filter(Boolean).join(' · '))}</small></span>`;
}
function notesBadge() {
  const n = cloud.unread();
  const b = $('#notes-badge');
  b.textContent = n > 9 ? '৯+' : bn(n);
  b.classList.toggle('hidden', !n);
}
function timeAgo(t) {
  const s = Math.max(0, (Date.now() - new Date(t).getTime()) / 1000);
  if (s < 60) return 'এইমাত্র';
  if (s < 3600) return bn(Math.floor(s / 60)) + ' মিনিট আগে';
  if (s < 86400) return bn(Math.floor(s / 3600)) + ' ঘণ্টা আগে';
  return bn(Math.floor(s / 86400)) + ' দিন আগে';
}
function openNotes() {
  const list = $('#note-list');
  list.innerHTML = cloud.notes.length ? cloud.notes.map(n => `<li class="nk-${esc(n.kind)}">
      <b>${esc(aT(n, 'title'))}</b>${n.body ? `<span>${esc(aT(n, 'body'))}</span>` : ''}<small>${timeAgo(n.created_at)}</small>
      ${n.kind === 'invite' && n.data && n.data.room ? `<button data-room="${esc(n.data.room)}">যোগ দাও</button>` : ''}
    </li>`).join('') : '<li class="empty">এখনো কোনো খবর নেই</li>';
  list.querySelectorAll('button[data-room]').forEach(b => b.onclick = () => { overlay('notes', false); joinInvite(b.dataset.room); });
  cloud.markSeen(); notesBadge();
  overlay('notes', true);
}
function joinInvite(room) {
  if (S && S.code === room) return;
  if (S) quitGame();
  myName(); startClient(room);
}
let inviteT = null;
function showInvite(n) {
  const el = $('#invite-pop'), ch = !!(n.data && n.data.challenge);
  el.classList.toggle('chal', ch);
  el.innerHTML = `<span class="ip-av">${esc((n.data && n.data.avatar) || '🎲')}</span><span class="ip-tx"><b>${ch ? '⚔️ ' : ''}${esc(aT(n, 'title'))}</b><small>${esc(aT(n, 'body'))}</small></span>
    <button class="ip-go">${ch ? 'খেলো' : 'যোগ দাও'}</button><button class="ip-x" aria-label="${ch ? 'না' : 'বন্ধ'}">${ch ? 'না' : '✕'}</button>`;
  el.classList.remove('hidden');
  sfx.coin();
  el.querySelector('.ip-go').onclick = () => { el.classList.add('hidden'); if (ch) answerChallenge(n, true); else joinInvite(n.data.room); };
  el.querySelector('.ip-x').onclick = () => { el.classList.add('hidden'); if (ch) answerChallenge(n, false); };
  clearTimeout(inviteT); inviteT = setTimeout(() => el.classList.add('hidden'), 20000);
}
function onNote(n) {
  notesBadge();
  if (n.data && n.data.declined && CHAL && n.data.room === CHAL.code) {   // v39: the friend said no to our challenge
    const nm = CHAL.name; CHAL = null;
    if (S && S.kind === 'host' && !stateOf()) { endSession(); store.del('room'); }
    message(`${nm} এখন খেলবে না। পরে আবার চ্যালেঞ্জ করো।`, goHome);
    return;
  }
  if (n.kind === 'invite' && n.data && n.data.room) { if (!(S && S.code === n.data.room)) showInvite(n); return; }
  if (n.data && n.data.gift) { cloud.heartbeat(); if (!inPlay()) { showGift(n); return; } }   // v42: a friend sent a gift
  netbar(`🔔 ${aT(n, 'title')}${n.body ? ': ' + aT(n, 'body') : ''}`, true, 4500);
}
async function claimDaily() {
  if (!C.on()) return;
  const b = $('#qb-daily'); b.disabled = true;
  try {
    const r = await cloud.claimDaily();
    if (r.ok) { sfx.coin(); confetti(); message(`🎁 ডেইলি বোনাস: +${bn(r.reward)} কয়েন!\nটানা ${bn(r.streak)} দিন। কাল আবার এলে আরও বেশি পাবে।`); }
    else message('আজকের বোনাস নেওয়া হয়ে গেছে। কাল আবার এসো।');
  } catch (e) { message(cloudErr(e)); }
  b.disabled = false;
}
function cloudErr(e) {
  if (cloud.banned) return 'তোমার অনলাইন একাউন্ট বন্ধ করা হয়েছে।';
  return 'সার্ভারে পৌঁছানো গেল না। ইন্টারনেট চেক করে আবার চেষ্টা করো।';
}

// ---------- v42: the dress-up room (সাজঘর) and gifts to friends ----------
// Coins buy looks only: a dice skin, a token badge, a profile frame or a throw pack. A player
// buys one for themselves or as a gift for a friend; the server takes the coins and gives the
// item in one step. Coins never go from one player to another, and items never turn back into coins.
let CZ = { tab: 'dice', list: null, friend: null, pick: null, note: 0, back: null, busy: false };
const GIFT_NOTES = ['শুভ কামনা!', 'তুমি সেরা!', 'চলো খেলি!', 'জন্মদিনের শুভেচ্ছা!', 'ধন্যবাদ বন্ধু!'];
const czOn = () => C.on() && cloud.cfg('cosmetics_enabled', true) !== false && cloud.cfg('cosmetics_enabled', true) !== 'false';
function myEquip() { return PROFILE.equip && typeof PROFILE.equip === 'object' ? PROFILE.equip : {}; }
function owns(id) { return Array.isArray(PROFILE.inv) && PROFILE.inv.includes(id); }
function mySk() { if (!C.on()) return null; const e = myEquip(); return cleanSkins({ d: e.dice, t: e.token, f: e.frame }); }
const KIND_OF = id => id.startsWith('dice_') ? 'dice' : id.startsWith('tok_') ? 'token' : id.startsWith('fr_') ? 'frame' : 'throws';

async function openCloset(opt = {}) {
  if (!czOn()) { message(C.on() ? 'সাজঘর এখন বন্ধ আছে।' : 'সাজঘর ব্যবহার করতে অনলাইন একাউন্টে ঢোকো।'); return; }
  const f = opt.friend || null;
  // v69: the shelf from last time shows at once; the fresh one replaces it only if it changed
  const czKey = (cloud.uid || '') + '|' + (f ? f.id : '');
  const czOld = CZ_LAST && CZ_LAST.key === czKey ? CZ_LAST.list : null;
  CZ = { tab: opt.tab || 'dice', list: czOld, friend: f, pick: null, note: 0, back: opt.back || null, busy: false };
  $('#cz-title').textContent = f ? `${f.name || 'বন্ধু'}-কে উপহার` : 'সাজঘর';
  $('#cz-sub').textContent = f ? 'তোমার কয়েনে কেনা জিনিস সোজা বন্ধুর কাছে যাবে' : 'ছক্কা, ঘুটি আর ফ্রেম দিয়ে নিজেকে সাজাও';
  const to = $('#cz-to');
  to.classList.toggle('hidden', !f);
  if (f) { setAv(to, f.avatar, f.photo); setFrame(to, f.frame); }
  $('#cz-bal').textContent = bn((PROFILE.coins || 0).toLocaleString('en-US'));
  $('#ov-closet .closet-sheet').classList.toggle('gift-mode', !!f);
  overlay('closet', true);
  renderCloset();
  try {
    const r = await cloud.cosmetics(f && f.id);
    if (!$('#ov-closet').classList.contains('hidden') && CZ.friend === f) {
      if (Array.isArray(r.mine)) cloud.setLooks(r.mine, null);
      CZ_LAST = { key: czKey, list: r };
      if (czOld && JSON.stringify(r) === JSON.stringify(czOld)) return;
      CZ.list = r;
    }
  } catch (e) { if (czOld) return; CZ.list = { err: cloudErr(e) }; }
  renderCloset();
}
let CZ_LAST = null;
function renderCloset() {
  const L = CZ.list, f = CZ.friend;
  $('#cz-tabs').innerHTML = KIND_TABS.map(([k, ic, t]) => `<button role="tab" class="${k === CZ.tab ? 'on' : ''}" data-k="${k}" aria-selected="${k === CZ.tab}"><i>${ic}</i>${t}</button>`).join('');
  $$('#cz-tabs button').forEach(b => b.onclick = () => { sfx.click(); CZ.tab = b.dataset.k; CZ.pick = null; renderCloset(); });
  const grid = $('#cz-grid');
  $('#cz-send').classList.add('hidden');
  if (!L) { grid.innerHTML = '<p class="cz-empty">লোড হচ্ছে…</p>'; return; }
  if (L.err) { grid.innerHTML = `<p class="cz-empty">${esc(L.err)}</p>`; return; }
  if (f && (L.friend == null || L.gifts === false)) { grid.innerHTML = `<p class="cz-empty">${L.gifts === false ? 'উপহার পাঠানো এখন বন্ধ আছে।' : 'শুধু বন্ধুকে উপহার দেওয়া যায়।'}</p>`; return; }
  const items = (L.items || []).filter(x => x.kind === CZ.tab);
  const eq = myEquip(), theirs = f ? L.friend || [] : [];
  grid.innerHTML = items.map(x => {
    const mine = owns(x.id), has = f ? theirs.includes(x.id) : mine, on = !f && eq[x.kind] === x.id;
    const tag = f ? (has ? '<em class="have">বন্ধুর আছে</em>' : `<em class="price"><span class="coin"></span>${bn(x.price)}</em>`)
      : on ? '<em class="worn">✓ লাগানো</em>' : has ? `<em class="own">${x.kind === 'throws' ? '✓ তোমার' : 'লাগাও'}</em>` : `<em class="price"><span class="coin"></span>${bn(x.price)}</em>`;
    return `<button class="cz-it${has ? ' has' : ''}${on ? ' on' : ''}${CZ.pick === x.id ? ' sel' : ''}" data-id="${esc(x.id)}" ${f && has ? 'disabled' : ''}>
      <span class="cz-pv">${preview(x.id, PROFILE.avatar)}</span><b>${esc(x.name)}</b>${tag}</button>`;
  }).join('') || '<p class="cz-empty">এখানে এখন কিছু নেই।</p>';
  $$('#cz-grid .cz-it').forEach(b => b.onclick = () => czTap(b.dataset.id));
  if (CZ.pick) czShowSend();
}
async function czTap(id) {
  sfx.click();
  const x = (CZ.list.items || []).find(i => i.id === id);
  if (!x) return;
  if (!CZ.friend && owns(id)) {   // my own thing: put it on, or take it off
    if (x.kind === 'throws') { toast('খেলায় খেলোয়াড়ের ছবিতে চাপ দিয়ে ছুড়তে পারবে'); return; }
    const off = myEquip()[x.kind] === id;
    try {
      const r = await cloud.equip(x.kind, off ? null : id);
      if (r && r.ok) { cloud.setLooks(null, r.equip); toast(off ? 'খুলে রাখা হলো' : '✓ লাগানো হলো'); }
    } catch (e) { message(cloudErr(e)); }
    renderCloset();
    return;
  }
  CZ.pick = CZ.pick === id ? null : id;
  renderCloset();
}
function czShowSend() {
  const x = (CZ.list.items || []).find(i => i.id === CZ.pick);
  if (!x) return;
  const f = CZ.friend, box = $('#cz-send');
  box.classList.remove('hidden');
  $('#cz-pv').innerHTML = preview(x.id, f ? f.avatar || '🙂' : PROFILE.avatar);
  $('#cz-pname').textContent = x.name;
  const short = (PROFILE.coins || 0) < x.price;
  $('#cz-pprice').innerHTML = `<span class="coin"></span>${bn(x.price)} কয়েন${short ? ` · <i class="short">আরও ${bn(x.price - (PROFILE.coins || 0))} লাগবে</i>` : ''}`;
  const notes = $('#cz-notes');
  notes.classList.toggle('hidden', !f);
  notes.innerHTML = f ? GIFT_NOTES.map((t, k) => `<button class="${k === CZ.note ? 'on' : ''}" data-n="${k}">${t}</button>`).join('') : '';
  notes.querySelectorAll('button').forEach(b => b.onclick = () => { sfx.click(); CZ.note = +b.dataset.n; czShowSend(); });
  const go = $('#cz-go');
  go.textContent = short ? '🪙 কয়েন কেনো' : f ? `🎁 ${f.name || 'বন্ধু'}-কে পাঠাও` : 'কিনে লাগাও';
  go.disabled = CZ.busy;
  go.onclick = () => short ? (overlay('closet', false), openShop()) : czBuy(x);
  box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
async function czBuy(x) {
  if (CZ.busy) return;
  const f = CZ.friend, go = $('#cz-go');
  CZ.busy = true; go.disabled = true;
  try {
    const r = await cloud.buyItem(x.id, f && f.id, f ? GIFT_NOTES[CZ.note] : null);
    if (r && r.ok) {
      cloud.setCoins(r.coins);
      $('#cz-bal').textContent = bn((r.coins || 0).toLocaleString('en-US'));
      sfx.coin(); confetti();
      if (f) {
        CZ.list.friend = [...(CZ.list.friend || []), x.id];
        netbar(`🎁 ${f.name || 'বন্ধু'}-কে ${x.name} পাঠানো হয়েছে`, true, 3500);
      } else {
        cloud.setLooks([...(PROFILE.inv || []), x.id], null);
        if (x.kind !== 'throws') { const e = await cloud.equip(x.kind, x.id).catch(() => null); if (e && e.ok) cloud.setLooks(null, e.equip); }
        toast(x.kind === 'throws' ? '✓ প্যাক তোমার! খেলায় ছুড়ে দেখো' : '✓ কেনা হলো, লাগানো হয়েছে');
      }
      CZ.pick = null;
    } else {
      const why = { owned: f ? 'এটা বন্ধুর আগে থেকেই আছে' : 'এটা আগে থেকেই তোমার আছে', coins: `কয়েন কম আছে, আরও ${bn((r && r.need) || 0)} লাগবে`,
        not_friend: 'শুধু বন্ধুকে উপহার দেওয়া যায়', self: 'নিজেকে উপহার দেওয়া যায় না', limit: 'আজ অনেক উপহার পাঠিয়েছ, কাল আবার পাঠাতে পারবে',
        off: 'সাজঘর এখন বন্ধ আছে', gifts_off: 'উপহার পাঠানো এখন বন্ধ আছে', no_item: 'এই জিনিসটা এখন পাওয়া যাচ্ছে না' };
      message(why[r && r.reason] || 'হলো না, আবার চেষ্টা করো।');
    }
  } catch (e) { message(cloudErr(e)); }
  CZ.busy = false;
  renderCloset();
}
function closeCloset() {
  const back = CZ.back;
  overlay('closet', false);
  CZ.friend = null;
  if (back) back();
}

// a friend's gift arrives: the box opens and shows what's inside
let giftShown = null;
function showGift(n) {
  const d = n.data || {}, id = String(d.gift || '');
  if (!/^[a-z0-9_]{2,24}$/.test(id) || giftShown === n.id) return;
  giftShown = n.id;
  const kind = KIND_OF(id);
  $('#gf-item').innerHTML = preview(id, PROFILE.avatar);
  $('#gf-title').textContent = `${d.name || 'বন্ধু'} তোমাকে উপহার দিয়েছে!`;
  $('#gf-name').textContent = d.item_name || '';
  const note = $('#gf-note');
  note.textContent = d.note ? `“${d.note}”` : '';
  note.classList.toggle('hidden', !d.note);
  const wear = $('#gf-wear');
  wear.textContent = kind === 'throws' ? 'দারুণ!' : 'এখনই লাগাও';
  wear.onclick = async () => {
    overlay('gift', false);
    if (kind === 'throws') return;
    try { const r = await cloud.equip(kind, id); if (r && r.ok) { cloud.setLooks(null, r.equip); toast('✓ লাগানো হলো'); } } catch (e) { message(cloudErr(e)); }
  };
  $('#gf-later').onclick = () => overlay('gift', false);
  const box = $('#gf-box');
  box.classList.remove('open'); void box.offsetWidth;
  overlay('gift', true);
  sfx.coin();
  setTimeout(() => { box.classList.add('open'); confetti(); }, 650);
}

// ---------- v43: chat in online games: everyone at the table, or one player alone ----------
// Messages go through the host, which cleans them (no swear words, numbers or links) and passes a
// private one only to the two players. Anyone can silence a player, and report them if signed in.
let CHAT = { code: null, msgs: [], tab: -1, unread: {}, last: 0, warned: false, flag: null, queue: [], sent: [] };
// Google Play asks every app with player chat to have its rules accepted first; this can't be skipped
const chatTermsOk = () => !!store.get('chat_terms') || !!(cloud.profile && cloud.profile.chat_terms);
const chatCfgOn = () => !(C.on() || cloud.enabled) || (cloud.cfg('chat_enabled', true) !== false && cloud.cfg('chat_enabled', true) !== 'false');
const chatFree = () => cloud.cfg('chat_free_text', true) !== false && cloud.cfg('chat_free_text', true) !== 'false';
const chatBlocked = () => !!(cloud.profile && cloud.profile.chat_off);
function chatHere() { return !!S && (S.kind === 'host' || S.kind === 'client') && chatCfgOn(); }
function chatKey(seat) { return seat ? seat.uid || seat.pid || '' : ''; }
function mutedSet() { return new Set(store.get('muted') || []); }
function isMuted(seat) { const k = chatKey(seat); return !!k && mutedSet().has(k); }
function setMuted(seat, on) {
  const k = chatKey(seat); if (!k) return;
  const m = mutedSet(); if (on) m.add(k); else m.delete(k);
  store.set('muted', [...m].slice(-200));
}
function chatReset() { if (!S || CHAT.code !== S.code) { clearTimeout(CHAT.qt); CHAT = { code: S && S.code, msgs: [], tab: -1, unread: {}, last: 0, warned: false, flag: null, queue: [], sent: [] }; } }
function chatBadge() {
  const n = Object.values(CHAT.unread).reduce((a, b) => a + b, 0), b = $('#btn-chat');
  if (!b) return;
  b.classList.toggle('hidden', !chatHere());
  b.dataset.n = n ? (n > 9 ? '৯+' : bn(n)) : '';
}
function chatSeatName(i) { const lb = lobbyOf(), s = lb && lb.seats[i]; return (s && s.name) || 'খেলোয়াড়'; }
function chatMine() { const ms = mySeats(); return ms.length ? ms[0] : -1; }
// a message arrives (from the host, or from me through the host)
function onChat(m) {
  chatReset();
  const lb = lobbyOf(), seat = lb && lb.seats[m.from];
  if (!seat) return;
  const me = chatMine(), mine = m.from === me;
  if (!mine && isMuted(seat)) return;
  const tab = m.to < 0 ? -1 : mine ? m.to : m.from;
  CHAT.msgs.push({ ...m, tab, mine, at: Date.now() });
  if (CHAT.msgs.length > 120) CHAT.msgs.shift();
  const open = !$('#ov-chat').classList.contains('hidden');
  if (open && CHAT.tab === tab) renderChat(); else if (!mine) { CHAT.unread[tab] = (CHAT.unread[tab] || 0) + 1; if (open) renderChatTabs(); }
  if (!mine) {
    sfx.emoji();
    game.emoji({ seat: m.from, e: (m.to >= 0 ? '🔒 ' : '') + m.text, raw: !QUICK.includes(m.text) });   // the speech bubble by their picture
  }
  chatBadge();
}
// v57: the chat sheet covers most of a phone's screen. On my turn it gets out of the way: at once when I'm
// not typing, or as soon as my message goes. A tap outside the sheet closes it too.
function chatYield() {
  if ($('#ov-chat').classList.contains('hidden')) return;
  const typing = document.activeElement === $('#ch-text') && $('#ch-text').value.trim();
  if (typing) { CHAT.yieldAfterSend = true; netbar('তোমার পালা! বার্তা পাঠালেই বোর্ড খুলবে', false, 2500); return; }
  overlay('chat', false);
  try { document.activeElement && document.activeElement.blur && document.activeElement.blur(); } catch {}
  netbar('তোমার পালা!', false, 1500);
}
function openChat(tab = CHAT.tab) {
  if (!chatHere()) return;
  chatReset();
  CHAT.tab = tab;
  overlay('chat', true);
  renderChat();
}
function chatPeople() {
  const lb = lobbyOf(), me = chatMine();
  return lb ? lb.seats.map((s, i) => ({ s, i })).filter(x => x.i !== me && x.s.kind === 'human') : [];
}
function renderChatTabs() {
  const ppl = chatPeople();
  if (CHAT.tab >= 0 && !ppl.some(p => p.i === CHAT.tab)) CHAT.tab = -1;
  const st = stateOf();
  $('#ch-tabs').innerHTML = `<button data-t="-1" class="${CHAT.tab === -1 ? 'on' : ''}">👥 সবাই${CHAT.unread[-1] ? `<i>${bn(CHAT.unread[-1])}</i>` : ''}</button>`
    + ppl.map(({ s, i }) => `<button data-no-tr data-t="${i}" class="${CHAT.tab === i ? 'on' : ''}${isMuted(s) ? ' muted' : ''}" style="--pc:${st ? PAL[st.colors[i]].main : '#8b5cf6'}"><span class="ch-av">${avHTML(s.avatar, s.pid === PID ? myPhoto() : s.ph)}</span>${esc([...(s.name || '')].slice(0, 8).join(''))}${CHAT.unread[i] ? `<i>${bn(CHAT.unread[i])}</i>` : ''}</button>`).join('');
  $$('#ch-tabs button').forEach(b => b.onclick = () => { sfx.click(); CHAT.tab = +b.dataset.t; renderChat(); });
}
function renderChat() {
  const terms = !chatTermsOk();
  $('#ch-terms').classList.toggle('hidden', !terms);
  for (const id of ['#ch-tabs', '#ch-list', '#ch-quick', '#ch-form', '#ch-who', '#ch-reasons', '#ch-off']) $(id).classList.toggle('gone', terms);
  if (terms) return;
  delete CHAT.unread[CHAT.tab];
  renderChatTabs(); chatBadge();
  const lb = lobbyOf(), st = stateOf(), t = CHAT.tab, seat = t >= 0 && lb ? lb.seats[t] : null;
  const who = $('#ch-who');
  who.classList.toggle('hidden', t < 0);
  if (seat) {
    const muted = isMuted(seat);
    $('#ch-who-tx').textContent = muted ? `${seat.name || 'খেলোয়াড়'}-কে ব্লক করা আছে` : `শুধু তুমি আর ${seat.name || 'খেলোয়াড়'} দেখবে`;
    $('#ch-mute').textContent = muted ? '✓ ব্লক তোলো' : '🚫 ব্লক করো';
  }
  if (!CHAT.flag) $('#ch-reasons').classList.add('hidden');
  const list = CHAT.msgs.filter(m => m.tab === t);
  $('#ch-list').innerHTML = list.length ? list.map(m => {
    const c = st && st.colors[m.from] ? PAL[st.colors[m.from]].main : '#8b5cf6', s = lb && lb.seats[m.from];
    return `<div class="ch-msg${m.mine ? ' me' : ''}" style="--pc:${c}">${m.mine ? '' : `<button class="ch-from" data-no-tr data-s="${m.from}"><span class="ch-av">${avHTML(s && s.avatar, s && s.ph)}</span>${esc(chatSeatName(m.from))}</button>`}<p${QUICK.includes(m.text) ? '' : ' data-no-tr'}>${esc(m.text)}</p>${m.mine ? '' : `<button class="ch-flag" data-id="${m.id}" aria-label="এই বার্তা রিপোর্ট করো">🚩</button>`}</div>`;
  }).join('') : `<p class="ch-empty">${t < 0 ? 'টেবিলের সবাইকে কিছু বলো 👋' : 'এখানে যা লিখবে, শুধু তোমরা দুজন দেখবে।'}</p>`;
  $$('#ch-list .ch-flag').forEach(b => b.onclick = () => {   // report one message (Google Play: content and users can both be reported)
    const m = CHAT.msgs.find(x => String(x.id) === b.dataset.id && !x.mine);
    if (!m) return;
    sfx.click();
    CHAT.flag = { seat: m.from, text: (m.to >= 0 ? '[একান্তে] ' : '') + m.text };
    $('#ch-r-h').textContent = `${chatSeatName(m.from)}-এর এই বার্তা কেন রিপোর্ট করছ?`;
    $('#ch-reasons').classList.remove('hidden');
  });
  $$('#ch-list .ch-from').forEach(b => b.onclick = () => { if (t === -1) { CHAT.tab = +b.dataset.s; sfx.click(); renderChat(); } });
  const box = $('#ch-list'); box.scrollTop = box.scrollHeight;
  const blocked = chatBlocked(), free = chatFree() && !blocked;
  $('#ch-form').classList.toggle('hidden', !free);
  $('#ch-quick').classList.toggle('hidden', blocked);
  $('#ch-off').classList.toggle('hidden', !blocked);
  if (seat && isMuted(seat)) { $('#ch-form').classList.add('hidden'); $('#ch-quick').classList.add('hidden'); }
}
function sendChat(text) {
  if (!S || !chatHere() || chatBlocked()) return false;
  const raw = String(text || '').trim();
  if (!raw) return false;
  const clean = cleanChat(raw);
  if (!clean) return false;
  if (wasCleaned(raw, clean) && !CHAT.warned) { CHAT.warned = true; netbar('কিছু শব্দ, নম্বর বা লিংক ঢেকে দেওয়া হয়েছে', false, 3000); }
  // v56: a message written quickly after another waits its turn and goes by itself, instead of being lost
  if (CHAT.queue.length >= 3) { toast('একটু থেমে লেখো'); return false; }
  CHAT.queue.push({ to: CHAT.tab, text: clean });
  chatFlush();
  return true;
}
function chatFlush() {
  clearTimeout(CHAT.qt);
  if (!CHAT.queue.length || !S || !chatHere()) { CHAT.queue = []; return; }
  const now = Date.now(), recent = CHAT.sent.filter(t => now - t < CHAT_BURST[1]);
  let wait = Math.max(0, CHAT.last + CHAT_GAP + 150 - now);
  if (recent.length >= CHAT_BURST[0]) wait = Math.max(wait, recent[0] + CHAT_BURST[1] + 150 - now);
  if (wait > 0) { CHAT.qt = setTimeout(chatFlush, wait); return; }
  const m = CHAT.queue.shift();
  CHAT.last = now; CHAT.sent = [...recent, now];
  try { if (S.kind === 'client') S.client.chat(m.to, m.text); else S.host.chat(PID, m.to, m.text); } catch (e) { console.error('chat send', e); }
  if (CHAT.queue.length) CHAT.qt = setTimeout(chatFlush, CHAT_GAP + 150);
}
async function reportChat(reason) {
  const flag = CHAT.flag, who = flag ? flag.seat : CHAT.tab;
  CHAT.flag = null;
  const lb = lobbyOf(), seat = lb && lb.seats[who];
  if (!seat) return;
  if (!seat.uid || !C.on()) { setMuted(seat, true); message(C.on() ? 'এই খেলোয়াড় অতিথি, তাই রিপোর্ট সার্ভারে যায় না। তাকে তোমার জন্য ব্লক করা হলো।' : 'রিপোর্ট করতে অনলাইন একাউন্টে ঢোকো। খেলোয়াড়কে তোমার জন্য ব্লক করা হলো।'); renderChat(); return; }
  const said = CHAT.msgs.filter(m => m.from === who).slice(-6).map(m => (m.to >= 0 ? '[একান্তে] ' : '') + m.text);
  const lines = flag ? [flag.text, ...said.filter(l => l !== flag.text)].slice(0, 6) : said;
  try {
    const r = await cloud.reportChat(seat.uid, S && S.code, reason, lines);
    setMuted(seat, true);
    if (r && r.ok) message(`রিপোর্ট পাঠানো হয়েছে, ধন্যবাদ। ${seat.name || 'খেলোয়াড়'}-কে তোমার জন্য ব্লক করা হলো। এডমিন দেখে ব্যবস্থা নেবে।`);
    else message(r && r.reason === 'limit' ? 'অনেক রিপোর্ট পাঠিয়েছ, একটু পরে আবার চেষ্টা করো। খেলোয়াড়কে ব্লক করা হয়েছে।' : 'রিপোর্ট পাঠানো গেল না। খেলোয়াড়কে ব্লক করা হয়েছে।');
  } catch (e) { setMuted(seat, true); message(String(e && e.message) === 'timeout' || /function|schema|does not exist|404/i.test(String(e && (e.message || e.code))) ? 'রিপোর্ট এখন পাঠানো গেল না (সার্ভার সাড়া দিচ্ছে না)। খেলোয়াড়কে তোমার জন্য ব্লক করা হলো।' : cloudErr(e)); }
  renderChat();
}
function chatWire() {
  $('#btn-chat').onclick = () => { sfx.click(); openChat(); };
  $('#ch-x').onclick = () => overlay('chat', false);
  $('#ch-quick').innerHTML = QUICK.map(q => `<button>${q}</button>`).join('');
  $$('#ch-quick button').forEach(b => b.onclick = () => { if (sendChat(b.textContent)) sfx.click(); });
  $('#ch-form').onsubmit = e => {
    e.preventDefault(); const i = $('#ch-text');
    if (sendChat(i.value)) { i.value = ''; sfx.click(); if (CHAT.yieldAfterSend) { CHAT.yieldAfterSend = false; i.blur(); overlay('chat', false); } }
  };
  $('#ov-chat').addEventListener('click', e => { if (e.target.id === 'ov-chat') overlay('chat', false); });
  $('#ch-mute').onclick = () => { const lb = lobbyOf(), s = lb && lb.seats[CHAT.tab]; if (!s) return; setMuted(s, !isMuted(s)); sfx.click(); renderChat(); };
  $('#ch-report').onclick = () => { sfx.click(); CHAT.flag = null; $('#ch-r-h').textContent = 'কেন রিপোর্ট করছ?'; $('#ch-reasons').classList.toggle('hidden'); };
  $('#ch-accept').onclick = () => {
    sfx.click(); store.set('chat_terms', 1);
    if (C.on()) cloud.rpcSoon('accept_chat_terms').then(p => p && p.id && cloud.setProfile(p)).catch(() => {});   // saved on this phone already; the server copy can wait
    renderChat();
  };
  $$('#ch-reasons button').forEach(b => b.onclick = () => reportChat(b.dataset.r));
}

// ---------- v65: watching a game ----------
// The device that runs the game (the online host, or the phone with a local or AI game) opens a
// second door just for watchers ('w' + code). Watchers get the board as the players see it, never
// the players' chat, ids or photos, and nothing they send reaches the game. They may send an emoji
// or a ready cheer line a few times a minute; signed-in watchers may also chat among themselves.
let HUB = null, HUBN = { n: 0, list: [] }, WS = { n: 0, chat: false, free: true, msgs: [], unread: 0, slowUntil: 0, flag: null };
const cfgYes = (k) => !(C.on() || cloud.enabled) || (cloud.cfg(k, true) !== false && cloud.cfg(k, true) !== 'false');
const watchOn = () => cfgYes('watch_enabled');
const watchChatOn = () => chatCfgOn() && cfgYes('watch_chat_enabled');
const watchMuted = () => !!store.get('mute_watch');
const watchAcct = () => !!(C.on() && cloud.ready && cloud.uid && !cloud.isGuest());
function watchUrl(code) { return (isNativeApp() ? WEB_URL : location.origin + location.pathname) + '?w=' + code; }
// what the host shows its players also goes to the watchers, cleaned
function hubFeed(m) {
  if (!HUB || !HUB.net) return;
  const w = forWatchers(m);
  if (w) HUB.net.broadcast(w);
}
function hostWatchHooks(host) {
  host.onCheer = m => showCheer(m);
  host.onWatchOn = () => { if (S && S.host === host && S.kind === 'host') { S.watchStop = false; openHub(S.code); } };
}
function openHub(code) {
  if (!S || !S.host || !code || typeof Peer === 'undefined' || !watchOn()) return null;
  if (HUB && HUB.code === code && HUB.host === S.host) return HUB;
  closeHub();
  const host = S.host;
  const hub = HUB = { code, host, open: false };
  const send = (wid, m) => { if (hub.net && m) hub.net.send(wid, m); };
  hub.room = new WatchRoom({
    send, toAll: m => hub.net && hub.net.broadcast(m),
    cheer: m => host.cheer(m),
    onCount: (n, list) => { if (HUB !== hub) return; HUBN = { n, list }; host.setWatchers(n); renderWatchSheet(); },
    chatOn: () => watchChatOn(), chatFree: () => chatFree(),
  });
  const catchUp = wid => { send(wid, forWatchers(host.lobbyMsg())); if (host.state) send(wid, host.stateMsg()); };
  hub.net = new PeerHostNet('w' + code, {
    onOpen: () => { hub.open = true; dbg('watch door ' + code); },
    onData: (wid, m) => {
      if (HUB !== hub || !m) return;
      if (m.t === 'hello') { if (hub.room.join(wid, m)) catchUp(wid); return; }
      if (m.t === 'sync') { catchUp(wid); return; }
      hub.room.handle(wid, m);
    },
    onClose: wid => { if (HUB === hub) hub.room.leave(wid); },
    onError: type => {
      // a local game's watch code taken by someone else: pick another
      if (type === 'unavailable-id' && HUB === hub && S && S.kind === 'local') { closeHub(); openHub(makeCode()); }
    },
  });
  if (S.kind === 'local') { S.wcode = code; store.set('wcode', { code, t: Date.now() }); }
  return hub;
}
// stop: the player closed watching (the watchers are told); otherwise the game itself is ending
function closeHub(stop = false) {
  const hub = HUB;
  if (!hub) return;
  HUB = null; HUBN = { n: 0, list: [] };
  try { hub.net && hub.net.destroy(); } catch {}
  if (stop) { store.del('wcode'); if (S) S.wcode = null; try { hub.host.setWatchers(0); } catch {} }
  else hub.host.wn = 0;
}
function canShareWatch() { return watchOn() && !!S && ['local', 'host', 'client'].includes(S.kind) && typeof Peer !== 'undefined'; }
async function shareWatch() {
  if (!canShareWatch()) return;
  let code;
  if (S.kind === 'client') { S.client.watchOn(); code = S.code; }
  else {
    if (S.kind === 'host') S.watchStop = false;
    const hub = openHub(S.kind === 'local' ? (S.wcode || makeCode()) : S.code);
    if (!hub) { message('এখন খেলা দেখার লিংক চালু করা যাচ্ছে না।'); return; }
    code = hub.code;
  }
  renderWatchSheet();
  const url = watchUrl(code);
  const text = `লুডু আড্ডায় আমার খেলা দেখো! দেখার কোড: ${code}`;
  if (navigator.share) { try { await navigator.share({ title: 'লুডু আড্ডা', text, url }); return; } catch (e) { if (e && e.name === 'AbortError') return; } }
  copy(url, 'দেখার লিংক কপি হয়েছে');
}

// a cheer arrives (emoji or a ready line): a bubble by the watchers' eye, and the line's recorded voice
let cheerT = null;
function showCheer(m) {
  if (!m || watchMuted() || curScreen !== 'game') return;
  const L = getLang();
  const text = m.e ? m.e : cheerText(m.l, L);
  if (!text) return;
  const box = $('#watch-say');
  box.innerHTML = `<span class="ws-who" data-no-tr>${esc(m.a || '👤')} ${esc(m.n || 'অতিথি')}</span><b${m.e ? '' : ' data-no-tr'}>${esc(text)}</b>`;
  box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
  clearTimeout(cheerT); cheerT = setTimeout(() => box.classList.remove('show'), m.e ? 2200 : 3200);
  if (m.e) sfx.emoji();
  else { const t = cheerTake(m.l, L); if (t) FV.sayTake(t[0], t[1], t[2]); }
}

// the watcher's own session
function startWatch(code) {
  refreshTurn();
  if (typeof Peer === 'undefined') { message('অনলাইন খেলার ফাইল লোড হয়নি। পেজটা আবার খোলো।'); return; }
  mmStop();
  endSession();
  WS = { n: 0, chat: false, free: true, msgs: [], unread: 0, slowUntil: 0, flag: null, code };
  let client;
  const net = new PeerClientNet('w' + code, {
    onOpen: () => { netbar('খেলার সাথে যুক্ত হলাম', true, 1500); client.hello(); },
    onData: m => client.handle(m),
    onStatus: s => {
      if (!S || S.net !== net) return;
      if (s === 'nohost') netbar(S.client.lobby ? 'খেলার সাথে সংযোগ নেই, আবার চেষ্টা করছি…' : `খেলা ${code} খুঁজছি… যে খেলছে তার অ্যাপ খোলা আছে তো?`);
      else if (s === 'lost') netbar('সংযোগ কেটে গেছে, আবার জোড়া লাগাচ্ছি…');
      else if (s === 'net') netbar('ইন্টারনেট নেই? আবার চেষ্টা করছি…');
      else if (s === 'p2p') netbar('খেলা পাওয়া গেছে, কিন্তু সরাসরি জোড়া লাগছে না। আবার চেষ্টা করছি…', false, 6000);
      else if (s === 'closed') { endSession(); message('খেলা দেখা বন্ধ হয়ে গেছে।', goHome); }
      else if (s === 'giveup') { endSession(); message('খেলাটা পাওয়া গেল না। কোডটা ঠিক আছে কিনা দেখো।', goHome); }
    },
  });
  client = new ClientCore({ me: me(), send: m => net.send(m), onChange: () => onChange(), onEmoji: m => game.emoji(m), onThrow: m => game.throwFx(m), onSay: m => game.say(m), onRematch: () => overlay('result', false) });
  client.hello = () => net.send({ t: 'hello', watch: 1, pid: PID, name: myName(), avatar: PROFILE.avatar || '', uid: cloud.ready ? cloud.uid || '' : '', acct: watchAcct() });
  client.onCheer = m => showCheer(m);
  client.onWatch = m => onWatchMsg(m);
  S = { kind: 'watch', client, net, code };
  history.replaceState(null, '', '?w=' + code + (TAB ? '&tab=' + TAB : ''));
  setRoomCode('👁');
  $('#lobby-seats').innerHTML = '';
  $('#lobby-hint').textContent = 'খেলার সাথে যুক্ত হচ্ছি…';
  $('#lobby-entry').classList.add('hidden');
  for (const id of ['#btn-start', '#seg-lobby-mode', '#seg-lobby-var', '#seg-lobby-win', '#btn-share2']) $(id).classList.add('hidden');
  $('#scr-lobby').classList.add('watching');
  show('lobby');
  watchUi();
  netbar(`খেলা ${code} খুঁজছি…`);
}
function onWatchMsg(m) {
  if (!watching()) return;
  switch (m.t) {
    case 'wwelcome': WS.chat = !!m.chat && watchAcct(); WS.free = m.free !== false; WS.n = m.n | 0; break;
    case 'wcount': WS.n = m.n | 0; break;
    case 'wslow': WS.slowUntil = Date.now() + Math.min(60000, m.ms | 0); toast('একটু থামো, একটু পরে আবার পাঠাতে পারবে'); break;
    case 'wfull': endSession(); message(`এই খেলা এখন অনেকে দেখছে (সবচেয়ে বেশি ${bn(WATCH_MAX)} জন)। একটু পরে আবার চেষ্টা করো।`, goHome); return;
    case 'wchat': {
      const text = cleanChat(m.text);
      if (!text || (m.uid && mutedSet().has(m.uid))) return;
      const mine = m.from === PID.slice(0, 24);
      WS.msgs.push({ id: m.id | 0, n: String(m.n || '').slice(0, 16), a: [...String(m.a || '')].slice(0, 2).join(''), uid: String(m.uid || '').slice(0, 36), text, mine });
      if (WS.msgs.length > 80) WS.msgs.shift();
      if (!$('#ov-wchat').classList.contains('hidden')) renderWChat(); else if (!mine) WS.unread++;
      break;
    }
  }
  watchUi();
}
// the eye on the board (how many watch), and the watcher's own bar
function watchUi() {
  if (!S) return;
  const w = watching(), lb = lobbyOf();
  $('#scr-game').classList.toggle('watching', w);
  $('#scr-lobby').classList.toggle('watching', w);
  $('#watch-bar').classList.toggle('hidden', !w);
  const n = w ? Math.max(1, WS.n) : S.host ? HUBN.n : (lb && lb.wn) || 0;
  $('#watch-chip').classList.toggle('hidden', !n);
  $('#watch-chip').classList.toggle('muted', watchMuted());
  $('#watch-n').textContent = bn(n);
  if (w) { $('#wb-chat').classList.toggle('hidden', !WS.chat); $('#wb-chat').dataset.n = WS.unread ? (WS.unread > 9 ? '৯+' : bn(WS.unread)) : ''; }
}
function renderWatchSheet() {
  if (!S) return;
  const w = watching(), lb = lobbyOf();
  const n = w ? Math.max(1, WS.n) : S.host ? HUBN.n : (lb && lb.wn) || 0;
  $('#ws-n').textContent = n ? `এখন ${bn(n)} জন দেখছে।` : 'এখন কেউ দেখছে না।';
  const list = !w && S.host ? HUBN.list : [];
  $('#ws-list').innerHTML = list.map(x => `<span data-no-tr>${esc(x.avatar || '👤')} ${esc(x.name)}</span>`).join('');
  $('#ws-list').classList.toggle('hidden', !list.length);
  $('#ws-mute').classList.toggle('on', watchMuted());
  $('#ws-share').classList.toggle('hidden', w || !canShareWatch());
  $('#ws-stop').classList.toggle('hidden', w || !HUB);
  watchUi();
}
function openCheer() {
  if (!watching()) return;
  $('#ch-lines').innerHTML = CHEERS.map((c, i) => `<button data-l="${i}" data-no-tr>${esc(cheerText(i, getLang()))}</button>`).join('');
  $$('#ch-lines button').forEach(b => b.onclick = () => { sendCheer({ l: +b.dataset.l }); overlay('cheer', false); });
  overlay('cheer', true);
}
function sendCheer(c) {
  if (!watching()) return;
  if (Date.now() < WS.slowUntil) { toast('একটু থামো, একটু পরে আবার পাঠাতে পারবে'); return; }
  sfx.click();
  S.net.send({ t: 'cheer', ...c });
  WS.slowUntil = Date.now() + 1500;   // the host says how long to wait if it's too soon
}
// the watchers' chat: signed-in watchers only, and the players never see it
function openWChat() {
  if (!watching() || !WS.chat) return;
  WS.unread = 0;
  overlay('wchat', true);
  renderWChat();
  watchUi();
}
function renderWChat() {
  const terms = !chatTermsOk();
  $('#wc-terms').classList.toggle('hidden', !terms);
  for (const id of ['#wc-list', '#wc-quick', '#wc-form', '#wc-reasons']) $(id).classList.toggle('gone', terms);
  if (terms) return;
  const blocked = chatBlocked();
  $('#wc-list').innerHTML = WS.msgs.length ? WS.msgs.map(m => `<div class="ch-msg${m.mine ? ' me' : ''}">${m.mine ? '' : `<span class="ch-from" data-no-tr><span class="ch-av">${esc(m.a || '👤')}</span>${esc(m.n)}</span>`}<p${WATCH_QUICK.includes(m.text) ? '' : ' data-no-tr'}>${esc(m.text)}</p>${m.mine ? '' : `<button class="ch-flag" data-id="${m.id}" aria-label="এই বার্তা রিপোর্ট করো">🚩</button>`}</div>`).join('')
    : '<p class="ch-empty">অন্য দর্শকদের কিছু বলো 👋</p>';
  $$('#wc-list .ch-flag').forEach(b => b.onclick = () => {
    const m = WS.msgs.find(x => String(x.id) === b.dataset.id && !x.mine);
    if (!m) return;
    sfx.click(); WS.flag = m;
    $('#wc-r-h').textContent = `${m.n}-এর এই বার্তা কেন রিপোর্ট করছ?`;
    $('#wc-reasons').classList.remove('hidden');
  });
  if (!WS.flag) $('#wc-reasons').classList.add('hidden');
  const box = $('#wc-list'); box.scrollTop = box.scrollHeight;
  $('#wc-form').classList.toggle('hidden', !WS.free || blocked);
  $('#wc-quick').classList.toggle('hidden', blocked);
  $('#wc-off').classList.toggle('hidden', !blocked);
}
let wcLast = 0;
function sendWChat(text) {
  if (!watching() || !WS.chat || chatBlocked()) return false;
  const raw = String(text || '').trim(), clean = cleanChat(raw);
  if (!clean) return false;
  if (Date.now() - wcLast < CHAT_GAP + 150) { toast('একটু থেমে লেখো'); return false; }
  wcLast = Date.now();
  if (wasCleaned(raw, clean)) netbar('কিছু শব্দ, নম্বর বা লিংক ঢেকে দেওয়া হয়েছে', false, 3000);
  S.net.send({ t: 'wchat', text: clean });
  return true;
}
async function reportWChat(reason) {
  const m = WS.flag;
  WS.flag = null;
  if (!m) return;
  const block = () => { if (m.uid) setMuted({ uid: m.uid }, true); WS.msgs = WS.msgs.filter(x => !m.uid || x.uid !== m.uid); };
  if (!m.uid || !C.on()) { block(); message('দর্শককে তোমার জন্য ব্লক করা হলো।'); renderWChat(); return; }
  const lines = [m.text, ...WS.msgs.filter(x => x.uid === m.uid && x.id !== m.id).slice(-5).map(x => x.text)];
  try {
    const r = await cloud.reportChat(m.uid, 'w' + (S && S.code), reason, lines.map(t => '[দর্শক] ' + t));
    block();
    message(r && r.ok ? `রিপোর্ট পাঠানো হয়েছে, ধন্যবাদ। ${m.n}-কে তোমার জন্য ব্লক করা হলো।` : 'রিপোর্ট পাঠানো গেল না। দর্শককে ব্লক করা হয়েছে।');
  } catch { block(); message('রিপোর্ট এখন পাঠানো গেল না। দর্শককে তোমার জন্য ব্লক করা হলো।'); }
  renderWChat();
}
function watchWire() {
  $('#btn-watchshare').onclick = () => { overlay('menu', false); shareWatch(); };
  $('#watch-chip').onclick = () => { sfx.click(); renderWatchSheet(); overlay('watch', true); };
  $('#ws-x').onclick = () => overlay('watch', false);
  $('#ws-mute').onclick = () => { sfx.click(); store.set('mute_watch', !watchMuted()); if (watchMuted()) $('#watch-say').classList.remove('show'); renderWatchSheet(); };
  $('#ws-share').onclick = () => { overlay('watch', false); shareWatch(); };
  $('#ws-stop').onclick = () => { sfx.click(); if (S && S.kind === 'host') S.watchStop = true; closeHub(true); renderWatchSheet(); overlay('watch', false); netbar('খেলা দেখা বন্ধ করা হলো', true, 2000); };
  $('#ov-watch').addEventListener('click', e => { if (e.target.id === 'ov-watch') overlay('watch', false); });
  $('#wb-emo').innerHTML = CHEER_EMOJI.map(e => `<button data-e="${e}" data-no-tr>${e}</button>`).join('');
  $$('#wb-emo button').forEach(b => b.onclick = () => sendCheer({ e: b.dataset.e }));
  $('#wb-cheer').onclick = () => openCheer();
  $('#wb-chat').onclick = () => { sfx.click(); openWChat(); };
  $('#cheer-x').onclick = () => overlay('cheer', false);
  $('#ov-cheer').addEventListener('click', e => { if (e.target.id === 'ov-cheer') overlay('cheer', false); });
  $('#wc-x').onclick = () => overlay('wchat', false);
  $('#ov-wchat').addEventListener('click', e => { if (e.target.id === 'ov-wchat') overlay('wchat', false); });
  $('#wc-quick').innerHTML = WATCH_QUICK.map(q => `<button>${q}</button>`).join('');
  $$('#wc-quick button').forEach(b => b.onclick = () => { if (sendWChat(b.textContent)) sfx.click(); });
  $('#wc-form').onsubmit = e => { e.preventDefault(); const i = $('#wc-text'); if (sendWChat(i.value)) { i.value = ''; sfx.click(); } };
  $('#wc-accept').onclick = () => { sfx.click(); store.set('chat_terms', 1); if (C.on()) cloud.rpcSoon('accept_chat_terms').then(p => p && p.id && cloud.setProfile(p)).catch(() => {}); renderWChat(); };
  $$('#wc-reasons button').forEach(b => b.onclick = () => reportWChat(b.dataset.r));
}

// ---------- v39: challenge a friend who is online ----------
// The challenger picks the game (classic or quick ludo, free or a coin table), a 1 vs 1 room
// opens, the friend gets the challenge, and the game starts by itself when they join.
let CHAL = null, chalPick = null;
function openChallenge(f) {
  if (!f || !C.on()) return;
  const t = tableCfg();
  chalPick = { f, v: 'classic', e: 0, w: onlineWin };
  setAv($('#chal-me'), PROFILE.avatar, myPhoto(), '🦊');
  setAv($('#chal-av'), f.avatar, f.photo);
  $('#chal-title').textContent = `${f.name}-কে চ্যালেঞ্জ`;
  $('#chal-var-grp').classList.toggle('hidden', !quickOn());
  $('#chal-ent-grp').classList.toggle('hidden', !t.on);
  renderChalSheet();
  overlay('friends', false);
  overlay('chal', true);
}
function renderChalSheet() {
  const c = chalPick, t = tableCfg(), have = PROFILE.coins || 0;
  $$('#chal-var button').forEach(b => b.classList.toggle('on', b.dataset.v === c.v));
  $$('#chal-wrule button').forEach(b => b.classList.toggle('on', b.dataset.w === c.w));
  const list = ENTRY_CHIPS.filter(v => v === 0 || (v >= t.min && v <= t.max));
  $('#chal-ent').innerHTML = list.map(v => `<button data-e="${v}" class="${v === c.e ? 'on' : ''}${v > have ? ' off' : ''}">${v ? bn(v) : 'ফ্রি'}</button>`).join('');
  $$('#chal-ent button').forEach(b => b.onclick = () => { sfx.click(); c.e = +b.dataset.e; renderChalSheet(); });
  const w = $('#chal-win'); let bad = false;
  if (!c.e) w.textContent = 'ফ্রি খেলা: কোনো কয়েন লাগবে না।';
  else if (have < c.e) { w.textContent = `তোমার কয়েন ${bn(have)}, এই টেবিলে লাগবে ${bn(c.e)}। কম ফি বাছো।`; bad = true; }
  else w.textContent = `দুজনেই ${bn(c.e)} কয়েন দেবে, জিতলে পাবে ${bn(tablePay(c.e, '1v1').win)} কয়েন।`;
  w.classList.toggle('bad', bad);
  $('#chal-go').disabled = bad;
}
async function sendChallenge() {
  const c = chalPick;
  if (!c) return;
  const go = $('#chal-go'); go.disabled = true;
  onlineEntry = c.e; entryCustom = false; roomVariant = quickOn() ? c.v : 'classic';
  if (R.WIN_RULES[c.w]) { onlineWin = c.w; store.set('online_win', onlineWin); renderOnlineWin(); }   // v64: the room is made with the rule picked here
  overlay('chal', false);
  myName(); startHost('1v1');
  if (!S || !S.code) { go.disabled = false; return; }
  const code = S.code;
  CHAL = { id: c.f.id, name: c.f.name, code, at: Date.now() };
  let r;
  try { r = await cloud.challenge(c.f.id, code, roomVariant, c.e); } catch { r = { reason: 'net' }; }
  go.disabled = false;
  if (!CHAL || CHAL.code !== code) return;
  if (!r.ok) {
    const why = { offline: `${c.f.name} এখন অনলাইনে নেই। পরে আবার চেষ্টা করো।`, too_fast: 'একটু আগেই ডেকেছ, কয়েক সেকেন্ড পরে আবার চেষ্টা করো।', coins: 'তোমার কয়েন এই টেবিলের জন্য যথেষ্ট নয়।', not_friend: 'শুধু বন্ধুকে চ্যালেঞ্জ করা যায়।', bad_entry: 'এই টেবিলটা এখন খোলা নেই, অন্য টেবিল বাছো।' };
    CHAL = null; endSession(); store.del('room');
    message(why[r.reason] || cloudErr(r), goHome);
    return;
  }
  netbar(`${c.f.name}-এর উত্তরের অপেক্ষায়…` + (r.friend_coins_ok === false ? ' (ওর কয়েন হয়তো কম)' : ''), true, 6000);
  // no answer for a minute: say so, and keep the room open for them
  setTimeout(() => {
    if (CHAL && CHAL.code === code && S && S.code === code && !stateOf() && !chalFriendIn()) {
      message(`${c.f.name} এখনো চ্যালেঞ্জে সাড়া দেয়নি। রুমে অপেক্ষা করতে পারো, বা ফিরে যেতে পারো।`);
    }
  }, 60000);
}
function chalFriendIn() {
  const lb = lobbyOf();
  return !!(lb && CHAL && lb.seats.some(s => s.kind === 'human' && s.uid === CHAL.id && s.connected !== false));
}
// the challenger's room starts by itself once the friend is in
function chalTick() {
  if (!CHAL || !S || S.kind !== 'host' || S.code !== CHAL.code) return;
  if (stateOf()) { CHAL = null; return; }
  if (CHAL.starting || !chalFriendIn() || mmFree() > 0) return;
  CHAL.starting = true;
  netbar('বন্ধু চলে এসেছে, খেলা শুরু হচ্ছে!', true, 2000);
  setTimeout(() => { if (CHAL && S && S.kind === 'host' && !stateOf() && !S.host.start()) CHAL.starting = false; }, 1200);
}
// the friend's side: say yes or no to a challenge
function answerChallenge(n, yes) {
  const d = n.data || {};
  if (!yes) { cloud.challengeNo(d.from, d.room).catch(() => {}); return; }
  if (d.entry > 0 && (PROFILE.coins || 0) < d.entry) {
    cloud.challengeNo(d.from, d.room).catch(() => {});
    message(`এই চ্যালেঞ্জে ${bn(d.entry)} কয়েন লাগে, তোমার আছে ${bn(PROFILE.coins || 0)}। দোকান থেকে কয়েন নিতে পারো।`);
    return;
  }
  if (d.entry > 0) gateSeen = d.room + ':' + d.entry;   // they agreed to this table on the challenge itself
  joinInvite(d.room);
}

// friends
let friendsMode = null; // null, or a room code to invite friends to
let chalPicking = false;  // v40: the friends sheet opened from the online page to pick who to challenge
async function openFriends(inviteRoom = null, pick = false) {
  if (!C.on()) return;
  friendsMode = inviteRoom; chalPicking = pick && !inviteRoom;
  $('#fr-title').textContent = inviteRoom ? `বন্ধুকে রুম ${inviteRoom}-এ ডাকো` : chalPicking ? '⚔️ কাকে চ্যালেঞ্জ করবে?' : 'বন্ধুরা';
  $('#fr-add-row').classList.toggle('hidden', !!inviteRoom);
  overlay('friends', true);
  await renderFriends();
}
let friendsLast = null;
async function renderFriends() {
  const list = $('#friend-list');
  // v69: the list from last time shows at once and is redrawn only if it changed, so the sheet doesn't open,
  // jump and load a second time
  const last = friendsLast && friendsLast.uid === cloud.uid ? friendsLast.fs : null;
  if (last) drawFriends(last);
  else list.innerHTML = '<li class="empty wait">লোড হচ্ছে…</li>';
  let fs = [];
  try { fs = await cloud.friends(); } catch (e) { if (!last) list.innerHTML = `<li class="empty">${esc(cloudErr(e))}</li>`; return; }
  if (last && JSON.stringify(fs) === JSON.stringify(last)) return;
  friendsLast = { uid: cloud.uid, fs };
  drawFriends(fs);
}
function drawFriends(fs) {
  const list = $('#friend-list');
  if (friendsMode) fs = fs.filter(f => f.status === 'accepted');
  if (chalPicking) {   // online friends first; others are shown but can't be challenged now
    fs = fs.filter(f => f.status === 'accepted').sort((a, b) => (b.online ? 1 : 0) - (a.online ? 1 : 0));
    if (!fs.length) { list.innerHTML = '<li class="empty">এখনো কোনো বন্ধু নেই। উপরে বন্ধুর কোড লিখে যোগ করো, তারপর চ্যালেঞ্জ করো।</li>'; return; }
  }
  if (!fs.length) { list.innerHTML = `<li class="empty">${friendsMode ? 'এখনো কোনো বন্ধু নেই। মূল মেনুর "বন্ধু" থেকে কোড দিয়ে যোগ করো।' : 'বন্ধুর কোড লিখে যোগ করো, বা তোমার কোডটা বন্ধুকে পাঠাও।'}</li>`; return; }
  list.innerHTML = fs.map(f => `<li data-id="${esc(f.id)}">
      <span class="fr-av"${f.frame && /^fr_[a-z]+$/.test(f.frame) ? ` data-fr="${f.frame}"` : ''}>${avHTML(f.avatar, f.photo)}<i class="${f.online ? 'on' : ''}"></i></span>
      <span class="fr-tx"><b>${esc(f.name)}</b><small>${f.status === 'pending' ? (f.incoming ? 'তোমাকে বন্ধু হতে বলেছে' : 'অনুরোধ পাঠানো হয়েছে') : (f.online ? 'অনলাইনে আছে' : timeAgo(f.last_seen) + ' দেখা গেছে')}</small></span>
      ${f.incoming ? '<button class="fr-yes">নাও</button><button class="fr-no">না</button>'
        : friendsMode ? '<button class="fr-inv">ডাকো</button>'
        : f.status === 'accepted' && S && S.code ? '<button class="fr-inv">রুমে ডাকো</button>'
        : f.status === 'accepted' && f.online ? '<button class="fr-chal">⚔️ চ্যালেঞ্জ</button>'
        : chalPicking ? '<button class="fr-chal off" disabled>অনলাইনে নেই</button>' : ''}
    </li>`).join('');
  list.querySelectorAll('li[data-id]').forEach(li => {
    const id = li.dataset.id;
    const yes = li.querySelector('.fr-yes'), no = li.querySelector('.fr-no'), inv = li.querySelector('.fr-inv'), ch = li.querySelector('.fr-chal');
    if (ch) ch.onclick = e => { e.stopPropagation(); sfx.click(); const f = fs.find(x => x.id === id); openChallenge(f); };
    const fr = fs.find(x => x.id === id);
    if (fr && fr.status === 'accepted') { li.classList.add('tap'); li.onclick = e => { if (e.target.closest('button')) return; sfx.click(); openFriendCard(fr); }; }
    if (yes) yes.onclick = async () => { try { await cloud.respond(id, true); sfx.coin(); renderFriends(); } catch (e) { message(cloudErr(e)); } };
    if (no) no.onclick = async () => { try { await cloud.respond(id, false); renderFriends(); } catch (e) { message(cloudErr(e)); } };
    if (inv) inv.onclick = async () => {
      const room = friendsMode || (S && S.code);
      if (!room) return;
      inv.disabled = true;
      try {
        const r = await cloud.invite(id, room);
        inv.textContent = r.ok ? 'ডাকা হয়েছে ✓' : r.reason === 'too_fast' ? 'একটু পরে' : 'হলো না';
      } catch (e) { inv.textContent = 'হলো না'; }
    };
  });
}
async function addFriend() {
  const inp = $('#in-friend');
  const code = inp.value.trim().toUpperCase();
  if (code.length !== 6) { netbar('বন্ধুর ৬ অক্ষরের কোড লেখো', false, 2500); return; }
  try {
    const r = await cloud.addFriend(code);
    const why = { not_found: 'এই কোডে কাউকে পাওয়া গেল না', self: 'এটা তোমার নিজের কোড', already: 'আগে থেকেই বন্ধু', pending: 'অনুরোধ আগেই পাঠানো আছে', limit: 'আজ অনেক অনুরোধ পাঠিয়েছ, কাল চেষ্টা করো' };
    if (r.ok) { inp.value = ''; sfx.coin(); netbar(r.accepted ? `${r.name} এখন তোমার বন্ধু` : `${r.name}-কে অনুরোধ পাঠানো হয়েছে`, true, 3000); renderFriends(); }
    else netbar(why[r.reason] || 'হলো না', false, 3000);
  } catch (e) { message(cloudErr(e)); }
}

// shop: coin packs and the rewarded ad. Buying works only in the Android app
// with Google Play billing and the online backend; elsewhere the packs show
// with a note, and nothing is handed out as if it were paid.
const DEFAULT_PACKS = [
  { product_id: 'coins_100', title: 'ছোট থলি', coins: 100, bonus: 0, badge: '', tk: 100 },
  { product_id: 'coins_500', title: 'বড় থলি', coins: 500, bonus: 25, badge: '', tk: 500 },
  { product_id: 'coins_1000', title: 'কয়েনের বাক্স', coins: 1000, bonus: 100, badge: 'জনপ্রিয়', tk: 1000 },
  { product_id: 'coins_5000', title: 'রাজার খাজানা', coins: 5000, bonus: 750, badge: 'সেরা দাম', tk: 5000 },
];
const PILE = n => '<span class="pile">' + Array.from({ length: n }, (_, i) => `<span class="coin" style="--k:${i}"></span>`).join('') + '</span>';
let shopBusy = false;
async function openShop() {
  overlay('shop', true);
  $('#btn-closet-shop').classList.toggle('hidden', !czOn());
  $('#shop-bal').textContent = bn((PROFILE.coins || 0).toLocaleString('en-US'));
  // v69: the shop draws at once from what is known, and draws again only if the fresh packs or prices differ,
  // so it doesn't open, jump and load a second time
  drawShop(false);
  if (C.on()) {
    await Promise.race([cloud.refreshLive(), new Promise(r => setTimeout(r, 1500))]);   // packs changed in the admin panel show at once
    if (!$('#ov-shop').classList.contains('hidden')) await drawShop(true);
  }
}
let shopPrices = {};
const cfgTrue = k => [true, 'true'].includes(cloud.cfg(k, false));
async function drawShop(fresh) {
  const app = isNativeApp();
  const online = C.on();
  const offers = online && cloud.live && cloud.live.offers && cloud.live.offers.length ? cloud.live.offers : null;
  const shopOn = !!offers && cloud.cfg('shop_enabled', true) !== false && billing.available();
  // v62: on the website only (never in the app), the packs can be bought with bKash
  // v71: Online pay takes bKash's place on the website. v72: bKash never shows; the old bKash switch, if it
  // is still on, turns Online pay on too
  const opOn = !app && !!offers && cloud.cfg('shop_enabled', true) !== false && (cfgTrue('onlinepay_enabled') || cfgTrue('bkash_enabled'));
  const bkOn = false;
  const webPay = opOn || bkOn;
  const adsOn = online && !adsOff() && ads.available() && ads.on.rewarded;
  const later = app ? 'শীঘ্রই' : 'অ্যাপে কেনা যাবে';
  const packs = offers || DEFAULT_PACKS;
  if (fresh && shopOn) shopPrices = await billing.products(packs.map(o => o.product_id)).catch(() => shopPrices) || shopPrices;
  const prices = shopOn ? shopPrices : {};
  const adCoins = online ? cloud.cfg('ad_coins', 30) : 30;
  const adHtml = `<div class="sh-ad${adsOn ? '' : ' off'}"><span class="sh-play">▶</span><span class="sh-tx"><b>ফ্রি কয়েন</b><small>বিজ্ঞাপন পুরোটা দেখলে +${bn(adCoins)}</small></span><button id="btn-watch-ad" ${adsOn ? '' : 'disabled'}>${adsOn ? 'দেখো' : (app ? 'শীঘ্রই' : 'অ্যাপে পাবে')}</button></div>`;
  const listHtml = packs.map((o, i) => {
    const tk = +(o.tk || o.coins) || 0;
    const price = shopOn && prices[o.product_id] ? prices[o.product_id].price : webPay && tk ? `${opOn ? 'Online pay' : 'bKash'} ৳${bn(tk.toLocaleString('en-US'))}` : '';
    const label = shopOn ? (price ? esc(price) : fresh ? 'পাওয়া যাচ্ছে না' : '…') : webPay ? (price ? esc(price) : later) : later;
    return `<div class="pack${o.badge ? ' hot' : ''}" data-pid="${esc(o.product_id)}" style="--d:${i * 70}ms">
      ${o.badge ? `<em>${esc(aT(o, 'badge'))}</em>` : ''}
      ${PILE(+o.coins < 200 ? 1 : +o.coins < 700 ? 2 : +o.coins < 1500 ? 3 : +o.coins < 3000 ? 4 : 6)}
      <b>${bn((+o.coins).toLocaleString('en-US'))}</b>
      <small>${o.bonus ? `+${bn((+o.bonus).toLocaleString('en-US'))} বোনাস` : esc(aT(o, 'title'))}</small>
      ${!price && !webPay && (o.tk || o.coins) ? `<small class="tk">৳${bn((+(o.tk || o.coins)).toLocaleString('en-US'))}</small>` : ''}
      ${o.ends_at ? `<small class="ends">অফার শেষ ${new Date(o.ends_at).toLocaleDateString('bn-BD')}</small>` : ''}
      <button class="sh-buy${bkOn && price ? ' bk' : opOn && price ? ' op' : ''}" ${price ? '' : 'disabled'}>${label}</button>
    </div>`;
  }).join('');
  const note = opOn
    ? 'Online pay দিয়ে কেনা কয়েন তোমার একাউন্টে যোগ হবে, অ্যাপেও একই একাউন্টে দেখবে। কয়েন টাকায় তোলা যায় না, অন্যকে পাঠানো যায় না।'
    : bkOn
    ? 'bKash দিয়ে কেনা কয়েন তোমার একাউন্টে যোগ হবে, অ্যাপেও একই একাউন্টে দেখবে। কয়েন টাকায় তোলা যায় না, অন্যকে পাঠানো যায় না।'
    : shopOn
    ? 'কয়েন টাকায় তোলা যায় না। কয়েন শুধু খেলার ভেতরে মজার জন্য, অন্যকে পাঠানো যায় না। কেনাকাটা Google Play দিয়ে হয়।'
    : app
      ? 'কয়েন কেনা শীঘ্রই চালু হবে। কয়েন টাকায় তোলা যায় না, শুধু খেলার মজার জন্য।'
      : 'কয়েন কেনা আর বিজ্ঞাপন দেখে কয়েন পাওয়া Android অ্যাপে চালু হবে। অনলাইনে মানুষের সাথে খেলে জিতেও কয়েন পাবে। কয়েন টাকায় তোলা যায় না।';
  const key = adHtml + listHtml + note, box = $('#shop-list');
  if (fresh && box.dataset.key === key) return;
  box.classList.toggle('settled', !!fresh && !!box.dataset.key);   // a redraw doesn't play the tiles' entrance again
  box.dataset.key = key;
  $('#shop-ad').innerHTML = adHtml; box.innerHTML = listHtml; $('#shop-note').textContent = note;
  const w = $('#btn-watch-ad');
  if (w && adsOn) w.onclick = watchAd;
  $$('#shop-list .sh-buy').forEach(b => { if (!b.disabled) b.onclick = () => (opOn ? buyOnline : bkOn ? buyBkash : buyCoins)(b.closest('.pack').dataset.pid, b); });
}
async function watchAd() {
  if (shopBusy) return;
  shopBusy = true;
  const b = $('#btn-watch-ad'); if (b) b.disabled = true;
  try {
    music.play(null);
    const ok = await ads.rewarded();
    if (!ok) { netbar('বিজ্ঞাপন পুরোটা দেখা হয়নি, তাই কয়েন যোগ হয়নি', false, 3000); return; }
    const r = await cloud.claimAd();
    if (r.ok) { sfx.coin(); netbar(`+${bn(r.reward)} কয়েন যোগ হয়েছে`, true, 3000); }
    else netbar(r.reason === 'limit' ? 'আজকের বিজ্ঞাপনের সীমা শেষ, কাল আবার' : 'একটু পরে আবার দেখো', false, 3000);
  } catch (e) { message(cloudErr(e)); }
  finally { shopBusy = false; if (b) b.disabled = false; playMusic(); }
}
async function verifyPurchases(list) {
  let added = 0;
  for (const p of list) {
    if (p.state !== undefined && p.state !== 1) continue;   // 1 = paid; pending payments wait
    try {
      const { data, error } = await cloud.sb.functions.invoke('verify-purchase', { body: { productId: p.productId, token: p.token } });
      if (error) throw error;
      if (data && data.ok) { added += data.added || 0; billing.consume(p.token); }
      if (data && typeof data.coins === 'number') cloud.setCoins(data.coins);
    } catch (e) { console.warn('verify', e); }
  }
  return added;
}
async function buyCoins(pid, btn) {
  if (shopBusy || !pid) return;
  shopBusy = true; btn.disabled = true;
  try {
    const r = await billing.buy(pid, cloud.uid);
    if (r && r.cancelled) return;
    const pending = ((r && r.purchases) || []).filter(p => p.state === 2);
    const added = await verifyPurchases((r && r.purchases) || []);
    if (added) { sfx.coin(); confetti(); message(`+${bn(added)} কয়েন যোগ হয়েছে। ধন্যবাদ!`); }
    else if (pending.length) message('পেমেন্ট এখনো শেষ হয়নি। শেষ হলে কয়েন নিজেই যোগ হবে।');
    else message('কেনা নিশ্চিত করা যায়নি। টাকা কাটা গেলে অ্যাপটা আবার খুললে কয়েন যোগ হবে।');
  } catch (e) { message('কেনা গেল না। আবার চেষ্টা করো।'); }
  finally { shopBusy = false; btn.disabled = false; }
}
// v62: bKash on the website. The player goes to bKash's own page to pay and comes back here; the coins
// are added only after the server has checked the payment with bKash, once per payment.
const BK_KEY = 'bk_pay';
async function buyBkash(pid, btn) {
  if (shopBusy || !pid || isNativeApp()) return;
  if (cloud.isGuest()) { message('bKash দিয়ে কেনার আগে Google বা ফোন নম্বর দিয়ে লগইন করো, যাতে কয়েন তোমার একাউন্টে থাকে আর অ্যাপেও একই একাউন্টে পাও।', () => openAuth('main')); return; }
  shopBusy = true; btn.disabled = true;
  try {
    const r = await cloud.bkash({ action: 'create', productId: pid });
    if (r.ok && /^https:\/\/[a-z0-9.-]*bka(sh)?\.(com|sh)\//i.test(r.url)) {
      netbar('bKash-এর পেজ খুলছে…', true, 8000);
      location.href = r.url;
      return;
    }
    message(r.reason === 'guest' ? 'bKash দিয়ে কেনার আগে Google বা ফোন নম্বর দিয়ে লগইন করো, যাতে কয়েন তোমার একাউন্টে থাকে আর অ্যাপেও একই একাউন্টে পাও।'
      : r.reason === 'off' || r.reason === 'not_set_up' ? 'bKash দিয়ে কেনা এখন বন্ধ আছে।'
      : r.reason === 'too_fast' ? 'একটু পরে আবার চেষ্টা করো।'
      : 'bKash-এর সাথে যোগাযোগ হলো না। একটু পরে আবার চেষ্টা করো।');
  } finally { shopBusy = false; btn.disabled = false; }
}
async function bkashCheck(pay, status, quiet) {
  store.set(BK_KEY, { id: pay, t: Date.now() });
  if (!quiet) netbar('bKash পেমেন্ট দেখা হচ্ছে…', true, 15000);
  const r = await cloud.bkash({ action: 'execute', paymentID: pay });
  if (!quiet) netbar('');
  if (r.ok) store.del(BK_KEY);
  if (r.ok && r.added) { sfx.coin(); confetti(); message(`bKash পেমেন্ট সফল! ${bn(r.added)} কয়েন যোগ হয়েছে।` + (r.trx ? `\nট্রানজেকশন: ${r.trx}` : '')); renderProfile(); return; }
  if (quiet) { if (r.reason === 'not_paid' || r.reason === 'unknown' || r.reason === 'failed' || r.reason === 'cancelled') store.del(BK_KEY); return; }
  if (r.ok && r.duplicate) { message('এই পেমেন্টের কয়েন আগেই যোগ হয়েছে।'); return; }
  if (r.reason === 'not_paid' || r.reason === 'cancelled' || r.reason === 'failed' || r.reason === 'unknown') {
    store.del(BK_KEY);
    message(status === 'cancel' || r.status === 'Cancelled' || r.reason === 'cancelled' ? 'bKash পেমেন্ট বাতিল হয়েছে, টাকা কাটা হয়নি।' : 'bKash পেমেন্ট হয়নি। টাকা কাটা গেলে ট্রানজেকশন আইডিসহ আমাদের জানাও।');
    return;
  }
  message(status === 'cancel' ? 'bKash পেমেন্ট বাতিল হয়েছে, টাকা কাটা হয়নি।' : 'পেমেন্ট এখনো শেষ হয়নি। টাকা কাটা গেলে পরে এই পেজটা আবার খুললে কয়েন নিজেই যোগ হবে।');
}
// v71: Online pay on the website. The player pays on the payment service's own page and comes back here;
// the coins are added only after the server has checked the payment, once per payment.
const OP_KEY = 'op_pay';
const OP_LOGIN = 'Online pay দিয়ে কেনার আগে Google বা ফোন নম্বর দিয়ে লগইন করো, যাতে কয়েন তোমার একাউন্টে থাকে আর অ্যাপেও একই একাউন্টে পাও।';
async function buyOnline(pid, btn) {
  if (shopBusy || !pid || isNativeApp()) return;
  if (cloud.isGuest()) { message(OP_LOGIN, () => openAuth('main')); return; }
  shopBusy = true; btn.disabled = true;
  try {
    const r = await cloud.onlinePay({ action: 'create', productId: pid });
    if (r.ok && /^https:\/\/[^/@\s]+\//i.test(r.url || '')) {
      netbar('Online pay-এর পেজ খুলছে…', true, 8000);
      location.href = r.url;
      return;
    }
    message(r.reason === 'guest' ? OP_LOGIN
      : r.reason === 'off' || r.reason === 'not_set_up' ? 'Online pay দিয়ে কেনা এখন বন্ধ আছে।'
      : r.reason === 'too_fast' ? 'একটু পরে আবার চেষ্টা করো।'
      : 'Online pay-এর সাথে যোগাযোগ হলো না। একটু পরে আবার চেষ্টা করো।');
  } finally { shopBusy = false; btn.disabled = false; }
}
async function onlineCheck(inv, trx, how, quiet) {
  store.set(OP_KEY, { inv, trx, t: Date.now() });
  if (!quiet) netbar('Online pay পেমেন্ট দেখা হচ্ছে…', true, 15000);
  const r = await cloud.onlinePay({ action: 'verify', invoice: inv, transactionId: trx });
  if (!quiet) netbar('');
  if (r.ok) store.del(OP_KEY);
  if (r.ok && r.added) { sfx.coin(); confetti(); message(`Online pay পেমেন্ট সফল! ${bn(r.added)} কয়েন যোগ হয়েছে।` + (r.trx ? `\nট্রানজেকশন: ${r.trx}` : '')); renderProfile(); return; }
  if (r.reason === 'unknown' || r.reason === 'failed' || r.reason === 'cancelled' || r.reason === 'used') store.del(OP_KEY);
  if (quiet) return;
  if (r.ok && r.duplicate) { message('এই পেমেন্টের কয়েন আগেই যোগ হয়েছে।'); return; }
  if (!trx || how === 'cancel') { store.del(OP_KEY); message('Online pay পেমেন্ট বাতিল হয়েছে। টাকা কাটা গেলে ট্রানজেকশন আইডিসহ আমাদের জানাও।'); return; }
  if (r.reason === 'used') { message('এই পেমেন্ট দিয়ে আগেই কয়েন নেওয়া হয়েছে।'); return; }
  message('পেমেন্ট এখনো শেষ হয়নি। টাকা কাটা গেলে পরে এই পেজটা আবার খুললে কয়েন নিজেই যোগ হবে।\nট্রানজেকশন: ' + trx);
}
async function onlineReturn() {
  if (isNativeApp()) return;
  const q = location.search || '';
  const inv = (q.match(/[?&]opay=(LA[0-9A-Z]{6,20})/) || [])[1];
  if (inv) {
    const trx = (q.match(/[?&]transactionId=([A-Za-z0-9_-]{4,80})/) || [])[1] || '';
    const how = (q.match(/[?&]op=(ok|cancel)/) || [])[1] || '';
    // the address goes back to normal at once, so a reload doesn't ask again
    const sp = new URLSearchParams(q.replace(/\?/g, '&'));
    ['opay', 'op', 'transactionId', 'paymentMethod', 'paymentAmount', 'paymentFee', 'status'].forEach(k => sp.delete(k));
    history.replaceState(history.state, '', location.pathname + (sp.toString() ? '?' + sp : '') + location.hash);
    if (!trx) { message('Online pay পেমেন্ট বাতিল হয়েছে। ভুল করে টাকা কাটা গেলে ট্রানজেকশন আইডিসহ আমাদের জানাও।'); return; }   // came back without paying
    if (!C.on()) { message('পেমেন্ট দেখতে সার্ভারের সাথে যোগাযোগ হলো না। একটু পরে পেজটা আবার খোলো।'); store.set(OP_KEY, { inv, trx, t: Date.now() }); return; }
    return onlineCheck(inv, trx, how, false);
  }
  // a payment that was still unfinished last time: look once more, quietly, for a day
  const old = store.get(OP_KEY);
  if (old && old.inv && old.trx && Date.now() - old.t < 86400e3 && C.on()) return onlineCheck(old.inv, old.trx, '', true);
  if (old) store.del(OP_KEY);
}
async function bkashReturn() {
  if (isNativeApp()) return;
  const pay = PARAMS.get('paymentID');
  if (pay) {
    const status = PARAMS.get('status') || '';
    // the address goes back to normal at once, so a reload doesn't ask bKash again
    const u = new URL(location.href);
    ['paymentID', 'status', 'signature', 'apiVersion'].forEach(k => u.searchParams.delete(k));
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    if (!/^[A-Za-z0-9_-]{6,80}$/.test(pay)) return;
    if (!C.on()) { message('পেমেন্ট দেখতে সার্ভারের সাথে যোগাযোগ হলো না। একটু পরে পেজটা আবার খোলো।'); store.set(BK_KEY, { id: pay, t: Date.now() }); return; }
    return bkashCheck(pay, status, false);
  }
  // a payment that was still unfinished last time: look once more, quietly, for a day
  const old = store.get(BK_KEY);
  if (old && old.id && Date.now() - old.t < 86400e3 && C.on()) return bkashCheck(old.id, '', true);
  if (old) store.del(BK_KEY);
}
// ---------- offer pop-ups from the admin panel (several at once, swipe between them) ----------
const PROMO_CTA = { shop: 'দোকানে যাও', online: 'খেলতে চলো', ai: 'AI-এর সাথে খেলো', friends: 'বন্ধুদের দেখো', daily: 'বোনাস নাও', none: 'ঠিক আছে' };
const promoShown = new Set();
let promoTimer = 0, promoTick = 0, promoAuto = 0, promoIdx = 0, promoItems = [];
function dayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
function promoList() {
  if (!C.on() || cloud.cfg('popups_enabled', true) === false) return [];
  const now = Date.now();
  return (cloud.live.popups || []).filter(p => p && p.title && (!p.ends_at || new Date(p.ends_at).getTime() > now));
}
function promoMax() { return Math.max(1, Math.min(10, parseInt(cloud.cfg('popup_max', 5), 10) || 5)); }
function promoDue() {
  const seen = store.get('promoSeen', {}) || {}, today = dayKey();
  return promoList().filter(p => !promoShown.has(p.id) && (p.show_mode === 'every' || (p.show_mode === 'once' ? !seen[p.id] : seen[p.id] !== today))).slice(0, promoMax());
}
function promoBadge() {
  const b = $('#qb-promo'); if (!b) return;
  const n = promoList().length;
  b.classList.toggle('hidden', !n);
  const e = $('#promo-badge'); e.textContent = bn(n); e.classList.toggle('hidden', n < 2);
}
function maybePromo() {
  promoBadge();
  if (promoTimer) return;
  promoTimer = setTimeout(() => {
    promoTimer = 0;
    if (curScreen !== 'home' || $$('.overlay:not(.hidden)').length) return;
    const list = promoDue();
    if (list.length) openPromo(list);
  }, 1400);
}
function promoLeft(end) {
  const ms = new Date(end).getTime() - Date.now();
  if (ms <= 0) return 'শেষ হয়ে গেছে';
  const d = Math.floor(ms / 864e5);
  if (d >= 1) return `আর ${bn(d)} দিন ${bn(Math.floor(ms % 864e5 / 36e5))} ঘণ্টা`;
  const t = Math.floor(ms / 1000), z = n => bn(String(n).padStart(2, '0'));
  return `শেষ হবে ${z(Math.floor(t / 3600))}:${z(Math.floor(t % 3600 / 60))}:${z(t % 60)}`;
}
function promoCard(p, i) {
  const theme = ['gold', 'purple', 'green', 'red', 'blue'].includes(p.theme) ? p.theme : 'gold';
  const img = /^https:\/\/[^\s"'<>]+$/.test(p.image_url || '') ? p.image_url : '';
  const sparks = Array.from({ length: 7 }, (_, k) => `<span class="pr-spark" style="--x:${8 + (k * 37) % 84}%;--y:${6 + (k * 53) % 70}%;--d:${(k * .37).toFixed(2)}s;--s:${10 + (k * 5) % 12}px">✦</span>`).join('');
  return `<div class="promo-slide" data-i="${i}"><article class="promo t-${theme}">
    <div class="pr-rays"></div><div class="pr-shine"></div>${sparks}
    ${p.badge ? `<em class="pr-badge">${esc(aT(p, 'badge'))}</em>` : ''}
    <div class="pr-art">${img ? `<img src="${esc(img)}" alt="" referrerpolicy="no-referrer" draggable="false">` : `<span class="pr-emoji">${esc(p.emoji || '🎁')}</span>`}</div>
    <h3>${esc(aT(p, 'title'))}</h3>
    ${p.body ? `<p>${esc(aT(p, 'body'))}</p>` : ''}
    ${p.ends_at ? `<span class="pr-timer" data-end="${esc(p.ends_at)}">⏳ ${promoLeft(p.ends_at)}</span>` : ''}
    <button class="pr-cta" data-i="${i}">${esc(aT(p, 'cta') || PROMO_CTA[p.action] || PROMO_CTA.none)}</button>
  </article></div>`;
}
function openPromo(list) {
  if (!list.length) return;
  promoItems = list;
  const seen = store.get('promoSeen', {}) || {}, today = dayKey();
  list.forEach(p => { promoShown.add(p.id); seen[p.id] = today; });
  store.set('promoSeen', seen);
  const track = $('#promo-track');
  track.innerHTML = list.map(promoCard).join('');
  track.querySelectorAll('img').forEach(im => { im.onerror = () => { const sp = document.createElement('span'); sp.className = 'pr-emoji'; sp.textContent = '🎁'; im.replaceWith(sp); }; });
  $('#promo-dots').innerHTML = list.map((_, i) => `<i data-i="${i}"></i>`).join('');
  $('#promo-nav').classList.toggle('hidden', list.length < 2);
  track.scrollLeft = 0;
  promoGo(0, true);
  overlay('promo', true);
  const wrap = $('#ov-promo .promo-wrap'); wrap.style.animation = 'none'; void wrap.offsetWidth; wrap.style.animation = '';
  clearInterval(promoTick);
  promoTick = setInterval(() => $$('#promo-track .pr-timer').forEach(t => { t.textContent = '⏳ ' + promoLeft(t.dataset.end); }), 1000);
  clearInterval(promoAuto);
  if (list.length > 1) promoAuto = setInterval(() => promoGo((promoIdx + 1) % promoItems.length), 6500);
}
function promoGo(i, instant) {
  promoIdx = Math.max(0, Math.min(promoItems.length - 1, i));
  const track = $('#promo-track');
  track.scrollTo({ left: promoIdx * track.clientWidth, behavior: instant ? 'auto' : 'smooth' });
  promoMark();
}
function promoMark() {
  $$('#promo-track .promo-slide').forEach((s, k) => s.classList.toggle('on', k === promoIdx));
  $$('#promo-dots i').forEach((d, k) => d.classList.toggle('on', k === promoIdx));
  $('#promo-prev').disabled = promoIdx === 0;
  $('#promo-next').disabled = promoIdx >= promoItems.length - 1;
}
function closePromo() { overlay('promo', false); clearInterval(promoTick); clearInterval(promoAuto); }
function promoStop() { clearInterval(promoAuto); }
function promoAct(p) {
  closePromo();
  sfx.click();
  const go = sel => { const b = $(sel); if (b && !b.classList.contains('hidden') && b.offsetParent !== null) b.click(); };
  if (p.action === 'shop') {
    openShop().then(() => {
      if (!p.product_id) return;
      const el = $$('#shop-list .pack').find(x => x.dataset.pid === p.product_id);
      if (el) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
    });
  } else if (p.action === 'online') go('[data-go="online"]');
  else if (p.action === 'ai') go('[data-go="bot"]');
  else if (p.action === 'friends') openFriends();
  else if (p.action === 'daily') claimDaily();
}
function bindPromo() {
  const track = $('#promo-track');
  let t = 0;
  track.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => { const i = Math.round(track.scrollLeft / Math.max(1, track.clientWidth)); if (i !== promoIdx) { promoIdx = i; promoMark(); } }, 60); }, { passive: true });
  track.addEventListener('pointerdown', promoStop, { passive: true });
  track.addEventListener('touchstart', promoStop, { passive: true });
  track.addEventListener('click', e => { const b = e.target.closest('.pr-cta'); if (b) promoAct(promoItems[+b.dataset.i]); });
  $('#promo-dots').onclick = e => { const d = e.target.closest('i'); if (d) { promoStop(); promoGo(+d.dataset.i); } };
  $('#promo-prev').onclick = () => { promoStop(); promoGo(promoIdx - 1); };
  $('#promo-next').onclick = () => { promoStop(); promoGo(promoIdx + 1); };
  $('#promo-x').onclick = () => { sfx.click(); closePromo(); };
  $('#ov-promo').addEventListener('click', e => { if (e.target.id === 'ov-promo') closePromo(); });
  $('#qb-promo').onclick = () => { sfx.unlock(); const l = promoList().slice(0, 10); if (l.length) openPromo(l); };
  window.addEventListener('resize', () => { if (!$('#ov-promo').classList.contains('hidden')) promoGo(promoIdx, true); });
}
// ---------- account: guest, Google, or email and password ----------
// v77: a small Play-style triangle for the Play Games button (drawn here, not Google's own logo)
const PG_LOGO = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3.8v16.4c0 .8.9 1.3 1.6.9l13.1-8.2c.6-.4.6-1.4 0-1.8L7.6 2.9C6.9 2.5 6 3 6 3.8z" fill="#fff"/></svg>';
const G_LOGO = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.6 13.2l7.9 6.2C12.4 13.6 17.7 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.2z"/><path fill="#FBBC05" d="M10.5 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.5 0 20.1 0 24s1 7.5 2.6 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
const okEmail = e => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e);
function normPhone(v) {
  let p = String(v || '').replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/[\s()-]/g, '');
  if (/^00/.test(p)) p = '+' + p.slice(2);
  if (/^01\d{9}$/.test(p)) p = '+88' + p;              // Bangladesh: 01XXXXXXXXX
  else if (/^8801\d{9}$/.test(p)) p = '+' + p;
  return /^\+[1-9]\d{7,14}$/.test(p) ? p : '';
}
function authErr(e) {
  const m = String((e && (e.message || e.code)) || e || '');
  if (/invalid login|invalid_credentials/i.test(m)) return 'ইমেইল বা পাসওয়ার্ড মেলেনি।';
  if (/not confirmed|email_not_confirmed/i.test(m)) return 'ইমেইলটা এখনো নিশ্চিত হয়নি। ইমেইলে পাঠানো লিংকটা চাপো।';
  if (/already (been )?registered|already exists|email_exists|user_already_exists/i.test(m)) return 'এই ইমেইলে আগেই একাউন্ট আছে। Google বা ফোন বোতাম চাপলেই সেই একাউন্টে ঢুকবে।';
  if (/manual linking|linking.*disabled/i.test(m)) return 'Google যুক্ত করা এখনো চালু হয়নি। অ্যাডমিনকে Supabase-এ "manual linking" চালু করতে হবে।';
  if (/provider is not enabled|unsupported provider/i.test(m)) return 'Google লগইন এখনো চালু হয়নি। অ্যাডমিনকে Supabase-এ Google চালু করতে হবে।';
  if (/rate limit|too many|security purposes/i.test(m)) return 'একটু পরে আবার চেষ্টা করো, অনেকবার চাওয়া হয়েছে।';
  if (/password.*(at least|short|weak)/i.test(m)) return 'পাসওয়ার্ড আরো লম্বা আর শক্ত দাও (অন্তত ৮ অক্ষর)।';
  if (/otp_expired|token has expired|invalid.*(otp|token)|otp.*invalid/i.test(m)) return 'কোড মেলেনি বা পুরোনো হয়ে গেছে। আবার কোড পাঠাও।';
  if (/phone_provider_disabled|phone.*(provider|signups).*(disabled|not enabled)|sms_send_failed|unsupported phone provider/i.test(m)) return 'ফোনে কোড পাঠানো এখনো চালু হয়নি। অ্যাডমিনকে Supabase-এ SMS চালু করতে হবে।';
  if (/invalid phone|phone.*invalid/i.test(m)) return 'ফোন নম্বরটা ঠিক নেই। দেশের কোডসহ আবার লেখো।';
  if (/SMS not sent|SMS gateway|send_sms|hook/i.test(m)) return 'কোড পাঠানো গেল না। একটু পরে আবার চেষ্টা করো।';
  if (/signups not allowed for otp|user not found/i.test(m)) return 'এই নম্বরে কোনো একাউন্ট পাওয়া গেল না।';
  if (m === 'browser') return 'Google খোলার জন্য ব্রাউজার খোলা গেল না। আবার চেষ্টা করো।';
  if (/fetch|network/i.test(m)) return 'ইন্টারনেট সংযোগ দেখো, তারপর আবার চেষ্টা করো।';
  return 'হলো না: ' + m.slice(0, 120);
}
function renderAccountCard() {
  const card = $('#acc-card');
  if (!card) return;
  const on = C.on();
  card.classList.toggle('hidden', !on);
  if (!on) return;
  const a = cloud.account();
  card.classList.toggle('saved', !a.guest);
  if (a.guest) {
    // v77: one compact row: what it means, and one button that opens the ways to sign in
    card.innerHTML = `<span class="ai">🛡️</span><span class="at"><b>অতিথি হিসেবে খেলছো</b>${a.pendingEmail ? `${esc(a.pendingEmail)}-এ পাঠানো লিংকটা চাপো` : 'ফোন বদলালে কয়েন হারাতে পারো'}</span><button id="acc-open" class="acc-go">সেভ করো</button>`;
    card.querySelector('#acc-open').onclick = () => { sfx.click(); openAuth('main'); };
  } else {
    card.innerHTML = `<span class="ai">${a.google ? G_LOGO : a.email ? '✉️' : '📱'}</span><span class="at"><b>${esc(a.email || a.name || a.phone || 'একাউন্ট')}</b><span class="acc-ok">✓ সেভ করা</span> ${a.google ? 'Google দিয়ে লগইন' : a.email ? 'ইমেইল দিয়ে লগইন' : 'ফোন নম্বর দিয়ে লগইন'}</span><button id="acc-out">লগআউট</button>`;
    card.querySelector('#acc-out').onclick = async () => {
      if (!(await ask('লগআউট করবে? এই ফোনে নতুন অতিথি হিসেবে শুরু হবে। আবার লগইন করলে তোমার কয়েন আর লেভেল ফিরে পাবে।', { ok: 'লগআউট', icon: '👋' }))) return;
      googleOneTap.nativeSignOut(); googleOneTap.webSignOut();
      cloud.signOut();
    };
  }
  const del = document.createElement('button');
  del.className = 'acc-del'; del.id = 'acc-del'; del.textContent = 'একাউন্ট মুছে ফেলো';
  del.onclick = async () => {
    if (!(await ask('তোমার একাউন্ট, কয়েন, লেভেল, বন্ধু আর খেলার সব হিসাব চিরতরে মুছে যাবে। কেনা কয়েনও ফেরত আসবে না। মুছে ফেলবে?', { ok: 'মুছে ফেলো', icon: '⚠️', danger: true }))) return;
    const word0 = await ask('নিশ্চিত হতে নিচে "মুছে ফেলো" লেখো', { ok: 'মুছে ফেলো', icon: '⚠️', danger: true, input: '' });
    // v87: the word may be typed in the player's language too
    const word = word0 != null && [tr('মুছে ফেলো'), 'মুছে ফেলো'].some(w => word0.trim().toLowerCase() === w.toLowerCase()) ? 'মুছে ফেলো' : word0;
    if ((word || '').trim() !== 'মুছে ফেলো' && (word || '').trim().toUpperCase() !== 'DELETE') { netbar('একাউন্ট মোছা হয়নি', false, 2500); return; }
    try { await cloud.deleteAccount(); } catch (e) { message(cloudErr(e)); }
  };
  card.appendChild(del);
}
let authBusy = false;
function authSheet(html, wire) {
  const box = $('#auth-sheet');
  box.innerHTML = html;
  box.style.animation = 'none'; void box.offsetWidth; box.style.animation = '';
  overlay('auth', true);
  box.querySelectorAll('[data-x]').forEach(b => b.onclick = () => overlay('auth', false));
  box.querySelectorAll('.pw-wrap button').forEach(b => b.onclick = () => { const i = b.previousElementSibling; i.type = i.type === 'password' ? 'text' : 'password'; b.textContent = i.type === 'password' ? 'দেখাও' : 'লুকাও'; });
  wire && wire(box);
}
async function authRun(box, btn, fn) {
  if (authBusy) return;
  authBusy = true; btn.disabled = true;
  const err = box.querySelector('.auth-err'); if (err) err.textContent = '';
  try { await fn(); } catch (e) { if (err) err.textContent = authErr(e); else message(authErr(e)); }
  finally { authBusy = false; btn.disabled = false; }
}
const PW = (id, ph, auto) => `<span class="pw-wrap"><input id="${id}" type="password" minlength="8" autocomplete="${auto}" placeholder="${ph}"><button type="button">দেখাও</button></span>`;
function openAuth(view = 'main', opt = {}) {
  if (!C.on()) { message('অনলাইন সার্ভারের সাথে যুক্ত হলে একাউন্ট খোলা যাবে।'); return; }
  const guest = cloud.isGuest();
  const google = !isNativeApp() || nativeAuth.available() || (googleOneTap.native() && !!gClient());
  const on = k => cloud.cfg(k, false) === true || cloud.cfg(k, false) === 'true';
  const phone = on('phone_login_enabled');
  // v39: only Google and phone number. An email account made before v39 can still sign in
  // (never sign up) through a small link, only while the admin keeps old_email_login_enabled on.
  const oldEmail = on('old_email_login_enabled');
  if (view === 'main') {
    // v53: one clear choice. Google opens Android's own account picker in the app (no browser),
    // and is both sign-up and log-in: a new Google user gets an account on the spot.
    // v77: Play Games (the app only, once it is set up) opens the same account as Google
    const pgames = isNativeApp() && pgOn && !!gClient();
    const none = !google && !phone && !pgames;
    const lv = levelOf(PROFILE);
    authSheet(`<button class="au-x" data-x aria-label="বন্ধ করো">✕</button>
      <div class="au-top"><span class="au-av">${avHTML(PROFILE.avatar, myPhoto())}<i>${bn(lv.level)}</i></span>
        <span class="au-tt"><h3>${guest ? 'তোমার খেলা সেভ করো' : 'তুমি লগইন করা আছো'}</h3>
        <p class="lead">${none ? 'লগইন এখনো চালু হয়নি। এই ফোনে খেলা চালিয়ে যাও, কিছু হারাবে না।' : guest ? 'এক চাপে খাতা খোলা আর লগইন, দুটোই।' : 'অন্য খাতায় যেতে চাইলে নিচে বাছো।'}</p></span></div>
      ${guest && !none ? `<div class="au-perks"><span><i class="coin"></i>কয়েন সেভ</span><span><i>📱</i>যেকোনো ফোনে</span><span><i>👥</i>বন্ধুরা থাকবে</span></div>` : ''}
      <div class="au-list">
      ${google ? `<button class="g-btn au-big" id="au-google">${G_LOGO}<span><b>Google দিয়ে চালিয়ে যাও</b><small>নতুন হলে খাতা খুলবে, আগে থাকলে লগইন</small></span></button>` : ''}
      ${pgames ? `<button class="pg-btn au-big" id="au-pgames">${PG_LOGO}<span><b>Google Play Games দিয়ে</b><small>নতুন হলে খাতা খুলবে, আগে থাকলে লগইন</small></span></button>` : ''}
      ${phone ? `<button class="ph-btn au-big" id="au-phone"><span class="ph-ic">📱</span><span><b>ফোন নম্বর দিয়ে</b><small>নতুন হলে খাতা খুলবে, আগে থাকলে লগইন</small></span></button>` : ''}
      </div>
      <p class="auth-err"></p>
      ${google || pgames ? '<p class="auth-fine">🔒 আমরা শুধু তোমার নাম আর ইমেইল পাই, পাসওয়ার্ড কখনো না।</p>' : ''}
      ${oldEmail ? '<button class="link" id="au-email">আগে ইমেইলে একাউন্ট খুলেছিলে? এখানে ঢোকো</button>' : ''}
      <button class="link au-later" data-x>পরে করব</button>`, box => {
      const pgb = box.querySelector('#au-pgames');
      if (pgb) pgb.onclick = () => authRun(box, pgb, async () => {
        let code = '';
        try { code = await providers.playgames.serverCode(gClient()); }
        catch (e) { if (/cancel/i.test(String(e && (e.message || e)))) return; throw new Error('Play Games খোলা গেল না। একটু পরে আবার চেষ্টা করো।'); }
        if (!code) return;
        const r = await cloud.playGames(code);
        if (!r.ok) throw new Error(r.reason === 'not_set_up' ? 'Play Games দিয়ে লগইন এখনো চালু হয়নি।' : 'Play Games দিয়ে লগইন হলো না। একটু পরে আবার চেষ্টা করো।');
        await googleDone({ token: r.idToken, nonce: undefined, name: r.name || '' }, { switchOk: true, from: 'button' });
      });
      const g = box.querySelector('#au-google');
      if (g) g.onclick = () => authRun(box, g, async () => {
        // the app with a client id: Android's account sheet, the token goes straight to Supabase
        if (googleOneTap.native() && gClient() && !gNativeBroken()) {
          let r = null, failed = false;
          try { r = await googleOneTap.nativeSignIn(gClient(), false); } catch (e) { console.warn('google sheet', e); failed = true; gNativeFailed(e); const er = box.querySelector('.auth-err'); if (er) er.textContent = 'ব্রাউজারে Google খুলছে…'; }
          // v81: one button does both: a Google account that already has a game account signs straight in to it
          if (r) { await googleDone(r, { switchOk: true, from: 'button' }); return; }
          if (!failed) return;   // the player closed Google's sheet
          // v58: Android's sheet refused (for example the app's fingerprint isn't added in Google Cloud yet): use the browser instead
        }
        // v94: in the browser a guest is joined to Google only when they have something to keep. A new guest with
        // nothing yet goes straight to Google sign-in: one account pick, not "join, already has an account, pick again"
        store.set('linking', 'google');
        try { await (guest && guestHasProgress() ? cloud.linkGoogle() : cloud.signInGoogle()); } catch (e) { store.del('linking'); throw e; }
      });
      const em = box.querySelector('#au-email');
      if (em) em.onclick = () => openAuth('login');
      const ph = box.querySelector('#au-phone');
      if (ph) ph.onclick = () => openAuth('phone');
    });
  } else if (view === 'phone') {
    authSheet(`<div class="auth-hero">📱</div><h3>ফোন নম্বর দিয়ে</h3>
      <p class="lead">নম্বরে একটা ৬ সংখ্যার কোড SMS-এ যাবে। ${guest ? 'এখনকার কয়েন আর লেভেল থেকে যাবে।' : ''}</p>
      <label>ফোন নম্বর<input id="au-phone-in" type="tel" inputmode="tel" autocomplete="tel" placeholder="01XXXXXXXXX" value="${esc(opt.phone || '')}"></label>
      <p class="auth-fine">বাংলাদেশের নম্বর হলে 01 দিয়ে লেখো; অন্য দেশের হলে + আর দেশের কোড দিয়ে।</p>
      <p class="auth-err"></p>
      <button class="primary" id="au-go">কোড পাঠাও</button>
      <button data-x>বাতিল</button>`, box => {
      const go = box.querySelector('#au-go');
      go.onclick = () => authRun(box, go, async () => {
        const num = normPhone(box.querySelector('#au-phone-in').value);
        if (!num) throw new Error('ঠিক ফোন নম্বর দাও');
        let mode = 'add';
        try { await cloud.addPhone(num); }
        catch (e) {
          // the number already has an account: sign in to it with the code instead
          if (!/phone_exists|already (been )?registered|already exists|user_already_exists/i.test(String(e && (e.code || e.message)))) throw e;
          await cloud.phoneCode(num);
          mode = 'login';
        }
        openAuth('code', { phone: num, mode });
      });
    });
  } else if (view === 'code') {
    const { phone: num, mode } = opt;
    authSheet(`<div class="auth-hero">💬</div><h3>কোড দাও</h3>
      <p class="lead">${esc(num)}-এ পাঠানো ৬ সংখ্যার কোড লেখো।${mode === 'login' ? ' এই নম্বরে আগে থেকেই একাউন্ট আছে: কোড দিলে সেই একাউন্টে ঢুকবে।' : ''}</p>
      <label>কোড<input id="au-code" type="text" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="১২৩৪৫৬" class="otp-in"></label>
      <p class="auth-err"></p>
      <button class="primary" id="au-go">ঠিক আছে</button>
      <button class="link" id="au-again" disabled>আবার কোড পাঠাও</button>
      <button data-x>বাতিল</button>`, box => {
      const go = box.querySelector('#au-go'), again = box.querySelector('#au-again'), inp = box.querySelector('#au-code');
      let left = 60;
      const tick = () => { if (!box.contains(again)) return; again.disabled = left > 0; again.textContent = left > 0 ? `আবার কোড পাঠাও (${bn(left)})` : 'আবার কোড পাঠাও'; if (left-- > 0) setTimeout(tick, 1000); };
      tick();
      inp.oninput = () => { inp.value = inp.value.replace(/[০-৯]/g, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/\D/g, '').slice(0, 6); if (inp.value.length === 6) go.click(); };
      again.onclick = () => authRun(box, again, async () => { if (mode === 'login') await cloud.phoneCode(num); else await cloud.addPhone(num); left = 60; tick(); });
      go.onclick = () => authRun(box, go, async () => {
        const code = inp.value.trim();
        if (!/^\d{6}$/.test(code)) throw new Error('৬ সংখ্যার কোড দাও');
        if (mode === 'login') { await cloud.verifyPhoneLogin(num, code); return; }   // the page reloads into that account
        await cloud.verifyAddPhone(num, code);
        sfx.coin(); renderProfile();
        authSheet(`<div class="auth-hero">✅</div><h3>হয়ে গেছে</h3><p class="auth-ok">${esc(num)} নম্বর তোমার একাউন্টে যুক্ত হলো। অন্য ফোনে এই নম্বর দিয়ে ঢুকলে তোমার কয়েন আর লেভেল পাবে।</p><button class="primary" data-x>ঠিক আছে</button>`);
      });
    });
  } else if (view === 'new' || view === 'login') {
    const isNew = false;   // v39: no new email accounts
    authSheet(`<h3>আগের ইমেইল একাউন্টে ঢোকো</h3>
      <label>ইমেইল<input id="au-mail" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="${esc(opt.email || '')}"></label>
      ${isNew ? '<p class="lead">ইমেইলে একটা লিংক যাবে। লিংক চাপলে এখানে ফিরে পাসওয়ার্ড দেবে। এখনকার কয়েন আর লেভেল থেকে যাবে।</p>'
        : `<label>পাসওয়ার্ড${PW('au-pass', 'তোমার পাসওয়ার্ড', 'current-password')}</label>${guest && (PROFILE.stats.played || 0) > 0 ? '<p class="auth-fine">লগইন করলে এই ফোনের অতিথি হিসাব ছেড়ে ওই একাউন্টে ঢুকবে।</p>' : ''}`}
      <p class="auth-err"></p>
      <button class="primary" id="au-go">${isNew ? 'লিংক পাঠাও' : 'লগইন'}</button>
      ${isNew ? '' : '<button class="link" id="au-forgot">পাসওয়ার্ড ভুলে গেছো?</button>'}
      <button data-x>বাতিল</button>`, box => {
      box.querySelectorAll('.auth-tabs button').forEach(b => b.onclick = () => openAuth(b.dataset.v, { email: box.querySelector('#au-mail').value.trim() }));
      const go = box.querySelector('#au-go');
      const f = box.querySelector('#au-forgot');
      if (f) f.onclick = () => openAuth('forgot', { email: box.querySelector('#au-mail').value.trim() });
      go.onclick = () => authRun(box, go, async () => {
        const email = box.querySelector('#au-mail').value.trim().toLowerCase();
        if (!okEmail(email)) throw new Error('ঠিক ইমেইল ঠিকানা দাও');
        if (isNew) {
          await cloud.addEmail(email);
          store.set('needPass', email);
          authSheet(`<div class="auth-hero">📬</div><h3>ইমেইল দেখো</h3><p class="auth-ok">${esc(email)}-এ একটা লিংক পাঠানো হয়েছে। লিংকটা চাপলে এখানে ফিরে পাসওয়ার্ড ঠিক করবে। ইনবক্সে না পেলে স্প্যাম ফোল্ডার দেখো।</p><button class="primary" data-x>ঠিক আছে</button>`);
        } else {
          const pass = box.querySelector('#au-pass').value;
          if (pass.length < 6) throw new Error('পাসওয়ার্ড দাও');
          await cloud.signInEmail(email, pass);   // the page reloads into that account
        }
      });
    });
  } else if (view === 'forgot') {
    authSheet(`<div class="auth-hero">🔑</div><h3>পাসওয়ার্ড ভুলে গেছো?</h3><p class="lead">তোমার ইমেইলে নতুন পাসওয়ার্ড দেওয়ার লিংক যাবে।</p>
      <label>ইমেইল<input id="au-mail" type="email" inputmode="email" autocomplete="email" value="${esc(opt.email || '')}"></label>
      <p class="auth-err"></p><button class="primary" id="au-go">লিংক পাঠাও</button><button data-x>বাতিল</button>`, box => {
      const go = box.querySelector('#au-go');
      go.onclick = () => authRun(box, go, async () => {
        const email = box.querySelector('#au-mail').value.trim().toLowerCase();
        if (!okEmail(email)) throw new Error('ঠিক ইমেইল ঠিকানা দাও');
        await cloud.resetPassword(email);
        authSheet(`<div class="auth-hero">📬</div><h3>লিংক পাঠানো হয়েছে</h3><p class="auth-ok">${esc(email)}-এ একাউন্ট থাকলে নতুন পাসওয়ার্ডের লিংক যাবে। লিংক চাপলে এখানে ফিরে নতুন পাসওয়ার্ড দেবে। স্প্যাম ফোল্ডারও দেখো।</p><button class="primary" data-x>ঠিক আছে</button>`);
      });
    });
  } else if (view === 'newpass') {
    authSheet(`<div class="auth-hero">🔒</div><h3>${opt.recovery ? 'নতুন পাসওয়ার্ড দাও' : 'পাসওয়ার্ড ঠিক করো'}</h3>
      <p class="lead">${opt.recovery ? 'এটা দিয়ে পরের বার লগইন করবে।' : 'ইমেইল নিশ্চিত হয়েছে। এখন একটা পাসওয়ার্ড দাও, যেটা দিয়ে অন্য ফোনে লগইন করবে।'}</p>
      <label>নতুন পাসওয়ার্ড (অন্তত ৮ অক্ষর)${PW('au-p1', '', 'new-password')}</label>
      <label>আবার লেখো${PW('au-p2', '', 'new-password')}</label>
      <p class="auth-err"></p><button class="primary" id="au-go">সেভ করো</button><button data-x>পরে</button>`, box => {
      const go = box.querySelector('#au-go');
      go.onclick = () => authRun(box, go, async () => {
        const a = box.querySelector('#au-p1').value, b = box.querySelector('#au-p2').value;
        if (a.length < 8) throw new Error('পাসওয়ার্ড অন্তত ৮ অক্ষরের দাও');
        if (a !== b) throw new Error('দুইবার একই পাসওয়ার্ড লেখো');
        await cloud.setPassword(a);
        store.del('needPass');
        authSheet(`<div class="auth-hero">✅</div><h3>হয়ে গেছে</h3><p class="auth-ok">পাসওয়ার্ড সেভ হয়েছে। অন্য ফোনে এই ইমেইল আর পাসওয়ার্ড দিয়ে লগইন করলে তোমার কয়েন আর লেভেল পাবে।</p><button class="primary" data-x>ঠিক আছে</button>`);
        renderProfile();
      });
    });
  } else if (view === 'exists') {
    authSheet(`<div class="auth-hero">👤</div><h3>এই Google একাউন্ট আগেই খোলা</h3>
      <p class="lead">ওই একাউন্টে ঢুকলে সেখানকার কয়েন আর লেভেল পাবে। এই ফোনের অতিথি হিসাব ছেড়ে যাবে।</p>
      <p class="auth-err"></p>
      <button class="g-btn" id="au-google">${G_LOGO}ওই একাউন্টে ঢোকো</button><button data-x>এখানেই থাকি</button>`, box => {
      const g = box.querySelector('#au-google');
      g.onclick = () => authRun(box, g, async () => {
        const t = opt.token ? opt : null;
        if (t) { await cloud.googleToken(t.token, t.nonce, { switchOk: true }); return; }
        if (googleOneTap.native() && gClient() && !gNativeBroken()) { let r = null; try { r = await googleOneTap.nativeSignIn(gClient(), false); } catch (e) { gNativeFailed(e); } if (r) { await cloud.googleToken(r.token, r.nonce, { switchOk: true }); return; } if (!gNativeBroken()) return; }
        await cloud.signInGoogle();
      });
    });
  }
}
// ---------- v53: Google in one tap, and by itself for players who signed in before ----------
const gClient = () => { const v = String(cloud.cfg('google_client_id', '') || '').trim(); return CLIENT_RX.test(v) ? v : ''; };
const gAutoOn = () => { const v = cloud.cfg('google_auto_login', true); return v !== false && v !== 'false'; };
let gTried = false;
async function googleDone(r, { switchOk, from }) {
  store.set('linking', 'google');
  try {
    const res = await cloud.googleToken(r.token, r.nonce, { switchOk });
    if (res && res.linked) {
      if (!PROFILE.name && r.name) { PROFILE.name = r.name.slice(0, 16); saveProfile(PROFILE); cloud.saveProfile({ name: PROFILE.name }).catch(() => {}); }
      store.del('linking');
      overlay('auth', false);
      sfx.coin();
      netbar('Google যুক্ত হয়েছে, তোমার কয়েন সেভ থাকবে', true, 3500);
      renderAccountCard(); refreshHome();
    }
  } catch (e) {
    store.del('linking');
    if (e && e.code === 'identity_already_exists') { openAuth('exists', r); return; }
    if (from === 'auto') { console.warn('google', e); return; }
    throw e;
  }
}
// a guest on the menu: returning players go straight in; a player with a game behind them is offered
// Google's own one-tap box (app: Android's sheet, at most every 3 days; website: Google's box, which
// Google itself holds back after a "no")
// v85: when Android's own Google sheet refuses this app (Google Cloud doesn't know the app's signing key yet),
// this phone remembers it for this app version and goes straight to Google in the browser: one account pick,
// not two in a row. A new app version tries Android's sheet again.
// v87: the memory also holds the client id and lasts a day, so once the owner fixes Google Cloud or the client id
// in the admin panel, Android's own sheet is tried again without waiting for a new app version
// v94: a guest has something to keep: games played, levels or more coins than a new player gets
function guestHasProgress() {
  const p = cloud.profile || {}, local = (PROFILE.stats && PROFILE.stats.played) | 0;
  return (p.played | 0) > 0 || (p.xp | 0) > 0 || local > 0 || (PROFILE.xp | 0) > 0 || (p.coins | 0) > (+cloud.cfg('start_coins', 500) || 500) + 150;
}
const gNativeKey = () => (appInfo.info.version || '') + ':' + (appInfo.info.build | 0) + ':' + gClient();
const gNativeBroken = () => { const f = store.get('gnfail'); return !!f && f.v === gNativeKey() && Date.now() - (+f.t || 0) < 864e5; };
function gNativeFailed(e) { store.set('gnfail', { v: gNativeKey(), why: String((e && (e.message || e.code)) || e).slice(0, 120), t: Date.now() }); }
async function autoGoogle() {
  if (gTried || !C.on() || !cloud.isGuest() || !gClient() || !gAutoOn() || curScreen !== 'home') return;
  if ($$('.overlay:not(.hidden)').length) return;
  gTried = true;
  const played = (PROFILE.stats && PROFILE.stats.played) || 0;
  try {
    if (googleOneTap.native() && !gNativeBroken()) {
      let r = await googleOneTap.nativeSignIn(gClient(), true);   // only accounts that signed in here before
      if (!r && played > 0 && Date.now() - (+store.get('gAsk') || 0) > 3 * 864e5 && curScreen === 'home' && !$$('.overlay:not(.hidden)').length) {
        store.set('gAsk', Date.now());
        r = await googleOneTap.nativeSignIn(gClient(), false);
      }
      if (r) await googleDone(r, { switchOk: played === 0, from: 'auto' });
    } else if (!isNativeApp()) {
      await googleOneTap.webPrompt(gClient(), { auto: true, context: played > 0 ? 'use' : 'signin', onToken: r => googleDone(r, { switchOk: played === 0, from: 'auto' }).catch(() => {}) });
    }
  } catch (e) { console.warn('google auto', e); }
}
// v81: Google came back with an error. When the Google account (or its email) already has a game account,
// the one Google button signs straight in to that account (the guest's play on this phone is left), once.
function handleAuthNote() {
  const n = cloud.authNote;
  if (!n) return;
  cloud.authNote = null; store.del('linking');
  if (/identity_already_exists|email_exists|already.*linked|already exists|already (been )?registered/i.test(n.code + ' ' + n.text)) {
    if (!store.get('gswitch')) { store.set('gswitch', Date.now()); netbar('তোমার আগের খাতায় ঢোকানো হচ্ছে…', true, 4000); cloud.signInGoogle().catch(e => { store.del('gswitch'); message(authErr(e)); }); return; }
    store.del('gswitch');
    openAuth('exists');
  } else if (!/access_denied/i.test(n.code)) message(authErr({ message: n.text || n.code }));
}
function afterAccountReady() {
  const a = cloud.account();
  if (!a.guest) store.del('gswitch');
  if (store.get('linking') && !a.guest) {
    store.del('linking');
    if (!PROFILE.name && a.name) { PROFILE.name = a.name.slice(0, 16); saveProfile(PROFILE); cloud.saveProfile({ name: PROFILE.name }).catch(() => {}); }
    netbar(a.google ? 'Google যুক্ত হয়েছে, তোমার কয়েন সেভ থাকবে' : 'লগইন হয়েছে', true, 3500);
  }
  if (cloud.authNote) handleAuthNote();
  if (cloud.recovery) { cloud.recovery = false; openAuth('newpass', { recovery: true }); return; }
  const need = store.get('needPass');
  if (need && !a.guest && a.email && a.email.toLowerCase() === String(need).toLowerCase()) openAuth('newpass');
  refreshHome(); renderAccountCard();
  setTimeout(autoGoogle, 1200);   // v53
}
// ---------- the cobra jumps out of the screen at the player (original drawing) ----------
async function cloudStart() {
  if (!cloud.enabled) return;
  cloud.on('authnote', () => handleAuthNote());   // v81: the app's browser sign-in came back with an error
  cloud.on('profile', p => { cloudProfile(p); renderEntry(false); });
  cloud.on('ready', () => {
    cloudUI(); notesBadge(); afterAccountReady();
    // purchases that were paid but not yet counted (for example the app closed)
    if (billing.available()) billing.pending().then(l => l.length && verifyPurchases(l).then(n => n && netbar(`+${bn(n)} কয়েন যোগ হয়েছে`, true, 3500)));
    startPush();
  });
  cloud.on('live', () => { applyFlags(); renderEntry(); renderEvent(); renderLiveCount(); maybePromo(); if (isNativeApp()) { startAds(); checkAppUpdate(); } });
  cloud.on('error', e => {
    const why = ((e && e.step) ? '[' + e.step + '] ' : '') + String((e && e.message) || e || '').slice(0, 300);
    if (PARAMS.has('debug')) message('অনলাইন সার্ভারের সাথে যুক্ত হওয়া যায়নি:\n' + why);
    else netbar('অনলাইন সার্ভারের সাথে যুক্ত হওয়া যায়নি, অফলাইনে চলছে', false, 3500);
  });
  cloud.on('recovery', () => openAuth('newpass', { recovery: true }));
  cloud.on('account', () => { refreshHome(); renderAccountCard(); });
  cloud.on('notes', () => notesBadge());
  cloud.on('note', n => onNote(n));
  cloud.on('banned', () => { cloudUI(); message('তোমার অনলাইন একাউন্ট বন্ধ করা হয়েছে।' + (botModeOn() || localOn() ? ' তুমি ' + [botModeOn() && 'AI-এর সাথে', localOn() && 'এক ফোনে'].filter(Boolean).join(' আর ') + ' খেলতে পারবে।' : '')); });
  cloud.on('roomClosed', ({ code, reason }) => {
    if (!S || S.code !== code) return;
    store.del('host');
    endSession();
    message('এই রুমটা বন্ধ করে দেওয়া হয়েছে।' + (reason ? '\n' + reason : ''), goHome);
  });
  // the Android app: Google's sign-in comes back as a link into the app
  nativeAuth.onLink(url => cloud.finishNativeAuth(url).catch(e => message(authErr(e))));
  await cloud.start({ name: PROFILE.name, avatar: PROFILE.avatar, platform: isNativeApp() ? 'android' : 'web' });
  refreshTurn();
  bkashReturn().catch(() => {});   // v62
  onlineReturn().catch(() => {});   // v71
}
// v49: notifications from the admin (offers, events, news) in the Android app. The phone asks the
// player only after their first game, not on the first screen. A tap opens the page it names.
let pushStarted = false;
// v50: the player can turn notifications off (and back on) in settings; off is remembered on the phone
const NOTIF_KEY = 'ludo:notif';
const notifOff = () => { try { return localStorage.getItem(NOTIF_KEY) === 'off'; } catch { return false; } };
const pushCan = () => isNativeApp() && C.on() && cloud.cfg('push_enabled', true) !== false && push.available(appInfo.info);
async function startPush(force) {
  if ((pushStarted && !force) || !isNativeApp() || !C.on() || cloud.cfg('push_enabled', true) === false || notifOff()) return;
  if (!force && !(PROFILE.stats && PROFILE.stats.played > 0)) return;
  const info = await appInfo.get();
  if (!push.available(info)) return;
  pushStarted = true;
  const r = await push.start({ onToken: t => { if (notifOff()) return; cloud.rpc('set_push_token', { p_token: t }).catch(() => {}); renderSettings(); }, onOpen: openFromPush });
  renderSettings();
  return r;
}
async function setNotif(on) {
  try { localStorage.setItem(NOTIF_KEY, on ? 'on' : 'off'); } catch {}
  if (on) {
    const r = await startPush(true);
    if (r === 'denied') { try { localStorage.setItem(NOTIF_KEY, 'off'); } catch {} message('ফোন নোটিফিকেশন বন্ধ করে রেখেছে। ফোনের সেটিংস > অ্যাপ > লুডু আড্ডা > নোটিফিকেশন থেকে চালু করে আবার চেষ্টা করো।'); }
  } else {
    await push.stop();
    cloud.rpc('set_push_token', { p_token: '' }).catch(() => {});
  }
  renderSettings();
}
const PUSH_ROUTES = ['shop', 'closet', 'friends', 'notes', 'profile', 'online'];
function openFromPush(d) {
  if (!d) return;
  if (d.room) { joinInvite(String(d.room).toUpperCase().slice(0, 5)); return; }
  const r = String(d.route || '');
  if (PUSH_ROUTES.includes(r) && curScreen !== 'game') location.hash = '#/' + r;
}

// v48: a newer Android app is out: say so once on the menu, never in a game, and never hold up play
let updChecked = false, updWaiting = null;
async function checkAppUpdate() {
  if (updChecked || !isNativeApp() || !CONFIG.UPDATE_INFO) return;
  updChecked = true;
  if (cloud.cfg('app_update_on', true) === false) return;
  const info = await appInfo.get();
  if (!info || !(info.build > 0)) return;
  if (info.store === 'play') return;   // Play Store build: Play itself updates the app
  const v = await appUpdate.latest(CONFIG.UPDATE_INFO);
  if (!v || v.code <= info.build) return;
  const later = store.get('upd_later', null);
  if (later && later.code === v.code && Date.now() < later.until) return;
  updWaiting = v;
  showUpdate();
}
function showUpdate() {
  const v = updWaiting;
  if (!v || curScreen !== 'home' || !$$('.overlay:not(.hidden)').every(o => o.id === 'ov-promo')) return;
  if (!$('#ov-promo').classList.contains('hidden')) overlay('promo', false);
  updWaiting = null;
  const fromStore = cloud.cfg('app_update_store', false) === true;
  $('#upd-name').textContent = v.name ? 'লুডু আড্ডা ' + v.name : 'লুডু আড্ডার নতুন সংস্করণ';
  $('#upd-how').textContent = fromStore ? 'Play Store খুলবে, সেখানে "Update" চাপো।' : 'ফাইলটা নামবে। নামা শেষে খুলে "Install" চাপো। তোমার কয়েন আর খেলা যেমন আছে তেমনই থাকবে।';
  overlay('update', true);
  $('#upd-go').onclick = () => { overlay('update', false); appUpdate.open(fromStore ? (CONFIG.PLAY_URL || v.apk) : v.apk); };
  $('#upd-later').onclick = () => { overlay('update', false); store.set('upd_later', { code: v.code, until: Date.now() + 24 * 3600e3 }); };
}

// v45: ads follow the admin panel live (which ad units, which kinds, how often, test mode)
const adsOff = () => cloud.cfg('ads_enabled', true) === false || cloud.cfg('ads_enabled', true) === 'false';
let buildSent = false;
async function startAds() {
  if (!C.on() || !ads.available()) return;
  await appInfo.get();
  if (!buildSent) { buildSent = true; const i = appInfo.info; cloud.rpcSoon('app_build_seen', { p_version: i.version || '', p_build: i.build | 0, p_admob_app: i.admobAppId || '', p_debug: !!i.debug }).catch(() => {}); }
  ads.configure((k, d) => cloud.cfg(k, d));
  if (adsOff()) { ads.reserve(false); if (ads.started) ads.place('none'); return; }
  if (await ads.start()) { placeAds(); ads.prepareInter(); }
}
// v50: one ad on screen at most. A thin strip at the bottom of the menu, and of the game below the
// players' bars (well away from the dice and tokens); one square ad under the win screen. Nothing else
// during play, and the admin can turn each place off.
const cfgOn = k => { const v = cloud.cfg(k, true); return v !== false && v !== 'false'; };
let mrecWanted = false;
function placeAds() {
  // v59: the top strip's slot follows the screen, not the ad, so nothing jumps when the ad loads, fails
  // or refreshes. Before the ad service is up, the slot from last time is kept ready.
  // v69: the win page shows the same small strip at the top as the menu (not the big square under the sheet),
  // so the congratulations sheet stands in the middle of the screen below it
  const winStrip = !$('#ov-result').classList.contains('hidden') && mrecWanted;
  const strip = curScreen === 'home' || (curScreen === 'game' && cfgOn('ad_game_banner_on')) || winStrip;
  if (!ads.started) { if (ads.available && ads.available()) ads.reserve(strip && ads.slotRemembered() && !adsOff()); return; }
  if (adsOff() || !ads.on.banner || !ads.units.banner || !ads.canShow) { ads.reserve(false); ads.place('none'); return; }
  ads.reserve(strip);
  ads.place(strip ? 'banner' : 'none');
}
// a full-screen ad comes only at a break the player picks (leaving the results), every few games,
// never in a game, never right after another full-screen ad
let gamesSinceAd = 0, adPending = false;
function maybeInterstitial() {
  const every = +cloud.cfg('interstitial_every', 3) || 0;
  if (!C.on() || !every || adsOff() || !ads.started || !ads.on.interstitial) return;
  if (++gamesSinceAd >= every) { gamesSinceAd = 0; adPending = true; ads.prepareInter(); }
}
async function adBreak() {
  if (!adPending || adsOff()) return;
  adPending = false;
  const gap = Math.max(30, +cloud.cfg('interstitial_gap_sec', 120) || 120) * 1000;
  music.play(null);
  try { await ads.interstitial(gap); } finally { playMusic(); }
}
function roomPlayers() {
  return S.host.seats.filter(s => s.kind !== 'open').map(s => ({ uid: s.uid || '', name: s.name, avatar: s.avatar || '', ph: s.ph || '', color: s.color, kind: s.kind, connected: !!s.connected }));
}
function syncRoom() {
  if (!S || S.kind !== 'host' || !C.on()) return;
  const st = S.host.state;
  cloud.roomSync(S.code, S.host.mode, !st ? 'lobby' : st.phase === 'over' ? 'ended' : 'playing', roomPlayers(), st, S.host.entry || 0);
}

// ---------- wiring ----------
function wire() {
  $('#in-name').value = PROFILE.name || store.get('name') || '';
  $('#btn-profile').onclick = () => { sfx.unlock(); sfx.click(); openProfile(); };
  $('#btn-me-pill').onclick = () => $('#btn-profile').click();   // v54: the name pill opens the profile too
  $('#btn-profile-ok').onclick = () => closeProfile();
  $('#ov-profile').onclick = e => { if (e.target.id === 'ov-profile') closeProfile(); };
  $('#in-name').addEventListener('keydown', e => { if (e.key === 'Enter') closeProfile(); });
  decorateModes();
  wireSettings();
  $('#btn-mic').onclick = $('#btn-mic2').onclick = () => toggleMic();
  $('#btn-spk').onclick = $('#btn-spk2').onclick = () => toggleSpk();
  // first tap anywhere: browsers allow sound only after it
  const first = () => { audioCtx(); music.wake(); V && V.resume(); };
  document.addEventListener('pointerdown', first, { passive: true });
  $$('.mega, .minib, .round-btn').forEach(b => b.addEventListener('click', () => sfx.click()));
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
  $$('#seg-setup-win button').forEach(b => b.onclick = () => { sfx.click(); setupWin = b.dataset.w; store.set('setup_win', setupWin); renderSetupWin(); netbar(WIN_HINT[setupWin], true, 3500); });
  renderSetupWin();
  $$('#chal-wrule button').forEach(b => b.onclick = () => { if (!chalPick) return; sfx.click(); chalPick.w = b.dataset.w; renderChalSheet(); });
  $$('#seg-online-win button').forEach(b => b.onclick = () => { sfx.click(); onlineWin = b.dataset.w; store.set('online_win', onlineWin); renderOnlineWin(); netbar(WIN_HINT[onlineWin], true, 3500); });
  renderOnlineWin();
  $$('#seg-lobby-win button').forEach(b => b.onclick = () => { if (S && S.kind === 'host' && !MM) { sfx.click(); onlineWin = b.dataset.w; store.set('online_win', onlineWin); renderOnlineWin(); S.host.setWin(b.dataset.w); } });
  $$('#seg-ai-level button').forEach(b => b.onclick = () => { sfx.click(); setSetting('aiLevel', +b.dataset.l); renderSettings(); });
  $$('#seg-online-mode button').forEach(b => b.onclick = () => { onlineMode = b.dataset.mode; $$('#seg-online-mode button').forEach(x => x.classList.toggle('on', x === b)); });
  $$('#seg-setup-mode button').forEach(b => b.onclick = () => { setupMode = b.dataset.mode; buildSetupSeats(); });
  $$('#seg-lobby-mode button').forEach(b => b.onclick = () => S && S.kind === 'host' && S.host.setMode(b.dataset.mode));
  $$('#seg-lobby-var button').forEach(b => b.onclick = () => { if (S && S.kind === 'host') { roomVariant = b.dataset.v; S.host.setVariant(b.dataset.v); } });
  $$('#seg-setup-var button').forEach(b => b.onclick = () => { setupVariant = b.dataset.v; $$('#seg-setup-var button').forEach(x => x.classList.toggle('on', x === b)); });
  $('#btn-create').onclick = () => { sfx.unlock(); openEntry('create'); };
  $('#btn-chal-friend').onclick = () => { sfx.unlock(); sfx.click(); openFriends(null, true); };
  $('#btn-quick').onclick = () => { sfx.unlock(); openEntry('quick'); };
  $('#entry-sum').onclick = () => { if (!tableCfg().on) return; sfx.unlock(); sfx.click(); openEntry(null); };
  $('#entry-go').onclick = () => { sfx.unlock(); closeEntry(true); };
  $('#entry-x').onclick = () => closeEntry(false);
  $('#ov-entry').addEventListener('click', e => { if (e.target.id === 'ov-entry') closeEntry(false); });
  onlineModeNow = () => onlineMode;
  $$('#seg-online-mode button').forEach(b => b.addEventListener('click', () => renderEntry()));
  $('#entry-custom').oninput = () => { onlineEntry = Math.max(0, Math.floor(+$('#entry-custom').value || 0)); renderEntry(false); };
  $('#btn-mm-cancel').onclick = () => { mmStop(); quitGame(); };
  $('#pc-coins').onclick = () => { sfx.unlock(); openShop(); };
  $('#in-code').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  $('#btn-join').onclick = () => {
    sfx.unlock(); myName();
    const code = $('#in-code').value.trim().toUpperCase();
    if (code.length !== 5) { message('৫ অক্ষরের রুম কোড লেখো।'); return; }
    startClient(code);
  };
  $('#in-code').addEventListener('keydown', e => { if (e.key === 'Enter') $('#btn-join').click(); });
  $('#btn-watchjoin').onclick = () => {
    sfx.unlock();
    const code = $('#in-code').value.trim().toUpperCase();
    if (code.length !== 5) { message('যে খেলা দেখবে তার ৫ অক্ষরের কোড লেখো।'); return; }
    startWatch(code);
  };
  $('#btn-setup-start').onclick = () => { sfx.unlock(); setupSeats[0].name = myName(); store.del('local'); startLocal(); };
  $('#btn-resume').onclick = () => { sfx.unlock(); const snap = store.get('local'); if (snap) { setupMode = snap.mode; startLocal(snap); } };
  $('#btn-start').onclick = () => { sfx.unlock(); S && S.kind === 'host' && S.host.start(); };
  $('#btn-share').onclick = () => S && share(S.code);
  $('#btn-share2').onclick = () => { overlay('menu', false); S && S.code && share(S.code); };
  watchWire();
  $('#btn-copy').onclick = () => S && copy(S.code, 'কোড কপি হয়েছে');
  $('#btn-lobby-leave').onclick = () => quitGame();
  $('#btn-menu').onclick = () => { $('#btn-share2').classList.toggle('hidden', !(S && S.code) || watching()); $('#btn-watchshare').classList.toggle('hidden', !canShareWatch()); overlay('menu', true); };
  $('#btn-close-menu').onclick = () => overlay('menu', false);
  $('#btn-rules2').onclick = () => message($$('.rules li').map(l => '• ' + l.textContent).join('\n'));
  $('#btn-quit').onclick = () => {
    overlay('menu', false);
    const online = S && S.kind !== 'local';
    const st = stateOf(), done = st && st.phase !== 'over' && !R.isTeamMode(st.mode) && mySeats().every(j => st.finished.includes(st.colors[j]));
    if (S && S.kind === 'host') message(done ? 'তোমার স্থান ঠিক হয়ে গেছে। তুমি বেরোলেও বাকিরা খেলা চালিয়ে যাবে।' : st && st.phase !== 'over' ? 'তুমি বেরোলে এই খেলায় তোমার হার হবে, বাকিরা খেলা চালিয়ে যাবে।' : 'তুমি হোস্ট। তুমি বেরোলে রুম বন্ধ হবে।', () => quitGame());
    else if (online) quitGame();
    else quitGame();
  };
  $('#btn-again').onclick = async () => {
    overlay('result', false);
    if (S && S.kind === 'local') await adBreak();   // a game on this phone: the break is ours alone
    if (!S) return goHome();
    if (S.kind === 'local') { S.host.rematch(); S.host.start(); }
    else if (S.kind === 'host') S.host.rematch();
  };
  $('#btn-home').onclick = async () => { await adBreak(); quitGame(); };
  const pop = $('#emoji-pop');
  pop.innerHTML = EMOJIS.map(e => `<button class="${e.length > 3 ? 'txt' : ''}">${e}</button>`).join('');
  pop.querySelectorAll('button').forEach(b => b.onclick = () => { pop.classList.add('hidden'); S && sendEmoji(b.textContent); });
  $('#btn-emoji').onclick = () => pop.classList.toggle('hidden');
  $('#qb-daily').onclick = () => claimDaily();
  $('#rules-prev').onclick = () => rulesGo(-1);
  $('#rules-next').onclick = () => rulesGo(1);
  addEventListener('resize', () => { if (curScreen === 'rules') layoutRules(); });
  { let x0 = null; const ul = $('#scr-rules .rules');
    ul.addEventListener('pointerdown', e => { x0 = e.clientX; });
    ul.addEventListener('pointerup', e => { if (x0 != null && Math.abs(e.clientX - x0) > 50) rulesGo(e.clientX < x0 ? 1 : -1); x0 = null; }); }
  if (window.ResizeObserver && $('#h-center')) new ResizeObserver(fitHero).observe($('#h-center'));
  addEventListener('resize', fitHero);
  $('#tab-home').onclick = () => sfx.click();
  $('#tab-me').onclick = () => $('#btn-profile').click();
  $('#rail-wheel').onclick = () => {
    sfx.click();
    const coins = +cloud.cfg('challenge_coins', 100), need = +cloud.cfg('challenge_wins', 3) || 3, got = Math.min(need, (cloud.profile && cloud.profile.cday_wins) || 0);
    message(coins > 0 ? (got >= need ? `আজকের চ্যালেঞ্জ পূরণ হয়েছে, +${bn(coins)} কয়েন পেয়েছ। কাল আবার নতুন চ্যালেঞ্জ।` : `আজকের চ্যালেঞ্জ: অনলাইনে ${bn(need)}টা খেলা জেতো, পাবে ${bn(coins)} কয়েন। এখন পর্যন্ত ${bn(got)}টা।`) : 'আজ কোনো চ্যালেঞ্জ নেই।');
  };
  $('#qb-friends').onclick = () => openFriends();
  $('#qb-shop').onclick = () => openShop();
  $('#qb-notes').onclick = () => openNotes();
  bindPromo();
  $('#btn-invite').onclick = () => S && S.code && openFriends(S.code);
  $$('#chal-var button').forEach(b => b.onclick = () => { sfx.click(); if (chalPick) { chalPick.v = b.dataset.v; renderChalSheet(); } });
  $('#chal-go').onclick = () => { sfx.unlock(); sendChallenge(); };
  $('#chal-x').onclick = () => { chalPick = null; overlay('chal', false); };
  $('#btn-add-friend').onclick = () => addFriend();
  $('#pcd-friend').onclick = () => cardFriend();
  $('#pcd-x').onclick = () => closeCard();
  // v42: the dress-up room and gifts
  $('#pcd-gift').onclick = () => { const f = cardSeat && cardSeat.friend; if (!f) return; sfx.click(); cardSeat = null; overlay('pcard', false); openCloset({ friend: f, back: () => openFriendCard(f) }); };
  $('#cz-x').onclick = () => closeCloset();
  $('#btn-ad-privacy').onclick = () => { sfx.click(); ads.privacyOptions(); };
  $('#tog-notif').onclick = async () => {   // v50: every notification, on or off
    sfx.click(); const on = !$('#tog-notif').classList.contains('on');
    $('#tog-notif').classList.toggle('on', on);
    await setNotif(on);
  };
  $('#tog-push').onclick = async () => {   // v49: offers and news on the phone, the player's choice
    sfx.click(); const on = !$('#tog-push').classList.contains('on');
    $('#tog-push').classList.toggle('on', on);
    try { const p = await cloud.rpc('set_push_offers', { p_on: on }); if (p) cloud.profile = Object.assign(cloud.profile || {}, { push_offers: on }); }
    catch { $('#tog-push').classList.toggle('on', !on); netbar('বদলানো গেল না, আবার চেষ্টা করো', false, 2500); }
  };
  chatWire();   // v43
  wirePhoto();   // v54
  $('#btn-closet-shop').onclick = () => { sfx.click(); overlay('shop', false); openCloset({ back: () => openShop() }); };
  $('#btn-closet-prof').onclick = () => { sfx.click(); closeProfile(); openCloset({ back: () => openProfile() }); };
  $('#ov-pcard').addEventListener('click', e => { if (e.target.id === 'ov-pcard') { cardSeat = null; overlay('pcard', false); } });
  $('#in-friend').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });
  $('#in-friend').addEventListener('keydown', e => { if (e.key === 'Enter') addFriend(); });
  $('#btn-copy-mycode').onclick = () => cloud.profile && copy(cloud.profile.code, 'তোমার কোড কপি হয়েছে');
  for (const id of ['friends', 'shop', 'notes']) {
    $('#btn-close-' + id).onclick = () => overlay(id, false);
    $('#ov-' + id).onclick = e => { if (e.target.id === 'ov-' + id) overlay(id, false); };
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wakeUp(); });
  // v64: music, sounds and voices stop while the game isn't on the screen, and come back with it
  const goAway = () => { setAway(true); FV.stop(); try { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); } catch {} };
  const comeBack = () => { if (document.hidden) return; setAway(false); };
  document.addEventListener('visibilitychange', () => (document.hidden ? goAway() : comeBack()));
  document.addEventListener('pause', goAway);    // the Android app went to the background
  document.addEventListener('resume', comeBack);
  window.addEventListener('pagehide', goAway);
  window.addEventListener('pageshow', comeBack);
  if (document.hidden) goAway();
  window.addEventListener('pageshow', () => wakeUp());
}

// the opening screen: shown while the game starts, at least a moment the first time, skipped later in the same visit
function hideSplash() {
  const sp = $('#splash');
  if (!sp || sp.classList.contains('out')) return;
  let seen = false; try { seen = sessionStorage.getItem('ludo:splash') === '1'; sessionStorage.setItem('ludo:splash', '1'); } catch {}
  const wait = seen ? 0 : Math.max(0, 1500 - performance.now());
  setTimeout(() => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); }, wait);
}
function boot() {
  const sp = $('#splash');
  // seen already in this visit (a reload, or back from a link): no splash at all
  let seenSp = false; try { seenSp = sessionStorage.getItem('ludo:splash') === '1'; } catch {}
  if (sp && seenSp) sp.remove();
  else if (sp) sp.onclick = () => { sp.classList.add('out'); setTimeout(() => sp.remove(), 500); };
  // v92: the "About" link under the logo opens what Ludo Adda is (in English, with the privacy and terms pages, v95)
  const aboutOn = on => { if (on) fillAbout('en', false); document.body.classList.toggle('show-about', on); };   // v95: the website's info is in English
  $('#site-about') && $('#site-about').addEventListener('click', e => { if (e.target.id === 'site-about') aboutOn(false); });
  $('#h-about') && ($('#h-about').onclick = e => { e.preventDefault(); aboutOn(true); });
  $('#sa-x') && ($('#sa-x').onclick = () => aboutOn(false));
  setLang(savedLang(), { save: false }).then(() => { setVoiceLang(getLang()); FV.setFunLang(getLang()); renderLang(); renderCountry(); if (location.hash === '#about') aboutOn(true); }, () => {});   // v88: a profile opened before the language loaded gets its country list again, in that language   // v51: the dropdown shows the language once it has loaded
  applyFlags();
  heroStage();
  cloudStart();
  renderProfile();
  playGamesCheck().catch(() => {});
  game.init();
  setInterval(() => { try { game.unstick(); } catch {} }, 1000);
  wire();
  refreshResume();
  hideSplash();
  const wcode = (new URLSearchParams(location.search).get('w') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
  if (wcode.length === 5) { appNav.onBack(appBack); routeReady = true; startWatch(wcode); return; }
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
    const card = $('#in-code').parentElement;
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
  appNav.onBack(appBack);
  routeReady = true;
  if (/^#\/\w/.test(location.hash)) applyHash(location.hash);
  if (!PROFILE.name && curScreen === 'home') setTimeout(openProfile, 900);
}

window.__ludo = { get S() { return S; }, get HUB() { return HUB; }, ui: { overlay, openShop, openProfile, openFriends, openNotes, openCloset, openPlayerCard, renderSettings, message, placeAds }, game, R, cloud, FUN, FV, audioState: () => { const c = audioCtx(); return c ? c.state : 'none'; } };
boot();
