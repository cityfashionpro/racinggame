// Procedural textures drawn on canvases (no external images needed).
import * as THREE from 'three';

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

function toTex(c, repeat = true, aniso = 4) {
  const t = new THREE.CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Asphalt: u runs across the road (0..1), v along it (1 unit = 8 m).
// Sun-bleached grey with dust at the kerbs, darker tyre tracks, oil drips,
// tar-sealed cracks and older patches, like the worn trunk roads of Dhaka.
export function asphaltTexture(aniso) {
  const c = canvas(512, 1024);
  const g = c.getContext('2d');
  const r = rng(7);
  g.fillStyle = '#5a5853';
  g.fillRect(0, 0, 512, 1024);
  // large tonal blotches: repairs of different ages
  for (let i = 0; i < 40; i++) {
    const v = 60 + r() * 45;
    g.fillStyle = `rgba(${v},${v - 1},${v - 5},${0.25 + r() * 0.3})`;
    const w = 40 + r() * 160, h = 30 + r() * 200;
    g.fillRect(r() * 512 - w / 2, r() * 1024, w, h);
  }
  // aggregate grain
  for (let i = 0; i < 40000; i++) {
    const v = 45 + r() * 90;
    g.fillStyle = `rgba(${v},${v},${v - 6},${0.2 + r() * 0.45})`;
    g.fillRect(r() * 512, r() * 1024, 1 + r() * 2, 1 + r() * 2);
  }
  // tyre tracks: polished dark bands with oil drips between them
  for (const u of [0.17, 0.31, 0.69, 0.83]) {
    const grd = g.createLinearGradient(u * 512 - 18, 0, u * 512 + 18, 0);
    grd.addColorStop(0, 'rgba(25,25,25,0)'); grd.addColorStop(0.5, 'rgba(25,24,22,0.28)'); grd.addColorStop(1, 'rgba(25,25,25,0)');
    g.fillStyle = grd; g.fillRect(u * 512 - 18, 0, 36, 1024);
  }
  for (let i = 0; i < 60; i++) {
    const u = [0.24, 0.76][i % 2] + (r() - 0.5) * 0.05;
    g.fillStyle = `rgba(15,14,12,${0.15 + r() * 0.25})`;
    g.beginPath(); g.ellipse(u * 512, r() * 1024, 3 + r() * 8, 5 + r() * 16, 0, 0, Math.PI * 2); g.fill();
  }
  // dust and sand blown onto the edges
  const grd = g.createLinearGradient(0, 0, 512, 0);
  grd.addColorStop(0, 'rgba(168,148,112,0.8)');
  grd.addColorStop(0.07, 'rgba(160,140,105,0.25)');
  grd.addColorStop(0.13, 'rgba(150,130,100,0.0)');
  grd.addColorStop(0.87, 'rgba(150,130,100,0.0)');
  grd.addColorStop(0.93, 'rgba(160,140,105,0.25)');
  grd.addColorStop(1, 'rgba(168,148,112,0.8)');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 1024);
  for (let i = 0; i < 3000; i++) {
    const edge = r() < 0.5 ? r() * 60 : 512 - r() * 60;
    g.fillStyle = `rgba(${150 + r() * 40},${130 + r() * 30},${95 + r() * 30},${0.2 + r() * 0.3})`;
    g.fillRect(edge, r() * 1024, 1 + r() * 3, 1 + r() * 3);
  }
  // worn white edge lines (broken in places) and a faded centre dash
  for (const x of [18, 490]) {
    for (let y = 0; y < 1024; y += 4) {
      if (r() < 0.75) { g.fillStyle = `rgba(222,220,206,${0.25 + r() * 0.3})`; g.fillRect(x + (r() - 0.5) * 1.5, y, 5, 4); }
    }
  }
  for (let y = 0; y < 400; y += 3) {
    if (r() < 0.8) { g.fillStyle = `rgba(230,228,214,${0.3 + r() * 0.3})`; g.fillRect(253 + (r() - 0.5) * 2, y, 6, 3); }
  }
  // cracks: thin dark lines, some sealed with shiny black tar
  for (let i = 0; i < 45; i++) {
    let x = r() * 512, y = r() * 1024;
    const tar = r() < 0.4;
    g.strokeStyle = tar ? 'rgba(12,12,12,0.55)' : 'rgba(25,23,20,0.6)';
    g.lineWidth = tar ? 3 + r() * 3 : 1 + r();
    g.beginPath(); g.moveTo(x, y);
    const n = 4 + Math.floor(r() * 8);
    for (let k = 0; k < n; k++) { x += (r() - 0.5) * 50; y += (r() - 0.3) * 50; g.lineTo(x, y); }
    g.stroke();
  }
  // crazed "alligator" cracking in a few spots
  for (let i = 0; i < 6; i++) {
    const cx = 60 + r() * 392, cy = r() * 1024;
    g.strokeStyle = 'rgba(30,28,24,0.45)'; g.lineWidth = 1;
    for (let k = 0; k < 30; k++) {
      const x = cx + (r() - 0.5) * 70, y = cy + (r() - 0.5) * 70;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 16, y + (r() - 0.5) * 16); g.stroke();
    }
  }
  return toTex(c, true, aniso);
}

// Asphalt without markings for side streets.
export function plainRoadTexture(aniso) {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const r = rng(11);
  g.fillStyle = '#55534e'; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 2500; i++) {
    const v = 60 + r() * 50;
    g.fillStyle = `rgba(${v},${v - 2},${v - 6},0.5)`;
    g.fillRect(r() * 128, r() * 128, 1 + r() * 2, 1 + r() * 2);
  }
  return toTex(c, true, aniso);
}

export function groundTexture(aniso) {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  const r = rng(3);
  g.fillStyle = '#8a7d63'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 400; i++) {
    const v = r();
    g.fillStyle = v < 0.3 ? 'rgba(96,110,60,0.35)' : v < 0.6 ? 'rgba(120,105,80,0.4)' : 'rgba(160,145,115,0.35)';
    g.beginPath();
    g.arc(r() * 256, r() * 256, 3 + r() * 14, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 5000; i++) {
    const v = 90 + r() * 80;
    g.fillStyle = `rgba(${v},${v - 10},${v - 30},0.4)`;
    g.fillRect(r() * 256, r() * 256, 1, 1);
  }
  return toTex(c, true, aniso);
}

export function sidewalkTexture(aniso) {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const r = rng(5);
  g.fillStyle = '#9b958a'; g.fillRect(0, 0, 128, 128);
  g.strokeStyle = 'rgba(60,55,50,0.5)';
  for (let y = 0; y <= 128; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(128, y); g.stroke(); }
  for (let x = 0; x <= 128; x += 64) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 128); g.stroke(); }
  for (let i = 0; i < 1500; i++) {
    g.fillStyle = `rgba(${70 + r() * 60},${65 + r() * 55},${55 + r() * 50},0.35)`;
    g.fillRect(r() * 128, r() * 128, 2, 2);
  }
  return toTex(c, true, aniso);
}

// Building facades: one tile = 3 m wide x 3.1 m tall (one floor). Light
// base, tinted per building with vertex colours. Four looks seen along old
// Dhaka streets: stained plaster, bare red brick, balconies with laundry and
// grilles, and plaster with AC units and patched paint.
function facadeBase(g, r, base) {
  g.fillStyle = base; g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 1500; i++) {
    const v = r();
    g.fillStyle = v < 0.5 ? `rgba(0,0,0,${r() * 0.05})` : `rgba(255,255,255,${r() * 0.05})`;
    g.fillRect(r() * 128, r() * 128, 2, 2);
  }
}
function rainStreaks(g, r, n, a = 0.14) {
  for (let i = 0; i < n; i++) {
    const x = r() * 128, w = 1 + r() * 5, y = r() * 60, h = 30 + r() * 98;
    const grd = g.createLinearGradient(0, y, 0, y + h);
    grd.addColorStop(0, `rgba(60,58,50,${a * (0.5 + r())})`); grd.addColorStop(1, 'rgba(60,58,50,0)');
    g.fillStyle = grd; g.fillRect(x, y, w, h);
  }
  // black mould along the floor slab
  const grd = g.createLinearGradient(0, 108, 0, 128);
  grd.addColorStop(0, 'rgba(40,45,35,0)'); grd.addColorStop(1, 'rgba(40,45,35,0.35)');
  g.fillStyle = grd; g.fillRect(0, 108, 128, 20);
}
function grilleWindow(g, x, y, w, h, r) {
  g.fillStyle = '#23272b'; g.fillRect(x - 3, y - 3, w + 6, h + 6);
  g.fillStyle = r() < 0.5 ? 'rgba(110,140,160,0.6)' : 'rgba(70,90,80,0.7)'; g.fillRect(x, y, w, h);
  if (r() < 0.5) { g.fillStyle = ['#a33', '#3a6', '#c93', '#669'][Math.floor(r() * 4)]; g.globalAlpha = 0.6; g.fillRect(x, y, w * (0.3 + r() * 0.4), h); g.globalAlpha = 1; } // curtain
  g.strokeStyle = 'rgba(70,72,70,0.95)'; g.lineWidth = 2;
  for (let k = x + 6; k < x + w; k += 8) { g.beginPath(); g.moveTo(k, y); g.lineTo(k, y + h); g.stroke(); }
  g.beginPath(); g.moveTo(x, y + h / 2); g.lineTo(x + w, y + h / 2); g.stroke();
  // sunshade ledge with dark drip under it
  g.fillStyle = 'rgba(200,195,185,0.9)'; g.fillRect(x - 8, y - 9, w + 16, 6);
  g.fillStyle = 'rgba(40,40,35,0.25)'; g.fillRect(x - 8, y - 3, w + 16, 4);
}
export function facadeTextures(aniso) {
  const out = [];
  // 0: stained plaster
  {
    const c = canvas(128, 128), g = c.getContext('2d'), r = rng(9);
    facadeBase(g, r, '#ebe6dc');
    rainStreaks(g, r, 26);
    grilleWindow(g, 32, 34, 64, 52, r);
    g.fillStyle = 'rgba(90,85,80,0.6)'; g.fillRect(0, 122, 128, 6);
    out.push(c);
  }
  // 1: bare red brick (common on unfinished upper floors)
  {
    const c = canvas(128, 128), g = c.getContext('2d'), r = rng(21);
    g.fillStyle = '#b9b2a6'; g.fillRect(0, 0, 128, 128);
    for (let y = 0; y < 128; y += 8) {
      const off = (y / 8) % 2 ? 8 : 0;
      for (let x = -16; x < 128; x += 16) {
        const v = r();
        g.fillStyle = `rgb(${150 + v * 45},${70 + v * 30},${50 + v * 20})`;
        g.fillRect(x + off + 1, y + 1, 14, 6);
      }
    }
    rainStreaks(g, r, 14, 0.18);
    g.fillStyle = '#1e2124'; g.fillRect(36, 36, 56, 50); // open window frame
    g.strokeStyle = 'rgba(80,80,78,0.95)'; g.lineWidth = 2;
    for (let k = 42; k < 92; k += 8) { g.beginPath(); g.moveTo(k, 36); g.lineTo(k, 86); g.stroke(); }
    g.fillStyle = 'rgba(150,145,135,0.95)'; g.fillRect(0, 120, 128, 8); // concrete beam
    out.push(c);
  }
  // 2: balcony with grille and laundry
  {
    const c = canvas(128, 128), g = c.getContext('2d'), r = rng(33);
    facadeBase(g, r, '#e4ddcf');
    rainStreaks(g, r, 18);
    g.fillStyle = '#2a2d30'; g.fillRect(20, 20, 88, 70); // recessed balcony
    g.fillStyle = 'rgba(120,110,100,0.6)'; g.fillRect(44, 26, 40, 58); // door
    g.strokeStyle = 'rgba(30,30,30,0.6)'; g.lineWidth = 1; g.beginPath(); g.moveTo(22, 40); g.lineTo(106, 40); g.stroke();
    const cloth = ['#c0392b', '#2e86c1', '#f1c40f', '#27ae60', '#ecf0f1', '#8e44ad', '#e67e22'];
    for (let x = 26; x < 100; x += 10 + r() * 8) { g.fillStyle = cloth[Math.floor(r() * cloth.length)]; g.fillRect(x, 41, 7 + r() * 6, 12 + r() * 18); }
    g.fillStyle = 'rgba(210,205,195,1)'; g.fillRect(16, 86, 96, 8); // slab edge
    g.strokeStyle = 'rgba(60,64,66,1)'; g.lineWidth = 2; // grille
    for (let k = 20; k < 110; k += 7) { g.beginPath(); g.moveTo(k, 64); g.lineTo(k, 88); g.stroke(); }
    g.beginPath(); g.moveTo(18, 64); g.lineTo(110, 64); g.stroke();
    g.fillStyle = 'rgba(90,85,80,0.6)'; g.fillRect(0, 122, 128, 6);
    out.push(c);
  }
  // 3: plaster with peeling paint patches and an AC unit
  {
    const c = canvas(128, 128), g = c.getContext('2d'), r = rng(45);
    facadeBase(g, r, '#e9e2d2');
    for (let i = 0; i < 7; i++) { g.fillStyle = `rgba(150,140,120,${0.25 + r() * 0.25})`; g.beginPath(); g.ellipse(r() * 128, r() * 128, 6 + r() * 14, 4 + r() * 10, r() * 3, 0, Math.PI * 2); g.fill(); }
    rainStreaks(g, r, 30, 0.18);
    grilleWindow(g, 18, 36, 50, 48, r);
    g.fillStyle = '#d8d8d4'; g.fillRect(78, 56, 38, 26); // AC unit
    g.fillStyle = 'rgba(60,60,60,0.7)'; for (let k = 82; k < 112; k += 4) g.fillRect(k, 60, 2, 18);
    g.fillStyle = 'rgba(70,60,40,0.3)'; g.fillRect(80, 82, 3, 30); // drip stain
    g.fillStyle = 'rgba(90,85,80,0.6)'; g.fillRect(0, 122, 128, 6);
    out.push(c);
  }
  return out.map((c) => toTex(c, true, aniso));
}
export function facadeTexture(aniso) { return facadeTextures(aniso)[0]; }

// Ground floor: rolling shutters, rusty at the bottom, with paper posters.
export function shutterTexture(aniso) {
  const c = canvas(256, 128);
  const g = c.getContext('2d');
  const r = rng(29);
  for (let bay = 0; bay < 2; bay++) {
    const x0 = bay * 128;
    const tone = 110 + r() * 40;
    g.fillStyle = `rgb(${tone},${tone + 4},${tone + 8})`; g.fillRect(x0, 0, 128, 128);
    for (let y = 0; y < 128; y += 4) {
      g.fillStyle = y % 8 ? 'rgba(255,255,255,0.13)' : 'rgba(0,0,0,0.2)';
      g.fillRect(x0, y, 128, 2);
    }
    // rust creeping up from the ground and running down from the top box
    for (let i = 0; i < 300; i++) {
      const y = 128 - Math.pow(r(), 2) * 70;
      g.fillStyle = `rgba(${120 + r() * 50},${55 + r() * 25},${25 + r() * 15},${0.15 + r() * 0.35})`;
      g.fillRect(x0 + r() * 128, y, 2 + r() * 5, 2 + r() * 4);
    }
    g.fillStyle = 'rgba(100,50,25,0.25)';
    for (let i = 0; i < 6; i++) g.fillRect(x0 + r() * 128, 0, 2 + r() * 3, 15 + r() * 50);
    // posters
    const pc = ['#f7f1e3', '#ffeaa7', '#fab1a0', '#dfe6e9', '#81ecec'];
    for (let i = 0; i < 2 + Math.floor(r() * 3); i++) {
      const w = 14 + r() * 18, h = 18 + r() * 22, x = x0 + 6 + r() * (110 - w), y = 30 + r() * 50;
      g.fillStyle = pc[Math.floor(r() * pc.length)]; g.fillRect(x, y, w, h);
      g.fillStyle = r() < 0.5 ? '#c0392b' : '#2d3436';
      for (let k = 0; k < 4; k++) g.fillRect(x + 2, y + 3 + k * (h / 5), w * (0.5 + r() * 0.4), 2);
      g.fillStyle = 'rgba(80,60,40,0.25)'; g.fillRect(x, y + h - 4, w, 4);
    }
    // frame and lock
    g.fillStyle = 'rgba(40,40,40,0.8)'; g.fillRect(x0, 0, 4, 128); g.fillRect(x0, 0, 128, 6);
    g.fillStyle = '#c9a227'; g.fillRect(x0 + 60, 112, 8, 10);
  }
  return toTex(c, true, aniso);
}

// Cloth banners strung across the road: greetings and road-safety slogans.
const BANNERS = [
  'বিজয় দিবসের শুভেচ্ছা', 'স্বাগতম কেরানীগঞ্জ', 'নিরাপদ সড়ক চাই', 'ধীরে চালান, জীবন বাঁচান',
  'শুভেচ্ছা ও অভিনন্দন', 'মহান বিজয় দিবস ১৬ ডিসেম্বর', 'যানজট মুক্ত শহর চাই', 'পরিষ্কার পরিচ্ছন্ন ঢাকা',
];
export function bannerAtlas(aniso) {
  const rows = BANNERS.length, cw = 512, ch = 64;
  const c = canvas(cw, rows * ch);
  const g = c.getContext('2d');
  const r = rng(51);
  const bgs = ['#ffffff', '#fef9e7', '#1e8449', '#c0392b', '#f4d03f', '#1f618d'];
  BANNERS.forEach((t, i) => {
    const y = i * ch, bg = bgs[i % bgs.length];
    g.fillStyle = bg; g.fillRect(0, y, cw, ch);
    // printed border and a flag-like disc
    g.fillStyle = bg === '#ffffff' || bg === '#fef9e7' || bg === '#f4d03f' ? '#c0392b' : '#ffffff';
    g.fillRect(0, y, cw, 4); g.fillRect(0, y + ch - 4, cw, 4);
    g.fillStyle = '#006a4e'; g.fillRect(8, y + 12, 52, 40); g.fillStyle = '#f42a41'; g.beginPath(); g.arc(32, y + 32, 12, 0, Math.PI * 2); g.fill();
    g.fillStyle = bg === '#ffffff' || bg === '#fef9e7' || bg === '#f4d03f' ? '#1a1a1a' : '#ffffff';
    g.font = `bold 34px 'Noto Sans Bengali','Nirmala UI','Vrinda','Shonar Bangla',sans-serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(t, cw / 2 + 30, y + ch / 2 + 2);
    // sag creases and dust
    for (let k = 0; k < 5; k++) { g.fillStyle = `rgba(0,0,0,${0.04 + r() * 0.06})`; g.fillRect(70 + r() * 420, y, 2 + r() * 6, ch); }
  });
  const tex = toTex(c, false, aniso);
  return { tex, rows };
}

const SIGN_COLORS = ['#c8102e', '#006a4e', '#1d4e9e', '#f2b705', '#e85d04', '#5a189a', '#0b7a75', '#222222'];
const GENERIC_SIGNS = [
  'মুদি দোকান', 'ফার্মেসী', 'হোটেল ও রেস্টুরেন্ট', 'টেলিকম', 'হার্ডওয়্যার', 'ইলেকট্রিক',
  'কনফেকশনারী', 'চা স্টল', 'বস্ত্র বিতান', 'জুয়েলার্স', 'মোবাইল সার্ভিসিং', 'স্টোর',
  'ট্রেডার্স', 'এন্টারপ্রাইজ', 'মিষ্টি ঘর', 'বিরিয়ানি হাউস',
  'ডায়াগনস্টিক সেন্টার', 'কোচিং সেন্টার', 'ডাক্তারের চেম্বার', 'ফ্ল্যাট বিক্রয়', 'টেইলার্স', 'স্যানিটারি',
  'বিকাশ এজেন্ট', 'কাজী অফিস',
];

// A texture atlas of shop signboards: 4 columns x 16 rows.
// Names come from OpenStreetMap where available, otherwise generic words.
export function signAtlas(names, aniso, named = names.length) {
  const cols = 4, rows = 16, cw = 256, ch = 64;
  const c = canvas(cols * cw, rows * ch);
  const g = c.getContext('2d');
  const r = rng(names.length * 31 + 1);
  const list = names.slice(0, named);
  while (list.length < named) list.push(GENERIC_SIGNS[list.length % GENERIC_SIGNS.length]);
  for (let i = 0; list.length < cols * rows; i++) list.push(GENERIC_SIGNS[i % GENERIC_SIGNS.length]);
  list.forEach((name, i) => {
    const x = (i % cols) * cw, y = Math.floor(i / cols) * ch;
    const bg = SIGN_COLORS[Math.floor(r() * SIGN_COLORS.length)];
    g.fillStyle = bg; g.fillRect(x, y, cw, ch);
    g.strokeStyle = 'rgba(255,255,255,0.6)'; g.lineWidth = 3; g.strokeRect(x + 3, y + 3, cw - 6, ch - 6);
    g.fillStyle = bg === '#f2b705' ? '#1a1a1a' : '#ffffff';
    let size = 34;
    g.font = `bold ${size}px 'Noto Sans Bengali','Nirmala UI','Vrinda','Shonar Bangla',sans-serif`;
    while (g.measureText(name).width > cw - 20 && size > 14) {
      size -= 2;
      g.font = `bold ${size}px 'Noto Sans Bengali','Nirmala UI','Vrinda','Shonar Bangla',sans-serif`;
    }
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(name, x + cw / 2, y + ch / 2 + 2);
    // a little weathering
    g.fillStyle = 'rgba(60,50,40,0.18)';
    g.fillRect(x, y + ch - 10, cw, 10);
  });
  const tex = toTex(c, false, aniso);
  return { tex, cols, rows, count: cols * rows };
}

export function waterTexture(aniso) {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  const r = rng(13);
  g.fillStyle = '#5f6156'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 600; i++) {
    g.strokeStyle = `rgba(${150 + r() * 60},${160 + r() * 60},${150 + r() * 40},${0.08 + r() * 0.15})`;
    g.lineWidth = 1 + r();
    const x = r() * 256, y = r() * 256, l = 6 + r() * 24;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + l, y + (r() - 0.5) * 3); g.stroke();
  }
  return toTex(c, true, aniso);
}

export function potholeTexture() {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const r = rng(17);
  g.clearRect(0, 0, 128, 128);
  g.beginPath();
  for (let i = 0; i <= 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    const rad = 40 + r() * 20;
    const x = 64 + Math.cos(a) * rad, y = 64 + Math.sin(a) * rad;
    i ? g.lineTo(x, y) : g.moveTo(x, y);
  }
  g.closePath();
  const grd = g.createRadialGradient(64, 64, 5, 64, 64, 60);
  grd.addColorStop(0, 'rgba(30,26,22,0.95)');
  grd.addColorStop(0.7, 'rgba(60,52,44,0.9)');
  grd.addColorStop(1, 'rgba(110,100,85,0.6)');
  g.fillStyle = grd; g.fill();
  for (let i = 0; i < 300; i++) {
    g.fillStyle = `rgba(${120 + r() * 60},${110 + r() * 50},${90 + r() * 40},0.6)`;
    const a = r() * Math.PI * 2, d = r() * 40;
    g.fillRect(64 + Math.cos(a) * d, 64 + Math.sin(a) * d, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function patchTexture() {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const r = rng(19);
  g.fillStyle = 'rgba(35,35,34,0.92)';
  g.beginPath();
  g.moveTo(8 + r() * 10, 8 + r() * 10);
  g.lineTo(120 - r() * 10, 6 + r() * 10);
  g.lineTo(122 - r() * 10, 120 - r() * 10);
  g.lineTo(6 + r() * 10, 122 - r() * 10);
  g.closePath(); g.fill();
  for (let i = 0; i < 800; i++) {
    const v = 30 + r() * 40;
    g.fillStyle = `rgba(${v},${v},${v},0.5)`;
    g.fillRect(10 + r() * 108, 10 + r() * 108, 2, 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Hazy Dhaka sky: pale washed-out blue overhead fading into dusty beige at
// the horizon, with a soft glow around the sun. v=0 horizon, v=1 zenith.
export function skyTexture() {
  const c = canvas(4, 256);
  const g = c.getContext('2d');
  const grd = g.createLinearGradient(0, 256, 0, 0);
  grd.addColorStop(0, '#d3ccb8');
  grd.addColorStop(0.12, '#d0ccbe');
  grd.addColorStop(0.35, '#bcc3c4');
  grd.addColorStop(0.7, '#a5b6c3');
  grd.addColorStop(1, '#94a9ba');
  g.fillStyle = grd; g.fillRect(0, 0, 4, 256);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Bridge girder side: weathered grey concrete with a white painted band and
// red slogans, as painted along the Buriganga bridges. One tile = 24 m.
export function fasciaTexture(aniso) {
  const c = canvas(1024, 64);
  const g = c.getContext('2d');
  const r = rng(61);
  g.fillStyle = '#8f8b83'; g.fillRect(0, 0, 1024, 64);
  for (let i = 0; i < 4000; i++) { const v = 100 + r() * 60; g.fillStyle = `rgba(${v},${v - 3},${v - 8},0.35)`; g.fillRect(r() * 1024, r() * 64, 2, 2); }
  g.fillStyle = '#ebe7dc'; g.fillRect(0, 6, 1024, 30);
  g.fillStyle = '#b3261e';
  g.font = `bold 24px 'Noto Sans Bengali','Nirmala UI','Vrinda','Shonar Bangla',sans-serif`;
  g.textBaseline = 'middle'; g.textAlign = 'center';
  g.fillText('নদী বাঁচাও, দেশ বাঁচাও', 256, 22);
  g.fillText('বুড়িগঙ্গা পরিষ্কার রাখি', 768, 22);
  // streaks of rain and grime running down from the deck
  for (let i = 0; i < 80; i++) {
    const x = r() * 1024, w = 1 + r() * 4, h = 10 + r() * 54;
    g.fillStyle = `rgba(50,48,42,${0.08 + r() * 0.18})`; g.fillRect(x, 0, w, h);
  }
  return toTex(c, true, aniso);
}

// Paint on a bridge pier: a hand-painted advert block at the waterline.
export function pierTexture(aniso) {
  const c = canvas(256, 256);
  const g = c.getContext('2d');
  const r = rng(67);
  g.fillStyle = '#9a958b'; g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 3000; i++) { const v = 110 + r() * 50; g.fillStyle = `rgba(${v},${v - 2},${v - 8},0.35)`; g.fillRect(r() * 256, r() * 256, 2, 3); }
  g.fillStyle = '#e9c33b'; g.fillRect(0, 176, 256, 64);
  g.fillStyle = '#b3261e';
  g.font = `bold 30px 'Noto Sans Bengali','Nirmala UI','Vrinda','Shonar Bangla',sans-serif`;
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('সেরা সিমেন্ট', 128, 208);
  g.fillStyle = 'rgba(60,70,50,0.6)'; g.fillRect(0, 240, 256, 16); // waterline moss
  for (let i = 0; i < 40; i++) { g.fillStyle = `rgba(55,52,45,${0.1 + r() * 0.2})`; g.fillRect(r() * 256, 0, 2 + r() * 4, 40 + r() * 140); }
  return toTex(c, true, aniso);
}
