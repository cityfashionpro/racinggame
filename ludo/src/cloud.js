// লুডু আড্ডা: the optional online account (Supabase).
// With src/config.js empty this file does nothing and the game stays fully
// offline, exactly as before. With it filled in, the player gets a server
// account (no password: an anonymous sign-in kept on this device), and coins,
// the daily bonus, friends, notifications and live rooms go through the server.
//
// Coins are only for fun inside the game: they can't be cashed out, sent to
// another player or bet. Every change to them happens in a database function.
import { CONFIG, cloudConfigured } from './config.js?v=24';

const SCRIPT = new URL('../vendor/supabase.min.js?v=24', import.meta.url).href;
const SEEN_KEY = 'ludo:notif-seen';

function loadScript(src) {
  if (globalThis.supabase && globalThis.supabase.createClient) return Promise.resolve();
  return new Promise((ok, bad) => {
    const s = document.createElement('script');
    s.src = src; s.async = true;
    s.onload = () => ok(); s.onerror = () => bad(new Error('script'));
    document.head.appendChild(s);
  });
}

const listeners = {};
function emit(ev, x) { (listeners[ev] || []).forEach(f => { try { f(x); } catch (e) { console.error(e); } }); }

export const cloud = {
  enabled: cloudConfigured(),
  ready: false,
  sb: null,
  uid: '',
  profile: null,     // {id, code, name, avatar, coins, xp, played, won, daily_ready, daily_streak, banned}
  live: { config: {}, events: [], offers: [] },
  notes: [],         // newest first
  banned: false,
  _room: null,

  on(ev, f) { (listeners[ev] = listeners[ev] || []).push(f); },

  async start({ name, avatar, platform }) {
    if (!this.enabled) return null;
    let step = 'script';
    try {
      await loadScript(SCRIPT);
      step = 'client';
      this.sb = globalThis.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
        auth: { storageKey: 'ludo-player', persistSession: true, autoRefreshToken: true },
      });
      step = 'session';
      let { data: { session } } = await this.sb.auth.getSession();
      if (!session) {
        step = 'sign-in';
        const r = await this.sb.auth.signInAnonymously();
        if (r.error) throw r.error;
        session = r.data.session;
      }
      this.uid = session.user.id;
      step = 'profile';
      await this.saveProfile({ name, avatar, platform });
      this.ready = true;
      this.refreshLive();
      this.loadNotes();
      this.listen();
      clearInterval(this._hb);
      this._hb = setInterval(() => this.heartbeat(), 60000);
      document.addEventListener('visibilitychange', () => { if (!document.hidden && this.ready) this.heartbeat(); });
      emit('ready', this.profile);
      return this.profile;
    } catch (e) {
      console.warn('cloud', e);
      if (String(e && e.message).includes('banned')) { this.banned = true; emit('banned'); }
      emit('error', { step, message: (e && (e.message || e.code)) || String(e) });
      return null;
    }
  },

  async rpc(fn, args = {}) {
    if (!this.sb) throw new Error('offline');
    const { data, error } = await this.sb.rpc(fn, args);
    if (error) {
      if (String(error.message).includes('banned')) { this.banned = true; emit('banned'); }
      throw error;
    }
    return data;
  },

  setProfile(p) {
    if (!p) return;
    this.profile = p;
    emit('profile', p);
  },
  setCoins(n) {
    if (this.profile && typeof n === 'number') { this.profile.coins = n; emit('profile', this.profile); }
  },

  async saveProfile({ name, avatar, platform } = {}) {
    this.setProfile(await this.rpc('ensure_profile', { p_name: name || null, p_avatar: avatar || null, p_platform: platform || null }));
    return this.profile;
  },
  async heartbeat() { try { this.setProfile(await this.rpc('heartbeat')); } catch {} },

  async refreshLive() {
    try { this.live = (await this.rpc('get_live')) || this.live; } catch {}
    this.live.config = this.live.config || {};
    emit('live', this.live);
  },
  event() { return (this.live.events || [])[0] || null; },
  cfg(k, d) { const v = this.live.config && this.live.config[k]; return v === undefined || v === null ? d : v; },

  async claimDaily() {
    const r = await this.rpc('claim_daily');
    if (r && r.ok) { this.profile.daily_ready = false; this.profile.daily_streak = r.streak; }
    else if (r && r.reason === 'already') this.profile.daily_ready = false;
    this.setCoins(r && r.coins);
    return r;
  },
  async reportGame({ room, online, won, captures, homes }) {
    const r = await this.rpc('report_game', { p_room: room || null, p_mode: online ? 'online' : 'offline', p_won: !!won, p_captures: captures | 0, p_homes: homes | 0 });
    if (r && r.ok) { this.profile.played++; if (won) this.profile.won++; this.profile.xp += r.xp || 0; }
    this.setCoins(r && r.coins);
    return r;
  },
  // coin tables: the entry is held when the game starts, the pot is paid when the players' apps agree on the winner
  async stakeHold(room, entry) {
    const r = await this.rpc('stake_hold', { p_room: room, p_entry: entry | 0 });
    this.setCoins(r && r.coins);
    return r || {};
  },
  async stakeReport(room, winner) {
    const r = await this.rpc('stake_report', { p_room: room, p_winner: winner | 0 });
    this.setCoins(r && r.coins);
    return r || {};
  },
  async claimAd() {
    const r = await this.rpc('claim_ad_reward');
    this.setCoins(r && r.coins);
    return r;
  },

  // ---- friends ----
  friends() { return this.rpc('list_friends').then(r => r || []); },
  addFriend(code) { return this.rpc('send_friend_request', { p_code: String(code || '').trim().toUpperCase() }); },
  respond(uid, accept) { return this.rpc('respond_friend', { p_other: uid, p_accept: !!accept }); },
  invite(uid, room) { return this.rpc('invite_friend', { p_friend: uid, p_room: room }); },

  // ---- notifications ----
  seenId() { return +(localStorage.getItem(SEEN_KEY) || 0); },
  unread() { const s = this.seenId(); return this.notes.filter(n => n.id > s).length; },
  markSeen() { if (this.notes[0]) localStorage.setItem(SEEN_KEY, String(this.notes[0].id)); emit('notes', this.notes); },
  async loadNotes() {
    const { data } = await this.sb.from('notifications').select('*').order('id', { ascending: false }).limit(40);
    this.notes = data || [];
    emit('notes', this.notes);
  },
  listen() {
    if (this._ch) return;
    this._ch = this.sb.channel('me-' + this.uid)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications' }, ({ new: n }) => {
        if (!n || (n.user_id && n.user_id !== this.uid)) return;
        if (this.notes.some(x => x.id === n.id)) return;
        this.notes.unshift(n);
        this.notes.length = Math.min(this.notes.length, 60);
        emit('notes', this.notes);
        emit('note', n);
        if (n.kind === 'reward' || n.kind === 'admin') this.heartbeat();
        if (n.kind === 'event' || n.kind === 'offer') this.refreshLive();
      })
      .subscribe();
  },

  // ---- live rooms: the host keeps the room's row up to date for the admin panel ----
  // Called on every change; sends at most about once a second.
  roomSync(code, mode, status, players, state, entry = 0) {
    if (!this.ready || !code) return;
    const want = { code, mode, status, players, state, entry: entry | 0 };
    const r = this._room && this._room.code === code ? this._room : (this._room = { code, sent: 0, timer: null, closed: false });
    r.want = want;
    if (r.timer) return;
    const wait = Math.max(0, 1000 - (Date.now() - r.sent));
    r.timer = setTimeout(async () => {
      r.timer = null; r.sent = Date.now();
      const w = r.want;
      try {
        const res = await this.rpc('room_sync', { p_code: w.code, p_mode: w.mode, p_status: w.status, p_players: w.players, p_state: w.state, p_entry: w.entry });
        if (res && res.closed && !r.closed) { r.closed = true; emit('roomClosed', { code, reason: res.reason }); }
      } catch {}
      if (!r.sub && this.sb) {
        r.sub = this.sb.channel('room-' + code)
          .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rooms', filter: 'code=eq.' + code }, ({ new: row }) => {
            if (row && row.closed && !r.closed) { r.closed = true; emit('roomClosed', { code, reason: row.close_reason }); }
          })
          .subscribe();
      }
    }, wait);
  },
  roomEnd(code) {
    const r = this._room;
    if (!r || r.code !== code) return;
    clearTimeout(r.timer); r.timer = null;
    if (r.sub) { try { this.sb.removeChannel(r.sub); } catch {} }
    if (!r.closed && r.want) this.rpc('room_sync', { p_code: code, p_mode: r.want.mode, p_status: 'ended', p_players: r.want.players, p_state: null, p_entry: r.want.entry | 0 }).catch(() => {});
    this._room = null;
  },
};
