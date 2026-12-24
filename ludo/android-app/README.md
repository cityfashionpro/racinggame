# লুডু আড্ডা: Android অ্যাপ

এই ফোল্ডারে ওয়েবের লুডু গেমটাকে Android অ্যাপ বানানোর পুরো প্রজেক্ট আছে (Capacitor 8)।
লগইন খেলার নিজের একাউন্ট দিয়ে (Google বা ফোন নম্বর), একাউন্টের পাতা থেকে। Google Play Games আর নেই (v76)।

## কী কী আছে
- `android/` : Android Studio-তে খোলার মতো প্রজেক্ট
  - Google Play Games আর নেই (v76): খেলার নিজের Google লগইন একাউন্টের পাতায় আছে
- `copy-web.mjs` : ওয়েবের ফাইলগুলো (`../index.html`, `src/`, `vendor/`, ফন্ট) `www/`-তে কপি করে
- `src/profile.js` (ওয়েবের ভেতরে) : প্রোফাইল আর লগইনের কোড। নতুন লগইন (যেমন ওয়েবে Google অ্যাকাউন্ট) পরে এখানে যোগ করা যায়

## তোমার যা করতে হবে (এগুলো তোমার নিজের অ্যাকাউন্টে, আমি করিনি)
1. **Google Play Console ডেভেলপার অ্যাকাউন্ট** খোলো: https://play.google.com/console (একবারের ফি দিতে হয়, ফি আর শর্ত Google-এর পেজে দেখো)।
2. Play Console-এ **নতুন অ্যাপ** বানাও, প্যাকেজ নাম `com.ludoadda.game` (বদলাতে চাইলে `capacitor.config.json` আর `android/app/build.gradle`-এর `applicationId` একসাথে বদলাও)।

## অ্যাপ বানানো (কম্পিউটারে)
দরকার: Node.js 22 বা নতুন, Android Studio।
```
cd ludo/android-app
npm install
npm run sync      # ওয়েবের নতুন ফাইল কপি করে Android প্রজেক্টে দেয়
npm run open      # Android Studio-তে খোলে
```
Android Studio-তে ফোন লাগিয়ে Run চাপলে অ্যাপ চলবে। Play Store-এ দিতে **Build > Generate Signed App Bundle** দিয়ে `.aab` বানাও,
তারপর Play Console-এ **Internal testing**-এ আপলোড করো। সাইনিং কী (`.jks`) নিরাপদে রেখো, হারালে আপডেট দেওয়া যায় না।

ওয়েবের গেমে কিছু বদলালে আবার `npm run sync` চালাও।

## খেয়াল রাখো
- অনলাইন খেলা অ্যাপ আর ওয়েব দুটোতেই একসাথে চলে: অ্যাপ থেকে পাঠানো রুম লিংক ওয়েবের ঠিকানায় খোলে, আর বন্ধু অ্যাপে রুম কোড দিয়েও ঢুকতে পারে।

## বিজ্ঞাপন, কয়েন কেনা, পুশ
- `@capacitor-community/admob` (AdMob বিজ্ঞাপন), `@capacitor/push-notifications` (পুশ), আর নিজের `PlayBillingPlugin.java` (Google Play Billing 9, কয়েনের প্যাক)।
- এখন Google-এর **টেস্ট** AdMob আইডি বসানো। নিজের আইডি কোথায় বসাতে হবে, কয়েন কেনা কীভাবে যাচাই হয়, পুশের জন্য কী লাগবে: সব `../backend/README.md`-এ।
- পুশের জন্য `google-services.json` না রাখলে `src/config.js`-এ `PUSH_ENABLED` false রাখো।

## v45: আধুনিক অ্যাপ আর এডমিন থেকে বিজ্ঞাপন
- Android 15/16-এর পুরো পর্দা (edge-to-edge): স্ট্যাটাস বার আর নিচের বারের নিচে খেলা ঢাকা পড়ে না (Capacitor 8-এর SystemBars, `capacitor.config.json`)।
- Android 12+ নতুন স্প্ল্যাশ (খেলার রঙ আর আইকন), Android 13+ ফোনের রঙে আইকন (themed icon), নতুন "পেছনে যাও" অঙ্গভঙ্গি।
- নতুন `AppInfoPlugin.java`: অ্যাপ debug না release, সংস্করণ আর AdMob App ID কী, ওয়েবের খেলাকে জানায়। বিজ্ঞাপন সেই অনুযায়ী পরীক্ষার বা আসল হয়।
- সংস্করণ 1.1 (versionCode 2)। নতুন বিল্ডের জন্য: `npm install`, `npm run sync`, তারপর Android Studio-তে Generate Signed App Bundle।
- এই বদলগুলো Android Studio-তে বানিয়ে দেখা হয়নি (যে কম্পিউটারে বানানো হয়েছে সেখানে Android SDK নামানো যায়নি)। বিল্ডে কোনো ভুল এলে লেখাটা পাঠিও।
