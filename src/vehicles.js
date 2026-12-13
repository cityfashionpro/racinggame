// Detailed models of the vehicles on Dhaka's roads, each checked by eye
// against openly licensed photos on Wikimedia Commons (see README):
// cycle rickshaw, CNG auto-rickshaw, local bus, painted truck, car and
// microbus, motorbike. Drivers, pullers and passengers sit in them.
//
// Every vehicle is two meshes: one merged geometry with vertex colours for
// the solid parts, and one merged geometry of painted decals (hood art,
// Bangla lettering, number plates, the CNG's metal cage) that samples one
// shared canvas atlas. Geometry is built once per variant and shared, so a
// street full of traffic stays cheap on phones.
//
// Model space: the front points to -z, +x is the vehicle's LEFT side (the
// kerb side, where bus doors are), y is up from the road.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';

export const BN_FONT = `'Noto Sans Bengali','Nirmala UI','Vrinda','Shonar Bangla','Kohinoor Bangla','Bangla Sangam MN',sans-serif`;

// The game ships its own Bangla font (Noto Sans Bengali, SIL Open Font
// License) so painted lettering looks the same on every phone and PC. Wait
// for it briefly before drawing textures; carry on with system fonts if slow.
export async function loadBanglaFont(url = 'fonts/NotoSansBengali-Bold.ttf') {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined' || !document.fonts) return false;
  try {
    const face = new FontFace('Noto Sans Bengali', `url(${url})`, { weight: 'bold' });
    const ok = await Promise.race([face.load().then(() => true), new Promise((r) => setTimeout(() => r(false), 3000))]);
    if (ok) document.fonts.add(face);
    return ok;
  } catch (e) { return false; }
}

// ---------------------------------------------------------------- atlas --
function seeded(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

const css = (c) => '#' + new THREE.Color(c).getHexString();

function fitText(g, text, maxW, size, weight = 'bold') {
  let sz = size;
  g.font = `${weight} ${sz}px ${BN_FONT}`;
  while (g.measureText(text).width > maxW && sz > 8) { sz -= 1; g.font = `${weight} ${sz}px ${BN_FONT}`; }
  return sz;
}

function flower(g, x, y, r, petal, centre) {
  g.fillStyle = petal;
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.beginPath(); g.ellipse(x + Math.cos(a) * r * 0.6, y + Math.sin(a) * r * 0.6, r * 0.5, r * 0.3, a, 0, Math.PI * 2); g.fill();
  }
  g.fillStyle = centre; g.beginPath(); g.arc(x, y, r * 0.32, 0, Math.PI * 2); g.fill();
}

function grime(g, w, h, rnd, amount = 1) {
  // soot and dust that collects low down and in streaks
  const grd = g.createLinearGradient(0, 0, 0, h);
  grd.addColorStop(0, 'rgba(60,50,35,0)'); grd.addColorStop(1, `rgba(60,50,35,${0.35 * amount})`);
  g.fillStyle = grd; g.fillRect(0, 0, w, h);
  for (let i = 0; i < 40 * amount; i++) {
    g.fillStyle = `rgba(40,35,25,${0.05 + rnd() * 0.12})`;
    const x = rnd() * w, y = rnd() * h;
    g.fillRect(x, y, 1 + rnd() * 3, 4 + rnd() * h * 0.3);
  }
  for (let i = 0; i < 25 * amount; i++) {
    // scratches and chipped paint
    g.strokeStyle = `rgba(${rnd() < 0.5 ? '240,235,220' : '30,25,20'},${0.15 + rnd() * 0.3})`;
    g.lineWidth = 0.6 + rnd();
    const x = rnd() * w, y = rnd() * h;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + (rnd() - 0.5) * 30, y + (rnd() - 0.5) * 6); g.stroke();
  }
}

const RICK_HOODS = [0x1b2f7a, 0xb3122e, 0x111111, 0x0f6b3a, 0x6a1b9a, 0x0b4f8a];
const RICK_SEATS = [0x1e88e5, 0xe53935, 0x43a047, 0xfdd835, 0xd81b60, 0x00acc1];
const BUS_LIVERY = [
  { body: 0x93c13f, a: 0xd7263d, b: 0x1b3a8c, name: 'নদীমাতৃক পরিবহন লিঃ', route: 'সদরঘাট - কেরানীগঞ্জ - মাওয়া' },
  { body: 0xc8352b, a: 0xf2c14e, b: 0xffffff, name: 'বুড়িগঙ্গা পরিবহন', route: 'গুলিস্তান - বাবুবাজার - জিঞ্জিরা' },
  { body: 0x2356a6, a: 0xffffff, b: 0xe23b2e, name: 'সোনার তরী পরিবহন', route: 'যাত্রাবাড়ী - বাবুবাজার - আটি' },
  { body: 0xe7e3d6, a: 0x1f5fa8, b: 0xe0402a, name: 'দোয়েল পরিবহন লিঃ', route: 'মতিঝিল - কেরানীগঞ্জ - মাওয়া' },
  { body: 0xe39a2d, a: 0x2a2a2a, b: 0x0f7a45, name: 'ঢাকা মাওয়া এক্সপ্রেস', route: 'সায়েদাবাদ - মাওয়া ঘাট' },
];
const TRUCK_CAB = [0xe8a020, 0xc62828, 0x2e7d32, 0x1f5fa8, 0xe8a020, 0xd84315];
const TRUCK_WORDS = ['মায়ের দোয়া', 'আল্লাহ ভরসা', 'বাবা মায়ের দোয়া'];

const SLOTS = [];
function slot(name, w, h, draw) { SLOTS.push({ name, w, h, draw }); }

// rickshaw back plate: painted scene in a bright border, like the hand-painted
// rickshaw art of Dhaka (a UNESCO-listed craft)
for (let v = 0; v < 3; v++) slot('rickBack' + v, 256, 160, (g, w, h) => {
  const rnd = seeded(11 + v * 7);
  const bg = ['#f7d14a', '#e9425b', '#2aa1d8'][v];
  g.fillStyle = bg; g.fillRect(0, 0, w, h);
  // border of little triangles
  for (let i = 0; i < w; i += 16) {
    g.fillStyle = i % 32 ? '#ffffff' : '#1a237e';
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 8, 12); g.lineTo(i + 16, 0); g.fill();
    g.beginPath(); g.moveTo(i, h); g.lineTo(i + 8, h - 12); g.lineTo(i + 16, h); g.fill();
  }
  // the painted picture
  const x0 = 24, y0 = 18, pw = w - 48, ph = h - 36;
  const sky = g.createLinearGradient(0, y0, 0, y0 + ph);
  sky.addColorStop(0, ['#ff9e3d', '#5ec8f2', '#ffd27a'][v]); sky.addColorStop(1, ['#ffe4a8', '#d8f3ff', '#ff8a65'][v]);
  g.fillStyle = sky; g.fillRect(x0, y0, pw, ph);
  g.fillStyle = '#2e7d32'; g.fillRect(x0, y0 + ph * 0.72, pw, ph * 0.28);
  g.fillStyle = '#4fc3f7'; g.fillRect(x0, y0 + ph * 0.8, pw, ph * 0.1);
  if (v === 0) {
    // a white domed building at sunset
    g.fillStyle = '#fffdf5';
    g.fillRect(x0 + pw * 0.3, y0 + ph * 0.45, pw * 0.4, ph * 0.3);
    g.beginPath(); g.arc(x0 + pw * 0.5, y0 + ph * 0.45, pw * 0.13, Math.PI, 0); g.fill();
    for (const k of [0.22, 0.78]) g.fillRect(x0 + pw * k - 3, y0 + ph * 0.25, 6, ph * 0.5);
    g.fillStyle = '#ff6f00'; g.beginPath(); g.arc(x0 + pw * 0.85, y0 + ph * 0.22, 9, 0, Math.PI * 2); g.fill();
  } else if (v === 1) {
    // a peacock
    g.fillStyle = '#1565c0'; g.beginPath(); g.ellipse(x0 + pw * 0.5, y0 + ph * 0.55, 18, 26, 0, 0, Math.PI * 2); g.fill();
    for (let i = 0; i < 9; i++) {
      const a = Math.PI + (i / 8) * Math.PI;
      const ex = x0 + pw * 0.5 + Math.cos(a) * 55, ey = y0 + ph * 0.6 + Math.sin(a) * 45;
      g.strokeStyle = '#2e7d32'; g.lineWidth = 3; g.beginPath(); g.moveTo(x0 + pw * 0.5, y0 + ph * 0.6); g.lineTo(ex, ey); g.stroke();
      g.fillStyle = '#00897b'; g.beginPath(); g.arc(ex, ey, 7, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#ffd600'; g.beginPath(); g.arc(ex, ey, 3.5, 0, Math.PI * 2); g.fill();
    }
    g.fillStyle = '#0d47a1'; g.beginPath(); g.arc(x0 + pw * 0.5, y0 + ph * 0.3, 7, 0, Math.PI * 2); g.fill();
  } else {
    // a country boat on the river
    g.fillStyle = '#5d4037';
    g.beginPath(); g.moveTo(x0 + pw * 0.2, y0 + ph * 0.78); g.quadraticCurveTo(x0 + pw * 0.5, y0 + ph * 0.95, x0 + pw * 0.8, y0 + ph * 0.78); g.fill();
    g.fillStyle = '#fff3e0'; g.beginPath(); g.moveTo(x0 + pw * 0.5, y0 + ph * 0.2); g.lineTo(x0 + pw * 0.5, y0 + ph * 0.75); g.lineTo(x0 + pw * 0.72, y0 + ph * 0.7); g.fill();
    g.fillStyle = '#c62828'; g.beginPath(); g.arc(x0 + pw * 0.2, y0 + ph * 0.25, 10, 0, Math.PI * 2); g.fill();
  }
  for (let i = 0; i < 4; i++) flower(g, x0 + 6 + rnd() * pw, y0 + ph * (0.85 + rnd() * 0.1), 6, '#ff4081', '#ffeb3b');
  g.strokeStyle = '#1a237e'; g.lineWidth = 4; g.strokeRect(x0, y0, pw, ph);
});

// rickshaw hood side fans: dark vinyl with bright appliqué stars and flowers
for (let v = 0; v < RICK_HOODS.length; v++) slot('rickHood' + v, 128, 128, (g, w, h) => {
  const rnd = seeded(31 + v);
  g.fillStyle = css(RICK_HOODS[v]); g.fillRect(0, 0, w, h);
  const cols = ['#ffeb3b', '#ff4081', '#00e5ff', '#76ff03', '#ffffff', '#ff9100'];
  // rings of appliqué around the fan's pivot (the canvas centre)
  for (let r = 0; r < 3; r++) {
    const R = 56 - r * 16, n = 16 - r * 4;
    g.strokeStyle = cols[(r + v + 2) % cols.length]; g.lineWidth = 2;
    g.beginPath(); g.arc(w / 2, h / 2, R + 8, 0, Math.PI * 2); g.stroke();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      flower(g, w / 2 + Math.cos(a) * R, h / 2 + Math.sin(a) * R, 7 - r, cols[(i + r + v) % cols.length], '#ffffff');
    }
  }
  g.fillStyle = cols[v % cols.length]; g.beginPath(); g.arc(w / 2, h / 2, 9, 0, Math.PI * 2); g.fill();
  for (let i = 0; i < 30; i++) { g.fillStyle = 'rgba(255,255,255,0.7)'; g.fillRect(rnd() * w, rnd() * h, 1.5, 1.5); }
});

// CNG side cage: green steel mesh (transparent between the bars)
slot('cngCage', 256, 160, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.strokeStyle = '#1f7a3a'; g.lineWidth = 3;
  for (let x = -h; x < w; x += 14) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x + h, h); g.stroke(); g.beginPath(); g.moveTo(x + h, 0); g.lineTo(x, h); g.stroke(); }
  g.lineWidth = 9; g.strokeStyle = '#1a6e33';
  g.strokeRect(4, 4, w - 8, h - 8);
  g.beginPath(); g.moveTo(w * 0.42, 0); g.lineTo(w * 0.42, h); g.stroke(); // door split
  g.fillStyle = '#c9ccc4'; g.fillRect(w * 0.42 - 16, h * 0.5 - 4, 12, 8); // latch
});
slot('cngSide', 256, 48, (g, w, h) => {
  g.fillStyle = '#20893f'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#f4f4ee'; g.fillRect(0, h * 0.62, w, h * 0.22);
  g.fillStyle = '#ffe14d'; fitText(g, 'ভাড়ায় চালিত', w * 0.5, 22); g.textBaseline = 'middle';
  g.fillText('ভাড়ায় চালিত', w * 0.43, h * 0.32);
  grime(g, w, h, seeded(5), 0.6);
});
slot('cngBack', 128, 96, (g, w, h) => {
  g.fillStyle = '#20893f'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#111'; g.fillRect(w * 0.15, h * 0.08, w * 0.7, h * 0.42); // rear opening
  g.fillStyle = '#d32f2f'; g.fillRect(6, h * 0.62, 16, 12); g.fillRect(w - 22, h * 0.62, 16, 12);
  g.fillStyle = '#ffb300'; g.fillRect(6, h * 0.62 + 13, 16, 6); g.fillRect(w - 22, h * 0.62 + 13, 16, 6);
  g.fillStyle = '#f4f4ee'; g.fillRect(0, h * 0.56, w, 4);
  grime(g, w, h, seeded(6), 0.8);
});

// Bangladeshi number plates: white, black border, city and class over the number
for (const [k, cls] of [['plateCar', 'গ'], ['plateCng', 'থ'], ['plateBus', 'ব'], ['plateTruck', 'ট']]) slot(k, 128, 48, (g, w, h) => {
  g.fillStyle = '#f7f7f2'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#111'; g.lineWidth = 3; g.strokeRect(2, 2, w - 4, h - 4);
  g.fillStyle = '#111'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fitText(g, 'ঢাকা মেট্রো-' + cls, w - 12, 16); g.fillText('ঢাকা মেট্রো-' + cls, w / 2, h * 0.3);
  fitText(g, '১১-২৩৪৫', w - 12, 19); g.fillText(['১১-২৩৪৫', '১৪-৬০৯২', '৫১-০৭৩৮', '২৪-১১৫৬'][cls.charCodeAt(0) % 4], w / 2, h * 0.72);
});

// local bus: painted lower body with the company name in coloured boxes,
// stripes, dents, scratches and soot (after the photo of a Dhaka bus)
BUS_LIVERY.forEach((L, v) => slot('busSide' + v, 512, 96, (g, w, h) => {
  const rnd = seeded(41 + v);
  g.fillStyle = css(L.body); g.fillRect(0, 0, w, h);
  g.fillStyle = css(L.a); g.fillRect(0, h * 0.74, w, h * 0.09);
  g.fillStyle = css(L.b); g.fillRect(0, h * 0.86, w, h * 0.05);
  // name: first word in boxes, the rest in plain lettering
  const words = L.name.split(' ');
  const first = Array.from(words[0]);
  let x = 30;
  const boxCols = [L.a, L.b, 0x2a2a2a];
  const clusters = [];
  // group a base letter with the vowel signs that follow it
  for (const ch of first) {
    if (clusters.length && /[া-্ৗঁ-ঃ়]/.test(ch)) clusters[clusters.length - 1] += ch;
    else clusters.push(ch);
  }
  const bw = Math.min(38, (w * 0.45) / clusters.length);
  clusters.forEach((c, i) => {
    g.fillStyle = css(boxCols[i % 3]); g.fillRect(x, h * 0.12, bw - 3, h * 0.5);
    g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    fitText(g, c, bw - 6, 30); g.fillText(c, x + bw / 2 - 1.5, h * 0.38);
    x += bw;
  });
  g.textAlign = 'left'; g.fillStyle = v === 3 ? '#1b3a8c' : '#ffffff';
  fitText(g, words.slice(1).join(' '), w - x - 150, 30); g.fillText(words.slice(1).join(' '), x + 10, h * 0.38);
  // tricolour flash near the rear like the photo
  const fx = w - 120;
  [L.b, 0xffffff, L.a].forEach((c, i) => { g.fillStyle = css(c); g.beginPath(); g.moveTo(fx + i * 26, h * 0.68); g.lineTo(fx + 18 + i * 26, h * 0.1); g.lineTo(fx + 40 + i * 26, h * 0.1); g.lineTo(fx + 22 + i * 26, h * 0.68); g.fill(); });
  // dents (soft dark blotches) and the grime of a working bus
  for (let i = 0; i < 9; i++) {
    const r = g.createRadialGradient(0, 0, 1, 0, 0, 14 + rnd() * 16);
    r.addColorStop(0, 'rgba(0,0,0,0.22)'); r.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(rnd() * w, rnd() * h); g.scale(1.6, 1); g.fillStyle = r; g.fillRect(-40, -40, 80, 80); g.restore();
  }
  grime(g, w, h, rnd, 1.2);
}));

// window band: dark glass, pale pillars, paper notices, faces of passengers
slot('busWin', 512, 80, (g, w, h) => {
  const rnd = seeded(77);
  g.fillStyle = '#d9d6cc'; g.fillRect(0, 0, w, h);
  const n = 9, pw = w / n;
  for (let i = 0; i < n; i++) {
    const x = i * pw + 5;
    const open = rnd() < 0.5;
    g.fillStyle = open ? '#151a1e' : '#2f4250'; g.fillRect(x, 6, pw - 10, h - 12);
    if (!open) { g.fillStyle = 'rgba(200,220,235,0.25)'; g.fillRect(x + 2, 8, (pw - 14) * 0.45, h - 16); }
    else { g.fillStyle = '#41545f'; g.fillRect(x + (pw - 10) * 0.5, 6, (pw - 10) * 0.5, h - 12); }
    // passengers: heads and shoulders
    const people = rnd() < 0.85 ? 1 + Math.floor(rnd() * 2) : 0;
    for (let k = 0; k < people; k++) {
      const px = x + 10 + k * (pw * 0.4) + rnd() * 6;
      g.fillStyle = ['#e8e4da', '#8fb7d9', '#7a2433', '#3d3a33', '#d9b24a'][Math.floor(rnd() * 5)];
      g.fillRect(px - 4, h * 0.62, 24, h * 0.4);
      g.fillStyle = '#6b4128'; g.beginPath(); g.ellipse(px + 8, h * 0.48, 8, 10, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#161616'; g.beginPath(); g.ellipse(px + 8, h * 0.4, 8.5, 5, 0, Math.PI, 0); g.fill();
    }
    if (rnd() < 0.35) { g.fillStyle = '#f5f5f0'; g.fillRect(x + 8 + rnd() * 10, 10 + rnd() * 6, 14, 10); }
  }
  grime(g, w, h, rnd, 0.5);
});
BUS_LIVERY.forEach((L, v) => slot('busFront' + v, 256, 40, (g, w, h) => {
  g.fillStyle = '#121212'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffb020'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fitText(g, L.route, w - 12, 22); g.fillText(L.route, w / 2, h / 2 + 1);
}));
BUS_LIVERY.forEach((L, v) => slot('busRear' + v, 256, 192, (g, w, h) => {
  const rnd = seeded(91 + v);
  g.fillStyle = css(L.body); g.fillRect(0, 0, w, h);
  g.fillStyle = '#25313a'; g.fillRect(w * 0.08, h * 0.06, w * 0.84, h * 0.34); // rear window
  g.fillStyle = css(L.a); g.fillRect(0, h * 0.55, w, h * 0.06);
  g.fillStyle = '#c62828'; g.fillRect(8, h * 0.66, 26, 20); g.fillRect(w - 34, h * 0.66, 26, 20);
  g.fillStyle = '#ffb300'; g.fillRect(8, h * 0.66 + 22, 26, 10); g.fillRect(w - 34, h * 0.66 + 22, 26, 10);
  g.fillStyle = v === 3 ? '#1b3a8c' : '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fitText(g, 'দূরত্ব বজায় রাখুন', w * 0.62, 22); g.fillText('দূরত্ব বজায় রাখুন', w / 2, h * 0.48);
  grime(g, w, h, rnd, 1.4);
}));

// truck: hand-painted wooden body, flowers, slogans
for (let v = 0; v < 2; v++) slot('truckSide' + v, 512, 128, (g, w, h) => {
  const rnd = seeded(51 + v);
  const plank = v ? ['#2f7d4a', '#2a7043'] : ['#9a6a3c', '#8a5d33'];
  for (let y = 0; y < h; y += 16) { g.fillStyle = plank[(y / 16) % 2]; g.fillRect(0, y, w, 15); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, y + 15, w, 1); }
  for (let x = 0; x < w; x += 64) { g.fillStyle = 'rgba(30,20,10,0.5)'; g.fillRect(x, 0, 5, h); g.fillStyle = '#c9a227'; g.fillRect(x + 1, 8, 3, 3); g.fillRect(x + 1, h - 12, 3, 3); }
  // painted top band and panels
  g.fillStyle = v ? '#f2c14e' : '#1e5fa8'; g.fillRect(0, 0, w, 20);
  for (let x = 6; x < w; x += 22) flower(g, x + 5, 10, 6, v ? '#d81b60' : '#ffeb3b', '#ffffff');
  const panel = (px, pw, col) => { g.fillStyle = col; g.fillRect(px, 30, pw, h - 44); g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(px + 3, 33, pw - 6, h - 50); };
  panel(20, 110, '#c62828');
  for (let i = 0; i < 5; i++) flower(g, 40 + (i % 3) * 32, 55 + Math.floor(i / 3) * 34, 10, ['#ffeb3b', '#ffffff', '#00e5ff'][i % 3], '#ff6f00');
  panel(w - 170, 150, '#ffffff');
  g.fillStyle = '#c62828'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const word = TRUCK_WORDS[v];
  fitText(g, word, 136, 30); g.fillText(word, w - 95, 76);
  grime(g, w, h, rnd, 1.1);
});
slot('truckBack', 256, 128, (g, w, h) => {
  const rnd = seeded(61);
  for (let y = 0; y < h; y += 16) { g.fillStyle = (y / 16) % 2 ? '#8a5d33' : '#9a6a3c'; g.fillRect(0, y, w, 15); }
  g.fillStyle = '#f2c14e'; g.fillRect(14, 14, w - 28, h * 0.55);
  g.strokeStyle = '#c62828'; g.lineWidth = 4; g.strokeRect(18, 18, w - 36, h * 0.55 - 8);
  g.fillStyle = '#c62828'; g.textAlign = 'center'; g.textBaseline = 'middle';
  fitText(g, 'ধীরে চলুন', w - 60, 40); g.fillText('ধীরে চলুন', w / 2, 14 + h * 0.27);
  g.fillStyle = '#ffffff'; fitText(g, 'হর্ন দিন', w * 0.4, 20); g.fillText('হর্ন দিন', w / 2, h * 0.84);
  flower(g, 30, h * 0.84, 9, '#ff4081', '#ffeb3b'); flower(g, w - 30, h * 0.84, 9, '#ff4081', '#ffeb3b');
  grime(g, w, h, rnd, 1.2);
});
for (let v = 0; v < 2; v++) slot('truckCrown' + v, 256, 48, (g, w, h) => {
  g.fillStyle = v ? '#c62828' : '#1e5fa8'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffd600'; g.fillRect(0, 0, w, 5); g.fillRect(0, h - 5, w, 5);
  g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const word = TRUCK_WORDS[v ? 1 : 0];
  fitText(g, word, w * 0.7, 30); g.fillText(word, w / 2, h / 2 + 1);
  flower(g, 20, h / 2, 9, '#ffeb3b', '#ff4081'); flower(g, w - 20, h / 2, 9, '#ffeb3b', '#ff4081');
});

let ATLAS = null;
function atlas() {
  if (ATLAS) return ATLAS;
  const W = 1024;
  // shelf packing, tallest first
  const order = SLOTS.slice().sort((a, b) => b.h - a.h);
  let x = 0, y = 0, rowH = 0;
  for (const s of order) {
    if (x + s.w > W) { x = 0; y += rowH; rowH = 0; }
    s.x = x; s.y = y; x += s.w; rowH = Math.max(rowH, s.h);
  }
  const H = THREE.MathUtils.ceilPowerOfTwo(y + rowH);
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  const map = {};
  for (const s of SLOTS) {
    if (g) { g.save(); g.beginPath(); g.rect(s.x, s.y, s.w, s.h); g.clip(); g.translate(s.x, s.y); s.draw(g, s.w, s.h); g.restore(); }
    const p = 1.5; // keep mipmaps from bleeding into the neighbour
    map[s.name] = { u0: (s.x + p) / W, u1: (s.x + s.w - p) / W, v0: 1 - (s.y + s.h - p) / H, v1: 1 - (s.y + p) / H };
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  ATLAS = { tex, map, canvas: c };
  return ATLAS;
}

// ---------------------------------------------------------- materials --
let MATS = null;
function mats() {
  if (MATS) return MATS;
  MATS = {
    solid: new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }),
    deco: new THREE.MeshLambertMaterial({ map: atlas().tex, alphaTest: 0.5, side: THREE.DoubleSide }),
  };
  return MATS;
}

// ------------------------------------------------------------ builder --
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(1, 1, 1), _p = new THREE.Vector3();
const _c = new THREE.Color();
function xf(x, y, z, rx = 0, ry = 0, rz = 0) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z);
  return _m.compose(_p, _q, _s);
}
const hash3 = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};

class Kit {
  constructor() { this.solid = []; this.deco = []; }

  push(geo, color, m, o = {}) {
    if (geo.index) geo = geo.toNonIndexed();
    if (o.deform) { o.deform(geo.attributes.position); geo.computeVertexNormals(); }
    geo.deleteAttribute('uv');
    geo.applyMatrix4(m);
    const pos = geo.attributes.position, nrm = geo.attributes.normal;
    const col = new Float32Array(pos.count * 3);
    _c.set(color);
    for (let i = 0; i < pos.count; i++) {
      // the underside and the parts close to the road sit in shadow
      let k = nrm.getY(i) < -0.6 ? 0.55 : 1;
      k *= 0.78 + 0.22 * Math.min(1, Math.max(0, pos.getY(i) / 0.9));
      col[i * 3] = _c.r * k; col[i * 3 + 1] = _c.g * k; col[i * 3 + 2] = _c.b * k;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.solid.push(geo);
  }

  // box with optional shaping:
  // taper: { f: [sx, sy], b: [sx, sy] } scales the front (-z) and back (+z)
  //   ends (sy keeps the bottom where it is); topX narrows the top;
  //   topZ: [front, back] slides the top edges along z (windscreen rake)
  box(w, h, l, color, x, y, z, o = {}) {
    const geo = new THREE.BoxGeometry(w, h, l, o.seg?.[0] || 1, o.seg?.[1] || 1, o.seg?.[2] || 1);
    const shaped = o.taper || o.topX || o.topZ || o.dent;
    this.push(geo, color, xf(x, y, z, o.rx, o.ry, o.rz), shaped ? { deform: (P) => {
      for (let i = 0; i < P.count; i++) {
        let px = P.getX(i), py = P.getY(i), pz = P.getZ(i);
        const t = (pz + l / 2) / l;
        if (o.taper) {
          const f = o.taper.f || [1, 1], b = o.taper.b || [1, 1];
          const sx = f[0] + (b[0] - f[0]) * t, sy = f[1] + (b[1] - f[1]) * t;
          px *= sx; py = -h / 2 + (py + h / 2) * sy;
        }
        const up = P.getY(i) > 0;
        if (o.topX && up) px *= o.topX;
        if (o.topZ && up) pz += pz < 0 ? o.topZ[0] : o.topZ[1];
        if (o.dent && Math.abs(Math.abs(P.getX(i)) - w / 2) < 1e-4 && Math.abs(P.getY(i)) < h / 2 - 1e-4 && Math.abs(pz) < l / 2 - 1e-4) {
          px -= Math.sign(px) * o.dent * hash3(P.getX(i), P.getY(i), pz);
        }
        P.setXYZ(i, px, py, pz);
      }
    } } : undefined);
  }

  // cylinder along an axis ('x', 'y' or 'z')
  cyl(rt, rb, len, color, x, y, z, axis = 'y', seg = 10, o = {}) {
    const geo = new THREE.CylinderGeometry(rt, rb, len, seg, 1, !!o.open, o.ts || 0, o.tl || Math.PI * 2);
    if (axis === 'x') geo.rotateZ(Math.PI / 2);
    if (axis === 'z') geo.rotateX(Math.PI / 2);
    this.push(geo, color, xf(x, y, z, o.rx, o.ry, o.rz));
  }

  torus(R, tube, color, x, y, z, o = {}) {
    const geo = new THREE.TorusGeometry(R, tube, 5, o.seg || 16, o.arc || Math.PI * 2);
    if (o.start) geo.rotateZ(o.start);
    if (o.axis === 'x') geo.rotateY(Math.PI / 2);
    if (o.axis === 'y') geo.rotateX(Math.PI / 2);
    this.push(geo, color, xf(x, y, z));
  }

  // road wheel: tyre, hub cap, optional spokes; axle along x
  wheel(r, t, x, y, z, o = {}) {
    this.cyl(r, r, t, o.tyre || 0x1a1a1a, x, y, z, 'x', 14);
    const hub = o.hub ?? 0x9ea3a8;
    const side = Math.sign(x) || 1;
    this.cyl(r * (o.hubR || 0.55), r * (o.hubR || 0.55), 0.02, hub, x + side * (t / 2 + 0.005), y, z, 'x', 12);
    if (o.spokes) {
      for (let i = 0; i < o.spokes; i++) this.box(0.012, r * 1.9, 0.012, 0xb0b4b8, x, y, z, { rx: (i / o.spokes) * Math.PI });
    }
  }

  // a flat painted decal from the atlas: face 'L' (+x), 'R' (-x), 'F' (-z),
  // 'B' (+z) or 'U' (up); centred on (x, y, z)
  decal(name, w, h, x, y, z, face, o = {}) {
    const geo = new THREE.PlaneGeometry(w, h);
    const ry = { L: Math.PI / 2, R: -Math.PI / 2, F: Math.PI, B: 0, U: 0 }[face];
    const rx = face === 'U' ? -Math.PI / 2 : (o.rx || 0);
    this.decalGeo(geo, name, xf(x, y, z, rx, ry, o.rz || 0), o);
  }

  decalGeo(geo, name, m, o = {}) {
    const s = atlas().map[name];
    if (geo.index) geo = geo.toNonIndexed();
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) {
      let u = uv.getX(i), v = uv.getY(i);
      if (o.flipU) u = 1 - u;
      uv.setXY(i, s.u0 + u * (s.u1 - s.u0), s.v0 + v * (s.v1 - s.v0));
    }
    geo.applyMatrix4(m);
    this.deco.push(geo);
  }

  build() {
    const solid = mergeGeometries(this.solid, false);
    const deco = this.deco.length ? mergeGeometries(this.deco, false) : null;
    for (const g of [solid, deco]) if (g) { g.computeBoundingSphere(); g.computeBoundingBox(); }
    return { solid, deco };
  }
}

// ------------------------------------------------------------- people --
const SKIN = [0x8d5a3b, 0x7a4b2e, 0xa06a45, 0x6b4128, 0x94603e];
const SHIRT = [0xe8e6df, 0x8fb7d9, 0x6d8a5a, 0x7a2433, 0x2a3550, 0xd9b24a, 0x8a8a86, 0xf0efe8, 0x4a6b8a];
const LUNGI = [0x2d4a7a, 0x3f6e3a, 0x6b2a2a, 0x4a4a6a, 0x2f5f5f];
const TROUSER = [0x2b2b2e, 0x3d3a33, 0x23324a, 0x5a5248];
const SARI = [0xc2185b, 0xf57c00, 0x7b1fa2, 0x00897b, 0xd81b60, 0x1e88e5];
const HELMET = [0x111111, 0xc62828, 0xf5f5f5, 0x1565c0, 0x2e7d32];

// seated person; (x, y, z) is the hip on the seat; facing -z
function person(k, x, y, z, rnd, o = {}) {
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const skin = pick(SKIN);
  const female = o.female ?? false;
  const top = female ? pick(SARI) : (o.shirt ?? pick(SHIRT));
  const low = female ? top : (o.lungi ? pick(LUNGI) : pick(TROUSER));
  const lean = o.lean || 0;
  // thighs and shins (a sari or lungi hangs as one block)
  k.box(0.36, 0.15, 0.44, low, x, y + 0.07, z - 0.18);
  const footZ = z - 0.42 + (o.footZ || 0), footY = (o.footY ?? y - 0.45);
  const shinH = y - footY;
  if (female || o.lungi) k.box(0.36, shinH, 0.16, low, x, footY + shinH / 2, footZ + 0.02);
  else { k.box(0.13, shinH, 0.13, low, x + 0.1, footY + shinH / 2, footZ); k.box(0.13, shinH, 0.13, low, x - 0.1, footY + shinH / 2, footZ); }
  k.box(0.13, 0.08, 0.22, o.lungi ? skin : 0x2a2522, x + 0.1, footY + 0.04, footZ - 0.06);
  k.box(0.13, 0.08, 0.22, o.lungi ? skin : 0x2a2522, x - 0.1, footY + 0.04, footZ - 0.06);
  // torso, arms, head
  k.box(0.4, 0.5, 0.24, top, x, y + 0.37, z + 0.02, { rx: -lean });
  if (female) k.box(0.42, 0.28, 0.26, top, x + 0.02, y + 0.48, z + 0.03, { rz: 0.25 }); // the sari's end over a shoulder
  const armRx = o.reach ? -1.1 : -0.25;
  for (const s of [-1, 1]) {
    k.box(0.1, 0.4, 0.11, o.shortSleeve === false ? top : skin, x + s * 0.25, y + 0.42, z - (o.reach ? 0.18 : 0.04), { rx: armRx });
    k.box(0.11, 0.17, 0.12, top, x + s * 0.25, y + 0.53, z - (o.reach ? 0.08 : 0.0), { rx: armRx * 0.6 });
  }
  const hy = y + 0.78;
  k.box(0.08, 0.08, 0.08, skin, x, y + 0.65, z - lean * 0.3); // neck
  k.box(0.2, 0.24, 0.22, skin, x, hy, z - lean * 0.4);
  const hat = o.hat || 'hair';
  if (hat === 'helmet') {
    k.box(0.27, 0.22, 0.3, pick(HELMET), x, hy + 0.07, z - lean * 0.4 + 0.01);
    k.box(0.22, 0.08, 0.02, 0x2b3b48, x, hy + 0.0, z - lean * 0.4 - 0.15);
  } else if (hat === 'gamchha') {
    k.box(0.24, 0.1, 0.25, rnd() < 0.5 ? 0xc62828 : 0xe65100, x, hy + 0.14, z - lean * 0.4);
  } else if (hat === 'cap') {
    k.box(0.22, 0.07, 0.24, 0xf2f2ee, x, hy + 0.13, z - lean * 0.4); // white tupi
  } else if (female) {
    k.box(0.24, 0.3, 0.26, top, x, hy + 0.04, z - lean * 0.4 + 0.02); // head covered by the sari
    k.box(0.16, 0.16, 0.01, skin, x, hy - 0.01, z - lean * 0.4 - 0.115);
  } else {
    k.box(0.21, 0.08, 0.23, 0x141414, x, hy + 0.13, z - lean * 0.4 + 0.01);
    k.box(0.21, 0.14, 0.05, 0x141414, x, hy + 0.05, z - lean * 0.4 + 0.1);
  }
}

// standing or walking person on the ground at (x, z), facing -z
const BURQA = 0x1b1b1f;
function standing(k, x, z, rnd, o = {}) {
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const skin = pick(SKIN);
  const kind = o.kind || 'man';
  const h = o.h || (kind === 'child' ? 0.72 : kind === 'woman' || kind === 'burqa' ? 0.94 : 1.0);
  const top = kind === 'burqa' ? BURQA : kind === 'woman' ? pick(SARI) : kind === 'child' ? 0xe8e8e2 : (o.shirt ?? pick(SHIRT));
  const low = kind === 'burqa' ? BURQA : kind === 'woman' ? top : kind === 'child' ? 0x1f3b6b : (o.lungi ? pick(LUNGI) : pick(TROUSER));
  const stride = o.stride || 0;
  if (kind === 'woman' || kind === 'burqa' || o.lungi) {
    // sari, burqa or lungi: one tapering block down to the ankles
    k.box(0.4 * h, 0.82 * h, 0.28 * h, low, x, 0.47 * h, z, { taper: { f: [1, 1], b: [1, 1] }, topX: 0.85 });
  } else {
    for (const sx of [-1, 1]) k.box(0.15 * h, 0.82 * h, 0.15 * h, low, x + sx * 0.1 * h, 0.47 * h, z + sx * stride * h, { rx: -sx * stride * 1.2 });
  }
  for (const sx of [-1, 1]) k.box(0.13 * h, 0.07 * h, 0.24 * h, kind === 'burqa' ? 0x111111 : 0x2a2522, x + sx * 0.1 * h, 0.04 * h, z - 0.04 * h + sx * stride * h * 1.6);
  k.box(0.42 * h, 0.6 * h, 0.24 * h, top, x, 1.17 * h, z);
  if (kind === 'woman') k.box(0.44 * h, 0.32 * h, 0.26 * h, top, x + 0.03 * h, 1.3 * h, z + 0.02, { rz: 0.25 });
  const sleeve = kind === 'burqa' || kind === 'woman' ? top : skin;
  for (const sx of [-1, 1]) {
    k.box(0.1 * h, 0.58 * h, 0.11 * h, sleeve, x + sx * 0.26 * h, 1.12 * h, z - sx * stride * h * 0.8, { rx: sx * stride * 1.4 });
    k.box(0.11 * h, 0.18 * h, 0.12 * h, top, x + sx * 0.26 * h, 1.33 * h, z);
  }
  if (o.carry === 'bag') k.box(0.2 * h, 0.28 * h, 0.12 * h, 0x6d4c41, x + 0.33 * h, 0.82 * h, z);
  if (o.carry === 'head') k.box(0.5, 0.22, 0.4, pick([0xd8cba6, 0x8d6e63, 0x5d8aa8]), x, 1.95 * h, z); // load on the head
  if (o.carry === 'umbrella') { k.box(0.02, 0.6, 0.02, 0x222222, x + 0.2, 1.6 * h, z - 0.1); k.cyl(0.02, 0.5, 0.2, 0x1a1a1a, x + 0.2, 1.98 * h, z - 0.1, 'y', 10); }
  k.box(0.09 * h, 0.09 * h, 0.09 * h, skin, x, 1.51 * h, z);
  const hy = 1.67 * h;
  if (kind === 'burqa' || kind === 'woman') {
    k.box(0.25 * h, 0.3 * h, 0.27 * h, top, x, hy + 0.02, z + 0.01);
    k.box(0.17 * h, kind === 'burqa' ? 0.07 * h : 0.17 * h, 0.01, skin, x, hy + (kind === 'burqa' ? 0.03 : 0), z - 0.13 * h);
  } else {
    k.box(0.21 * h, 0.25 * h, 0.23 * h, skin, x, hy, z);
    const hat = o.hat || (rnd() < 0.18 ? 'cap' : 'hair');
    if (hat === 'cap') k.box(0.23 * h, 0.08 * h, 0.25 * h, 0xf2f2ee, x, hy + 0.15 * h, z);
    else { k.box(0.22 * h, 0.08 * h, 0.24 * h, 0x141414, x, hy + 0.14 * h, z + 0.01); k.box(0.22 * h, 0.14 * h, 0.05 * h, 0x141414, x, hy + 0.05 * h, z + 0.11 * h); }
  }
}

// ----------------------------------------------------------- vehicles --
const BUILDERS = {
  // Cycle rickshaw: front bicycle half, puller on a high saddle, a raised
  // bench under a folding hood with painted side fans, art plate at the back.
  rickshaw(k, v, rnd, parked = false) {
    const hoodC = RICK_HOODS[v % RICK_HOODS.length], seatC = RICK_SEATS[(v * 3 + 1) % RICK_SEATS.length];
    const steel = 0x2b2b2b, chrome = 0xc9ced3, tin = [0xd32f2f, 0x1565c0, 0x2e7d32][v % 3];
    // wheels with spokes
    k.wheel(0.33, 0.05, 0, 0.33, -1.08, { spokes: 8, hub: chrome, hubR: 0.12 });
    for (const s of [1, -1]) k.wheel(0.33, 0.05, s * 0.5, 0.33, 0.55, { spokes: 8, hub: chrome, hubR: 0.12 });
    k.cyl(0.025, 0.025, 1.0, steel, 0, 0.33, 0.55, 'x');
    // front fork, head tube, handlebar
    k.box(0.04, 0.72, 0.04, steel, 0.05, 0.66, -1.03, { rx: 0.18 });
    k.box(0.04, 0.72, 0.04, steel, -0.05, 0.66, -1.03, { rx: 0.18 });
    k.cyl(0.02, 0.02, 0.58, chrome, 0, 1.08, -0.93, 'x');
    k.box(0.05, 0.05, 0.05, 0xe0e0e0, 0.22, 1.08, -0.93); k.box(0.05, 0.05, 0.05, 0xe0e0e0, -0.22, 1.08, -0.93);
    k.box(0.12, 0.12, 0.06, 0xd9d9d0, 0, 0.98, -1.06); // lamp
    // frame tubes to the saddle and the crank, then back to the carriage
    k.box(0.045, 0.045, 0.62, steel, 0, 0.92, -0.67, { rx: 0.12 });
    k.box(0.045, 0.045, 0.62, steel, 0, 0.62, -0.72, { rx: -0.62 });
    k.box(0.04, 0.55, 0.04, steel, 0, 0.72, -0.42, { rx: -0.12 });
    k.box(0.05, 0.05, 1.0, steel, 0, 0.42, 0.02);
    k.cyl(0.09, 0.09, 0.03, 0x444444, 0.06, 0.42, -0.5, 'x', 12); // chainring
    k.box(0.03, 0.03, 0.34, 0x555555, 0.08, 0.42, -0.35, { rx: 0.25 }); // chain
    k.box(0.2, 0.07, 0.28, 0x1b1b1b, 0, 1.0, -0.42); // saddle
    // carriage: footboard, painted apron, bench, backrest
    k.box(0.92, 0.04, 0.42, 0x5d4037, 0, 0.56, 0.06);
    k.box(0.92, 0.22, 0.03, tin, 0, 0.66, -0.15);
    k.box(1.0, 0.3, 0.5, tin, 0, 0.75, 0.56);
    k.box(1.02, 0.04, 0.52, chrome, 0, 0.9, 0.56);
    k.box(0.98, 0.13, 0.5, seatC, 0, 0.98, 0.54, { topX: 0.97 });
    k.box(0.98, 0.42, 0.1, seatC, 0, 1.25, 0.84, { rx: -0.18 });
    for (const s of [1, -1]) {
      k.box(0.04, 0.04, 0.55, chrome, s * 0.5, 1.1, 0.5); // armrest rail
      k.box(0.04, 0.5, 0.04, chrome, s * 0.5, 0.75, 0.24);
      // mudguard over the rear wheel
      k.cyl(0.38, 0.38, 0.1, tin, s * 0.5, 0.33, 0.55, 'x', 10, { open: true, ts: -0.6, tl: 2.3 });
    }
    // folding hood: half shell, hoops, and painted side fans
    const hc = { x: 0, y: 1.2, z: 0.5 }, R = 0.8;
    // the hood runs from just below the pivot at the back (angle -0.15),
    // over the top, to its front edge (angle 2.2); y = R sin a, z = R cos a
    const a0 = -0.15, a1 = 2.2;
    k.cyl(R, R, 1.04, hoodC, hc.x, hc.y, hc.z, 'x', 14, { open: true, ts: a0, tl: a1 - a0 });
    for (const xx of [-0.5, -0.17, 0.17, 0.5]) k.torus(R + 0.01, 0.014, chrome, xx, hc.y, hc.z, { axis: 'x', arc: a1 - a0, start: Math.PI - a1, seg: 14 });
    for (const s of [1, -1]) {
      const fan = s > 0 ? new THREE.CircleGeometry(R, 14, Math.PI - a1, a1 - a0) : new THREE.CircleGeometry(R, 14, a0, a1 - a0);
      fan.rotateY(s > 0 ? Math.PI / 2 : -Math.PI / 2);
      k.decalGeo(fan, 'rickHood' + (v % RICK_HOODS.length), xf(s * 0.525, hc.y, hc.z));
      k.box(0.05, 0.05, 0.05, chrome, s * 0.525, hc.y, hc.z); // pivot
    }
    // fringe of plastic tassels along the hood's front edge
    const ey = hc.y + Math.sin(a1) * R - 0.07, ez = hc.z + Math.cos(a1) * R;
    for (let i = 0; i < 9; i++) k.box(0.05, 0.13, 0.02, [0xffeb3b, 0xff4081, 0x00e5ff, 0x76ff03][i % 4], -0.44 + i * 0.11, ey, ez);
    // art plate on the back and a red reflector
    k.decal('rickBack' + (v % 3), 0.86, 0.54, 0, 0.82, 0.825, 'B');
    k.box(0.9, 0.58, 0.02, tin, 0, 0.82, 0.81);
    if (parked) {
      // waiting for a fare: sometimes the puller rests on the passenger bench
      if (rnd() < 0.4) person(k, 0, 1.03, 0.6, rnd, { lungi: true, hat: rnd() < 0.5 ? 'gamchha' : 'hair', footY: 0.6, footZ: 0.15 });
      return;
    }
    // the puller, often in a lungi with a gamchha on his head
    person(k, 0, 1.02, -0.36, rnd, { lungi: true, hat: rnd() < 0.6 ? 'gamchha' : 'hair', reach: true, lean: 0.3, footY: 0.42, footZ: -0.12 });
    // passengers on the bench
    const pax = rnd();
    if (pax < 0.35) person(k, 0, 1.03, 0.6, rnd, { female: rnd() < 0.5, footY: 0.6, footZ: 0.15 });
    else if (pax < 0.7) { person(k, 0.22, 1.03, 0.6, rnd, { footY: 0.6, footZ: 0.15 }); person(k, -0.22, 1.03, 0.6, rnd, { female: true, footY: 0.6, footZ: 0.15 }); }
  },

  // CNG auto-rickshaw (Bajaj RE style): green body, roof, steel-mesh cage
  // doors, one front wheel, "ভাড়ায় চালিত" on the side.
  cng(k, v, rnd) {
    const G = 0x1f8a3e, Gd = 0x17702f, dark = 0x161616;
    k.box(1.2, 0.14, 2.5, 0x222222, 0, 0.3, 0.05); // floor pan
    k.box(1.32, 0.45, 2.0, G, 0, 0.6, 0.3, { taper: { f: [0.9, 1], b: [1, 1] } });
    k.box(0.8, 0.62, 0.55, G, 0, 0.66, -1.02, { taper: { f: [0.72, 0.85], b: [1, 1] }, topX: 0.9 }); // nose
    k.box(0.16, 0.16, 0.05, 0xfdf6d8, 0, 0.86, -1.3); // headlamp
    k.box(0.5, 0.07, 0.05, 0xc0c4c8, 0, 0.62, -1.3);
    k.box(0.38, 0.38, 0.06, Gd, 0, 0.32, -1.0); // mudguard
    // windscreen and front frame
    k.box(1.18, 0.62, 0.04, 0x2a3b46, 0, 1.24, -0.74, { rx: -0.14 });
    k.box(1.26, 0.07, 0.07, Gd, 0, 1.58, -0.79);
    k.box(1.26, 0.07, 0.07, Gd, 0, 0.92, -0.7);
    // roof
    k.box(1.38, 0.07, 2.0, G, 0, 1.76, 0.3, { topX: 0.94 });
    k.box(1.24, 0.06, 1.86, Gd, 0, 1.81, 0.3);
    // pillars
    for (const s of [1, -1]) {
      k.box(0.06, 0.8, 0.06, Gd, s * 0.64, 1.3, -0.74, { rx: -0.14 });
      k.box(0.06, 0.82, 0.06, Gd, s * 0.66, 1.3, 1.26);
    }
    // rear body behind the passenger bench
    k.box(1.32, 0.88, 0.44, G, 0, 1.25, 1.06, { taper: { f: [1, 1], b: [0.96, 0.96] } });
    // bench, driver seat, handlebar
    k.box(1.12, 0.12, 0.46, 0x1a1a1a, 0, 0.62, 0.74); k.box(1.12, 0.55, 0.1, 0x1a1a1a, 0, 0.95, 0.95);
    k.box(0.5, 0.12, 0.34, 0x1a1a1a, 0, 0.68, -0.22);
    k.cyl(0.018, 0.018, 0.62, 0x222222, 0, 1.05, -0.56, 'x');
    // wheels
    k.wheel(0.22, 0.13, 0, 0.22, -1.02, { hub: 0xbfc3c7 });
    for (const s of [1, -1]) k.wheel(0.22, 0.13, s * 0.6, 0.22, 0.86, { hub: 0xbfc3c7 });
    // cage doors, side band, back panel, plates
    for (const [s, f] of [[1, 'L'], [-1, 'R']]) {
      k.decal('cngCage', 1.32, 0.78, s * 0.672, 1.29, 0.24, f);
      k.decal('cngSide', 2.0, 0.38, s * 0.665, 0.6, 0.3, f, {});
    }
    k.decal('cngBack', 1.25, 0.86, 0, 1.25, 1.285, 'B');
    k.decal('plateCng', 0.32, 0.12, 0, 0.55, 1.315, 'B');
    k.decal('plateCng', 0.26, 0.1, 0, 0.6, -1.34, 'F');
    // a spare wheel on the back
    k.cyl(0.21, 0.21, 0.12, 0x1a1a1a, 0, 0.95, 1.38, 'z', 12);
    // driver in the middle, passengers behind seen through the cage
    person(k, 0, 0.76, -0.2, rnd, { reach: true, lean: 0.1, footY: 0.37, footZ: -0.1, hat: rnd() < 0.3 ? 'cap' : 'hair' });
    const n = v % 4;
    const xs = n === 1 ? [0] : n === 2 ? [0.25, -0.25] : n === 3 ? [0.36, 0, -0.36] : [];
    for (const xx of xs) person(k, xx, 0.7, 0.76, rnd, { female: rnd() < 0.4, footY: 0.37, footZ: 0.05 });
  },

  // Dhaka local bus: dented, painted, Bangla name and route board, open
  // windows with passengers, a helper hanging at the front door.
  bus(k, v, rnd) {
    const L = BUS_LIVERY[v % BUS_LIVERY.length];
    const body = L.body, glass = 0x1d2a33;
    k.box(2.2, 0.45, 9.2, 0x1c1c1c, 0, 0.62, 0.3); // chassis
    k.box(2.5, 1.05, 10.4, body, 0, 1.3, 0, { seg: [1, 3, 24], dent: 0.05 });
    k.box(2.48, 0.95, 10.3, glass, 0, 2.29, 0.05);
    k.box(2.5, 0.3, 10.4, body, 0, 2.9, 0, { topX: 0.96 });
    k.box(2.3, 0.08, 10.1, 0xd9d6cc, 0, 3.07, 0);
    k.box(0.7, 0.2, 0.9, 0xb8b6ae, 0, 3.15, -1.5); // roof vent
    // front: windscreen, route board, lights, bumper, wipers
    k.box(2.3, 1.05, 0.06, 0x24323c, 0, 2.18, -5.2, { rx: 0.05 });
    k.box(0.07, 1.05, 0.08, 0x2a2a2a, 0, 2.18, -5.22);
    k.decal('busFront' + v, 1.9, 0.3, 0, 2.86, -5.215, 'F');
    for (const s of [1, -1]) {
      k.box(0.32, 0.2, 0.05, 0xf3f0dc, s * 0.95, 1.0, -5.22);
      k.box(0.18, 0.1, 0.05, 0xff9800, s * 0.95, 1.18, -5.22);
      k.box(0.05, 0.6, 0.05, 0x222222, s * 0.5, 1.9, -5.25, { rz: s * 0.5 }); // wiper
      k.box(0.05, 0.05, 0.5, 0x222222, s * 1.3, 2.4, -5.0); // mirror arm
      k.box(0.06, 0.32, 0.18, 0x222222, s * 1.52, 2.25, -4.8);
    }
    k.box(2.56, 0.26, 0.18, 0x2b2b2b, 0, 0.66, -5.25);
    k.box(1.3, 0.3, 0.03, 0x3a3a3a, 0, 1.0, -5.215); // grille
    k.decal('plateBus', 0.42, 0.16, 0, 0.66, -5.35, 'F');
    // left side: front and rear door openings, steps
    for (const dz of [-4.05, 2.7]) {
      k.box(0.03, 1.95, 0.85, 0x141414, 1.26, 1.72, dz);
      k.box(0.3, 0.06, 0.8, 0x333333, 1.2, 0.55, dz);
    }
    // sides
    for (const [s, f] of [[1, 'L'], [-1, 'R']]) {
      const z0 = s > 0 ? -3.55 : -4.9, z1 = s > 0 ? 2.25 : 5.0;
      k.decal('busSide' + v, z1 - z0, 0.98, s * 1.262, 1.3, (z0 + z1) / 2, f);
      if (s > 0) k.decal('busSide' + v, 1.95, 0.98, 1.262, 1.3, 4.1, f);
      k.decal('busWin', s > 0 ? 6.0 : 9.6, 0.86, s * 1.247, 2.3, s > 0 ? -0.65 : 0.1, f);
      // wheel arches
      for (const z of [-3.45, 3.0]) k.box(0.04, 0.7, 1.3, 0x161616, s * 1.255, 0.95, z);
    }
    k.decal('busRear' + v, 2.44, 2.1, 0, 1.85, 5.205, 'B');
    k.decal('plateBus', 0.42, 0.16, 0, 0.66, 5.215, 'B');
    k.box(2.56, 0.24, 0.16, 0x2b2b2b, 0, 0.62, 5.23);
    // wheels: single front, twin rear
    for (const s of [1, -1]) {
      k.wheel(0.5, 0.3, s * 1.05, 0.5, -3.45, { hub: 0x8a8e92 });
      k.wheel(0.5, 0.26, s * 0.92, 0.5, 3.0, { hub: 0x5c6064 });
      k.wheel(0.5, 0.26, s * 1.18, 0.5, 3.0, { hub: 0x8a8e92 });
    }
    // driver on the right, helper hanging out of the front door
    person(k, -0.7, 1.45, -4.55, rnd, { reach: true, footY: 0.95, footZ: -0.05 });
    const hx = 1.32, hz = -4.05;
    k.box(0.36, 0.8, 0.24, 0x3d3a33, hx, 1.0, hz); // legs on the step
    k.box(0.4, 0.58, 0.24, SHIRT[Math.floor(rnd() * SHIRT.length)], hx + 0.06, 1.7, hz, { rz: -0.18 });
    k.box(0.2, 0.24, 0.22, SKIN[1], hx + 0.13, 2.13, hz);
    k.box(0.21, 0.09, 0.23, 0x141414, hx + 0.13, 2.28, hz);
    k.box(0.1, 0.55, 0.1, SKIN[1], hx - 0.05, 2.05, hz - 0.2, { rz: 0.3 }); // arm up to the rail
  },

  // Painted truck: flat-front cab, the high painted board over it, wooden
  // body with flowers and slogans, "ধীরে চলুন" on the tailboard.
  truck(k, v, rnd) {
    const cab = TRUCK_CAB[v % TRUCK_CAB.length];
    const wood = v % 2 ? 0x2f7d4a : 0x8f6237;
    k.box(0.95, 0.25, 7.8, 0x1c1c1c, 0, 0.78, 0.2); // chassis rails
    // cab
    k.box(2.3, 1.55, 1.75, cab, 0, 1.75, -3.3, { topX: 0.96 });
    k.box(2.32, 0.22, 1.77, 0x1f1f1f, 0, 0.98, -3.3); // lower cab skirt
    k.box(2.02, 0.74, 0.04, 0x24323c, 0, 2.12, -4.18, { rx: -0.04 });
    k.box(0.06, 0.76, 0.06, 0x222222, 0, 2.12, -4.2);
    k.box(1.4, 0.42, 0.03, 0x2a2a2a, 0, 1.3, -4.185); // grille
    for (let i = 0; i < 4; i++) k.box(1.4, 0.03, 0.04, 0xc0c4c8, 0, 1.15 + i * 0.1, -4.2);
    for (const s of [1, -1]) {
      k.cyl(0.13, 0.13, 0.05, 0xf8f4dc, s * 0.85, 1.25, -4.19, 'z', 12);
      k.box(0.14, 0.09, 0.05, 0xff9800, s * 0.85, 1.46, -4.19);
      k.box(0.03, 0.55, 0.82, 0x24323c, s * 1.156, 2.12, -3.45); // side window
      k.box(0.03, 1.05, 0.03, 0x1a1a1a, s * 1.156, 1.6, -2.75); // door gap
      k.box(0.04, 0.04, 0.6, 0x2a2a2a, s * 1.3, 2.25, -3.9); // mirror arm
      k.box(0.06, 0.38, 0.2, 0x1a1a1a, s * 1.58, 2.1, -4.1);
    }
    k.box(2.42, 0.28, 0.22, 0x1d1d1d, 0, 0.82, -4.24); // bumper
    k.decal('plateTruck', 0.42, 0.16, 0, 0.82, -4.36, 'F');
    // the painted board that rises over the cab
    k.box(2.42, 2.45, 0.1, wood, 0, 2.3, -2.33);
    k.box(2.42, 0.1, 1.45, wood, 0, 3.06, -3.12);
    k.box(2.42, 0.36, 0.08, wood, 0, 2.96, -3.86);
    k.decal('truckCrown' + (v % 2), 2.36, 0.33, 0, 2.96, -3.905, 'F');
    // cargo body
    k.box(2.42, 0.14, 5.6, 0x3a2a1a, 0, 1.0, 0.95);
    for (const [s, f] of [[1, 'L'], [-1, 'R']]) {
      k.box(0.07, 1.4, 5.6, wood, s * 1.18, 1.77, 0.95);
      k.decal('truckSide' + (v % 2), 5.6, 1.4, s * 1.218, 1.77, 0.95, f);
    }
    k.box(2.42, 1.4, 0.07, wood, 0, 1.77, 3.72);
    k.decal('truckBack', 2.4, 1.38, 0, 1.77, 3.76, 'B');
    k.decal('plateTruck', 0.42, 0.16, 0, 0.88, 3.8, 'B');
    for (const s of [1, -1]) {
      k.box(0.22, 0.16, 0.05, 0xc62828, s * 0.95, 0.88, 3.79);
      k.box(0.5, 0.55, 0.03, 0x111111, s * 1.0, 0.55, 3.35); // mud flap
    }
    // load: sacks, a tarpaulin, or empty
    const load = Math.floor(v / 2) % 3;
    if (load === 0) {
      for (let i = 0; i < 18; i++) {
        const x = -0.8 + (i % 3) * 0.8, z = -1.3 + Math.floor(i / 3) * 0.85, y = 2.55 + (rnd() < 0.4 ? 0.3 : 0);
        k.box(0.72, 0.32, 0.8, [0xd8cba6, 0xcdbf97, 0xe2d6b4][i % 3], x, y, z, { topX: 0.85 });
      }
    } else if (load === 1) {
      k.box(2.36, 0.75, 5.5, [0x1f4e8c, 0x2e6b3a][v % 2], 0, 2.75, 0.95, { topX: 0.88 });
      for (let i = 0; i < 5; i++) k.box(2.4, 0.03, 0.04, 0xc9b98a, 0, 2.75, -1.5 + i * 1.2, { rz: 0 });
    }
    // wheels
    for (const s of [1, -1]) {
      k.wheel(0.5, 0.3, s * 1.0, 0.5, -3.15, { hub: 0x8a8e92 });
      k.wheel(0.5, 0.26, s * 0.88, 0.5, 2.25, { hub: 0x5c6064 });
      k.wheel(0.5, 0.26, s * 1.14, 0.5, 2.25, { hub: 0x8a8e92 });
    }
    k.cyl(0.24, 0.24, 1.0, 0xa7abaf, -1.0, 0.85, -1.5, 'z', 12); // fuel tank
    person(k, -0.55, 1.6, -3.5, rnd, { reach: true, footY: 1.0, footZ: 0 });
    if (rnd() < 0.6) person(k, 0.55, 1.6, -3.5, rnd, { footY: 1.0, footZ: 0, hat: 'gamchha' });
  },

  // Car: a white sedan of the kind that fills Dhaka's roads, or a boxy
  // seven-seat microbus; tinted glass, Dhaka Metro plates.
  car(k, v, rnd) {
    const colours = [0xf2f2ee, 0xeeeeea, 0xb8bcc0, 0x1c1e22, 0xf2f2ee, 0x6e1a1a, 0x2a3f66, 0xf0f0ec];
    const c = colours[v % colours.length];
    const micro = v % 3 === 2;
    const glass = 0x1e2a33, trim = 0x1a1a1a;
    if (!micro) {
      k.box(1.76, 0.6, 4.3, c, 0, 0.58, 0, { taper: { f: [0.95, 0.74], b: [0.97, 0.9] }, topX: 0.95 });
      k.box(1.56, 0.52, 2.3, glass, 0, 1.13, 0.12, { topX: 0.8, topZ: [0.62, -0.5] });
      k.box(1.22, 0.04, 1.14, c, 0, 1.4, 0.18);
      k.box(1.58, 0.48, 0.07, c, 0, 1.12, 0.16, { topX: 0.8 }); // B pillar
    } else {
      k.box(1.72, 0.66, 4.3, c, 0, 0.62, 0, { taper: { f: [0.95, 0.72], b: [1, 1] } });
      k.box(1.66, 0.78, 3.55, glass, 0, 1.33, 0.36, { topX: 0.93, topZ: [0.55, -0.04] });
      k.box(1.54, 0.05, 2.95, c, 0, 1.745, 0.6);
      for (const z of [-0.1, 0.9]) k.box(1.68, 0.74, 0.08, c, 0, 1.33, z, { topX: 0.93 });
      k.box(1.67, 0.42, 0.05, c, 0, 1.47, 2.12); // tailgate panel above the glass line
    }
    const fz = -2.15, bz = 2.15;
    // bumpers, grille, lights, plates
    k.box(1.8, 0.2, 0.14, micro ? 0x9a9ea2 : c, 0, 0.4, fz - 0.02, { taper: { f: [0.95, 1], b: [1, 1] } });
    k.box(1.8, 0.2, 0.14, micro ? 0x9a9ea2 : c, 0, 0.42, bz + 0.02);
    k.box(0.8, 0.14, 0.03, trim, 0, micro ? 0.72 : 0.64, fz - 0.005);
    k.box(0.8, 0.025, 0.035, 0xc8ccd0, 0, micro ? 0.79 : 0.7, fz - 0.01);
    for (const s of [1, -1]) {
      k.box(0.36, 0.11, 0.05, 0xe9eef5, s * 0.6, micro ? 0.8 : 0.7, fz + 0.02);
      k.box(0.38, 0.14, 0.04, 0xb31818, s * 0.6, micro ? 1.0 : 0.76, bz);
      k.box(0.12, 0.08, 0.1, c, s * 0.93, micro ? 1.25 : 0.98, -0.7); // mirror
      k.box(0.05, 0.05, 0.12, trim, s * 0.86, micro ? 1.2 : 0.95, -0.66);
      for (const z of [-1.32, 1.32]) k.wheel(0.31, 0.2, s * 0.77, 0.31, z, { hub: 0xc3c7cb, hubR: 0.62 });
    }
    // door shut lines and handles (as thin boxes that poke through both sides)
    for (const z of micro ? [-0.45, 0.7] : [-0.42, 0.62, 1.45]) k.box(1.775, 0.48, 0.012, trim, 0, 0.6, z);
    for (const z of micro ? [-0.2, 1.0] : [-0.2, 0.85]) k.box(1.79, 0.03, 0.14, 0xb0b4b8, 0, 0.78, z);
    k.decal('plateCar', 0.42, 0.16, 0, 0.42, fz - 0.105, 'F');
    k.decal('plateCar', 0.42, 0.16, 0, micro ? 0.7 : 0.62, bz + 0.035, 'B');
  },

  // Motorbike with a helmeted rider; sometimes a passenger sitting behind.
  bike(k, v, rnd) {
    const c = [0xc62828, 0x111111, 0x1565c0, 0x2e7d32, 0x9e9e9e, 0xe65100][v % 6];
    k.wheel(0.3, 0.09, 0, 0.3, -0.68, { hub: 0x9ea3a8, hubR: 0.45 });
    k.wheel(0.3, 0.1, 0, 0.3, 0.64, { hub: 0x9ea3a8, hubR: 0.45 });
    k.box(0.16, 0.72, 0.05, 0xb0b4b8, 0, 0.66, -0.6, { rx: 0.42 }); // fork
    k.box(0.28, 0.26, 0.2, c, 0, 1.0, -0.62, { rx: 0.3 }); // headlight cowl
    k.box(0.16, 0.12, 0.03, 0xfdf6d8, 0, 0.98, -0.73);
    k.cyl(0.018, 0.018, 0.7, 0x222222, 0, 1.1, -0.48, 'x');
    k.box(0.32, 0.22, 0.46, c, 0, 0.92, -0.2, { taper: { f: [1, 1], b: [0.7, 0.8] } }); // tank
    k.box(0.3, 0.1, 0.66, 0x151515, 0, 0.9, 0.3); // seat
    k.box(0.28, 0.3, 0.42, 0x3a3a3a, 0, 0.5, -0.05); // engine
    k.cyl(0.05, 0.05, 0.75, 0xc0c4c8, -0.17, 0.42, 0.3, 'z', 8); // exhaust
    k.box(0.2, 0.08, 0.42, c, 0, 0.78, 0.62); // tail
    k.box(0.14, 0.06, 0.03, 0xb31818, 0, 0.8, 0.84);
    k.decal('plateCar', 0.2, 0.08, 0, 0.66, 0.86, 'B');
    person(k, 0, 0.98, 0.12, rnd, { hat: 'helmet', reach: true, lean: 0.25, footY: 0.35, footZ: 0.05 });
    if (v % 3 === 1) person(k, 0, 1.0, 0.5, rnd, { female: rnd() < 0.6, footY: 0.36, footZ: 0.2 });
  },
};

// parked rickshaws for the kerbside, and people on foot
BUILDERS.parked = (k, v, rnd) => BUILDERS.rickshaw(k, v, rnd, true);
const WALKERS = [
  { kind: 'man' }, { kind: 'man', lungi: true }, { kind: 'woman' }, { kind: 'burqa' }, { kind: 'man', carry: 'bag' },
  { kind: 'man', lungi: true, carry: 'head' }, { kind: 'woman', carry: 'umbrella' }, { kind: 'child' }, { kind: 'man', hat: 'cap', lungi: true }, { kind: 'man', carry: 'bag' },
];
BUILDERS.walker = (k, v, rnd) => standing(k, 0, 0, rnd, { ...WALKERS[v], stride: 0.12 });
BUILDERS.standing = (k, v, rnd) => standing(k, 0, 0, rnd, { ...WALKERS[v] });

export const VARIANTS = { rickshaw: 6, cng: 4, bus: 5, truck: 6, car: 8, bike: 6, parked: 6, walker: 10, standing: 10 };
const cache = new Map();

export function vehicleGeometry(type, variant) {
  const v = ((variant % VARIANTS[type]) + VARIANTS[type]) % VARIANTS[type];
  const key = type + v;
  if (!cache.has(key)) {
    const k = new Kit();
    BUILDERS[type](k, v, seeded(1000 + v * 97 + type.length * 13));
    cache.set(key, k.build());
  }
  return cache.get(key);
}

// a ready-to-place Group; r in [0, 1) picks the variant
export function makeVehicle(type, r = 0) {
  const geo = vehicleGeometry(type, Math.floor(r * VARIANTS[type]));
  const M = mats();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(geo.solid, M.solid));
  if (geo.deco) g.add(new THREE.Mesh(geo.deco, M.deco));
  return g;
}

// the player's own car body (no wheels: car.js spins and steers its own)
export function playerCarBody(color) {
  const k = new Kit();
  const glass = 0x1e2a33, trim = 0x1a1a1a;
  k.box(1.76, 0.6, 4.3, color, 0, 0.58, 0, { taper: { f: [0.96, 0.8], b: [0.98, 0.9] }, topX: 0.97 });
  k.box(1.54, 0.5, 2.2, glass, 0, 1.12, 0.12, { topX: 0.86, topZ: [0.55, -0.42] });
  k.box(1.3, 0.04, 1.18, color, 0, 1.385, 0.2);
  k.box(1.56, 0.46, 0.07, color, 0, 1.1, 0.16, { topX: 0.86 });
  k.box(1.8, 0.2, 0.14, color, 0, 0.4, -2.17, { taper: { f: [0.95, 1], b: [1, 1] } });
  k.box(1.8, 0.2, 0.14, color, 0, 0.42, 2.17);
  k.box(0.8, 0.14, 0.03, trim, 0, 0.64, -2.155);
  for (const s of [1, -1]) {
    k.box(0.36, 0.11, 0.05, 0xe9eef5, s * 0.6, 0.7, -2.13);
    k.box(0.38, 0.14, 0.04, 0xd01818, s * 0.6, 0.76, 2.15);
    k.box(0.12, 0.08, 0.1, color, s * 0.93, 0.98, -0.7);
    // dark wheel wells so the separate wheels sit in shadow
    for (const z of [-1.32, 1.32]) k.box(0.02, 0.42, 0.8, 0x0e0e0e, s * 0.875, 0.42, z);
  }
  for (const z of [-0.42, 0.62, 1.45]) k.box(1.775, 0.48, 0.012, trim, 0, 0.6, z);
  for (const z of [-0.2, 0.85]) k.box(1.79, 0.03, 0.14, 0xb0b4b8, 0, 0.78, z);
  k.decal('plateCar', 0.42, 0.16, 0, 0.42, -2.255, 'F');
  k.decal('plateCar', 0.42, 0.16, 0, 0.62, 2.185, 'B');
  const geo = k.build();
  const M = mats();
  const g = new THREE.Group();
  const a = new THREE.Mesh(geo.solid, M.solid); a.castShadow = true;
  const b = new THREE.Mesh(geo.deco, M.deco);
  g.add(a, b);
  return g;
}

export function vehicleAtlasCanvas() { return atlas().canvas; }
export function vehicleMaterials() { return mats(); }
