// v42: the dress-up room (সাজঘর). Dice skins, token badges, profile frames and a throw pack.
// They only change how things look; the game is the same for everyone. Prices and who owns
// what live on the server (cosmetics, inventory); this file only knows how each one looks.

const ok = id => typeof id === 'string' && /^[a-z0-9_]{2,24}$/.test(id);

// the badge drawn on a token's head (board units: the head is about 0.48 across)
const EMBLEM = {
  tok_star: '<path d="M0 -0.43 L0.044 -0.32 L0.16 -0.32 L0.068 -0.25 L0.1 -0.14 L0 -0.2 L-0.1 -0.14 L-0.068 -0.25 L-0.16 -0.32 L-0.044 -0.32 Z" fill="#fff" stroke="#0005" stroke-width="0.02"/>',
  tok_heart: '<path d="M0 -0.15 C-0.2 -0.26 -0.18 -0.42 -0.08 -0.42 C-0.03 -0.42 0 -0.38 0 -0.35 C0 -0.38 0.03 -0.42 0.08 -0.42 C0.18 -0.42 0.2 -0.26 0 -0.15 Z" fill="#ff4d7d" stroke="#fff" stroke-width="0.03"/>',
  tok_flower: [0, 72, 144, 216, 288].map(a => `<circle cx="${(0.085 * Math.sin(a * Math.PI / 180)).toFixed(3)}" cy="${(-0.29 - 0.085 * Math.cos(a * Math.PI / 180)).toFixed(3)}" r="0.06" fill="#fff"/>`).join('') + '<circle cx="0" cy="-0.29" r="0.05" fill="#ffd23d"/>',
  tok_moon: '<path d="M0.06 -0.43 A0.14 0.14 0 1 0 0.12 -0.18 A0.11 0.11 0 1 1 0.06 -0.43 Z" fill="#fff6c2" stroke="#0004" stroke-width="0.02"/><circle cx="0.1" cy="-0.36" r="0.02" fill="#fff"/>',
  tok_bolt: '<path d="M0.04 -0.45 L-0.1 -0.27 L-0.01 -0.27 L-0.05 -0.13 L0.11 -0.32 L0.02 -0.32 Z" fill="#ffe14d" stroke="#7a5a00" stroke-width="0.02" stroke-linejoin="round"/>',
  tok_crown: '<path d="M-0.17 -0.5 L-0.17 -0.62 L-0.09 -0.55 L0 -0.67 L0.09 -0.55 L0.17 -0.62 L0.17 -0.5 Z" fill="#ffd23d" stroke="#a87400" stroke-width="0.025" stroke-linejoin="round"/><circle cx="0" cy="-0.67" r="0.03" fill="#ff4d7d"/><circle cx="0" cy="-0.29" r="0.07" fill="#fff9"/>',
};

// what each one looks like in the shop
const DIE = c => `<span class="cz-die sk-${c}"><i></i><i></i><i></i><i></i><i></i></span>`;
const PAWN = e => `<svg class="cz-pawn" viewBox="-0.5 -0.75 1 1.15"><path d="M-0.34 0.26 Q-0.36 -0.02 -0.17 -0.12 A0.24 0.24 0 1 1 0.17 -0.12 Q0.36 -0.02 0.34 0.26 Q0 0.4 -0.34 0.26 Z" fill="url(#cz-tok)" stroke="#5b2ad6" stroke-width="0.04"/>${EMBLEM[e] || ''}</svg>`;

export const KIND_TABS = [['dice', '🎲', 'ছক্কা'], ['token', '♟️', 'ঘুটি'], ['frame', '🖼️', 'ফ্রেম'], ['throws', '🎉', 'প্যাক']];

export function preview(item, avatar = '🙂') {
  if (!ok(item)) return '';
  if (item.startsWith('dice_')) return DIE(item);
  if (item.startsWith('tok_')) return PAWN(item);
  if (item.startsWith('fr_')) return `<span class="cz-fr" data-fr="${item}">${avatar}</span>`;
  if (item === 'pack_fest') return '<span class="cz-pack">🎆🏆<br>🌈🎁</span>';
  return '❓';
}
export const emblem = id => EMBLEM[id] || '';
export const diceSkin = id => ok(id) && id.startsWith('dice_') ? id : '';
export const frameOf = id => ok(id) && id.startsWith('fr_') ? id : '';

// set (or clear) a frame on any avatar element
export function setFrame(el, id) {
  if (!el) return;
  const f = frameOf(id);
  if (f) el.dataset.fr = f; else delete el.dataset.fr;
}
// set (or clear) a dice skin on a dice button
export function setDice(el, id) {
  if (!el) return;
  el.classList.remove(...[...el.classList].filter(c => c.startsWith('sk-')));
  const d = diceSkin(id);
  if (d) el.classList.add('sk-' + d);
}

// the throws that come with a pack: [id, label]
export const PACK_THROWS = { pack_fest: [['firework', 'আতশবাজি'], ['trophy', 'ট্রফি'], ['rainbow', 'রংধনু'], ['giftbox', 'উপহার']] };

// clean up what another player says they wear (only known shapes, nothing else)
export function cleanSkins(sk) {
  if (!sk || typeof sk !== 'object') return null;
  const o = {};
  if (diceSkin(sk.d)) o.d = sk.d;
  if (ok(sk.t) && EMBLEM[sk.t]) o.t = sk.t;
  if (frameOf(sk.f)) o.f = sk.f;
  return Object.keys(o).length ? o : null;
}
