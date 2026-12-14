// Follows the real road from the start point using OpenStreetMap road data,
// and turns it into a smooth, finely sampled centreline the game drives on.
import { project, unproject, START, tileKey, TILE } from './geo.js';

const DRIVABLE = {
  motorway: 0, trunk: 0, primary: 0, secondary: 10, tertiary: 18,
  motorway_link: 6, trunk_link: 6, primary_link: 6, secondary_link: 14, tertiary_link: 20,
  unclassified: 30, residential: 38, living_street: 55, service: 70, road: 40, track: 90,
};

export function isDrivable(tags) {
  return tags && tags.highway in DRIVABLE && tags.area !== 'yes';
}

export function onewayDir(tags) {
  const o = tags.oneway;
  if (o === 'yes' || o === '1' || o === 'true') return 1;
  if (o === '-1' || o === 'reverse') return -1;
  if (o === 'no') return 0;
  if (tags.junction === 'roundabout' || tags.highway === 'motorway') return 1;
  return 0;
}

export function defaultWidth(tags) {
  const w = parseFloat(tags.width);
  if (w > 2 && w < 40) return w;
  const ow = onewayDir(tags) !== 0;
  const lanes = parseInt(tags.lanes, 10);
  if (lanes > 0 && lanes < 10) return Math.max(3.5, lanes * 3.3);
  const base = {
    motorway: 11, trunk: 12, primary: 10, secondary: 8.5, tertiary: 7,
    unclassified: 6, residential: 5.5, living_street: 4.5, service: 4, road: 6, track: 3.5,
  }[(tags.highway || '').replace('_link', '')] || 6;
  if ((tags.highway || '').endsWith('_link')) return 6;
  return ow ? Math.max(6, base * 0.7) : base;
}

function isBridge(tags) {
  return tags.bridge && tags.bridge !== 'no';
}

// Road quality 0 (perfect) … 1 (very broken). Old Dhaka roads are rough by default.
function roughness(tags) {
  const sm = tags.smoothness;
  const map = { excellent: 0.05, good: 0.2, intermediate: 0.45, bad: 0.7, very_bad: 0.85, horrible: 1, very_horrible: 1, impassable: 1 };
  if (sm && sm in map) return map[sm];
  const sf = tags.surface;
  if (sf && /unpaved|dirt|gravel|ground|compacted|sand|mud/.test(sf)) return 0.9;
  if (isBridge(tags)) return 0.25;
  const h = tags.highway || '';
  if (/trunk|motorway/.test(h)) return 0.3;
  if (/primary/.test(h)) return 0.45;
  return 0.6;
}

const SPACING = 2; // metres between fine route points

// Where the drive heads: the Padma bridge at Mawa, reached via Keraniganj and
// the Dhaka-Mawa road (N8). Only used as a direction for choosing roads.
export const GOAL = { lat: 23.452, lon: 90.262, name: 'পদ্মা সেতু (মাওয়া)' };

// Cost per metre for planning: big roads are cheap, lanes are expensive.
const COST = {
  motorway: 0.9, trunk: 1.0, primary: 1.1, secondary: 1.35, tertiary: 1.6,
  motorway_link: 1.1, trunk_link: 1.15, primary_link: 1.2, secondary_link: 1.4, tertiary_link: 1.7,
  unclassified: 2.4, residential: 3.0, living_street: 4.5, service: 6, road: 2.5, track: 8,
};
function wayCost(tags) {
  let c = COST[tags.highway] ?? 5;
  if (/\bN8\b/.test(tags.ref || '') || /mawa|মাওয়া/i.test(tags.name || '')) c *= 0.75;
  return c;
}

class Heap {
  constructor() { this.a = []; }
  push(k, v) {
    const a = this.a; a.push([k, v]);
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && a[l][0] < a[m][0]) m = l;
        if (r < a.length && a[r][0] < a[m][0]) m = r;
        if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m;
      }
    }
    return top;
  }
  get size() { return this.a.length; }
}

export class Route {
  constructor(store) {
    this.store = store;
    this.raw = [];        // {x,z,lat,lon,id,attr}
    this.visited = new Set();
    this.fine = [];       // {x,z,s,dx,dz,w,y,rough,bridge,oneway,name,attr}
    this.done = false;    // dead end reached
    this.version = 0;
  }

  // Build an adjacency graph from all loaded drivable ways.
  buildGraph() {
    const adj = new Map();
    const pos = new Map();
    const add = (a, b, way, forward) => {
      if (!adj.has(a)) adj.set(a, []);
      adj.get(a).push({ to: b, way, forward });
    };
    for (const way of this.store.ways.values()) {
      if (!isDrivable(way.tags)) continue;
      const dir = onewayDir(way.tags);
      for (let i = 0; i < way.nodes.length; i++) {
        const id = way.nodes[i];
        if (!pos.has(id)) {
          const [lat, lon] = way.geom[i];
          const p = project(lat, lon);
          pos.set(id, { x: p.x, z: p.z, lat, lon });
        }
        if (i > 0) {
          const a = way.nodes[i - 1], b = id;
          if (a === b) continue;
          if (dir >= 0) add(a, b, way, true);
          if (dir <= 0) add(b, a, way, false);
          // allow reverse travel only for choosing the start edge
          if (dir !== 0) add(dir > 0 ? b : a, dir > 0 ? a : b, way, null);
        }
      }
    }
    this.adj = adj;
    this.pos = pos;
  }

  isLoaded(x, z) {
    const { lat, lon } = unproject(x, z);
    return this.store.loadedTiles.has(tileKey(lat, lon));
  }

  // Returns the {lat,lon} of a tile that must be loaded before going on, or null.
  missingTileNear(x, z, dx = 0, dz = 0) {
    const goal = project(GOAL.lat, GOAL.lon);
    const gl = Math.hypot(goal.x - x, goal.z - z) || 1;
    const gx = (goal.x - x) / gl, gz = (goal.z - z) / gl;
    const probes = [[0, 0], [dx * 250, dz * 250], [gx * 500, gz * 500], [60, 0], [-60, 0], [0, 60], [0, -60]];
    for (const [ox, oz] of probes) {
      const { lat, lon } = unproject(x + ox, z + oz);
      if (!this.store.loadedTiles.has(tileKey(lat, lon))) return { lat, lon };
    }
    return null;
  }

  start() {
    this.buildGraph();
    const sp = { x: 0, z: 0 };
    const h = (START.heading * Math.PI) / 180;
    const hd = { x: Math.sin(h), z: -Math.cos(h) };
    let best = null;
    for (const [a, edges] of this.adj) {
      const pa = this.pos.get(a);
      for (const e of edges) {
        const pb = this.pos.get(e.to);
        const d = distToSeg(sp, pa, pb);
        if (d.dist > 120) continue;
        const len = Math.hypot(pb.x - pa.x, pb.z - pa.z) || 1;
        const dot = ((pb.x - pa.x) * hd.x + (pb.z - pa.z) * hd.z) / len;
        const cls = DRIVABLE[e.way.tags.highway] ?? 60;
        // close, aligned with the Street View heading, and legal direction
        const score = d.dist * 1.0 + (1 - dot) * 60 + cls * 0.3 + (e.forward === null ? 200 : 0);
        if (!best || score < best.score) best = { score, a, b: e.to, way: e.way, t: d.t, forward: e.forward };
      }
    }
    if (!best) return false;
    const pa = this.pos.get(best.a);
    const pb = this.pos.get(best.b);
    // begin at the projection of the start point onto the chosen segment
    const sx = pa.x + (pb.x - pa.x) * best.t;
    const sz = pa.z + (pb.z - pa.z) * best.t;
    const ll = unproject(sx, sz);
    this.raw.push({ x: sx, z: sz, lat: ll.lat, lon: ll.lon, id: 'start', attr: best.way.tags });
    // If we start part-way along a bridge, begin up on the deck instead of at a ramp.
    if (isBridge(best.way.tags)) {
      const ids = best.way.nodes;
      const ia = ids.indexOf(best.a);
      const step = best.forward === false ? 1 : -1; // walk back towards where the bridge begins
      let back = Math.hypot(sx - pa.x, sz - pa.z);
      for (let k = ia; k + step >= 0 && k + step < ids.length; k += step) {
        const p0 = this.pos.get(ids[k]), p1 = this.pos.get(ids[k + step]);
        if (!p0 || !p1) break;
        back += Math.hypot(p1.x - p0.x, p1.z - p0.z);
      }
      this.startBridgeOpen = back > 80;
    }
    this.pushNode(best.b, best.way);
    this.prevId = best.a;
    this.curId = best.b;
    this.curWay = best.way;
    return true;
  }

  pushNode(id, way) {
    const p = this.pos.get(id);
    const last = this.raw[this.raw.length - 1];
    this.visited.add(id);
    if (last && Math.hypot(p.x - last.x, p.z - last.z) < 2.5) {
      last.attr = way.tags; // collapse near-duplicate points
      return;
    }
    this.raw.push({ x: p.x, z: p.z, lat: p.lat, lon: p.lon, id, attr: way.tags });
  }

  // Walk forward along the road. Stops at missing data or a dead end.
  // Returns { need: {lat,lon} } when another tile has to be loaded first.
  extend(maxMetres = 1500) {
    if (this.done) return { done: true };
    this.buildGraph();
    const oldRawLen = this.raw.length;
    let walked = 0;
    let need = null;
    while (walked < maxMetres) {
      const cur = this.pos.get(this.curId);
      const prev = this.pos.get(this.prevId);
      if (!cur || !prev) { this.done = true; break; }
      let dx = cur.x - prev.x, dz = cur.z - prev.z;
      const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
      need = this.missingTileNear(cur.x, cur.z, dx, dz);
      if (need) break;
      // Plan ahead over everything loaded and commit part of the plan.
      const plan = this.plan(dx, dz);
      if (plan && plan.length) {
        const total = plan.reduce((t, e) => t + e.len, 0);
        let committed = 0;
        for (const e of plan) {
          this.pushNode(e.to, e.way);
          this.prevId = this.curId; this.curId = e.to; this.curWay = e.way;
          committed += e.len; walked += e.len;
          const p = this.pos.get(e.to);
          if (committed > Math.max(150, total * 0.6) || walked >= maxMetres) break;
          if (this.missingTileNear(p.x, p.z, 0, 0)) break;
        }
        continue;
      }
      const edges = (this.adj.get(this.curId) || []).filter((e) => e.forward !== null);
      let best = null;
      for (const e of edges) {
        if (e.to === this.prevId || this.visited.has(e.to)) continue;
        const nb = this.pos.get(e.to);
        // look a bit further along the way for a stabler direction
        const far = this.lookAhead(e, 25) || nb;
        let ex = far.x - cur.x, ez = far.z - cur.z;
        const el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
        const turn = (Math.acos(Math.max(-1, Math.min(1, dx * ex + dz * ez))) * 180) / Math.PI;
        if (turn > 110) continue;
        const cls = DRIVABLE[e.way.tags.highway] ?? 60;
        const curCls = DRIVABLE[this.curWay.tags.highway] ?? 60;
        const sameWay = e.way.id === this.curWay.id;
        const sameName = e.way.tags.name && e.way.tags.name === this.curWay.tags.name;
        const score = turn * 1.1 + Math.max(0, cls - curCls) * 1.5 + cls * 0.3 +
          (sameWay ? 0 : 6) + (sameName ? -4 : 0);
        if (!best || score < best.score) best = { score, e };
      }
      if (!best) { this.done = true; break; }
      const nb = this.pos.get(best.e.to);
      walked += Math.hypot(nb.x - cur.x, nb.z - cur.z);
      this.pushNode(best.e.to, best.e.way);
      this.prevId = this.curId;
      this.curId = best.e.to;
      this.curWay = best.e.way;
    }
    if (this.raw.length !== oldRawLen) this.rebuildFine(Math.max(0, oldRawLen - 3));
    return { need, done: this.done, added: this.raw.length - oldRawLen };
  }

  // Dijkstra from the current node over loaded roads, then pick the reachable
  // node that best trades travel cost against remaining distance to GOAL.
  plan(dx, dz) {
    const goal = project(GOAL.lat, GOAL.lon);
    const cur = this.pos.get(this.curId);
    const startGoal = Math.hypot(goal.x - cur.x, goal.z - cur.z);
    const dist = new Map([[this.curId, 0]]);
    const pred = new Map();
    const dirAt = new Map([[this.curId, [dx, dz]]]);
    const heap = new Heap();
    heap.push(0, this.curId);
    let best = null;
    let settled = 0;
    while (heap.size && settled < 40000) {
      const [d, id] = heap.pop();
      if (d > dist.get(id)) continue;
      settled++;
      const p = this.pos.get(id);
      if (id !== this.curId && this.isLoaded(p.x, p.z)) {
        const g = Math.hypot(goal.x - p.x, goal.z - p.z);
        const f = d + 1.4 * g;
        if (g < startGoal - 60 && (!best || f < best.f)) best = { f, id };
      }
      if (d > 6000) continue; // plan horizon
      const [ix, iz] = dirAt.get(id);
      for (const e of this.adj.get(id) || []) {
        if (e.forward === null || this.visited.has(e.to) || e.to === this.prevId) continue;
        const q = this.pos.get(e.to);
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        if (len < 0.01) continue;
        const ex = (q.x - p.x) / len, ez = (q.z - p.z) / len;
        const turn = (Math.acos(Math.max(-1, Math.min(1, ix * ex + iz * ez))) * 180) / Math.PI;
        if (turn > 115) continue;
        const nd = d + len * wayCost(e.way.tags) + (turn > 50 ? 25 : turn > 25 ? 6 : 0);
        if (nd < (dist.get(e.to) ?? Infinity)) {
          dist.set(e.to, nd);
          pred.set(e.to, { from: id, way: e.way, len });
          dirAt.set(e.to, [ex, ez]);
          heap.push(nd, e.to);
        }
      }
    }
    if (!best) return null;
    const path = [];
    for (let id = best.id; id !== this.curId;) {
      const pr = pred.get(id);
      path.push({ to: id, way: pr.way, len: pr.len });
      id = pr.from;
    }
    return path.reverse();
  }

  lookAhead(edge, metres) {
    // follow the same way in the same direction for `metres`
    const way = edge.way;
    let i = way.nodes.indexOf(edge.to);
    if (i < 0) return null;
    const step = edge.forward ? 1 : -1;
    const start = this.pos.get(this.curId);
    let p = this.pos.get(edge.to);
    while (Math.hypot(p.x - start.x, p.z - start.z) < metres) {
      i += step;
      if (i < 0 || i >= way.nodes.length) break;
      const q = this.pos.get(way.nodes[i]);
      if (!q) break;
      p = q;
    }
    return p;
  }

  // Re-sample raw points from raw index `fromRaw` onward with a centripetal
  // Catmull-Rom spline into points every SPACING metres.
  rebuildFine(fromRaw) {
    const raw = this.raw;
    // drop fine points generated from segments >= fromRaw
    let keep = this.fine.length;
    while (keep > 0 && this.fine[keep - 1].seg >= fromRaw) keep--;
    this.fine.length = keep;
    this.firstChanged = keep;
    let s = keep > 0 ? this.fine[keep - 1].s : 0;
    let lastPt = keep > 0 ? this.fine[keep - 1] : null;
    for (let i = fromRaw; i < raw.length - 1; i++) {
      const p0 = raw[Math.max(0, i - 1)], p1 = raw[i], p2 = raw[i + 1], p3 = raw[Math.min(raw.length - 1, i + 2)];
      const segLen = Math.hypot(p2.x - p1.x, p2.z - p1.z);
      const n = Math.max(1, Math.round(segLen / (SPACING * 0.5)));
      for (let k = 0; k < n; k++) {
        const t = k / n;
        const pt = catmull(p0, p1, p2, p3, t);
        if (lastPt) {
          const d = Math.hypot(pt.x - lastPt.x, pt.z - lastPt.z);
          if (d < SPACING) continue;
          s += d;
        }
        const f = { x: pt.x, z: pt.z, s, seg: i, attr: p2.attr };
        this.fine.push(f);
        lastPt = f;
      }
    }
    // also include the very last raw point
    const end = raw[raw.length - 1];
    if (lastPt && Math.hypot(end.x - lastPt.x, end.z - lastPt.z) > 0.5) {
      s += Math.hypot(end.x - lastPt.x, end.z - lastPt.z);
      const f = { x: end.x, z: end.z, s, seg: raw.length - 1, attr: end.attr };
      this.fine.push(f);
    }
    this.computeAttributes(Math.max(0, this.firstChanged - 80));
    this.version++;
  }

  computeAttributes(from) {
    const F = this.fine;
    const n = F.length;
    for (let i = from; i < n; i++) {
      const a = F[Math.max(0, i - 2)], b = F[Math.min(n - 1, i + 2)];
      let dx = b.x - a.x, dz = b.z - a.z;
      const l = Math.hypot(dx, dz) || 1;
      F[i].dx = dx / l; F[i].dz = dz / l;
      const t = F[i].attr;
      F[i].baseW = defaultWidth(t);
      F[i].bridge = !!isBridge(t);
      F[i].layer = parseInt(t.layer, 10) || 1;
      F[i].rough = roughness(t);
      F[i].oneway = onewayDir(t) !== 0;
      F[i].name = t['name:bn'] || t.name || t.ref || '';
    }
    // smoothed width
    for (let i = from; i < n; i++) {
      let sum = 0, c = 0;
      for (let k = -12; k <= 12; k++) {
        const j = i + k;
        if (j < 0 || j >= n) continue;
        sum += F[j].baseW; c++;
      }
      F[i].w = sum / c;
    }
    // elevation: bridges rise to deck height with ramps at both ends
    for (let i = from; i < n; i++) F[i].y = 0;
    let i = 0;
    while (i < n) {
      if (!F[i].bridge) { i++; continue; }
      let j = i;
      while (j + 1 < n && F[j + 1].bridge) j++;
      const openEnd = j === n - 1 && !this.done;
      const H = Math.min(16, 8 * Math.max(1, F[i].layer));
      const len = F[j].s - F[i].s;
      const ramp = Math.max(25, Math.min(90, len / 3));
      if (j >= from - 200) {
        for (let k = i; k <= j; k++) {
          const d0 = i === 0 && this.startBridgeOpen ? Infinity : F[k].s - F[i].s;
          const d1 = openEnd ? Infinity : F[j].s - F[k].s;
          const t = Math.min(1, Math.min(d0, d1) / ramp);
          F[k].y = H * t * t * (3 - 2 * t);
        }
      }
      i = j + 1;
    }
  }

  get length() {
    return this.fine.length ? this.fine[this.fine.length - 1].s : 0;
  }

  // Nearest fine index to (x,z), searching around a hint.
  nearest(x, z, hint = 0, window = 60) {
    const F = this.fine;
    let best = -1, bd = Infinity;
    const lo = Math.max(0, hint - window), hi = Math.min(F.length - 1, hint + window);
    for (let i = lo; i <= hi; i++) {
      const d = (F[i].x - x) ** 2 + (F[i].z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  }

  // Sample interpolated position at arc length s.
  sampleAt(s) {
    const F = this.fine;
    if (!F.length) return null;
    if (s <= 0) return { ...F[0], i: 0 };
    if (s >= F[F.length - 1].s) return { ...F[F.length - 1], i: F.length - 1 };
    let lo = 0, hi = F.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (F[mid].s < s) lo = mid; else hi = mid;
    }
    const a = F[lo], b = F[hi];
    const t = (s - a.s) / (b.s - a.s || 1);
    return {
      x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, y: a.y + (b.y - a.y) * t,
      dx: a.dx, dz: a.dz, w: a.w + (b.w - a.w) * t, oneway: a.oneway, bridge: a.bridge, i: lo, s,
    };
  }
}

function catmull(p0, p1, p2, p3, t) {
  // centripetal Catmull-Rom (alpha = 0.5)
  const td = (a, b) => Math.max(1e-4, Math.pow(Math.hypot(b.x - a.x, b.z - a.z), 0.5));
  const t0 = 0, t1 = t0 + td(p0, p1), t2 = t1 + td(p1, p2), t3 = t2 + td(p2, p3);
  const tt = t1 + (t2 - t1) * t;
  const lerp = (a, b, ta, tb) => {
    const k = (tt - ta) / (tb - ta || 1e-4);
    return { x: a.x + (b.x - a.x) * k, z: a.z + (b.z - a.z) * k };
  };
  const A1 = lerp(p0, p1, t0, t1), A2 = lerp(p1, p2, t1, t2), A3 = lerp(p2, p3, t2, t3);
  const B1 = lerp(A1, A2, t0, t2), B2 = lerp(A2, A3, t1, t3);
  return lerp(B1, B2, t1, t2);
}

function distToSeg(p, a, b) {
  const vx = b.x - a.x, vz = b.z - a.z;
  const l2 = vx * vx + vz * vz || 1;
  let t = ((p.x - a.x) * vx + (p.z - a.z) * vz) / l2;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + vx * t, z = a.z + vz * t;
  return { dist: Math.hypot(p.x - x, p.z - z), t };
}

// Used when OpenStreetMap cannot be reached: an approximate road that leaves
// the start point on the Street View heading and bends gently. Clearly not exact.
export function fallbackRaw() {
  const pts = [];
  let h = (START.heading * Math.PI) / 180;
  let x = 0, z = 0;
  const tags = { highway: 'primary', name: 'আনুমানিক রাস্তা', lanes: '4', oneway: 'no' };
  const bridgeTags = { ...tags, bridge: 'yes', layer: '1' };
  for (let i = 0; i < 120; i++) {
    const s = i * 40;
    pts.push({ x, z, lat: 0, lon: 0, id: 'f' + i, attr: s > 80 && s < 900 ? bridgeTags : tags });
    h += Math.sin(i * 0.37) * 0.05;
    x += Math.sin(h) * 40; z += -Math.cos(h) * 40;
  }
  return pts;
}

export { TILE };
