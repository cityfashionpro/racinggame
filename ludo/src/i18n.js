// Languages. The game is written in Bangla; another language is a dictionary
// (src/lang/xx.js) from each Bangla phrase to its translation. While a language
// other than Bangla is on, every Bangla phrase that appears on the screen is
// swapped for its translation and Bangla digits become 0-9.
// To add a language: make src/lang/xx.js like en.js and add it to LANGS.
// v50: Hindi and Urdu too. Urdu reads right to left: its text runs that way, the board and buttons stay put.
// v83: Arabic, right to left like Urdu.
export const LANGS = { bn: { name: 'বাংলা', file: null }, en: { name: 'English', file: './lang/en.js?v=95' }, hi: { name: 'हिन्दी', file: './lang/hi.js?v=95' }, ur: { name: 'اردو', file: './lang/ur.js?v=95', rtl: true }, ar: { name: 'العربية', file: './lang/ar.js?v=95', rtl: true } };
const KEY = 'ludo:lang';
let lang = 'bn', dict = null, words = null, rules = [], observer = null, started = false, latin = [], touched = false;
// v56: English words left in the text (AI, Google, SMS, vs…) in the language's own script, so a language has no words from another
const LATIN_FILE = { bn: './lang/bn.js?v=95' };

export function getLang() { return lang; }
export function savedLang() {
  try { const l = JSON.parse(localStorage.getItem(KEY)); if (LANGS[l]) return l; } catch {}
  const nl = navigator.language || 'bn';
  if (/^bn\b/i.test(nl) || /Dhaka/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '')) return 'bn';
  if (/^hi\b/i.test(nl)) return 'hi';
  if (/^ur\b/i.test(nl)) return 'ur';
  if (/^ar\b/i.test(nl)) return 'ar';   // v83
  return /Kolkata|Calcutta/.test(Intl.DateTimeFormat().resolvedOptions().timeZone || '') ? 'bn' : 'en';
}

// a Bangla phrase: Bangla letters (not digits) with the spaces and marks between them
const RUN = /[\u0980-\u09E5\u09F0-\u09FF](?:[\u0980-\u09E5\u09F0-\u09FF\u200C\u200D\s,.!?;:‘’“”()\-–/]*[\u0980-\u09E5\u09F0-\u09FF\u0964])?/g;
const HAS_BN = /[\u0980-\u09FF\u0964]/;
const DIGITS = /[০-৯]/g;

function trRun(run) {
  if (!dict) return run;
  const k = run.replace(/\s+/g, ' ').trim();
  if (dict[k] != null) return dict[k];
  const end = k.replace(/[।.!?,;:]+$/, '');
  if (dict[end] != null) return dict[end] + (k.slice(end.length).replace('।', '.'));
  // longest matching word groups, left to right
  const ws = k.split(' ');
  const out = [];
  for (let i = 0; i < ws.length;) {
    let hit = 0;
    for (let j = Math.min(ws.length, i + 8); j > i; j--) {
      const g = ws.slice(i, j).join(' '), g2 = g.replace(/[।.!?,;:]+$/, '');
      if (dict[g] != null) { out.push(dict[g]); hit = j - i; break; }
      if (dict[g2] != null) { out.push(dict[g2] + g.slice(g2.length).replace('।', '.')); hit = j - i; break; }
      if (j - i === 1 && words) { const w = words(g); if (w != null) { out.push(w); hit = 1; break; } }
    }
    if (!hit) { out.push(ws[i]); hit = 1; }
    i += hit;
  }
  return out.join(' ');
}
// translate one string (Bangla in, current language out)
// v87: Bangla letters like য় can be stored in two ways; both sides are compared in one form
const nfcKeys = o => { const out = {}; for (const k in o) out[k.normalize('NFC')] = o[k]; return out; };
const nfcRules = rs => rs.map(([re, to]) => [new RegExp(re.source.normalize('NFC'), re.flags), to]);
export function tr(s) {
  if (s == null) return s;
  s = String(s);
  if (lang !== 'bn') s = s.normalize('NFC');
  if (lang === 'bn') return latinPass(s);
  if (!HAS_BN.test(s)) return latinPass(s);
  // v78: a whole paragraph in the dictionary goes as one (a run of words stops at each "।", so a
  // paragraph of several sentences would otherwise be translated word by word)
  const whole = s.replace(/\s+/g, ' ').trim();
  // v87: any whole text in the dictionary goes as one, also one with English words or an emoji in it
  if (dict && dict[whole] != null) { const m = s.match(/^\s*/)[0], e = s.match(/\s*$/)[0]; return latinPass(m + dict[whole] + e); }
  for (const [re, to] of rules) s = s.replace(re, to);
  return latinPass(s.replace(RUN, trRun).replace(DIGITS, d => '০১২৩৪৫৬৭৮৯'.indexOf(d)).replace(/।/g, '.'));
}
const HAS_LAT = /[A-Za-z]/;
function latinPass(s) {
  if (!latin.length || !HAS_LAT.test(s)) return s;
  const o = s;
  for (const [re, to] of latin) s = s.replace(re, to);
  if (s !== o) touched = true;
  return s;
}
const needs = t => HAS_BN.test(t) || (latin.length > 0 && HAS_LAT.test(t));

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
function walk(node) {
  if (node.nodeType === 3) { if (needs(node.data)) { const t = tr(node.data); if (t !== node.data) node.data = t; } return; }
  if (node.nodeType !== 1) return;
  const tag = node.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || (tag === 'INPUT' && node.type !== 'button')) {
    if (tag === 'INPUT' || tag === 'TEXTAREA') for (const a of ATTRS) { const v = node.getAttribute(a); if (v && needs(v)) { const t = tr(v); if (t !== v) node.setAttribute(a, t); } }
    return;
  }
  if (node.isContentEditable || node.hasAttribute('data-no-tr')) return;
  for (const a of ATTRS) { const v = node.getAttribute(a); if (v && needs(v)) { const t = tr(v); if (t !== v) node.setAttribute(a, t); } }
  for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
}

export async function setLang(l, { save = true } = {}) {
  if (!LANGS[l]) l = 'bn';
  if (save) try { localStorage.setItem(KEY, JSON.stringify(l)); } catch {}
  if (started && l === lang) return;
  if (started && (lang !== 'bn' || touched)) { location.reload(); return; }   // from one translation to another (or back to Bangla): start fresh from the page's own words
  started = true;
  if (l === 'bn') {
    try { latin = (await import(LATIN_FILE.bn)).latin || []; } catch { latin = []; }
  } else {
    const mod = await import(LANGS[l].file);
    dict = nfcKeys(mod.default); words = mod.words || null; rules = nfcRules(mod.rules || []); latin = mod.latin || [];
  }
  lang = l;
  document.documentElement.lang = l;
  document.documentElement.classList.toggle('rtl', !!LANGS[l].rtl);
  walk(document.body);
  document.title = tr(document.title);
  if (!observer) {
    observer = new MutationObserver(list => {
      for (const m of list) {
        // v95: nothing inside a [data-no-tr] block is translated, also when it is filled in later
        const el = m.target.nodeType === 1 ? m.target : m.target.parentElement;
        if (el && el.closest && el.closest('[data-no-tr]')) continue;
        if (m.type === 'characterData') walk(m.target);
        else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v && needs(v)) { const t = tr(v); if (t !== v) m.target.setAttribute(m.attributeName, t); } }
        else m.addedNodes.forEach(walk);
      }
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
  }
}
