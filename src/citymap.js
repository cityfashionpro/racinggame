// Map data for the open city: OpenStreetMap tiles (about 1.1 km square) are
// fetched from the Overpass API when the car comes near and kept in the
// browser (IndexedDB), so a part of Dhaka once visited loads at once.
// Road, building and river data © OpenStreetMap contributors, ODbL 1.0.
import { MIRRORS, pickTags, TILE } from './geo.js';

export { TILE };
const DB = 'rg-city', STORE = 'tiles', VERSION_KEY = 'c2:';

const ROADS = 'motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|road|track|motorway_link|trunk_link|primary_link|secondary_link|tertiary_link';

function query(s, w, n, e) {
  const bb = `${s},${w},${n},${e}`;
  return `[out:json][timeout:60];
(
  way[highway~"^(${ROADS})$"](${bb});
  way[building](${bb});
  way[natural=water](${bb});
  way[leisure~"^(park|garden|playground|pitch)$"](${bb});
  way[landuse~"^(grass|recreation_ground|cemetery|village_green|forest|meadow)$"](${bb});
  way[waterway~"^(river|riverbank|canal)$"](${bb});
  node[highway~"^(street_lamp|traffic_signals)$"](${bb});
  node[power~"^(pole|tower)$"](${bb});
  node[natural=tree](${bb});
  node[shop][name](${bb});
  node[amenity][name](${bb});
);
out geom;
(relation[natural=water](${bb}); relation[leisure=park](${bb}););
out geom;`;
}

export function tileBounds(key) {
  const [ty, tx] = key.split('_').map(Number);
  return { s: ty * TILE, n: (ty + 1) * TILE, w: tx * TILE, e: (tx + 1) * TILE };
}

// ---------- IndexedDB cache (localStorage is too small for city tiles) ----------
let dbp = null;
function db() {
  if (dbp) return dbp;
  dbp = new Promise((res) => {
    try {
      const r = indexedDB.open(DB, 1);
      r.onupgradeneeded = () => r.result.createObjectStore(STORE);
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch { res(null); }
  });
  return dbp;
}
async function cacheGet(key) {
  const d = await db();
  if (!d) return null;
  return new Promise((res) => {
    try {
      const q = d.transaction(STORE, 'readonly').objectStore(STORE).get(VERSION_KEY + key);
      q.onsuccess = () => res(q.result || null);
      q.onerror = () => res(null);
    } catch { res(null); }
  });
}
async function cachePut(key, val) {
  const d = await db();
  if (!d) return;
  try { d.transaction(STORE, 'readwrite').objectStore(STORE).put(val, VERSION_KEY + key); } catch {}
}
export async function clearCityCache() {
  const d = await db();
  if (!d) return;
  await new Promise((res) => { try { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).clear(); t.oncomplete = res; t.onerror = res; } catch { res(); } });
}

async function fetchWithTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctrl.signal }); } finally { clearTimeout(t); }
}

export const cityLog = [];

export async function loadCityTile(key, onStatus = () => {}) {
  const cached = await cacheGet(key);
  if (cached) return cached;
  const b = tileBounds(key);
  const body = 'data=' + encodeURIComponent(query(b.s.toFixed(5), b.w.toFixed(5), b.n.toFixed(5), b.e.toFixed(5)));
  const good = localStorage.getItem('rg-overpass');
  const order = good && MIRRORS.includes(good) ? [good, ...MIRRORS.filter((m) => m !== good)] : MIRRORS;
  let lastErr;
  for (const url of order) {
    try {
      onStatus(`ম্যাপ ডেটা আনছি… (${new URL(url).host})`);
      const res = await fetchWithTimeout(url, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body }, 70000);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      if (json.remark && !(json.elements || []).length) throw new Error('Overpass: ' + String(json.remark).slice(0, 120));
      const slim = slimCity(json);
      cityLog.push(`${key}: ${slim.ways.length} ways, ${slim.nodes.length} nodes, ${slim.rels.length} rels`);
      cachePut(key, slim);
      try { localStorage.setItem('rg-overpass', url); } catch {}
      return slim;
    } catch (err) {
      lastErr = err;
      cityLog.push(`${key} ${new URL(url).host}: ${err.name === 'AbortError' ? 'timeout' : err.message}`);
    }
  }
  throw lastErr || new Error('No Overpass mirror responded');
}

const r7 = (v) => Math.round(v * 1e7) / 1e7;

function slimCity(json) {
  const out = { ways: [], nodes: [], rels: [] };
  for (const el of json.elements || []) {
    if (el.type === 'way' && el.geometry && el.nodes) {
      const geom = [], ids = [];
      for (let i = 0; i < el.geometry.length; i++) {
        const g = el.geometry[i];
        if (!g) continue;
        geom.push([r7(g.lat), r7(g.lon)]); ids.push(el.nodes[i]);
      }
      if (geom.length >= 2) out.ways.push({ id: el.id, tags: pickTags(el.tags), nodes: ids, geom });
    } else if (el.type === 'node') {
      out.nodes.push({ id: el.id, lat: el.lat, lon: el.lon, tags: pickTags(el.tags) });
    } else if (el.type === 'relation' && el.members) {
      // water areas drawn as multipolygons (the Buriganga is one)
      const outer = [], inner = [];
      for (const m of el.members) {
        if (m.type !== 'way' || !m.geometry) continue;
        const g = m.geometry.filter(Boolean).map((p) => [r7(p.lat), r7(p.lon)]);
        if (g.length >= 2) (m.role === 'inner' ? inner : outer).push(g);
      }
      if (outer.length) out.rels.push({ id: el.id, tags: pickTags(el.tags), outer: joinRings(outer), inner: joinRings(inner) });
    }
  }
  return out;
}

// Join member ways that share end points into closed rings.
function joinRings(parts) {
  const rings = [];
  const left = parts.map((p) => p.slice());
  const same = (a, b) => Math.abs(a[0] - b[0]) < 1e-7 && Math.abs(a[1] - b[1]) < 1e-7;
  while (left.length) {
    let ring = left.shift();
    let grew = true;
    while (!same(ring[0], ring[ring.length - 1]) && grew) {
      grew = false;
      for (let i = 0; i < left.length; i++) {
        const p = left[i], end = ring[ring.length - 1];
        if (same(p[0], end)) ring = ring.concat(p.slice(1));
        else if (same(p[p.length - 1], end)) ring = ring.concat(p.slice(0, -1).reverse());
        else if (same(p[p.length - 1], ring[0])) ring = p.slice(0, -1).concat(ring);
        else if (same(p[0], ring[0])) ring = p.slice(1).reverse().concat(ring);
        else continue;
        left.splice(i, 1); grew = true; break;
      }
    }
    if (ring.length >= 4) rings.push(ring);
  }
  return rings;
}
