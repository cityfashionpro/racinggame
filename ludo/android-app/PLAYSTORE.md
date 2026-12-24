# লুডু আড্ডা: Play Store-এ ছাড়ার তালিকা (তোমার ধাপ, প্রতিটা প্রশ্নের উত্তরসহ)

নিচের ঘোষণা, টিক আর "Send for review" তোমার নিজের, কারণ এগুলো তোমার নামে Google-কে দেওয়া কথা।
উত্তরগুলো অ্যাপের কোড দেখে লেখা (ডিসেম্বর ২৪, ২০২৬ অনুযায়ী)। কিছু না মিললে আমাকে বলো।

## যা তৈরি আছে
- **AAB ফাইল (Play-এর জন্য):** GitHub-এর রিলিজ `ludo-play-latest` → `LudoAdda-play.aab`।
  প্রজেক্ট ফোল্ডারেও আছে: `ludo-play/LudoAdda-play.aab`। অ্যাপের নিজের চাবিতে সই করা, প্যাকেজ `com.ludoadda.game`।
  নতুন করে বানাতে: GitHub > Actions > **Ludo Play** > Run workflow (বা আমাকে বলো)।
- **স্টোরের লেখা:** `ludo/android-app/play/listing/bn-BD.md` আর `en-US.md`।
- **ছবি:** প্রজেক্ট ফোল্ডারে `ludo-play/graphics/`: `icon-512.png` (৫১২×৫১২), `feature-bn.png` আর `feature-en.png` (১০২৪×৫০০),
  `screenshots-bn/` আর `screenshots-en/` (প্রতিটায় ৬টা ফোনের স্ক্রিনশট, ১০৮০×১৯২০)।
- **গোপনীয়তা নীতি:** https://cityfashionpro.github.io/racinggame/ludo/privacy.html
- **একাউন্ট মোছার পাতা:** https://cityfashionpro.github.io/racinggame/ludo/delete-account.html

## ১. Play Console-এ অ্যাপ বানানো
Play Console > **Create app**:
- App name: `লুডু আড্ডা: অনলাইন লুডু` (বা `Ludo Adda: Online Ludo`)
- Default language: Bengali – bn-BD (ইংরেজি পরে "Translations"-এ যোগ করো)
- App or game: **Game** · Free or paid: **Free**
- নিচের ঘোষণার টিকগুলো (Developer Program Policies, US export laws) তুমি নিজে পড়ে দাও।

## ২. প্রথম AAB তোলা (Internal testing)
1. Test and release > Testing > **Internal testing** > Create new release।
2. Play App Signing জিজ্ঞেস করলে **Use Google-generated key** (ডিফল্ট) রাখো। আমাদের চাবি তখন "upload key" হয়ে যায়।
3. `LudoAdda-play.aab` তোলো। Testers-এ নিজের Gmail-এর তালিকা দাও, তারপর Save > Review > Roll out।
4. প্রথম সংস্করণটা হাতে তোলা লাগে; পরেরগুলো নিচের ১০ নম্বর ধাপ শেষ হলে আমি GitHub থেকে তুলতে পারব।

**খুব জরুরি:** Play থেকে নামানো অ্যাপ Google-এর নিজের চাবিতে সই হয়। Setup > **App signing** পাতায় "App signing key certificate"-এর **SHA-1** দেখাবে। সেটা এই তিন জায়গায় যোগ করো, না হলে Play-এর অ্যাপে Google লগইন কাজ করবে না:
- Google Cloud > Credentials: প্যাকেজ `com.ludoadda.game` আর নতুন SHA-1 দিয়ে আরেকটা Android OAuth client।
- Firebase > Project settings > Android app > Add fingerprint (নোটিফিকেশনের জন্য)।
- Play Games Services > Credentials > Android (Play Games চালু করলে)।

## ৩. App content (Policy > App content)
| প্রশ্ন | উত্তর |
|---|---|
| Privacy policy | https://cityfashionpro.github.io/racinggame/ludo/privacy.html |
| App access | **All functionality is available without special access** (লগইন ছাড়া অতিথি হিসেবে সব খেলা যায়) |
| Ads | **Yes, my app contains ads** (AdMob) |
| Advertising ID | **Yes**, ব্যবহার করে। Purpose: **Advertising or marketing** (AdMob) |
| Government apps | No |
| Financial features | My app doesn't provide any financial features |
| Health | কোনোটাই না |
| News app | No |

### Content rating (IARC প্রশ্নপত্র)
- Category: **Game**।
- Violence, fear, sexuality, crude humor, drugs, alcohol: **No** (গুটি কাটা মানে গুটি ঘরে ফেরত, কোনো রক্ত বা আঘাত নেই)।
- Real-money gambling: **No**।
- Simulated gambling: **Yes**। কারণ অনলাইনে কয়েনের টেবিলে খেলোয়াড় প্রবেশ ফি দেয়, জিতলে কয়েন পায়, আর কয়েন অ্যাপে কেনা যায়। টাকায় তোলা যায় না। এতে রেটিং কিছুটা বাড়তে পারে (যেমন Teen বা PEGI 12), সেটাই সৎ উত্তর।
- Users can interact or exchange content: **Yes** (লেখা চ্যাট, ভয়েস চ্যাট, নাম আর ছবি অন্যরা দেখে)।
- Shares user's location with other users: **No** (দেশের পতাকা খেলোয়াড় নিজে বাছে)।
- Purchase of digital goods: **Yes** (কয়েন)।
- Random items (loot box) কেনা: **No**।
- Unrestricted internet / web browser: **No**।

### Target audience
- বয়স: **13–15, 16–17, 18+** (১৩-এর কম নয়; গোপনীয়তা নীতিতেও তাই লেখা)।
- "অ্যাপ কি বাচ্চাদের টানতে পারে" প্রশ্নটা তোমার বিচার। গেমটা ১৩+ এর জন্য বানানো, তবে লুডু ছোটদেরও পছন্দ, তাই Google আরও কিছু জিজ্ঞেস করতে পারে।

### Data safety
- Collect or share any required data: **Yes** · Encrypted in transit: **Yes**
- Account creation: **OAuth** (Google) আর **Other** (ফোন নম্বরে কোড)। লগইন ছাড়াও খেলা যায়।
- Delete account URL: https://cityfashionpro.github.io/racinggame/ludo/delete-account.html
- Data deletion without deleting the account: No

| ডেটার ধরন | Collected | Shared | বাধ্যতামূলক? | কেন |
|---|---|---|---|---|
| Personal info > Name | Yes | No | Optional | App functionality, Account management |
| Personal info > Email address | Yes | No | Optional | Account management |
| Personal info > Phone number | Yes | No | Optional | Account management |
| Personal info > User IDs | Yes | No | Required | App functionality, Account management, Fraud prevention |
| Financial info > Purchase history | Yes | No | Optional | App functionality |
| Photos and videos > Photos | Yes | No | Optional | App functionality (নিজের ছবি দিলে) |
| Messages > Other in-app messages | Yes | No | Optional | Fraud prevention, security, and compliance (কেউ রিপোর্ট করলে শেষ কয়েকটা লাইন) |
| App activity > App interactions | Yes | **Yes** | Required | App functionality; Advertising, Analytics, Fraud prevention (AdMob) |
| Location > Approximate location | Yes | **Yes** | Required | Advertising, Analytics, Fraud prevention (AdMob, আইপি থেকে) |
| App info and performance > Diagnostics | Yes | **Yes** | Required | Advertising, Analytics, Fraud prevention (AdMob) |
| Device or other IDs | Yes | **Yes** | Required | Advertising, Analytics, Fraud prevention (AdMob বিজ্ঞাপন আইডি); App functionality (নোটিফিকেশন টোকেন) |

যা **নেওয়া হয় না**: Audio (ভয়েস চ্যাট সরাসরি ফোন থেকে ফোনে যায়, সার্ভারে আসে না, রেকর্ডও হয় না), Contacts, Files, Calendar, Health, Web history, Precise location।
AdMob-এর সারিগুলো Google-এর নিজের নির্দেশনা থেকে: https://developers.google.com/admob/android/privacy/play-data-disclosure

Play Console যদি foreground service-এর কথা জিজ্ঞেস করে, আমাকে জানাও: গেমের নিজের কোনো foreground service নেই, অনুমতিটা Google-এর একটা লাইব্রেরি থেকে আসে।

## ৪. Store listing (Grow users > Store presence > Main store listing)
- লেখা: `play/listing/bn-BD.md` থেকে কপি করো; ইংরেজির জন্য Translations > English (United States)-এ `en-US.md`।
- App icon: `icon-512.png` · Feature graphic: `feature-bn.png` (ইংরেজিতে `feature-en.png`)
- Phone screenshots: `screenshots-bn/` (ইংরেজিতে `screenshots-en/`), ৬টাই দাও।
- Store settings: Category **Games > Board**; contact email তোমার নিজের।

## ৫. দেশ আর দাম
Production > Countries/regions: তুমি যেখানে চাও। অ্যাপ Free।

## ৬. কয়েনের প্যাক (In-app products)
Monetize > Products > In-app products: এডমিন প্যানেলের প্যাকগুলোর একই আইডি বানাও: `coins_100`, `coins_500`, `coins_1000`, `coins_5000`। দাম তুমি ঠিক করো।
কেনা কয়েন যোগ করতে সার্ভারের `verify-purchase` ফাংশনের Google চাবি লাগে (`ludo/backend/README.md`)। এর জন্য Payments profile (merchant account) লাগবে।

## ৭. আসল বিজ্ঞাপন
এখন অ্যাপে Google-এর পরীক্ষার AdMob আইডি, তাই শুধু পরীক্ষার বিজ্ঞাপন আসে আর আয় হয় না।
- AdMob-এ অ্যাপ যোগ করো, App ID নাও (দেখতে `ca-app-pub-1234567890123456~1234567890`)।
- GitHub রিপো > Settings > Secrets and variables > Actions > **Variables** > `LUDO_ADMOB_APP_ID` = সেই App ID (গোপন নয়)। পরের AAB-তে বসে যাবে।
- বিজ্ঞাপনের ইউনিট আইডি এডমিন প্যানেলের "📢 বিজ্ঞাপন (AdMob)" কার্ডে, আর পরীক্ষা শেষে `ads_testing` বন্ধ।

## ৮. পরীক্ষা থেকে প্রকাশ
- নতুন ব্যক্তিগত ডেভেলপার অ্যাকাউন্টে Google প্রকাশের আগে **closed testing** চায় (নির্দিষ্ট সংখ্যক পরীক্ষক, নির্দিষ্ট দিন)। সংখ্যা আর দিন Play Console যা দেখায় সেটাই মানো।
- সব সবুজ হলে Publishing overview > **Send for review**: এটা তোমার বোতাম।

## ৯. আপডেট
Play-এর অ্যাপ আর নিজে থেকে GitHub থেকে APK নামানোর প্রস্তাব দেয় না (Play-এর নিয়ম); আপডেট Play-ই দেয়।
পরীক্ষার APK (`ludo-apk-latest`) আগের মতোই থাকে।

## ১০. পরের সংস্করণ আমি নিজে তোলার জন্য: সার্ভিস অ্যাকাউন্ট
1. Google Cloud Console (Google লগইনের যে প্রজেক্ট) > APIs & Services > Library > **Google Play Android Developer API** > Enable।
2. IAM & Admin > **Service Accounts** > Create service account। নাম যেমন `ludo-play-upload`; কোনো role দিতে হবে না।
3. সেই অ্যাকাউন্ট > Keys > Add key > Create new key > **JSON**। একটা ফাইল নামবে।
4. Play Console > **Users and permissions** > Invite new users > সার্ভিস অ্যাকাউন্টের ইমেইল (`...@...iam.gserviceaccount.com`) দাও >
   App permissions > Add app > লুডু আড্ডা > **View app information** আর **Release apps to testing tracks** টিক > Invite।
   (Production-এর খসড়াও আমাকে দিয়ে বানাতে চাইলে "Release to production…" টিক দাও; তবু রিভিউতে পাঠানো তোমার হাতে থাকবে।)
5. GitHub রিপো > Settings > Secrets and variables > Actions > **New repository secret**:
   নাম `PLAY_SERVICE_ACCOUNT_JSON`, মান JSON ফাইলের পুরো লেখা। তারপর কম্পিউটার থেকে ফাইলটা মুছে দাও।
   ফাইল বা চাবি কখনো চ্যাটে পাঠিও না।
6. আমাকে বললেই আমি **Ludo Play** চালাব: Internal testing-এ খসড়া (draft) হিসেবে যাবে, তুমি Play Console-এ Roll out চাপবে।
   Production বা closed testing-এ সবসময় খসড়া যায়; রিভিউতে পাঠানো তোমার বোতাম।
