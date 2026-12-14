// Map projection and OpenStreetMap (Overpass API) loading.
// Road and building data © OpenStreetMap contributors, ODbL 1.0.

// Start point: Babubazar bridge approach, Old Dhaka (heading south-west).
export const START = { lat: 23.70749, lon: 90.4007644, heading: 226.83 };

const R_LAT = 110574; // metres per degree latitude (approx. at 23.7°N)
const R_LON = 111320 * Math.cos((START.lat * Math.PI) / 180);

// Local metres: +x = east, +z = south (three.js convention), origin at START.
export function project(lat, lon) {
  return { x: (lon - START.lon) * R_LON, z: -(lat - START.lat) * R_LAT };
}
export function unproject(x, z) {
  return { lat: START.lat - z / R_LAT, lon: START.lon + x / R_LON };
}

export const MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const CACHE_PREFIX = 'rg-osm-v2:';

function tileQuery(s, w, n, e) {
  const bb = `${s},${w},${n},${e}`;
  return `[out:json][timeout:40];
(
  way[highway](${bb});
  way[building](${bb});
  way[natural=water](${bb});
  way[waterway~"^(river|riverbank|canal)$"](${bb});
  node[highway~"^(street_lamp|traffic_signals)$"](${bb});
  node[power~"^(pole|tower)$"](${bb});
  node[natural=tree](${bb});
  node[shop][name](${bb});
  node[amenity][name](${bb});
);
out geom;`;
}

async function fetchWithTimeout(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

export const loadErrors = [];
export const loadLog = [];

// Tile size in degrees (~1.1 km). Tiles are cached in localStorage.
export const TILE = 0.01;

export function tileKey(lat, lon) {
  return `${Math.floor(lat / TILE)}_${Math.floor(lon / TILE)}`;
}

export async function loadTile(key, onStatus = () => {}) {
  const cached = readCache(key);
  if (cached) return cached;
  const [ty, tx] = key.split('_').map(Number);
  const s = (ty * TILE).toFixed(5), n = ((ty + 1) * TILE).toFixed(5);
  const w = (tx * TILE).toFixed(5), e = ((tx + 1) * TILE).toFixed(5);
  const body = 'data=' + encodeURIComponent(tileQuery(s, w, n, e));
  let lastErr;
  // try the mirror that worked last time first
  const good = localStorage.getItem('rg-overpass');
  const order = good && MIRRORS.includes(good) ? [good, ...MIRRORS.filter((m) => m !== good)] : MIRRORS;
  for (const url of order) {
    try {
      onStatus(`ম্যাপ ডেটা আনছি… (${new URL(url).host})`);
      const res = await fetchWithTimeout(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body,
      }, 45000);
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const t0 = performance.now();
      const json = await res.json();
      if (json.remark && !(json.elements || []).length) throw new Error('Overpass: ' + String(json.remark).slice(0, 120));
      const slim = slimOsm(json);
      loadLog.push(`${key} ${new URL(url).host}: ${(json.elements || []).length} items, ${Math.round(performance.now() - t0)} ms parse`);
      writeCache(key, slim);
      try { localStorage.setItem('rg-overpass', url); } catch {}
      return slim;
    } catch (err) {
      lastErr = err;
      console.warn('Overpass failed', url, err);
      loadErrors.push(`${new URL(url).host}: ${err.name === 'AbortError' ? 'timeout' : err.message}`);
    }
  }
  throw lastErr || new Error('No Overpass mirror responded');
}

// Keep only what the game uses so it fits into localStorage.
function slimOsm(json) {
  const out = { ways: [], nodes: [] };
  for (const el of json.elements || []) {
    if (el.type === 'way' && el.geometry && el.nodes) {
      const geom = [];
      const ids = [];
      for (let i = 0; i < el.geometry.length; i++) {
        const g = el.geometry[i];
        if (!g) continue; // outside the requested bbox
        geom.push([+g.lat.toFixed(7), +g.lon.toFixed(7)]);
        ids.push(el.nodes[i]);
      }
      if (geom.length < 2) continue;
      out.ways.push({ id: el.id, tags: pickTags(el.tags), nodes: ids, geom });
    } else if (el.type === 'node') {
      out.nodes.push({ id: el.id, lat: el.lat, lon: el.lon, tags: pickTags(el.tags) });
    }
  }
  return out;
}

const KEEP = /^(water|highway|name|name:bn|name:en|ref|lanes|width|oneway|bridge|layer|surface|smoothness|building|building:levels|height|natural|waterway|power|shop|amenity|junction|tunnel|sidewalk|leisure|landuse|religion|historic)$/;
export function pickTags(tags = {}) {
  const t = {};
  for (const k in tags) if (KEEP.test(k)) t[k] = tags[k];
  return t;
}

function readCache(key) {
  try {
    const s = localStorage.getItem(CACHE_PREFIX + key);
    return s ? JSON.parse(s) : null;
  } catch { return null; }
}
function writeCache(key, data) {
  try { localStorage.setItem(CACHE_PREFIX + key, JSON.stringify(data)); }
  catch { /* storage full: ignore, will refetch next time */ }
}
export function clearCache() {
  for (let i = localStorage.length - 1; i >= 0; i--) {
    const k = localStorage.key(i);
    if (k && k.startsWith(CACHE_PREFIX)) localStorage.removeItem(k);
  }
}

// Shared store of everything loaded so far (deduplicated by OSM id).
export class OsmStore {
  constructor() {
    this.ways = new Map();
    this.nodes = new Map();
    this.loadedTiles = new Set();
    this.pending = new Map();
  }
  add(tile) {
    const fresh = { ways: [], nodes: [] };
    for (const w of tile.ways) {
      const old = this.ways.get(w.id);
      if (old) {
        // Same way clipped by two tiles: merge node lists by id.
        if (old.tags.highway && mergeWay(old, w)) fresh.ways.push(old);
        continue;
      }
      this.ways.set(w.id, w);
      fresh.ways.push(w);
    }
    for (const n of tile.nodes) {
      if (this.nodes.has(n.id)) continue;
      this.nodes.set(n.id, n);
      fresh.nodes.push(n);
    }
    return fresh;
  }
  async ensure(lat, lon, onStatus) {
    const key = tileKey(lat, lon);
    if (this.loadedTiles.has(key)) return null;
    if (this.pending.has(key)) return this.pending.get(key);
    const p = loadTile(key, onStatus).then((tile) => {
      this.loadedTiles.add(key);
      this.pending.delete(key);
      return this.add(tile);
    }, (err) => { this.pending.delete(key); throw err; });
    this.pending.set(key, p);
    return p;
  }
}

// Merge geometry of a way that was clipped differently in two tiles.
function mergeWay(a, b) {
  const have = new Set(a.nodes);
  if (b.nodes.every((id) => have.has(id))) return false;
  // Rebuild in the original order using the union, ordered by the full node list
  // when one of them contains it; otherwise append the extension at the matching end.
  const idx = new Map();
  a.nodes.forEach((id, i) => idx.set(id, a.geom[i]));
  b.nodes.forEach((id, i) => idx.set(id, b.geom[i]));
  // Both are contiguous sub-ranges of the same original list; join on overlap.
  let nodes;
  const bFirstInA = a.nodes.indexOf(b.nodes[0]);
  const aFirstInB = b.nodes.indexOf(a.nodes[0]);
  if (bFirstInA >= 0) nodes = a.nodes.slice(0, bFirstInA).concat(b.nodes);
  else if (aFirstInB >= 0) nodes = b.nodes.slice(0, aFirstInB).concat(a.nodes);
  else return false; // disjoint pieces: keep the first one
  // remove possible duplicates while keeping order
  const seen = new Set();
  nodes = nodes.filter((id) => (seen.has(id) ? false : (seen.add(id), true)));
  a.nodes = nodes;
  a.geom = nodes.map((id) => idx.get(id));
  return true;
}
