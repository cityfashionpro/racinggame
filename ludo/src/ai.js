// লুডু আড্ডা: AI players. Each one has a name, a face, a level and its own
// way of talking. The admin panel can replace this list (app_config
// "ai_players"); without a server these defaults are used.
// AI players are always shown with an "AI" badge, so nobody mistakes one
// for a real person.

export const EVENTS = {
  start: 'খেলা শুরু',
  six: 'ছক্কা উঠলে',
  capture: 'কারও গুটি কাটলে',
  captured: 'নিজের গুটি কাটা গেলে',
  home: 'গুটি ঘরে তুললে',
  win: 'জিতলে',
  lose: 'হারলে',
};

export const DEFAULT_AI = [
  {
    name: 'টুনটুনি', avatar: '🐦', level: 1, pitch: 1.35, rate: 1.05,
    lines: {
      start: ['হ্যালো! আমি টুনটুনি, আস্তে আস্তে খেলি কিন্তু!', 'চলো খেলি, মজা হবে!'],
      six: ['ওমা, ছক্কা!', 'ইয়ে! ছয় উঠেছে!'],
      capture: ['সরি সরি! না জেনে কেটে ফেললাম!', 'হি হি, কেটে দিলাম!'],
      captured: ['উফ! আমার গুটিটা!', 'এটা কী করলে! কাঁদব কিন্তু!'],
      home: ['একটা ঘরে চলে গেল!', 'বাসায় পৌঁছলাম!'],
      win: ['আমি জিতেছি! বিশ্বাসই হচ্ছে না!'],
      lose: ['তুমি দারুণ খেলো! আবার খেলবে?'],
    },
  },
  {
    name: 'বাঘা', avatar: '🐯', level: 3, pitch: 0.75, rate: 0.95,
    lines: {
      start: ['আমি বাঘা। হারার জন্য তৈরি হও!', 'আজ কেউ আমাকে থামাতে পারবে না।'],
      six: ['ছক্কা! দেখেছ তো?', 'ছয়! এবার সাবধান।'],
      capture: ['হালুম! কেটে দিলাম!', 'ঘরে ফেরো বন্ধু, আবার শুরু করো!', 'এটাই বাঘের থাবা!'],
      captured: ['হুম, ভাগ্য ভালো তোমার।', 'এর শোধ নেব, মনে রেখো!'],
      home: ['আরেকটা ঘরে। গুনতে থাকো!', 'এক পা এগিয়ে গেলাম।'],
      win: ['বলেছিলাম না? বাঘা জিতবেই!'],
      lose: ['ঠিক আছে, এবার তুমি জিতলে। পরের বার দেখা হবে!'],
    },
  },
  {
    name: 'মামা', avatar: '🧔', level: 2, pitch: 0.9, rate: 1,
    lines: {
      start: ['আসো ভাগ্নে, এক দান হয়ে যাক!', 'চা খেতে খেতে খেলি চলো।'],
      six: ['ছক্কা মামা, ছক্কা!', 'এই তো চাই!'],
      capture: ['আহা, মাফ করো ভাগ্নে!', 'রাস্তায় দাঁড়িয়ে ছিলে কেন?'],
      captured: ['আরে আরে, মামার গুটি কাটলে!', 'এটা কিন্তু ঠিক হলো না!'],
      home: ['ঘরের ছেলে ঘরে ফিরল।', 'একটা তো গেল!'],
      win: ['মামা জিতে গেল! আরেক কাপ চা হবে নাকি?'],
      lose: ['শাবাশ! মামাকেও হারিয়ে দিলে।'],
    },
  },
  {
    name: 'রোবো', avatar: '🤖', level: 2, pitch: 1.1, rate: 1.1,
    lines: {
      start: ['রোবো চালু হলো। খেলা শুরু।', 'হিসাব করে খেলব, দেখো।'],
      six: ['ছক্কা পাওয়া গেছে।', 'ফলাফল: ছয়!'],
      capture: ['লক্ষ্য পূরণ, গুটি কাটা হলো।', 'বিপ বুপ! কেটে দিলাম।'],
      captured: ['ত্রুটি! আমার গুটি হারিয়ে গেছে।', 'হিসাবে ভুল ছিল।'],
      home: ['একটা গুটি ঘরে পৌঁছেছে।', 'মিশন একটা শেষ।'],
      win: ['রোবো জিতেছে। ধন্যবাদ খেলার জন্য।'],
      lose: ['তুমি জিতেছ। অভিনন্দন, মানুষ!'],
    },
  },
];

const clampN = (v, lo, hi, d) => { v = Number(v); return isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; };
const cleanText = t => String(t || '').replace(/\s+/g, ' ').trim().slice(0, 120);

/** Make a list from the admin panel safe to use. */
export function normalizeAi(list) {
  if (!Array.isArray(list) || !list.length) return DEFAULT_AI;
  const out = list.slice(0, 12).map((a, i) => {
    const lines = {};
    for (const k of Object.keys(EVENTS)) {
      const l = a && a.lines && a.lines[k];
      lines[k] = (Array.isArray(l) ? l : typeof l === 'string' ? l.split('\n') : []).map(cleanText).filter(Boolean).slice(0, 10);
    }
    return {
      name: cleanText(a && a.name).slice(0, 16) || 'AI ' + (i + 1),
      avatar: [...String((a && a.avatar) || '🤖')].slice(0, 2).join(''),
      level: Math.round(clampN(a && a.level, 1, 3, 2)),
      pitch: clampN(a && a.pitch, 0.5, 2, 1),
      rate: clampN(a && a.rate, 0.6, 1.6, 1),
      lines,
    };
  });
  return out.length ? out : DEFAULT_AI;
}

/** A line for this event, or null (not every six gets a comment). */
const CHANCE = { start: 1, six: 0.55, capture: 1, captured: 1, home: 0.7, win: 1, lose: 1 };
export function pickLine(ai, ev, rand = Math.random) {
  const l = ai && ai.lines && ai.lines[ev];
  if (!l || !l.length || rand() > (CHANCE[ev] ?? 0.5)) return null;
  return l[Math.floor(rand() * l.length)];
}

// ---- speaking out loud (the browser's own speech) ----
let bnVoice, voiceLang = 'bn';
// v56: the AI speaks the player's own language (Bangla, English, Hindi, Urdu or, v83, Arabic), never another
const VOICE_RX = { bn: [/^bn[-_]BD/i, /^bn/i], en: [/^en[-_](GB|IN|US)/i, /^en/i], hi: [/^hi[-_]IN/i, /^hi/i], ur: [/^ur[-_]PK/i, /^ur/i], ar: [/^ar[-_](SA|AE|EG)/i, /^ar/i] };
export function setVoiceLang(l) { if (VOICE_RX[l] && l !== voiceLang) { voiceLang = l; bnVoice = undefined; } }
function findVoice() {
  if (bnVoice !== undefined || typeof speechSynthesis === 'undefined') return bnVoice || null;
  const vs = speechSynthesis.getVoices();
  if (!vs.length) return null;   // the list loads a moment later on some phones
  bnVoice = null;
  for (const rx of VOICE_RX[voiceLang]) { bnVoice = vs.find(v => rx.test(v.lang)); if (bnVoice) break; }
  bnVoice = bnVoice || null;
  return bnVoice;
}
if (typeof speechSynthesis !== 'undefined') {
  findVoice();
  try { speechSynthesis.addEventListener('voiceschanged', () => { bnVoice = undefined; findVoice(); }); } catch {}
}
/** true when this device can say Bangla out loud */
export function canSpeak() { return !!findVoice(); }

export function speak(text, { pitch = 1, rate = 1, volume = 1 } = {}) {
  const v = findVoice();
  if (!v || !text) return false;   // without a Bangla voice we only show the bubble
  try {
    const u = new SpeechSynthesisUtterance(text);
    u.voice = v; u.lang = v.lang; u.pitch = pitch; u.rate = rate; u.volume = Math.max(0, Math.min(1, volume));
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    return true;
  } catch { return false; }
}
