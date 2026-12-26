// v55: the admin panel's language. The panel is written in Bangla; English
// (lang-en.js) is the default. While English is on, every Bangla phrase that
// shows up on the page is swapped for its English and Bangla digits become 0-9.
// The switch is in the top bar and on the sign-in card; switching reloads.
export const ADMIN_LANGS = { en: 'English', bn: 'বাংলা' };
const KEY = 'ludo-admin:lang';
let lang = 'bn', dict = null, whole = {}, rules = [];

export function savedLang() {
  try { const l = localStorage.getItem(KEY); if (ADMIN_LANGS[l]) return l; } catch {}
  return 'en';
}
export const getLang = () => lang;
// the locale for numbers and dates
export const loc = () => (lang === 'bn' ? 'bn-BD' : 'en-GB');

const RUN = /[\u0980-\u09E5\u09F0-\u09FF](?:[\u0980-\u09E5\u09F0-\u09FF\u200C\u200D\s,.!?;:‘’“”()\-–/]*[\u0980-\u09E5\u09F0-\u09FF\u0964])?/g;
const HAS_BN = /[\u0980-\u09FF\u0964]/;
const DIGITS = /[০-৯]/g;
const ascii = s => s.replace(DIGITS, d => '০১২৩৪৫৬৭৮৯'.indexOf(d));

function trRun(run) {
  const k = run.replace(/\s+/g, ' ').trim();
  if (dict[k] != null) return dict[k];
  const end = k.replace(/[।.!?,;:]+$/, '');
  if (dict[end] != null) return dict[end] + k.slice(end.length).replace('।', '.');
  const ws = k.split(' '), out = [];
  for (let i = 0; i < ws.length;) {
    let hit = 0;
    for (let j = Math.min(ws.length, i + 8); j > i; j--) {
      const g = ws.slice(i, j).join(' '), g2 = g.replace(/[।.!?,;:]+$/, '');
      if (dict[g] != null) { out.push(dict[g]); hit = j - i; break; }
      if (dict[g2] != null) { out.push(dict[g2] + g.slice(g2.length).replace('।', '.')); hit = j - i; break; }
    }
    if (!hit) { out.push(ws[i]); hit = 1; }
    i += hit;
  }
  return out.join(' ');
}
// translate one string (Bangla in, the panel's language out)
// v87: Bangla letters like য় can be stored in two ways; both sides are compared in one form
const nfcKeys = o => { const out = {}; for (const k in o) out[k.normalize('NFC')] = o[k]; return out; };
const nfcRules = rs => rs.map(([re, to]) => [new RegExp(re.source.normalize('NFC'), re.flags), to]);
export function tr(s) {
  if (lang === 'bn' || s == null) return s;
  s = String(s).normalize('NFC');
  if (!HAS_BN.test(s)) return s;
  const t = s.trim();
  if (whole[t] != null) return s.replace(t, whole[t]);
  if (dict[t] != null) return s.replace(t, dict[t]);   // v87: a whole text in the dictionary, also one with English words in it
  // words between the isolate marks (a name, a news title) are kept as written
  const keep = [];
  s = s.replace(/\u2068([^\u2069]*)\u2069/g, (m, w) => '\uE000' + (keep.push(w) - 1) + '\uE001');
  for (const [re, to] of rules) s = s.replace(re, to);
  s = ascii(s.replace(RUN, trRun)).replace(/।/g, '.').replace(/ {2,}/g, ' ').replace(/ ([,.:;?!)])/g, '$1');
  return keep.length ? s.replace(/\uE000(\d+)\uE001/g, (m, i) => keep[i]) : s;
}

const ATTRS = ['placeholder', 'aria-label', 'title', 'alt'];
function walk(node) {
  if (node.nodeType === 3) { if (HAS_BN.test(node.data)) { const t = tr(node.data); if (t !== node.data) node.data = t; } return; }
  if (node.nodeType !== 1) return;
  const tag = node.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || (tag === 'INPUT' && node.type !== 'button')) {
    if (tag === 'INPUT' || tag === 'TEXTAREA') for (const a of ATTRS) { const v = node.getAttribute(a); if (v && HAS_BN.test(v)) node.setAttribute(a, tr(v)); }
    return;
  }
  // a player's own words (names, chat, news text) stay as written
  if (node.isContentEditable || node.hasAttribute('data-no-tr')) return;
  for (const a of ATTRS) { const v = node.getAttribute(a); if (v && HAS_BN.test(v)) node.setAttribute(a, tr(v)); }
  for (let c = node.firstChild; c; c = c.nextSibling) walk(c);
}

// confirm() and prompt() speak the panel's language too
const _confirm = window.confirm.bind(window), _prompt = window.prompt.bind(window), _alert = window.alert.bind(window);

export async function startLang() {
  const l = savedLang();
  document.documentElement.lang = l;
  if (l === 'en') {
    // the game's own English fills in item names and game words the panel shows from the database
    const [mod, game] = await Promise.all([import('./lang-en.js?v=88'), import('../src/lang/en.js?v=88').catch(() => ({}))]);
    dict = nfcKeys({ ...(game.default || {}), ...mod.default }); whole = nfcKeys(mod.whole || {}); rules = nfcRules(mod.rules || []);
    lang = 'en';
    window.confirm = m => _confirm(tr(m));
    window.prompt = (m, d) => _prompt(tr(m), d);
    window.alert = m => _alert(tr(m));
    walk(document.body);
    document.title = tr(document.title);
    new MutationObserver(list => {
      for (const m of list) {
        if (m.type === 'characterData') walk(m.target);
        else if (m.type === 'attributes') { const v = m.target.getAttribute(m.attributeName); if (v && HAS_BN.test(v)) m.target.setAttribute(m.attributeName, tr(v)); }
        else m.addedNodes.forEach(walk);
      }
    }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ATTRS });
    new MutationObserver(() => { if (HAS_BN.test(document.title)) document.title = tr(document.title); })
      .observe(document.querySelector('title'), { childList: true, characterData: true, subtree: true });
  }
  document.querySelectorAll('[data-lang-pick]').forEach(b => {
    b.classList.toggle('on', b.dataset.langPick === l);
    b.onclick = () => { if (b.dataset.langPick === lang) return; try { localStorage.setItem(KEY, b.dataset.langPick); } catch {} location.reload(); };
  });
}
