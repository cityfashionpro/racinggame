// v43: chat in online games. The same cleaner runs on the host (before it passes a message on)
// and on every phone (before it shows one), so a changed app can't slip bad words through.
// It masks swear words in Bangla, Banglish and English, and phone numbers, links and emails,
// because people of every age play and nobody should be pulled off the app by a stranger.

export const CHAT_MAX = 120;          // letters in one message
export const CHAT_GAP = 1200;         // ms between two messages from one player
export const CHAT_BURST = [6, 20000]; // at most 6 messages in 20 s

// words are matched as parts of words too (Bangla has no spaces inside a compound),
// so the list holds only stems that are never part of a clean word
const BAD = [
  // Bangla
  'চোদ', 'চুদ', 'চোঁদ', 'মাগি', 'মাগী', 'খানকি', 'খানকী', 'বেশ্যা', 'হারামজাদ', 'হারামি', 'হারামী', 'কুত্তার বাচ্চা', 'শুয়োরের বাচ্চা',
  'শুয়োরের বাচ্চা', 'বালের', 'বালছাল', 'ধোন', 'গুদ', 'বোকাচোদা', 'মাদারচোদ', 'বাইনচোদ', 'চুতমারানি', 'জারজ', 'লেওড়া', 'লেওরা', 'পোঁদ',
  // Banglish
  'chod', 'chud', 'choda', 'chuda', 'magi', 'khanki', 'beshya', 'haramzada', 'haramjada', 'harami', 'kuttar bacha', 'kuttar baccha',
  'shuorer bacha', 'shuyorer bacha', 'baler', 'bal chal', 'dhon', 'bokachoda', 'madarchod', 'mc', 'bc', 'bainchod', 'banchod',
  'chutmarani', 'leora', 'leura', 'pod mara',
  // English
  'fuck', 'fck', 'fuk', 'shit', 'bitch', 'bastard', 'asshole', 'dick', 'pussy', 'slut', 'whore', 'cunt', 'nigger', 'nigga', 'faggot',
  'motherfucker', 'wtf', 'stfu', 'porn', 'sex', 'nude', 'boobs', 'rape',
];
const SHORT = new Set(['mc', 'bc', 'wtf', 'sex', 'magi', 'dhon', 'rape', 'dick', 'bal chal']);   // only as whole words ('imagine', 'dhonnobad', 'grape' stay)
const BN_WHOLE = new Set(['গুদ', 'ধোন']);   // 'গুদাম' (a store room) stays
// v44: no look-behind in any pattern here. Phones older than iOS 16.4 can't read it, and since
// every part of the game loads this file, the whole app stopped at its first screen there.
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// letters people swap to dodge a filter: f*ck, sh1t, b!tch
const LOOK = { a: '[a@4]', i: '[i1!l]', o: '[o0]', e: '[e3]', s: '[s$5]', u: '[u*v]' };
const latin = w => w.split('').map(c => c === ' ' ? '[\\s._-]*' : (LOOK[c] || esc(c)) + '+[\\s._*-]{0,1}').join('').replace(/\[\\s\._\*-\]\{0,1\}$/, '');
const RX = [...new Set(BAD)].sort((a, b) => b.length - a.length).map(w => /^[a-z ]+$/.test(w)
  ? new RegExp(SHORT.has(w) ? `\\b${latin(w)}\\b` : latin(w), 'gi')
  : BN_WHOLE.has(w) ? new RegExp(`(^|[^\\u0980-\\u09ff])${esc(w)}(?![\\u0980-\\u09ff])`, 'g')
  : new RegExp(esc(w).replace(/ /g, '\\s*'), 'g'));
const DIGITS = /[০-৯0-9][০-৯0-9\s.()+-]{5,}[০-৯0-9]/g;   // a phone number, even with spaces
const LINK = /\b(?:https?:\/\/|www\.)\S+|\b[\w.-]+\.(?:com|net|org|xyz|io|me|bd|in|info|link|app|site|top|ru|tk)\b\S*|\S+@\S+\.\S+/gi;
const HANDLE = /(?:^|\s)@[\w.]{3,}/g;

/** clean a message: trimmed, short, no swear words, no numbers or links. '' if nothing is left. */
export function cleanChat(text) {
  let t = String(text || '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  t = [...t].slice(0, CHAT_MAX).join('');
  t = t.replace(LINK, '🔗✖').replace(DIGITS, '📵').replace(HANDLE, ' ✖');
  // a word on its own (BN_WHOLE) brings the letter before it along in group 1: keep that letter
  for (const rx of RX) t = t.replace(rx, (m, pre) => (typeof pre === 'string' ? pre : '') + '✱'.repeat(Math.min(4, Math.max(2, [...m].length - (typeof pre === 'string' ? pre.length : 0)))));
  return t.trim();
}
/** true when the cleaner had to change something (the sender is told once) */
export function wasCleaned(before, after) { return String(before || '').replace(/\s+/g, ' ').trim() !== after; }

// short things to say with one tap (the same as the old emoji phrases, and a few more)
export const QUICK = ['ভালো চাল!', 'তাড়াতাড়ি চালো', 'হা হা, কেটে দিলাম', 'এইবার জিতবো', 'ধুর!', 'ভালো খেলা', 'সরি!', 'আবার খেলবে?', 'শুভ কামনা!', '👍', '😂', '🔥'];
