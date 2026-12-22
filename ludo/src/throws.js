// v33: funny things players throw at each other's picture during a game.
// An item flies from the sender's picture to the target's, then the target's
// picture plays a short cartoon for a few seconds. Everyone in the room sees it.
import { throwSfx } from './sound.js?v=65';
import { PACK_THROWS } from './closet.js?v=65';

const svg = (inner, vb = '0 0 40 40') => `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;

// the projectiles (original drawings)
const ART = {
  egg: svg('<ellipse cx="20" cy="22" rx="12" ry="15" fill="#efe6c6" stroke="#a8975f" stroke-width="1.6"/><path d="M13 12c3-3 9-4 13 0" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".7"/><circle cx="15" cy="20" r="2.4" fill="#93a94a"/><circle cx="24" cy="27" r="3" fill="#93a94a"/><circle cx="24" cy="15" r="1.5" fill="#93a94a"/><circle cx="16" cy="30" r="1.3" fill="#93a94a"/>'),
  bomb: svg('<circle cx="18" cy="24" r="12.5" fill="#2b2b3a"/><circle cx="13.5" cy="19.5" r="3.4" fill="#fff" opacity=".35"/><rect x="21" y="9" width="7" height="6" rx="1.5" transform="rotate(35 24 12)" fill="#585870"/><path d="M27 9c3-4 6-4 8-2" stroke="#c9a46b" stroke-width="2" fill="none" stroke-linecap="round"/><g class="spark"><circle cx="35.5" cy="6.5" r="3" fill="#ffd23d"/><circle cx="35.5" cy="6.5" r="1.4" fill="#fff"/></g>'),
  tomato: svg('<circle cx="20" cy="23" r="13" fill="#ef3b36"/><ellipse cx="14" cy="18" rx="4" ry="2.6" fill="#fff" opacity=".35" transform="rotate(-30 14 18)"/><path d="M20 11l3-4 1 5 5-1-4 4 4 2-6 0-3 4-1-5-5 1 3-4-4-2 5-1z" fill="#3aa64a"/>'),
  slipper: svg('<path d="M14 4c7 0 11 5 11 13 0 6-1 11-2 15-1 3-4 5-7 5s-6-2-6-6c0-5-2-9-2-15C8 9 10 4 14 4z" fill="#3e7bff" stroke="#1f4fc2" stroke-width="1.5"/><path d="M10 15c3 1 6 1 9-1 2 2 4 3 6 3" stroke="#ffc83d" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="17" cy="15" r="1.8" fill="#e08a00"/>'),
  // v39
  cake: svg('<path d="M6 22l26-9 2 6v12H6z" fill="#fff3df"/><path d="M6 22l26-9 2 6-28 3z" fill="#ffc6dc"/><path d="M6 26h28M6 30h28" stroke="#c98a4b" stroke-width="2.2"/><path d="M6 22c3 3 5 0 7 2s4-1 6 1 4-2 6 0 4-2 6-1" stroke="#fff" stroke-width="2.6" fill="none" stroke-linecap="round"/><circle cx="21" cy="12" r="3.6" fill="#e3263c"/><path d="M21 9c1-3 3-4 5-4" stroke="#3aa64a" stroke-width="1.6" fill="none"/><circle cx="19.8" cy="11" r="1" fill="#fff" opacity=".7"/>'),
  balloon: svg('<path d="M20 4c8 0 13 7 12 15-1 7-6 13-12 13S9 26 8 19C7 11 12 4 20 4z" fill="#3fa3ff"/><ellipse cx="15" cy="12" rx="3" ry="4.6" fill="#fff" opacity=".45" transform="rotate(-20 15 12)"/><path d="M18 32l2 3 2-3z" fill="#2a7fd6"/><path d="M20 35c-2 2 2 3 0 5" stroke="#9ab" stroke-width="1.2" fill="none"/>'),
  snow: svg('<circle cx="20" cy="21" r="13" fill="#f4fbff"/><path d="M9 27a13 13 0 0 0 22 0c-6 3-16 3-22 0z" fill="#cfe6fb"/><circle cx="15" cy="16" r="3" fill="#fff"/><circle cx="25" cy="22" r="1.4" fill="#b8d9f5"/><circle cx="17" cy="25" r="1.1" fill="#b8d9f5"/>'),
  banana: svg('<path d="M8 8c-2 13 6 24 22 25 3 0 3-3 0-3C18 29 12 21 12 8c0-2-4-2-4 0z" fill="#ffd23d" stroke="#d39b00" stroke-width="1.5"/><path d="M12 10c1 9 6 16 15 19" stroke="#fff6b8" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M8 8l-1-4 4 1z" fill="#6b4a1a"/><path d="M30 30c4-1 6 2 4 4" fill="#ffd23d" stroke="#d39b00" stroke-width="1.5"/>'),
  pillow: svg('<path d="M6 10c9 3 19 3 28 0-2 7-2 13 0 20-9-3-19-3-28 0 2-7 2-13 0-20z" fill="#f1ecff" stroke="#b9a8f0" stroke-width="1.6" stroke-linejoin="round"/><path d="M12 15c5 1 11 1 16 0M12 25c5-1 11-1 16 0" stroke="#d9cdfa" stroke-width="1.6" fill="none" stroke-linecap="round"/>'),
  mosquito: svg('<ellipse cx="22" cy="22" rx="7" ry="3.6" fill="#5b5566" transform="rotate(-20 22 22)"/><circle cx="14" cy="25" r="3.2" fill="#3e3a48"/><path d="M11 26L4 30" stroke="#3e3a48" stroke-width="1.4" stroke-linecap="round"/><ellipse class="wg" cx="20" cy="14" rx="6" ry="3" fill="#cfe8ff" opacity=".8" transform="rotate(-50 20 14)"/><ellipse class="wg" cx="26" cy="15" rx="6" ry="3" fill="#cfe8ff" opacity=".7" transform="rotate(-20 26 15)"/><path d="M18 24l-3 9M22 24l0 10M26 22l4 9" stroke="#3e3a48" stroke-width="1.1" stroke-linecap="round"/><circle cx="13" cy="24" r="1" fill="#ff4d4d"/>'),
  rose: svg('<path d="M20 22v15" stroke="#2f9a46" stroke-width="2.4" stroke-linecap="round"/><path d="M20 30c-5-1-8 1-9 4 4 1 7-1 9-4z" fill="#3fbf5a"/><path d="M20 23c-7 0-10-5-9-12 3 2 5 2 9-1 4 3 6 3 9 1 1 7-2 12-9 12z" fill="#e8264f"/><path d="M14 12c2-5 10-5 12 0-2 3-10 3-12 0z" fill="#ff5a7a"/><path d="M17 15c2 2 4 2 6 0" stroke="#a5122f" stroke-width="1.4" fill="none" stroke-linecap="round"/>'),
  party: svg('<path d="M6 34L15 10l15 15z" fill="#8b5cf6"/><path d="M9 26l6 6M11 20l10 9M13 15l12 11" stroke="#ffd23d" stroke-width="2.2"/><circle cx="27" cy="8" r="2.2" fill="#ff4d8d"/><circle cx="33" cy="15" r="2" fill="#22c8b0"/><rect x="30" y="4" width="3" height="3" fill="#ffd23d" transform="rotate(30 31 5)"/><path d="M22 6c2 1 2 3 0 4" stroke="#4f8cff" stroke-width="1.8" fill="none" stroke-linecap="round"/>'),
  crown: svg('<path d="M6 30l-2-17 9 7 7-12 7 12 9-7-2 17z" fill="#ffc83d" stroke="#d48a00" stroke-width="1.6" stroke-linejoin="round"/><rect x="6" y="29" width="28" height="5" rx="1.5" fill="#f2a60f"/><circle cx="20" cy="22" r="2.6" fill="#e8264f"/><circle cx="12" cy="24" r="1.8" fill="#3fa3ff"/><circle cx="28" cy="24" r="1.8" fill="#22c87a"/><circle cx="4" cy="12" r="2" fill="#ffe27a"/><circle cx="20" cy="7" r="2" fill="#ffe27a"/><circle cx="36" cy="12" r="2" fill="#ffe27a"/>'),
  // v40: the laughing tab
  glasses: svg('<path d="M3 15h34" stroke="#1d1a2b" stroke-width="2.4" stroke-linecap="round"/><path d="M4 15h13l-1 7c-1 4-10 4-11 0z" fill="#1d1a2b"/><path d="M23 15h13l-1 7c-1 4-10 4-11 0z" fill="#1d1a2b"/><path d="M7 17l4 0M26 17l4 0" stroke="#7fd1ff" stroke-width="2" stroke-linecap="round"/><path d="M17 16c1-1 5-1 6 0" stroke="#1d1a2b" stroke-width="2" fill="none"/>'),
  mustache: svg('<path d="M20 18c-3-4-8-5-11-2-2 2-3 5-6 5 2 3 6 4 10 2 3-1 5-3 7-5 2 2 4 4 7 5 4 2 8 1 10-2-3 0-4-3-6-5-3-3-8-2-11 2z" fill="#3a2414"/><path d="M12 18c2 0 4 1 6 1" stroke="#6b4a2a" stroke-width="1.2" fill="none" stroke-linecap="round"/>'),
  clown: svg('<circle cx="20" cy="20" r="11" fill="#ff3b3b"/><circle cx="16" cy="16" r="3.4" fill="#fff" opacity=".6"/><circle cx="20" cy="20" r="11" fill="none" stroke="#b80f1f" stroke-width="1.5"/>'),
  tickle: svg('<path d="M30 4C20 8 10 18 6 34c8-6 20-14 24-30z" fill="#ffd9f0" stroke="#e88cc4" stroke-width="1.4"/><path d="M6 34C14 22 22 12 30 4" stroke="#c45a9a" stroke-width="1.4" fill="none"/><path d="M12 24l5 1M15 19l5 1M19 14l5 1" stroke="#e88cc4" stroke-width="1.2" stroke-linecap="round"/>'),
  chili: svg('<path d="M27 9c-3 0-4 2-5 5-2 8-7 15-15 19-2 1-1 3 1 3 12-1 20-9 22-21 0-3-1-6-3-6z" fill="#e8262f"/><path d="M25 13c-1 7-5 13-11 17" stroke="#ff8a7a" stroke-width="1.8" fill="none" stroke-linecap="round"/><path d="M27 9c0-3 2-5 5-5" stroke="#2f9a46" stroke-width="2.6" fill="none" stroke-linecap="round"/><path d="M23 10c2-2 6-2 7 0" fill="#3fbf5a"/>'),
  // v42: the festival pack
  firework: svg('<g stroke-width="2.4" stroke-linecap="round"><path d="M20 20L20 5M20 20L31 9M20 20L35 20M20 20L31 31M20 20L20 35M20 20L9 31M20 20L5 20M20 20L9 9" stroke="#ffd23d"/><path d="M20 12L20 8M26 14L29 11M28 20L32 20M26 26L29 29M20 28L20 32M14 26L11 29M12 20L8 20M14 14L11 11" stroke="#ff4d8d"/></g><circle cx="20" cy="20" r="3.2" fill="#fff"/><circle cx="20" cy="5" r="2" fill="#4f8cff"/><circle cx="35" cy="20" r="2" fill="#22c8b0"/><circle cx="20" cy="35" r="2" fill="#8b5cf6"/><circle cx="5" cy="20" r="2" fill="#ff7a3d"/>'),
  trophy: svg('<path d="M12 6h16v8c0 6-4 10-8 10s-8-4-8-10z" fill="#ffc83d"/><path d="M12 9H7c0 6 3 8 6 8M28 9h5c0 6-3 8-6 8" stroke="#e0a000" stroke-width="2.4" fill="none"/><rect x="18" y="23" width="4" height="6" fill="#e0a000"/><rect x="12" y="29" width="16" height="5" rx="1.5" fill="#8a5a2b"/><path d="M15 9c0 5 1 8 3 10" stroke="#fff6c2" stroke-width="2" fill="none" stroke-linecap="round"/><path d="M20 10l1.4 2.8 3 .4-2.2 2 .6 3-2.8-1.5-2.8 1.5.6-3-2.2-2 3-.4z" fill="#fff"/>'),
  rainbow: svg('<path d="M4 30a16 16 0 0 1 32 0" stroke="#ff4d5e" stroke-width="3.4" fill="none"/><path d="M7.4 30a12.6 12.6 0 0 1 25.2 0" stroke="#ffb03d" stroke-width="3.4" fill="none"/><path d="M10.8 30a9.2 9.2 0 0 1 18.4 0" stroke="#3fd16b" stroke-width="3.4" fill="none"/><path d="M14.2 30a5.8 5.8 0 0 1 11.6 0" stroke="#4f8cff" stroke-width="3.4" fill="none"/><ellipse cx="6" cy="31" rx="5" ry="3" fill="#fff"/><ellipse cx="34" cy="31" rx="5" ry="3" fill="#fff"/>'),
  giftbox: svg('<rect x="7" y="17" width="26" height="18" rx="2" fill="#ff4d8d"/><rect x="5" y="12" width="30" height="7" rx="2" fill="#ff7aa8"/><rect x="18" y="12" width="4" height="23" fill="#ffd23d"/><path d="M20 12c-4-6-11-6-10-1 1 3 6 2 10 1zM20 12c4-6 11-6 10-1-1 3-6 2-10 1z" fill="#ffd23d"/><path d="M9 21h6" stroke="#fff8" stroke-width="2" stroke-linecap="round"/>'),
};
const FACE = { cry: '😭', angry: '😡', kiss: '💋', laugh: '😂', clap: '👏', sleepy: '😴', chicken: '🐔', frog: '🐸', duck: '🦆', disco: '🪩', ghost: '👻', cat: '🐱' };
// v39: groups on the card: playful pranks, nice or silly feelings, and (v40) things to laugh at
export const THROW_GROUPS = [
  ['দুষ্টুমি', [['egg', 'পচা ডিম'], ['tomato', 'টমেটো'], ['bomb', 'বোমা'], ['slipper', 'স্যান্ডেল'], ['cake', 'কেক'],
    ['balloon', 'পানি বেলুন'], ['snow', 'বরফ'], ['banana', 'কলা'], ['pillow', 'বালিশ'], ['mosquito', 'মশা']]],
  ['ভালোবাসা', [['rose', 'গোলাপ'], ['party', 'পার্টি'], ['clap', 'হাততালি'], ['crown', 'মুকুট'], ['kiss', 'চুমু'],
    ['laugh', 'হাসি'], ['sleepy', 'ঘুম'], ['chili', 'ঝাল'], ['cry', 'কান্না'], ['angry', 'রাগ']], '💖'],
  ['হাসির', [['chicken', 'মুরগি'], ['frog', 'ব্যাঙ'], ['duck', 'হাঁস'], ['cat', 'বিড়াল'], ['ghost', 'ভূত'],
    ['glasses', 'সানগ্লাস'], ['mustache', 'গোঁফ'], ['clown', 'জোকার'], ['tickle', 'কাতুকুতু'], ['disco', 'ডিস্কো']], '😂'],
  ['উৎসব', PACK_THROWS.pack_fest, '🎉', 'pack_fest'],   // v42: only for players who have the festival pack
];
THROW_GROUPS[0][2] = '🥚';
export const THROW_LIST = THROW_GROUPS.flatMap(g => g[1]);
export function throwIcon(item) { return ART[item] || `<span class="tf-face">${FACE[item] || '❓'}</span>`; }

// how long the cartoon on the target's picture lasts (ms)
const LAST = { egg: 3000, bomb: 3600, tomato: 2600, slipper: 2800, cry: 3000, angry: 2600, kiss: 2600, laugh: 2600,
  cake: 2900, balloon: 2600, snow: 3000, banana: 2600, pillow: 2600, mosquito: 3000, rose: 2800, party: 2800, clap: 2600, crown: 3000, sleepy: 3200, chili: 2800,
  chicken: 3000, frog: 2800, duck: 3000, cat: 2600, ghost: 2600, glasses: 3000, mustache: 2800, clown: 2400, tickle: 2800, disco: 3200,
  firework: 3200, trophy: 3200, rainbow: 3200, giftbox: 3000 };

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const center = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r]; };
const rnd = (a, b) => a + Math.random() * (b - a);

function layer(rect, cls) {
  const d = document.createElement('div');
  d.className = 'tfx ' + cls;
  d.style.left = rect.left + 'px'; d.style.top = rect.top + 'px';
  d.style.width = rect.width + 'px'; d.style.height = rect.height + 'px';
  document.body.appendChild(d);
  return d;
}

// fly from one picture to another along an arc
function fly(fromEl, toEl, item) {
  const [x0, y0] = center(fromEl), [x1, y1] = center(toEl);
  const p = document.createElement('div');
  p.className = 'tproj tp-' + item;
  p.innerHTML = throwIcon(item);
  document.body.appendChild(p);
  const dist = Math.hypot(x1 - x0, y1 - y0), lift = Math.min(170, 60 + dist * 0.35);
  const spin = FACE[item] || item === 'mosquito' || item === 'clown' || item === 'balloon' ? 0 : (x1 > x0 ? 1 : -1) * (item === 'slipper' ? 900 : item === 'rose' || item === 'crown' ? 360 : 540);
  const frames = [];
  for (let i = 0; i <= 14; i++) {
    const t = i / 14, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t - lift * 4 * t * (1 - t);
    const s = FACE[item] ? 1 + 0.5 * Math.sin(Math.PI * t) : 1 + 0.35 * Math.sin(Math.PI * t);
    frames.push({ transform: `translate(${x - 22}px, ${y - 22}px) rotate(${spin * t}deg) scale(${s})`, offset: t });
  }
  const ms = reduced() ? 1 : Math.max(520, Math.min(900, 380 + dist * 0.9));
  throwSfx.whoosh();
  const a = p.animate(frames, { duration: ms, easing: 'linear', fill: 'forwards' });
  return new Promise(res => { a.onfinish = () => { p.remove(); res(); }; setTimeout(() => { p.remove(); res(); }, ms + 400); });
}

// a handful of pieces that fly out and fall
function bits(L, n, cls, { spread = 60, up = 40, fall = 70, dur = 900, html = '' } = {}) {
  for (let i = 0; i < n; i++) {
    const b = document.createElement('i');
    b.className = cls;
    if (html) b.innerHTML = typeof html === 'function' ? html(i) : html;
    const dx = rnd(-spread, spread), dy = rnd(-up, up * 0.2);
    b.animate([
      { transform: 'translate(-50%,-50%) translate(0,0) rotate(0) scale(1)', opacity: 1 },
      { transform: `translate(-50%,-50%) translate(${dx * 0.6}px, ${dy}px) rotate(${rnd(-200, 200)}deg) scale(1)`, opacity: 1, offset: 0.35 },
      { transform: `translate(-50%,-50%) translate(${dx}px, ${dy + fall}px) rotate(${rnd(-400, 400)}deg) scale(.6)`, opacity: 0 },
    ], { duration: dur + rnd(-150, 150), easing: 'cubic-bezier(.2,.6,.4,1)', fill: 'forwards', delay: rnd(0, 80) });
    L.appendChild(b);
  }
}

const SPLAT = (fill, inner = '') => svg(`<path d="M50 14c6 0 8 9 13 8s9-8 14-4-1 11 3 15 12 2 12 9-9 6-9 11 7 10 2 14-10-2-13 3-1 13-8 13-6-9-11-9-9 7-14 4 1-10-3-14-12 1-13-6 7-8 6-13-9-8-5-13 11 0 14-4-1-12 5-13 7 6 12 4z" fill="${fill}"/>${inner}`, '0 0 100 100');

// the cartoon on the target's picture
function impact(toEl, item) {
  const rect = toEl.getBoundingClientRect();
  const L = layer(rect, 'tf-' + item);
  const cls = 'tf-hit-' + item;
  toEl.classList.remove(...[...toEl.classList].filter(c => c.startsWith('tf-hit-')));
  void toEl.offsetWidth;
  toEl.classList.add(cls);
  const bn = true;   // v58: the Bangla sound words; every other language gets its own from its dictionary
  switch (item) {
    case 'egg':
      throwSfx.egg();
      L.innerHTML = `<div class="tf-splat">${SPLAT('#fbf6e4', '<ellipse cx="50" cy="52" rx="15" ry="13" fill="#ffc21a"/><ellipse cx="45" cy="47" rx="5" ry="3" fill="#fff" opacity=".6"/>')}</div><div class="tf-drip d1"></div><div class="tf-drip d2"></div>` +
        [0, 1, 2].map(i => `<div class="tf-stink s${i}">${svg('<path d="M10 38c-6-6 6-9 0-15s6-9 0-15" stroke="#7fbf3f" stroke-width="3.5" fill="none" stroke-linecap="round"/>', '0 0 20 40')}</div>`).join('') +
        '<div class="tf-flies">· ·</div>';
      break;
    case 'bomb':
      throwSfx.bombFuse();
      L.innerHTML = `<div class="tf-bomb">${ART.bomb}</div><div class="tf-flash"></div><div class="tf-cracks">${svg('<path d="M50 50L30 18M50 50L80 26M50 50L86 64M50 50L58 92M50 50L18 70M30 18l-8 6M80 26l6 9M18 70l-2 10M58 92l9-4" stroke="#1a1020" stroke-width="3.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>', '0 0 100 100')}</div><div class="tf-smoke"></div>`;
      setTimeout(() => {
        throwSfx.bomb();
        try { navigator.vibrate && navigator.vibrate([60, 40, 120]); } catch {}
        bits(L, 9, 'tf-fire', { spread: 70, up: 60, fall: 30, dur: 650 });
      }, 520);
      // the picture breaks and falls apart, then builds itself again
      setTimeout(() => bits(L, 10, 'tf-shard', { spread: 40, up: 26, fall: 110, dur: 1000, html: () => '' }), 1350);
      setTimeout(() => { throwSfx.rebuild(); bits(L, 8, 'tf-spark', { spread: 46, up: 46, fall: -10, dur: 700, html: '✦' }); }, 2750);
      break;
    case 'tomato':
      throwSfx.tomato();
      L.innerHTML = `<div class="tf-splat">${SPLAT('#e0302c', '<g fill="#ffd9a0"><ellipse cx="44" cy="46" rx="2" ry="3"/><ellipse cx="56" cy="52" rx="2" ry="3"/><ellipse cx="48" cy="60" rx="2" ry="3"/><ellipse cx="60" cy="42" rx="2" ry="3"/></g>')}</div><div class="tf-drip red d1"></div><div class="tf-drip red d2"></div>`;
      bits(L, 7, 'tf-juice', { spread: 52, up: 36, fall: 50, dur: 700 });
      break;
    case 'slipper':
      throwSfx.slipper();
      L.innerHTML = `<div class="tf-slap">${ART.slipper}</div><div class="tf-boing">${bn ? 'ঠাস!' : 'SMACK!'}</div><div class="tf-stars">${[0, 1, 2].map(i => `<i style="--i:${i}">${svg('<path d="M10 1l2.6 6 6.4.6-4.9 4.2 1.5 6.3L10 14.8 4.4 18.1l1.5-6.3L1 7.6l6.4-.6z" fill="#ffd23d" stroke="#e08a00" stroke-width="1"/>', '0 0 20 20')}</i>`).join('')}</div>`;
      break;
    case 'cry':
      throwSfx.cry();
      L.innerHTML = `<div class="tf-cloud">${svg('<path d="M14 30h34a9 9 0 0 0 0-18 12 12 0 0 0-23-3A9 9 0 0 0 14 30z" fill="#8a94b8"/><g stroke="#6fb6ff" stroke-width="2.4" stroke-linecap="round"><path class="rn" d="M20 34l-2 6"/><path class="rn" d="M32 34l-2 6"/><path class="rn" d="M44 34l-2 6"/></g>', '0 0 64 44')}</div><div class="tf-face2">😭</div>`;
      for (let k = 0; k < 2; k++) setTimeout(() => {
        bits(L, 6, 'tf-tear l', { spread: 10, up: 26, fall: 50, dur: 800 });
        bits(L, 6, 'tf-tear r', { spread: 10, up: 26, fall: 50, dur: 800 });
      }, 120 + k * 900);
      break;
    case 'angry':
      throwSfx.angry();
      L.innerHTML = `<div class="tf-vein">${svg('<g stroke="#ff2b3d" stroke-width="4.2" stroke-linecap="round" fill="none"><path d="M6 14c5 0 8-3 8-8"/><path d="M26 14c-5 0-8-3-8-8"/><path d="M6 18c5 0 8 3 8 8"/><path d="M26 18c-5 0-8 3-8 8"/></g>', '0 0 32 32')}</div><div class="tf-face2">😡</div><div class="tf-steam l"></div><div class="tf-steam r"></div>`;
      break;
    case 'kiss':
      throwSfx.kiss();
      L.innerHTML = `<div class="tf-lips">${svg('<path d="M4 20c6-9 12-12 16-8 4-4 10-1 16 8-6 9-12 11-16 11S10 29 4 20z" fill="#ff3f7a"/><path d="M5 20c8 2 22 2 30 0" stroke="#b8124a" stroke-width="2" fill="none"/><ellipse cx="13" cy="15.5" rx="3" ry="1.4" fill="#fff" opacity=".55"/>', '0 0 40 34')}</div>`;
      bits(L, 6, 'tf-heart', { spread: 40, up: 70, fall: -30, dur: 1600, html: svg('<path d="M10 17s-7-4.5-7-9.3C3 5 5 3 7.4 3 8.8 3 9.6 4 10 5c.4-1 1.2-2 2.6-2C15 3 17 5 17 7.7 17 12.5 10 17 10 17z" fill="#ff5d8f"/>', '0 0 20 20') });
      break;
    case 'laugh':
      throwSfx.laugh();
      L.innerHTML = `<div class="tf-face2">😂</div>` + [0, 1, 2, 3].map(i => `<b class="tf-ha" style="--i:${i}">${bn ? ['হা', 'হা', 'হি', 'হা'][i] : ['HA', 'HA', 'HEE', 'HA'][i]}</b>`).join('');
      break;
    // ---------------- v40: the laughing tab
    case 'chicken':
      throwSfx.chicken();
      L.innerHTML = `<div class="tf-sit">🐔</div><div class="tf-boing">${bn ? 'কক কক!' : 'BAWK!'}</div>`;
      setTimeout(() => bits(L, 1, 'tf-eggdrop', { spread: 4, up: 0, fall: 60, dur: 900, html: '🥚' }), 900);
      bits(L, 6, 'tf-feather', { spread: 50, up: 40, fall: 60, dur: 1800, html: svg('<path d="M2 18C6 10 12 4 18 2c-2 6-8 12-16 16z" fill="#fff4d6" stroke="#e0b860" stroke-width="1"/>', '0 0 20 20') });
      break;
    case 'frog':
      throwSfx.frog();
      L.innerHTML = `<div class="tf-hop">🐸</div><div class="tf-boing">${bn ? 'ঘ্যাঙর ঘ্যাঙ!' : 'RIBBIT!'}</div>`;
      break;
    case 'duck':
      throwSfx.duck();
      L.innerHTML = `<div class="tf-walk">🦆</div><div class="tf-walk two">🐥</div><div class="tf-boing">${bn ? 'প্যাঁক প্যাঁক!' : 'QUACK!'}</div>`;
      break;
    case 'cat':
      throwSfx.cat();
      L.innerHTML = `<div class="tf-peek">🐱</div><div class="tf-scratch">${svg('<g stroke="#ff7aa8" stroke-width="3" stroke-linecap="round"><path d="M8 6l10 26"/><path d="M18 4l10 26"/><path d="M28 6l8 22"/></g>', '0 0 40 40')}</div><div class="tf-boing">${bn ? 'মিয়াও!' : 'MEOW!'}</div>`;
      break;
    case 'ghost':
      throwSfx.ghost();
      L.innerHTML = `<div class="tf-ghost">👻</div><div class="tf-boing">${bn ? 'বু!' : 'BOO!'}</div>`;
      break;
    case 'glasses':
      throwSfx.glasses();
      L.innerHTML = `<div class="tf-specs">${ART.glasses}</div><div class="tf-shine"></div><div class="tf-boing">${bn ? 'কুল!' : 'COOL!'}</div>`;
      break;
    case 'mustache':
      throwSfx.mustache();
      L.innerHTML = `<div class="tf-stache">${ART.mustache}</div><div class="tf-boing">${bn ? 'হুম!' : 'HMM!'}</div>`;
      break;
    case 'clown':
      throwSfx.clown();
      L.innerHTML = `<div class="tf-nose">${ART.clown}</div><div class="tf-boing">${bn ? 'প্যাঁ প্যাঁ!' : 'HONK!'}</div>`;
      break;
    case 'tickle':
      throwSfx.tickle();
      L.innerHTML = `<div class="tf-tickle">${ART.tickle}</div>` + [0, 1, 2].map(i => `<b class="tf-ha" style="--i:${i}">${bn ? ['হি', 'হি', 'হি'][i] : ['HEE', 'HEE', 'HEE'][i]}</b>`).join('');
      break;
    case 'disco':
      throwSfx.disco();
      L.innerHTML = `<div class="tf-ball">🪩</div><div class="tf-lights"></div><div class="tf-boing">${bn ? 'নাচো!' : 'DANCE!'}</div>`;
      for (let k = 0; k < 3; k++) setTimeout(() => bits(L, 6, 'tf-confetti', { spread: 50, up: 40, fall: 50, dur: 900 }), k * 700);
      break;
    // ---------------- v42: the festival pack
    case 'firework':
      throwSfx.firework();
      L.innerHTML = `<div class="tf-glow"></div>` + [0, 1, 2, 3].map(k => `<i class="tf-burst" style="--k:${k};--x:${Math.round(rnd(-40, 40))}px;--y:${Math.round(rnd(-50, 10))}px"></i>`).join('') + `<div class="tf-boing">${bn ? 'বাহ!' : 'WOW!'}</div>`;
      for (let k = 0; k < 3; k++) setTimeout(() => bits(L, 7, 'tf-spark', { spread: 56, up: 60, fall: 30, dur: 900, html: '✦' }), 200 + k * 600);
      break;
    case 'trophy':
      throwSfx.trophy();
      L.innerHTML = `<div class="tf-glow gold"></div><div class="tf-trophy">${ART.trophy}</div><div class="tf-boing">${bn ? 'সেরা!' : 'CHAMP!'}</div>`;
      setTimeout(() => bits(L, 12, 'tf-confetti', { spread: 70, up: 70, fall: 60, dur: 1500 }), 700);
      break;
    case 'rainbow':
      throwSfx.rainbow();
      L.innerHTML = `<div class="tf-rainbow">${svg('<path d="M6 46a44 44 0 0 1 88 0" stroke="#ff4d5e"/><path d="M14 46a36 36 0 0 1 72 0" stroke="#ffb03d"/><path d="M22 46a28 28 0 0 1 56 0" stroke="#ffe14d"/><path d="M30 46a20 20 0 0 1 40 0" stroke="#3fd16b"/><path d="M38 46a12 12 0 0 1 24 0" stroke="#4f8cff"/>', '0 0 100 50')}</div><div class="tf-boing">${bn ? 'অসাধারণ!' : 'AMAZING!'}</div>`;
      setTimeout(() => bits(L, 8, 'tf-spark', { spread: 60, up: 30, fall: 20, dur: 1100, html: '✦' }), 900);
      break;
    case 'giftbox':
      throwSfx.giftbox();
      L.innerHTML = `<div class="tf-gift">${ART.giftbox}</div><div class="tf-boing">${bn ? 'উপহার!' : 'A GIFT!'}</div>`;
      setTimeout(() => { bits(L, 14, 'tf-confetti', { spread: 70, up: 80, fall: 60, dur: 1500 }); bits(L, 5, 'tf-heart', { spread: 40, up: 70, fall: -20, dur: 1600, html: '💖' }); }, 650);
      break;
    // ---------------- v39
    case 'cake':
      throwSfx.cake();
      L.innerHTML = `<div class="tf-splat cream">${SPLAT('#fff7ee', '<path d="M30 40c6 4 10-2 16 2s10-3 16 1 8-2 10 0" stroke="#ffc6dc" stroke-width="5" fill="none" stroke-linecap="round"/>')}</div><div class="tf-cherry">${svg('<circle cx="10" cy="13" r="6" fill="#e3263c"/><path d="M10 8c1-4 4-6 7-6" stroke="#3aa64a" stroke-width="1.8" fill="none"/><circle cx="8" cy="11" r="1.6" fill="#fff" opacity=".7"/>', '0 0 20 20')}</div><div class="tf-boing">${bn ? 'ঠপ!' : 'SPLAT!'}</div>`;
      bits(L, 6, 'tf-crumb', { spread: 50, up: 30, fall: 60, dur: 800 });
      break;
    case 'balloon':
      throwSfx.balloon();
      L.innerHTML = `<div class="tf-splat water">${SPLAT('#7cc4ff99', '<ellipse cx="44" cy="44" rx="10" ry="6" fill="#fff" opacity=".5"/>')}</div><div class="tf-drip blue d1"></div><div class="tf-drip blue d2"></div>`;
      bits(L, 10, 'tf-drop', { spread: 60, up: 40, fall: 70, dur: 900 });
      setTimeout(() => bits(L, 6, 'tf-drop', { spread: 30, up: 6, fall: 60, dur: 900 }), 700);
      break;
    case 'snow':
      throwSfx.snow();
      L.innerHTML = `<div class="tf-frost"></div><div class="tf-ice">${svg('<g stroke="#e9f6ff" stroke-width="2.4" stroke-linecap="round"><path d="M20 4v32M6 12l28 16M6 28l28-16"/><path d="M16 7l4 3 4-3M16 33l4-3 4 3"/></g>', '0 0 40 40')}</div><div class="tf-boing ice">${bn ? 'ঠান্ডা!' : 'BRRR!'}</div>`;
      bits(L, 8, 'tf-flake', { spread: 50, up: 30, fall: 50, dur: 1100, html: '❄' });
      break;
    case 'banana':
      throwSfx.banana();
      L.innerHTML = `<div class="tf-peel">${ART.banana}</div><div class="tf-boing">${bn ? 'ওপস!' : 'OOPS!'}</div><div class="tf-stars">${[0, 1, 2].map(i => `<i style="--i:${i}">${svg('<path d="M10 1l2.6 6 6.4.6-4.9 4.2 1.5 6.3L10 14.8 4.4 18.1l1.5-6.3L1 7.6l6.4-.6z" fill="#ffd23d" stroke="#e08a00" stroke-width="1"/>', '0 0 20 20')}</i>`).join('')}</div>`;
      break;
    case 'pillow':
      throwSfx.pillow();
      L.innerHTML = `<div class="tf-pillow">${ART.pillow}</div><div class="tf-boing">${bn ? 'ধপ!' : 'FLUMP!'}</div>`;
      bits(L, 12, 'tf-feather', { spread: 60, up: 50, fall: 80, dur: 2200, html: svg('<path d="M2 18C6 10 12 4 18 2c-2 6-8 12-16 16z" fill="#fff" stroke="#d6cbf5" stroke-width="1"/><path d="M2 18L15 5" stroke="#c9bdf0" stroke-width="1"/>', '0 0 20 20') });
      break;
    case 'mosquito':
      throwSfx.buzz();
      L.innerHTML = `<div class="tf-mozzie">${ART.mosquito}</div><div class="tf-bite"></div>`;
      setTimeout(() => {
        throwSfx.smack();
        L.insertAdjacentHTML('beforeend', `<div class="tf-hand">✋</div><div class="tf-boing">${bn ? 'ঠাস!' : 'SLAP!'}</div>`);
      }, 1500);
      break;
    case 'rose':
      throwSfx.rose();
      L.innerHTML = `<div class="tf-glow"></div><div class="tf-rose">${ART.rose}</div>`;
      bits(L, 10, 'tf-petal', { spread: 60, up: 60, fall: 40, dur: 2000, html: svg('<path d="M10 2c6 3 8 9 4 15-6-1-10-6-10-11 2-2 4-3 6-4z" fill="#ff5a7a"/>', '0 0 20 20') });
      break;
    case 'party':
      throwSfx.party();
      L.innerHTML = `<div class="tf-boing">${bn ? 'হুররে!' : 'HOORAY!'}</div>`;
      bits(L, 18, 'tf-confetti', { spread: 80, up: 80, fall: 70, dur: 1600 });
      break;
    case 'clap':
      throwSfx.clap();
      L.innerHTML = `<div class="tf-face2 big">👏</div><div class="tf-boing">${bn ? 'শাবাশ!' : 'BRAVO!'}</div>`;
      for (let k = 0; k < 3; k++) setTimeout(() => bits(L, 5, 'tf-spark', { spread: 46, up: 46, fall: -10, dur: 700, html: '✦' }), k * 400);
      break;
    case 'crown':
      throwSfx.crown();
      L.innerHTML = `<div class="tf-crown">${ART.crown}</div><div class="tf-boing">${bn ? 'রাজা!' : 'KING!'}</div><div class="tf-glow gold"></div>`;
      setTimeout(() => bits(L, 10, 'tf-spark', { spread: 50, up: 50, fall: -10, dur: 900, html: '✦' }), 600);
      break;
    case 'sleepy':
      throwSfx.sleepy();
      L.innerHTML = `<div class="tf-face2">😴</div>` + [0, 1, 2].map(i => `<b class="tf-z" style="--i:${i}">Z</b>`).join('') + `<div class="tf-boing slow">${bn ? 'জলদি!' : 'HURRY!'}</div>`;
      break;
    case 'chili':
      throwSfx.chili();
      L.innerHTML = `<div class="tf-chili">${ART.chili}</div><div class="tf-boing hot">${bn ? 'ঝাল!' : 'SPICY!'}</div><div class="tf-steam l"></div><div class="tf-steam r"></div>`;
      setTimeout(() => bits(L, 8, 'tf-fire', { spread: 30, up: 60, fall: -40, dur: 800 }), 300);
      break;
  }
  const ms = reduced() ? 1400 : LAST[item] || 2600;
  setTimeout(() => { toEl.classList.remove(cls); L.classList.add('tf-out'); setTimeout(() => L.remove(), 400); }, ms);
}

export async function playThrow(fromEl, toEl, item) {
  if (!toEl || !document.body.contains(toEl)) return;
  if (fromEl && fromEl !== toEl && document.body.contains(fromEl)) await fly(fromEl, toEl, item);
  impact(toEl, item);
}
