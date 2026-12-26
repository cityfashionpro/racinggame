// লুডু আড্ডা settings that come from your own accounts.
// Leave a value empty ('') and that part simply stays off; the game still works.
// See backend/README.md for where each value comes from.

export const CONFIG = {
  // Supabase: Dashboard > Project Settings > API (Data API)
  // The anon / publishable key is meant to be public; it is safe in this file.
  // Never put the service_role / secret key here.
  SUPABASE_URL: 'https://gaixnnhulwhekywmdxny.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_lb_IMrWTC6I3TfZcfXD2bQ_hiqDlPaq',

  // Android app only. Google's public test ids are used until you put your own.
  ADMOB: {
    APP_ID: 'ca-app-pub-3940256099942544~3347511713',          // also set in android-app (see README)
    BANNER: 'ca-app-pub-3940256099942544/9214589741',   // Google's demo adaptive banner
    INTERSTITIAL: 'ca-app-pub-3940256099942544/1033173712',
    REWARDED: 'ca-app-pub-3940256099942544/5224354917',
    TESTING: true,                                              // set false only with your own ids
  },

  // Online play connects phones directly. A few strict networks (some offices,
  // some mobile carriers) block that; a TURN server relays the game for them.
  // Optional. Example from a free TURN service:
  // TURN: [{ urls: 'turn:your.turn.server:3478', username: 'user', credential: 'pass' }],
  TURN: [],

  // v48: the Android app reads this small file to learn whether a newer app is out.
  // GitHub writes it after it builds each new APK (.github/workflows/ludo-apk.yml).
  UPDATE_INFO: 'https://ludoadda.online/app-version.json',   // v88: the game's own domain
  // used for updates once the admin turns on "update from Play Store"
  PLAY_URL: 'https://play.google.com/store/apps/details?id=com.ludoadda.aue',

  // Android push notifications need a Firebase project (google-services.json).
  PUSH_ENABLED: false,
};

export const cloudConfigured = () => !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY);
