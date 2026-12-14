// The open city: every road, junction, bridge, building and river of the
// OpenStreetMap tiles around the car, built tile by tile and taken down
// again when the car is far away, so the whole of Dhaka can stream through
// a phone. Also answers the questions the car and the traffic ask: how high
// is the road here, is there a wall, is this water.
import * as THREE from 'three';
import { project, unproject, TILE, tileKey } from './geo.js';
import { loadCityTile, tileBounds } from './citymap.js';
import { isDrivable, defaultWidth, onewayDir } from './route.js';
import { World, Batch, Grid, hash, facadeColor, pointInPoly, segDist } from './world.js';
import { ATLAS, TILE as KTILE, kitMaterial } from './roadkit.js';
import { isMosque, landmarkFor, buildSpecial, shaheedMinar, Shapes, MINAR } from './landmarks.js';

const RANK = { motorway: 9, trunk: 8, primary: 7, secondary: 6, tertiary: 5, unclassified: 3, residential: 3, road: 3, living_street: 2, service: 1, track: 0 };
export const rankOf = (t) => RANK[(t.highway || '').replace('_link', '')] ?? 2;
const isBridge = (t) => t.bridge && t.bridge !== 'no';
const WALK_W = 2.4, WALK_H = 0.16, ROAD_Y = 0.02, RAMP = 70, SUB = 6;
const WHITE = new THREE.Color(1, 1, 1);
const FAR_ROOF = new THREE.Color(0x77736b);
// landmarks drawn by hand where the map has only a roundabout or a point
const LANDMARKS = [{ kind: 'shapla', name: 'শাপলা চত্বর', lat: 23.7265, lon: 90.42167 }];
// storeys for a building with no levels tag, by what kind of building it is
function defaultFloors(type, id) {
  const r = hash(id, 1);
  if (type === 'house' || type === 'detached' || type === 'hut' || type === 'shed' || type === 'garage') return 1 + Math.floor(r * 3);
  if (type === 'apartments' || type === 'residential' || type === 'dormitory') return 5 + Math.floor(r * 6);
  if (type === 'commercial' || type === 'office' || type === 'retail' || type === 'hotel' || type === 'bank') return 6 + Math.floor(r * 10);
  if (type === 'school' || type === 'university' || type === 'college' || type === 'hospital' || type === 'government' || type === 'public') return 3 + Math.floor(r * 4);
  if (type === 'mosque' || type === 'temple' || type === 'church') return 2 + Math.floor(r * 2);
  return 2 + Math.floor(r * 5);
}
const tick = () => new Promise((r) => setTimeout(r, 0));

// a segment grid that can hold long segments (inserted into every cell they cross)
class SegGrid extends Grid {
  addSeg(s, pad) {
    const c = this.cell;
    const x0 = Math.floor((Math.min(s.ax, s.bx) - pad) / c), x1 = Math.floor((Math.max(s.ax, s.bx) + pad) / c);
    const z0 = Math.floor((Math.min(s.az, s.bz) - pad) / c), z1 = Math.floor((Math.max(s.az, s.bz) + pad) / c);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const k = i + ',' + j;
      let a = this.map.get(k); if (!a) this.map.set(k, a = []);
      a.push(s);
    }
  }
  at(x, z) { return this.map.get(Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell)) || []; }
}

export class CityWorld {
  constructor(scene, tex, Q) {
    this.scene = scene; this.tex = tex; this.Q = Q;
    this.kit = tex.roadKit;
    this.helper = new World(scene, tex, Q); // shared materials, shapes and building code
    this.tiles = new Map();
    this.roadGrid = new SegGrid(24);
    this.wallGrid = new SegGrid(16);
    this.graph = new Map();
    this.heights = new Map();
    this.water = [];
    this.waterIds = new Set();
    this.waterGroup = new THREE.Group();
    scene.add(this.waterGroup);
    this.green = [];
    this.greenIds = new Set();
    this.landmarksDone = new Set();
    this.buildQueue = [];
    this.building = false;
    this.loading = 0;
    this.failed = new Map();
    this.status = () => {};
    this.version = 0; // bumps whenever the road network changes
    const side = THREE.DoubleSide;
    // later-drawn layers win over earlier ones at the same height: footpath
    // over the ground, bigger roads over smaller ones, junctions over all
    const off = (u) => ({ polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: u });
    const K = this.kit;
    this.mats = {
      road: [0, 1, 2, 3, 4].map((g) => K ? kitMaterial(K, { ...off(-3 - g * 2), side }) : new THREE.MeshLambertMaterial({ map: tex.plainRoad, ...off(-3 - g * 2), side })),
      lane: [0, 1, 2].map((g) => new THREE.MeshLambertMaterial({ map: tex.plainRoad, color: 0xd9d4ca, ...off(-3 - g * 2), side })),
      junction: new THREE.MeshLambertMaterial({ map: tex.plainRoad, ...off(-16), side }),
      walk: K ? kitMaterial(K, { color: 0xe8e2d6, ...off(-1), side }) : new THREE.MeshLambertMaterial({ map: tex.sidewalk, ...off(-1), side }),
      kerb: K ? kitMaterial(K, { side }) : new THREE.MeshLambertMaterial({ color: 0xb8b2a6, side }),
      concrete: new THREE.MeshLambertMaterial({ map: tex.pier || null, color: 0xb9b3a8, side }),
      rail: new THREE.MeshLambertMaterial({ color: 0x55585a }),
      // river water: grey-green Buriganga with a sky sheen
      grass: new THREE.MeshLambertMaterial({ map: tex.ground, color: 0x7f9a55, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, side }),
      far: new THREE.MeshLambertMaterial({ vertexColors: true }),
      landmark: new THREE.MeshLambertMaterial({ vertexColors: true, side }),
      glass: new THREE.MeshPhongMaterial({ vertexColors: true, specular: 0x8899aa, shininess: 90, side }),
      marble: new THREE.MeshLambertMaterial({ color: 0xf2efe8 }),
      petal: new THREE.MeshLambertMaterial({ color: 0xf6eef0 }),
      bloom: new THREE.MeshLambertMaterial({ color: 0xe8c24a }),
      water: new THREE.MeshPhongMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6, map: tex.water, color: 0x9fb0ad, specular: 0xc9d2d0, shininess: 70, side }),
    };
    this.boats = [];
    this.boatMesh = null;
    tex.plainRoad.wrapS = tex.plainRoad.wrapT = THREE.RepeatWrapping;
    this.pillarGeo = new THREE.BoxGeometry(1.4, 1, 1.4).translate(0, 0.5, 0);
  }

  // ---------- streaming ----------
  wantedTiles(x, z, r) {
    // tiles whose square comes within r metres of (x, z)
    const out = [];
    const stepLat = TILE, metresLat = 110574 * TILE, metresLon = metresLat * Math.cos(23.7 * Math.PI / 180);
    const nLat = Math.ceil(r / metresLat) + 1, nLon = Math.ceil(r / metresLon) + 1;
    const c = unproject(x, z);
    const ty0 = Math.floor(c.lat / stepLat), tx0 = Math.floor(c.lon / stepLat);
    for (let i = -nLat; i <= nLat; i++) for (let j = -nLon; j <= nLon; j++) {
      const key = `${ty0 + i}_${tx0 + j}`;
      const d = this.distToTile(key, x, z);
      if (d <= r) out.push({ key, d });
    }
    return out.sort((a, b) => a.d - b.d);
  }
  tileRect(key) {
    const b = tileBounds(key);
    const a = project(b.n, b.w), c = project(b.s, b.e);
    return { x0: a.x, z0: a.z, x1: c.x, z1: c.z };
  }
  tileBuiltAt(x, z) { const t = this.tiles.get(this.keyAt(x, z)); return !!(t && t.state === 'built'); }
  keyAt(x, z) { const g = unproject(x, z); return tileKey(g.lat, g.lon); }
  hasData(key) { const t = this.tiles.get(key); return !!(t && t.data); }
  // a road segment belongs to the tile under its midpoint; while that tile is
  // not loaded yet, the loaded tile at one of its ends draws it instead
  segOwner(A, B) {
    const k = this.keyAt((A.x + B.x) / 2, (A.z + B.z) / 2);
    if (this.hasData(k)) return k;
    for (const P of [A, B]) { const q = this.keyAt(P.x, P.z); if (this.hasData(q)) return q; }
    return k;
  }
  distToTile(key, x, z) {
    const R = this.tileRect(key);
    const dx = Math.max(R.x0 - x, 0, x - R.x1), dz = Math.max(R.z0 - z, 0, z - R.z1);
    return Math.hypot(dx, dz);
  }

  update(x, z, camX, camZ) {
    const r = this.Q.fogFar + 250;
    if (this.loading < 1) {
      for (const { key } of this.wantedTiles(x, z, r)) {
        if (this.tiles.has(key)) continue;
        const f = this.failed.get(key);
        if (f && performance.now() < f) continue;
        this.load(key);
        break;
      }
    }
    // take down tiles far away
    for (const [key, t] of this.tiles) {
      if (t.state !== 'loading' && this.distToTile(key, x, z) > r + 900) this.unload(key);
    }
    // draw distance per building block
    const far = this.Q.fogFar + 60, detail = this.Q.detail || 260;
    for (const t of this.tiles.values()) {
      if (!t.cells) continue;
      // near blocks in full detail, farther ones as plain boxes
      for (const c of t.cells) {
        const d = Math.hypot(c.cx - camX, c.cz - camZ), inView = d < far + c.r, near = d < detail + c.r * 0.6;
        c.group.visible = inView && near;
        if (c.farMesh) c.farMesh.visible = inView && !near;
      }
      if (t.props) t.props.visible = this.distToTile(t.key, camX, camZ) < detail;
    }
  }

  async load(key) {
    this.tiles.set(key, { key, state: 'loading' });
    this.loading++;
    try {
      const data = await loadCityTile(key, this.status);
      const t = this.tiles.get(key);
      if (!t) return; // dropped meanwhile
      t.data = data; t.state = 'data';
      this.rebuildNetwork();
      this.addWater(data);
      this.addGreen(data);
      this.buildQueue.push(key);
      this.pump();
    } catch (err) {
      console.warn('city tile failed', key, err);
      this.tiles.delete(key);
      this.failed.set(key, performance.now() + 15000);
      this.status('ম্যাপের এই অংশ আনা যায়নি, একটু পরে আবার চেষ্টা করব');
    } finally { this.loading--; }
  }

  unload(key) {
    const t = this.tiles.get(key);
    if (!t) return;
    if (t.group) this.dispose(t.group);
    for (const name of t.landmarks || []) this.landmarksDone.delete(name);
    this.tiles.delete(key);
    this.pruneAreas();
    this.rebuildNetwork();
    this.rebuildWalls();
  }

  dispose(group) {
    this.scene.remove(group);
    group.traverse((o) => {
      if (o.geometry && !o.isInstancedMesh) o.geometry.dispose();
      if (o.isInstancedMesh) o.dispose?.();
      if (o.material && o.material.map && o.material.map.userData.atlas) { o.material.map.dispose(); o.material.dispose(); }
    });
  }

  async pump() {
    if (this.building) return;
    this.building = true;
    try {
      while (this.buildQueue.length) {
        const key = this.buildQueue.shift();
        const t = this.tiles.get(key);
        if (!t || !t.data) continue;
        await this.buildTile(t);
        this.status('');
      }
    } finally { this.building = false; }
  }

  get ready() { for (const t of this.tiles.values()) if (t.state === 'built') return true; return false; }

  // ---------- road network over every loaded tile ----------
  rebuildNetwork() {
    const ways = new Map();
    for (const t of this.tiles.values()) if (t.data) for (const w of t.data.ways) if (isDrivable(w.tags) && !ways.has(w.id)) ways.set(w.id, w);
    this.ways = ways;
    // node positions
    const pos = new Map();
    const ground = new Set();
    for (const w of ways.values()) {
      const br = isBridge(w.tags);
      w.nodes.forEach((id, i) => {
        if (!pos.has(id)) pos.set(id, project(w.geom[i][0], w.geom[i][1]));
        if (!br) ground.add(id);
      });
    }
    // bridge heights: ramps up from where a bridge meets a road on the ground
    const H = new Map(), adj = new Map();
    for (const w of ways.values()) {
      if (!isBridge(w.tags)) continue;
      const h = Math.max(6, Math.min(14, 7.5 * Math.max(1, parseInt(w.tags.layer, 10) || 1)));
      for (let i = 0; i < w.nodes.length; i++) {
        const id = w.nodes[i];
        H.set(id, Math.max(H.get(id) || 0, h));
        if (!adj.has(id)) adj.set(id, []);
        if (i > 0) {
          const a = pos.get(w.nodes[i - 1]), b = pos.get(id);
          const d = Math.hypot(a.x - b.x, a.z - b.z);
          adj.get(id).push([w.nodes[i - 1], d]);
          adj.get(w.nodes[i - 1]).push([id, d]);
        }
      }
    }
    const dist = new Map(), queue = [];
    for (const [id, list] of adj) {
      // a bridge end that meets the ground, or that ends with nothing loaded beyond
      if (ground.has(id) || list.length < 2) { dist.set(id, 0); queue.push(id); }
    }
    // small Dijkstra (lists are short; a sorted array is fine)
    while (queue.length) {
      queue.sort((a, b) => dist.get(b) - dist.get(a));
      const id = queue.pop(), d0 = dist.get(id);
      for (const [to, d] of adj.get(id)) {
        if (!dist.has(to) || dist.get(to) > d0 + d) { dist.set(to, d0 + d); queue.push(to); }
      }
    }
    const heights = new Map();
    for (const [id, h] of H) {
      const d = dist.has(id) ? dist.get(id) : 1e9;
      const t = Math.min(1, d / RAMP);
      heights.set(id, ground.has(id) ? 0 : h * t * t * (3 - 2 * t));
    }
    this.heights = heights;
    const yOf = (id) => heights.get(id) || 0;
    // graph for traffic and junctions
    const graph = new Map();
    const node = (id) => { let n = graph.get(id); if (!n) { const p = pos.get(id); graph.set(id, n = { id, x: p.x, z: p.z, y: yOf(id), adj: [] }); } return n; };
    for (const w of ways.values()) {
      const ow = onewayDir(w.tags), hw = defaultWidth(w.tags) / 2, rank = rankOf(w.tags), name = w.tags['name:bn'] || w.tags.name || '';
      const br = !!isBridge(w.tags);
      for (let i = 1; i < w.nodes.length; i++) {
        const a = node(w.nodes[i - 1]), b = node(w.nodes[i]);
        if (a === b) continue;
        a.adj.push({ to: b.id, way: w.id, hw, rank, ok: ow >= 0, name, br, ow });
        b.adj.push({ to: a.id, way: w.id, hw, rank, ok: ow <= 0, name, br, ow });
      }
    }
    this.graph = graph;
    this.nodeList = [...graph.values()];
    // road surface segments for driving
    const grid = new SegGrid(24);
    for (const w of ways.values()) {
      const hw = defaultWidth(w.tags) / 2, rank = rankOf(w.tags), br = !!isBridge(w.tags);
      const name = w.tags['name:bn'] || w.tags.name || '';
      for (let i = 1; i < w.nodes.length; i++) {
        const A = graph.get(w.nodes[i - 1]), B = graph.get(w.nodes[i]);
        if (!A || !B || A === B) continue;
        const walk = this.hasWalk(w, rank, br);
        const len = Math.hypot(B.x - A.x, B.z - A.z) || 1;
        const ta = Math.min(1, this.trim(A) / len), tb = Math.min(1, this.trim(B) / len);
        grid.addSeg({ a: A.id, b: B.id, ax: A.x, az: A.z, ay: A.y, bx: B.x, bz: B.z, by: B.y, hw, rank, br, way: w.id, name, walk, ta, tb, oneway: onewayDir(w.tags) }, hw + WALK_W + 1);
      }
    }
    this.roadGrid = grid;
    this.version++;
  }
  hasWalk(w, rank, br) { return rank >= 5 && !br && w.tags.sidewalk !== 'no'; }
  // how far from a junction the footpaths stop (the junction is all road)
  trim(n) { return n.adj.length > 2 ? Math.max(...n.adj.map((e) => e.hw)) + 1.5 : 0; }
  segsNear(x, z, r) {
    const g = this.roadGrid, c = g.cell, out = new Set();
    for (let i = Math.floor((x - r) / c); i <= Math.floor((x + r) / c); i++) for (let j = Math.floor((z - r) / c); j <= Math.floor((z + r) / c); j++) {
      const a = g.map.get(i + ',' + j);
      if (a) for (const s of a) out.add(s);
    }
    return [...out];
  }
  degree(n) { return new Set(n.adj.map((e) => e.to)).size; }

  rebuildWalls() {
    const g = new SegGrid(16);
    for (const t of this.tiles.values()) if (t.walls) for (const s of t.walls) g.addSeg(s, 0.5);
    this.wallGrid = g;
  }

  // ---------- water (rivers stay while any tile is loaded) ----------
  addWater(data) {
    const polys = [];
    for (const r of data.rels) {
      if (r.tags.natural !== 'water' || this.waterIds.has('r' + r.id)) continue;
      this.waterIds.add('r' + r.id);
      for (const ring of r.outer) polys.push({ outer: ring, inner: r.inner, key: 'r' + r.id });
    }
    for (const w of data.ways) {
      const t = w.tags;
      if (!(t.natural === 'water' || t.waterway === 'riverbank')) continue;
      if (w.nodes[0] !== w.nodes[w.nodes.length - 1] || this.waterIds.has('w' + w.id)) continue;
      this.waterIds.add('w' + w.id);
      polys.push({ outer: w.geom, inner: [], key: 'w' + w.id });
    }
    for (const p of polys) {
      const pts = p.outer.slice(0, -1).map(([la, lo]) => project(la, lo));
      if (pts.length < 3) continue;
      const holes = p.inner.map((h) => h.slice(0, -1).map(([la, lo]) => project(la, lo))).filter((h) => h.length >= 3);
      try {
        const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.z)));
        for (const h of holes) shape.holes.push(new THREE.Path(h.map((q) => new THREE.Vector2(q.x, -q.z))));
        const g = new THREE.ShapeGeometry(shape);
        g.rotateX(-Math.PI / 2);
        const P = g.attributes.position, uv = g.attributes.uv;
        for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / 40, P.getZ(i) / 40);
        const m = new THREE.Mesh(g, this.mats.water);
        m.position.y = 0.01;
        m.userData.area = { set: 'water', key: p.key };
        this.waterGroup.add(m);
      } catch (e) { console.warn('water polygon', e); continue; }
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
      const wp = { pts, holes, x0, x1, z0, z1, key: p.key };
      this.water.push(wp);
      // wooden boats (nouka) scattered on big water, more near the banks
      const area = (x1 - x0) * (z1 - z0);
      if (area > 2e4) {
        const n = Math.min(160, Math.floor(area / 25000));
        for (let k = 0; k < n * 3 && this.boats.length < 400; k++) {
          const x = x0 + hash(this.boats.length + k * 7, 21) * (x1 - x0), z = z0 + hash(this.boats.length + k * 7, 22) * (z1 - z0);
          if (!pointInPoly(x, z, pts) || holes.some((h) => pointInPoly(x, z, h))) continue;
          this.boats.push({ x, z, y: 0.05, yaw: hash(k, 23) * Math.PI * 2, s: 1 });
          if (this.boats.length % n === 0) break;
        }
        this.rebuildBoats();
      }
    }
    // narrow canals and rivers drawn only as a line
    for (const w of data.ways) {
      const t = w.tags;
      if (!(t.waterway === 'canal' || t.waterway === 'river') || this.waterIds.has('l' + w.id)) continue;
      this.waterIds.add('l' + w.id);
      const name = (t.name || '') + (t['name:en'] || '');
      if (/Buriganga|বুড়িগঙ্গা/i.test(name) && this.water.some((q) => (q.x1 - q.x0) * (q.z1 - q.z0) > 4e5)) continue;
      const width = parseFloat(t.width) || (t.waterway === 'canal' ? 10 : /Buriganga|বুড়িগঙ্গা/i.test(name) ? 280 : 40);
      const pts = w.geom.map(([la, lo]) => project(la, lo));
      const b = new Batch();
      let prev = null;
      const left = [], right = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
        let dx = c.x - a.x, dz = c.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const lx = dz, lz = -dx, hw = width / 2, p = pts[i];
        const L = b.v(p.x + lx * hw, 0.012, p.z + lz * hw, (p.x + lx * hw) / 40, (p.z + lz * hw) / 40, WHITE);
        const R = b.v(p.x - lx * hw, 0.012, p.z - lz * hw, (p.x - lx * hw) / 40, (p.z - lz * hw) / 40, WHITE);
        left.push({ x: p.x + lx * hw, z: p.z + lz * hw }); right.push({ x: p.x - lx * hw, z: p.z - lz * hw });
        if (prev) b.quad(prev.L, L, R, prev.R);
        prev = { L, R };
      }
      const m = b.mesh(this.mats.water);
      if (m) { m.material = this.mats.water; m.userData.area = { set: 'water', key: 'l' + w.id }; this.waterGroup.add(m); }
      const ring = left.concat(right.reverse());
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of ring) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
      this.water.push({ pts: ring, holes: [], x0, x1, z0, z1, key: 'l' + w.id });
    }
  }

  rebuildBoats() {
    if (this.boatMesh) { this.waterGroup.remove(this.boatMesh); this.boatMesh.dispose(); }
    const g = new THREE.Group();
    this.helper.instance(g, this.helper.protos.boat, this.helper.mats.clutter, this.boats);
    this.boatMesh = g.children[0] || null;
    if (this.boatMesh) this.waterGroup.add(this.boatMesh);
  }

  // parks, lawns, playing fields and graveyards: green ground, trees later
  addGreen(data) {
    const polys = [];
    for (const r of data.rels) {
      if (r.tags.leisure !== 'park' || this.greenIds.has('r' + r.id)) continue;
      this.greenIds.add('r' + r.id);
      for (const ring of r.outer) polys.push({ outer: ring, inner: r.inner, kind: 'park', key: 'r' + r.id });
    }
    for (const w of data.ways) {
      const t = w.tags;
      if (!(t.leisure || t.landuse) || t.building || t.highway) continue;
      if (w.nodes[0] !== w.nodes[w.nodes.length - 1] || this.greenIds.has('w' + w.id)) continue;
      this.greenIds.add('w' + w.id);
      const kind = t.leisure === 'pitch' || t.leisure === 'playground' ? 'field' : t.landuse === 'cemetery' ? 'cemetery' : 'park';
      polys.push({ outer: w.geom, inner: [], kind, key: 'w' + w.id });
    }
    for (const p of polys) {
      const pts = p.outer.slice(0, -1).map(([la, lo]) => project(la, lo));
      if (pts.length < 3) continue;
      const holes = p.inner.map((h) => h.slice(0, -1).map(([la, lo]) => project(la, lo))).filter((h) => h.length >= 3);
      const m = this.polyMesh(pts, holes, 0.0, this.mats.grass, 12);
      if (!m) continue;
      m.userData.area = { set: 'green', key: p.key };
      this.waterGroup.add(m);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const q of pts) { x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); z0 = Math.min(z0, q.z); z1 = Math.max(z1, q.z); }
      this.green.push({ pts, holes, kind: p.kind, x0, x1, z0, z1, key: p.key });
    }
  }

  polyMesh(pts, holes, y, mat, uvScale) {
    try {
      const shape = new THREE.Shape(pts.map((q) => new THREE.Vector2(q.x, -q.z)));
      for (const h of holes) shape.holes.push(new THREE.Path(h.map((q) => new THREE.Vector2(q.x, -q.z))));
      const g = new THREE.ShapeGeometry(shape);
      g.rotateX(-Math.PI / 2);
      const P = g.attributes.position, uv = g.attributes.uv;
      for (let i = 0; i < P.count; i++) uv.setXY(i, P.getX(i) / uvScale, P.getZ(i) / uvScale);
      const m = new THREE.Mesh(g, mat);
      m.position.y = y;
      return m;
    } catch (e) { console.warn('polygon', e); return null; }
  }

  // a cheap stand-in for one building, for blocks far from the camera:
  // one colour per wall shading down to the street, and the roof
  farBox(pts, height, col, b) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const a = pts[i], c = pts[(i + 1) % pts.length]; area += a.x * -c.z - c.x * -a.z; }
    if (area < 0) pts = pts.slice().reverse();
    const top = col.clone().multiplyScalar(0.9), low = col.clone().multiplyScalar(0.45);
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], c = pts[(i + 1) % pts.length];
      b.quad(b.v(a.x, 0, a.z, 0, 0, low), b.v(c.x, 0, c.z, 0, 0, low), b.v(c.x, height, c.z, 0, 0, top), b.v(a.x, height, a.z, 0, 0, top));
    }
    const tris = THREE.ShapeUtils.triangulateShape(pts.map((p) => new THREE.Vector2(p.x, p.z)), []);
    const base = pts.map((p) => b.v(p.x, height, p.z, 0, 0, FAR_ROOF));
    for (const [a, c, d] of tris) b.tri(base[a], base[c], base[d]);
  }

  // the Shapla (water lily) sculpture in its round fountain, Motijheel
  shapla(group, x, z, r) {
    const R = Math.max(5, Math.min(r, 14));
    const add = (geo, mat, px, py, pz) => { const m = new THREE.Mesh(geo, mat); m.position.set(x + px, py, z + pz); m.castShadow = this.Q.shadows; group.add(m); return m; };
    add(new THREE.CylinderGeometry(R, R + 0.3, 0.7, 40), this.mats.marble, 0, 0.35, 0);
    const pool = add(new THREE.CylinderGeometry(R - 0.5, R - 0.5, 0.05, 40), this.mats.water, 0, 0.62, 0);
    pool.castShadow = false;
    add(new THREE.CylinderGeometry(1.8, 2.3, 2.4, 24), this.mats.marble, 0, 1.6, 0);
    add(new THREE.CylinderGeometry(0.6, 0.9, 5.5, 16), this.mats.marble, 0, 5.4, 0);
    const petal = new THREE.SphereGeometry(1, 14, 8);
    petal.scale(1.05, 0.28, 3.2); petal.translate(0, 0, 3.0);
    const flowerY = 8.4;
    for (const [n, tilt, scale, off] of [[12, 0.38, 1.0, 0], [10, 0.85, 0.82, 0.3], [8, 1.2, 0.6, 0.1]]) {
      for (let i = 0; i < n; i++) {
        const m = add(petal, this.mats.petal, 0, flowerY, 0);
        m.rotation.set(0, (i / n) * Math.PI * 2 + off, 0, 'YXZ');
        m.rotation.x = -tilt;
        m.scale.setScalar(scale);
      }
    }
    add(new THREE.SphereGeometry(1.1, 16, 10), this.mats.bloom, 0, flowerY + 0.6, 0);
  }

  // rivers, lakes and parks far from every loaded tile are taken down too;
  // they come back with their tiles
  pruneAreas() {
    const near = (o) => { for (const t of this.tiles.values()) { const R = this.tileRect(t.key); if (o.x1 > R.x0 - 600 && o.x0 < R.x1 + 600 && o.z1 > R.z0 - 600 && o.z0 < R.z1 + 600) return true; } return false; };
    const drop = { water: new Set(), green: new Set() };
    for (const set of ['water', 'green']) {
      const keepByKey = new Map();
      for (const o of this[set]) keepByKey.set(o.key, (keepByKey.get(o.key) || false) || near(o));
      for (const [k, keep] of keepByKey) if (!keep) drop[set].add(k);
      this[set] = this[set].filter((o) => !drop[set].has(o.key));
      for (const k of drop[set]) (set === 'water' ? this.waterIds : this.greenIds).delete(k);
    }
    for (const m of this.waterGroup.children.slice()) {
      const a = m.userData.area;
      if (a && drop[a.set].has(a.key)) { this.waterGroup.remove(m); m.geometry.dispose(); }
    }
    if (drop.water.size) { this.boats = this.boats.filter((b) => this.inWater(b.x, b.z)); this.rebuildBoats(); }
  }

  inGreen(x, z) {
    for (const w of this.green) {
      if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
      if (pointInPoly(x, z, w.pts) && !w.holes.some((h) => pointInPoly(x, z, h))) return true;
    }
    return false;
  }

  inWater(x, z) {
    for (const w of this.water) {
      if (x < w.x0 || x > w.x1 || z < w.z0 || z > w.z1) continue;
      if (pointInPoly(x, z, w.pts) && !w.holes.some((h) => pointInPoly(x, z, h))) return true;
    }
    return false;
  }

  // ---------- questions from the car and traffic ----------
  // The road surface under (x, z) closest below `y + reach`.
  support(x, z, y, reach = 1.2) {
    let best = null;
    for (const s of this.roadGrid.at(x, z)) {
      const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz || 1;
      let t = ((x - s.ax) * vx + (z - s.az) * vz) / l2;
      if (t < -0.02 || t > 1.02) {
        // past the end: still count round the node (junction discs, bends)
        const ex = t < 0 ? s.ax : s.bx, ez = t < 0 ? s.az : s.bz;
        if (Math.hypot(x - ex, z - ez) > s.hw) continue;
      }
      t = Math.max(0, Math.min(1, t));
      const px = s.ax + vx * t, pz = s.az + vz * t;
      const l = Math.sqrt(l2);
      const off = ((x - px) * vz - (z - pz) * vx) / l; // + is the left side of a→b... sign only used for pushing
      const lat = Math.abs(off);
      const sy = s.ay + (s.by - s.ay) * t;
      let h, surface;
      if (lat <= s.hw) { h = sy; surface = 'road'; }
      else if (s.walk && lat <= s.hw + WALK_W && t > s.ta && t < 1 - s.tb) { h = sy + WALK_H; surface = 'walk'; }
      else if (lat <= s.hw + WALK_W && (t <= s.ta || t >= 1 - s.tb)) { h = sy; surface = 'road'; }
      else continue;
      if (h > y + reach) continue;
      if (!best || h > best.y + 0.05 || (Math.abs(h - best.y) < 0.05 && lat < best.lat)) best = { y: h, surface, seg: s, lat, off, t, px, pz, l };
    }
    return best;
  }

  nearestRoad(x, z, r = 60, minRank = 0) {
    let best = null, bd = r;
    const g = this.roadGrid, c = g.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c), z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const a = g.map.get(i + ',' + j);
      if (!a) continue;
      for (const s of a) {
        if (s.rank < minRank) continue;
        const d = segDist(x, z, { x: s.ax, z: s.az }, { x: s.bx, z: s.bz });
        if (d < bd) { bd = d; best = s; }
      }
    }
    return best ? { seg: best, d: bd } : null;
  }

  // push a circle out of building walls; returns the push length
  pushOut(p, r) {
    let total = 0;
    for (const s of this.wallGrid.at(p.x, p.z)) {
      const vx = s.bx - s.ax, vz = s.bz - s.az, l2 = vx * vx + vz * vz || 1;
      const t = Math.max(0, Math.min(1, ((p.x - s.ax) * vx + (p.z - s.az) * vz) / l2));
      const cx = s.ax + vx * t, cz = s.az + vz * t;
      const dx = p.x - cx, dz = p.z - cz, d = Math.hypot(dx, dz);
      if (d >= r || d < 1e-4) continue;
      const k = (r - d) / d;
      p.x += dx * k; p.z += dz * k; total += r - d;
    }
    return total;
  }

  // ---------- building one tile ----------
  async buildTile(t) {
    const key = t.key, R = this.tileRect(key);
    const inTile = (x, z) => x >= R.x0 && x < R.x1 && z >= R.z0 && z < R.z1;
    const group = new THREE.Group();
    const cellW = (R.x1 - R.x0) / SUB, cellH = (R.z1 - R.z0) / SUB;
    const cells = [];
    for (let i = 0; i < SUB * SUB; i++) {
      const cx = R.x0 + (i % SUB + 0.5) * cellW, cz = R.z0 + (Math.floor(i / SUB) + 0.5) * cellH;
      cells.push({ cx, cz, r: Math.hypot(cellW, cellH) / 2, group: new THREE.Group(), upper: this.helper.mats.uppers.map(() => new Batch()), lower: new Batch(), roof: new Batch(), far: new Batch(), tanks: [], lmk: new Batch(), glass: new Batch() });
    }
    const cellOf = (x, z) => cells[Math.max(0, Math.min(SUB - 1, Math.floor((z - R.z0) / cellH))) * SUB + Math.max(0, Math.min(SUB - 1, Math.floor((x - R.x0) / cellW)))];
    let clock = performance.now();
    const breathe = async () => { if (performance.now() - clock > 10) { await tick(); clock = performance.now(); } };

    // --- roads
    this.buildRoads(t, group, inTile);
    await breathe();

    // --- buildings
    const occ = new Grid(10);
    const walls = [];
    const signs = [];
    const names = [];
    for (const n of t.data.nodes) {
      const tg = n.tags, name = tg['name:bn'] || tg.name;
      if ((tg.shop || tg.amenity) && name && name.length <= 22) { const p = project(n.lat, n.lon); if (inTile(p.x, p.z)) names.push({ x: p.x, z: p.z, name }); }
    }
    let k = 0;
    for (const w of t.data.ways) {
      if (!w.tags.building || w.nodes[0] !== w.nodes[w.nodes.length - 1] || w.geom.length < 4) continue;
      const pts = w.geom.slice(0, -1).map(([la, lo]) => project(la, lo));
      let cx = 0, cz = 0;
      for (const p of pts) { cx += p.x; cz += p.z; }
      cx /= pts.length; cz /= pts.length;
      if (!inTile(cx, cz)) continue;
      // a footprint drawn over a carriageway would block the road: leave it out
      let blocked = false;
      for (const p of pts.concat([{ x: cx, z: cz }])) {
        const s = this.support(p.x, p.z, 0.5, 0.5);
        if (s && s.surface === 'road' && s.lat < s.seg.hw - 0.4 && !s.seg.br) { blocked = true; break; }
      }
      if (blocked) continue;
      const tg = w.tags;
      let levels = parseInt(tg['building:levels'], 10);
      let height = parseFloat(tg.height);
      if (!(height > 0)) height = (levels > 0 ? levels : defaultFloors(tg.building, w.id)) * 3.1 + 0.4;
      if (tg.building === 'roof' || tg.building === 'shed' || tg.building === 'kiosk') height = Math.min(height, 3.2);
      height = Math.min(height, 120);
      const c = cellOf(cx, cz);
      // mosques and the well-known buildings get their own look
      const L = landmarkFor(tg, pts, cx, cz, this.landmarksDone);
      if (L || isMosque(tg)) {
        const G = {};
        const glassy = L && L.style === 'glass';
        const res = buildSpecial(new Shapes(glassy ? c.glass : c.lmk), G, pts, tg, w.id, L, parseFloat(tg.height) || (levels > 0 ? levels * 3.4 : 0));
        if (res) {
          this.farBox(pts, res.h, res.col, c.far);
          if (L) { this.landmarksDone.add(L.id); t.landmarks = (t.landmarks || []).concat(L.id); }
          for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z }); occ.add(a.x, a.z, { x: a.x, z: a.z }); }
          occ.add(cx, cz, { x: cx, z: cz });
          if (++k % 20 === 0) await breathe();
          continue;
        }
      }
      const look = Math.floor(hash(w.id, 8) * c.upper.length);
      const col = facadeColor(w.id, look);
      this.helper.extrude(pts, height, col, c.upper[look], c.lower, c.roof, hash(w.id, 4));
      this.farBox(pts, height, col, c.far);
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z });
        occ.add(a.x, a.z, { x: a.x, z: a.z });
      }
      occ.add(cx, cz, { x: cx, z: cz });
      if (signs.length < 2200) this.signFor(pts, signs, w.id, height, new Shapes(c.lmk));
      if (height > 6 && hash(w.id, 5) < 0.5) c.tanks.push({ x: cx + (hash(w.id, 6) - 0.5) * 3, z: cz + (hash(w.id, 7) - 0.5) * 3, y: height });
      if (++k % 60 === 0) await breathe();
    }

    // --- roundabout islands (raised, kerbed, grassed) and landmarks on them
    const islands = [];
    for (const w of t.data.ways) {
      if (w.tags.junction !== 'roundabout' || w.nodes[0] !== w.nodes[w.nodes.length - 1] || w.geom.length < 5) continue;
      const ring = w.geom.slice(0, -1).map(([la, lo]) => project(la, lo));
      let cx = 0, cz = 0;
      for (const p of ring) { cx += p.x; cz += p.z; }
      cx /= ring.length; cz /= ring.length;
      if (!inTile(cx, cz)) continue;
      const hw = defaultWidth(w.tags) / 2 + 0.6;
      const pts = [];
      let rMin = Infinity;
      for (const p of ring) {
        const d = Math.hypot(p.x - cx, p.z - cz);
        if (d <= hw + 1.5) continue;
        const k = (d - hw) / d;
        pts.push({ x: cx + (p.x - cx) * k, z: cz + (p.z - cz) * k });
        rMin = Math.min(rMin, d - hw);
      }
      if (pts.length < 5) continue;
      const top = this.polyMesh(pts, [], 0.2, this.mats.grass, 8);
      if (top) group.add(top);
      const kerb = new Batch();
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const q = [kerb.v(a.x, 0, a.z, ATLAS.kerb[0], 0, WHITE), kerb.v(b.x, 0, b.z, ATLAS.kerb[0], 1, WHITE), kerb.v(b.x, 0.2, b.z, ATLAS.kerb[1], 1, WHITE), kerb.v(a.x, 0.2, a.z, ATLAS.kerb[1], 0, WHITE)];
        kerb.quad(q[0], q[1], q[2], q[3]); kerb.quad(q[0], q[3], q[2], q[1]);
        walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z });
      }
      const km = kerb.mesh(this.mats.kerb);
      if (km) group.add(km);
      islands.push({ x: cx, z: cz, r: rMin });
      for (let gx = cx - rMin; gx <= cx + rMin; gx += 5) for (let gz = cz - rMin; gz <= cz + rMin; gz += 5) if (pointInPoly(gx, gz, pts)) occ.add(gx, gz, { x: gx, z: gz });
    }
    for (const L of LANDMARKS) {
      if (this.landmarksDone.has(L.name)) continue;
      const p = project(L.lat, L.lon);
      if (!inTile(p.x, p.z)) continue;
      let best = null;
      for (const i of islands) { const d = Math.hypot(i.x - p.x, i.z - p.z); if (d < 150 && (!best || d < best.d)) best = { ...i, d }; }
      const at = best || { x: p.x, z: p.z, r: 9 };
      if (!best) { const q = this.support(at.x, at.z, 0.5, 0.5); if (q && q.surface === 'road') continue; }
      if (L.kind === 'shapla') this.shapla(group, at.x, at.z, at.r - 0.6);
      const rr = Math.max(5, Math.min(at.r - 0.6, 14));
      for (let i = 0; i < 16; i++) { const a0 = (i / 16) * Math.PI * 2, a1 = ((i + 1) / 16) * Math.PI * 2; walls.push({ ax: at.x + Math.cos(a0) * rr, az: at.z + Math.sin(a0) * rr, bx: at.x + Math.cos(a1) * rr, bz: at.z + Math.sin(a1) * rr }); }
      this.landmarksDone.add(L.name);
      t.landmarks = (t.landmarks || []).concat(L.name);
    }
    // the Central Shaheed Minar, facing the nearest road
    {
      const p = project(MINAR.lat, MINAR.lon);
      const q = this.support(p.x, p.z, 0.5, 0.5);
      if (inTile(p.x, p.z) && !this.landmarksDone.has('minar') && !(q && q.surface === 'road')) {
        const n = this.nearestRoad(p.x, p.z, 200, 0);
        let face = 0;
        if (n) {
          const s2 = n.seg, dx = s2.bx - s2.ax, dz = s2.bz - s2.az, l2 = dx * dx + dz * dz || 1;
          const tt = Math.max(0, Math.min(1, ((p.x - s2.ax) * dx + (p.z - s2.az) * dz) / l2));
          face = Math.atan2(-(s2.ax + dx * tt - p.x), -(s2.az + dz * tt - p.z));
        }
        const c = cellOf(p.x, p.z);
        const foot = shaheedMinar(new Shapes(c.lmk), p.x, p.z, face);
        for (let i = 0; i < foot.length; i++) { const a = foot[i], b = foot[(i + 1) % foot.length]; walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z }); }
        for (let gx = -16; gx <= 16; gx += 4) for (let gz = -8; gz <= 8; gz += 4) occ.add(p.x + gx, p.z + gz, { x: p.x + gx, z: p.z + gz });
        this.landmarksDone.add('minar');
        t.landmarks = (t.landmarks || []).concat('minar');
      }
    }

    // --- trees in parks and graveyards, none on paths or pitches
    const parkTrees = [];
    for (const gp of this.green) {
      if (gp.kind === 'field' || gp.x1 < R.x0 || gp.x0 > R.x1 || gp.z1 < R.z0 || gp.z0 > R.z1) continue;
      const step = gp.kind === 'cemetery' ? 14 : 10;
      for (let x = Math.max(gp.x0, R.x0) + step / 2; x < Math.min(gp.x1, R.x1); x += step) {
        for (let z = Math.max(gp.z0, R.z0) + step / 2; z < Math.min(gp.z1, R.z1); z += step) {
          if (parkTrees.length > 900) break;
          const jx = x + (hash(Math.round(x), Math.round(z)) - 0.5) * step * 0.8, jz = z + (hash(Math.round(z), Math.round(x)) - 0.5) * step * 0.8;
          if (hash(Math.round(jx * 3), Math.round(jz * 3)) < 0.35) continue; // clearings
          if (!pointInPoly(jx, jz, gp.pts) || gp.holes.some((h) => pointInPoly(jx, jz, h))) continue;
          if (this.inWater(jx, jz) || !occFree(occ, jx, jz, 3)) continue;
          const nr = this.nearestRoad(jx, jz, 14, 0);
          if (nr && nr.d < nr.seg.hw + 2.5) continue;
          parkTrees.push({ x: jx, z: jz, s: 0.8 + hash(Math.round(jx), 7) * 0.7, yaw: hash(Math.round(jz), 3) * 6.28 });
        }
      }
    }

    // --- street life along the roads: filler houses where the map has none,
    // poles with wires, lamps, parked rickshaws and stalls, banners
    const props = { poles: [], lamps: [], trees: [], signals: [], rickshaw: [], cart: [], stall: [], pile: [], rubbish: [], banners: [] };
    const wires = [];
    for (const w of this.ways.values()) {
      const rank = rankOf(w.tags), br = isBridge(w.tags);
      if (rank < 2 || br) continue;
      const hw = defaultWidth(w.tags) / 2, walk = this.hasWalk(w, rank, br);
      const pts = w.nodes.map((id) => this.graph.get(id)).filter(Boolean);
      let s = 0, lastPole = null, nextPole = hash(w.id, 3) * 30, nextFill = [hash(w.id, 4) * 8, hash(w.id, 5) * 8], nextClut = 10, nextBanner = 60 + hash(w.id, 9) * 100;
      for (let i = 1; i < pts.length; i++) {
        const A = pts[i - 1], B = pts[i];
        const len = Math.hypot(B.x - A.x, B.z - A.z);
        if (len < 0.5) continue;
        const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len, lx = dz, lz = -dx;
        const junctionA = A.adj.length > 2, junctionB = B.adj.length > 2;
        for (let d = 0; d < len; d += 1) {
          const sx = A.x + dx * d, sz = A.z + dz * d, ss = s + d;
          if (!inTile(sx, sz)) continue;
          const nearJ = (junctionA && d < hw + 6) || (junctionB && len - d < hw + 6);
          if (nearJ) continue;
          const edge = hw + (walk ? WALK_W : 0.6);
          // poles every ~32 m on the left, wired to the previous one
          if (rank >= 3 && ss >= nextPole) {
            nextPole = ss + 30 + hash(w.id + i, 1) * 8;
            const p = { x: sx + lx * (edge - 0.3), z: sz + lz * (edge - 0.3), y: walk ? WALK_H : 0, yaw: Math.atan2(dx, dz) };
            if (!this.wallNear(p.x, p.z, 0.6)) {
              props.poles.push(p);
              if (lastPole && Math.hypot(lastPole.x - p.x, lastPole.z - p.z) < 45) wires.push([lastPole, p]);
              lastPole = p;
            }
          }
          // lamps on the big roads, on the right
          if (rank >= 6 && Math.floor(ss) % 40 === 0) {
            const x = sx - lx * (edge - 0.4), z = sz - lz * (edge - 0.4);
            props.lamps.push({ x, z, y: walk ? WALK_H : 0, yaw: Math.atan2(-lz, lx) });
          }
          // parked rickshaws, vans, stalls and rubbish on the footpath edge
          if (ss >= nextClut) {
            nextClut = ss + 12 + hash(w.id + i * 7, Math.floor(d)) * 26;
            const side = hash(w.id, Math.floor(ss)) < 0.5 ? 1 : -1;
            const kinds = ['rickshaw', 'rickshaw', 'cart', 'stall', 'pile', 'rubbish'];
            const kind = kinds[Math.floor(hash(w.id + 3, Math.floor(ss)) * kinds.length)];
            const off = hw + (walk ? 1.4 : 1.0);
            const x = sx + lx * side * off, z = sz + lz * side * off;
            if (!this.wallNear(x, z, 1.2) && occFree(occ, x, z, 1.5)) props[kind].push({ x, z, y: walk ? WALK_H : 0, yaw: Math.atan2(dx, dz) + (side > 0 ? 0 : Math.PI) + (kind === 'rickshaw' ? (hash(w.id, Math.floor(ss) + 1) - 0.5) * 0.6 : 0) });
          }
          // banners across busy roads
          if (rank >= 5 && ss >= nextBanner && len - d > 20) {
            nextBanner = ss + 140 + hash(w.id, Math.floor(ss)) * 160;
            props.banners.push({ A: { x: sx + lx * (hw + 0.3), z: sz + lz * (hw + 0.3) }, B: { x: sx - lx * (hw + 0.3), z: sz - lz * (hw + 0.3) }, row: Math.floor(hash(w.id, Math.floor(ss) + 5) * this.helper.banner.rows) });
          }
          // filler shop-houses where OSM has no buildings
          for (const side of [1, -1]) {
            const si = side > 0 ? 0 : 1;
            if (ss < nextFill[si] || rank < 2) continue;
            const h1 = hash(w.id * 3 + si, Math.floor(ss));
            const width = 6 + h1 * 7, depth = 9 + hash(w.id + si, Math.floor(ss) + 2) * 8;
            nextFill[si] = ss + width + 0.4;
            const setback = edge + 0.4 + hash(w.id, Math.floor(ss) + 3) * 1.2;
            const cx = sx + lx * side * (setback + depth / 2), cz = sz + lz * side * (setback + depth / 2);
            if (!inTile(cx, cz) || !occFree(occ, cx, cz, Math.max(width, depth) * 0.62)) continue;
            const corners = [[-width / 2, setback], [width / 2, setback], [width / 2, setback + depth], [-width / 2, setback + depth]]
              .map(([a, b]) => ({ x: sx + dx * a + lx * side * b, z: sz + dz * a + lz * side * b }));
            if (corners.some((p) => { const q = this.support(p.x, p.z, 0.5, 0.5); return (q && q.surface === 'road') || this.inWater(p.x, p.z); })) continue;
            if (this.inWater(cx, cz) || this.inGreen(cx, cz)) continue;
            const id = Math.floor(Math.abs(cx * 13.7 + cz * 7.3));
            const floors = rank >= 5 ? 3 + Math.floor(hash(id, 1) * 5) : 2 + Math.floor(hash(id, 1) * 4);
            const height = floors * 3.1 + 0.4;
            const c = cellOf(cx, cz);
            const look = Math.floor(hash(id, 8) * c.upper.length);
            const col = facadeColor(id, look);
            this.helper.extrude(corners, height, col, c.upper[look], c.lower, c.roof, hash(id, 4));
            this.farBox(corners, height, col, c.far);
            for (let q = 0; q < 4; q++) { const a = corners[q], b = corners[(q + 1) % 4]; walls.push({ ax: a.x, az: a.z, bx: b.x, bz: b.z }); occ.add(a.x, a.z, { x: a.x, z: a.z }); }
            occ.add(cx, cz, { x: cx, z: cz });
            if (signs.length < 2600) this.signFor(corners, signs, id, height, new Shapes(c.lmk));
            if (hash(id, 5) < 0.45) c.tanks.push({ x: cx, z: cz, y: height });
          }
        }
        s += len;
      }
      if (++k % 40 === 0) await breathe();
    }
    // OSM lamps, signals and trees
    for (const n of t.data.nodes) {
      const p = project(n.lat, n.lon);
      if (!inTile(p.x, p.z)) continue;
      const tg = n.tags;
      const q = this.support(p.x, p.z, 0.5, 0.5);
      if (q && q.surface === 'road' && tg.highway !== 'traffic_signals') continue;
      if (tg.natural === 'tree') { if (occFree(occ, p.x, p.z, 1.5)) props.trees.push({ x: p.x, z: p.z, s: 0.9 }); }
      else if (tg.highway === 'street_lamp') props.lamps.push({ x: p.x, z: p.z, y: 0, yaw: 0 });
      else if (tg.highway === 'traffic_signals' && q) {
        const s = q.seg, side = q.off >= 0 ? 1 : -1;
        const nx = (s.bz - s.az) / q.l, nz = -(s.bx - s.ax) / q.l;
        props.signals.push({ x: q.px + nx * side * (s.hw + 0.8), z: q.pz + nz * side * (s.hw + 0.8), y: 0, yaw: Math.atan2(nz * side, -nx * side) });
      }
    }
    // flush
    const H = this.helper;
    for (const c of cells) {
      H.flushBuildings(c.group, c.upper, c.lower, c.roof, [], c.tanks);
      for (const [b, mat] of [[c.lmk, this.mats.landmark], [c.glass, this.mats.glass]]) {
        const m = b.mesh(mat);
        if (m) { m.material = mat; m.castShadow = this.Q.shadows; m.receiveShadow = true; c.group.add(m); }
      }
      c.lmk = c.glass = null;
      if (c.group.children.length) group.add(c.group);
      c.farMesh = c.far.mesh(this.mats.far);
      if (c.farMesh) { c.farMesh.material = this.mats.far; c.farMesh.visible = false; group.add(c.farMesh); }
      c.far = null; c.upper = c.lower = c.roof = null;
    }
    t.cells = cells.filter((c) => c.group.children.length);
    // street furniture is only drawn near the camera
    const propsGroup = new THREE.Group();
    group.add(propsGroup);
    t.props = propsGroup;
    if (signs.length) { H.shopNames = names; propsGroup.add(H.signMesh(signs)); H.shopNames = []; }
    H.instance(propsGroup, H.protos.pole, H.mats.pole, props.poles);
    H.instance(propsGroup, H.protos.lamp, H.mats.lamp, props.lamps);
    H.instance(propsGroup, H.protos.signal, H.mats.signal, props.signals);
    H.trees(group, props.trees.concat(parkTrees));
    for (const kind of ['rickshaw', 'cart', 'stall', 'pile', 'rubbish']) H.instance(propsGroup, H.protos[kind], H.mats.clutter, props[kind]);
    if (wires.length) propsGroup.add(H.wireMesh(wires));
    if (props.banners.length) H.bannerMeshes(propsGroup, props.banners);
    if (t.group) this.dispose(t.group);
    t.group = group; t.walls = walls; t.state = 'built'; t.roadVersion = this.version;
    this.scene.add(group);
    this.rebuildWalls();
    // bridges whose far end has just loaded: rebuild those roads with new heights
    for (const o of this.tiles.values()) if (o !== t && o.state === 'built' && (o.roadSig !== this.roadSig(o) || o.borrowed?.has(t.key))) this.rebuildRoads(o);
  }

  wallNear(x, z, r) {
    for (const s of this.wallGrid.at(x, z)) if (segDist(x, z, { x: s.ax, z: s.az }, { x: s.bx, z: s.bz }) < r) return true;
    return false;
  }

  // Shop signs on the wall that faces the road: Dhaka style, often a second
  // and third row up the front, a sign sticking out of the wall, and on main
  // roads a big billboard on the roof
  signFor(pts, signs, id, height = 4, S = null) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 2.5) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const n = this.nearestRoad(mx, mz, 16, 2);
      if (!n) continue;
      const d = n.d - n.seg.hw;
      if (!best || d < best.d) best = { a, b, len, d, mx, mz, rank: n.seg.rank || 0 };
    }
    if (!best || best.d > 9) return;
    let nx = best.b.z - best.a.z, nz = -(best.b.x - best.a.x);
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const f1 = this.nearestRoad(best.mx + nx * 2, best.mz + nz * 2, 30, 2), f2 = this.nearestRoad(best.mx - nx * 2, best.mz - nz * 2, 30, 2);
    if (f1 && f2 && f1.d > f2.d) { nx = -nx; nz = -nz; }
    signs.push({ ...best, nx, nz, id });
    const busy = best.rank >= 3, rich = this.Q.detail > 200; // phones on low get the street-level signs only
    if (busy && height > 7 && hash(id, 41) < 0.6) signs.push({ ...best, nx, nz, id: id * 7 + 1, generic: true, y0: 6.5, w: Math.min(best.len * 0.75, 6.5), along: (hash(id, 45) - 0.5) * best.len * 0.2 });
    if (rich && busy && height > 10.5 && hash(id, 42) < 0.35) signs.push({ ...best, nx, nz, id: id * 7 + 2, generic: true, y0: 9.7, w: Math.min(best.len * 0.6, 5.5) });
    if (busy && height > 6 && best.len > 5 && hash(id, 43) < 0.3) signs.push({ ...best, nx, nz, id: id * 7 + 3, generic: true, kind: 'blade', y0: 4.6, w: 1.9, h: 0.6, out: 0.15, along: best.len * (hash(id, 46) < 0.5 ? -0.4 : 0.4) });
    if (S && rich && best.rank >= 5 && height >= 9 && height <= 45 && best.len > 8 && hash(id, 44) < 0.2) {
      const y0 = height + 2.2, w = Math.min(10, best.len * 0.9);
      signs.push({ ...best, nx, nz, id: id * 7 + 4, generic: true, y0, w, h: w / 4, out: -1.2 });
      const tx = (best.b.x - best.a.x) / best.len, tz = (best.b.z - best.a.z) / best.len, grey = new THREE.Color(0x4a4a48);
      for (const k of [-0.35, 0.35]) S.boxAt(best.mx + tx * w * k - nx * 1.4, height, best.mz + tz * w * k - nz * 1.4, 0.25, 2.3 + w / 8, 0.25, grey);
    }
  }

  roadSig(t) {
    let s = 0;
    for (const w of t.roadWays || []) for (const id of w.nodes) s += (this.heights.get(id) || 0) * (1 + (id % 7));
    return Math.round(s * 10);
  }
  rebuildRoads(t) {
    if (t.roadGroup) { t.group.remove(t.roadGroup); t.roadGroup.traverse((o) => o.geometry?.dispose()); }
    const R = this.tileRect(t.key);
    this.buildRoads(t, t.group, (x, z) => x >= R.x0 && x < R.x1 && z >= R.z0 && z < R.z1);
  }

  buildRoads(t, parent, inTile) {
    const g = new THREE.Group();
    const roads = this.mats.road.map(() => new Batch()), lanes = this.mats.lane.map(() => new Batch());
    const walk = new Batch(), kerb = new Batch(), junction = new Batch(), concrete = new Batch();
    const pillars = [];
    const K = this.kit;
    const roadWays = [];
    const borrowed = new Set();
    const own = (A, B) => {
      const k = this.segOwner(A, B);
      if (k !== t.key) return false;
      const m = this.keyAt((A.x + B.x) / 2, (A.z + B.z) / 2);
      if (m !== t.key) borrowed.add(m);
      return true;
    };
    for (const w of this.ways.values()) {
      const P = w.nodes.map((id) => this.graph.get(id));
      if (P.some((p) => !p)) continue;
      let touches = false;
      for (let i = 1; i < P.length; i++) if (own(P[i - 1], P[i])) { touches = true; break; }
      if (!touches) continue;
      roadWays.push(w);
      const rank = rankOf(w.tags), hw = defaultWidth(w.tags) / 2, br = !!isBridge(w.tags);
      const marked = rank >= 3 && K;
      const batch = marked ? roads[Math.min(4, Math.max(0, rank - 4))] : lanes[Math.min(2, rank)];
      const hasWalk = this.hasWalk(w, rank, br);
      // per-vertex left vector (average of the two segment directions)
      const L = P.map((p, i) => {
        const a = P[Math.max(0, i - 1)], c = P[Math.min(P.length - 1, i + 1)];
        let dx = c.x - a.x, dz = c.z - a.z; const l = Math.hypot(dx, dz) || 1;
        return { x: dz / l, z: -dx / l };
      });
      let s = 0;
      for (let i = 1; i < P.length; i++) {
        const A = P[i - 1], B = P[i], la = L[i - 1], lb = L[i];
        const len = Math.hypot(B.x - A.x, B.z - A.z);
        const s0 = s, s1 = s + len; s = s1;
        if (!own(A, B)) continue;
        const ya = A.y + ROAD_Y, yb = B.y + ROAD_Y;
        const u0 = marked ? ATLAS.road[0] : 0, u1 = marked ? ATLAS.road[1] : hw * 2 / 6;
        const vs = marked ? KTILE : 6;
        const q = [
          batch.v(A.x + la.x * hw, ya, A.z + la.z * hw, u0, s0 / vs, WHITE), batch.v(A.x - la.x * hw, ya, A.z - la.z * hw, u1, s0 / vs, WHITE),
          batch.v(B.x - lb.x * hw, yb, B.z - lb.z * hw, u1, s1 / vs, WHITE), batch.v(B.x + lb.x * hw, yb, B.z + lb.z * hw, u0, s1 / vs, WHITE),
        ];
        batch.quad(q[0], q[1], q[2], q[3]);
        // raised footpaths with kerbs, stopping short of junctions
        const ta = Math.min(1, this.trim(A) / len), tb = Math.min(1, this.trim(B) / len);
        if (hasWalk && ta + tb < 0.98) {
          const lerp = (p, q, t) => ({ x: p.x + (q.x - p.x) * t, z: p.z + (q.z - p.z) * t });
          for (const side of [1, -1]) {
            const IA = { x: A.x + la.x * side * hw, z: A.z + la.z * side * hw }, IB = { x: B.x + lb.x * side * hw, z: B.z + lb.z * side * hw };
            const OA = { x: A.x + la.x * side * (hw + WALK_W), z: A.z + la.z * side * (hw + WALK_W) }, OB = { x: B.x + lb.x * side * (hw + WALK_W), z: B.z + lb.z * side * (hw + WALK_W) };
            const ia = lerp(IA, IB, ta), ib = lerp(IA, IB, 1 - tb), oa = lerp(OA, OB, ta), ob = lerp(OA, OB, 1 - tb);
            const wu0 = K ? ATLAS.walk[0] : 0, wu1 = K ? ATLAS.walk[1] : 1, wv = K ? KTILE * 2.2 : 3;
            const top = WALK_H + ROAD_Y;
            const a0 = walk.v(ia.x, top, ia.z, wu0, s0 / wv, WHITE), a1 = walk.v(oa.x, top, oa.z, wu1, s0 / wv, WHITE);
            const b1 = walk.v(ob.x, top, ob.z, wu1, s1 / wv, WHITE), b0 = walk.v(ib.x, top, ib.z, wu0, s1 / wv, WHITE);
            walk.quad(a0, a1, b1, b0);
            const ku0 = K ? ATLAS.kerb[0] : 0, ku1 = K ? ATLAS.kerb[1] : 1;
            const k0 = kerb.v(ia.x, ROAD_Y, ia.z, ku0, s0 / KTILE, WHITE), k1 = kerb.v(ia.x, top, ia.z, ku1, s0 / KTILE, WHITE);
            const k2 = kerb.v(ib.x, top, ib.z, ku1, s1 / KTILE, WHITE), k3 = kerb.v(ib.x, ROAD_Y, ib.z, ku0, s1 / KTILE, WHITE);
            kerb.quad(k0, k1, k2, k3);
            // back edge and the two ends, so the footpath is a solid slab
            const e0 = kerb.v(oa.x, ROAD_Y - 0.05, oa.z, ku0, s0 / KTILE, WHITE), e1 = kerb.v(oa.x, top, oa.z, ku1, s0 / KTILE, WHITE);
            const e2 = kerb.v(ob.x, top, ob.z, ku1, s1 / KTILE, WHITE), e3 = kerb.v(ob.x, ROAD_Y - 0.05, ob.z, ku0, s1 / KTILE, WHITE);
            kerb.quad(e0, e1, e2, e3);
            if (ta > 0) { const c0 = kerb.v(ia.x, ROAD_Y, ia.z, ku0, 0, WHITE), c1 = kerb.v(ia.x, top, ia.z, ku1, 0, WHITE), c2 = kerb.v(oa.x, top, oa.z, ku1, 0.2, WHITE), c3 = kerb.v(oa.x, ROAD_Y, oa.z, ku0, 0.2, WHITE); kerb.quad(c0, c1, c2, c3); }
            if (tb > 0) { const c0 = kerb.v(ib.x, ROAD_Y, ib.z, ku0, 0, WHITE), c1 = kerb.v(ib.x, top, ib.z, ku1, 0, WHITE), c2 = kerb.v(ob.x, top, ob.z, ku1, 0.2, WHITE), c3 = kerb.v(ob.x, ROAD_Y, ob.z, ku0, 0.2, WHITE); kerb.quad(c0, c1, c2, c3); }
          }
        }
        // bridges: deck edge, parapets and pillars
        if (br && (A.y > 0.5 || B.y > 0.5)) {
          for (const side of [1, -1]) {
            const ea = { x: A.x + la.x * side * hw, z: A.z + la.z * side * hw }, eb = { x: B.x + lb.x * side * hw, z: B.z + lb.z * side * hw };
            const c0 = concrete.v(ea.x, ya - 0.9, ea.z, s0 / 4, 0, WHITE), c1 = concrete.v(eb.x, yb - 0.9, eb.z, s1 / 4, 0, WHITE);
            const c2 = concrete.v(eb.x, yb + 1.0, eb.z, s1 / 4, 0.5, WHITE), c3 = concrete.v(ea.x, ya + 1.0, ea.z, s0 / 4, 0.5, WHITE);
            concrete.quad(c0, c1, c2, c3);
            // parapet top
            const ia = { x: ea.x - la.x * side * 0.3, z: ea.z - la.z * side * 0.3 }, ib = { x: eb.x - lb.x * side * 0.3, z: eb.z - lb.z * side * 0.3 };
            const t0 = concrete.v(ea.x, ya + 1.0, ea.z, 0, 0.5, WHITE), t1 = concrete.v(eb.x, yb + 1.0, eb.z, 0, 0.5, WHITE);
            const t2 = concrete.v(ib.x, yb + 1.0, ib.z, 0, 0.55, WHITE), t3 = concrete.v(ia.x, ya + 1.0, ia.z, 0, 0.55, WHITE);
            concrete.quad(t0, t1, t2, t3);
            const i0 = concrete.v(ia.x, ya, ia.z, 0, 0.6, WHITE), i1 = concrete.v(ib.x, yb, ib.z, 0, 0.6, WHITE);
            concrete.quad(i0, i1, t2, t3);
          }
          // underside
          const d0 = concrete.v(A.x + la.x * hw, ya - 0.9, A.z + la.z * hw, 0, 0, WHITE), d1 = concrete.v(A.x - la.x * hw, ya - 0.9, A.z - la.z * hw, 1, 0, WHITE);
          const d2 = concrete.v(B.x - lb.x * hw, yb - 0.9, B.z - lb.z * hw, 1, 1, WHITE), d3 = concrete.v(B.x + lb.x * hw, yb - 0.9, B.z + lb.z * hw, 0, 1, WHITE);
          concrete.quad(d0, d1, d2, d3);
          for (let d = (30 - s0 % 30) % 30; d < len; d += 30) {
            const f = d / len, y = A.y + (B.y - A.y) * f;
            if (y < 2.5) continue;
            const x = A.x + (B.x - A.x) * f, z = A.z + (B.z - A.z) * f;
            pillars.push({ x, z, y: 0, h: y - 0.9, yaw: Math.atan2(B.x - A.x, B.z - A.z) });
          }
        }
      }
    }
    // junctions: an asphalt patch over the meeting roads
    const seen = new Set();
    for (const w of roadWays) for (const id of w.nodes) {
      if (seen.has(id)) continue; seen.add(id);
      const n = this.graph.get(id);
      if (!n || n.adj.length <= 2) continue;
      { const k = this.keyAt(n.x, n.z); if (this.hasData(k) ? k !== t.key : !inTile(n.x, n.z) && !borrowed.has(k)) continue; }
      const r = Math.max(...n.adj.map((e) => e.hw)) * 1.08 + (n.adj.some((e) => e.rank >= 5 && !e.br) ? WALK_W : 0);
      const y = n.y + ROAD_Y, N = 18;
      const c = junction.v(n.x, y, n.z, n.x / 6, n.z / 6, WHITE);
      const ring = [];
      for (let q = 0; q < N; q++) { const a = (q / N) * Math.PI * 2, x = n.x + Math.cos(a) * r, z = n.z + Math.sin(a) * r; ring.push(junction.v(x, y, z, x / 6, z / 6, WHITE)); }
      for (let q = 0; q < N; q++) junction.tri(c, ring[(q + 1) % N], ring[q]);
    }
    const add = (b, m, shadow) => { const mesh = b.mesh(m); if (mesh) { mesh.material = m; mesh.receiveShadow = true; mesh.castShadow = !!shadow && this.Q.shadows; g.add(mesh); } };
    roads.forEach((b, i) => add(b, this.mats.road[i]));
    lanes.forEach((b, i) => add(b, this.mats.lane[i]));
    add(walk, this.mats.walk); add(kerb, this.mats.kerb); add(junction, this.mats.junction); add(concrete, this.mats.concrete, true);
    if (pillars.length) {
      const im = new THREE.InstancedMesh(this.pillarGeo, this.mats.concrete, pillars.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3();
      pillars.forEach((p, i) => { e.set(0, p.yaw, 0); q.setFromEuler(e); v.set(p.x, 0, p.z); sc.set(1, p.h, 1); m4.compose(v, q, sc); im.setMatrixAt(i, m4); });
      im.castShadow = this.Q.shadows;
      g.add(im);
    }
    t.roadWays = roadWays;
    t.borrowed = borrowed;
    t.roadGroup = g;
    t.roadSig = this.roadSig(t);
    parent.add(g);
  }
}

function occFree(occ, x, z, r) {
  let ok = true;
  occ.near(x, z, r, (v) => { if (Math.hypot(v.x - x, v.z - z) < r) { ok = false; return false; } });
  return ok;
}

export { tileKey };
