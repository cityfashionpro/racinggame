// লুডু আড্ডা: game sessions.
// HostCore runs the real game (dice, rules, bots, timers). ClientCore mirrors
// it from messages. Both talk through a tiny transport so the same code runs
// over PeerJS (WebRTC), in one browser (local play) or in node tests.
import * as R from './rules.js?v=94';
import { chooseMove } from './bot.js?v=94';
import { DEFAULT_AI, pickLine } from './ai.js?v=94';
import { cleanSkins, PACK_THROWS } from './closet.js?v=94';
import { cleanChat, QUICK, CHAT_GAP, CHAT_BURST } from './chat.js?v=94';

export const PROTO = 1;
// v54: a player's photo travels as its storage path, and only one in their own folder counts
const cleanPh = (ph, uid) => typeof ph === 'string' && uid && /^[0-9a-f-]{36}\/[a-z0-9]{6,24}\.(webp|jpg)$/.test(ph) && ph.startsWith(uid + '/') ? ph : '';
export const SEAT_COLORS = Object.fromEntries(Object.entries(R.MODES).map(([k, m]) => [k, m.colors]));

export const DEFAULT_TIMING = {
  diceMs: 520,      // dice animation (v67: quicker, was 700)
  stepMs: 115,      // one square of token movement (v67: quicker, was 160)
  botThink: 1,      // v68: the AI takes a person's time (see think()); 0 = no pause (tests)
  turnMs: 30000,    // online human turn limit; then the game plays for them
  awayMs: 1500,     // a disconnected player's turn is passed after this
  graceMs: 8000,    // v68: right after a connection drops, wait this long before passing their turn (they may be back at once)
  rejoinMs: 60000,  // online: a player who lost the connection has this long to come back, or their side loses
  botLevel: 2,      // computer players: 1 easy, 2 normal, 3 hard
};

export function animMs(state, timing) {
  const e = state && state.last;
  if (!e) return 0;
  if (e.type === 'move') {
    const steps = e.from === -1 ? 1 : e.to - e.from;
    // v74: a piece left behind when a pair splits walks home after the move
    const lostMs = e.lost && e.lost.length ? 250 + R.walkHomeMs(((R.absPos(e.color, e.from) - R.START[e.color] + 52) % 52) + 2) : 0;
    if (!(e.captures && e.captures.length)) return steps * timing.stepMs + 120 + lostMs;
    // v39: the cobra (about 1.6 s), then the slowest of the pawns walking home square by square
    const abs = R.absPos(e.color, e.to);
    const hops = Math.max(...e.captures.map(cp => ((abs - R.START[cp.color] + 52) % 52) + 2));
    return steps * timing.stepMs + 1050 + R.walkHomeMs(hops) + lostMs;   // v67: the cobra takes about 1 s now
  }
  if (e.type === 'roll' || e.type === 'noMove' || e.type === 'threeSixes') return timing.diceMs + (e.type === 'roll' ? 0 : 700);
  if (e.type === 'out') return 1200;
  if (e.type === 'skip') return 700;
  return 0;
}

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function makeCode(n = 5) {
  let s = '';
  const a = new Uint8Array(n);
  globalThis.crypto.getRandomValues(a);
  for (const v of a) s += CODE_CHARS[v % CODE_CHARS.length];
  return s;
}

export function makeSeats(mode, old = []) {
  return SEAT_COLORS[mode].map((color, i) => {
    const o = old[i];
    return o && o.kind !== 'open' ? { ...o, color } : { color, kind: 'open', pid: null, name: '', avatar: '', ph: '', connected: false };
  });
}

// v33: things players can throw at each other's picture, and the gap between throws
export const THROWS = ['egg', 'bomb', 'tomato', 'slipper', 'cry', 'angry', 'kiss', 'laugh',
  'cake', 'balloon', 'snow', 'banana', 'pillow', 'mosquito', 'rose', 'party', 'clap', 'crown', 'sleepy', 'chili',   // v39: 12 more
  'chicken', 'frog', 'duck', 'cat', 'ghost', 'glasses', 'mustache', 'clown', 'tickle', 'disco',   // v40: the laughing tab
  ...PACK_THROWS.pack_fest.map(t => t[0])];   // v42: the festival pack (only owners can pick them)
export const THROW_GAP = 3500;

export class HostCore {
  /**
   * me: {pid, name}; send(pid, msg) and broadcast(msg) deliver to remote players.
   * local: true for a game on one device (no remote players, no turn timer).
   */
  constructor({ me, mode = '1v1', send = () => {}, broadcast = () => {}, timing = {}, local = false, code = null, onChange = () => {}, onEmoji = () => {}, onThrow = () => {}, onSay = () => {}, ai = DEFAULT_AI, restore = null, entry = 0, variant = 'classic', sixFor = () => null, onChat = () => {}, chat = null, win = 'classic', aiLevel = 0 }) {
    // v43: chat between people at an online table (never on one phone): {on, free}
    this.chatCfg = { on: !local && !!(chat && chat.on), free: !(chat && chat.free === false) };
    this.onChat = onChat; this.chatAt = {}; this.chatSeq = 0;
    this.me = me;
    this.code = code;
    this.send = send;
    this.broadcastRaw = broadcast;
    this.timing = { ...DEFAULT_TIMING, ...timing };
    this.local = local;
    this.onChange = onChange;
    this.onEmoji = onEmoji;
    this.onThrow = onThrow;
    this.throwAt = {};
    this.onSay = onSay;
    this.ai = ai && ai.length ? ai : DEFAULT_AI;
    this.saidAt = {};
    this.timer = null;
    this.turnDeadline = 0;
    this.rejoinTimers = {};
    // coins each player puts in at an online table (0 = free); people only, no AI
    this.entry = local ? 0 : Math.max(0, (restore ? restore.entry : entry) | 0);
    // the game mode (classic or quick); its six chance comes from the admin and is fixed at the start
    this.variant = R.VARIANTS[restore && restore.variant] ? restore.variant : R.VARIANTS[variant] ? variant : 'classic';
    this.sixFor = sixFor;
    // v61: how the game is won (classic, first capture, first piece home), and the AI strength the host picked (0 = each AI's own)
    this.win = R.WIN_RULES[restore && restore.win] ? restore.win : R.WIN_RULES[win] ? win : 'classic';
    this.aiLevel = [1, 2, 3].includes(aiLevel) ? aiLevel : 0;
    // v65: how many watch this game (they only see it), and what to do with a watcher's cheer
    this.wn = 0; this.onCheer = () => {}; this.onWatchOn = () => {};
    if (restore) {
      this.mode = restore.mode;
      this.seats = restore.seats.map(s => ({ ...s, connected: s.pid === me.pid || s.kind === 'bot' || (local && s.kind === 'human'), awaySince: Date.now() }));
      this.state = restore.state;
      if (this.state && this.state.phase !== 'over') {
        // remote players have to come back after the host's app restarted
        this.seats.forEach((s, i) => { if (!local && s.kind === 'human' && !s.connected) this.startRejoin(i); });
        this.schedule();
      }
    } else {
      this.mode = mode;
      this.seats = makeSeats(mode);
      this.seats[0] = { ...this.seats[0], kind: 'human', pid: me.pid, uid: me.uid || '', cc: me.cc || '', name: me.name, avatar: me.avatar || '', ph: cleanPh(me.ph, me.uid), sk: cleanSkins(me.sk), connected: true };
      this.state = null;
    }
  }

  snapshot() { return { mode: this.mode, seats: this.seats, state: this.state, code: this.code, entry: this.entry, variant: this.variant, win: this.win }; }
  setWin(v) { if (this.state || !R.WIN_RULES[v] || v === this.win) return; this.win = v; this.publish(); }
  setVariant(v) { if (this.state || !R.VARIANTS[v] || v === this.variant) return; this.variant = v; this.publish(); }

  lobbyMsg() {
    return { t: 'lobby', mode: this.mode, seats: this.seats.map(s => ({ color: s.color, kind: s.kind, name: s.name, avatar: s.avatar || '', ph: s.kind === 'human' ? s.ph || '' : '', sk: s.kind === 'human' ? s.sk || undefined : undefined, uid: s.kind === 'human' ? s.uid || '' : '', cc: s.cc || '', mic: !!s.mic, level: s.kind === 'bot' ? s.level || 2 : undefined, aiIdx: s.kind === 'bot' ? s.aiIdx : undefined, host: s.pid === this.me.pid || undefined, connected: s.connected, pid: s.pid, ai: s.kind === 'bot', voice: s.kind === 'bot' && s.voice ? s.voice : undefined, away: s.awayUntil ? Math.max(0, s.awayUntil - Date.now()) : 0, gone: !!s.gone })), started: !!this.state, code: this.code, entry: this.entry, variant: this.variant, win: this.win, wn: this.wn };
  }

  stateMsg() {
    return { t: 'state', state: this.state, deadline: this.turnDeadline ? this.turnDeadline - Date.now() : 0, turnMs: this.timing.turnMs };
  }

  publish(withState = true) {
    const lobby = this.lobbyMsg();
    this.broadcastRaw(lobby);
    if (withState && this.state) this.broadcastRaw(this.stateMsg());
    this.onChange(this);
  }

  // ---- lobby ----
  setMode(mode) {
    if (this.state || !SEAT_COLORS[mode] || mode === this.mode) return;
    const humans = this.seats.filter(s => s.kind !== 'open');
    this.mode = mode;
    const seats = makeSeats(mode);
    // keep everyone seated, in order
    humans.slice(0, seats.length).forEach((h, i) => { seats[i] = { ...h, color: seats[i].color }; });
    for (const h of humans.slice(seats.length)) if (h.pid) this.send(h.pid, { t: 'full' });
    this.seats = seats;
    this.publish(false);
  }

  setSeatKind(i, kind, which = null) {
    // host toggles an empty seat between open, bot and (on local play) a person on this device
    if (this.state) return;
    const s = this.seats[i];
    if (!s || (s.kind === 'human' && s.pid && s.pid !== '__local' + i)) return;
    if (kind === 'bot' && this.entry > 0) return;
    if (kind === 'bot') this.seats[i] = { ...s, ...this.persona(i, which), kind: 'bot', pid: null, connected: true };
    else if (kind === 'local') this.seats[i] = { ...s, kind: 'human', pid: '__local' + i, name: 'খেলোয়াড় ' + (i + 1), connected: true };
    else this.seats[i] = { ...s, kind: 'open', pid: null, uid: '', name: '', avatar: '', ph: '', connected: false };
    this.publish(false);
  }

  // the next AI player that is not seated yet (or a given one)
  persona(i, which = null) {
    const used = new Set(this.seats.filter((x, k) => k !== i && x.kind === 'bot').map(x => x.aiIdx));
    let idx = which != null ? which % this.ai.length : this.ai.findIndex((_, k) => !used.has(k));
    if (idx < 0) idx = i % this.ai.length;
    const a = this.ai[idx];
    return { aiIdx: idx, name: a.name, avatar: a.avatar, level: this.aiLevel || a.level, voice: [a.pitch, a.rate] };
  }

  // AI players comment on what happens (sent to every device)
  say(seat, ev, delay = 0) {
    const s = this.seats[seat];
    if (!s || s.kind !== 'bot') return false;
    const now = Date.now();
    if (ev !== 'win' && ev !== 'lose' && now - (this.saidAt[seat] || 0) < 2500) return false;
    const text = pickLine(this.ai[s.aiIdx] || this.ai[0], ev);
    if (!text) return false;
    this.saidAt[seat] = now;
    const msg = { t: 'say', seat, text };
    setTimeout(() => { this.broadcastRaw(msg); this.onSay(msg); }, delay);
    return true;
  }

  talk() {
    const st = this.state, e = st && st.last;
    if (!e) return;
    const wait = Math.max(0, animMs(st, this.timing) - 300);
    const seatOf = c => st.colors.indexOf(c);
    if (st.phase === 'over') {
      const bots = st.colors.map((c, i) => i).filter(i => this.seats[i].kind === 'bot');
      const winner = bots.find(i => st.teams[st.colors[i]] === st.winnerTeam);
      if (winner != null) this.say(winner, 'win', wait + 400);
      else if (bots.length) this.say(bots[0], 'lose', wait + 400);
      return;
    }
    if (e.type === 'roll' && e.dice === 6) this.say(seatOf(e.color), 'six', wait);
    else if (e.type === 'move') {
      if (e.captures && e.captures.length) {
        if (!this.say(seatOf(e.player), 'capture', wait)) this.say(seatOf(e.captures[0].color), 'captured', wait + 200);
      } else if (e.to === R.HOME) this.say(seatOf(e.player), 'home', wait);
    }
  }

  join(pid, name, avatar = '', uid = '', cc = '', sk = null, ph = '') {
    sk = cleanSkins(sk);   // v42: what they wear (dice, token badge, frame), looks only
    uid = /^[0-9a-f-]{36}$/i.test(uid || '') ? uid : '';
    cc = /^[A-Z]{2}$/.test(cc || '') ? cc : '';
    ph = cleanPh(ph, uid);
    const existing = this.seats.findIndex(s => s.pid === pid);
    if (existing >= 0) {
      this.seats[existing].connected = true;
      this.stopRejoin(existing);
      if (uid) this.seats[existing].uid = uid;
      if (cc) this.seats[existing].cc = cc;
      if (name) this.seats[existing].name = name;
      if (avatar) this.seats[existing].avatar = avatar;
      this.seats[existing].ph = ph;
      if (sk) this.seats[existing].sk = sk;
      this.send(pid, { t: 'welcome', proto: PROTO, seat: existing });
      this.publish();
      this.schedule();
      return existing;
    }
    if (this.state) { this.send(pid, { t: 'full', started: true }); return -1; }
    const order = this.seats.map((_, i) => i);
    const free = order.find(i => this.seats[i].kind === 'open');
    if (free == null) { this.send(pid, { t: 'full' }); return -1; }
    this.seats[free] = { ...this.seats[free], kind: 'human', pid, uid, cc, name: name || 'বন্ধু', avatar, ph, sk, connected: true };
    this.send(pid, { t: 'welcome', proto: PROTO, seat: free });
    this.publish();
    return free;
  }

  /** quit: the player pressed leave (they lose at once); otherwise the connection dropped and they get time to come back */
  leave(pid, quit = false) {
    const i = this.seats.findIndex(s => s.pid === pid);
    if (i < 0) return;
    if (!this.state) this.seats[i] = { ...this.seats[i], kind: 'open', pid: null, uid: '', name: '', avatar: '', ph: '', connected: false };
    else {
      this.seats[i].connected = false; this.seats[i].mic = false; this.seats[i].awaySince = Date.now();
      if (this.state.phase !== 'over' && !this.local) {
        if (quit) { this.expire(i); return; }
        this.startRejoin(i);
      }
    }
    this.publish(false);
    this.schedule();
  }

  startRejoin(i) {
    const s = this.seats[i];
    if (!s || s.gone || this.rejoinTimers[i]) return;
    s.awayUntil = Date.now() + this.timing.rejoinMs;
    this.rejoinTimers[i] = setTimeout(() => { delete this.rejoinTimers[i]; if (!this.seats[i].connected) this.expire(i); }, this.timing.rejoinMs);
  }

  stopRejoin(i) {
    clearTimeout(this.rejoinTimers[i]);
    delete this.rejoinTimers[i];
    delete this.seats[i].awayUntil;
  }

  // the player did not come back: their side is out
  expire(i) {
    this.stopRejoin(i);
    const s = this.state, seat = this.seats[i];
    if (!s || s.phase === 'over' || seat.gone) return;
    seat.gone = true;
    this.state = R.forfeit(s, s.colors[i]);
    this.turnDeadline = 0;
    this.publish();
    this.schedule();
  }

  sit(pid, seat) {
    if (this.state) return;
    const from = this.seats.findIndex(s => s.pid === pid);
    const to = this.seats[seat];
    if (from < 0 || !to || to.kind !== 'open') return;
    this.seats[seat] = { ...this.seats[from], color: to.color };
    this.seats[from] = { color: this.seats[from].color, kind: 'open', pid: null, name: '', avatar: '', ph: '', connected: false };
    this.publish(false);
  }

  canStart() { return !this.state && this.seats.every(s => s.kind !== 'open'); }

  start() {
    if (!this.canStart()) return false;
    let six = null; try { six = this.sixFor(this.variant); } catch {}
    this.state = R.createGame(this.mode, this.seats.map(s => ({ name: s.name, kind: s.kind, id: s.pid })), { variant: this.variant, sixPct: six, win: this.win });
    this.state.seq = 1;
    this.saidAt = {};
    this.publish();
    this.schedule();
    const firstBot = this.seats.findIndex(x => x.kind === 'bot');
    if (firstBot >= 0) this.say(firstBot, 'start', 1600);
    return true;
  }

  rematch() {
    if (!this.state || this.state.phase !== 'over') return;
    this.state = null;
    clearTimeout(this.timer);
    this.turnDeadline = 0;
    this.seats.forEach((s, i) => { this.stopRejoin(i); delete s.gone; });
    for (const s of this.seats) if (s.kind === 'human' && !s.connected) Object.assign(s, { kind: 'open', pid: null, uid: '', name: '', avatar: '', ph: '' });
    this.publish(false);
    this.broadcastRaw({ t: 'rematch' });
  }

  // ---- game ----
  seatOfColor(color) { return this.state.colors.indexOf(color); }

  currentSeat() { return this.state ? this.state.turn : -1; }

  /** pid acts for the seat whose turn it is. */
  act(pid, action) {
    const s = this.state;
    if (!s || s.phase === 'over') return false;
    const seat = this.seats[s.turn];
    if (!seat || seat.pid !== pid) return false;
    return this.doAction(action);
  }

  doAction(action) {
    const s = this.state;
    try {
      if (action.type === 'roll' && s.phase === 'roll') {
        this.state = R.applyRoll(s, action.dice || R.rollFor(s));
      } else if (action.type === 'move' && s.phase === 'move') {
        const color = action.color || R.legalMoves(s).find(m => m.token === action.token)?.color;
        this.state = R.applyMove(s, { color, token: action.token });
      } else return false;
    } catch (e) {
      return false;
    }
    this.turnDeadline = 0;
    this.schedule();
    this.publish();
    this.talk();
    return true;
  }

  autoAction() {
    const s = this.state;
    if (!s || s.phase === 'over') return;
    // v68: a player whose connection dropped is not played for: their turn passes until they come back
    const who = this.seats[s.turn];
    if (!this.local && who && who.kind === 'human' && !who.connected) {
      this.state = R.skipTurn(s);
      this.turnDeadline = 0;
      this.schedule();
      this.publish();
      return;
    }
    if (s.phase === 'roll') this.doAction({ type: 'roll' });
    else {
      const seat = this.seats[s.turn];
      const m = chooseMove(s, Math.random, seat && seat.kind === 'bot' ? (seat.level || this.timing.botLevel) : 2);
      if (m) this.doAction({ type: 'move', color: m.color, token: m.token });
    }
  }

  // v68: how long an AI player takes, like a person: a short varied pause before rolling, longer before a
  // move, and longer still when it has several pieces to choose from
  think(s) {
    if (this.timing.botThink === 0) return 0;   // tests
    const r = Math.random();
    if (s.phase === 'roll') return 650 + r * 850;
    const choices = new Set(R.legalMoves(s).map(m => m.color + ':' + m.from)).size;
    if (choices <= 1) return 550 + r * 500;
    return Math.min(2600, 900 + r * 900 + (choices - 1) * 280);
  }

  // Decide who acts next and set a timer for bots, away players and slow players.
  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    const s = this.state;
    if (!s || s.phase === 'over') { this.turnDeadline = 0; return; }
    const seat = this.seats[s.turn];
    const wait = animMs(s, this.timing);
    let delay = null;
    if (seat.kind === 'bot') delay = wait + this.think(s);
    else if (!seat.connected) delay = wait + Math.max(this.timing.awayMs, (seat.awaySince || 0) + this.timing.graceMs - Date.now());
    else if (!this.local) {
      if (!this.turnDeadline) this.turnDeadline = Date.now() + wait + this.timing.turnMs;
      delay = Math.max(0, this.turnDeadline - Date.now());
    }
    if (delay != null) this.timer = setTimeout(() => { this.turnDeadline = 0; this.autoAction(); }, delay);
  }

  // voice chat: who has the microphone on (shown to everyone)
  setMic(pid, on) {
    let changed = false;
    for (const s of this.seats) if (s.pid === pid && !!s.mic !== !!on) { s.mic = !!on; changed = true; }
    if (changed) this.publish();
  }

  emoji(pid, e) {
    const seat = this.seats.findIndex(s => s.pid === pid);
    if (seat < 0 || typeof e !== 'string' || e.length > 40) return;
    const msg = { t: 'emoji', seat, e };
    this.broadcastRaw(msg);
    this.onEmoji(msg);
  }

  // v65: watchers. Their count goes to the players with the lobby; a cheer (already checked and
  // slowed down by the watch room) reaches every player and watcher. Nothing here touches the game.
  setWatchers(n) { n = Math.max(0, n | 0); if (n === this.wn) return; this.wn = n; this.publish(false); }
  cheer(m) {
    if (!m || (typeof m.e !== 'string' && !Number.isInteger(m.l))) return;
    const msg = { t: 'cheer', e: m.e, l: m.l, n: String(m.n || '').slice(0, 16), a: [...String(m.a || '')].slice(0, 2).join('') };
    this.broadcastRaw(msg);
    this.onCheer(msg);
  }

  // v33: who is talking in the voice chat, sent only when it changes
  onTalk() {}
  setTalking(seats) {
    const key = seats.slice().sort().join(',');
    if (key === this.talkKey) return;
    this.talkKey = key;
    const msg = { t: 'talk', seats };
    this.broadcastRaw(msg);
    this.onTalk(msg);
  }

  // v33: something funny thrown at another player's picture; everyone sees it
  throwItem(pid, to, item, fromSeat = null) {
    const seat = fromSeat ?? this.seats.findIndex(s => s.pid === pid);
    to = to | 0;
    if (seat < 0 || seat === to || !this.seats[to] || this.seats[to].kind === 'open' || !THROWS.includes(item)) return;
    if (!this.state || this.state.phase === 'over') return;
    const now = Date.now(), key = 's' + seat;
    if (now - (this.throwAt[key] || 0) < THROW_GAP) return;
    this.throwAt[key] = now;
    const msg = { t: 'throw', from: seat, to, item };
    this.broadcastRaw(msg);
    this.onThrow(msg);
    // an AI player now and then throws something back
    const tgt = this.seats[to];
    if (tgt.kind === 'bot' && fromSeat == null && Math.random() < 0.4) {
      const BACK = ['laugh', 'angry', 'tomato', 'egg', 'kiss', 'slipper', 'cake', 'balloon', 'snow', 'banana', 'pillow', 'mosquito', 'sleepy', 'clap', 'chicken', 'frog', 'duck', 'ghost', 'mustache', 'clown', 'tickle', 'disco'];
      const back = BACK[Math.floor(Math.random() * BACK.length)];
      setTimeout(() => { if (this.seats[to] && this.seats[to].kind === 'bot') this.throwItem(null, seat, back, to); }, 2600 + Math.random() * 900);
    }
  }

  // v43: chat. to = -1 for everyone at the table, or a seat for one player alone. The host cleans
  // every message, keeps each player to a few a minute and passes a private one only to those two.
  chat(pid, to, text, fromSeat = null) {
    if (!this.chatCfg.on) return false;
    const seat = fromSeat ?? this.seats.findIndex(s => s.pid === pid);
    if (seat < 0 || !this.seats[seat] || this.seats[seat].kind !== 'human') return false;
    to = to == null || to < 0 ? -1 : to | 0;
    if (to >= 0 && (to === seat || !this.seats[to] || this.seats[to].kind !== 'human')) return false;
    const raw = String(text || '').trim();
    if (!this.chatCfg.free && !QUICK.includes(raw)) return false;   // the admin allows only the ready phrases
    const clean = cleanChat(raw);
    if (!clean) return false;
    const now = Date.now(), list = (this.chatAt[seat] || []).filter(t => now - t < CHAT_BURST[1]);
    if (list.length && now - list[list.length - 1] < CHAT_GAP) return false;
    if (list.length >= CHAT_BURST[0]) return false;
    list.push(now); this.chatAt[seat] = list;
    const msg = { t: 'chat', from: seat, to, text: clean, id: ++this.chatSeq };
    if (to < 0) { this.broadcastRaw(msg); this.onChat(msg); return true; }
    for (const k of [seat, to]) {
      const p = this.seats[k].pid;
      if (p === this.me.pid) this.onChat(msg); else if (p && this.seats[k].connected) this.send(p, msg);
    }
    return true;
  }

  // A message from a remote player.
  handle(pid, msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello': this.join(pid, String(msg.name || '').slice(0, 16), [...String(msg.avatar || '')].slice(0, 2).join(''), String(msg.uid || '').slice(0, 36), String(msg.cc || '').toUpperCase().slice(0, 2), msg.sk, String(msg.ph || '').slice(0, 80)); break;
      case 'roll': this.act(pid, { type: 'roll' }); break;
      case 'move': this.act(pid, { type: 'move', color: msg.color, token: msg.token | 0 }); break;
      case 'sit': this.sit(pid, msg.seat | 0); break;
      case 'emoji': this.emoji(pid, msg.e); break;
      case 'throw': this.throwItem(pid, msg.to, String(msg.item || '')); break;
      case 'chat': this.chat(pid, msg.to, String(msg.text || '').slice(0, 400)); break;
      case 'mic': this.setMic(pid, !!msg.on); break;
      case 'sync': this.send(pid, this.lobbyMsg()); if (this.state) this.send(pid, this.stateMsg()); break;
      case 'bye': this.leave(pid, true); break;
      case 'watchon': if (this.seats.some(s => s.pid === pid)) this.onWatchOn(); break;   // v65: a player wants to share the watch link
    }
  }

  destroy() { clearTimeout(this.timer); for (const k in this.rejoinTimers) clearTimeout(this.rejoinTimers[k]); this.rejoinTimers = {}; }
}

// The client keeps the host's latest lobby and state.
export class ClientCore {
  constructor({ me, send, onChange = () => {}, onEmoji = () => {}, onThrow = () => {}, onSay = () => {}, onFull = () => {}, onRematch = () => {}, onChat = () => {} }) {
    this.onChat = onChat;
    this.onSay = onSay;
    this.me = me;
    this.sendRaw = send;
    this.onChange = onChange;
    this.onEmoji = onEmoji;
    this.onThrow = onThrow;
    this.onFull = onFull;
    this.onRematch = onRematch;
    this.onCheer = () => {}; this.onWatch = () => {};
    this.lobby = null;
    this.state = null;
    this.seat = -1;
    this.deadline = 0;
  }
  hello() { this.sendRaw({ t: 'hello', proto: PROTO, name: this.me.name, avatar: this.me.avatar || '', pid: this.me.pid, uid: this.me.uid || '', cc: this.me.cc || '', sk: this.me.sk || undefined, ph: this.me.ph || undefined }); }
  handle(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'welcome': this.seat = msg.seat; break;
      case 'lobby':
        this.lobby = msg;
        for (const s of msg.seats) s.awayUntil = s.away ? Date.now() + s.away : 0;
        if (!msg.started) this.state = null;
        this.seat = msg.seats.findIndex(s => s.pid === this.me.pid);
        this.onChange(this);
        break;
      case 'state':
        if (!this.state || !msg.state || msg.state.seq >= this.state.seq || msg.state.seq <= 1) {
          this.state = msg.state;
          this.deadline = msg.deadline ? Date.now() + msg.deadline : 0;
          if (msg.turnMs) this.turnMs = msg.turnMs;
          this.onChange(this);
        }
        break;
      case 'emoji': this.onEmoji(msg); break;
      case 'talk': if (Array.isArray(msg.seats)) this.onTalk({ seats: msg.seats.slice(0, 4).map(n => n | 0) }); break;
      case 'throw': if (THROWS.includes(msg.item)) this.onThrow({ from: msg.from | 0, to: msg.to | 0, item: msg.item }); break;
      case 'chat': { const text = cleanChat(msg.text); if (text) this.onChat({ from: msg.from | 0, to: msg.to == null || msg.to < 0 ? -1 : msg.to | 0, text, id: msg.id | 0 }); break; }
      case 'say': if (typeof msg.text === 'string') this.onSay({ seat: msg.seat | 0, text: msg.text.slice(0, 140) }); break;
      case 'full': this.onFull(msg); break;
      case 'cheer': this.onCheer({ e: typeof msg.e === 'string' ? msg.e.slice(0, 8) : undefined, l: Number.isInteger(msg.l) ? msg.l : undefined, n: String(msg.n || '').slice(0, 16), a: [...String(msg.a || '')].slice(0, 2).join('') }); break;
      case 'wcount': case 'wwelcome': case 'wslow': case 'wfull': case 'wchat': this.onWatch(msg); break;
      case 'rematch': this.state = null; this.onRematch(); this.onChange(this); break;
    }
  }
  roll() { this.sendRaw({ t: 'roll' }); }
  move(color, token) { this.sendRaw({ t: 'move', color, token }); }
  sit(seat) { this.sendRaw({ t: 'sit', seat }); }
  emoji(e) { this.sendRaw({ t: 'emoji', e }); }
  onTalk() {}
  throwItem(to, item) { this.sendRaw({ t: 'throw', to, item }); }
  chat(to, text) { this.sendRaw({ t: 'chat', to, text }); }
  mic(on) { this.sendRaw({ t: 'mic', on: !!on }); }
  watchOn() { this.sendRaw({ t: 'watchon' }); }
}
