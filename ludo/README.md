# লুডু আড্ডা

ব্রাউজারে চলা লুডু: বন্ধুদের সাথে অনলাইনে (রুম কোড বা লিংক, সরাসরি ফোন থেকে ফোনে, WebRTC), কম্পিউটারের সাথে, বা এক ফোনে পালা করে। মোড 1 vs 1 আর 2 vs 2 (মুখোমুখি দুজন এক দল)।

Browser Ludo: online with friends by room code or link (peer to peer over WebRTC via PeerJS; the room maker's device runs the game), vs computer, or pass-and-play. Modes 1v1 and 2v2 teams.

- `src/rules.js` নিয়ম (pure), `src/bot.js` কম্পিউটার খেলোয়াড়, `src/net.js` হোস্ট/ক্লায়েন্ট সেশন, `src/board.js` SVG বোর্ড, `src/app.js` স্ক্রিন আর PeerJS।
- পরীক্ষা: `node ludo/test/rules.test.mjs` আর `node ludo/test/net.test.mjs`
- PeerJS 1.5.5 (MIT) `vendor/`-এ। সিগন্যালিং PeerJS-এর ফ্রি সার্ভার দিয়ে, খেলার ডেটা সরাসরি ফোন থেকে ফোনে।

## Profile and Google Play Games
- Home screen has a player profile: avatar, name and stats (games, wins, captures, best streak), kept in the browser (`src/profile.js`). Avatars show in the lobby and on the game bars for every player.
- Sign-in goes through providers in `src/profile.js`. `playgames` works only inside the Android app in `android-app/` (see its README for the Play Console steps).

## কয়েন, বন্ধু, দোকান, খবর, অ্যাডমিন প্যানেল
সার্ভার (Supabase ফ্রি প্ল্যান), অ্যাডমিন প্যানেল (`admin/`), বিজ্ঞাপন আর কয়েন কেনা: সেটআপের সব ধাপ `backend/README.md`-এ। চাবি না বসালে গেম আগের মতোই চলে।
