// লুডু আড্ডা: things only the Android app can do — AdMob ads, buying coins
// with Google Play Billing, and push notifications. In a web browser every
// function here quietly does nothing, so the web game never shows ads or a
// purchase button.
import { CONFIG } from './config.js?v=93';

function plugin(name) {
  const C = globalThis.Capacitor;
  if (!C || !(C.isNativePlatform ? C.isNativePlatform() : C.isNative)) return null;
  if (C.isPluginAvailable && !C.isPluginAvailable(name)) return null;
  try { return C.registerPlugin ? C.registerPlugin(name) : (C.Plugins && C.Plugins[name]) || null; } catch { return (C.Plugins && C.Plugins[name]) || null; }
}

// ---------------------------------------------------------------- ads
// v45: what to show comes from the admin panel (ad unit ids, on or off for each kind, how often,
// test mode, the content rating) and can change without a new app. Only the AdMob *app* id is
// built into the app (strings.xml); a build that still has Google's test app id, or a debug build,
// always shows test ads, because real ad units can't serve there and real ads in testing break
// AdMob's rules.
const A = CONFIG.ADMOB || {};
const TEST = {   // Google's public test ad units
  APP: 'ca-app-pub-3940256099942544~3347511713',
  BANNER: 'ca-app-pub-3940256099942544/9214589741',        // adaptive banner
  INTERSTITIAL: 'ca-app-pub-3940256099942544/1033173712',
  REWARDED: 'ca-app-pub-3940256099942544/5224354917',
};
const UNIT_RX = /^ca-app-pub-\d{16}\/\d{10}$/;
const RATING = { G: 'General', PG: 'ParentalGuidance', T: 'Teen', MA: 'MatureAudience' };

/** v56: keep the screen on during a game (the app's own switch, or the browser's wake lock) */
let wakeOn = false, wakeLock = null;
export async function keepAwake(on) {
  on = !!on;
  if (on === wakeOn && (!on || wakeLock || plugin('AppInfo'))) return;
  wakeOn = on;
  const p = plugin('AppInfo');
  if (p) { try { await p.keepAwake({ on }); } catch {} return; }
  try {
    if (on && navigator.wakeLock && document.visibilityState === 'visible') { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    else if (!on && wakeLock) { const w = wakeLock; wakeLock = null; await w.release(); }
  } catch { wakeLock = null; }
}
// a browser lets go of the wake lock when the tab is hidden: take it again on return
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => { if (wakeOn && !wakeLock && document.visibilityState === 'visible' && !plugin('AppInfo')) { wakeOn = false; keepAwake(true); } });

/** what the app itself was built with: debug or release, version, and the AdMob app id in it */
export const appInfo = {
  info: null,
  async get() {
    if (this.info) return this.info;
    const p = plugin('AppInfo');
    let r = null;
    if (p) try { r = await p.get(); } catch {}
    this.info = { debug: !!(r && r.debug), version: (r && r.version) || '', build: (r && r.build) || 0, admobAppId: (r && r.admobAppId) || '', push: !!(r && r.push), store: (r && r.store) || '' };
    return this.info;
  },
};

// v48: is a newer Android app out? Reads the small file GitHub writes after each new APK.
// Anything odd (no network, a bad file) simply means "no", so play is never held up.
// v88: the GitHub account was renamed (cityfashionpro to ludoadda-online); GitHub sends the old address on to the new one
const UPD_APK_RX = /^https:\/\/github\.com\/(cityfashionpro|ludoadda-online)\/racinggame\/releases\/download\/[\w.-]+\/[\w.-]+\.apk$/;
export const appUpdate = {
  async latest(url, ms = 6000) {
    try {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      const t = setTimeout(() => ctl && ctl.abort(), ms);
      const r = await fetch(url + (url.indexOf('?') < 0 ? '?' : '&') + 't=' + Date.now(), { cache: 'no-store', signal: ctl ? ctl.signal : undefined });
      clearTimeout(t);
      if (!r.ok) return null;
      const j = await r.json();
      const code = parseInt(j && j.code, 10);
      if (!(code > 0) || !UPD_APK_RX.test(String(j.apk || ''))) return null;
      return { code, name: String(j.name || '').slice(0, 20), apk: j.apk };
    } catch { return null; }
  },
  // opens the download (or the store page) outside the app
  open(url) {
    const b = plugin('Browser');
    if (b && /^https:/.test(url)) { b.open({ url }).catch(() => { location.href = url; }); return; }
    location.href = url;
  },
};

export const ads = {
  started: false,
  bannerOn: false,
  canShow: false,
  privacyNeeded: false,
  testing: true,
  units: { banner: '', interstitial: '', rewarded: '' },
  on: { banner: true, interstitial: true, rewarded: true },
  rating: 'Teen',
  interReady: false,
  lastFull: 0,          // when the last full-screen ad (interstitial or rewarded) closed
  available() { return !!plugin('AdMob'); },
  /** settings from the admin panel (cloud.cfg), applied before start and again when they change */
  configure(cfg) {
    const get = (k, d) => { const v = cfg(k, d); return v === null || v === undefined ? d : v; };
    const info = appInfo.info || {};
    const buildIsTest = !!info.debug || !info.admobAppId || info.admobAppId === TEST.APP;
    this.testing = buildIsTest || get('ads_testing', true) !== false;
    const unit = (k, fallback, test) => {
      if (this.testing) return test;
      const v = String(get(k, '') || '').trim();
      return UNIT_RX.test(v) ? v : UNIT_RX.test(fallback || '') && fallback.indexOf('3940256099942544') < 0 ? fallback : '';
    };
    this.units = {
      banner: unit('ad_unit_banner', A.BANNER, TEST.BANNER),
      interstitial: unit('ad_unit_interstitial', A.INTERSTITIAL, TEST.INTERSTITIAL),
      rewarded: unit('ad_unit_rewarded', A.REWARDED, TEST.REWARDED),
    };
    this.on = { banner: get('ad_banner_on', true) !== false, interstitial: get('ad_interstitial_on', true) !== false, rewarded: get('ad_rewarded_on', true) !== false };
    this.rating = RATING[String(get('ad_max_rating', 'T'))] || 'Teen';
    return this;
  },
  async start() {
    const ad = plugin('AdMob');
    if (!ad || this.started) return this.started;
    try {
      // a game for everyone 13 and over: not aimed at children, teen-rated ads at most
      await ad.initialize({ initializeForTesting: this.testing, tagForChildDirectedTreatment: false, tagForUnderAgeOfConsent: false, maxAdContentRating: this.rating });
      // Google's consent form (UMP): shown where the law needs it, before any ad
      try {
        let info = await ad.requestConsentInfo();
        if (info.isConsentFormAvailable && info.status === 'REQUIRED') info = await ad.showConsentForm();
        this.canShow = info.canRequestAds !== false;
        this.privacyNeeded = info.privacyOptionsRequirementStatus === 'REQUIRED';
      } catch { this.canShow = true; }
      try {
        // v59: the strip's slot is fixed; a real size only ever makes it a little taller, once, and is
        // remembered so the next launch starts at the exact height. A refresh, a failed load or a 0 never moves anything.
        ad.addListener('bannerAdSizeChanged', s => { if (this.bannerKind !== 'mrec') this.grow(Math.round((s && s.height) || 0)); });
        ad.addListener('interstitialAdDismissed', () => { this.interReady = false; this.lastFull = Date.now(); this.prepareInter(); });
        ad.addListener('interstitialAdFailedToShow', () => { this.interReady = false; });
      } catch {}
      this.started = true;
      this.prepareInter();
    } catch (e) { console.warn('admob', e); }
    return this.started;
  },
  // One ad view at a time, never more: 'banner' (a thin strip at the top of the menu or the game),
  // 'mrec' (one square ad under the win screen) or 'none'. Calls queue so a quick screen change can't
  // leave two ads or a stale one behind.
  bannerKind: 'none',
  // v59: a fixed slot for the top strip, set the moment a screen wants it and kept whether the ad loads,
  // fails or refreshes, so the page never jumps. Google's adaptive strip is about width/320*50 tall (50 to 90).
  slotH() {
    let h = 0; try { h = +localStorage.getItem('ludo:banner-h') || 0; } catch {}
    if (h >= 32 && h <= 120) return h;
    const w = Math.min(screen.width || innerWidth, innerWidth || 9999);
    return Math.max(50, Math.min(90, Math.round(w / 320 * 50), Math.round((innerHeight || 800) * 0.15)));
  },
  slotOn: false,
  reserve(on) {
    const root = document.documentElement.style, body = document.body.classList;
    try { localStorage.setItem('ludo:ad-slot', on ? '1' : '0'); } catch {}
    if (on === this.slotOn && (!on || root.getPropertyValue('--banner-h'))) return;
    this.slotOn = on;
    if (on) { if (!root.getPropertyValue('--banner-h')) root.setProperty('--banner-h', this.slotH() + 'px'); body.add('has-banner'); }
    else body.remove('has-banner');
  },
  grow(h) {
    if (!(h > 0)) return;
    try { localStorage.setItem('ludo:banner-h', String(h)); } catch {}
    const root = document.documentElement.style, cur = parseInt(root.getPropertyValue('--banner-h')) || 0;
    if (h > cur) root.setProperty('--banner-h', h + 'px');
  },
  slotRemembered() { try { return localStorage.getItem('ludo:ad-slot') === '1'; } catch { return false; } },
  _q: Promise.resolve(),
  place(kind) {
    this._q = this._q.then(() => this._place(kind)).catch(() => {});
    return this._q;
  },
  async _place(kind) {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow) return;
    if (!this.on.banner || !this.units.banner) kind = 'none';
    if (kind === this.bannerKind) return;
    const root = document.documentElement.style, body = document.body.classList;
    try {
      if (this.bannerKind !== 'none') {
        await ad.removeBanner();
        this.bannerOn = false; this.bannerKind = 'none';
        body.remove('has-mrec'); root.removeProperty('--mrec-h');
      }
      if (kind === 'banner') {
        // v58: at the top, just under the status bar (the plugin adds the bar's height), away from every button
        this.reserve(true);
        await ad.showBanner({ adId: this.units.banner, adSize: 'ADAPTIVE_BANNER', position: 'TOP_CENTER', margin: 0, isTesting: this.testing });
      } else if (kind === 'mrec') {
        await ad.showBanner({ adId: this.units.banner, adSize: 'MEDIUM_RECTANGLE', position: 'BOTTOM_CENTER', margin: 16, isTesting: this.testing });
        body.add('has-mrec'); root.setProperty('--mrec-h', '250px');
      }
      if (kind !== 'none') { this.bannerOn = true; this.bannerKind = kind; }
    } catch (e) { console.warn('banner', e); this.bannerOn = false; this.bannerKind = 'none'; body.remove('has-mrec'); }
  },
  banner(on) { return this.place(on ? 'banner' : 'none'); },
  // loaded ahead, so it shows at once at the break instead of popping up late over the next screen
  async prepareInter() {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow || !this.on.interstitial || !this.units.interstitial || this.interReady) return;
    try { await ad.prepareInterstitial({ adId: this.units.interstitial, isTesting: this.testing }); this.interReady = true; } catch { this.interReady = false; }
  },
  /** only at a break the player chose (leaving the results), never in a game; false if nothing showed */
  async interstitial(minGapMs = 120000) {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow || !this.on.interstitial || !this.units.interstitial) return false;
    if (Date.now() - this.lastFull < minGapMs) return false;
    if (!this.interReady) { this.prepareInter(); return false; }
    try { this.interReady = false; await ad.showInterstitial(); this.lastFull = Date.now(); return true; } catch { this.prepareInter(); return false; }
  },
  // resolves true only when the player watched it to the end
  async rewarded() {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow || !this.on.rewarded || !this.units.rewarded) return false;
    try { await ad.prepareRewardVideoAd({ adId: this.units.rewarded, isTesting: this.testing }); } catch { return false; }
    return new Promise(done => {
      let rewarded = false, hs = [], ended = false;
      const end = v => { if (ended) return; ended = true; this.lastFull = Date.now(); hs.forEach(h => { try { h.remove(); } catch {} }); done(v); };
      Promise.all([
        ad.addListener('onRewardedVideoAdReward', () => { rewarded = true; }),
        ad.addListener('onRewardedVideoAdDismissed', () => setTimeout(() => end(rewarded), 200)),
        ad.addListener('onRewardedVideoAdFailedToShow', () => end(false)),
      ]).then(x => { hs = x; });
      ad.showRewardVideoAd().then(r => { if (r) rewarded = true; }).catch(() => end(false));
    });
  },
  async privacyOptions() {
    const ad = plugin('AdMob');
    if (ad) try { await ad.showPrivacyOptionsForm(); } catch {}
  },
};

// ---------------------------------------------------------------- buying coins
// PlayBilling is our own small plugin in android-app (PlayBillingPlugin.java).
// The purchase is sent to the verify-purchase server function, which checks it
// with Google, adds the coins and only then marks it used, so a purchase is
// never lost and never counted twice.
export const billing = {
  available() { return !!plugin('PlayBilling'); },
  async products(ids) {
    const b = plugin('PlayBilling');
    if (!b || !ids.length) return {};
    try {
      const r = await b.getProducts({ ids });
      const out = {};
      for (const p of (r && r.products) || []) out[p.id] = p;   // {id, title, price}
      return out;
    } catch (e) { console.warn('billing', e); return {}; }
  },
  // uid ties the purchase to this player's account on the server
  async buy(id, uid) {
    const b = plugin('PlayBilling');
    if (!b) throw new Error('unavailable');
    return b.buy({ id, account: uid });   // {purchases: [{token, orderId, productId, state}]} or {cancelled: true}
  },
  // the server already finishes the purchase with Google; this is only a backup
  async consume(token) {
    const b = plugin('PlayBilling');
    if (b && token) try { await b.consume({ token }); } catch { /* already done */ }
  },
  async pending() {
    const b = plugin('PlayBilling');
    if (!b) return [];
    try { const r = await b.pending(); return (r && r.purchases) || []; } catch { return []; }
  },
};

// ---------------------------------------------------------------- push notifications
export const push = {
  on: false,          // v49: the player allowed notifications and the phone is registered
  // v49: works only in a build that has Firebase (AppInfo says push), never on the website
  available(info) { return !!plugin('PushNotifications') && !!(CONFIG.PUSH_ENABLED || (info && info.push)); },
  async start({ onToken, onOpen }) {
    const p = plugin('PushNotifications');
    if (!p) return;
    try {
      if (!this.listening) {
        this.listening = true;
        p.addListener('registration', t => { this.on = true; onToken && onToken(t.value); });
        p.addListener('pushNotificationActionPerformed', a => onOpen && onOpen((a && a.notification && a.notification.data) || {}));
        try { await p.createChannel({ id: 'news', name: 'অফার আর খবর', description: 'লুডু আড্ডার অফার, ইভেন্ট আর খবর', importance: 4, visibility: 1 }); } catch {}
      }
      let perm = await p.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await p.requestPermissions();
      if (perm.receive === 'granted') await p.register();
      return perm.receive;
    } catch (e) { console.warn('push', e); return 'error'; }
  },
  // v50: the player turned notifications off in settings: the phone stops getting them
  async stop() {
    const p = plugin('PushNotifications');
    this.on = false;
    if (!p) return;
    try { await p.unregister(); } catch (e) { console.warn('push', e); }
  },
};

// ---------------------------------------------------------------- the phone's back button
// Without this the Android back button would close the app from any screen. The game decides
// what back means (close a sheet, leave a page, ask before quitting a game); on the home screen
// it closes the app.
export const appNav = {
  onBack(fn) {
    const app = plugin('App');
    if (!app) return false;
    try { app.addListener('backButton', () => fn()); return true; } catch { return false; }
  },
  exit() { const app = plugin('App'); if (app) try { app.exitApp(); } catch {} },
};

// ---------------------------------------------------------------- v36: Google sign-in in the app
// Google opens in a browser tab; when it is done it sends the player back to
// com.ludoadda.aue://auth?code=…, which reopens the app with the code.
export const nativeAuth = {
  available() { return !!plugin('Browser'); },
  async open(url) { const b = plugin('Browser'); if (!b) return false; try { await b.open({ url, presentationStyle: 'popover' }); return true; } catch { return false; } },
  close() { const b = plugin('Browser'); if (b) b.close().catch(() => {}); },
  onLink(cb) { const a = plugin('App'); if (a) a.addListener('appUrlOpen', e => { if (e && /^com\.ludoadda\.aue:\/\/auth/.test(e.url || '')) cb(e.url); }); },
};

// ---------------------------------------------------------------- v53: one-tap Google
// A Google sign-in that needs no browser and no redirect: Android's own account picker in the app,
// Google's one-tap box on the website. Both give an ID token that goes straight to Supabase.
// clientId is the Web client ID from the admin panel (public, not a secret).
export const CLIENT_RX = /^\d{6,}-[a-z0-9]+\.apps\.googleusercontent\.com$/;
// a fresh nonce: Google gets its sha256, Supabase gets the raw value and checks they match
export async function makeNonce() {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(24)), b => b.toString(16).padStart(2, '0')).join('');
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  return { raw, hashed: Array.from(new Uint8Array(h), b => b.toString(16).padStart(2, '0')).join('') };
}
export const googleOneTap = {
  // the Android app: Credential Manager through our GoogleSignIn plugin
  native() { return !!plugin('GoogleSignIn'); },
  async nativeSignIn(clientId, auto) {
    const p = plugin('GoogleSignIn');
    if (!p || !CLIENT_RX.test(clientId || '')) return null;
    const n = await makeNonce();
    try {
      const r = await p.signIn({ clientId, nonce: n.hashed, auto: !!auto });
      return r && r.idToken ? { token: r.idToken, nonce: n.raw, name: r.name || '', email: r.email || '' } : null;
    } catch (e) {
      const code = e && (e.code || e.message);
      // v82: on the full sheet "no account" also means Google refused the app; let the caller try the browser
      if (code === 'canceled' || (code === 'none' && auto)) return null;
      throw e;
    }
  },
  nativeSignOut() { const p = plugin('GoogleSignIn'); if (p) p.signOut().catch(() => {}); },
  // the website: Google Identity Services (one tap); loaded only once a client id is set
  _gis: null,
  loadWeb() {
    if (this._gis) return this._gis;
    this._gis = new Promise((res, rej) => {
      if (window.google && window.google.accounts && window.google.accounts.id) { res(window.google.accounts.id); return; }
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.defer = true;
      s.onload = () => (window.google && window.google.accounts && window.google.accounts.id) ? res(window.google.accounts.id) : rej(new Error('gis'));
      s.onerror = () => { this._gis = null; rej(new Error('gis')); };
      document.head.appendChild(s);
    });
    return this._gis;
  },
  // shows Google's one-tap box (top right on a computer, at the bottom on a phone); onToken gets
  // { token, nonce } when the player picks an account. auto: returning players go in by themselves.
  async webPrompt(clientId, { auto = true, onToken, context = 'signin' } = {}) {
    if (!CLIENT_RX.test(clientId || '')) return false;
    const id = await this.loadWeb();
    const n = await makeNonce();
    id.initialize({
      client_id: clientId, nonce: n.hashed, auto_select: !!auto, cancel_on_tap_outside: true, context,
      itp_support: true, use_fedcm_for_prompt: true,
      callback: r => { if (r && r.credential) onToken && onToken({ token: r.credential, nonce: n.raw }); },
    });
    id.prompt();
    return true;
  },
  webCancel() { try { window.google.accounts.id.cancel(); } catch {} },
  webSignOut() { try { window.google.accounts.id.disableAutoSelect(); } catch {} },
};
