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
export function asphaltTexture(aniso) {
  const c = canvas(256, 512);
  const g = c.getContext('2d');
  const r = rng(7);
  g.fillStyle = '#4a4946';
  g.fillRect(0, 0, 256, 512);
  for (let i = 0; i < 9000; i++) {
    const v = 50 + r() * 50;
    g.fillStyle = `rgba(${v},${v},${v - 4},${0.25 + r() * 0.4})`;
    g.fillRect(r() * 256, r() * 512, 1 + r() * 2, 1 + r() * 2);
  }
  // dusty edges
  const grd = g.createLinearGradient(0, 0, 256, 0);
  grd.addColorStop(0, 'rgba(150,130,100,0.55)');
  grd.addColorStop(0.08, 'rgba(150,130,100,0.0)');
  grd.addColorStop(0.92, 'rgba(150,130,100,0.0)');
  grd.addColorStop(1, 'rgba(150,130,100,0.55)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 512);
  // tyre tracks
  g.fillStyle = 'rgba(25,25,25,0.12)';
  for (const u of [0.18, 0.3, 0.7, 0.82]) g.fillRect(u * 256 - 6, 0, 12, 512);
  // worn white edge lines and a faded centre dash
  g.fillStyle = 'rgba(220,220,210,0.45)';
  g.fillRect(10, 0, 4, 512); g.fillRect(242, 0, 4, 512);
  g.fillStyle = 'rgba(230,230,220,0.5)';
  g.fillRect(126, 0, 4, 200);
  // cracks
  g.strokeStyle = 'rgba(20,20,20,0.5)';
  g.lineWidth = 1;
  for (let i = 0; i < 18; i++) {
    let x = r() * 256, y = r() * 512;
    g.beginPath(); g.moveTo(x, y);
    for (let k = 0; k < 6; k++) { x += (r() - 0.5) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); }
    g.stroke();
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

// Building facade: one tile = 3 m wide x 3 m tall (one floor). White base,
// tinted per building with vertex colours.
export function facadeTexture(aniso) {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  const r = rng(9);
  g.fillStyle = '#e8e4dc'; g.fillRect(0, 0, 128, 128);
  // grime streaks
  for (let i = 0; i < 30; i++) {
    g.fillStyle = `rgba(80,70,60,${0.04 + r() * 0.08})`;
    g.fillRect(r() * 128, 0, 2 + r() * 8, 128);
  }
  // window with grille and frame
  g.fillStyle = '#2b3036'; g.fillRect(30, 30, 68, 58);
  g.fillStyle = 'rgba(120,150,170,0.55)'; g.fillRect(34, 34, 60, 50);
  g.strokeStyle = '#555'; g.lineWidth = 2;
  for (let x = 40; x < 94; x += 9) { g.beginPath(); g.moveTo(x, 34); g.lineTo(x, 84); g.stroke(); }
  // sunshade ledge
  g.fillStyle = '#b9b3a6'; g.fillRect(24, 24, 80, 6);
  // floor slab line
  g.fillStyle = 'rgba(90,85,80,0.6)'; g.fillRect(0, 122, 128, 6);
  return toTex(c, true, aniso);
}

// Ground floor shutters for shops.
export function shutterTexture(aniso) {
  const c = canvas(128, 128);
  const g = c.getContext('2d');
  g.fillStyle = '#7d8288'; g.fillRect(0, 0, 128, 128);
  for (let y = 0; y < 128; y += 4) {
    g.fillStyle = y % 8 ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.18)';
    g.fillRect(0, y, 128, 2);
  }
  g.fillStyle = 'rgba(40,30,20,0.25)'; g.fillRect(0, 100, 128, 28);
  return toTex(c, true, aniso);
}

const SIGN_COLORS = ['#c8102e', '#006a4e', '#1d4e9e', '#f2b705', '#e85d04', '#5a189a', '#0b7a75', '#222222'];
const GENERIC_SIGNS = [
  'মুদি দোকান', 'ফার্মেসী', 'হোটেল ও রেস্টুরেন্ট', 'টেলিকম', 'হার্ডওয়্যার', 'ইলেকট্রিক',
  'কনফেকশনারী', 'চা স্টল', 'বস্ত্র বিতান', 'জুয়েলার্স', 'মোবাইল সার্ভিসিং', 'স্টোর',
  'ট্রেডার্স', 'এন্টারপ্রাইজ', 'মিষ্টি ঘর', 'বিরিয়ানি হাউস',
];

// A texture atlas of shop signboards: 4 columns x 16 rows.
// Names come from OpenStreetMap where available, otherwise generic words.
export function signAtlas(names, aniso) {
  const cols = 4, rows = 16, cw = 256, ch = 64;
  const c = canvas(cols * cw, rows * ch);
  const g = c.getContext('2d');
  const r = rng(names.length * 31 + 1);
  const list = names.slice(0, cols * rows);
  while (list.length < cols * rows) list.push(GENERIC_SIGNS[list.length % GENERIC_SIGNS.length]);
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
  g.fillStyle = '#3d4a45'; g.fillRect(0, 0, 256, 256);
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
