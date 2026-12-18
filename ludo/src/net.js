// লুডু আড্ডা: game sessions.
// HostCore runs the real game (dice, rules, bots, timers). ClientCore mirrors
// it from messages. Both talk through a tiny transport so the same code runs
// over PeerJS (WebRTC), in one browser (local play) or in node tests.
import * as R from './rules.js?v=15';
import { chooseMove } from './bot.js?v=15';

export const PROTO = 1;
export const SEAT_COLORS = { '1v1': ['red', 'yellow'], '2v2': ['red', 'green', 'yellow', 'blue'] };

export const DEFAULT_TIMING = {
  diceMs: 700,      // dice animation
  stepMs: 160,      // one square of token movement
  botThink: 550,    // extra pause before a bot acts
  turnMs: 30000,    // online human turn limit; then the game plays for them
  awayMs: 1500,     // a disconnected player's turn is played after this
};

export function animMs(state, timing) {
  const e = state && state.last;
  if (!e) return 0;
  if (e.type === 'move') {
    const steps = e.from === -1 ? 1 : e.to - e.from;
    return steps * timing.stepMs + (e.captures && e.captures.length ? 1700 : 120);
  }
  if (e.type === 'roll' || e.type === 'noMove' || e.type === 'threeSixes') return timing.diceMs + (e.type === 'roll' ? 0 : 700);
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
    return o && o.kind !== 'open' ? { ...o, color } : { color, kind: 'open', pid: null, name: '', avatar: '', connected: false };
  });
}

export class HostCore {
  /**
   * me: {pid, name}; send(pid, msg) and broadcast(msg) deliver to remote players.
   * local: true for a game on one device (no remote players, no turn timer).
   */
  constructor({ me, mode = '1v1', send = () => {}, broadcast = () => {}, timing = {}, local = false, code = null, onChange = () => {}, onEmoji = () => {}, restore = null }) {
    this.me = me;
    this.code = code;
    this.send = send;
    this.broadcastRaw = broadcast;
    this.timing = { ...DEFAULT_TIMING, ...timing };
    this.local = local;
    this.onChange = onChange;
    this.onEmoji = onEmoji;
    this.timer = null;
    this.turnDeadline = 0;
    if (restore) {
      this.mode = restore.mode;
      this.seats = restore.seats.map(s => ({ ...s, connected: s.pid === me.pid || s.kind === 'bot' || (local && s.kind === 'human') }));
      this.state = restore.state;
      if (this.state && this.state.phase !== 'over') this.schedule();
    } else {
      this.mode = mode;
      this.seats = makeSeats(mode);
      this.seats[0] = { ...this.seats[0], kind: 'human', pid: me.pid, uid: me.uid || '', name: me.name, avatar: me.avatar || '', connected: true };
      this.state = null;
    }
  }

  snapshot() { return { mode: this.mode, seats: this.seats, state: this.state, code: this.code }; }

  lobbyMsg() {
    return { t: 'lobby', mode: this.mode, seats: this.seats.map(s => ({ color: s.color, kind: s.kind, name: s.name, avatar: s.avatar || '', mic: !!s.mic, connected: s.connected, pid: s.pid })), started: !!this.state, code: this.code };
  }

  stateMsg() {
    return { t: 'state', state: this.state, deadline: this.turnDeadline ? this.turnDeadline - Date.now() : 0 };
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

  setSeatKind(i, kind) {
    // host toggles an empty seat between open, bot and (on local play) a person on this device
    if (this.state) return;
    const s = this.seats[i];
    if (!s || (s.kind === 'human' && s.pid && s.pid !== '__local' + i)) return;
    if (kind === 'bot') this.seats[i] = { ...s, kind: 'bot', pid: null, name: 'কম্পিউটার', avatar: '', connected: true };
    else if (kind === 'local') this.seats[i] = { ...s, kind: 'human', pid: '__local' + i, name: 'খেলোয়াড় ' + (i + 1), connected: true };
    else this.seats[i] = { ...s, kind: 'open', pid: null, uid: '', name: '', avatar: '', connected: false };
    this.publish(false);
  }

  join(pid, name, avatar = '', uid = '') {
    uid = /^[0-9a-f-]{36}$/i.test(uid || '') ? uid : '';
    const existing = this.seats.findIndex(s => s.pid === pid);
    if (existing >= 0) {
      this.seats[existing].connected = true;
      if (uid) this.seats[existing].uid = uid;
      if (name) this.seats[existing].name = name;
      if (avatar) this.seats[existing].avatar = avatar;
      this.send(pid, { t: 'welcome', proto: PROTO, seat: existing });
      this.publish();
      this.schedule();
      return existing;
    }
    if (this.state) { this.send(pid, { t: 'full', started: true }); return -1; }
    const order = this.seats.map((_, i) => i);
    const free = order.find(i => this.seats[i].kind === 'open');
    if (free == null) { this.send(pid, { t: 'full' }); return -1; }
    this.seats[free] = { ...this.seats[free], kind: 'human', pid, uid, name: name || 'বন্ধু', avatar, connected: true };
    this.send(pid, { t: 'welcome', proto: PROTO, seat: free });
    this.publish();
    return free;
  }

  leave(pid) {
    const i = this.seats.findIndex(s => s.pid === pid);
    if (i < 0) return;
    if (!this.state) this.seats[i] = { ...this.seats[i], kind: 'open', pid: null, uid: '', name: '', avatar: '', connected: false };
    else { this.seats[i].connected = false; this.seats[i].mic = false; }
    this.publish(false);
    this.schedule();
  }

  sit(pid, seat) {
    if (this.state) return;
    const from = this.seats.findIndex(s => s.pid === pid);
    const to = this.seats[seat];
    if (from < 0 || !to || to.kind !== 'open') return;
    this.seats[seat] = { ...this.seats[from], color: to.color };
    this.seats[from] = { color: this.seats[from].color, kind: 'open', pid: null, name: '', avatar: '', connected: false };
    this.publish(false);
  }

  canStart() { return !this.state && this.seats.every(s => s.kind !== 'open'); }

  start() {
    if (!this.canStart()) return false;
    this.state = R.createGame(this.mode, this.seats.map(s => ({ name: s.name, kind: s.kind, id: s.pid })));
    this.state.seq = 1;
    this.publish();
    this.schedule();
    return true;
  }

  rematch() {
    if (!this.state || this.state.phase !== 'over') return;
    this.state = null;
    clearTimeout(this.timer);
    this.turnDeadline = 0;
    for (const s of this.seats) if (s.kind === 'human' && !s.connected) Object.assign(s, { kind: 'open', pid: null, uid: '', name: '', avatar: '' });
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
        this.state = R.applyRoll(s, action.dice || R.randomDice());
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
    return true;
  }

  autoAction() {
    const s = this.state;
    if (!s || s.phase === 'over') return;
    if (s.phase === 'roll') this.doAction({ type: 'roll' });
    else {
      const m = chooseMove(s);
      if (m) this.doAction({ type: 'move', color: m.color, token: m.token });
    }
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
    if (seat.kind === 'bot') delay = wait + this.timing.botThink;
    else if (!seat.connected) delay = wait + this.timing.awayMs;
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

  // A message from a remote player.
  handle(pid, msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'hello': this.join(pid, String(msg.name || '').slice(0, 16), [...String(msg.avatar || '')].slice(0, 2).join(''), String(msg.uid || '').slice(0, 36)); break;
      case 'roll': this.act(pid, { type: 'roll' }); break;
      case 'move': this.act(pid, { type: 'move', color: msg.color, token: msg.token | 0 }); break;
      case 'sit': this.sit(pid, msg.seat | 0); break;
      case 'emoji': this.emoji(pid, msg.e); break;
      case 'mic': this.setMic(pid, !!msg.on); break;
      case 'sync': this.send(pid, this.lobbyMsg()); if (this.state) this.send(pid, this.stateMsg()); break;
      case 'bye': this.leave(pid); break;
    }
  }

  destroy() { clearTimeout(this.timer); }
}

// The client keeps the host's latest lobby and state.
export class ClientCore {
  constructor({ me, send, onChange = () => {}, onEmoji = () => {}, onFull = () => {}, onRematch = () => {} }) {
    this.me = me;
    this.sendRaw = send;
    this.onChange = onChange;
    this.onEmoji = onEmoji;
    this.onFull = onFull;
    this.onRematch = onRematch;
    this.lobby = null;
    this.state = null;
    this.seat = -1;
    this.deadline = 0;
  }
  hello() { this.sendRaw({ t: 'hello', proto: PROTO, name: this.me.name, avatar: this.me.avatar || '', pid: this.me.pid, uid: this.me.uid || '' }); }
  handle(msg) {
    if (!msg || typeof msg !== 'object') return;
    switch (msg.t) {
      case 'welcome': this.seat = msg.seat; break;
      case 'lobby':
        this.lobby = msg;
        if (!msg.started) this.state = null;
        this.seat = msg.seats.findIndex(s => s.pid === this.me.pid);
        this.onChange(this);
        break;
      case 'state':
        if (!this.state || !msg.state || msg.state.seq >= this.state.seq || msg.state.seq <= 1) {
          this.state = msg.state;
          this.deadline = msg.deadline ? Date.now() + msg.deadline : 0;
          this.onChange(this);
        }
        break;
      case 'emoji': this.onEmoji(msg); break;
      case 'full': this.onFull(msg); break;
      case 'rematch': this.state = null; this.onRematch(); this.onChange(this); break;
    }
  }
  roll() { this.sendRaw({ t: 'roll' }); }
  move(color, token) { this.sendRaw({ t: 'move', color, token }); }
  sit(seat) { this.sendRaw({ t: 'sit', seat }); }
  emoji(e) { this.sendRaw({ t: 'emoji', e }); }
  mic(on) { this.sendRaw({ t: 'mic', on: !!on }); }
}
