// লুডু আড্ডা: the optional online account (Supabase).
// With src/config.js empty this file does nothing and the game stays fully
// offline, exactly as before. With it filled in, the player gets a server
// account (no password: an anonymous sign-in kept on this device), and coins,
// the daily bonus, friends, notifications and live rooms go through the server.
//
// Coins are only for fun inside the game: they can't be cashed out, sent to
// another player or bet. Every change to them happens in a database function.
import { CONFIG, cloudConfigured } from './config.js?v=93';
import { nativeAuth } from './native.js?v=93';
const NATIVE_BACK = 'com.ludoadda.aue://auth';   // v80: the app's package on Google Play
function isNative() { const C = globalThis.Capacitor; return !!(C && (C.isNativePlatform ? C.isNativePlatform() : C.isNative)); }

const SCRIPT = new URL('../vendor/supabase.min.js?v=93', import.meta.url).href;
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
      this.readAuthNote();
      // the Android app gets Google's answer through a link back into the app (PKCE); the web reads it from the address
      this.sb = globalThis.supabase.createClient(CONFIG.SUPABASE_URL, CONFIG.SUPABASE_ANON_KEY, {
        auth: { storageKey: 'ludo-player', persistSession: true, autoRefreshToken: true, ...(isNative() ? { flowType: 'pkce', detectSessionInUrl: false } : {}) },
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
      this.user = session.user;
      this.watchAuth();
      step = 'profile';
      try { await this.saveProfile({ name, avatar, platform }); }
      catch (e) {
        // v92: this device still holds the sign-in of an account that was deleted (by the player, an admin or in Supabase):
        // the server no longer knows the account, so start again as a new guest instead of staying offline
        if (this.banned || !(await this.accountGone(e))) throw e;
        step = 'fresh-sign-in';
        this.uid = null;   // so the new guest's sign-in doesn't reload the page
        await this.sb.auth.signOut({ scope: 'local' }).catch(() => {});
        const r = await this.sb.auth.signInAnonymously();
        if (r.error) throw r.error;
        session = r.data.session;
        this.uid = session.user.id;
        this.user = session.user;
        step = 'profile';
        await this.saveProfile({ name, avatar, platform });
      }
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

  // ---------- accounts: guest (anonymous), Google, or email and password ----------
  user: null,
  authNote: null,     // an error that came back in the address after Google, shown once
  recovery: false,    // opened from a reset-password mail
  isGuest() {
    const u = this.user;
    if (!u) return true;
    if (u.is_anonymous === true) return true;
    if (u.is_anonymous === false) return false;
    return !u.email && !(u.identities || []).some(i => i.provider && i.provider !== 'anonymous');
  },
  account() {
    const u = this.user || {};
    const ids = (u.identities || []).map(i => i.provider);
    return { guest: this.isGuest(), email: u.email || '', pendingEmail: u.new_email || '', google: ids.includes('google'), emailLogin: ids.includes('email'), phone: u.phone ? '+' + String(u.phone).replace(/^\+/, '') : '', name: (u.user_metadata && (u.user_metadata.full_name || u.user_metadata.name)) || '' };
  },
  backUrl() { return isNative() ? NATIVE_BACK : location.origin + location.pathname; },
  readAuthNote() {
    if (/type=recovery/.test(location.hash + location.search)) this.recovery = true;
    // Supabase puts errors from Google in the address (?error=… or #error=…)
    const pick = str => { const q = new URLSearchParams(str); return q.get('error') ? { code: q.get('error_code') || q.get('error'), text: q.get('error_description') || '' } : null; };
    const note = pick(location.search.slice(1)) || pick(location.hash.slice(1));
    if (note) {
      this.authNote = note;
      try { history.replaceState(null, '', this.backUrl() + location.search.replace(/([?&])(error|error_code|error_description)=[^&]*/g, '').replace(/^&/, '?').replace(/^\?$/, '')); } catch {}
    }
  },
  watchAuth() {
    if (this._watching) return;
    this._watching = true;
    this.sb.auth.onAuthStateChange((ev, session) => {
      if (ev === 'PASSWORD_RECOVERY') { emit('recovery'); return; }
      if (!session || !session.user) return;
      if (this.uid && session.user.id !== this.uid) { location.reload(); return; }   // another account: start fresh with it
      this.user = session.user;
      if (ev === 'USER_UPDATED' || ev === 'SIGNED_IN' || ev === 'TOKEN_REFRESHED') emit('account', this.account());
    });
  },
  async authCall(p) { const r = await p; if (r && r.error) throw r.error; return r ? r.data : null; },
  // a guest keeps the same account (and coins) when Google is added to it
  async linkGoogle() { return this.oauth(this.sb.auth.linkIdentity({ provider: 'google', options: { redirectTo: this.backUrl(), skipBrowserRedirect: isNative() } })); },
  // Google for someone who already has an account; a new Google user gets one made on the spot
  async signInGoogle() { return this.oauth(this.sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: this.backUrl(), skipBrowserRedirect: isNative() } })); },
  // v53: a Google ID token from one-tap (website) or Android's account picker. A guest keeps the same
  // account and coins; a Google account that already has a game account signs in to that one instead.
  async googleToken(token, nonce, { switchOk = true } = {}) {
    if (this.isGuest()) {
      try {
        const d = await this.authCall(this.sb.auth.linkIdentity({ provider: 'google', token, nonce }));
        if (d && d.user) { this.user = d.user; emit('account', this.account()); }
        return { linked: true };
      } catch (e) {
        // v81: the Google account, or its email, already has a game account: sign in to that one
        if (!/identity_already_exists|email_exists|already.*linked|already exists|already (been )?registered/i.test(String(e && (e.code || e.message)))) throw e;
        if (!switchOk) { const x = new Error('identity_already_exists'); x.code = 'identity_already_exists'; throw x; }
      }
    }
    await this.authCall(this.sb.auth.signInWithIdToken({ provider: 'google', token, nonce }));
    return { switched: true };   // another account: the page reloads into it
  },
  // in the Android app Google opens in a browser tab, and comes back to the app with a code
  async oauth(p) {
    const d = await this.authCall(p);
    if (isNative() && d && d.url) { if (!(await nativeAuth.open(d.url))) throw new Error('browser'); }
    return d;
  },
  async finishNativeAuth(url) {
    const u = new URL(url.replace(/^[a-z.]+:\/\//i, 'https://x/'));
    const q = new URLSearchParams(u.search.slice(1) + '&' + u.hash.slice(1));
    nativeAuth.close();
    if (q.get('error')) { this.authNote = { code: q.get('error_code') || q.get('error'), text: q.get('error_description') || '' }; emit('authnote', this.authNote); return; }
    const code = q.get('code');
    if (code) await this.authCall(this.sb.auth.exchangeCodeForSession(code));
  },
  // ---------- v54: the player's own photo ----------
  // a small square picture in the public 'avatars' bucket, in the player's own folder
  photoUrl(path) {
    return path && /^[0-9a-f-]{36}\/[a-z0-9]{6,24}\.(webp|jpg)$/.test(path) && CONFIG.SUPABASE_URL ? CONFIG.SUPABASE_URL.replace(/\/$/, '') + '/storage/v1/object/public/avatars/' + path : '';
  },
  async uploadPhoto(blob) {
    if (!this.sb || !this.uid) throw new Error('offline');
    const ext = blob.type === 'image/jpeg' ? 'jpg' : 'webp';
    const name = Array.from(crypto.getRandomValues(new Uint8Array(8)), b => (b % 36).toString(36)).join('') + Date.now().toString(36).slice(-4);
    const path = `${this.uid}/${name}.${ext}`;
    const old = this.profile && this.profile.photo;
    const up = await this.sb.storage.from('avatars').upload(path, blob, { contentType: blob.type, cacheControl: '31536000', upsert: false });
    if (up && up.error) throw up.error;
    const r = await this.rpc('set_photo', { p_path: path });
    if (!r || !r.ok) { this.sb.storage.from('avatars').remove([path]).catch(() => {}); const e = new Error((r && r.reason) || 'photo'); e.code = r && r.reason; throw e; }
    this.setProfile(r.profile);
    if (old && old !== path) this.sb.storage.from('avatars').remove([old]).catch(() => {});
    return path;
  },
  async clearPhoto() {
    const old = this.profile && this.profile.photo;
    const r = await this.rpc('set_photo', { p_path: null });
    if (r && r.profile) this.setProfile(r.profile);
    if (old) this.sb.storage.from('avatars').remove([old]).catch(() => {});
  },
  async reportPhoto(uid) { return this.rpc('report_photo', { p_user: uid }); },
  // ---------- phone number: a code by SMS ----------
  // a guest (or a signed-in player) adds a number to the same account, so coins stay
  async addPhone(phone) { return this.authCall(this.sb.auth.updateUser({ phone })); },
  async verifyAddPhone(phone, token) {
    const d = await this.authCall(this.sb.auth.verifyOtp({ phone, token, type: 'phone_change' }));
    if (d && d.user) { this.user = d.user; emit('account', this.account()); }
    return d;
  },
  // a number that already has an account: sign in to that account with the code
  async phoneCode(phone) { return this.authCall(this.sb.auth.signInWithOtp({ phone, options: { shouldCreateUser: false } })); },
  async verifyPhoneLogin(phone, token) { return this.authCall(this.sb.auth.verifyOtp({ phone, token, type: 'sms' })); },
  // a guest becomes a saved account: Supabase mails a link to confirm the address, then the player sets a password
  async addEmail(email) {
    const d = await this.authCall(this.sb.auth.updateUser({ email }, { emailRedirectTo: this.backUrl() }));
    if (d && d.user) this.user = d.user;
    return d;
  },
  async signInEmail(email, password) { return this.authCall(this.sb.auth.signInWithPassword({ email, password })); },
  async resetPassword(email) { return this.authCall(this.sb.auth.resetPasswordForEmail(email, { redirectTo: this.backUrl() })); },
  async setPassword(password) {
    const d = await this.authCall(this.sb.auth.updateUser({ password }));
    if (d && d.user) this.user = d.user;
    return d;
  },
  async deleteAccount() {
    const ph = this.profile && this.profile.photo;   // v54: the photo goes with the account
    if (ph) await this.sb.storage.from('avatars').remove([ph]).catch(() => {});
    await this.rpc('delete_my_account');
    await this.sb.auth.signOut().catch(() => {});
    try { localStorage.removeItem('ludo:profile'); } catch {}
    location.reload();
  },
  async signOut() { await this.sb.auth.signOut().catch(() => {}); location.reload(); },

  // v92: true when the server says the signed-in account doesn't exist any more (not for a network failure)
  async accountGone(e) {
    if (e && (e.code === '23503' || /foreign key|not present in table|sub claim|does not exist/i.test(String(e.message)))) return true;
    try {
      const { data, error } = await this.sb.auth.getUser();
      if (error) return error.status === 401 || error.status === 403 || /sub claim|not exist|user not found/i.test(String(error.message));
      return !(data && data.user);
    } catch { return false; }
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
    if (r && r.ok) { this.profile.played++; if (won) this.profile.won++; this.profile.xp += r.xp || 0; if (r.streak != null) this.profile.win_streak = r.streak; if (r.challenge) this.profile.cday_wins = r.challenge.wins; }
    this.setCoins(r && r.coins);
    return r;
  },
  // v34: TURN servers from Cloudflare through our own function (the key stays on the server)
  async turn() {
    if (!this.ready || !this.sb.functions) return null;
    const { data, error } = await this.sb.functions.invoke('turn', { body: {} });
    if (error || !data || !data.ok || !Array.isArray(data.iceServers)) return null;
    return data;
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
  // v71: coin packs bought on the website with Online pay (the online-pay function checks every payment)
  async onlinePay(body) {
    if (!this.ready || !this.sb.functions) return { ok: false, reason: 'net' };
    try {
      const { data, error } = await this.sb.functions.invoke('online-pay', { body });
      let r = data;
      if (error) { try { r = await error.context.json(); } catch { r = null; } }
      r = r || { ok: false, reason: 'net' };
      if (typeof r.coins === 'number') this.setCoins(r.coins);
      return r;
    } catch { return { ok: false, reason: 'net' }; }
  },
  // v62: coin packs bought on the website with bKash (the bkash-pay function checks every payment with bKash)
  // v77: a Play Games code becomes a Google ID token on the server (the playgames-login function)
  async playGames(code) {
    if (!this.ready || !this.sb.functions) return { ok: false, reason: 'net' };
    try {
      const { data, error } = await this.sb.functions.invoke('playgames-login', { body: { code } });
      let r = data;
      if (error) { try { r = await error.context.json(); } catch { r = null; } }
      return r || { ok: false, reason: 'net' };
    } catch { return { ok: false, reason: 'net' }; }
  },
  async bkash(body) {
    if (!this.ready || !this.sb.functions) return { ok: false, reason: 'net' };
    try {
      const { data, error } = await this.sb.functions.invoke('bkash-pay', { body });
      let r = data;
      if (error) { try { r = await error.context.json(); } catch { r = null; } }
      r = r || { ok: false, reason: 'net' };
      if (typeof r.coins === 'number') this.setCoins(r.coins);
      return r;
    } catch { return { ok: false, reason: 'net' }; }
  },
  async claimAd() {
    const r = await this.rpc('claim_ad_reward');
    this.setCoins(r && r.coins);
    return r;
  },

  // ---- friends ----
  friends() { return this.rpc('list_friends').then(r => r || []); },
  playerCard(uid) { return this.rpc('player_card', { p_user: uid }); },
  friendById(uid) { return this.rpc('friend_by_id', { p_user: uid }); },
  async setCountry(cc, lang) { try { this.setProfile(await this.rpc('set_country', { p_country: cc || null, p_lang: lang || null })); } catch {} },
  addFriend(code) { return this.rpc('send_friend_request', { p_code: String(code || '').trim().toUpperCase() }); },
  respond(uid, accept) { return this.rpc('respond_friend', { p_other: uid, p_accept: !!accept }); },
  invite(uid, room) { return this.rpc('invite_friend', { p_friend: uid, p_room: room }); },
  challenge(uid, room, variant, entry) { return this.rpc('challenge_friend', { p_friend: uid, p_room: room, p_variant: variant, p_entry: entry | 0 }); },   // v39
  challengeNo(from, room) { return this.rpc('challenge_reply', { p_from: from, p_room: room }); },
  // v42: the dress-up room. Coins only buy looks; nothing ever turns back into coins.
  cosmetics(friend) { return this.rpc('cosmetics_list', { p_friend: friend || null }); },
  buyItem(item, friend, note) { return this.rpc('buy_cosmetic', { p_item: item, p_friend: friend || null, p_note: note || null }); },
  // v44: chat calls give up after a few seconds, so a slow network or a missing server update never holds anything up
  rpcSoon(fn, args, ms = 8000) { return Promise.race([this.rpc(fn, args), new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]); },
  reportChat(uid, room, reason, lines) { return this.rpcSoon('report_chat', { p_user: uid, p_room: room || null, p_reason: reason, p_lines: lines || [] }); },   // v43
  equip(kind, item) { return this.rpc('equip_cosmetic', { p_kind: kind, p_item: item || null }); },
  setLooks(inv, equip) {
    if (!this.profile) return;
    if (inv) this.profile.inv = inv;
    if (equip) this.profile.equip = equip;
    emit('profile', this.profile);
  },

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
