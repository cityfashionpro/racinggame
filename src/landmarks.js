// Dhaka's well-known buildings and every mosque, drawn on the footprint that
// OpenStreetMap gives for them. The footprint, height and name come from the
// map; the look (colour, arches, domes, minarets, marble bands) is modelled in
// code from general descriptions of each building. No photo is copied.
import * as THREE from 'three';
import { project } from './geo.js';
import { hash, pointInPoly } from './world.js';

const C = (h) => new THREE.Color(h);
// the famous buildings: matched by name near their spot, or by the spot lying
// inside the footprint
export const LANDMARK_DEFS = [
  { id: 'ahsan', name: 'আহসান মঞ্জিল', lat: 23.70862, lon: 90.40605, re: /ahsan\s*manzil|আহসান\s*মঞ্জিল/i, style: 'ahsan', h: 19 },
  { id: 'paribibi', name: 'লালবাগ কেল্লা', lat: 23.71890, lon: 90.38805, re: /pari\s*bibi|পরী\s*বিবি|lalbagh\s*(fort|kella|qila)|লালবাগ\s*(কেল্লা|দুর্গ)/i, style: 'tomb', h: 10 },
  { id: 'star', name: 'তারা মসজিদ', lat: 23.71530, lon: 90.40140, re: /star\s*mosque|tara\s*masjid|তারা\s*মসজিদ/i, style: 'mosque', star: true, h: 9 },
  { id: 'curzon', name: 'কার্জন হল', lat: 23.72600, lon: 90.40200, re: /curzon|কার্জন/i, style: 'curzon', h: 13 },
  { id: 'baitul', name: 'বায়তুল মোকাররম', lat: 23.72970, lon: 90.41270, re: /baitul\s*mukarram|বায়তুল\s*মোকাররম/i, style: 'cube', h: 30 },
  { id: 'bashundhara', name: 'বসুন্ধরা সিটি', lat: 23.75100, lon: 90.39040, re: /bashundhara\s*city|বসুন্ধরা\s*সিটি/i, style: 'glass', h: 80 },
  { id: 'sangsad', name: 'জাতীয় সংসদ ভবন', lat: 23.76250, lon: 90.37850, re: /sangsad|parliament|সংসদ/i, style: 'kahn', h: 34 },
];
// the Central Shaheed Minar is a monument, not a building: drawn at its spot
export const MINAR = { name: 'কেন্দ্রীয় শহীদ মিনার', lat: 23.72705, lon: 90.39660 };

const MOSQUE_RE = /mosque|masjid|মসজিদ|jame|জামে/i;
export function isMosque(tg) {
  return tg.building === 'mosque' || (tg.amenity === 'place_of_worship' && tg.religion === 'muslim') || ((tg.amenity === 'place_of_worship' || tg.building === 'religious') && MOSQUE_RE.test((tg.name || '') + (tg['name:bn'] || '')));
}

// which landmark (if any) a building footprint is
export function landmarkFor(tg, pts, cx, cz, done) {
  const name = (tg.name || '') + ' ' + (tg['name:bn'] || '') + ' ' + (tg['name:en'] || '');
  for (const L of LANDMARK_DEFS) {
    if (done.has(L.id)) continue;
    const p = L.p || (L.p = project(L.lat, L.lon));
    const d = Math.hypot(p.x - cx, p.z - cz);
    if ((d < 1200 && L.re.test(name)) || (d < 400 && pointInPoly(p.x, p.z, pts))) return L;
  }
  return null;
}

// ---------- geometry into a vertex-coloured batch ----------
export class Shapes {
  constructor(b) { this.b = b; this.m = new THREE.Matrix4(); this.v3 = new THREE.Vector3(); }
  quad(a, b2, c, d, col) { const B = this.b; B.quad(B.v(a.x, a.y, a.z, 0, 0, col), B.v(b2.x, b2.y, b2.z, 0, 0, col), B.v(c.x, c.y, c.z, 0, 0, col), B.v(d.x, d.y, d.z, 0, 0, col)); }
  // a box turned by a matrix (centre at the origin before the turn)
  box(sx, sy, sz, col, matrix) {
    const h = [sx / 2, sy / 2, sz / 2];
    const P = [];
    for (let i = 0; i < 8; i++) { this.v3.set(i & 1 ? h[0] : -h[0], i & 2 ? h[1] : -h[1], i & 4 ? h[2] : -h[2]).applyMatrix4(matrix); P.push({ x: this.v3.x, y: this.v3.y, z: this.v3.z }); }
    for (const [a, b2, c, d] of [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]) this.quad(P[a], P[b2], P[c], P[d], col);
  }
  boxAt(x, y, z, sx, sy, sz, col, yaw = 0) { this.m.makeRotationY(yaw).setPosition(x, y + sy / 2, z); this.box(sx, sy, sz, col, this.m); }
  // a turned shape from a profile of [radius, height] pairs
  lathe(x, z, y, R, H, prof, col, n = 16, col2 = null) {
    const B = this.b, rows = [];
    for (let j = 0; j < prof.length; j++) {
      const row = [];
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2, r = prof[j][0] * R;
        const c = col2 && ((i + j) % 2) ? col2 : col;
        row.push(B.v(x + Math.cos(a) * r, y + prof[j][1] * H, z + Math.sin(a) * r, 0, 0, c));
      }
      rows.push(row);
    }
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < n; i++) B.quad(rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]);
  }
  cyl(x, z, y0, y1, r0, r1, col, n = 10) { this.lathe(x, z, y0, 1, y1 - y0, [[r0, 0], [r1, 1], [0, 1]], col, n); }
  dome(x, z, y, R, col, kind = 'onion', col2 = null) {
    const prof = kind === 'onion'
      ? [[0.86, 0], [1, 0.16], [1.02, 0.32], [0.92, 0.5], [0.7, 0.68], [0.42, 0.82], [0.18, 0.93], [0, 1.02]]
      : [[1, 0], [0.97, 0.25], [0.87, 0.5], [0.71, 0.7], [0.5, 0.87], [0.26, 0.97], [0, 1]];
    const H = kind === 'onion' ? R * 1.35 : R;
    this.lathe(x, z, y, R, H, prof, col, 16, col2);
    // the finial on top
    this.cyl(x, z, y + H * 0.98, y + H * 0.98 + R * 0.35, R * 0.05, R * 0.02, GOLD, 6);
    return H;
  }
  // a cone-topped slim tower: minaret
  minaret(x, z, y0, h, r, col, top) {
    this.cyl(x, z, y0, y0 + h, r * 1.15, r, col, 8);
    for (const k of [0.45, 0.78]) this.cyl(x, z, y0 + h * k, y0 + h * k + 0.4, r * 1.6, r * 1.6, top, 8);
    this.cyl(x, z, y0 + h, y0 + h + 1.4, r * 1.2, r * 1.2, col, 8);
    this.dome(x, z, y0 + h + 1.4, r * 1.3, top, 'onion');
  }
}
const GOLD = C(0xc9a447);

// counter-clockwise footprint, outward normal of each wall, size along its
// main direction
function prep(pts) {
  let area = 0;
  for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a.x * -b.z - b.x * -a.z; }
  if (area < 0) pts = pts.slice().reverse();
  let cx = 0, cz = 0;
  for (const p of pts) { cx += p.x; cz += p.z; }
  cx /= pts.length; cz /= pts.length;
  let best = 0, ang = 0;
  const edges = pts.map((a, i) => {
    const b = pts[(i + 1) % pts.length];
    const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz) || 1;
    if (len > best) { best = len; ang = Math.atan2(dz, dx); }
    // outward for a counter-clockwise ring in (x, -z)
    return { a, b, len, tx: dx / len, tz: dz / len, nx: dz / len, nz: -dx / len };
  });
  // check the normal direction once on the longest wall
  const e0 = edges.reduce((m, e) => (e.len > m.len ? e : m));
  const mx = (e0.a.x + e0.b.x) / 2 + e0.nx * 0.5, mz = (e0.a.z + e0.b.z) / 2 + e0.nz * 0.5;
  if (pointInPoly(mx, mz, pts)) for (const e of edges) { e.nx = -e.nx; e.nz = -e.nz; }
  const ca = Math.cos(ang), sa = Math.sin(ang);
  let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
  for (const p of pts) { const u = (p.x - cx) * ca + (p.z - cz) * sa, v = -(p.x - cx) * sa + (p.z - cz) * ca; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
  // the middle of the bounding box, which for an L or U shape may be outside
  const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
  let ox = cx + um * ca - vm * sa, oz = cz + um * sa + vm * ca;
  if (!pointInPoly(ox, oz, pts)) { ox = cx; oz = cz; }
  return { pts, edges, cx: ox, cz: oz, L: u1 - u0, W: v1 - v0, ang, area: Math.abs(area) / 2 };
}

// walls with rows of openings, bands at floor lines and a flat roof
function walls(S, F, h, wall, opts = {}) {
  const { edges, pts } = F;
  const dark = opts.dark || C(0x2a2522), trim = opts.trim || null;
  const floorH = opts.floorH || 3.6, spacing = opts.spacing || 3.4;
  for (const e of edges) {
    S.quad({ x: e.a.x, y: 0, z: e.a.z }, { x: e.b.x, y: 0, z: e.b.z }, { x: e.b.x, y: h, z: e.b.z }, { x: e.a.x, y: h, z: e.a.z }, wall);
    const off = 0.05;
    const P = (s, y, out = off) => ({ x: e.a.x + e.tx * s + e.nx * out, y, z: e.a.z + e.tz * s + e.nz * out });
    // openings: arched or square, one row per floor
    if (e.len > 2.4 && !opts.noOpenings) {
      const n = Math.max(1, Math.floor(e.len / spacing));
      const step = e.len / n, ww = Math.min(step * (opts.openW || 0.5), 2.4);
      for (let y = opts.firstY ?? 0.6; y + floorH * 0.55 < h - 0.6; y += floorH) {
        const oh = floorH * (opts.openH || 0.62);
        for (let i = 0; i < n; i++) {
          const s = step * (i + 0.5);
          S.quad(P(s - ww / 2, y), P(s + ww / 2, y), P(s + ww / 2, y + oh), P(s - ww / 2, y + oh), dark);
          if (opts.arch) {
            // a pointed arch over the opening
            const B = S.b;
            const r = ww / 2;
            const base = [P(s - r, y + oh), P(s - r * 0.7, y + oh + r * 0.55), P(s, y + oh + r * 0.95), P(s + r * 0.7, y + oh + r * 0.55), P(s + r, y + oh)];
            const ids = base.map((p) => B.v(p.x, p.y, p.z, 0, 0, dark));
            const c = B.v((base[0].x + base[4].x) / 2, y + oh, (base[0].z + base[4].z) / 2, 0, 0, dark);
            for (let k = 0; k < 4; k++) B.tri(c, ids[k], ids[k + 1]);
            if (trim) {
              const t = 0.18;
              for (let k = 0; k < 4; k++) {
                const a1 = base[k], a2 = base[k + 1];
                S.quad({ ...a1, y: a1.y }, { ...a2, y: a2.y }, { ...a2, y: a2.y + t }, { ...a1, y: a1.y + t }, trim);
              }
            }
          }
        }
      }
    }
    // bands at floor lines and under the roof
    if (trim) {
      const bands = opts.bands || [];
      for (const y of bands.concat([h - 0.5])) S.quad(P(0, y, 0.14), P(e.len, y, 0.14), P(e.len, y + 0.35, 0.14), P(0, y + 0.35, 0.14), trim);
    }
    // battlements along the top
    if (opts.merlons) {
      const n = Math.max(1, Math.floor(e.len / 1.6));
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) * (e.len / n);
        const p = P(s, h, -0.2);
        S.boxAt(p.x, h, p.z, 0.8, 1.1, 0.45, wall, -Math.atan2(e.tz, e.tx));
      }
    }
  }
  // the roof
  const contour = pts.map((p) => new THREE.Vector2(p.x, p.z));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const roofCol = opts.roof || wall.clone().multiplyScalar(0.8);
  const ids = pts.map((p) => S.b.v(p.x, h, p.z, 0, 0, roofCol));
  for (const [a, b, c] of tris) S.b.tri(ids[a], ids[b], ids[c]);
}

// convex corners of the footprint (for corner towers)
function corners(F, max) {
  const out = [];
  const n = F.pts.length;
  for (let i = 0; i < n && out.length < max; i++) {
    const p = F.pts[i], a = F.pts[(i + n - 1) % n], b = F.pts[(i + 1) % n];
    const cross = (p.x - a.x) * -(b.z - p.z) - -(p.z - a.z) * (b.x - p.x);
    const d1 = Math.hypot(p.x - a.x, p.z - a.z), d2 = Math.hypot(b.x - p.x, b.z - p.z);
    if (cross > 0 && d1 > 3 && d2 > 3) out.push(p);
  }
  return out;
}

// Draw one special building. Returns the colour and height for its far
// stand-in, or null if it is ordinary.
export function buildSpecial(S, G, raw, tg, id, L, osmHeight) {
  const F = prep(raw);
  const r = hash(id, 31);
  if (!L) {
    // an ordinary mosque: the whole city has hundreds
    const h = osmHeight > 0 ? Math.min(osmHeight, 20) : 7 + Math.floor(r * 3) * 3.4;
    const palette = [[0xf1ede2, 0x2f7d4f], [0xf3efe6, 0xf3efe6], [0xe9efe5, 0x3b8d5b], [0xf2e6cf, 0xffffff], [0xdfe9ef, 0x2f6f8f]];
    const [w, d] = palette[Math.floor(r * palette.length)];
    const wall = C(w), domeCol = C(d);
    walls(S, F, h, wall, { arch: true, trim: C(0x3b8d5b).lerp(wall, 0.4), bands: [3.6], spacing: 3, openW: 0.45 });
    const R = Math.min(F.L, F.W) * 0.3;
    if (R > 1.6) {
      S.cyl(F.cx, F.cz, h, h + R * 0.35, R * 0.95, R * 0.95, wall, 16);
      S.dome(F.cx, F.cz, h + R * 0.35, Math.min(R, 9), domeCol, r < 0.5 ? 'onion' : 'hemi');
    }
    if (F.area > 120) {
      const cs = corners(F, F.area > 900 ? 4 : 1);
      for (const p of cs) S.minaret(p.x + (F.cx - p.x) * 0.06, p.z + (F.cz - p.z) * 0.06, 0, h + 8 + r * 10, 0.9, wall, domeCol);
    }
    return { col: wall, h };
  }
  const h = osmHeight > 0 ? Math.max(osmHeight, L.h * 0.7) : L.h;
  if (L.style === 'ahsan') {
    // the Pink Palace: rose walls, two floors of white-trimmed arches, a
    // great ribbed dome on an octagonal drum in the middle
    const pink = C(0xd88ea0), white = C(0xf4ece6);
    walls(S, F, h, pink, { arch: true, trim: white, bands: [h / 2 - 0.4], floorH: h / 2 - 0.6, firstY: 0.8, spacing: 3.2, openW: 0.62, openH: 0.6 });
    const R = Math.min(9, Math.min(F.L, F.W) * 0.32);
    S.cyl(F.cx, F.cz, h, h + 5, R * 0.85, R * 0.85, pink, 8);
    S.cyl(F.cx, F.cz, h + 4.6, h + 5.1, R * 0.95, R * 0.95, white, 8);
    S.dome(F.cx, F.cz, h + 5, R, pink, 'onion', C(0xc77d90));
    return { col: pink, h };
  }
  if (L.style === 'tomb') {
    // Pari Bibi's tomb in Lalbagh Fort: stone-coloured, corner turrets, one
    // central dome; the fort walls and gates: red brick with battlements
    const isFort = /fort|gate|কেল্লা|দুর্গ|gate/i.test(tg.name || '') && !/pari|পরী/i.test(tg.name || '');
    if (isFort) {
      const red = C(0xa4513a);
      walls(S, F, Math.min(h, 9), red, { arch: true, trim: C(0xd9c7a8), spacing: 4.5, merlons: true });
      return { col: red, h: Math.min(h, 9) };
    }
    const stone = C(0xd8c7a4), copper = C(0xb48a52);
    walls(S, F, h, stone, { arch: true, trim: C(0xefe4cc), floorH: h - 1, spacing: 3.6, openW: 0.55 });
    for (const p of corners(F, 4)) { S.cyl(p.x, p.z, 0, h + 2.5, 1.1, 1.1, stone, 8); S.dome(p.x, p.z, h + 2.5, 1.3, stone, 'onion'); }
    const R = Math.min(F.L, F.W) * 0.3;
    S.cyl(F.cx, F.cz, h, h + 2.5, R, R, stone, 8);
    S.dome(F.cx, F.cz, h + 2.5, R, copper, 'hemi');
    return { col: stone, h };
  }
  if (L.style === 'mosque') {
    // the Star Mosque: white with blue stars, a row of domes
    const wall = C(0xf4f1ec), blue = C(0x2c64b8);
    walls(S, F, h, wall, { arch: true, trim: blue, spacing: 2.6 });
    const n = Math.max(1, Math.min(5, Math.round(F.L / Math.max(4, F.W))));
    const ca = Math.cos(F.ang), sa = Math.sin(F.ang);
    const R = Math.min(F.W * 0.33, F.L / n * 0.4);
    for (let i = 0; i < n; i++) {
      const u = (i - (n - 1) / 2) * (F.L / n);
      const x = F.cx + u * ca, z = F.cz + u * sa;
      const rr = i === (n - 1) / 2 ? R * 1.15 : R;
      S.cyl(x, z, h, h + 1, rr, rr, wall, 16);
      S.dome(x, z, h + 1, rr, wall, 'onion', blue);
    }
    for (const p of corners(F, 4)) S.minaret(p.x, p.z, 0, h + 3, 0.6, wall, blue);
    return { col: wall, h };
  }
  if (L.style === 'curzon') {
    // red brick, white bands and Mughal arches, little domed kiosks on top
    const brick = C(0xa5492f), white = C(0xf2ebe0);
    walls(S, F, h, brick, { arch: true, trim: white, bands: [h / 2], floorH: h / 2 - 0.3, spacing: 3, openW: 0.55 });
    for (const p of corners(F, 6)) { S.cyl(p.x, p.z, h, h + 2.4, 1.2, 1.2, white, 8); S.dome(p.x, p.z, h + 2.4, 1.5, white, 'onion'); }
    return { col: brick, h };
  }
  if (L.style === 'cube') {
    // Baitul Mukarram: a plain white cube, thin dark bands of windows
    const wall = C(0xf1efe9);
    walls(S, F, h, wall, { dark: C(0x3e4650), floorH: 7.5, spacing: 3.2, openW: 0.42, openH: 0.78, firstY: 3, trim: C(0xdedad2), bands: [2.4] });
    return { col: wall, h };
  }
  if (L.style === 'glass') {
    const glass = C(0x3e6e7c);
    walls(S, F, h, glass, { noOpenings: true, trim: C(0xc9d4d8), bands: Array.from({ length: Math.floor(h / 4) }, (_, i) => 4 + i * 4) });
    G.glass = true;
    return { col: glass, h };
  }
  if (L.style === 'kahn') {
    // the National Parliament: grey concrete with white marble lines every
    // metre and a half, and huge round and triangular openings
    const conc = C(0xa8a296), marble = C(0xf3f1ea), dark = C(0x2b2a28);
    walls(S, F, h, conc, { noOpenings: true });
    for (const e of F.edges) {
      const P = (s, y, out) => ({ x: e.a.x + e.tx * s + e.nx * out, y, z: e.a.z + e.tz * s + e.nz * out });
      for (let y = 1.5; y < h; y += 1.5) S.quad(P(0, y, 0.04), P(e.len, y, 0.04), P(e.len, y + 0.16, 0.04), P(0, y + 0.16, 0.04), marble);
      if (e.len < 10) continue;
      const n = Math.max(1, Math.floor(e.len / 18));
      for (let i = 0; i < n; i++) {
        const s = (i + 0.5) * (e.len / n), R = Math.min(5, e.len / n * 0.32), y = h * 0.55;
        const B = S.b, c = P(s, y, 0.07), seg = 18;
        const centre = B.v(c.x, c.y, c.z, 0, 0, dark);
        if ((i + Math.floor(e.len)) % 3 === 2) {
          // a triangle
          const t = [P(s - R, y - R * 0.7, 0.07), P(s + R, y - R * 0.7, 0.07), P(s, y + R, 0.07)].map((p) => B.v(p.x, p.y, p.z, 0, 0, dark));
          B.tri(t[0], t[1], t[2]);
        } else {
          const ring = [];
          for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; const p = P(s + Math.cos(a) * R, y + Math.sin(a) * R, 0.07); ring.push(B.v(p.x, p.y, p.z, 0, 0, dark)); }
          for (let k = 0; k < seg; k++) B.tri(centre, ring[k], ring[k + 1]);
        }
      }
    }
    return { col: conc, h };
  }
  return null;
}

// The Central Shaheed Minar: a stepped white platform, a tall central frame
// of columns bowing forward at the top, two shorter frames on each side, and
// a red sun behind. `face` is the direction (radians) it looks towards.
export function shaheedMinar(S, x, z, face) {
  const white = C(0xf5f3ee), red = C(0xc8102e), m = new THREE.Matrix4(), q = new THREE.Matrix4();
  const fx = -Math.sin(face), fz = -Math.cos(face);
  const rx = Math.cos(face), rz = -Math.sin(face);
  const at = (u, v) => ({ x: x + rx * u + fx * v, z: z + rz * u + fz * v });
  // platform in three steps
  for (let k = 0; k < 3; k++) { const p = at(0, 1 - k * 1.2); S.boxAt(p.x, k * 0.45, p.z, 34 - k * 4, 0.45, 16 - k * 2.4, white, face); }
  const base = 1.35;
  // a frame: two side posts, bars across, a bent head for the middle one
  const frame = (u, height, width, bend, lean) => {
    for (const s of [-1, 1]) {
      const p = at(u + s * width / 2, -1);
      m.makeRotationY(face).setPosition(p.x, base + height / 2, p.z);
      q.makeRotationX(lean); m.multiply(q);
      S.box(0.6, height, 0.6, white, m);
    }
    for (let y = 2; y < height; y += 2.2) { const p = at(u, -1); m.makeRotationY(face).setPosition(p.x, base + y, p.z); S.box(width, 0.18, 0.18, white, m); }
    if (bend) {
      for (const s of [-1, 1]) {
        const p = at(u + s * width / 2, -1 + 1.3);
        m.makeRotationY(face).setPosition(p.x, base + height + 1.05, p.z);
        q.makeRotationX(-0.7); m.multiply(q);
        S.box(0.6, 3, 0.6, white, m);
      }
      const p = at(u, 0.95);
      m.makeRotationY(face).setPosition(p.x, base + height + 2.1, p.z);
      S.box(width + 0.6, 0.5, 0.6, white, m);
    }
  };
  frame(0, 14, 5, true, 0);
  frame(-5.6, 10.5, 2.6, false, -0.05);
  frame(5.6, 10.5, 2.6, false, -0.05);
  frame(-9.6, 8.5, 2.4, false, -0.08);
  frame(9.6, 8.5, 2.4, false, -0.08);
  // the red sun
  const B = S.b, c = at(0, -3.2), seg = 28, Rr = 4.8, cy = base + 8.5;
  const ring = [];
  const mid = B.v(c.x, cy, c.z, 0, 0, red);
  for (let k = 0; k <= seg; k++) { const a = (k / seg) * Math.PI * 2; ring.push(B.v(c.x + rx * Math.cos(a) * Rr, cy + Math.sin(a) * Rr, c.z + rz * Math.cos(a) * Rr, 0, 0, red)); }
  for (let k = 0; k < seg; k++) B.tri(mid, ring[k], ring[k + 1]);
  // its footprint for collisions: the platform
  const w = [at(-17, 9), at(17, 9), at(17, -7), at(-17, -7)];
  return w;
}
