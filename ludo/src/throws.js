// v33: funny things players throw at each other's picture during a game.
// An item flies from the sender's picture to the target's, then the target's
// picture plays a short cartoon for a few seconds. Everyone in the room sees it.
import { throwSfx } from './sound.js?v=33';

const svg = (inner, vb = '0 0 40 40') => `<svg viewBox="${vb}" aria-hidden="true">${inner}</svg>`;

// the projectiles (original drawings)
const ART = {
  egg: svg('<ellipse cx="20" cy="22" rx="12" ry="15" fill="#efe6c6" stroke="#a8975f" stroke-width="1.6"/><path d="M13 12c3-3 9-4 13 0" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round" opacity=".7"/><circle cx="15" cy="20" r="2.4" fill="#93a94a"/><circle cx="24" cy="27" r="3" fill="#93a94a"/><circle cx="24" cy="15" r="1.5" fill="#93a94a"/><circle cx="16" cy="30" r="1.3" fill="#93a94a"/>'),
  bomb: svg('<circle cx="18" cy="24" r="12.5" fill="#2b2b3a"/><circle cx="13.5" cy="19.5" r="3.4" fill="#fff" opacity=".35"/><rect x="21" y="9" width="7" height="6" rx="1.5" transform="rotate(35 24 12)" fill="#585870"/><path d="M27 9c3-4 6-4 8-2" stroke="#c9a46b" stroke-width="2" fill="none" stroke-linecap="round"/><g class="spark"><circle cx="35.5" cy="6.5" r="3" fill="#ffd23d"/><circle cx="35.5" cy="6.5" r="1.4" fill="#fff"/></g>'),
  tomato: svg('<circle cx="20" cy="23" r="13" fill="#ef3b36"/><ellipse cx="14" cy="18" rx="4" ry="2.6" fill="#fff" opacity=".35" transform="rotate(-30 14 18)"/><path d="M20 11l3-4 1 5 5-1-4 4 4 2-6 0-3 4-1-5-5 1 3-4-4-2 5-1z" fill="#3aa64a"/>'),
  slipper: svg('<path d="M14 4c7 0 11 5 11 13 0 6-1 11-2 15-1 3-4 5-7 5s-6-2-6-6c0-5-2-9-2-15C8 9 10 4 14 4z" fill="#3e7bff" stroke="#1f4fc2" stroke-width="1.5"/><path d="M10 15c3 1 6 1 9-1 2 2 4 3 6 3" stroke="#ffc83d" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="17" cy="15" r="1.8" fill="#e08a00"/>'),
};
const FACE = { cry: '😭', angry: '😡', kiss: '💋', laugh: '😂' };
export const THROW_LIST = [
  ['egg', 'পচা ডিম'], ['bomb', 'বোমা'], ['tomato', 'টমেটো'], ['slipper', 'স্যান্ডেল'],
  ['cry', 'কান্না'], ['angry', 'রাগ'], ['kiss', 'চুমু'], ['laugh', 'হাসি'],
];
export function throwIcon(item) { return ART[item] || `<span class="tf-face">${FACE[item] || '❓'}</span>`; }

// how long the cartoon on the target's picture lasts (ms)
const LAST = { egg: 3000, bomb: 3600, tomato: 2600, slipper: 2800, cry: 3000, angry: 2600, kiss: 2600, laugh: 2600 };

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
  const spin = FACE[item] ? 0 : (x1 > x0 ? 1 : -1) * (item === 'slipper' ? 900 : 540);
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
  const bn = document.documentElement.lang !== 'en';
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
  }
  const ms = reduced() ? 1400 : LAST[item] || 2600;
  setTimeout(() => { toEl.classList.remove(cls); L.classList.add('tf-out'); setTimeout(() => L.remove(), 400); }, ms);
}

export async function playThrow(fromEl, toEl, item) {
  if (!toEl || !document.body.contains(toEl)) return;
  if (fromEl && fromEl !== toEl && document.body.contains(fromEl)) await fly(fromEl, toEl, item);
  impact(toEl, item);
}
