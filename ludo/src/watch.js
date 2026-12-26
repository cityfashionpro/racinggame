// v65: watching a game. Anyone with the watch link or the room code can watch a game as a guest.
// A watcher only sees the board: they never sit, roll or move, and nothing they send reaches the
// game itself. They can send an emoji or one of a few ready cheer lines (said by a recorded voice),
// a few times a minute. Players can mute all watchers on their phone. Signed-in watchers can also
// write to each other; the players never see that chat.
//
// Ludo is a game of mistakes: nobody watching may tell a player which piece to move. So the cheer
// lines are plain encouragement, there is no way to point at a piece, and the watchers' chat stays
// among the watchers.
import { cleanChat, CHAT_GAP, CHAT_BURST } from './chat.js?v=92';

export const WATCH_MAX = 20;               // watchers at one game
export const CHEER_GAP = 6000;             // ms between two cheers from one watcher
export const CHEER_BURST = [5, 60000];     // at most 5 cheers a minute from one watcher
export const CHEER_ALL_GAP = 2500;         // ms between any two cheers the players hear
export const CHEER_EMOJI = ['👏', '🔥', '😂', '😮', '❤️', '👍', '😢', '🎉'];

// Each cheer: the words in each language, and the recorded take that says it (event, take index).
// Hindi has no take of its own for some lines: the Urdu take is used, it sounds the same.
export const CHEERS = [
  { bn: 'এবার খেলাটা জমবে!', en: 'Now the fun begins!', hi: 'चलो, खेल जमाते हैं!', ur: 'اب کھیل جمے گا!', ar: 'الآن ستحلو اللعبة!',
    take: { ar: ['start', 3], bn: ['start', 3], en: ['start', 1], hi: ['start', 1], ur: ['start', 0] } },
  { bn: 'মামা, খেলাটা সিরিয়াস!', en: 'Bro, this is serious!', hi: 'भाई, खेल सीरियस है!', ur: 'بھائی، کھیل سیریس ہے!', ar: 'يا صاحبي، اللعبة جادة!',
    take: { ar: ['start', 5], bn: ['start', 5], en: ['start', 2], hi: ['start', 7] } },
  { bn: 'ওস্তাদের চাল!', en: 'A master move!', hi: 'उस्ताद की चाल!', ur: 'استادوں والی چال!', ar: 'حركة المعلّم!',
    take: { ar: ['good_move', 0], bn: ['good_move', 0], en: ['good_move', 0], hi: ['good_move', 0], ur: ['good_move', 0] } },
  { bn: 'উফফ, কী দান মারলা!', en: 'What a roll!', hi: 'क्या दाँव मारा!', ur: 'کیا داؤ مارا!', ar: 'يا سلام، يا لها من رمية!',
    take: { ar: ['six', 3], bn: ['six', 3], en: ['six', 3] } },
  { bn: 'ধৈর্য ধরো, আসবে আসবে!', en: "Patience, it's coming!", hi: 'सब्र करो, आ जाएगा!', ur: 'صبر کرو، آ جائے گا!', ar: 'اصبر، ستأتي، ستأتي!',
    take: { ar: ['no_six', 2], bn: ['no_six', 2], en: ['no_six', 2], hi: ['ur', 'no_six', 3], ur: ['no_six', 3] } },
  { bn: 'লুডু খেলো, টেনশন নিও না!', en: "It's just a game, bro!", hi: 'खेल है भाई, टेंशन मत लो!', ur: 'کھیل ہے بھائی، ٹینشن مت لو!', ar: 'إنها مجرد لودو، لا تقلق!',
    take: { ar: ['lose', 3], bn: ['lose', 3], en: ['lose', 3], hi: ['lose', 0] } },
];
export function cheerText(id, lang) { const c = CHEERS[id]; return c ? c[lang] || c.bn : ''; }
/** [lang, event, take] of the recorded line for this cheer, or null (then only the words show) */
export function cheerTake(id, lang) {
  const c = CHEERS[id], t = c && c.take[lang];
  if (!t) return null;
  return t.length === 3 ? t : [lang, t[0], t[1]];
}

// ready phrases for watchers who may not write freely (the admin's switch); none says how to play
export const WATCH_QUICK = ['দারুণ খেলা!', 'কে জিতবে?', 'জমে গেছে!', 'হা হা', 'উফফ!', '👋', '👍', '🔥'];

/** A watcher's name: short, and cleaned like chat (no numbers, links or bad words). */
export function cleanName(name) { return (cleanChat(String(name || '').slice(0, 24)) || '').slice(0, 16) || 'অতিথি'; }
const cleanAv = a => [...String(a || '')].slice(0, 2).join('');

/**
 * What a watcher may see of a message the host sends its players. A watcher sees the board, the
 * players' names and avatar emoji, emoji and throws and the AI's lines; never the players' chat,
 * their ids or photos.
 */
export function forWatchers(m) {
  if (!m || typeof m !== 'object') return null;
  switch (m.t) {
    case 'lobby':
      return { ...m, code: undefined, seats: m.seats.map((s, i) => ({ color: s.color, kind: s.kind, name: s.name, avatar: s.avatar || '', cc: s.cc || '', sk: s.sk, ai: !!s.ai, level: s.level, voice: s.voice, connected: s.connected, away: s.away || 0, gone: !!s.gone, pid: 'seat' + i, uid: '', ph: '', mic: false })) };
    case 'state': case 'emoji': case 'throw': case 'say': case 'rematch': case 'cheer':
      return m;
    default: return null;
  }
}

/**
 * The watchers of one game, on the device that runs it. send(wid, msg) reaches one watcher,
 * toAll(msg) every watcher. cheer(msg) hands a cheer to the game (players and watchers);
 * onCount(n, list) tells the players how many watch.
 */
export class WatchRoom {
  constructor({ send, toAll, cheer, onCount = () => {}, chatOn = () => true, chatFree = () => true, max = WATCH_MAX }) {
    this.send = send; this.toAll = toAll; this.cheerOut = cheer; this.onCount = onCount;
    this.chatOn = chatOn; this.chatFree = chatFree; this.max = max;
    this.w = new Map();   // wid -> {name, avatar, uid, acct, cheers: [], chats: []}
    this.lastCheer = 0; this.seq = 0;
  }
  list() { return [...this.w.values()].map(x => ({ name: x.name, avatar: x.avatar })); }
  count() { this.onCount(this.w.size, this.list()); this.toAll({ t: 'wcount', n: this.w.size }); }
  /** a watcher said hello; false = the game is full of watchers */
  join(wid, m = {}) {
    if (!this.w.has(wid) && this.w.size >= this.max) { this.send(wid, { t: 'wfull' }); return false; }
    const uid = String(m.uid || '').slice(0, 36);
    this.w.set(wid, { name: cleanName(m.name), avatar: cleanAv(m.avatar), uid, acct: !!m.acct && !!uid, cheers: (this.w.get(wid) || {}).cheers || [], chats: [] });
    this.send(wid, { t: 'wwelcome', chat: this.chatOn(), free: this.chatFree(), n: this.w.size });
    this.count();
    return true;
  }
  leave(wid) { if (this.w.delete(wid)) this.count(); }
  /** a cheer from a watcher: {e} an emoji, or {l} one of the ready lines */
  cheer(wid, m = {}) {
    const x = this.w.get(wid);
    if (!x) return false;
    let msg = null;
    if (typeof m.e === 'string' && CHEER_EMOJI.includes(m.e)) msg = { t: 'cheer', e: m.e };
    else if (Number.isInteger(m.l) && CHEERS[m.l]) msg = { t: 'cheer', l: m.l };
    if (!msg) return false;
    const now = Date.now(), recent = x.cheers.filter(t => now - t < CHEER_BURST[1]);
    const wait = Math.max(recent.length ? recent[recent.length - 1] + CHEER_GAP - now : 0,
      recent.length >= CHEER_BURST[0] ? recent[0] + CHEER_BURST[1] - now : 0, this.lastCheer + CHEER_ALL_GAP - now);
    if (wait > 0) { this.send(wid, { t: 'wslow', ms: wait }); return false; }
    x.cheers = [...recent, now]; this.lastCheer = now;
    this.cheerOut({ ...msg, n: x.name, a: x.avatar });
    return true;
  }
  /** a chat line among the watchers (signed-in watchers only); the players never get it */
  chat(wid, m = {}) {
    const x = this.w.get(wid);
    if (!x || !x.acct || !this.chatOn()) return false;
    const raw = String(m.text || '').trim().slice(0, 400);
    if (!this.chatFree() && !WATCH_QUICK.includes(raw)) return false;
    const text = cleanChat(raw);
    if (!text) return false;
    const now = Date.now(), list = x.chats.filter(t => now - t < CHAT_BURST[1]);
    if ((list.length && now - list[list.length - 1] < CHAT_GAP) || list.length >= CHAT_BURST[0]) return false;
    x.chats = [...list, now];
    this.toAll({ t: 'wchat', id: ++this.seq, from: wid.slice(0, 24), n: x.name, a: x.avatar, uid: x.uid, text });
    return true;
  }
  handle(wid, m) {
    if (!m || typeof m !== 'object') return;
    switch (m.t) {
      case 'hello': this.join(wid, m); break;
      case 'cheer': this.cheer(wid, m); break;
      case 'wchat': this.chat(wid, m); break;
      case 'bye': this.leave(wid); break;
    }
  }
}
