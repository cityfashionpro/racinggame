// Everything beside the road: buildings (from OpenStreetMap footprints, plus
// filler shop-houses where the map has none), side streets, river, poles with
// tangled wires, street lamps, trees, shop signboards and rooftop water tanks.
import * as THREE from 'three';
import { mergeGeometries } from '../vendor/BufferGeometryUtils.js';
import { project } from './geo.js';
import { isDrivable, defaultWidth } from './route.js';
import { signAtlas } from './textures.js';

const FACADE_COLORS = [
  0xf1ead8, 0xe9d8a6, 0xf2c4b4, 0xc9dde6, 0xcfe3c8, 0xd9cbb5, 0xbdbab3,
  0xe0b07a, 0xf3e3c3, 0xb9c8b0, 0xe8cfd4, 0xd6c9a8, 0xa9b6c2,
];

function hash(n, k = 0) {
  let h = (Number(n % 2147483647) * 374761393 + k * 668265263) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class Grid {
  constructor(cell) { this.cell = cell; this.map = new Map(); }
  key(x, z) { return Math.floor(x / this.cell) + ',' + Math.floor(z / this.cell); }
  add(x, z, v) {
    const k = this.key(x, z);
    if (!this.map.has(k)) this.map.set(k, []);
    this.map.get(k).push(v);
  }
  near(x, z, r, fn) {
    const c = this.cell;
    const x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const z0 = Math.floor((z - r) / c), z1 = Math.floor((z + r) / c);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const a = this.map.get(i + ',' + j);
      if (a) for (const v of a) if (fn(v) === false) return;
    }
  }
}

// Collects positions, uvs and colours, then makes one merged mesh.
class Batch {
  constructor() { this.p = []; this.uv = []; this.c = []; this.i = []; }
  v(x, y, z, u, w, col) { this.p.push(x, y, z); this.uv.push(u, w); this.c.push(col.r, col.g, col.b); return this.p.length / 3 - 1; }
  tri(a, b, c) { this.i.push(a, b, c); }
  quad(a, b, c, d) { this.i.push(a, b, c, a, c, d); }
  mesh(mat) {
    if (!this.i.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setIndex(this.i);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.matrixAutoUpdate = false;
    return m;
  }
}

export class World {
  constructor(scene, tex, quality) {
    this.scene = scene;
    this.tex = tex;
    this.q = quality;
    this.pendingBuildings = [];
    this.pendingRoads = [];
    this.pendingProps = [];
    this.shopNames = [];
    this.builtIds = new Set();
    this.occupied = new Grid(10);   // building vertices, side-road points
    this.water = [];                // {type:'poly',pts} | {type:'river',pts,w}
    this.routeGrid = null;
    this.alongDone = 0;             // fine index up to which filler/props exist
    this.colliders = [];            // reserved for future use
    const side = THREE.DoubleSide;
    this.mats = {
      upper: new THREE.MeshLambertMaterial({ map: tex.facade, vertexColors: true, side }),
      lower: new THREE.MeshLambertMaterial({ map: tex.shutter, vertexColors: true, side }),
      roof: new THREE.MeshLambertMaterial({ vertexColors: true, side }),
      road: new THREE.MeshLambertMaterial({ map: tex.plainRoad, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2, side }),
      water: new THREE.MeshLambertMaterial({ map: tex.water, color: 0x9fb4ad, side }),
      pole: new THREE.MeshLambertMaterial({ color: 0x9c978d }),
      lamp: new THREE.MeshLambertMaterial({ color: 0x5f6266 }),
      trunk: new THREE.MeshLambertMaterial({ color: 0x5b4632 }),
      leaf: new THREE.MeshLambertMaterial({ color: 0x4f7a3a }),
      tank: new THREE.MeshLambertMaterial({ color: 0x1c1c1c }),
      signal: new THREE.MeshLambertMaterial({ color: 0x2b2b2b }),
      billboard: new THREE.MeshLambertMaterial({ color: 0xd9a441 }),
      wire: new THREE.LineBasicMaterial({ color: 0x1a1a1a, transparent: true, opacity: 0.8 }),
    };
    this.protos = this.makeProtos();
  }

  makeProtos() {
    const pole = mergeGeometries([
      new THREE.CylinderGeometry(0.12, 0.18, 9, 6).translate(0, 4.5, 0),
      new THREE.BoxGeometry(1.6, 0.12, 0.12).translate(0, 8.3, 0),
      new THREE.BoxGeometry(1.2, 0.1, 0.1).translate(0, 7.6, 0),
      new THREE.BoxGeometry(0.5, 0.7, 0.4).translate(0.25, 6.2, 0), // transformer box
    ]);
    const lamp = mergeGeometries([
      new THREE.CylinderGeometry(0.08, 0.12, 8, 6).translate(0, 4, 0),
      new THREE.BoxGeometry(1.8, 0.08, 0.08).translate(0.9, 7.9, 0),
      new THREE.BoxGeometry(0.6, 0.15, 0.3).translate(1.7, 7.8, 0),
    ]);
    const trunk = new THREE.CylinderGeometry(0.15, 0.25, 3, 6).translate(0, 1.5, 0);
    const leaf = new THREE.IcosahedronGeometry(2.4, 0).translate(0, 4.2, 0);
    const tank = new THREE.CylinderGeometry(0.7, 0.7, 1.4, 8).translate(0, 0.7, 0);
    // traffic light on a pole with an arm reaching over the road (+x)
    const signal = mergeGeometries([
      new THREE.CylinderGeometry(0.1, 0.12, 5.5, 6).translate(0, 2.75, 0),
      new THREE.BoxGeometry(3.2, 0.1, 0.1).translate(1.6, 5.4, 0),
      new THREE.BoxGeometry(0.35, 1.0, 0.3).translate(3.0, 4.8, 0),
      new THREE.BoxGeometry(0.35, 1.0, 0.3).translate(0, 3.2, 0.2),
    ]);
    // roadside billboard: two legs and a board facing the road
    const billboard = mergeGeometries([
      new THREE.BoxGeometry(0.2, 6, 0.2).translate(-2, 3, 0),
      new THREE.BoxGeometry(0.2, 6, 0.2).translate(2, 3, 0),
      new THREE.BoxGeometry(6, 3, 0.15).translate(0, 7, 0),
    ]);
    return { pole, lamp, trunk, leaf, tank, signal, billboard };
  }

  addData(fresh) {
    for (const w of fresh.ways) {
      const t = w.tags;
      if (t.building) this.pendingBuildings.push(w);
      else if (isDrivable(t)) this.pendingRoads.push(w);
      else if (t.natural === 'water' || t.waterway === 'riverbank') this.addWaterPoly(w);
      else if (t.waterway === 'river' || t.waterway === 'canal') this.addRiver(w);
    }
    for (const n of fresh.nodes) {
      const t = n.tags;
      const name = t['name:bn'] || t.name;
      if ((t.shop || t.amenity) && name && name.length <= 22) {
        const p = project(n.lat, n.lon);
        this.shopNames.push({ x: p.x, z: p.z, name });
      } else if (t.highway === 'street_lamp' || t.highway === 'traffic_signals' || t.power || t.natural === 'tree' || t.mly) {
        this.pendingProps.push(n);
      }
    }
  }

  // ---------- water ----------
  addWaterPoly(w) {
    if (w.nodes[0] !== w.nodes[w.nodes.length - 1] || w.geom.length < 4) return;
    const pts = w.geom.slice(0, -1).map(([la, lo]) => project(la, lo));
    const shape = new THREE.Shape(pts.map((p) => new THREE.Vector2(p.x, -p.z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    // texture coordinates in world metres / 40
    const pos = g.attributes.position, uv = g.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / 40, pos.getZ(i) / 40);
    const m = new THREE.Mesh(g, this.mats.water);
    m.position.y = 0.03;
    this.scene.add(m);
    this.water.push({ type: 'poly', pts });
  }

  addRiver(w) {
    const pts = w.geom.map(([la, lo]) => project(la, lo));
    const name = (w.tags.name || '') + (w.tags['name:en'] || '');
    let width = parseFloat(w.tags.width) || (w.tags.waterway === 'canal' ? 12 : 40);
    if (/Buriganga|বুড়িগঙ্গা/i.test(name)) width = Math.max(width, 300);
    const b = new Batch();
    const white = new THREE.Color(1, 1, 1);
    let prev = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
      let dx = c.x - a.x, dz = c.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      const lx = dz, lz = -dx, hw = width / 2, p = pts[i];
      const L = b.v(p.x + lx * hw, 0.03, p.z + lz * hw, (p.x + lx * hw) / 40, (p.z + lz * hw) / 40, white);
      const R = b.v(p.x - lx * hw, 0.03, p.z - lz * hw, (p.x - lx * hw) / 40, (p.z - lz * hw) / 40, white);
      if (prev) b.quad(prev.L, L, R, prev.R);
      prev = { L, R };
    }
    const m = b.mesh(this.mats.water);
    if (m) { m.material = this.mats.water; this.scene.add(m); }
    this.water.push({ type: 'river', pts, w: width });
  }

  inWater(x, z) {
    for (const w of this.water) {
      if (w.type === 'poly') { if (pointInPoly(x, z, w.pts)) return true; }
      else {
        for (let i = 0; i < w.pts.length - 1; i++) {
          if (segDist(x, z, w.pts[i], w.pts[i + 1]) < w.w / 2) return true;
        }
      }
    }
    return false;
  }

  // ---------- main update after the route grew ----------
  update(route) {
    this.indexRoute(route);
    const group = new THREE.Group();
    this.buildSideRoads(group, route);
    this.buildBuildings(group, route);
    this.buildAlong(group, route);
    this.buildProps(group);
    group.userData.endS = route.length;
    this.scene.add(group);
    (this.groups ||= []).push(group);
  }

  // Free memory for stretches far behind the car (phones have little to spare).
  prune(carS, behind = 1500) {
    if (!this.groups) return;
    this.groups = this.groups.filter((g) => {
      if (g.userData.endS > carS - behind) return true;
      this.scene.remove(g);
      g.traverse((o) => {
        if (o.geometry && !Object.values(this.protos).includes(o.geometry)) o.geometry.dispose();
        if (o.material && o.material.map && o.material.map.userData?.atlas) { o.material.map.dispose(); o.material.dispose(); }
      });
      this.pruned = true;
      return false;
    });
  }

  indexRoute(route) {
    const g = new Grid(25);
    const coarse = new Set();
    route.fine.forEach((p, i) => {
      g.add(p.x, p.z, i);
      if (i % 10 === 0) {
        const cx = Math.floor(p.x / 200), cz = Math.floor(p.z / 200);
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) coarse.add((cx + a) + ',' + (cz + b));
      }
    });
    this.routeGrid = g;
    this.coarse = coarse;
    this.route = route;
  }

  distToRoute(x, z, r = 200) {
    let best = Infinity, bi = -1;
    const F = this.route.fine;
    this.routeGrid.near(x, z, r, (i) => {
      const d = Math.hypot(F[i].x - x, F[i].z - z);
      if (d < best) { best = d; bi = i; }
    });
    return { d: best, i: bi };
  }

  buildSideRoads(group, route) {
    const keep = [];
    const b = new Batch();
    const white = new THREE.Color(1, 1, 1);
    for (const w of this.pendingRoads) {
      if (this.builtIds.has(w.id)) continue;
      const pts = w.geom.map(([la, lo]) => project(la, lo));
      let near = false;
      for (const p of pts) if (this.coarse.has(Math.floor(p.x / 200) + ',' + Math.floor(p.z / 200))) { near = true; break; }
      if (!near) { keep.push(w); continue; }
      this.builtIds.add(w.id);
      const hw = defaultWidth(w.tags) / 2;
      const bridge = w.tags.bridge && w.tags.bridge !== 'no';
      const H = bridge ? Math.min(16, 8 * Math.max(1, parseInt(w.tags.layer, 10) || 1)) : 0;
      // arc length for ramps
      const s = [0];
      for (let i = 1; i < pts.length; i++) s.push(s[i - 1] + Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z));
      const total = s[s.length - 1];
      const ramp = Math.max(25, Math.min(90, total / 3));
      let prev = null;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[Math.max(0, i - 1)], c = pts[Math.min(pts.length - 1, i + 1)];
        let dx = c.x - a.x, dz = c.z - a.z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
        const lx = dz, lz = -dx, p = pts[i];
        let y = 0.02;
        if (bridge) { const t = Math.min(1, Math.min(s[i], total - s[i]) / ramp); y = H * t * t * (3 - 2 * t) + 0.02; }
        const L = b.v(p.x + lx * hw, y, p.z + lz * hw, 0, s[i] / 6, white);
        const R = b.v(p.x - lx * hw, y, p.z - lz * hw, 1, s[i] / 6, white);
        if (prev) b.quad(prev.L, prev.R, R, L);
        prev = { L, R };
        if (i % 2 === 0) this.occupied.add(p.x, p.z, { road: true, x: p.x, z: p.z });
      }
    }
    this.pendingRoads = keep;
    const m = b.mesh(this.mats.road);
    if (m) { m.receiveShadow = true; group.add(m); }
  }

  buildBuildings(group, route) {
    const maxD = this.q.buildingRadius;
    const upper = new Batch(), lower = new Batch(), roof = new Batch();
    const keep = [];
    const signs = [];
    const tanks = [];
    for (const w of this.pendingBuildings) {
      if (this.builtIds.has(w.id)) continue;
      if (w.nodes[0] !== w.nodes[w.nodes.length - 1]) { continue; } // clipped outline
      const pts = w.geom.slice(0, -1).map(([la, lo]) => project(la, lo));
      if (pts.length < 3) continue;
      let cx = 0, cz = 0;
      for (const p of pts) { cx += p.x; cz += p.z; }
      cx /= pts.length; cz /= pts.length;
      if (!this.coarse.has(Math.floor(cx / 200) + ',' + Math.floor(cz / 200))) { keep.push(w); continue; }
      const dr = this.distToRoute(cx, cz, maxD + 20);
      if (dr.d > maxD) { keep.push(w); continue; }
      this.builtIds.add(w.id);
      // skip outlines that would sit on the carriageway
      let blocked = false;
      for (const p of pts) {
        const q = this.distToRoute(p.x, p.z, 40);
        if (q.i >= 0 && q.d < route.fine[q.i].w / 2 + 1.0 && route.fine[q.i].y < 3) { blocked = true; break; }
      }
      if (blocked) continue;
      for (const p of pts) this.occupied.add(p.x, p.z, { x: p.x, z: p.z });
      this.occupied.add(cx, cz, { x: cx, z: cz });
      const t = w.tags;
      let levels = parseInt(t['building:levels'], 10);
      let height = parseFloat(t.height);
      if (!(levels > 0)) levels = 0;
      if (!(height > 0)) height = levels ? levels * 3.1 : (2 + Math.floor(hash(w.id, 1) * 5)) * 3.1 + 0.4;
      if (t.building === 'roof' || t.building === 'shed' || t.building === 'kiosk') height = Math.min(height, 3.2);
      const col = new THREE.Color(FACADE_COLORS[Math.floor(hash(w.id, 2) * FACADE_COLORS.length)]);
      col.multiplyScalar(0.82 + hash(w.id, 3) * 0.18);
      this.extrude(pts, height, col, upper, lower, roof, hash(w.id, 4));
      if (dr.d < 45) this.signFor(pts, signs, w.id);
      if (height > 6 && hash(w.id, 5) < 0.5) tanks.push({ x: cx + (hash(w.id, 6) - 0.5) * 3, z: cz + (hash(w.id, 7) - 0.5) * 3, y: height });
    }
    this.pendingBuildings = keep;
    this.flushBuildings(group, upper, lower, roof, signs, tanks);
  }

  extrude(pts, height, col, upper, lower, roof, seed) {
    // ensure counter-clockwise (in x,-z) so walls face outwards consistently
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      area += a.x * -b.z - b.x * -a.z;
    }
    if (area < 0) pts = pts.slice().reverse();
    const shopH = Math.min(3.3, height);
    const roofCol = new THREE.Color(0x8d877c).multiplyScalar(0.8 + seed * 0.3);
    let u = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const u0 = u / 3, u1 = (u + len) / 3;
      const l0 = lower.v(a.x, 0, a.z, u0, 0, col), l1 = lower.v(b.x, 0, b.z, u1, 0, col);
      const l2 = lower.v(b.x, shopH, b.z, u1, 1, col), l3 = lower.v(a.x, shopH, a.z, u0, 1, col);
      lower.quad(l0, l1, l2, l3);
      if (height > shopH + 0.1) {
        const v1 = (height - shopH) / 3.1;
        const a0 = upper.v(a.x, shopH, a.z, u0, 0, col), a1 = upper.v(b.x, shopH, b.z, u1, 0, col);
        const a2 = upper.v(b.x, height, b.z, u1, v1, col), a3 = upper.v(a.x, height, a.z, u0, v1, col);
        upper.quad(a0, a1, a2, a3);
      }
      u += len;
    }
    // flat roof
    const contour = pts.map((p) => new THREE.Vector2(p.x, p.z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    const base = pts.map((p) => roof.v(p.x, height, p.z, 0, 0, roofCol));
    for (const [a, b, c] of tris) roof.tri(base[a], base[b], base[c]);
    // small parapet line by raising a thin wall
    if (height > 4) {
      const ph = 0.9;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const k0 = upper.v(a.x, height, a.z, 0, 0.95, col), k1 = upper.v(b.x, height, b.z, 0.3, 0.95, col);
        const k2 = upper.v(b.x, height + ph, b.z, 0.3, 1, col), k3 = upper.v(a.x, height + ph, a.z, 0, 1, col);
        upper.quad(k0, k1, k2, k3);
      }
    }
  }

  // Put a signboard on the wall that faces the road most directly.
  signFor(pts, signs, id) {
    let best = null;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 2.5) continue;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      const d = this.distToRoute(mx, mz, 60).d;
      if (!best || d < best.d) best = { a, b, len, d, mx, mz };
    }
    if (!best || best.d > 40) return;
    // outward normal: pointing towards the road
    let nx = best.b.z - best.a.z, nz = -(best.b.x - best.a.x);
    const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
    const r = this.distToRoute(best.mx + nx, best.mz + nz, 60).d;
    if (r > best.d) { nx = -nx; nz = -nz; }
    signs.push({ ...best, nx, nz, id });
  }

  flushBuildings(group, upper, lower, roof, signs, tanks) {
    for (const [batch, mat, shadow] of [[upper, this.mats.upper, true], [lower, this.mats.lower, true], [roof, this.mats.roof, false]]) {
      const m = batch.mesh(mat);
      if (m) { m.castShadow = shadow && this.q.shadows; m.receiveShadow = true; group.add(m); }
    }
    if (signs.length) group.add(this.signMesh(signs));
    if (tanks.length) {
      const im = new THREE.InstancedMesh(this.protos.tank, this.mats.tank, tanks.length);
      const m4 = new THREE.Matrix4();
      tanks.forEach((t, i) => { m4.makeTranslation(t.x, t.y, t.z); im.setMatrixAt(i, m4); });
      group.add(im);
    }
  }

  signMesh(signs) {
    // names: nearest OSM shop name, else generic
    const names = [];
    const slotOf = new Map();
    for (const s of signs) {
      let best = null, bd = 30;
      for (const n of this.shopNames) {
        const d = Math.hypot(n.x - s.mx, n.z - s.mz);
        if (d < bd) { bd = d; best = n; }
      }
      if (best && !slotOf.has(best.name) && names.length < 48) { slotOf.set(best.name, names.length); names.push(best.name); }
      s.slot = best && slotOf.has(best.name) ? slotOf.get(best.name) : 48 + Math.floor(hash(s.id, 9) * 16);
    }
    // OSM names fill the first slots; generic signs fill the rest (48..63 always generic)
    const atlas = signAtlas(names, this.q.aniso);
    atlas.tex.userData.atlas = true;
    const mat = new THREE.MeshLambertMaterial({ map: atlas.tex, side: THREE.DoubleSide });
    const b = new Batch();
    const white = new THREE.Color(1, 1, 1);
    for (const s of signs) {
      const slot = s.slot % atlas.count;
      const cu = slot % atlas.cols, cv = Math.floor(slot / atlas.cols);
      const u0 = cu / atlas.cols, u1 = (cu + 1) / atlas.cols;
      const v1 = 1 - cv / atlas.rows, v0 = 1 - (cv + 1) / atlas.rows;
      const w = Math.min(s.len * 0.9, 7), h = Math.max(0.8, Math.min(1.4, w / 4));
      const tx = (s.b.x - s.a.x) / s.len, tz = (s.b.z - s.a.z) / s.len;
      const cx = s.mx + s.nx * 0.25, cz = s.mz + s.nz * 0.25, y0 = 3.35;
      // orient so text reads correctly from the road side
      let ux = tx, uz = tz;
      if (ux * s.nz - uz * s.nx < 0) { ux = -ux; uz = -uz; }
      const p0 = b.v(cx - ux * w / 2, y0, cz - uz * w / 2, u0, v0, white);
      const p1 = b.v(cx + ux * w / 2, y0, cz + uz * w / 2, u1, v0, white);
      const p2 = b.v(cx + ux * w / 2, y0 + h, cz + uz * w / 2, u1, v1, white);
      const p3 = b.v(cx - ux * w / 2, y0 + h, cz - uz * w / 2, u0, v1, white);
      b.quad(p0, p1, p2, p3);
    }
    const m = b.mesh(mat);
    m.material = mat;
    return m;
  }

  // Filler shop-houses, utility poles with wires, lamps and trees along the route.
  buildAlong(group, route) {
    const F = route.fine;
    const end = route.done ? F.length - 1 : F.length - 60;
    if (end <= this.alongDone + 5) return;
    const upper = new Batch(), lower = new Batch(), roof = new Batch();
    const signs = [], tanks = [];
    const poles = [], lamps = [], trees = [];
    const wires = [];
    const startS = F[this.alongDone].s;
    const endS = F[end].s;
    for (const side of [1, -1]) {
      // filler buildings
      let s = startS + hash(side + 7, Math.floor(startS)) * 4;
      while (s < endS) {
        const p = route.sampleAt(s);
        const width = 6 + hash(Math.floor(s * 10) + side, 1) * 7;
        const depth = 9 + hash(Math.floor(s * 10) + side, 2) * 8;
        const fi = F[p.i];
        const setback = 2.4 + hash(Math.floor(s * 10) + side, 3) * 1.5;
        const lx = p.dz * side, lz = -p.dx * side;
        const off = p.w / 2 + setback;
        const fx = p.x + lx * off, fz = p.z + lz * off;               // facade centre
        const cx = fx + lx * depth / 2, cz = fz + lz * depth / 2;
        const ok = !fi.bridge && fi.y < 0.2 && this.free(fx, fz, width / 2 + 1.5) && this.free(cx, cz, Math.max(width, depth) / 2) &&
          !this.inWater(cx, cz) && this.curvatureOk(route, p.i);
        if (ok && this.q.fillers) {
          const tx = p.dx, tz = p.dz;
          const corners = [
            { x: fx - tx * width / 2, z: fz - tz * width / 2 },
            { x: fx + tx * width / 2, z: fz + tz * width / 2 },
            { x: fx + tx * width / 2 + lx * depth, z: fz + tz * width / 2 + lz * depth },
            { x: fx - tx * width / 2 + lx * depth, z: fz - tz * width / 2 + lz * depth },
          ];
          const id = Math.floor(s * 100) * 2 + (side > 0 ? 1 : 0);
          const floors = 2 + Math.floor(hash(id, 1) * 5);
          const height = floors * 3.1 + 0.4;
          const col = new THREE.Color(FACADE_COLORS[Math.floor(hash(id, 2) * FACADE_COLORS.length)]).multiplyScalar(0.8 + hash(id, 3) * 0.2);
          this.extrude(corners, height, col, upper, lower, roof, hash(id, 4));
          for (const c of corners) this.occupied.add(c.x, c.z, c);
          this.occupied.add(cx, cz, { x: cx, z: cz });
          signs.push({ a: corners[0], b: corners[1], len: width, d: setback, mx: fx, mz: fz, nx: -lx, nz: -lz, id });
          if (hash(id, 5) < 0.5) tanks.push({ x: cx, z: cz, y: height });
        }
        s += ok ? width + 0.3 : 5;
      }
      // utility poles every ~32 m, alternating sides; lamps on bridges
      let prevPole = null;
      for (let ps = Math.ceil(startS / 32) * 32 + (side > 0 ? 0 : 16); ps < endS; ps += 32) {
        const p = route.sampleAt(ps);
        const fi = F[p.i];
        const lx = p.dz * side, lz = -p.dx * side;
        if (fi.bridge || fi.y > 0.2) {
          const off = p.w / 2 + 0.2;
          const yaw = Math.atan2(lz, -lx);
          lamps.push({ x: p.x + lx * off, y: fi.y + 1, z: p.z + lz * off, yaw });
          prevPole = null;
          continue;
        }
        const off = p.w / 2 + 0.9;
        const x = p.x + lx * off, z = p.z + lz * off;
        if (this.inWater(x, z)) { prevPole = null; continue; }
        const yaw = Math.atan2(p.dx, p.dz);
        poles.push({ x, y: 0.2, z, yaw });
        if (prevPole) wires.push([prevPole, { x, z, yaw }]);
        prevPole = { x, z, yaw };
        if (hash(Math.floor(ps), side + 3) < 0.25) {
          const tx = p.x + lx * (off + 1.5), tz = p.z + lz * (off + 1.5);
          if (this.free(tx, tz, 2)) trees.push({ x: tx, z: tz, s: 0.8 + hash(Math.floor(ps), 9) * 0.6 });
        }
      }
    }
    this.alongDone = end;
    this.flushBuildings(group, upper, lower, roof, signs, tanks);
    this.instance(group, this.protos.pole, this.mats.pole, poles);
    this.instance(group, this.protos.lamp, this.mats.lamp, lamps);
    this.trees(group, trees);
    if (wires.length) group.add(this.wireMesh(wires));
  }

  curvatureOk(route, i) {
    const F = route.fine;
    const a = F[Math.max(0, i - 6)], b = F[Math.min(F.length - 1, i + 6)];
    return a.dx * b.dx + a.dz * b.dz > 0.93; // skip tight bends and junction curves
  }

  free(x, z, r) {
    let ok = true;
    this.occupied.near(x, z, r, (v) => {
      if (Math.hypot(v.x - x, v.z - z) >= r) return;
      if (v.road) {
        // the route's own carriageway is not an obstacle for roadside buildings
        const q = this.distToRoute(v.x, v.z, 30);
        if (q.i >= 0 && q.d < this.route.fine[q.i].w / 2 + 1.5) return;
      }
      ok = false; return false;
    });
    return ok;
  }

  instance(group, geo, mat, list) {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
    list.forEach((it, i) => {
      e.set(0, it.yaw || 0, 0); q.setFromEuler(e); v.set(it.x, it.y || 0, it.z);
      sc.setScalar(it.s || 1);
      m4.compose(v, q, sc); im.setMatrixAt(i, m4);
    });
    im.castShadow = this.q.shadows;
    group.add(im);
  }

  trees(group, list) {
    if (!list.length) return;
    this.instance(group, this.protos.trunk, this.mats.trunk, list);
    this.instance(group, this.protos.leaf, this.mats.leaf, list);
  }

  wireMesh(pairs) {
    const pos = [];
    for (const [a, b] of pairs) {
      for (const [h, arm] of [[8.25, 0.7], [8.25, -0.7], [7.55, 0.5], [7.55, -0.5], [7.0, 0.1]]) {
        const ax = a.x + Math.cos(a.yaw) * arm, az = a.z - Math.sin(a.yaw) * arm;
        const bx = b.x + Math.cos(b.yaw) * arm, bz = b.z - Math.sin(b.yaw) * arm;
        const N = 8;
        for (let k = 0; k < N; k++) {
          const t0 = k / N, t1 = (k + 1) / N;
          const sag = (t) => h - Math.sin(t * Math.PI) * (0.7 + Math.abs(arm) * 0.4);
          pos.push(ax + (bx - ax) * t0, sag(t0), az + (bz - az) * t0, ax + (bx - ax) * t1, sag(t1), az + (bz - az) * t1);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    return new THREE.LineSegments(g, this.mats.wire);
  }

  // OSM lamps, poles and trees near the route.
  buildProps(group) {
    const keep = [], poles = [], lamps = [], trees = [], signals = [], boards = [];
    for (const n of this.pendingProps) {
      const p = project(n.lat, n.lon);
      if (!this.coarse.has(Math.floor(p.x / 200) + ',' + Math.floor(p.z / 200))) { keep.push(n); continue; }
      const d = this.distToRoute(p.x, p.z, this.q.buildingRadius);
      if (d.d > this.q.buildingRadius) { keep.push(n); continue; }
      const fi = this.route.fine[d.i];
      if (d.d < fi.w / 2 + 0.5) continue; // map point on the carriageway: skip
      const t = n.tags;
      const kind = t.mly || (t.natural === 'tree' ? 'tree' : t.highway === 'street_lamp' ? 'lamp' : t.highway === 'traffic_signals' ? 'signal' : 'pole');
      // OSM points are often on the centreline: move signals to the kerb
      let x = p.x, z = p.z;
      if (kind === 'signal' && d.d < fi.w / 2 + 1) {
        const side = ((p.x - fi.x) * fi.dz - (p.z - fi.z) * fi.dx) >= 0 ? 1 : -1;
        x = fi.x + fi.dz * side * (fi.w / 2 + 0.8); z = fi.z - fi.dx * side * (fi.w / 2 + 0.8);
      } else if (d.d < fi.w / 2 + 0.5) continue; // map point on the carriageway: skip
      const yaw = Math.atan2(-(fi.z - z), fi.x - x); // +x of the model points at the road
      const y = fi.y > 0.2 && d.d < fi.w / 2 + 1.5 ? fi.y : 0;
      if (kind === 'tree') { if (this.free(x, z, 1.5)) trees.push({ x, z, s: 0.9 }); }
      else if (kind === 'lamp') lamps.push({ x, y, z, yaw });
      else if (kind === 'signal') signals.push({ x, y, z, yaw });
      else if (kind === 'billboard') { if (this.free(x, z, 2)) boards.push({ x, y: 0, z, yaw: yaw + Math.PI / 2 }); }
      else poles.push({ x, y, z, yaw });
    }
    this.pendingProps = keep;
    this.instance(group, this.protos.signal, this.mats.signal, signals);
    this.instance(group, this.protos.billboard, this.mats.billboard, boards);
    this.instance(group, this.protos.pole, this.mats.pole, poles);
    this.instance(group, this.protos.lamp, this.mats.lamp, lamps);
    this.trees(group, trees);
  }
}

function pointInPoly(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i], b = pts[j];
    if ((a.z > z) !== (b.z > z) && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z) + a.x) inside = !inside;
  }
  return inside;
}

function segDist(x, z, a, b) {
  const vx = b.x - a.x, vz = b.z - a.z;
  const l2 = vx * vx + vz * vz || 1;
  let t = ((x - a.x) * vx + (z - a.z) * vz) / l2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(x - (a.x + vx * t), z - (a.z + vz * t));
}
