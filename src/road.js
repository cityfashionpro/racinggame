// Builds the drivable road along the route: asphalt, footpaths and curbs,
// bridge deck with parapets and pillars, potholes and patched repairs.
import * as THREE from 'three';
import { ATLAS, TILE, kitMaterial } from './roadkit.js';

const CHUNK = 100; // fine points per mesh chunk (~200 m)

function hash(i, k = 0) {
  let h = (i * 374761393 + k * 668265263) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

class Geo {
  constructor() { this.pos = []; this.uv = []; this.idx = []; this.col = null; }
  v(x, y, z, u, w) { this.pos.push(x, y, z); this.uv.push(u, w); return this.pos.length / 3 - 1; }
  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    return g;
  }
  get empty() { return this.idx.length === 0; }
}

export class RoadBuilder {
  constructor(scene, tex) {
    this.scene = scene;
    this.chunks = [];
    this.potholes = []; // {s, off, r, depth}
    this.mats = {
      road: new THREE.MeshLambertMaterial({ map: tex.asphalt }),
      walk: new THREE.MeshLambertMaterial({ map: tex.sidewalk }),
      curb: new THREE.MeshLambertMaterial({ color: 0xb8b2a4 }),
      concrete: new THREE.MeshLambertMaterial({ color: 0xa39d92 }),
      parapet: new THREE.MeshLambertMaterial({ color: 0xc9c2b4 }),
      fascia: new THREE.MeshLambertMaterial({ map: tex.fascia, side: THREE.DoubleSide }),
      pier: new THREE.MeshLambertMaterial({ map: tex.pier }),
      rail: new THREE.MeshLambertMaterial({ color: 0x5c6b66, side: THREE.DoubleSide }),
      hole: new THREE.MeshLambertMaterial({ map: tex.pothole, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
      patch: new THREE.MeshLambertMaterial({ map: tex.patch, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }),
    };
    this.kit = tex.roadKit;
    if (this.kit) { // the road texture set: road, footpath and kerb share one atlas
      this.mats.road = kitMaterial(this.kit);
      this.mats.walk = kitMaterial(this.kit, { color: 0xe8e2d6 });
      this.mats.curb = kitMaterial(this.kit);
    }
    for (const k of ['walk', 'curb', 'concrete', 'parapet']) this.mats[k].side = THREE.DoubleSide;
  }

  update(route) {
    const F = route.fine;
    if (F.length < 2) return;
    const changed = Math.max(0, (route.firstChanged ?? 0) - 80);
    const firstChunk = Math.min(this.chunks.length, Math.floor(changed / CHUNK));
    // remove chunks that need rebuilding
    while (this.chunks.length > firstChunk) {
      const ch = this.chunks.pop();
      this.scene.remove(ch.group);
      ch.group.traverse((o) => o.geometry && o.geometry.dispose());
    }
    const sCut = F[Math.min(F.length - 1, firstChunk * CHUNK)].s;
    this.potholes = this.potholes.filter((p) => p.s < sCut);
    for (let c = firstChunk; c * CHUNK < F.length - 1; c++) {
      const a = c * CHUNK, b = Math.min(F.length - 1, (c + 1) * CHUNK);
      this.chunks.push(this.buildChunk(F, a, b));
    }
  }

  buildChunk(F, a, b) {
    const road = new Geo(), walk = new Geo(), curb = new Geo(), conc = new Geo(), para = new Geo();
    const fascia = new Geo(), pier = new Geo(), rail = new Geo();
    const hole = new Geo(), patch = new Geo();
    let prev = null;
    for (let i = a; i <= b; i++) {
      const p = F[i];
      const lx = p.dz, lz = -p.dx; // left-hand normal
      const hw = p.w / 2;
      const y = p.y + 0.05;
      const K = this.kit ? ATLAS : null;
      const v = K ? p.s / TILE : p.s / 8;
      const L = { x: p.x + lx * hw, z: p.z + lz * hw };
      const R = { x: p.x - lx * hw, z: p.z - lz * hw };
      const cur = {
        rl: road.v(L.x, y, L.z, K ? K.road[0] : 0, v),
        rr: road.v(R.x, y, R.z, K ? K.road[1] : 1, v),
        bridge: p.bridge || p.y > 0.2,
      };
      if (!cur.bridge) {
        // footpaths 2.2 m wide, 18 cm above the road, with a curb face
        const ww = 2.2, cy = y + 0.18;
        const L2 = { x: L.x + lx * ww, z: L.z + lz * ww }, R2 = { x: R.x - lx * ww, z: R.z - lz * ww };
        // atlas: kerb bands along the face, footpath keeps the texture's proportions
        const k0 = K ? K.kerb[0] : 0, k1 = K ? K.kerb[1] : 0, kv = K ? p.s / TILE : 0;
        const w0 = K ? K.walk[0] : 0, w1 = K ? K.walk[1] : ww / 3, wv = K ? p.s / (TILE * ww) : p.s / 3;
        cur.cl0 = curb.v(L.x, y, L.z, k0, kv); cur.cl1 = curb.v(L.x, cy, L.z, k1, kv);
        cur.cr0 = curb.v(R.x, y, R.z, k0, kv); cur.cr1 = curb.v(R.x, cy, R.z, k1, kv);
        cur.wl0 = walk.v(L.x, cy, L.z, w0, wv); cur.wl1 = walk.v(L2.x, cy, L2.z, w1, wv);
        cur.wr0 = walk.v(R.x, cy, R.z, w0, wv); cur.wr1 = walk.v(R2.x, cy, R2.z, w1, wv);
        // outer curb down to ground
        cur.ol0 = curb.v(L2.x, cy, L2.z, k1, kv); cur.ol1 = curb.v(L2.x, 0, L2.z, k0, kv);
        cur.or0 = curb.v(R2.x, cy, R2.z, k1, kv); cur.or1 = curb.v(R2.x, 0, R2.z, k0, kv);
      } else {
        // bridge: a low concrete kerb with a metal railing on top, and the
        // girder side painted with a white slogan band (as on Babubazar bridge)
        const th = 0.35, ph = 0.55;
        const Lo = { x: L.x + lx * th, z: L.z + lz * th }, Ro = { x: R.x - lx * th, z: R.z - lz * th };
        const bot = Math.max(0, p.y - 1.6);
        cur.pl = [para.v(L.x, y, L.z, 0, 0), para.v(L.x, y + ph, L.z, 0, 0), para.v(Lo.x, y + ph, Lo.z, 0, 0)];
        cur.pr = [para.v(R.x, y, R.z, 0, 0), para.v(R.x, y + ph, R.z, 0, 0), para.v(Ro.x, y + ph, Ro.z, 0, 0)];
        const fv = p.s / 24;
        cur.fl = [fascia.v(Lo.x, y + ph, Lo.z, -fv, 1), fascia.v(Lo.x, bot, Lo.z, -fv, 0)]; // mirrored so text reads from outside
        cur.fr = [fascia.v(Ro.x, y + ph, Ro.z, fv, 1), fascia.v(Ro.x, bot, Ro.z, fv, 0)];
        // two rails along the kerb top, posts every 2.4 m
        const Lm = { x: L.x + lx * th / 2, z: L.z + lz * th / 2 }, Rm = { x: R.x - lx * th / 2, z: R.z - lz * th / 2 };
        cur.rails = [];
        for (const [hy, t] of [[1.12, 0.07], [0.85, 0.05]]) {
          cur.rails.push([rail.v(Lm.x, y + hy - t, Lm.z, 0, 0), rail.v(Lm.x, y + hy, Lm.z, 0, 0)]);
          cur.rails.push([rail.v(Rm.x, y + hy - t, Rm.z, 0, 0), rail.v(Rm.x, y + hy, Rm.z, 0, 0)]);
        }
        if (Math.floor(p.s / 2.4) !== Math.floor((p.s - 2) / 2.4)) {
          for (const M of [Lm, Rm]) {
            const q0 = rail.v(M.x - p.dx * 0.04, y + ph, M.z - p.dz * 0.04, 0, 0), q1 = rail.v(M.x + p.dx * 0.04, y + ph, M.z + p.dz * 0.04, 0, 0);
            const q2 = rail.v(M.x + p.dx * 0.04, y + 1.12, M.z + p.dz * 0.04, 0, 0), q3 = rail.v(M.x - p.dx * 0.04, y + 1.12, M.z - p.dz * 0.04, 0, 0);
            rail.quad(q0, q1, q2, q3);
          }
        }
        cur.ul = conc.v(Lo.x, bot, Lo.z, 0, 0); cur.ur = conc.v(Ro.x, bot, Ro.z, 0, 0);
        // hammerhead piers every ~36 m on tall sections
        if (p.y > 3 && i % 18 === 0) this.pillar(conc, p, lx, lz, hw, bot, pier);
      }
      if (prev) {
        road.quad(prev.rl, prev.rr, cur.rr, cur.rl);
        if (!cur.bridge && !prev.bridge) {
          curb.quad(prev.cl0, prev.cl1, cur.cl1, cur.cl0);
          curb.quad(prev.cr0, cur.cr0, cur.cr1, prev.cr1);
          walk.quad(prev.wl1, cur.wl1, cur.wl0, prev.wl0);
          walk.quad(prev.wr0, cur.wr0, cur.wr1, prev.wr1);
          curb.quad(prev.ol0, prev.ol1, cur.ol1, cur.ol0);
          curb.quad(prev.or0, cur.or0, cur.or1, prev.or1);
        } else if (cur.bridge && prev.bridge) {
          const A = prev.pl, B = cur.pl;
          para.quad(A[0], B[0], B[1], A[1]); para.quad(A[1], B[1], B[2], A[2]);
          const C = prev.pr, D = cur.pr;
          para.quad(C[0], C[1], D[1], D[0]); para.quad(C[1], C[2], D[2], D[1]);
          fascia.quad(prev.fl[0], cur.fl[0], cur.fl[1], prev.fl[1]);
          fascia.quad(prev.fr[0], prev.fr[1], cur.fr[1], cur.fr[0]);
          for (let k = 0; k < cur.rails.length; k++) rail.quad(prev.rails[k][0], cur.rails[k][0], cur.rails[k][1], prev.rails[k][1]);
          conc.quad(prev.ul, prev.ur, cur.ur, cur.ul);
        }
      }
      // potholes and patches, more on rougher roads, fewer on bridges
      if (i < b) this.decorate(F, i, p, lx, lz, hw, y, hole, patch);
      prev = cur;
    }
    const group = new THREE.Group();
    const add = (geo, mat, shadow) => {
      if (geo.empty) return;
      const m = new THREE.Mesh(geo.build(), mat);
      m.receiveShadow = !!shadow;
      m.matrixAutoUpdate = false;
      group.add(m);
    };
    add(road, this.mats.road, true);
    add(walk, this.mats.walk, true);
    add(curb, this.mats.curb);
    add(conc, this.mats.concrete);
    add(para, this.mats.parapet);
    add(fascia, this.mats.fascia);
    add(pier, this.mats.pier);
    add(rail, this.mats.rail);
    add(patch, this.mats.patch);
    add(hole, this.mats.hole);
    this.scene.add(group);
    return { group, a, b, endS: F[b].s };
  }

  // Drop meshes of chunks far behind the car to save memory.
  prune(carS, behind = 1500) {
    for (const ch of this.chunks) {
      if (ch.pruned || ch.endS > carS - behind) continue;
      this.scene.remove(ch.group);
      ch.group.traverse((o) => o.geometry && o.geometry.dispose());
      ch.pruned = true;
      this.pruned = true;
    }
  }

  // One wide pier with a cap beam under the deck (hammerhead), painted at the
  // bottom; the cap uses the plain concrete batch.
  pillar(g, p, lx, lz, hw, top, paint) {
    const fx = p.dx, fz = p.dz;
    const box = (geo, cx, cz, hx, hz, y0, y1, painted) => {
      const c = [
        [cx + fx * hz + lx * hx, cz + fz * hz + lz * hx], [cx + fx * hz - lx * hx, cz + fz * hz - lz * hx],
        [cx - fx * hz - lx * hx, cz - fz * hz - lz * hx], [cx - fx * hz + lx * hx, cz - fz * hz + lz * hx],
      ];
      let u = 0;
      for (let k = 0; k < 4; k++) {
        const [x0, z0] = c[k], [x1, z1] = c[(k + 1) % 4];
        const len = Math.hypot(x1 - x0, z1 - z0) / 4;
        const vt = painted ? (y1 - y0) / 8 : 0;
        const a0 = geo.v(x0, y0, z0, u, 0), a1 = geo.v(x1, y0, z1, u + len, 0), b1 = geo.v(x1, y1, z1, u + len, vt), b0 = geo.v(x0, y1, z0, u, vt);
        geo.quad(a0, b0, b1, a1);
        u += len;
      }
    };
    const capH = 1.4;
    box(paint, p.x, p.z, Math.min(2.2, hw * 0.35), 1.0, 0, top - capH, true);
    box(g, p.x, p.z, hw * 0.9, 1.1, top - capH, top, false);
  }


  decorate(F, i, p, lx, lz, hw, y, hole, patch) {
    const rough = p.bridge ? p.rough * 0.4 : p.rough;
    const flat = (G, cx, cz, rx, rz, yy) => {
      // quad oriented along the road
      const fx = p.dx, fz = p.dz;
      const pts = [
        [cx - fx * rz + lx * rx, cz - fz * rz + lz * rx, 0, 0],
        [cx + fx * rz + lx * rx, cz + fz * rz + lz * rx, 1, 0],
        [cx + fx * rz - lx * rx, cz + fz * rz - lz * rx, 1, 1],
        [cx - fx * rz - lx * rx, cz - fz * rz - lz * rx, 0, 1],
      ];
      const ids = pts.map(([x, z, u, v]) => G.v(x, yy, z, u, v));
      G.quad(ids[0], ids[3], ids[2], ids[1]);
    };
    if (hash(i, 1) < rough * 0.09) {
      const off = (hash(i, 2) - 0.5) * (p.w - 1.2);
      const r = 0.35 + hash(i, 3) * 0.8 * rough + 0.1;
      const cx = p.x + lx * off, cz = p.z + lz * off;
      flat(hole, cx, cz, r, r * (0.8 + hash(i, 4) * 0.6), y + 0.012);
      this.potholes.push({ s: p.s, off, r, depth: 0.04 + 0.1 * rough });
    }
    if (hash(i, 5) < rough * 0.05) {
      const off = (hash(i, 6) - 0.5) * (p.w - 2);
      const cx = p.x + lx * off, cz = p.z + lz * off;
      flat(patch, cx, cz, 0.8 + hash(i, 7) * 1.8, 1.2 + hash(i, 8) * 3, y + 0.006);
    }
  }
}
