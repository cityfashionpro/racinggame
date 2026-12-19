// লুডু আড্ডা: things only the Android app can do — AdMob ads, buying coins
// with Google Play Billing, and push notifications. In a web browser every
// function here quietly does nothing, so the web game never shows ads or a
// purchase button.
import { CONFIG } from './config.js?v=38';

function plugin(name) {
  const C = globalThis.Capacitor;
  if (!C || !(C.isNativePlatform ? C.isNativePlatform() : C.isNative)) return null;
  if (C.isPluginAvailable && !C.isPluginAvailable(name)) return null;
  try { return C.registerPlugin ? C.registerPlugin(name) : (C.Plugins && C.Plugins[name]) || null; } catch { return (C.Plugins && C.Plugins[name]) || null; }
}

// ---------------------------------------------------------------- ads
const A = CONFIG.ADMOB || {};
export const ads = {
  started: false,
  bannerOn: false,
  canShow: false,
  available() { return !!plugin('AdMob'); },
  async start() {
    const ad = plugin('AdMob');
    if (!ad || this.started) return this.started;
    try {
      await ad.initialize({ initializeForTesting: !!A.TESTING });
      // Google's consent form (needed in Europe and some other places)
      try {
        let info = await ad.requestConsentInfo();
        if (info.isConsentFormAvailable && info.status === 'REQUIRED') info = await ad.showConsentForm();
        this.canShow = info.canRequestAds !== false;
      } catch { this.canShow = true; }
      this.started = true;
    } catch (e) { console.warn('admob', e); }
    return this.started;
  },
  async banner(on) {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow || !A.BANNER) return;
    try {
      if (on && !this.bannerOn) { await ad.showBanner({ adId: A.BANNER, adSize: 'ADAPTIVE_BANNER', position: 'BOTTOM_CENTER', margin: 0, isTesting: !!A.TESTING }); this.bannerOn = true; document.body.classList.add('has-banner'); }
      else if (!on && this.bannerOn) { await ad.removeBanner(); this.bannerOn = false; document.body.classList.remove('has-banner'); }
    } catch (e) { console.warn('banner', e); }
  },
  async interstitial() {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow || !A.INTERSTITIAL) return false;
    try {
      await ad.prepareInterstitial({ adId: A.INTERSTITIAL, isTesting: !!A.TESTING });
      await ad.showInterstitial();
      return true;
    } catch { return false; }
  },
  // resolves true only when the player watched it to the end
  async rewarded() {
    const ad = plugin('AdMob');
    if (!ad || !this.started || !this.canShow || !A.REWARDED) return false;
    try { await ad.prepareRewardVideoAd({ adId: A.REWARDED, isTesting: !!A.TESTING }); } catch { return false; }
    return new Promise(done => {
      let rewarded = false, hs = [];
      const end = v => { hs.forEach(h => { try { h.remove(); } catch {} }); done(v); };
      Promise.all([
        ad.addListener('onRewardedVideoAdReward', () => { rewarded = true; }),
        ad.addListener('onRewardedVideoAdDismissed', () => setTimeout(() => end(rewarded), 200)),
        ad.addListener('onRewardedVideoAdFailedToShow', () => end(false)),
      ]).then(x => { hs = x; });
      ad.showRewardVideoAd().then(() => { rewarded = true; }).catch(() => end(false));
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
  available() { return !!(CONFIG.PUSH_ENABLED && plugin('PushNotifications')); },
  async start({ onToken, onOpen }) {
    const p = plugin('PushNotifications');
    if (!p || !CONFIG.PUSH_ENABLED) return;
    try {
      p.addListener('registration', t => onToken && onToken(t.value));
      p.addListener('pushNotificationActionPerformed', a => onOpen && onOpen((a && a.notification && a.notification.data) || {}));
      let perm = await p.checkPermissions();
      if (perm.receive === 'prompt' || perm.receive === 'prompt-with-rationale') perm = await p.requestPermissions();
      if (perm.receive === 'granted') await p.register();
    } catch (e) { console.warn('push', e); }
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
// com.ludoadda.game://auth?code=…, which reopens the app with the code.
export const nativeAuth = {
  available() { return !!plugin('Browser'); },
  async open(url) { const b = plugin('Browser'); if (!b) return false; try { await b.open({ url, presentationStyle: 'popover' }); return true; } catch { return false; } },
  close() { const b = plugin('Browser'); if (b) b.close().catch(() => {}); },
  onLink(cb) { const a = plugin('App'); if (a) a.addListener('appUrlOpen', e => { if (e && /^com\.ludoadda\.game:\/\/auth/.test(e.url || '')) cb(e.url); }); },
};
