// আসল ম্যাপের গ্রাম: ব্যবহারকারীর দেওয়া জায়গাকে মাঝখানে রেখে চারপাশে প্রায় ৫ কিমি।
// Roads, rivers and canals, ponds, buildings and land use: © OpenStreetMap contributors, ODbL 1.0
// (fetched from the Overpass API in the player's browser and kept in the browser's cache).
// Ground height: Terrain Tiles on AWS Open Data (Mapzen; SRTM and other public sources).
// Trees and water: ESA WorldCover 2021 (© ESA WorldCover project / Contains modified Copernicus Sentinel
// data (2021) processed by ESA WorldCover consortium), CC BY 4.0.
// No Google map content is used anywhere.
import * as THREE from 'three';
import { Field } from './nav.js?v=25';

export const CENTER = { lat: 23.127664, lon: 90.337887 };
export const HALF = 2600; // metres from the centre to each edge: about 5 km across
export const CORE = 420; // the villagers live inside this square (half size)
const R_LAT = 110574, R_LON = 111320 * Math.cos((CENTER.lat * Math.PI) / 180);
export const project = (lat, lon) => [(lon - CENTER.lon) * R_LON, -(lat - CENTER.lat) * R_LAT];
const RES = 4, NR = (2 * HALF) / RES; // land masks: 4 m cells
const ES = 20, NE = (2 * HALF) / ES + 1; // ground height grid: 20 m

const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];
export const CREDIT_HTML = 'ম্যাপ ডেটা © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a> (ODbL) · মাটির উচ্চতা: <a href="https://registry.opendata.aws/terrain-tiles/" target="_blank" rel="noopener">Terrain Tiles</a>, Mapzen ও AWS Open Data (SRTM সহ) · গাছপালা আর জলাশয়: <a href="https://esa-worldcover.org/" target="_blank" rel="noopener">ESA WorldCover 2021</a> © ESA WorldCover project, Copernicus Sentinel ডেটা থেকে, CC BY 4.0';

// the whole area as an island: a coastline that wanders between about 2.2 and 2.5 km from the middle
const ISLE = [2330, [[92, 3, 1.1], [58, 5, 2.3], [34, 9, 0.4], [18, 14, 2.9]]];
export function coastR(th) { let r = ISLE[0]; for (const [a, k, p] of ISLE[1]) r += a * Math.sin(k * th + p); return r; }
// the airport, on the open paddy north of the village. The place was picked with tools/port_search.mjs:
// the flattest stretch with the fewest houses, ponds, rivers and trees in the way, a short drive from the
// tunnel's north end. u runs along the runway (east), v across it (south, toward the village); the
// grounds run from U0 to U1 and V0 to V1, and the road from the tunnel comes in at the gate
export const PORT = { x: 0, z: -1680, ang: 0, U0: -850, U1: 850, V0: -110, V1: 260, gate: [-90, 254] };
const sstep = (t) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
const bboxDeg = () => [CENTER.lat - HALF / R_LAT, CENTER.lon - HALF / R_LON, CENTER.lat + HALF / R_LAT, CENTER.lon + HALF / R_LON];

async function cached(key, make) {
  let cache = null;
  const req = new Request(new URL('./__real/' + key, location.href).href);
  try { cache = await caches.open('village-real-v1'); const hit = await cache.match(req); if (hit) return await hit.arrayBuffer(); } catch (e) { cache = null; }
  const buf = await make();
  try { if (cache) await cache.put(req, new Response(buf)); } catch (e) { /* cache full: fine */ }
  return buf;
}
async function fetchT(url, opts, ms) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), ms);
  try { return await fetch(url, { ...opts, signal: c.signal }); } finally { clearTimeout(t); }
}

// ---------- OpenStreetMap ----------
// one-off helper: the parsed real map in a small form, to be saved into data/osm-lite.json
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const n = pts.length - 1;
  if (n > 3 && Math.hypot(pts[0][0] - pts[n][0], pts[0][1] - pts[n][1]) < 0.01) { const m = n >> 1; return [...simplify(pts.slice(0, m + 1), tol).slice(0, -1), ...simplify(pts.slice(m), tol)]; }
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const st = [[0, pts.length - 1]];
  while (st.length) {
    const [a, b] = st.pop(); let md = 0, mi = -1;
    const [ax, az] = pts[a], [bx, bz] = pts[b], dx = bx - ax, dz = bz - az, L = Math.hypot(dx, dz) || 1;
    for (let i = a + 1; i < b; i++) { const d = Math.abs((pts[i][0] - ax) * dz - (pts[i][1] - az) * dx) / L; if (d > md) { md = d; mi = i; } }
    if (md > tol) { keep[mi] = 1; st.push([a, mi], [mi, b]); }
  }
  return pts.filter((p, i) => keep[i]);
}
function exportLite(d) {
  const F = (pts) => simplify(pts, 1.2).flatMap((p) => [Math.round(p[0]), Math.round(p[1])]);
  const out = {
    r: d.roads.map((r) => [r.w, r.cls, r.paved, r.bridge ? 1 : 0, r.name || '', r.kind || '', F(r.pts)]),
    v: d.rivers.map((r) => [r.w, r.kind || '', r.name || '', F(r.pts)]),
    w: d.water.map((w) => [w.name || '', w.rings.map(F), (w.holes || []).map(F)]),
    b: d.buildings.map((b) => [b.h, b.big ? 1 : 0, b.kind || '', b.mosque ? 1 : 0, b.name || '', F(b.ring)]),
    l: d.land.map((a) => [a.kind, a.rings.map(F), (a.holes || []).map(F)]),
    p: d.pois.map((o) => [Math.round(o.x), Math.round(o.z), o.kind || '', o.name || '', o.religion || '']),
    c: d.places.map((o) => [Math.round(o.x), Math.round(o.z), o.kind || '', o.name || '']),
  };
  const pre = document.createElement('pre'); pre.id = 'osmlite'; pre.style.cssText = 'white-space:pre-wrap;word-break:break-all;font-size:9px;position:fixed;inset:0;z-index:999;background:#fff;color:#000;overflow:auto;margin:0';
  pre.textContent = JSON.stringify(out); document.body.appendChild(pre);
}
async function loadOSM(status) {
  const bb = bboxDeg().map((v) => v.toFixed(5)).join(',');
  const q = `[out:json][timeout:150][maxsize:536870912];
(
  way[highway](${bb}); way[building](${bb}); way[waterway](${bb});
  way[natural](${bb}); way[landuse](${bb}); way[leisure](${bb}); way[amenity](${bb});
  relation[type=multipolygon][natural](${bb}); relation[type=multipolygon][landuse](${bb});
  relation[type=multipolygon][water](${bb}); relation[type=multipolygon][waterway](${bb});
  relation[type=multipolygon][building](${bb}); relation[type=multipolygon][amenity](${bb});
  node[place][name](${bb}); node[amenity][name](${bb});
);
out geom(${bb});`;
  const key = `osm-${CENTER.lat}-${CENTER.lon}-${HALF}-v1.json`;
  const buf = await cached(key, async () => {
    let last;
    const good = localStorage.getItem('village-overpass');
    const order = good && MIRRORS.includes(good) ? [good, ...MIRRORS.filter((m) => m !== good)] : MIRRORS;
    for (const url of order) {
      try {
        status(`আসল ম্যাপ আনছি: রাস্তা, নদী, বাড়ি... (${new URL(url).host})`);
        const r = await fetchT(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'data=' + encodeURIComponent(q) }, 170000);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const b = await r.arrayBuffer();
        const head = new TextDecoder().decode(b.slice(0, 400));
        if (!head.includes('"elements"')) throw new Error('bad reply');
        localStorage.setItem('village-overpass', url);
        return b;
      } catch (e) { last = e; }
    }
    // the main OpenStreetMap server, when every Overpass server is busy
    try { return await osmApi(status); } catch (e) { last = e; }
    throw last || new Error('no map server');
  });
  return JSON.parse(new TextDecoder().decode(buf));
}
// the same data from the OpenStreetMap API's map call, turned into the Overpass "out geom" form
async function osmApi(status) {
  const [s, w, n, e] = bboxDeg();
  status('আসল ম্যাপ আনছি: রাস্তা, নদী, বাড়ি... (openstreetmap.org)');
  const r = await fetchT(`https://api.openstreetmap.org/api/0.6/map.json?bbox=${w.toFixed(5)},${s.toFixed(5)},${e.toFixed(5)},${n.toFixed(5)}`, {}, 150000);
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json(), nodes = new Map(), ways = new Map(), out = [];
  const want = (t) => t && (t.highway || t.building || t.waterway || t.natural || t.landuse || t.leisure || t.amenity || t.water);
  for (const el of j.elements) if (el.type === 'node') nodes.set(el.id, el);
  for (const el of j.elements) if (el.type === 'way') {
    const geometry = el.nodes.map((id) => nodes.get(id)).filter(Boolean).map((q) => ({ lat: q.lat, lon: q.lon }));
    ways.set(el.id, geometry);
    if (want(el.tags)) out.push({ type: 'way', id: el.id, tags: el.tags, geometry });
  }
  for (const el of j.elements) {
    if (el.type === 'node' && el.tags && el.tags.name && (el.tags.place || el.tags.amenity)) out.push(el);
    if (el.type === 'relation' && el.tags && el.tags.type === 'multipolygon' && want(el.tags)) out.push({ type: 'relation', id: el.id, tags: el.tags, members: (el.members || []).map((m) => ({ type: m.type, ref: m.ref, role: m.role, geometry: m.type === 'way' ? ways.get(m.ref) || [] : undefined })) });
  }
  return new TextEncoder().encode(JSON.stringify({ elements: out })).buffer;
}
// a river cut off at the map's edge can come as two bank lines, each open: join them end to end into
// one shape, so it is not filled as two wedges reaching across the fields
function joinOpen(rings) {
  const open = rings.filter((r) => r.length > 2 && Math.hypot(r[0][0] - r[r.length - 1][0], r[0][1] - r[r.length - 1][1]) > 30);
  if (open.length < 2) return rings;
  const shut = rings.filter((r) => !open.includes(r)), left = open.slice(1); let ring = [...open[0]];
  while (left.length) {
    const e = ring[ring.length - 1]; let bi = 0, rev = false, bd = 1e18;
    left.forEach((r, i) => { const a = Math.hypot(r[0][0] - e[0], r[0][1] - e[1]), z = Math.hypot(r[r.length - 1][0] - e[0], r[r.length - 1][1] - e[1]); if (a < bd) { bd = a; bi = i; rev = false; } if (z < bd) { bd = z; bi = i; rev = true; } });
    const r = left.splice(bi, 1)[0]; ring = ring.concat(rev ? [...r].reverse() : r);
  }
  return [...shut, ring];
}
// the real map kept with the game (data/osm-lite.json), so it never depends on a map server
function fromLite(L) {
  const P = (f) => { const o = []; for (let i = 0; i + 1 < f.length; i += 2) o.push([f[i], f[i + 1]]); return o; };
  const d = { roads: [], rivers: [], water: [], buildings: [], land: [], pois: [], places: [] };
  for (const [w, cls, paved, br, name, kind, f] of L.r) d.roads.push({ pts: P(f), w, cls, paved, bridge: !!br, name, kind });
  for (const [w, kind, name, f] of L.v) d.rivers.push({ pts: P(f), w, kind, name });
  for (const [name, rings, holes] of L.w) { const R2 = joinOpen(rings.map(P)); d.water.push({ rings: R2, holes: holes.map(P), area: R2.reduce((a, r) => a + Math.abs(ringArea(r)), 0), name }); }
  for (const [h, big, kind, mosque, name, f] of L.b) { const ring = P(f); d.buildings.push({ ring, area: Math.abs(ringArea(ring)), h, big: !!big, kind, mosque: !!mosque, name, c: centroid(ring) }); }
  for (const [kind, rings, holes] of L.l) d.land.push({ rings: rings.map(P), holes: holes.map(P), kind, col: LAND[kind] });
  for (const [x, z, kind, name, religion] of L.p) d.pois.push({ x, z, kind, name, religion: religion || undefined });
  for (const [x, z, kind, name] of L.c) d.places.push({ x, z, kind, name });
  return d;
}
async function loadLite() {
  try { const r = await fetch(new URL('../data/osm-lite.json', import.meta.url), { cache: 'no-cache' }); if (!r.ok) return null; return fromLite(await r.json()); } catch (e) { return null; }
}

// what covers the land (trees, water, open fields), from ESA WorldCover 2021 at 10 m, kept with the
// game in data/cover.png: 0 open land, 85 trees or shrubs, 170 water or wetland, 255 built-up
const CC = 10, NCV = (2 * HALF) / CC;
async function loadCover() {
  try {
    const r = await fetch(new URL('../data/cover.png?v=25', import.meta.url)); if (!r.ok) return null;
    const bmp = await createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
    const c = document.createElement('canvas'); c.width = c.height = NCV; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
    const d = g.getImageData(0, 0, NCV, NCV).data, out = new Uint8Array(NCV * NCV);
    for (let i = 0; i < out.length; i++) out[i] = Math.round(d[i * 4] / 85);
    return out;
  } catch (e) { console.warn('cover', e); return null; }
}

// ---------- ground height ----------
async function loadElevation(status) {
  const Z = 13, n = 2 ** Z;
  const tx = (lon) => ((lon + 180) / 360) * n;
  const ty = (lat) => { const r = (lat * Math.PI) / 180; return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n; };
  const [s, w, nn, e] = bboxDeg();
  const x0 = Math.floor(tx(w)), x1 = Math.floor(tx(e)), y0 = Math.floor(ty(nn)), y1 = Math.floor(ty(s));
  const tiles = new Map();
  status('মাটির উঁচু-নিচু আনছি...');
  const jobs = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    jobs.push((async () => {
      try {
        // the tiles for this place are kept with the game in data/dem; the server only as a fallback
        const buf = await cached(`dem-${Z}-${x}-${y}.png`, async () => { for (const u of [new URL(`../data/dem/${Z}-${x}-${y}.png`, import.meta.url).href, `https://elevation-tiles-prod.s3.amazonaws.com/terrarium/${Z}/${x}/${y}.png`]) { try { const r = await fetchT(u, { mode: 'cors' }, 30000); if (r.ok) return r.arrayBuffer(); } catch (e) { /* next */ } } throw new Error('no elevation tile'); });
        const bmp = await createImageBitmap(new Blob([buf], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
        const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bmp, 0, 0);
        const d = g.getImageData(0, 0, 256, 256).data, h = new Float32Array(65536);
        for (let i = 0; i < 65536; i++) h[i] = d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768;
        tiles.set(x + ',' + y, h);
      } catch (err) { console.warn('elevation tile', x, y, err); }
    })());
  }
  await Promise.all(jobs);
  const E = new Float32Array(NE * NE);
  if (!tiles.size) return { E, ok: false };
  const px = (gx, gy) => { const t = tiles.get(Math.floor(gx / 256) + ',' + Math.floor(gy / 256)); if (!t) return NaN; return t[(Math.min(255, Math.floor(gy) & 255)) * 256 + (Math.floor(gx) & 255)]; };
  let sum = 0, cnt = 0;
  for (let j = 0; j < NE; j++) for (let i = 0; i < NE; i++) {
    const x = -HALF + i * ES, z = -HALF + j * ES;
    const lat = CENTER.lat - z / R_LAT, lon = CENTER.lon + x / R_LON;
    const gx = tx(lon) * 256 - 0.5, gy = ty(lat) * 256 - 0.5, fx = Math.floor(gx), fy = Math.floor(gy), ax = gx - fx, ay = gy - fy;
    const a = px(fx, fy), b = px(fx + 1, fy), c = px(fx, fy + 1), d = px(fx + 1, fy + 1);
    const v = (a * (1 - ax) + b * ax) * (1 - ay) + (c * (1 - ax) + d * ax) * ay;
    E[j * NE + i] = v; if (v === v) { sum += v; cnt++; }
  }
  const mean = cnt ? sum / cnt : 0;
  for (let k = 0; k < E.length; k++) if (E[k] !== E[k]) E[k] = mean;
  // the radar sees treetops and roofs as bumps: smooth it into gentle land
  const tmp = new Float32Array(E.length), R = 3;
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < NE; j++) for (let i = 0; i < NE; i++) { let s2 = 0, c2 = 0; for (let d = -R; d <= R; d++) { const ii = i + d; if (ii < 0 || ii >= NE) continue; s2 += E[j * NE + ii]; c2++; } tmp[j * NE + i] = s2 / c2; }
    for (let j = 0; j < NE; j++) for (let i = 0; i < NE; i++) { let s2 = 0, c2 = 0; for (let d = -R; d <= R; d++) { const jj = j + d; if (jj < 0 || jj >= NE) continue; s2 += tmp[jj * NE + i]; c2++; } E[j * NE + i] = s2 / c2; }
  }
  const sorted = Float32Array.from(E).sort(), base = sorted[Math.floor(sorted.length * 0.1)];
  for (let k = 0; k < E.length; k++) E[k] -= base;
  return { E, ok: true, range: [sorted[0] - base, sorted[sorted.length - 1] - base] };
}


// dust and gravel over a joint between two roads: rows run along the road (v), columns across it (u)
function seamTexture(sm, TW, TH) {
  const a = sm.colors.a, b = sm.colors.b, d = new Uint8Array(TW * TH * 4);
  const hsh = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); };
  const vn = (x, y) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), w = g * g * (3 - 2 * g); return (hsh(i, j) * (1 - u) + hsh(i + 1, j) * u) * (1 - w) + (hsh(i, j + 1) * (1 - u) + hsh(i + 1, j + 1) * u) * w; };
  const fbm = (x, y) => vn(x, y) * 0.5 + vn(x * 2.03, y * 2.03) * 0.3 + vn(x * 4.1, y * 4.1) * 0.2;
  const ss = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
  const L = sm.to - sm.from, W = sm.w, [k0, k1] = sm.solid;
  for (let y = 0; y < TH; y++) for (let x = 0; x < TW; x++) {
    const s = sm.from + (y / (TH - 1)) * L, w = (x / (TW - 1)) * W; // metres along and across
    const n = fbm(w * 0.9, s * 0.9), n2 = fbm(w * 3.7 + 9, s * 3.7 + 4), sp = hsh(x * 1.7, y * 2.3);
    // how much dust: full over the joint, fading out on both sides in blotches
    let cover = s < k0 ? ss(sm.from, k0, s) : s > k1 ? 1 - ss(k1, sm.to, s) : 1;
    cover *= ss(0, 1.6, w) * ss(0, 1.6, W - w);
    let al = ss(0.0, 0.3, cover * 1.15 - (1 - n) * 0.6) * (0.72 + 0.28 * n2);
    if (s > k1) al *= 0.55 + 0.45 * ss(0.35, 0.65, n2 + (1 - (s - k1) / (sm.to - k1)) * 0.3); // thinner dust on the asphalt
    // colour: the tunnel road's grey-brown, turning to dusty asphalt towards the road
    const t = ss(k0, sm.to, s) * 0.75, sh = 0.82 + n2 * 0.3 + (sp > 0.93 ? 0.18 : sp < 0.06 ? -0.22 : 0);
    const o = (y * TW + x) * 4;
    for (let c = 0; c < 3; c++) d[o + c] = Math.max(0, Math.min(255, (a[c] * (1 - t) + b[c] * t) * sh));
    d[o + 3] = Math.round(Math.max(0, Math.min(1, al)) * 255);
  }
  return d;
}

// ---------- parsing ----------
const ROAD = {
  motorway: [12, 2], trunk: [10, 2], primary: [8, 2], secondary: [7, 2], tertiary: [6, 2], unclassified: [4.5, 1], residential: [4, 1],
  living_street: [3.5, 1], service: [3, 0], road: [4, 1], track: [3, 0], pedestrian: [3, 1], path: [1.6, 0], footway: [1.6, 0], cycleway: [2, 0], bridleway: [2, 0], steps: [1.5, 1],
};
const PAVED = /asphalt|paved|concrete|paving|sett|brick|cobble|chipseal/i, UNPAVED = /unpaved|dirt|earth|ground|grass|sand|mud|gravel|compacted/i;
const WATERWAY_W = { river: 35, canal: 10, stream: 5, drain: 2.5, ditch: 2, tidal_channel: 12 };
const LAND = {
  farmland: '#97b85a', meadow: '#8cbf5c', grass: '#86b957', village_green: '#7fb655', recreation_ground: '#7dbb55', greenfield: '#93b85f', allotments: '#8fae55',
  residential: '#7f9b55', farmyard: '#9a9c62', orchard: '#5e8a3c', forest: '#4b7232', wood: '#4b7232', scrub: '#6b8c45', plant_nursery: '#6f9a48', grassland: '#8cbf5c',
  wetland: '#6e9986', sand: '#cdbb8c', beach: '#d4c391', bare_rock: '#b8ad98', industrial: '#a5958a', commercial: '#b09a8c', retail: '#b09a8c', brownfield: '#a39a83',
  cemetery: '#88a679', religious: '#a7a585', construction: '#b5a487', quarry: '#b0a38d', pitch: '#79bd54', park: '#7cbb57', playground: '#a9b56e', garden: '#76ab4e',
};
const ROOFS = [['#a9b2b5', 45], ['#8d5d3f', 25], ['#7d878c', 15], ['#5f8a8b', 8], ['#a24d3c', 7]];
const WALLS = { tin: '#98a0a2', brick: '#a3573a', plaster: '#d9cfb8', mud: '#a9845a', bamboo: '#b9a271' };

function runs(geom) {
  const out = []; let cur = [];
  for (const p of geom || []) { if (!p) { if (cur.length > 1) out.push(cur); cur = []; continue; } cur.push(project(p.lat, p.lon)); }
  if (cur.length > 1) out.push(cur);
  return out;
}
const near2 = (a, b) => Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
function joinRings(lines) {
  const pool = lines.map((l) => l.slice()), rings = [];
  while (pool.length) {
    let r = pool.pop(), grew = true;
    while (grew && !near2(r[0], r[r.length - 1])) {
      grew = false;
      for (let i = 0; i < pool.length; i++) {
        const l = pool[i], a = r[0], b = r[r.length - 1];
        if (near2(b, l[0])) r = r.concat(l.slice(1)); else if (near2(b, l[l.length - 1])) r = r.concat(l.slice().reverse().slice(1));
        else if (near2(a, l[l.length - 1])) r = l.concat(r.slice(1)); else if (near2(a, l[0])) r = l.slice().reverse().concat(r.slice(1));
        else continue;
        pool.splice(i, 1); grew = true; break;
      }
    }
    if (r.length > 2) rings.push(r);
  }
  return rings;
}
const ringArea = (r) => { let a = 0; for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] - r[i][0]) * (r[j][1] + r[i][1]); return a / 2; };
const centroid = (r) => { let x = 0, z = 0; for (const p of r) { x += p[0]; z += p[1]; } return [x / r.length, z / r.length]; };
function inRing(r, x, z) { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const a = r[i], b = r[j]; if ((a[1] > z) !== (b[1] > z) && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) c = !c; } return c; }
const nameOf = (t) => t['name:bn'] || t.name || t['name:en'] || '';

function parse(osm) {
  const out = { roads: [], buildings: [], water: [], rivers: [], land: [], pois: [], places: [] };
  const water = (t) => t.natural === 'water' || t.water || t.waterway === 'riverbank' || t.landuse === 'reservoir' || t.landuse === 'basin' || t.landuse === 'aquaculture' || t.natural === 'bay';
  const addArea = (rings, t, holes = []) => {
    if (water(t)) { out.water.push({ rings, holes, area: rings.reduce((s, r) => s + Math.abs(ringArea(r)), 0), name: nameOf(t) }); return; }
    if (t.building) { for (const r of rings) addBuilding(r, t); return; }
    const kind = t.landuse || t.leisure || t.natural || '';
    if (LAND[kind]) out.land.push({ rings, holes, kind, col: LAND[kind] });
    if (t.amenity) { const c = centroid(rings[0]); out.pois.push({ x: c[0], z: c[1], kind: t.amenity, name: nameOf(t), ring: rings[0], religion: t.religion }); }
    if (t.leisure === 'pitch' || t.leisure === 'playground') { const c = centroid(rings[0]); out.pois.push({ x: c[0], z: c[1], kind: t.leisure, ring: rings[0], area: Math.abs(ringArea(rings[0])) }); }
  };
  const addBuilding = (r, t) => {
    if (near2(r[0], r[r.length - 1])) r = r.slice(0, -1);
    if (r.length < 3) return;
    const area = Math.abs(ringArea(r)); if (area < 4) return;
    const lv = parseFloat(t['building:levels']), hh = parseFloat(t.height);
    const big = lv >= 2 || /school|college|apartments|commercial|mosque|hospital|office|public|government|retail|industrial|university/i.test(t.building) || t.amenity === 'place_of_worship';
    const h = hh > 1 ? hh : lv > 0 ? lv * 3.1 + 0.4 : area < 60 ? 2.9 : area < 200 ? 3.4 : 4.6;
    out.buildings.push({ ring: r, area, h, big, kind: t.building, mosque: t.amenity === 'place_of_worship' || t.building === 'mosque', name: nameOf(t), c: centroid(r) });
    if (t.amenity) { const c = centroid(r); out.pois.push({ x: c[0], z: c[1], kind: t.amenity, name: nameOf(t), ring: r, religion: t.religion }); }
  };
  for (const el of osm.elements || []) {
    const t = el.tags || {};
    if (el.type === 'node') {
      const [x, z] = project(el.lat, el.lon);
      if (t.place) out.places.push({ x, z, name: nameOf(t), kind: t.place });
      if (t.amenity) out.pois.push({ x, z, kind: t.amenity, name: nameOf(t), religion: t.religion });
      continue;
    }
    if (el.type === 'way') {
      const geom = el.geometry || [], closed = geom.length > 3 && geom[0] && geom[geom.length - 1] && geom[0].lat === geom[geom.length - 1].lat && geom[0].lon === geom[geom.length - 1].lon && !geom.includes(null);
      const R = runs(geom);
      if (!R.length) continue;
      if (t.highway && ROAD[t.highway.replace('_link', '')] && t.area !== 'yes') {
        const [w, cls] = ROAD[t.highway.replace('_link', '')], s = t.surface || '';
        const paved = PAVED.test(s) ? 1 : UNPAVED.test(s) ? 0 : cls === 2 ? 1 : cls === 1 ? 0.5 : 0;
        for (const pts of R) out.roads.push({ pts, w: parseFloat(t.width) > 1 ? Math.min(14, parseFloat(t.width)) : w, cls, paved, bridge: t.bridge && t.bridge !== 'no', name: nameOf(t), kind: t.highway });
      } else if (t.waterway && WATERWAY_W[t.waterway] && !closed) {
        const w = parseFloat(t.width) > 0.5 ? parseFloat(t.width) : WATERWAY_W[t.waterway];
        for (const pts of R) out.rivers.push({ pts, w, kind: t.waterway, name: nameOf(t) });
      } else if (closed) addArea([R[0]], t);
      else if (water(t) || t.building) addArea(joinRings(R), t);
      continue;
    }
    if (el.type === 'relation') {
      const outer = [], inner = [];
      for (const m of el.members || []) { if (m.type !== 'way') continue; (m.role === 'inner' ? inner : outer).push(...runs(m.geometry)); }
      if (!outer.length) continue;
      addArea(joinRings(outer), t, joinRings(inner));
    }
  }
  return out;
}

// ---------- the world ----------
export class RealWorld {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality; this.bounds = { x0: -HALF, z0: -HALF, x1: HALF, z1: HALF };
    this.model = null; this.bridges = [];
  }

  async load(status) {
    const fresh = new URLSearchParams(location.search).has('exportosm');
    const [lite, dem, cover] = await Promise.all([fresh ? null : loadLite(), loadElevation(status).catch(() => ({ E: new Float32Array(NE * NE), ok: false })), loadCover()]);
    this.fromFile = !!lite; this.cover = cover;
    const osm = lite ? null : await loadOSM(status);
    status('ম্যাপ সাজাচ্ছি...');
    await new Promise((r) => setTimeout(r, 0));
    this.data = lite || parse(osm); this.E = dem.E; this.demOk = dem.ok; this.demRange = dem.range;
    this.smoothRoads(); this.setSea(); this.clipIsland(); this.prepRivers();
    if (new URLSearchParams(location.search).has('exportosm')) exportLite(this.data);
    if (this.data.roads.length + this.data.buildings.length < 5) throw new Error('এই জায়গার ম্যাপে প্রায় কিছুই নেই');
    this.buildMasks();
    // the map has the roads, rivers and canals here but almost no houses: add homesteads along
    // the real roads (made up, not from the map), and a small bazaar, mosque and school by the middle
    this.realBuildings = this.data.buildings.length;
    // the village middle: the road point nearest the chosen place
    let best = null;
    for (const rd of this.data.roads) for (let i = 0; i < rd.pts.length - 1; i++) { const p = rd.pts[i], q = rd.pts[i + 1], dd = Math.hypot(p[0], p[1]); if (Math.hypot(p[0], p[1]) < CORE * 1.5 && (!best || dd < best.d)) best = { d: dd, p, ang: Math.atan2(q[1] - p[1], q[0] - p[0]), w: rd.w, rd }; }
    this.mid = best || { d: 0, p: [0, 0], ang: 0, w: 4 };
    this.cx = Math.round(this.mid.p[0]); this.cz = Math.round(this.mid.p[1]);
    this.buildHash();
    return this;
  }

  // a small canal (khal) along one side of every road, as beside most village roads here: a few metres
  // off the road's edge, with earth crossings every 30 to 45 m so people can get across, broken where
  // it meets another road, a house or the user's models, and running into the real rivers where it meets them
  makeKhals() {
    const r = rng(53), out = [], W = 2.6;
    this.data.roads.forEach((rd, ri) => {
      if (rd.w < 2.5 || rd.bridge || (rd.link && !rd.port)) return;
      const side = (ri * 7 + 3) % 2 ? 1 : -1, off = rd.w / 2 + 1.4 + W / 2; rd.khalSide = side;
      let cur = [], run = 0, gapAt = 30 + r() * 15, gap = 0;
      const flush = () => { if (cur.length > 2) out.push({ pts: cur, w: W }); cur = []; };
      for (let i = 0; i < rd.pts.length - 1; i++) {
        const [ax, az] = rd.pts[i], [bx, bz] = rd.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.5) continue;
        const ux = (bx - ax) / L, uz = (bz - az) / L, nx = -uz * side, nz = ux * side, n = Math.max(1, Math.ceil(L / 4));
        for (let q = 0; q < n; q++) {
          const t = (q / n) * L, x = ax + ux * t + nx * off, z = az + uz * t + nz * off;
          run += L / n;
          if (gap > 0) { gap -= L / n; flush(); continue; }
          if (run > gapAt) { run = 0; gapAt = 30 + r() * 15; gap = 4; flush(); continue; }
          const s = this.mcell(x, z);
          const bad = s < 0 || Math.abs(x) > HALF - 8 || Math.abs(z) > HALF - 8 || this.inModel(x, z, 30) || this.off(x, z, 6) || this.Bm[s] || this.Rm[s] || this.Wm[s];
          if (bad) { if (s >= 0 && this.Wm[s] && cur.length) cur.push([x, z]); flush(); continue; }
          cur.push([x, z]);
        }
      }
      flush();
    });
    this.khals = out;
  }
  // the canals as water laid on the land, just under the roads, with muddy banks painted on the ground
  buildKhals() {
    if (!this.khals || !this.khals.length) return;
    const pos = [];
    for (const kh of this.khals) {
      const hw = kh.w / 2, P = kh.pts; let prev = null;
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)];
        let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        const [x, z] = P[i], l = [x - dz * hw, z + dx * hw], rr = [x + dz * hw, z - dx * hw];
        const Y = (px, pz) => Math.max(this.base(px, pz), (this.surface(px, pz) ?? -1e9)) + 0.045;
        const cur = [l[0], Y(l[0], l[1]), l[1], rr[0], Y(rr[0], rr[1]), rr[1]];
        if (prev) pos.push(prev[0], prev[1], prev[2], cur[0], cur[1], cur[2], prev[3], prev[4], prev[5], prev[3], prev[4], prev[5], cur[0], cur[1], cur[2], cur[3], cur[4], cur[5]);
        prev = cur;
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: '#6aa3a8', roughness: 0.15, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const m = new THREE.Mesh(geo, mat); m.name = 'khal water'; m.receiveShadow = true; this.scene.add(m); this.khalMesh = m;
  }

  // land cover here: 0 open, 1 trees, 2 water, 3 built-up (-1 without the cover file)
  coverAt(x, z) {
    if (!this.cover) return -1;
    const i = Math.floor((x + HALF) / CC), j = Math.floor((z + HALF) / CC);
    return i < 0 || j < 0 || i >= NCV || j >= NCV ? 0 : this.cover[j * NCV + i];
  }
  // share of tree cover within r metres
  treesNear(x, z, r) {
    if (!this.cover) return 0;
    let n = 0, t = 0; for (let dz = -r; dz <= r; dz += CC) for (let dx = -r; dx <= r; dx += CC) { if (dx * dx + dz * dz > r * r) continue; n++; if (this.coverAt(x + dx, z + dz) === 1) t++; }
    return n ? t / n : 0;
  }

  // masks at 4 m: red = water, green = road, blue = building
  buildMasks() {
    const c = document.createElement('canvas'); c.width = c.height = NR; const g = c.getContext('2d', { willReadFrequently: true });
    const k = 1 / RES, P = (p) => [(p[0] + HALF) * k, (p[1] + HALF) * k];
    g.fillStyle = '#000'; g.fillRect(0, 0, NR, NR); g.globalCompositeOperation = 'lighter';
    const poly = (rings, holes, col) => { g.beginPath(); for (const r of [...rings, ...(holes || [])]) { r.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); } g.fillStyle = col; g.fill('evenodd'); };
    const line = (pts, w, col) => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.strokeStyle = col; g.lineWidth = Math.max(1, w * k); g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); };
    for (const w of this.data.water) poly(w.rings, w.holes, '#ff0000');
    for (const r of this.data.rivers) line(r.pts, r.w, '#ff0000');
    // ponds, river edges and wet land that the cover map shows as water
    if (this.cover) { g.fillStyle = '#ff0000'; const s = CC * k; for (let j = 0; j < NCV; j++) for (let i = 0; i < NCV; i++) if (this.cover[j * NCV + i] === 2) g.fillRect(i * s, j * s, s, s); }
    for (const r of this.data.roads) if (r.w >= 2.5) line(r.pts, r.w + 2, '#00ff00');
    for (const b of this.data.buildings) poly([b.ring], null, '#0000ff');
    const d = g.getImageData(0, 0, NR, NR).data;
    // the small canals beside the roads, in a mask of their own
    const K = new Uint8Array(NR * NR);
    if (this.khals && this.khals.length) {
      g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, NR, NR);
      for (const kh of this.khals) line(kh.pts, kh.w + 1, '#ff0000');
      const dk = g.getImageData(0, 0, NR, NR).data; for (let i = 0; i < NR * NR; i++) K[i] = dk[i * 4] > 90 ? 1 : 0;
    }
    this.Km = K;
    const W = new Uint8Array(NR * NR), Rd = new Uint8Array(NR * NR), B = new Uint8Array(NR * NR);
    for (let i = 0; i < NR * NR; i++) { W[i] = d[i * 4] > 110 ? 1 : 0; Rd[i] = d[i * 4 + 1] > 90 ? 1 : 0; B[i] = d[i * 4 + 2] > 90 ? 1 : 0; }
    // a road over water is a bridge or a causeway: keep the water under it, but do not count it as shore
    // distance from the shore inside water (cells), for the river bed
    const D = new Uint8Array(NR * NR), q = [];
    for (let j = 0; j < NR; j++) for (let i = 0; i < NR; i++) { const s = j * NR + i; if (!W[s]) continue; let edge = i === 0 || j === 0 || i === NR - 1 || j === NR - 1; if (!edge) edge = !W[s - 1] || !W[s + 1] || !W[s - NR] || !W[s + NR]; if (edge) { D[s] = 1; q.push(s); } }
    for (let h = 0; h < q.length; h++) { const s = q[h], i = s % NR, j = (s / NR) | 0; for (const n of [s - 1, s + 1, s - NR, s + NR]) { if (n < 0 || n >= NR * NR || !W[n] || D[n]) continue; if ((n === s - 1 && i === 0) || (n === s + 1 && i === NR - 1)) continue; D[n] = Math.min(250, D[s] + 1); q.push(n); } }
    this.Wm = W; this.Dm = D; this.Rm = Rd; this.Bm = B;
    this.waterArea = q.length * RES * RES;
    this.riverLevels();
  }

  buildHash() {
    this.hash = new Map(); const C = 40;
    this.data.buildings.forEach((b, i) => {
      let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of b.ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      b.bb = [x0, z0, x1, z1];
      let base = 1e9; for (const p of b.ring) base = Math.min(base, this.terrain(p[0], p[1]));
      b.base = base; b.top = base + b.h;
      for (let gj = Math.floor(z0 / C); gj <= Math.floor(z1 / C); gj++) for (let gi = Math.floor(x0 / C); gi <= Math.floor(x1 / C); gi++) { const key = gi * 100003 + gj; (this.hash.get(key) || this.hash.set(key, []).get(key)).push(i); }
    });
    this.hashC = C;
  }
  buildingAt(x, z) {
    const L = this.hash.get(Math.floor(x / this.hashC) * 100003 + Math.floor(z / this.hashC)); if (!L) return null;
    for (const i of L) { const b = this.data.buildings[i]; if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue; if (inRing(b.ring, x, z)) return b; }
    return null;
  }

  inCore(x, z, m) { return Math.abs(x - this.cx) < CORE - m && Math.abs(z - this.cz) < CORE - m; }
  inModel(x, z, m) { const M = this.model; return !!M && x > M.x0 - m && x < M.x1 + m && z > M.z0 - m && z < M.z1 + m; }
  freeAt(x, z, r) {
    if (Math.abs(x) > HALF - 30 || Math.abs(z) > HALF - 30 || this.inModel(x, z, r + 25) || this.off(x, z, r + 10)) return false;
    for (let dz = -r; dz <= r; dz += 3) for (let dx = -r; dx <= r; dx += 3) { if (dx * dx + dz * dz > r * r) continue; const s = this.mcell(x + dx, z + dz); if (s < 0 || this.Wm[s] || this.Rm[s] || this.Bm[s] || this.Km[s]) return false; }
    return true;
  }
  addVillages() {
    const r = rng(29), d = this.data, added = [], hs = new Map(), C = 60;
    const hk = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
    const crowded = (x, z, m) => { const gi = Math.floor(x / C), gj = Math.floor(z / C); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const p of hs.get((gi + a) * 100003 + gj + b) || []) if (Math.hypot(p[0] - x, p[1] - z) < m) return true; return false; };
    const mark = (x, z) => { const k = hk(x, z); (hs.get(k) || hs.set(k, []).get(k)).push([x, z]); };
    const rect = (cx, cz, w, dd, ang) => { const c = Math.cos(ang), sn = Math.sin(ang); return [[-w / 2, -dd / 2], [w / 2, -dd / 2], [w / 2, dd / 2], [-w / 2, dd / 2]].map(([lx, lz]) => [cx + lx * c - lz * sn, cz + lx * sn + lz * c]); };
    const house = (cx, cz, w, dd, ang, extra = {}) => { const ring = rect(cx, cz, w, dd, ang); const area = w * dd; added.push({ ring, area, h: extra.h || (area < 60 ? 2.9 : 3.3), big: !!extra.big, kind: extra.kind || 'house', mosque: !!extra.mosque, name: '', c: [cx, cz], synth: true }); };
    // the bazaar, mosque and school by the road point nearest the middle
    const best = this.mid;
    if (best) {
      // the bazaar, mosque and school also stand on the side of the road away from its canal
      const hs = best.rd && best.rd.khalSide ? -best.rd.khalSide : 1;
      const [px, pz] = best.p, ux = Math.cos(best.ang), uz = Math.sin(best.ang), nx = -uz, nz = ux;
      const put = (along, side, fn) => { for (let k = 0; k < 8; k++) { const off = best.w / 2 + side * (12 + k * 4), x = px + ux * along + nx * off, z = pz + uz * along + nz * off; if (this.freeAt(x, z, 8) && !crowded(x, z, 20)) { fn(x, z); mark(x, z); return; } } };
      put(0, hs, (x, z) => { for (let i = -1; i <= 1; i++) house(x + ux * i * 9, z + uz * i * 9, 7, 5, best.ang, { kind: 'shop', h: 3 }); d.pois.push({ x, z, kind: 'marketplace', name: '', synth: true }); });
      put(-55, hs, (x, z) => { house(x, z, 12, 10, best.ang, { mosque: true, big: true, h: 4.2, kind: 'mosque' }); d.pois.push({ x, z, kind: 'place_of_worship', religion: 'muslim', name: '', synth: true }); });
      put(70, hs, (x, z) => { house(x, z, 22, 7, best.ang, { big: true, h: 3.8, kind: 'school' }); d.pois.push({ x, z, kind: 'school', name: '', synth: true }); });
    }
    // homes only along the roads, in tidy rows as on the ground here: every house the same distance back
    // from the road, square to it, facing it, evenly spaced, with gaps of open field between the rows.
    // The homes stand on the side away from the road's canal: home, road, then the canal
    const roads = d.roads.filter((rd) => rd.w >= 2.5 && !rd.bridge && !rd.port);
    const along = (pts) => { const c = [0]; for (let i = 1; i < pts.length; i++) c.push(c[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])); return c; };
    const at = (pts, c, s) => { let i = 1; while (i < pts.length - 1 && c[i] < s) i++; const a = pts[i - 1], b = pts[i], t = Math.max(0, Math.min(1, (s - c[i - 1]) / (c[i] - c[i - 1] || 1))); return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
    const rowRnd = rng(53);
    for (const rd of roads) {
      const pts = rd.pts, c = along(pts), L = c[c.length - 1]; if (L < 40) continue;
      for (const side of [-1, 1]) {
        if (rd.khalSide === side) continue;
        // rows of houses broken by fields: each 140 m block is built up or left open
        for (let s = 14; s < L - 14; ) {
          const p = at(pts, c, s), mid = Math.hypot(p[0] - this.cx, p[1] - this.cz);
          const block = Math.floor(s / 140), built = mid < 700 || rowRnd() < (mid < 1500 ? 0.7 : 0.45);
          const blockEnd = (block + 1) * 140, gap = mid < 700 ? 17 : 21;
          if (!built) { s = blockEnd + 7; continue; }
          for (; s < Math.min(blockEnd, L - 14); s += gap) {
            const p0 = at(pts, c, s - 10), p1 = at(pts, c, s + 10), q = at(pts, c, s);
            const dx = p1[0] - p0[0], dz = p1[1] - p0[1], dl = Math.hypot(dx, dz) || 1, ux = dx / dl, uz = dz / dl;
            // skip tight bends: the house would sit crooked to the road
            const pa = at(pts, c, s - 18), pb = at(pts, c, s + 18), bend = Math.abs(Math.atan2(ux * (pb[1] - q[1]) - uz * (pb[0] - q[0]), ux * (pb[0] - q[0]) + uz * (pb[1] - q[1]))) + Math.abs(Math.atan2(ux * (q[1] - pa[1]) - uz * (q[0] - pa[0]), ux * (q[0] - pa[0]) + uz * (q[1] - pa[1])));
            if (bend > 0.35) continue;
            const nx = -uz * side, nz = ux * side, ang = Math.atan2(uz, ux), W = 9, D = 6.5, off = rd.w / 2 + 6.5 + D / 2;
            const cx = q[0] + nx * off, cz = q[1] + nz * off;
            if (!this.freeAt(cx, cz, 6.5) || crowded(cx, cz, 13)) continue;
            mark(cx, cz); house(cx, cz, W, D, ang, { h: 3.1 });
            // the kitchen hut and the cowshed behind, square to the house
            if (rowRnd() < 0.55) { const bx = cx + nx * 9.5 + ux * (rowRnd() < 0.5 ? -2.5 : 2.5), bz = cz + nz * 9.5 + uz * (rowRnd() < 0.5 ? -2.5 : 2.5); if (this.freeAt(bx, bz, 4)) house(bx, bz, 5, 4, ang, { h: 2.6 }); }
            // now and then a family pond behind the homestead
            if (rowRnd() < 0.12) { const px = cx + nx * 24, pz = cz + nz * 24; if (this.freeAt(px, pz, 11) && !crowded(px, pz, 12)) { d.water.push({ rings: [rect(px, pz, 16, 12, ang)], holes: [], area: 190, name: '', synth: true }); mark(px, pz); } }
          }
          s = Math.max(s, blockEnd) + 7;
        }
      }
    }
    d.buildings.push(...added);
    this.synthHouses = added.length;
  }

  // ---------- heights ----------
  // sea level: a little under the low land near the coast, so the beach meets the water
  setSea() {
    const hs = []; for (let a = 0; a < 360; a += 3) { const th = (a * Math.PI) / 180, R = coastR(th) - 160; hs.push(this.rawElev(Math.cos(th) * R, Math.sin(th) * R)); }
    hs.sort((a, b) => a - b); this.sea = hs[Math.floor(hs.length * 0.25)] - 1.1;
  }
  // ---------- the airport ----------
  portLocal(x, z) { const P = this.port, c = Math.cos(P.ang), s = Math.sin(P.ang), dx = x - P.x, dz = z - P.z; return [dx * c + dz * s, -dx * s + dz * c]; }
  portWorld(u, v) { const P = this.port, c = Math.cos(P.ang), s = Math.sin(P.ang); return [P.x + u * c - v * s, P.z + u * s + v * c]; }
  inPort(x, z, m = 0) { const P = this.port, [u, v] = this.portLocal(x, z); return u > P.U0 - m && u < P.U1 + m && v > P.V0 - m && v < P.V1 + m; }
  // 1 on the airport's level ground, easing to 0 about 70 m outside its fence
  portLevel(x, z) {
    const P = this.port, [u, v] = this.portLocal(x, z);
    const du = Math.max(P.U0 - u, 0, u - P.U1), dv = Math.max(P.V0 - v, 0, v - P.V1);
    return 1 - sstep(Math.hypot(du, dv) / 70);
  }
  // levels the airport's ground and clears it: the roads, ponds, trees and houses in its way go
  prepAirport() {
    const P = { ...PORT }; this.port = null;
    let s = 0, n = 0; const c = Math.cos(P.ang), sn = Math.sin(P.ang);
    for (let u = P.U0; u <= P.U1; u += 25) for (let v = P.V0; v <= P.V1; v += 25) { s += this.rawElev(P.x + u * c - v * sn, P.z + u * sn + v * c); n++; }
    P.y = s / n + 0.35; this.port = P;
    const d = this.data;
    d.roads = this.cutRoads(d.roads, (x, z) => !this.inPort(x, z, 22));
    d.water = d.water.filter((w) => !w.rings.some((r) => r.some((p) => this.inPort(p[0], p[1], 30))));
    d.rivers = d.rivers.filter((r) => !r.pts.some((p) => this.inPort(p[0], p[1], 10)));
    d.buildings = d.buildings.filter((b) => !this.inPort(b.c[0], b.c[1], 30));
    d.pois = d.pois.filter((p) => !this.inPort(p.x, p.z, 30));
    if (this.cover) for (let j = 0; j < NCV; j++) for (let i = 0; i < NCV; i++) { if (this.inPort(-HALF + (i + 0.5) * CC, -HALF + (j + 0.5) * CC, 25)) this.cover[j * NCV + i] = 0; }
    // the buildings people cannot walk through: their tops, in airport coordinates
    this.portSolids = [[-160, -20, 190, 220, 14.2], [114, 126, 209, 221, 30.6], [-405, -355, 125, 175, 12.5]];
    this.buildMasks();
  }
  portSolid(x, z) {
    const [u, v] = this.portLocal(x, z);
    for (const [u0, u1, v0, v1, top] of this.portSolids) if (u > u0 && u < u1 && v > v0 && v < v1) return this.port.y + top;
    return null;
  }

  // metres inland from the coast (negative out at sea)
  coast(x, z) { return coastR(Math.atan2(z, x)) - Math.hypot(x, z); }
  // land the game keeps clear: the sea and the beach, and the airport's grounds
  off(x, z, m = 0) { return this.coast(x, z) < 30 + m || (this.port && this.inPort(x, z, m)); }
  // the island: drop the roads, houses and trees that would be in the sea or on the beach, and cut the
  // roads a little short of the sand
  clipIsland() {
    const d = this.data, keep = (x, z) => this.coast(x, z) > 45;
    d.roads = this.cutRoads(d.roads, keep);
    d.buildings = d.buildings.filter((b) => this.coast(b.c[0], b.c[1]) > 50);
    d.pois = d.pois.filter((p) => this.coast(p.x, p.z) > 60);
    if (this.cover) for (let j = 0; j < NCV; j++) for (let i = 0; i < NCV; i++) { const k = j * NCV + i; if (this.cover[k] !== 2 && this.coast(-HALF + (i + 0.5) * CC, -HALF + (j + 0.5) * CC) < 28) this.cover[k] = 0; }
  }
  // the island's river: the map's line, smoothed into easy bends, 60 m wide, with its water level falling
  // gently from one end to the other (never up a slope), so it reads as one real river from coast to coast
  prepRivers() {
    const d = this.data, RW = 60;
    this.mainRivers = [];
    for (const rv of d.rivers) {
      if (rv.w < 15 || rv.pts.length < 2) continue;
      let P = rv.pts;
      for (let it = 0; it < 4; it++) {
        if (P.length < 3) break;
        const Q = [P[0]];
        for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = Math.min(0.25, 40 / L); if (i > 0) Q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]); if (i < P.length - 2) Q.push([b[0] - (b[0] - a[0]) * t, b[1] - (b[1] - a[1]) * t]); }
        Q.push(P[P.length - 1]); P = Q;
      }
      // every 10 m
      const R = [P[0]];
      for (let i = 0; i < P.length - 1; i++) { const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]), n = Math.max(1, Math.round(L / 10)); for (let k = 1; k <= n; k++) R.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]); }
      // keep the stretch on the island and a little way out to sea, where it meets the sea
      const on = R.map((p) => this.coast(p[0], p[1]) > -60);
      let i0 = on.indexOf(true), i1 = on.lastIndexOf(true); if (i0 < 0) continue;
      const pts = R.slice(i0, i1 + 1); if (pts.length < 4) continue;
      rv.pts = pts; rv.w = Math.max(rv.w, RW);
      // water level: the low ground along the river, smoothed over a few hundred metres, falling one way
      const e = pts.map((p, i) => { const q = pts[Math.min(pts.length - 1, i + 1)], o = pts[Math.max(0, i - 1)], dx = q[0] - o[0], dz = q[1] - o[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * rv.w / 2, nz = dx / L * rv.w / 2; return Math.min(this.elev(p[0], p[1]), this.elev(p[0] + nx, p[1] + nz), this.elev(p[0] - nx, p[1] - nz)); });
      let lv = e.map((_, i) => { let t = 0, n = 0; for (let k = Math.max(0, i - 20); k <= Math.min(e.length - 1, i + 20); k++) { t += e[k]; n++; } return t / n - 0.9; });
      if (lv[0] < lv[lv.length - 1]) lv.reverse(), pts.reverse();
      for (let i = 1; i < lv.length; i++) lv[i] = Math.min(lv[i], lv[i - 1]);
      lv = lv.map((v, i) => (this.sea != null ? Math.max(this.sea, v) : v));
      // at a mouth the river comes down to the sea over its last 300 m
      if (this.sea != null) for (let i = 0; i < pts.length; i++) { const c = this.coast(pts[i][0], pts[i][1]); if (c < 300) lv[i] = this.sea + (lv[i] - this.sea) * Math.max(0, c / 300); }
      rv.lv = lv; rv.main = true; this.mainRivers.push(rv);
      // the map's wet-land cells along the river: the river itself now carries the water there
      if (this.cover) for (const p of pts) for (let dj = -5; dj <= 5; dj++) for (let di = -5; di <= 5; di++) { const i = Math.floor((p[0] + HALF) / CC) + di, j = Math.floor((p[1] + HALF) / CC) + dj; if (i < 0 || j < 0 || i >= NCV || j >= NCV) continue; const x = -HALF + (i + 0.5) * CC, z = -HALF + (j + 0.5) * CC; if (this.cover[j * NCV + i] === 2 && Math.hypot(x - p[0], z - p[1]) < rv.w / 2 + 35) this.cover[j * NCV + i] = 0; }
    }
  }
  // water level of the river at each mask cell it covers (cm), so swimming, bridges and the bed agree
  riverLevels() {
    const RL = new Int16Array(NR * NR).fill(-32768);
    for (const rv of this.mainRivers || []) {
      const P = rv.pts, hw = rv.w / 2 + 6;
      for (let i = 0; i < P.length - 1; i++) {
        const [ax, az] = P[i], [bx, bz] = P[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1;
        const i0 = Math.floor((Math.min(ax, bx) - hw + HALF) / RES), i1 = Math.floor((Math.max(ax, bx) + hw + HALF) / RES), j0 = Math.floor((Math.min(az, bz) - hw + HALF) / RES), j1 = Math.floor((Math.max(az, bz) + hw + HALF) / RES);
        for (let j = Math.max(0, j0); j <= Math.min(NR - 1, j1); j++) for (let ii = Math.max(0, i0); ii <= Math.min(NR - 1, i1); ii++) {
          const x = -HALF + (ii + 0.5) * RES, z = -HALF + (j + 0.5) * RES, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2));
          if (Math.hypot(x - ax - dx * t, z - az - dz * t) > hw) continue;
          const v = Math.round((rv.lv[i] + (rv.lv[i + 1] - rv.lv[i]) * t) * 100), k = j * NR + ii;
          if (RL[k] === -32768 || v < RL[k]) RL[k] = v;
        }
      }
    }
    this.RL = RL;
  }
  // the map's roads zig-zag where they were traced by hand: round each bend off (at most 6 m in from the
  // corner) so the roads, the canals beside them and the rows of houses all run in smooth lines
  smoothRoads() {
    for (const rd of this.data.roads) {
      let P = rd.pts;
      for (let it = 0; it < 3; it++) {
        if (P.length < 3) break;
        const Q = [P[0]];
        for (let i = 0; i < P.length - 1; i++) {
          const a = P[i], b = P[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, t = Math.min(0.25, 6 / L);
          if (i > 0) Q.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          if (i < P.length - 2) Q.push([b[0] - (b[0] - a[0]) * t, b[1] - (b[1] - a[1]) * t]);
        }
        Q.push(P[P.length - 1]); P = Q;
      }
      rd.pts = P;
    }
  }
  // split roads where they leave the land that keep() allows, with the long stretches sampled finely
  cutRoads(roads, keep) {
    const out = [];
    for (const rd of roads) {
      let cur = [];
      const flush = () => { if (cur.length > 1) out.push({ ...rd, pts: cur }); cur = []; };
      for (let i = 0; i < rd.pts.length; i++) {
        const p = rd.pts[i], q = rd.pts[i + 1];
        const seg = [p]; if (q) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]), n = Math.floor(L / 12); for (let k = 1; k < n; k++) seg.push([p[0] + ((q[0] - p[0]) * k) / n, p[1] + ((q[1] - p[1]) * k) / n]); }
        for (const pt of seg) { if (keep(pt[0], pt[1])) cur.push(pt); else flush(); }
      }
      flush();
    }
    return out.filter((rd) => { let L = 0; for (let i = 0; i < rd.pts.length - 1; i++) L += Math.hypot(rd.pts[i + 1][0] - rd.pts[i][0], rd.pts[i + 1][1] - rd.pts[i][1]); return L > 15; });
  }
  rawElev(x, z) {
    const fx = Math.min(NE - 1.001, Math.max(0, (x + HALF) / ES)), fz = Math.min(NE - 1.001, Math.max(0, (z + HALF) / ES));
    const i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j, E = this.E;
    return (E[j * NE + i] * (1 - a) + E[j * NE + i + 1] * a) * (1 - b) + (E[(j + 1) * NE + i] * (1 - a) + E[(j + 1) * NE + i + 1] * a) * b;
  }
  // land height: the real ground, eased down to a sandy beach at the coast and under the sea past it,
  // and levelled where the airport is
  elev(x, z) {
    let h = this.rawElev(x, z);
    if (this.port) { const t = this.portLevel(x, z); if (t > 0) h += (this.port.y - h) * t; }
    if (this.sea == null) return h;
    const c = this.coast(x, z); if (c >= 110) return h;
    const beach = this.sea + 0.45;
    return c > 0 ? beach + (Math.max(h, beach) - beach) * sstep(c / 110) : beach - Math.min(8, -c * 0.1);
  }
  mcell(x, z) { const i = Math.floor((x + HALF) / RES), j = Math.floor((z + HALF) / RES); return i < 0 || j < 0 || i >= NR || j >= NR ? -1 : j * NR + i; }
  depthCells(x, z) {
    const fx = (x + HALF) / RES - 0.5, fz = (z + HALF) / RES - 0.5, i = Math.floor(fx), j = Math.floor(fz), a = fx - i, b = fz - j;
    const D = (ii, jj) => (ii < 0 || jj < 0 || ii >= NR || jj >= NR ? 0 : this.Dm[jj * NR + ii]);
    return (D(i, j) * (1 - a) + D(i + 1, j) * a) * (1 - b) + (D(i, j + 1) * (1 - a) + D(i + 1, j + 1) * a) * b;
  }
  // bare land and river bed, without buildings or the user's models
  terrain(x, z) {
    const d = this.depthCells(x, z), t = this.elev(x, z) - (d > 0 ? Math.min(2.6, d * 0.75) : 0);
    // the river bed: sloping down from the banks to a few metres under the river's own level
    const s = this.RL ? this.mcell(x, z) : -1;
    if (s >= 0 && this.RL[s] !== -32768 && d > 0) return Math.min(t, this.RL[s] / 100 - 0.35 - Math.min(2.6, d * 0.45));
    return t;
  }
  surface(x, z) {
    const s = this.mcell(x, z); if (s < 0 || !this.Wm[s]) return null;
    if (this.RL && this.RL[s] !== -32768) return this.RL[s] / 100;
    return this.elev(x, z) - 0.3;
  }
  bridgeAt(x, z) {
    for (const b of this.bridges) {
      if (x < b.bb[0] || x > b.bb[2] || z < b.bb[1] || z > b.bb[3]) continue;
      for (let i = 0; i < b.pts.length - 1; i++) { const [ax, az] = b.pts[i], [bx, bz] = b.pts[i + 1], dx = bx - ax, dz = bz - az, L2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L2)); if (Math.hypot(ax + dx * t - x, az + dz * t - z) < b.w / 2 + 0.3) return b.y; }
    }
    return null;
  }
  modelH(x, z) {
    const m = this.model; if (!m) return null;
    const lx = x - m.ox, lz = z - m.oz, F = m.F;
    if (lx < F.minX || lz < F.minZ || lx > F.minX + F.nx * F.cell || lz > F.minZ + F.nz * F.cell) return null;
    const h = F.h(lx, lz); return h > 300 ? null : h + m.oy;
  }
  // ground under the visitor's feet: models first, then roofs and bridges, then the land
  h(x, z, y) {
    if (this.core && this.inCore(x, z, 1)) return this.core.h(x, z);
    const mh = this.modelH(x, z), gl = this.landAt(x, z);
    // over the tunnel: the hill top when the visitor is up there, the tunnel floor inside it
    if (mh != null) return gl != null && gl > mh + 3 && y != null && y > gl - 2.5 ? gl : mh;
    const t = gl ?? this.terrain(x, z), s = this.mcell(x, z);
    if (this.port && this.inPort(x, z)) { const top = this.portSolid(x, z); if (top != null) return top; }
    if (s >= 0 && this.Bm[s] || this.Bm[this.mcell(x + 2, z)] || this.Bm[this.mcell(x - 2, z)]) { const b = this.buildingAt(x, z); if (b) return b.top; }
    if (s >= 0 && this.Wm[s]) { const by = this.bridgeAt(x, z); if (by != null) return by; }
    return t + this.roadLift(x, z);
  }
  // the road strips are laid a little above the land: stand on them, not in them
  roadLift(x, z) { const s = this.mcell(x, z); return s >= 0 && this.Rm && this.Rm[s] ? 0.09 : 0; }
  water(x, z) {
    if (this.core && this.inCore(x, z, 1)) return this.core.water(x, z);
    if (this.modelH(x, z) != null) return this.model.F.water(x - this.model.ox, z - this.model.oz);
    if (this.bridgeAt(x, z) != null) return null;
    if (this.sea != null && this.coast(x, z) < 0) return this.sea;
    return this.surface(x, z);
  }
  camFloor(x, z, y) { return this.h(x, z, y); }
  // ground height with the land round the models included
  base(x, z) { return this.landAt(x, z) ?? this.terrain(x, z); }
  landAt(x, z) {
    const L = this.land; if (!L) return null;
    const fx = (x - L.X0) / L.C, fz = (z - L.Z0) / L.C;
    if (fx < 1 || fz < 1 || fx > L.nx - 2 || fz > L.nz - 2) return null;
    const i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, G = L.G, n = L.nx, k = j * n + i;
    return (G[k] * (1 - u) + G[k + 1] * u) * (1 - v) + (G[k + n] * (1 - u) + G[k + n + 1] * u) * v;
  }
  landRaise(x, z) {
    const L = this.land; if (!L) return 0;
    const i = Math.round((x - L.X0) / L.C), j = Math.round((z - L.Z0) / L.C);
    if (i < 0 || j < 0 || i >= L.nx || j >= L.nz) return 0;
    return L.raise[j * L.nx + i];
  }
  // the height of a roof over this spot (the tunnel's arch, a house, a shed), or null under open sky
  // the tunnel's roof per land cell, with small gaps in the scan's roof closed up (along the tunnel
  // and across it), so rain does not fall through a missing patch
  roofCells() {
    const L = this.land; if (this._roof || !L) return this._roof;
    const { nx, nz, covered, top } = L, R = new Float32Array(nx * nz).fill(NaN);
    for (let k = 0; k < nx * nz; k++) if (covered[k]) R[k] = top[k];
    const out = R.slice();
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i; if (!isNaN(R[k])) continue;
      for (const [a, b] of [[0, 1], [1, 0]]) {
        let lo = NaN, hi = NaN;
        for (let d = 1; d <= 4 && isNaN(lo); d++) { const ii = i - a * d, jj = j - b * d; if (ii >= 0 && jj >= 0) lo = R[jj * nx + ii]; }
        for (let d = 1; d <= 4 && isNaN(hi); d++) { const ii = i + a * d, jj = j + b * d; if (ii < nx && jj < nz) hi = R[jj * nx + ii]; }
        if (!isNaN(lo) && !isNaN(hi)) { out[k] = Math.max(lo, hi); break; }
      }
    }
    return (this._roof = out);
  }
  roofAt(x, z) {
    const L = this.land, R = this.roofCells();
    if (L) { const i = Math.round((x - L.X0) / L.C), j = Math.round((z - L.Z0) / L.C); if (i >= 0 && j >= 0 && i < L.nx && j < L.nz) { const v = R[j * L.nx + i]; if (!isNaN(v)) return v; } }
    const s = this.mcell(x, z); if (s >= 0 && this.Bm[s]) { const b = this.buildingAt(x, z); if (b) return b.top; }
    return null;
  }
  // inside the tunnel: under the arch and over its floor (for keeping the camera out of the walls)
  inTube(x, z) {
    const L = this.land; if (!L) return false;
    const i = Math.round((x - L.X0) / L.C), j = Math.round((z - L.Z0) / L.C);
    return i >= 0 && j >= 0 && i < L.nx && j < L.nz && !isNaN(this.roofCells()[j * L.nx + i]);
  }
  // would a camera here be inside rock: a tunnel wall or roof, or the hill over it
  camSolid(x, y, z) {
    const L = this.land, m = this.model; if (!L || !m) return false;
    const i = Math.round((x - L.X0) / L.C), j = Math.round((z - L.Z0) / L.C);
    if (i < 0 || j < 0 || i >= L.nx || j >= L.nz) return false;
    const k = j * L.nx + i, roof = this.roofCells()[k];
    if (!isNaN(roof)) {
      if (y > roof - 0.5) return true;
      const F = m.F, [fi, fj] = F.cellOf(x - m.ox, z - m.oz);
      // a wall has no floor under it (or one at the camera's height); rubble on the floor is fine
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) { if (fi + a < 0 || fj + b < 0 || fi + a >= F.nx || fj + b >= F.nz) return true; const g = F.gh(fi + a, fj + b); if (g > 300 || y < g + 0.4) return true; }
      return false;
    }
    const g = this.landAt(x, z); return g != null && y < g + 0.3;
  }
  nearModelMesh(x, z, r) {
    const L = this.land; if (!L) return false;
    const i0 = Math.round((x - L.X0) / L.C), j0 = Math.round((z - L.Z0) / L.C), n = Math.ceil(r / L.C);
    for (let j = j0 - n; j <= j0 + n; j++) for (let i = i0 - n; i <= i0 + n; i++) { if (i < 0 || j < 0 || i >= L.nx || j >= L.nz) continue; if (L.known[j * L.nx + i]) return true; }
    return false;
  }

  // ---------- land round the user's models ----------
  // The scans end where the scanner stopped: the tunnel is only its inside, a tube with nothing over
  // it, and the road at the far end sits up to 8 m above the paddy. This builds real-looking land for
  // them: an earth hill over the tunnel between its two mouths, banks under raised road, and land
  // filling the gaps between the pieces, all blending into the real ground height round about.
  buildModelLand() {
    const M = this.model; if (!M) return;
    const C = this.q.low ? 2.5 : 2, PAD = 70;
    const X0 = M.x0 - PAD, Z0 = M.z0 - PAD, nx = Math.ceil((M.x1 - M.x0 + 2 * PAD) / C) + 1, nz = Math.ceil((M.z1 - M.z0 + 2 * PAD) / C) + 1, N = nx * nz;
    // top: the highest scanned point (finds the tube's roof); topG: the highest upward-facing surface
    // (ground, road, rocks), so tree trunks and branches in the scans don't pull the land up into spikes
    const top = new Float32Array(N).fill(-1e9), topG = new Float32Array(N).fill(-1e9), v = new THREE.Vector3();
    M.root.updateMatrixWorld(true);
    M.root.traverse((o) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const pos = o.geometry.attributes.position, idx = o.geometry.index, n = pos.count, W = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z;
        const gi = Math.round((v.x - X0) / C), gj = Math.round((v.z - Z0) / C); if (gi >= 0 && gj >= 0 && gi < nx && gj < nz) { const k = gj * nx + gi; if (v.y > top[k]) top[k] = v.y; }
      }
      const T = idx ? idx.array : null, tc = T ? T.length : n;
      for (let t = 0; t + 2 < tc; t += 3) {
        const a = (T ? T[t] : t) * 3, b = (T ? T[t + 1] : t + 1) * 3, c = (T ? T[t + 2] : t + 2) * 3;
        const ax = W[a], az = W[a + 2], bx = W[b], bz = W[b + 2], cx = W[c], cz = W[c + 2];
        const i0 = Math.max(0, Math.ceil((Math.min(ax, bx, cx) - X0) / C)), i1 = Math.min(nx - 1, Math.floor((Math.max(ax, bx, cx) - X0) / C));
        const j0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - Z0) / C)), j1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - Z0) / C));
        if (i1 < i0 || j1 < j0) continue;
        const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-9) continue;
        const e1x = bx - ax, e1y = W[b + 1] - W[a + 1], e1z = bz - az, e2x = cx - ax, e2y = W[c + 1] - W[a + 1], e2z = cz - az;
        const ny = e1z * e2x - e1x * e2z, nl = Math.hypot(e1y * e2z - e1z * e2y, ny, e1x * e2y - e1y * e2x) || 1, upF = ny / nl > 0.55;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const px = X0 + i * C, pz = Z0 + j * C;
          const l1 = ((bz - cz) * (px - cx) + (cx - bx) * (pz - cz)) / d, l2 = ((cz - az) * (px - cx) + (ax - cx) * (pz - cz)) / d, l3 = 1 - l1 - l2;
          if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
          const y = l1 * W[a + 1] + l2 * W[b + 1] + l3 * W[c + 1], k = j * nx + i; if (y > top[k]) top[k] = y; if (upF && y > topG[k]) topG[k] = y;
        }
      }
    });
    const known = new Uint8Array(N), floor = new Float32Array(N).fill(NaN), covered = new Uint8Array(N);
    const width = new Int32Array(nz), rowTop = new Float32Array(nz).fill(-1e9);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i; if (top[k] < -1e8) continue;
      known[k] = 1; width[j]++; if (top[k] > rowTop[j]) rowTop[j] = top[k];
      const f = this.modelH(X0 + i * C, Z0 + j * C); if (f != null) { floor[k] = f; if (top[k] - f > 2.5) covered[k] = 1; }
    }
    // rows where only the narrow tube was scanned, between two wide rows (the mouths with their hillsides)
    const wide = (j) => width[j] * C >= 14, crest = new Float32Array(nz).fill(NaN);
    const peak = (j, dir) => { let m = -1e9; for (let q = 0; q < Math.round(24 / C) && j >= 0 && j < nz; q++, j += dir) if (wide(j)) m = Math.max(m, rowTop[j]); return m; };
    for (let j = 0; j < nz; j++) {
      if (!width[j] || wide(j)) continue;
      let a = j, b = j; while (a >= 0 && !wide(a)) a--; while (b < nz && !wide(b)) b++;
      if (a < 0 || b >= nz) continue;
      const pa = peak(a, -1), pb = peak(b, 1), t = (j - a) / (b - a);
      const z = Z0 + j * C, wob = Math.sin(z * 0.045) * 1.2 + Math.sin(z * 0.13 + 1) * 0.5;
      crest[j] = Math.max(rowTop[j] + 3.5, pa + (pb - pa) * t + wob);
    }
    // the height each scanned spot asks of the land, and how wide a flat top it keeps
    const S = new Float32Array(N), flat = new Float32Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i; if (!known[k]) continue;
      if (!isNaN(crest[j])) { S[k] = crest[j]; flat[k] = 7; }
      else if (covered[k]) S[k] = floor[k] - 0.4; // under an arch: keep the way in open
      else { const g = topG[k] > -1e8 ? topG[k] : floor[k]; S[k] = isNaN(g) ? NaN : (isNaN(floor[k]) ? g : Math.max(floor[k], Math.min(g, top[k] - 0.3))) - 0.35; }
    }
    // inside the scanned ground, keep the land under the lowest scanned point round about, so it can't cut
    // across a retaining wall or poke up through the scan beside a tree; at the scan's edge it meets the scan
    { const S2 = Float32Array.from(S);
      for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i; if (!known[k] || isNaN(S[k]) || !isNaN(crest[j])) continue;
        let m = S[k], edge = false;
        for (let dj = -1; dj <= 1 && !edge; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * nx + di; if (!known[q]) { edge = true; break; } if (!isNaN(S[q]) && isNaN(crest[j + dj])) m = Math.min(m, S[q]); }
        if (!edge) S2[k] = m - 0.15;
      }
      S.set(S2); }
    // at the scan's own edge the land comes up to meet it (no step, no hard edge to see)
    for (let j = 2; j < nz - 2; j++) for (let i = 2; i < nx - 2; i++) {
      const k = j * nx + i; if (!known[k] || covered[k] || isNaN(S[k]) || !isNaN(crest[j])) continue;
      let de = 9; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) if (!known[k + dj * nx + di]) de = Math.min(de, Math.max(Math.abs(di), Math.abs(dj)));
      if (de > 2) continue;
      const g = topG[k] > -1e8 ? topG[k] : floor[k]; if (isNaN(g)) continue;
      const flush = (isNaN(floor[k]) ? g : Math.max(floor[k], Math.min(g, top[k] - 0.3))) - (de === 1 ? 0.06 : 0.16);
      S[k] = Math.max(S[k], flush);
    }
    // nearest scanned spot for every other point (two-pass chamfer)
    const dist = new Float32Array(N).fill(1e9), src = new Int32Array(N).fill(-1);
    for (let k = 0; k < N; k++) if (known[k] && !isNaN(S[k])) { dist[k] = 0; src[k] = k; }
    const D2 = C * Math.SQRT2;
    const relax = (k, n, w) => { if (dist[n] + w < dist[k]) { dist[k] = dist[n] + w; src[k] = src[n]; } };
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; if (i > 0) relax(k, k - 1, C); if (j > 0) { relax(k, k - nx, C); if (i > 0) relax(k, k - nx - 1, D2); if (i < nx - 1) relax(k, k - nx + 1, D2); } }
    for (let j = nz - 1; j >= 0; j--) for (let i = nx - 1; i >= 0; i--) { const k = j * nx + i; if (i < nx - 1) relax(k, k + 1, C); if (j < nz - 1) { relax(k, k + nx, C); if (i < nx - 1) relax(k, k + nx + 1, D2); if (i > 0) relax(k, k + nx - 1, D2); } }
    const G = new Float32Array(N), raise = new Float32Array(N);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i, x = X0 + i * C, z = Z0 + j * C, t = this.terrain(x, z);
      let y = t;
      if (i > 0 && j > 0 && i < nx - 1 && j < nz - 1 && src[k] >= 0) {
        const sv = S[src[k]], e = Math.max(0, dist[k] - flat[src[k]]), diff = sv - t;
        let r = diff > 0 ? Math.max(0, diff - e * 0.42) : -Math.max(0, -diff - e * 0.6);
        if (r > 0.6 && !known[k]) r += (Math.sin(x * 0.11 + z * 0.07) * Math.cos(z * 0.09 - x * 0.05) * 1.1 + Math.sin(x * 0.37 + z * 0.29) * 0.25) * Math.min(1, r / 4);
        y = known[k] && !isNaN(S[k]) ? sv : t + r;
      }
      G[k] = y; raise[k] = y - t;
    }
    // smooth the made-up banks and slopes (the scanned spots stay as they are), so they read as earth and
    // not as steps
    for (let pass = 0; pass < 3; pass++) {
      const G2 = Float32Array.from(G);
      for (let j = 1; j < nz - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i; if (known[k] || raise[k] < 0.05) continue;
        let sm = 0, wt = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const q = k + dj * nx + di, ww = di || dj ? (di && dj ? 0.5 : 1) : 2; sm += G[q] * ww; wt += ww; }
        G2[k] = Math.max(this.terrain(X0 + i * C, Z0 + j * C), sm / wt);
      }
      G.set(G2);
    }
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i; raise[k] = G[k] - this.terrain(X0 + i * C, Z0 + j * C); }
    this.land = { X0, Z0, C, nx, nz, G, raise, known, covered, top, dist };
    this.landStats = { hillTop: +Math.max(...crest.filter((c) => !isNaN(c))).toFixed(1), tubeRows: crest.filter((c) => !isNaN(c)).length, cell: C };
  }

  // dirt roads from the two ends of the user's road to the nearest real road, so it goes somewhere
  linkModelRoads() {
    const L = this.land; if (!L) return 0;
    const { nx, nz, C, X0, Z0, known, covered } = L, ends = [];
    const rowMid = (j) => { let s = 0, n = 0; for (let i = 0; i < nx; i++) { const k = j * nx + i; if (known[k] && !covered[k] && this.modelH(X0 + i * C, Z0 + j * C) != null) { s += i; n++; } } return n ? [X0 + (s / n) * C, Z0 + j * C] : null; };
    let j0 = 0; while (j0 < nz && !rowMid(j0)) j0++;
    let j1 = nz - 1; while (j1 >= 0 && !rowMid(j1)) j1--;
    const back = Math.round(20 / C);
    if (j0 < nz) ends.push([rowMid(j0), rowMid(Math.min(nz - 1, j0 + back)) || rowMid(j0)]);
    if (j1 >= 0) ends.push([rowMid(j1), rowMid(Math.max(0, j1 - back)) || rowMid(j1)]);
    let added = 0;
    // the end nearest the airport gets a paved road to the airport's gate; the other joins the village roads
    const gate = this.port ? this.portWorld(...this.port.gate) : null;
    const portEnd = gate && ends.length ? ends.reduce((b, e) => (Math.hypot(e[0][0] - gate[0], e[0][1] - gate[1]) < Math.hypot(b[0][0] - gate[0], b[0][1] - gate[1]) ? e : b)) : null;
    for (const [e, in2] of ends) {
      let dx = e[0] - in2[0], dz = e[1] - in2[1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      const p1 = [e[0] + dx * 30, e[1] + dz * 30];
      let best = null;
      const toPort = portEnd && portEnd[0] === e;
      if (toPort) best = { d: Math.hypot(gate[0] - p1[0], gate[1] - p1[1]), q: gate };
      else for (const rd of this.data.roads) {
        if (rd.w < 2.5 || rd.bridge || rd.link) continue;
        for (let i = 0; i < rd.pts.length - 1; i++) {
          const [ax, az] = rd.pts[i], [bx, bz] = rd.pts[i + 1], sx = bx - ax, sz = bz - az, l2 = sx * sx + sz * sz || 1;
          const tt = Math.max(0, Math.min(1, ((p1[0] - ax) * sx + (p1[1] - az) * sz) / l2)), qx = ax + sx * tt, qz = az + sz * tt;
          if (this.inModel(qx, qz, 20)) continue;
          const d = Math.hypot(qx - p1[0], qz - p1[1]); if (!best || d < best.d) best = { d, q: [qx, qz] };
        }
      }
      if (!best || (best.d > 900 && !toPort)) continue;
      const pts = [[e[0] + dx * 2, e[1] + dz * 2], p1];
      const n = Math.max(1, Math.ceil(best.d / 25));
      for (let s = 1; s <= n; s++) { const t = s / n, bend = Math.sin(t * Math.PI) * Math.min(25, best.d * 0.08); const x = p1[0] + (best.q[0] - p1[0]) * t, z = p1[1] + (best.q[1] - p1[1]) * t; const nlx = -(best.q[1] - p1[1]) / best.d, nlz = (best.q[0] - p1[0]) / best.d; pts.push(s === n ? best.q : [x + nlx * bend, z + nlz * bend]); }
      let wet = 0; for (const p of pts) { const s = this.mcell(p[0], p[1]); if (s >= 0 && this.Wm[s]) wet++; }
      if (wet > 1 && !toPort) continue;
      if (toPort) { this.portRoad = { pts, wet }; this.data.roads.push({ pts, w: 7, cls: 2, paved: 1, bridge: false, name: 'বিমানবন্দর সড়ক', kind: 'primary', link: true, port: true }); }
      else this.data.roads.push({ pts, w: 4, cls: 0, paved: 0, bridge: false, name: '', kind: 'track', link: true });
      added++;
    }
    this.linkRoads = added;
    return added;
  }
  // open land: no house, water or road within r metres
  open(x, z, r) {
    for (let dz = -r; dz <= r; dz += 2) for (let dx = -r; dx <= r; dx += 2) { if (dx * dx + dz * dz > r * r) continue; const s = this.mcell(x + dx, z + dz); if (s < 0 || this.Wm[s] || this.Bm[s] || this.Rm[s]) return false; }
    return true;
  }

  // ---------- where two of the user's models meet (the tunnel's road and the asphalt road) ----------
  // A thin layer of dust and gravel laid over the joint: it covers the scan's ragged edge, starts the
  // colour of the tunnel road and fades with blotches into the asphalt, so one road turns into the other.
  buildSeams(seams) {
    const M = this.model; if (!M || !seams || !seams.length) return;
    M.root.updateMatrixWorld(true);
    const v = new THREE.Vector3(), tris = [];
    M.root.traverse((o) => {
      if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
      const pos = o.geometry.attributes.position, idx = o.geometry.index, n = pos.count, W = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) { v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld); W[i * 3] = v.x; W[i * 3 + 1] = v.y; W[i * 3 + 2] = v.z; }
      tris.push({ W, T: idx ? idx.array : null, n });
    });
    this.seamMats = [];
    for (const sm of seams) {
      const [ax, az] = [sm.along[0], sm.along[1]], al = Math.hypot(ax, az), ux = ax / al, uz = az / al, vx = -uz, vz = ux; // u: along the road, v: across it
      const cx = sm.at[0] + M.ox, cz = sm.at[1] + M.oz, s0 = sm.from, s1 = sm.to, hw = sm.w / 2, C = 0.5;
      const ns = Math.round((s1 - s0) / C) + 1, nw = Math.round(sm.w / C) + 1, H = new Float32Array(ns * nw).fill(-1e9);
      const toG = (x, z) => { const dx = x - cx, dz = z - cz; return [(dx * ux + dz * uz - s0) / C, (dx * vx + dz * vz + hw) / C]; };
      const at = (i, j) => { const s = s0 + i * C, w = j * C - hw; return [cx + ux * s + vx * w, cz + uz * s + vz * w]; };
      // the road level under each point (the models' lowest flat surface), then the highest upward-facing
      // surface just above it (the scan's edge lying on the asphalt, gravel), but never the hillsides
      const R = new Float32Array(ns * nw).fill(NaN);
      for (let i = 0; i < ns; i++) for (let j = 0; j < nw; j++) { const [x, z] = at(i, j), r = this.modelH(x, z); if (r != null) R[i * nw + j] = r; }
      for (const { W, T, n } of tris) {
        const tc = T ? T.length : n;
        for (let t = 0; t + 2 < tc; t += 3) {
          const a = (T ? T[t] : t) * 3, b = (T ? T[t + 1] : t + 1) * 3, c = (T ? T[t + 2] : t + 2) * 3;
          const e1x = W[b] - W[a], e1y = W[b + 1] - W[a + 1], e1z = W[b + 2] - W[a + 2], e2x = W[c] - W[a], e2y = W[c + 1] - W[a + 1], e2z = W[c + 2] - W[a + 2];
          const nx = e1y * e2z - e1z * e2y, ny = e1z * e2x - e1x * e2z, nz = e1x * e2y - e1y * e2x, nl = Math.hypot(nx, ny, nz) || 1;
          if (Math.abs(ny / nl) < 0.6) continue;
          const A = toG(W[a], W[a + 2]), B = toG(W[b], W[b + 2]), D = toG(W[c], W[c + 2]);
          const i0 = Math.max(0, Math.ceil(Math.min(A[0], B[0], D[0]))), i1 = Math.min(ns - 1, Math.floor(Math.max(A[0], B[0], D[0])));
          const j0 = Math.max(0, Math.ceil(Math.min(A[1], B[1], D[1]))), j1 = Math.min(nw - 1, Math.floor(Math.max(A[1], B[1], D[1])));
          if (i1 < i0 || j1 < j0) continue;
          const den = (B[1] - D[1]) * (A[0] - D[0]) + (D[0] - B[0]) * (A[1] - D[1]); if (Math.abs(den) < 1e-9) continue;
          for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
            const l1 = ((B[1] - D[1]) * (i - D[0]) + (D[0] - B[0]) * (j - D[1])) / den, l2 = ((D[1] - A[1]) * (i - D[0]) + (A[0] - D[0]) * (j - D[1])) / den, l3 = 1 - l1 - l2;
            if (l1 < -1e-3 || l2 < -1e-3 || l3 < -1e-3) continue;
            const y = l1 * W[a + 1] + l2 * W[b + 1] + l3 * W[c + 1], k = i * nw + j; if (y > H[k] && y < R[k] + 0.35) H[k] = y;
          }
        }
      }
      for (let k = 0; k < H.length; k++) if (H[k] < -1e8 && R[k] === R[k]) H[k] = R[k];
      // holes take their neighbours; then a light smoothing so the layer drapes without spikes
      for (let pass = 0; pass < 6; pass++) for (let k = 0; k < H.length; k++) if (H[k] < -1e8) { const i = (k / nw) | 0, j = k % nw; let s = 0, m = 0; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const q = (i + di) * nw + j + dj; if (i + di < 0 || i + di >= ns || j + dj < 0 || j + dj >= nw || H[q] < -1e8) continue; s += H[q]; m++; } if (m) H[k] = s / m; }
      const Hs = Float32Array.from(H);
      for (let i = 0; i < ns; i++) for (let j = 0; j < nw; j++) { let mx = -1e9; for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= ns || jj >= nw) continue; mx = Math.max(mx, H[ii * nw + jj]); } Hs[i * nw + j] = mx; }
      // the layer stays on the road: where the ground under it is not road level (a slope, a wall) it fades out
      const flatOK = (i, j) => { const k = i * nw + j, r = R[k]; if (r !== r) return 0; let lo = 1e9, hi = -1e9; for (let di = -2; di <= 2; di++) for (let dj = -2; dj <= 2; dj++) { const ii = i + di, jj = j + dj; if (ii < 0 || jj < 0 || ii >= ns || jj >= nw) continue; const q = R[ii * nw + jj]; if (q !== q) return 0; lo = Math.min(lo, q); hi = Math.max(hi, q); } return hi - lo < 0.5 ? 1 : hi - lo > 1 ? 0 : (1 - hi + lo) / 0.5; };
      const pos = new Float32Array(ns * nw * 3), uv = new Float32Array(ns * nw * 2), col = new Float32Array(ns * nw * 4), idx = [];
      for (let i = 0; i < ns; i++) for (let j = 0; j < nw; j++) {
        const [x, z] = at(i, j), k = i * nw + j, y = (Hs[k] < -1e8 ? 0 : Hs[k]) + 0.05;
        pos.set([x, y, z], k * 3); uv.set([j / (nw - 1), i / (ns - 1)], k * 2); col.set([1, 1, 1, flatOK(i, j)], k * 4);
      }
      for (let i = 0; i < ns - 1; i++) for (let j = 0; j < nw - 1; j++) { const a = i * nw + j, b = a + 1, c = a + nw, d = c + 1; idx.push(a, b, c, b, d, c); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setAttribute('color', new THREE.BufferAttribute(col, 4)); geo.setIndex(idx); geo.computeBoundingSphere();
      const tex = new THREE.DataTexture(seamTexture(sm, 128, 512), 128, 512, THREE.RGBAFormat); tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.needsUpdate = true;
      const mat = new THREE.MeshBasicMaterial({ map: tex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
      const m = new THREE.Mesh(geo, mat); m.name = 'seam'; m.renderOrder = 2; m.receiveShadow = false; this.scene.add(m); this.seamMats.push(mat);
      (this.seamMeshes = this.seamMeshes || []).push({ pos, idx, rgba: tex.image.data, tw: 128, th: 512, uv, col });
    }
  }

  // ---------- the user's 3D models: an open stretch of land away from the village ----------
  placeModel(root, F) {
    const W = F.nx * F.cell, D = F.nz * F.cell;
    let hs = []; for (let j = 0; j < F.nz; j += 4) for (let i = 0; i < F.nx; i += 4) { if (i > 3 && j > 3 && i < F.nx - 4 && j < F.nz - 4) continue; const g = F.gh(i, j); if (g < 300) hs.push(g); }
    hs.sort((a, b) => a - b); const edge = hs.length ? hs[hs.length >> 1] : 0;
    let best = null;
    for (let oz = -HALF + 60 - F.minZ; oz + F.minZ + D < HALF - 60; oz += 80) for (let ox = -HALF + 60 - F.minX; ox + F.minX + W < HALF - 60; ox += 80) {
      const x0 = ox + F.minX, z0 = oz + F.minZ, x1 = x0 + W, z1 = z0 + D;
      if (x1 > this.cx - CORE - 150 && x0 < this.cx + CORE + 150 && z1 > this.cz - CORE - 150 && z0 < this.cz + CORE + 150) continue;
      if (Math.min(this.coast(x0, z0), this.coast(x1, z0), this.coast(x0, z1), this.coast(x1, z1)) < 200) continue;
      let bad = 0;
      for (let z = z0; z < z1; z += 12) for (let x = x0; x < x1; x += 12) { const s = this.mcell(x, z); if (s < 0) continue; bad += this.Bm[s] * 6 + this.Wm[s] * 4 + this.Rm[s] * 1; }
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, sc = bad + Math.hypot(cx, cz) * 0.02;
      if (!best || sc < best.sc) best = { sc, ox, oz };
    }
    if (!best) return null;
    const { ox, oz } = best;
    let s = 0, n = 0; for (let z = oz + F.minZ; z < oz + F.minZ + D; z += 20) for (let x = ox + F.minX; x < ox + F.minX + W; x += 20) { s += this.terrain(x, z); n++; }
    const oy = s / Math.max(1, n) - edge;
    root.position.set(ox, oy, oz);
    this.model = { root, F, ox, oy, oz, x0: ox + F.minX, z0: oz + F.minZ, x1: ox + F.minX + W, z1: oz + F.minZ + D, cx: ox + F.minX + W / 2, cz: oz + F.minZ + D / 2 };
    return this.model;
  }

  // ---------- meshes ----------
  build() {
    const t0 = performance.now();
    // land round the user's models first (a hill over the tunnel, banks under the raised road),
    // then dirt roads from both ends of their road to the nearest real road
    this.prepAirport();
    this.buildModelLand();
    const linked = this.linkModelRoads();
    // the canals beside the roads go in once the models are placed, so none runs through them
    this.makeKhals(); this.buildMasks();
    // homesteads go in after the user's models are placed, so none lands on the tunnel road
    if (this.realBuildings < 400) { this.addVillages(); this.buildMasks(); this.buildHash(); }
    this.makeBridges();
    this.paint();
    this.buildGround();
    this.buildModelLandMesh();
    this.buildSeams(this.seams);
    this.buildWater();
    this.buildSea();
    this.buildRoads();
    this.buildKhals();
    this.buildBuildings();
    this.buildCore();
    this.spawn = this.findSpawn();
    this.buildMs = Math.round(performance.now() - t0);
  }

  makeBridges() {
    for (const r of this.data.roads) {
      if (!r.bridge) continue;
      const a = r.pts[0], b = r.pts[r.pts.length - 1];
      let top = -1e9; for (const p of r.pts) { const s = this.surface(p[0], p[1]); if (s != null) top = Math.max(top, s + 1.2); }
      const y = Math.max(this.elev(a[0], a[1]), this.elev(b[0], b[1]), top) + 0.15;
      let x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9; for (const p of r.pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
      this.bridges.push({ pts: r.pts, w: Math.max(3, r.w), y, bb: [x0 - r.w, z0 - r.w, x1 + r.w, z1 + r.w] });
      r.deck = y;
    }
  }

  // the ground picture: land use, water, roads and the dark patch under each house; also the map
  paint() {
    const S = this.q.low ? 2048 : 4096, c = document.createElement('canvas'); c.width = c.height = S; const g = c.getContext('2d');
    const k = S / (2 * HALF), P = (p) => [(p[0] + HALF) * k, (p[1] + HALF) * k];
    const r = rng(3);
    g.fillStyle = '#93b35a'; g.fillRect(0, 0, S, S);
    // paddy plots: a soft patchwork so farmland is not one flat green
    for (let i = 0; i < (this.q.low ? 9000 : 26000); i++) { const x = r() * S, y = r() * S, w = (10 + r() * 30) * k * 2, h = (8 + r() * 24) * k * 2; g.fillStyle = `hsla(${78 + r() * 22},${35 + r() * 20}%,${44 + r() * 12}%,0.35)`; g.fillRect(x, y, w, h); }
    const poly = (rings, holes, col) => { g.beginPath(); for (const rr of [...rings, ...(holes || [])]) { rr.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.closePath(); } g.fillStyle = col; g.fill('evenodd'); };
    const line = (pts, w, col) => { g.beginPath(); pts.forEach((p, i) => { const [x, y] = P(p); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.strokeStyle = col; g.lineWidth = Math.max(0.8, w * k); g.lineCap = 'round'; g.lineJoin = 'round'; g.stroke(); };
    const land = [...this.data.land].sort((a, b) => (a.kind === 'residential' ? -1 : 0) - (b.kind === 'residential' ? -1 : 0));
    for (const a of land) poly(a.rings, a.holes, a.col);
    // the tree belts and groves where the cover map shows trees: shaded ground under dark crowns,
    // so from far off the land looks as it does from the air, before the trees themselves show
    const coverLayer = (want, col) => {
      const t = document.createElement('canvas'); t.width = t.height = NCV; const tg = t.getContext('2d'), im = tg.createImageData(NCV, NCV);
      for (let i = 0; i < NCV * NCV; i++) if (this.cover[i] === want) { const v = col(); im.data.set(v, i * 4); }
      tg.putImageData(im, 0, 0); g.imageSmoothingEnabled = true; g.drawImage(t, 0, 0, S, S);
    };
    if (this.cover) {
      coverLayer(1, () => { const l = 0.75 + r() * 0.35; return [Math.round(66 * l), Math.round(96 * l), Math.round(44 * l), 235]; });
      const n = this.q.low ? 14000 : 42000;
      for (let a = 0; a < n; a++) {
        const i = Math.floor(r() * NCV), j = Math.floor(r() * NCV); if (this.cover[j * NCV + i] !== 1) continue;
        const x = (i + r()) * CC * k, y = (j + r()) * CC * k; g.fillStyle = `hsla(${92 + r() * 22},${30 + r() * 16}%,${18 + r() * 14}%,0.55)`; g.beginPath(); g.arc(x, y, (2.5 + r() * 4) * k, 0, 7); g.fill();
      }
    }
    // the coast: sand along the shore, wet sand at the water's edge, and the sea floor past it
    const ring = (c) => { const pts = []; for (let a = 0; a < 1440; a++) { const th = (a / 1440) * Math.PI * 2, R = coastR(th) - c; pts.push([Math.cos(th) * R, Math.sin(th) * R]); } return pts; };
    const sq = [[-HALF - 5, -HALF - 5], [HALF + 5, -HALF - 5], [HALF + 5, HALF + 5], [-HALF - 5, HALF + 5]];
    poly([sq], [ring(70)], 'rgba(196,184,130,0.35)');
    poly([sq], [ring(42)], '#d9c99a');
    poly([sq], [ring(6)], '#c2ad7c');
    poly([sq], [ring(-8)], '#4a8aa6');
    // homestead groves: dark tree crowns around houses
    for (const b of this.data.buildings) { if (r() < 0.6) { const [x, y] = P(b.c); g.fillStyle = 'rgba(58,92,40,0.45)'; g.beginPath(); g.arc(x + (r() - 0.5) * 14 * k, y + (r() - 0.5) * 14 * k, (8 + r() * 10) * k, 0, 7); g.fill(); } }
    for (const w of this.data.water) poly(w.rings, w.holes, '#6d8f6a');
    for (const rv of this.data.rivers) if (rv.main) { line(rv.pts, rv.w + 34, 'rgba(205,190,142,0.55)'); line(rv.pts, rv.w + 18, '#cdbd8f'); line(rv.pts, rv.w + 6, '#a89a74'); }
    for (const rv of this.data.rivers) if (!rv.main) line(rv.pts, rv.w + 4, '#6d8f6a');
    for (const w of this.data.water) poly(w.rings, w.holes, '#4c86a6');
    for (const rv of this.data.rivers) line(rv.pts, rv.w, '#4c86a6');
    if (this.cover) coverLayer(2, () => [76, 134, 166, 255]);
    // the canals: wet muddy banks, then the water
    for (const kh of this.khals || []) line(kh.pts, kh.w + 3.2, 'rgba(84,96,58,0.9)');
    for (const kh of this.khals || []) line(kh.pts, kh.w + 1.2, '#5b6a4a');
    for (const kh of this.khals || []) line(kh.pts, kh.w, '#47727a');
    const roads = [...this.data.roads].sort((a, b) => a.w - b.w);
    // a soft worn verge either side of each road, so the road fades into the grass
    for (const rd of roads) line(rd.pts, rd.w + 5, rd.paved >= 1 ? 'rgba(128,124,98,0.35)' : 'rgba(160,138,100,0.4)');
    for (const rd of roads) line(rd.pts, rd.w + 2.4, rd.paved >= 1 ? 'rgba(112,108,92,0.55)' : 'rgba(168,142,104,0.6)');
    for (const rd of roads) line(rd.pts, rd.w + 1.2, rd.paved >= 1 ? '#5b5a55' : '#a08667');
    for (const rd of roads) line(rd.pts, rd.w, rd.paved >= 1 ? '#77756f' : rd.paved > 0 ? '#9a8a76' : '#bda27c');
    for (const b of this.data.buildings) poly([b.ring], null, '#5f554a');
    // the hill over the tunnel and the road banks: rough grass and bushes, not paddy or old road lines
    if (this.land) {
      const L = this.land, px = L.C * k * 1.6;
      for (let j = 0; j < L.nz; j++) for (let i = 0; i < L.nx; i++) {
        const q = L.raise[j * L.nx + i]; if (q < 0.5) continue;
        const [x, y] = P([L.X0 + i * L.C, L.Z0 + j * L.C]), a = Math.min(1, (q - 0.5) / 1.5);
        g.fillStyle = `hsla(${86 + r() * 18},${30 + r() * 14}%,${30 + r() * 12}%,${0.85 * a})`; g.fillRect(x - px / 2, y - px / 2, px, px);
        if (r() < 0.12 * a) { g.fillStyle = 'rgba(48,74,34,0.7)'; g.beginPath(); g.arc(x, y, (1.5 + r() * 2.5) * k, 0, 7); g.fill(); }
      }
      // worn earth and short grass fading out from the scan's edge into the field
      for (let j = 0; j < L.nz; j++) for (let i = 0; i < L.nx; i++) {
        const dd = L.dist[j * L.nx + i]; if (!(dd > 0 && dd < 9)) continue;
        const [x, y] = P([L.X0 + i * L.C, L.Z0 + j * L.C]), a = (1 - dd / 9) * 0.75;
        g.fillStyle = `hsla(${52 + r() * 22},${22 + r() * 12}%,${34 + r() * 10}%,${a})`; g.fillRect(x - px / 2, y - px / 2, px, px);
      }
      for (const rd of this.data.roads) if (rd.link) { line(rd.pts, rd.w + 1.2, rd.port ? '#5b5a55' : '#a08667'); line(rd.pts, rd.w, rd.port ? '#77756f' : '#bda27c'); }
    }
    // the airport's grounds: mown grass in stripes, with the runway, taxiway and apron for the map
    if (this.port) {
      const Pp = this.port, W = (u, v) => this.portWorld(u, v), box = (u0, u1, v0, v1) => [W(u0, v0), W(u1, v0), W(u1, v1), W(u0, v1)];
      poly([box(Pp.U0, Pp.U1, Pp.V0, Pp.V1)], null, '#9fbd68');
      for (let u = Pp.U0; u < Pp.U1; u += 40) poly([box(u, u + 20, Pp.V0, Pp.V1)], null, 'rgba(176,204,118,0.5)');
      poly([box(-760, 760, -26, 26)], null, '#b8b49c');
      poly([box(-750, 750, -20, 20)], null, '#4a4b4c');
      poly([box(-700, 700, 76, 94)], null, '#5e5f5d');
      for (const u of [-700, 0, 700]) poly([box(u - 9, u + 9, 18, 90)], null, '#5e5f5d');
      poly([box(-260, 140, 100, 180)], null, '#a3a29c');
      poly([box(-170, -10, 226, 260)], null, '#5a5a58');
      for (const [u0, u1, v0, v1] of this.portSolids) poly([box(u0, u1, v0, v1)], null, '#d8d6d0');
    }
    this.canvas = c;
    this.tex = new THREE.CanvasTexture(c); this.tex.colorSpace = THREE.SRGBColorSpace; this.tex.anisotropy = this.q.low ? 2 : 8;
  }

  groundMat() {
    const m = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 1 });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec2 vWxz;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWxz = position.xz;');
      sh.fragmentShader = 'varying vec2 vWxz;\nfloat hh(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }\nfloat vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hh(i), hh(i + vec2(1.0, 0.0)), f.x), mix(hh(i + vec2(0.0, 1.0)), hh(i + vec2(1.0, 1.0)), f.x), f.y); }\n'
        + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  float nz = vn(vWxz * 0.9) * 0.5 + vn(vWxz * 3.1) * 0.3 + vn(vWxz * 0.17) * 0.2;\n  diffuseColor.rgb *= 0.86 + nz * 0.26;');
    };
    return m;
  }

  // land in square pieces, so the far ones are skipped when out of sight
  buildGround() {
    const NC = 16, CH = (2 * HALF) / NC, SEG = this.q.low ? 20 : 32, mat = this.groundMat();
    this.groundMeshes = [];
    for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
      const x0 = -HALF + ci * CH, z0 = -HALF + cj * CH, n = SEG + 1;
      const pos = new Float32Array(n * n * 3), uv = new Float32Array(n * n * 2), idx = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const x = x0 + (i / SEG) * CH, z = z0 + (j / SEG) * CH, v = j * n + i;
        let y = this.terrain(x, z); const mh = this.modelH(x, z); if (mh != null) y = Math.min(y, mh - 0.6);
        if (this.land) { const L = this.land, ex = Math.min(x - L.X0, L.X0 + (L.nx - 1) * L.C - x, z - L.Z0, L.Z0 + (L.nz - 1) * L.C - z); if (ex > 0) { const gl = this.landAt(x, z); y = Math.min(y, (gl ?? y)) - Math.min(1, ex / 24) * 4; } }
        pos.set([x, y, z], v * 3); uv.set([(x + HALF) / (2 * HALF), 1 - (z + HALF) / (2 * HALF)], v * 2);
      }
      for (let j = 0; j < SEG; j++) for (let i = 0; i < SEG; i++) { const a = j * n + i, b = a + 1, c = a + n, d = c + 1; idx.push(a, c, b, b, c, d); }
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.name = 'land'; this.scene.add(m); this.groundMeshes.push(m);
    }
  }

  // the land round the user's models as one mesh, painted like the ground; it leaves the mouths of
  // the tunnel open where the hill would otherwise drop straight across them
  buildModelLandMesh() {
    const L = this.land; if (!L) return;
    const { nx, nz, C, X0, Z0, G, covered } = L, pos = new Float32Array(nx * nz * 3), uv = new Float32Array(nx * nz * 2), idx = [];
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) { const k = j * nx + i, x = X0 + i * C, z = Z0 + j * C; pos.set([x, G[k], z], k * 3); uv.set([(x + HALF) / (2 * HALF), 1 - (z + HALF) / (2 * HALF)], k * 2); }
    let cut = 0;
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      for (const t of [[a, c, b], [b, c, d]]) {
        const ys = t.map((q) => G[q]);
        if (Math.max(...ys) - Math.min(...ys) > 4 && t.some((q) => covered[q])) { cut++; continue; }
        idx.push(...t);
      }
    }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, this.groundMat()); m.material.side = THREE.DoubleSide; m.receiveShadow = true; m.name = 'land-round-models'; this.scene.add(m);
    this.landStats.cutTris = cut; this.landStats.tris = idx.length / 3;
  }

  buildWater() {
    const NC = 8, CH = (2 * HALF) / NC, S = this.q.low ? 10 : 6;
    const mat = new THREE.MeshStandardMaterial({ color: '#3d7c9c', roughness: 0.12, metalness: 0.05, transparent: true, opacity: 0.86 });
    this.waterMat = mat;
    for (let cj = 0; cj < NC; cj++) for (let ci = 0; ci < NC; ci++) {
      const x0 = -HALF + ci * CH, z0 = -HALF + cj * CH, n = Math.round(CH / S), pos = [];
      for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
        const xa = x0 + i * S, za = z0 + j * S, xb = xa + S, zb = za + S;
        let any = false; for (const [x, z] of [[xa, za], [xb, za], [xa, zb], [xb, zb], [xa + S / 2, za + S / 2]]) { const s = this.mcell(x, z); if (s >= 0 && this.Wm[s] && this.RL[s] === -32768) { any = true; break; } }
        if (!any) continue;
        const y = (x, z) => this.elev(x, z) - 0.3;
        pos.push(xa, y(xa, za), za, xa, y(xa, zb), zb, xb, y(xb, za), za, xb, y(xb, za), za, xa, y(xa, zb), zb, xb, y(xb, zb), zb);
      }
      if (!pos.length) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); m.name = 'water'; m.receiveShadow = true; this.scene.add(m);
    }
    this.buildRiver();
  }
  // the river as one smooth sheet of water, deeper blue-green in the middle, silty at the banks
  buildRiver() {
    const edge = new THREE.Color('#7f9f86'), mid = new THREE.Color('#3f7a8c'), cc = new THREE.Color();
    const X = [-1.06, -0.8, -0.45, 0, 0.45, 0.8, 1.06], pos = [], col = [], idx = [];
    for (const rv of this.mainRivers || []) {
      const P = rv.pts, hw = rv.w / 2, base = pos.length / 3;
      for (let i = 0; i < P.length; i++) {
        const a = P[Math.max(0, i - 1)], b = P[Math.min(P.length - 1, i + 1)], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L, nz = dx / L;
        for (const f of X) { pos.push(P[i][0] + nx * hw * f, rv.lv[i] + 0.02, P[i][1] + nz * hw * f); cc.copy(edge).lerp(mid, Math.min(1, (1 - Math.abs(f)) * 1.6)); col.push(cc.r, cc.g, cc.b); }
      }
      const n = X.length;
      for (let i = 0; i < P.length - 1; i++) { if (this.coast(P[i][0], P[i][1]) < -25 && this.coast(P[i + 1][0], P[i + 1][1]) < -25) continue; for (let k = 0; k < n - 1; k++) { const p0 = base + i * n + k, p1 = p0 + n; idx.push(p0, p1, p0 + 1, p0 + 1, p1, p1 + 1); } }
    }
    if (!idx.length) return;
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, metalness: 0.05, transparent: true, opacity: 0.92, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }));
    m.name = 'river'; m.receiveShadow = true; this.scene.add(m);
  }

  // the sea all round the island, out past the haze: pale and shallow by the beach, deep blue further
  // out, with a line of surf where the waves reach the sand
  buildSea() {
    if (this.sea == null) return;
    const NT = this.q.low ? 360 : 720, RS = [-4, 6, 18, 40, 90, 200, 450, 1000, 2500, 7000], n = RS.length;
    const shallow = new THREE.Color('#68b3ad'), mid = new THREE.Color('#3f8aa0'), deep = new THREE.Color('#2b6585');
    const pos = new Float32Array(NT * n * 3), col = new Float32Array(NT * n * 3), idx = [], cc = new THREE.Color();
    for (let a = 0; a < NT; a++) {
      const th = (a / NT) * Math.PI * 2, R = coastR(th), cx = Math.cos(th), sz = Math.sin(th);
      for (let k = 0; k < n; k++) {
        const r = R + RS[k], q = a * n + k; pos.set([cx * r, this.sea, sz * r], q * 3);
        const t = Math.max(0, RS[k]); if (t < 60) cc.copy(shallow).lerp(mid, t / 60); else cc.copy(mid).lerp(deep, Math.min(1, (t - 60) / 500));
        col.set([cc.r, cc.g, cc.b], q * 3);
      }
    }
    for (let a = 0; a < NT; a++) { const b = (a + 1) % NT; for (let k = 0; k < n - 1; k++) { const p0 = a * n + k, p1 = b * n + k; idx.push(p0, p0 + 1, p1, p1, p0 + 1, p1 + 1); } }
    const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.setIndex(idx); geo.computeVertexNormals(); geo.computeBoundingSphere();
    const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.12, metalness: 0.08 })); m.name = 'sea'; m.receiveShadow = true; this.scene.add(m);
    // surf: a soft white band along the waterline
    const fp = [], fc = [];
    for (let a = 0; a <= NT; a++) {
      const th = (a / NT) * Math.PI * 2, R = coastR(th), cx = Math.cos(th), sz = Math.sin(th);
      for (const [dr, al] of [[-5.5, 0], [-2.5, 1], [3, 0]]) { fp.push(cx * (R + dr), this.sea + 0.03, sz * (R + dr)); fc.push(1, 1, 1, al * 0.75); }
    }
    const fi = []; for (let a = 0; a < NT; a++) for (let k = 0; k < 2; k++) { const p0 = a * 3 + k, p1 = (a + 1) * 3 + k; fi.push(p0, p0 + 1, p1, p1, p0 + 1, p1 + 1); }
    const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3)); fg.setAttribute('color', new THREE.Float32BufferAttribute(fc, 4)); fg.setIndex(fi); fg.computeVertexNormals();
    const fm = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 })); fm.name = 'surf'; this.scene.add(fm);
    this.seaMesh = m;
  }

  // roads as flat strips laid on the land, so they stay sharp up close
  buildRoads() {
    // laid with the user's American road: its asphalt and painted lines (models/road.jpg) run along every
    // road. Wide roads keep the yellow middle lines; village lanes keep the white edge lines and plain
    // asphalt between, and near a junction the middle lines stop so crossings stay clean
    const NC = 4, CH = (2 * HALF) / NC, groups = new Map();
    const tint = { 1: new THREE.Color('#ffffff'), 0.5: new THREE.Color('#e9e2d6'), 0: new THREE.Color('#d9cbb3') };
    const cBr = new THREE.Color('#c9c9c4');
    for (const rd of this.data.roads) {
      if (rd.w < 2.5) continue;
      const pts0 = [];
      for (let i = 0; i < rd.pts.length - 1; i++) { const [ax, az] = rd.pts[i], [bx, bz] = rd.pts[i + 1], L = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(L / 5)); for (let s = 0; s < n; s++) pts0.push([ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n]); }
      pts0.push(rd.pts[rd.pts.length - 1]);
      const pts = pts0.filter((p) => !this.inModel(p[0], p[1], 2) && (rd.link || this.landRaise(p[0], p[1]) < 0.8));
      if (pts.length < 2) continue;
      const mid = rd.pts[rd.pts.length >> 1], key = Math.min(NC - 1, Math.max(0, Math.floor((mid[0] + HALF) / CH))) + ',' + Math.min(NC - 1, Math.max(0, Math.floor((mid[1] + HALF) / CH)));
      const G = groups.get(key) || groups.set(key, { pos: [], col: [], uv: [] }).get(key);
      const c = rd.bridge ? cBr : tint[rd.paved] || tint[1], hw = rd.w / 2, wide = rd.w >= 5.5;
      const Y = (x, z) => (rd.deck != null ? rd.deck : Math.max(this.base(x, z), (this.surface(x, z) ?? -1e9) + 0.05)) + (rd.cls === 2 ? 0.1 : 0.07);
      const sec = [];
      let run = 0;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
        let dx = b[0] - a[0], dz = b[1] - a[1]; const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
        if (i) run += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        const [x, z] = pts[i], l = [x - dz * hw, z + dx * hw], r = [x + dz * hw, z - dx * hw];
        sec.push({ l: [l[0], Y(l[0], l[1]), l[1]], c: [x, Y(x, z), z], r: [r[0], Y(r[0], r[1]), r[1]], s: run });
      }
      const total = run;
      for (let i = 1; i < sec.length; i++) {
        const A = sec[i - 1], B = sec[i];
        // the paint pattern for this stretch: one mapping for both ends, so the lines never smear
        const lines = wide && A.s > 14 && B.s < total - 14;
        const ue = lines ? 0.02 : 0.03, um = lines ? 0.5 : 0.4, ur = lines ? 0.98 : 0.03, tile = lines ? rd.w : hw / 0.37;
        const va = A.s / tile, vb = B.s / tile;
        const quad = (p, q, pu, qu) => {
          G.pos.push(...A[p], ...B[p], ...A[q], ...A[q], ...B[p], ...B[q]);
          G.uv.push(pu, va, pu, vb, qu, va, qu, va, pu, vb, qu, vb);
          for (let k = 0; k < 6; k++) G.col.push(c.r, c.g, c.b);
        };
        quad('l', 'c', ue, um); quad('c', 'r', um, ur);
      }
    }
    let map = null;
    if (typeof document !== 'undefined' && document.createElementNS) {
      map = new THREE.TextureLoader().load(this.roadTex || 'models/road.jpg');
      map.wrapS = map.wrapT = THREE.RepeatWrapping; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = this.q.low ? 4 : 8;
    }
    const mat = new THREE.MeshStandardMaterial({ map, color: map ? '#ffffff' : '#5d5c58', vertexColors: true, roughness: 0.92, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    mat.userData.texFile = 'road.jpg';
    for (const G of groups.values()) {
      if (!G.pos.length) continue;
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(G.uv, 2)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); m.receiveShadow = true; m.name = 'roads'; this.scene.add(m);
    }
  }

  // houses: tin-roofed homes with a sloped roof, bigger brick or plaster buildings with a flat roof
  buildBuildings() {
    const NC = 8, CH = (2 * HALF) / NC, groups = new Map(), r = rng(17);
    const pick = (L) => { let t = r() * 100; for (const [c, w] of L) { if ((t -= w) <= 0) return c; } return L[0][0]; };
    for (const b of this.data.buildings) {
      const key = Math.min(NC - 1, Math.max(0, Math.floor((b.c[0] + HALF) / CH))) + ',' + Math.min(NC - 1, Math.max(0, Math.floor((b.c[1] + HALF) / CH)));
      const G = groups.get(key) || groups.set(key, { pos: [], col: [] }).get(key);
      const ring = ringArea(b.ring) < 0 ? b.ring.slice().reverse() : b.ring;
      const y0 = b.base - 0.4, y1 = b.base + b.h;
      const wall = new THREE.Color(b.mosque ? '#eeeae0' : b.big ? (r() < 0.5 ? WALLS.plaster : WALLS.brick) : pick([[WALLS.tin, 45], [WALLS.mud, 20], [WALLS.brick, 15], [WALLS.bamboo, 12], [WALLS.plaster, 8]]));
      const roof = new THREE.Color(b.mosque ? '#4f8f6a' : b.big ? '#b7b0a3' : pick(ROOFS));
      wall.offsetHSL(0, 0, (r() - 0.5) * 0.06); roof.offsetHSL(0, 0, (r() - 0.5) * 0.06);
      const tri = (a, bb, c, col) => { G.pos.push(...a, ...bb, ...c); for (let q = 0; q < 3; q++) G.col.push(col.r, col.g, col.b); };
      const quad = (a, bb, c, d, col) => { tri(a, bb, c, col); tri(a, c, d, col); };
      for (let i = 0; i < ring.length; i++) { const p = ring[i], q = ring[(i + 1) % ring.length]; quad([p[0], y0, p[1]], [q[0], y0, q[1]], [q[0], y1, q[1]], [p[0], y1, p[1]], wall); }
      const rect = ring.length === 4 && !b.big && b.area < 400;
      if (rect) {
        // gable roof along the long side, with a little overhang
        const [c0, c1] = b.c ? [b.c[0], b.c[1]] : centroid(ring);
        const o = ring.map((p) => { const dx = p[0] - c0, dz = p[1] - c1, L = Math.hypot(dx, dz) || 1, e = 0.45 / L + 1; return [c0 + dx * e, c1 + dz * e]; });
        const L01 = Math.hypot(o[1][0] - o[0][0], o[1][1] - o[0][1]), L12 = Math.hypot(o[2][0] - o[1][0], o[2][1] - o[1][1]);
        const s = L01 >= L12 ? 0 : 1, A = o[s], B = o[(s + 1) % 4], C = o[(s + 2) % 4], D = o[(s + 3) % 4];
        const rise = Math.min(L01, L12) * 0.28, ye = y1 - 0.15, yr = y1 + rise;
        const m1 = [(B[0] + C[0]) / 2, yr, (B[1] + C[1]) / 2], m2 = [(D[0] + A[0]) / 2, yr, (D[1] + A[1]) / 2];
        const a3 = [A[0], ye, A[1]], b3 = [B[0], ye, B[1]], c3 = [C[0], ye, C[1]], d3 = [D[0], ye, D[1]];
        quad(a3, b3, m1, m2, roof); quad(c3, d3, m2, m1, roof);
        const gab = wall.clone().multiplyScalar(0.92);
        tri([B[0], y1, B[1]], [C[0], y1, C[1]], m1, gab); tri([D[0], y1, D[1]], [A[0], y1, A[1]], m2, gab);
        b.top = y1 + rise * 0.5;
      } else {
        const tris = THREE.ShapeUtils.triangulateShape(ring.map((p) => new THREE.Vector2(p[0], p[1])), []);
        for (const [a, bb, c] of tris) tri([ring[a][0], y1, ring[a][1]], [ring[bb][0], y1, ring[bb][1]], [ring[c][0], y1, ring[c][1]], roof);
        if (b.mosque && b.area > 30) { const [cx, cz] = b.c, R = Math.min(4, Math.sqrt(b.area) * 0.22); const seg = 10; for (let i = 0; i < seg; i++) { const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2; for (let k = 0; k < 3; k++) { const t0 = (k / 3) * Math.PI / 2, t1 = ((k + 1) / 3) * Math.PI / 2; const P = (a, t) => [cx + Math.cos(a) * Math.cos(t) * R, y1 + Math.sin(t) * R, cz + Math.sin(a) * Math.cos(t) * R]; quad(P(a0, t0), P(a1, t0), P(a1, t1), P(a0, t1), roof); } } }
      }
    }
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, side: THREE.DoubleSide });
    for (const G of groups.values()) {
      const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(G.pos, 3)); geo.setAttribute('color', new THREE.Float32BufferAttribute(G.col, 3)); geo.computeVertexNormals();
      const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; m.name = 'buildings'; this.scene.add(m);
    }
  }

  // the villagers' walking grid: 1 m cells, houses stand up as walls, water as water
  buildCore() {
    const n = CORE * 2, g = new Int16Array(n * n), w = new Int16Array(n * n).fill(-32768), X0 = this.cx - CORE, Z0 = this.cz - CORE;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const x = X0 + i + 0.5, z = Z0 + j + 0.5, k = j * n + i, s = this.mcell(x, z);
      let y = this.terrain(x, z);
      if (this.Bm[s] || this.Bm[this.mcell(x + 2, z)] || this.Bm[this.mcell(x, z + 2)]) { const b = this.buildingAt(x, z); if (b) y = b.top; }
      if (this.Wm[s]) { const by = this.bridgeAt(x, z); if (by != null) y = by; else w[k] = Math.round(this.surface(x, z) * 100); }
      else y += this.roadLift(x, z);
      g[k] = Math.round(Math.max(-300, Math.min(290, y)) * 100);
    }
    this.core = new Field({ minX: X0, minZ: Z0, cell: 1, nx: n, nz: n }, g, w);
  }

  findSpawn() {
    let best = null;
    const p = [this.cx + Math.cos(this.mid.ang) * 12, this.cz + Math.sin(this.mid.ang) * 12];
    const c = this.core.nearestWalkable(...this.core.cellOf(p[0], p[1]), 60);
    return c ? this.core.center(...c) : p;
  }

  // ---------- trees along the real roads and in the homestead groves ----------
  treeSpots(prop, avoid, maxR, cap) {
    const r = rng(prop.seed || 11), sp = prop.spacing || [7, 12], gap = prop.gap ?? 0.2, sc = prop.scale || [0.45, 0.62];
    const cellSz = 16, grid = new Map(), out = [];
    const key = (x, z) => Math.floor(x / cellSz) * 100003 + Math.floor(z / cellSz);
    const near = (x, z, d) => { const gi = Math.floor(x / cellSz), gj = Math.floor(z / cellSz); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of grid.get((gi + a) * 100003 + gj + b) || []) if (Math.hypot(t.x - x, t.z - z) < Math.max(d, t.sp)) return true; return false; };
    const free = (x, z) => {
      if (Math.abs(x) > HALF - 10 || Math.abs(z) > HALF - 10 || Math.hypot(x, z) > maxR || this.off(x, z, 4)) return false;
      for (const [dx, dz] of [[0, 0], [2.5, 0], [-2.5, 0], [0, 2.5], [0, -2.5]]) { const s = this.mcell(x + dx, z + dz); if (s < 0 || this.Wm[s] || this.Bm[s] || this.Rm[s] || this.Km[s]) return false; }
      if (this.model && x > this.model.x0 - 6 && x < this.model.x1 + 6 && z > this.model.z0 - 6 && z < this.model.z1 + 6 && !(this.landRaise(x, z) > 1.2 && !this.nearModelMesh(x, z, 7))) return false;
      return !avoid.some(([ax, az, ar]) => Math.hypot(ax - x, az - z) < ar);
    };
    const add = (x, z, s) => {
      if (out.length >= cap || !free(x, z) || near(x, z, s)) return;
      const k = key(x, z), L = grid.get(k) || grid.set(k, []).get(k);
      if (r() < gap) { L.push({ x, z, sp: s }); return; }
      const t = { x, z, y: this.base(x, z) - 0.15, sp: s, s: sc[0] + r() * (sc[1] - sc[0]), rot: r() * Math.PI * 2, lean: (r() - 0.5) * 0.06 };
      L.push(t); out.push(t);
    };
    // trees and scrub on the hill over the tunnel and on the road banks, so the land looks grown over
    if (this.land) {
      const L = this.land;
      for (let j = 2; j < L.nz - 2; j += 2) for (let i = 2; i < L.nx - 2; i += 2) {
        const k = j * L.nx + i; if (L.raise[k] < 1.2 || r() > 0.5) continue;
        const x = L.X0 + (i + (r() - 0.5) * 2) * L.C, z = L.Z0 + (j + (r() - 0.5) * 2) * L.C;
        if (!this.nearModelMesh(x, z, 7)) add(x, z, 6 + r() * 6);
      }
    }
    // roads nearest the village first, so the cap trims the far edge
    const roads = this.data.roads.filter((rd) => rd.w >= 2.5 && !rd.bridge).map((rd) => ({ rd, d: Math.min(...rd.pts.map((p) => Math.hypot(p[0], p[1]))) })).filter((o) => o.d < maxR).sort((a, b) => a.d - b.d);
    for (const { rd } of roads) {
      for (const side of [-1, 1]) {
        let carry = r() * 6;
        for (let i = 0; i < rd.pts.length - 1; i++) {
          const [ax, az] = rd.pts[i], [bx, bz] = rd.pts[i + 1], L = Math.hypot(bx - ax, bz - az); if (L < 0.1) continue;
          const dx = (bx - ax) / L, dz = (bz - az) / L;
          let s = carry;
          for (; s < L; ) { const step = sp[0] + r() * (sp[1] - sp[0]); const off = rd.w / 2 + (rd.khalSide === side ? 6.8 + r() * 2 : 2.2 + r() * 2.5); add(ax + dx * s - dz * off * side, az + dz * s + dx * off * side, step); s += step; }
          carry = s - L;
        }
      }
    }
    // groves round the homes and in woods and orchards
    for (const a of this.data.land) {
      const dens = a.kind === 'wood' || a.kind === 'forest' || a.kind === 'orchard' ? 1 / 140 : a.kind === 'residential' ? 1 / 420 : 0;
      if (!dens) continue;
      for (const ring of a.rings) {
        let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of ring) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[1]); z1 = Math.max(z1, p[1]); }
        if (Math.hypot((x0 + x1) / 2, (z0 + z1) / 2) > maxR + Math.hypot(x1 - x0, z1 - z0) / 2) continue;
        const N = Math.min(600, Math.abs(ringArea(ring)) * dens);
        for (let i = 0; i < N; i++) { const x = x0 + r() * (x1 - x0), z = z0 + r() * (z1 - z0); if (inRing(ring, x, z)) add(x, z, 6 + r() * 5); }
      }
    }
    // the real tree belts and groves (ESA WorldCover), nearest the village first so the cap trims the
    // far edge; one tree to roughly every 10 m square of tree cover, a little thinner on slow phones
    if (this.cover) {
      const cells = [], keep = this.q.low ? 0.55 : 0.9;
      for (let j = 0; j < NCV; j++) for (let i = 0; i < NCV; i++) {
        if (this.cover[j * NCV + i] !== 1) continue;
        const x = -HALF + (i + 0.5) * CC, z = -HALF + (j + 0.5) * CC; if (Math.hypot(x, z) > maxR) continue;
        cells.push([x, z, Math.hypot(x - this.cx, z - this.cz)]);
      }
      cells.sort((a, b) => a[2] - b[2]);
      for (const [x, z] of cells) { if (out.length >= cap) break; if (r() < keep) add(x + (r() - 0.5) * CC, z + (r() - 0.5) * CC, 7 + r() * 3.5); }
    }
    // a ring of trees round many houses, as in every Bengal homestead
    const houses = this.data.buildings.filter((b) => !b.big && Math.hypot(b.c[0], b.c[1]) < maxR).sort((a, b) => Math.hypot(a.c[0], a.c[1]) - Math.hypot(b.c[0], b.c[1]));
    for (const b of houses) { if (r() < 0.45) continue; for (let i = 0; i < 2; i++) { const a = r() * Math.PI * 2, d = Math.sqrt(b.area) * 0.7 + 4 + r() * 5; add(b.c[0] + Math.cos(a) * d, b.c[1] + Math.sin(a) * d, 7 + r() * 4); } }
    if (this.core) for (const t of out) if (this.inCore(t.x, t.z, 0)) this.core.block(t.x, t.z, 0.5 * t.s + 0.2);
    return out;
  }

  // ---------- what is here ----------
  summary() {
    const d = this.data, nearPlaces = d.places.filter((p) => p.name).map((p) => ({ ...p, d: Math.hypot(p.x, p.z) })).sort((a, b) => a.d - b.d);
    const named = (L) => [...new Set(L.filter((x) => x.name).map((x) => x.name))];
    return {
      buildings: d.buildings.length, roadKm: d.roads.reduce((s, r) => s + r.pts.reduce((a, p, i) => a + (i ? Math.hypot(p[0] - r.pts[i - 1][0], p[1] - r.pts[i - 1][1]) : 0), 0), 0) / 1000,
      waterHa: this.waterArea / 10000, rivers: named(d.rivers), places: nearPlaces.slice(0, 8).map((p) => p.name), centre: nearPlaces[0] && nearPlaces[0].name,
      mosques: d.pois.filter((p) => p.kind === 'place_of_worship').length, schools: d.pois.filter((p) => /school|college/.test(p.kind)).length, markets: d.pois.filter((p) => p.kind === 'marketplace').length,
      demOk: this.demOk, demRange: this.demRange,
    };
  }
}

export { inRing, ringArea };
