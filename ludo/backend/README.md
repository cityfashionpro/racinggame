# লুডু আড্ডা: সার্ভার, অ্যাডমিন প্যানেল, বিজ্ঞাপন, কয়েন কেনা ও পুশ

এখানের সব কিছু চলে **Supabase-এর ফ্রি প্ল্যানে**। একাউন্টগুলো তোমার নিজের নামে তুমি খুলবে; আমি কোনো একাউন্ট খুলিনি, কোনো টাকা দিইনি।
`src/config.js`-এ চাবি না বসানো পর্যন্ত গেম আগের মতোই চলে (কয়েন ফোনেই থাকে, বন্ধু/দোকান/খবরের বোতাম দেখায় না)।

## কী কী আছে
- `supabase/schema.sql` : পুরো ডেটাবেস। কয়েন সব সময় সার্ভারে হিসাব হয়, খেলোয়াড় নিজে কয়েন বাড়াতে পারে না।
  - ডেইলি বোনাস (টানা দিনে বাড়ে), খেলা জিতলে কয়েন (দিনে সীমা আছে), বিজ্ঞাপন দেখলে কয়েন (দিনে সীমা আছে)
  - বন্ধু: কোড দিয়ে যোগ, কে অনলাইনে দেখা, রুমে ডাকা
  - ইভেন্ট (যেমন সপ্তাহান্তে কয়েন ২ গুণ), কয়েনের অফার, খবর (নোটিফিকেশন)
  - অনলাইন রুমগুলোর লাইভ অবস্থা, অ্যাডমিন রুম বন্ধ করতে পারে
- `supabase/functions/verify-purchase` : Play Store-এ কয়েন কেনা Google-এর কাছে যাচাই করে কয়েন যোগ করে
- `supabase/functions/send-push` : অ্যাডমিন প্যানেল থেকে ফোনে পুশ নোটিফিকেশন পাঠায়
- `../admin/` : অ্যাডমিন প্যানেল, ঠিকানা `https://cityfashionpro.github.io/racinggame/ludo/admin/`
- কয়েন শুধু খেলার ভেতরের জিনিস: টাকায় তোলা, অন্যকে পাঠানো বা বাজি ধরা যায় না। এটা Play Store-এর নিয়মের জন্যও জরুরি।

## ধাপ ১: Supabase প্রজেক্ট (ফ্রি)
1. https://supabase.com -এ একাউন্ট খুলে **New project** বানাও (রিজিয়ন Singapore বা Mumbai কাছে পড়ে)।
2. বাম দিকে **SQL Editor** খোলো, `supabase/schema.sql`-এর পুরোটা কপি করে বসাও, **Run** চাপো। আবার চালালেও কিছু নষ্ট হয় না।
3. **Authentication > Sign In / Providers**-এ গিয়ে **Allow anonymous sign-ins** চালু করো (খেলোয়াড়দের পাসওয়ার্ড লাগে না, ফোনেই একাউন্ট থাকে)।
4. **Project Settings > API** (বা Data API) থেকে দুটো জিনিস নাও: **Project URL** আর **anon / publishable key**।
   `ludo/src/config.js`-এ `SUPABASE_URL` আর `SUPABASE_ANON_KEY`-তে বসাও। এই দুটো সবার দেখার মতোই, সমস্যা নেই।
   **service_role / secret key কখনো এই ফাইলে বা গেমে বসাবে না।**

## ধাপ ২: অ্যাডমিন একাউন্ট
1. Supabase-এ **Authentication > Users > Add user > Create new user**: তোমার ইমেইল আর একটা শক্ত পাসওয়ার্ড দাও, "Auto Confirm User" টিক দাও।
2. সেই ইউজারের লাইনে **User UID** কপি করো।
3. **SQL Editor**-এ চালাও (UID বসিয়ে):
   ```sql
   insert into public.admins (user_id) values ('এখানে-UID');
   ```
4. অ্যাডমিন প্যানেল খুলে সেই ইমেইল-পাসওয়ার্ডে লগইন করো। যারা admins-এ নেই তারা লগইন করলেও কিছু দেখতে বা বদলাতে পারবে না।

অ্যাডমিন প্যানেলে যা আছে: ড্যাশবোর্ড (কতজন অনলাইনে, কত খেলা চলছে, আজ কত কয়েন দেওয়া হলো), লাইভ খেলা (প্রতিটা রুমের বোর্ড সরাসরি, রুম বন্ধ করা), খেলোয়াড় (খোঁজা, কয়েন বাড়ানো-কমানো, হিসাব দেখা, নিষেধ করা), ইভেন্ট, অফার, নোটিফিকেশন, সেটিংস (বোনাসের পরিমাণ, সীমা ইত্যাদি)।

## ধাপ ৩: সার্ভার ফাংশন (কয়েন কেনা যাচাই আর পুশ)
কম্পিউটারে Supabase CLI লাগবে: https://supabase.com/docs/guides/cli
```
cd ludo/backend
supabase login
supabase link --project-ref তোমার-প্রজেক্ট-আইডি
supabase functions deploy verify-purchase
supabase functions deploy send-push
```
তারপর গোপন চাবিগুলো (ধাপ ৪ আর ৬-এ যে JSON ফাইল পাবে) বসাও:
```
supabase secrets set PLAY_SERVICE_ACCOUNT_JSON="$(cat play-service-account.json)"
supabase secrets set FIREBASE_SERVICE_ACCOUNT_JSON="$(cat firebase-service-account.json)"
```
এই JSON ফাইলগুলো গোপন: GitHub-এ তুলবে না, কাউকে পাঠাবে না।

## ধাপ ৪: কয়েন কেনা (Google Play Billing)
শুধু Play Store-এর অ্যাপে কেনা যায়; ওয়েবে দোকানে "অ্যাপে কেনা যায়" লেখা দেখায়।
1. Play Console > তোমার অ্যাপ > **Monetize > Products > In-app products**-এ কয়েনের প্যাক বানাও, যেমন `coins_1000`, `coins_5000`
   (আগে একটা payments profile লাগবে, আর অ্যাপের একটা বিল্ড অন্তত Internal testing-এ আপলোড থাকতে হবে)।
2. অ্যাডমিন প্যানেলের **অফার** ট্যাবে একই **প্রোডাক্ট আইডি** দিয়ে অফার বানাও, কত কয়েন আর বোনাস দেবে লিখে।
   দাম Play Console থেকে আসে, অ্যাপে খেলোয়াড়ের দেশের মুদ্রায় দেখায়।
3. Google Cloud Console-এ (Play Console যে প্রজেক্টের সাথে যুক্ত) **Google Play Android Developer API** চালু করো,
   **IAM > Service accounts**-এ একটা service account বানিয়ে **Keys > Add key > JSON** নামাও।
4. Play Console > **Users and permissions > Invite new users**-এ সেই service account-এর ইমেইল দাও,
   অনুমতি দাও "View financial data" আর "Manage orders and subscriptions"। (চালু হতে কয়েক ঘণ্টা লাগতে পারে।)
5. সেই JSON ধাপ ৩-এর মতো `PLAY_SERVICE_ACCOUNT_JSON` হিসেবে বসাও।
6. পরীক্ষা: Play Console > **Setup > License testing**-এ নিজের Gmail দাও; তাহলে টাকা ছাড়াই কেনা পরীক্ষা করা যায়।

কেনার পর অ্যাপ টোকেন সার্ভারে পাঠায়, সার্ভার Google-কে জিজ্ঞেস করে, টাকা সত্যিই এলে আর ঐ খেলোয়াড়েরই হলে একবারই কয়েন যোগ করে।
একই কেনা দুবার পাঠালেও কয়েন একবারই যোগ হয়। অ্যাপ বন্ধ হয়ে গেলেও পরের বার খুললে বাকি কেনা নিজেই শেষ হয়।

## ধাপ ৫: বিজ্ঞাপন (AdMob)
এখন অ্যাপে Google-এর **টেস্ট বিজ্ঞাপন** বসানো আছে, যাতে পরীক্ষার সময় তোমার একাউন্টে সমস্যা না হয়।
1. https://admob.google.com -এ অ্যাপ যোগ করো, তিনটা ad unit বানাও: Banner, Interstitial, Rewarded।
2. `ludo/src/config.js`-এর `ADMOB`-এ তোমার আইডিগুলো বসাও, আর `TESTING: false` করো।
3. `android-app/android/app/src/main/res/values/strings.xml`-এ `admob_app_id`-তে তোমার **App ID** (`~` চিহ্নওয়ালা) বসাও।
4. AdMob-এ **Privacy & messaging**-এ GDPR মেসেজ বানাও; অ্যাপ প্রথমবার খুললে প্রয়োজন হলে সম্মতির পেজ নিজেই দেখায়।
5. নিজের ফোনে নিজের আসল বিজ্ঞাপনে চাপ দিও না; তাতে AdMob একাউন্ট বন্ধ হতে পারে। পরীক্ষার জন্য AdMob-এ নিজের ফোনকে test device বানাও।

বিজ্ঞাপন কোথায়: হোম স্ক্রিনের নিচে ব্যানার, কয়েক খেলা পরপর একটা পুরো-স্ক্রিন বিজ্ঞাপন (কতটা পরপর, অ্যাডমিন সেটিংসে),
আর দোকানে "বিজ্ঞাপন দেখে কয়েন" (দিনে কতবার, অ্যাডমিন সেটিংসে)। খেলার মাঝখানে কখনো বিজ্ঞাপন আসে না। ওয়েবে বিজ্ঞাপন নেই।

## ধাপ ৬: পুশ নোটিফিকেশন (Firebase, ফ্রি)
1. https://console.firebase.google.com -এ প্রজেক্ট বানাও, Android অ্যাপ যোগ করো প্যাকেজ নাম `com.ludoadda.game` দিয়ে।
2. যে `google-services.json` দেবে সেটা `ludo/android-app/android/app/`-এ রাখো।
3. `ludo/src/config.js`-এ `PUSH_ENABLED: true` করো। (ফাইল ছাড়া true করলে অ্যাপ খুলতেই বন্ধ হয়ে যাবে।)
4. Firebase > **Project settings > Service accounts > Generate new private key** দিয়ে JSON নামাও, ধাপ ৩-এর মতো `FIREBASE_SERVICE_ACCOUNT_JSON` হিসেবে বসাও।
5. অ্যাডমিন প্যানেলের নোটিফিকেশন ট্যাবে "ফোনেও পুশ পাঠাও" টিক দিলে ফোনে যাবে। টিক না দিলেও খবর গেমের ভেতরে ঘণ্টার আইকনে দেখায়।

## ধাপ ৭: অ্যাপে তোলা
```
cd ludo/android-app
npm install
npm run sync
npm run open
```
তারপর Android Studio থেকে বিল্ড। (বিস্তারিত `android-app/README.md`-এ।)

## জানা থাকা ভালো
- অনলাইন খেলা সরাসরি ফোন থেকে ফোনে চলে, তাই কে জিতল সার্ভার পুরোপুরি যাচাই করতে পারে না। সেজন্য খেলা জিতে পাওয়া কয়েনে দিনে সীমা আর দুই খেলার মাঝে ন্যূনতম সময় আছে (অ্যাডমিন সেটিংসে বদলানো যায়)।
- ফ্রি প্ল্যানে এক সপ্তাহ কেউ না খেললে Supabase প্রজেক্ট ঘুমিয়ে যায়; ড্যাশবোর্ড থেকে এক চাপে আবার চালু হয়।
- বিজ্ঞাপন বা কেনা চালু করার আগে Play Console-এ **Data safety** ফর্মে লিখতে হবে যে অ্যাপ বিজ্ঞাপন আইডি আর কেনার তথ্য ব্যবহার করে। এই ফর্ম তোমাকেই জমা দিতে হবে।
