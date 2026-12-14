// Traffic and people for the open city. Vehicles follow the road network
// from junction to junction on the left lane (Bangladesh drives on the left),
// choosing a new road at every junction; people walk along the footpaths.
import * as THREE from 'three';
import { makeVehicle, vehicleGeometry, vehicleMaterials, VARIANTS } from './vehicles.js';
import { coachReady, makeCoach, COACH_LENGTH } from './coach.js';

// size (m), cruising speed (m/s), mass (kg) and how hard it can speed up
// and brake (m/s²): heavy buses are slow to start and to stop
const TYPES = {
  rickshaw: { L: 2.6, W: 1.1, v: [3.5, 5.5], m: 250, acc: 0.8, dec: 2.5 },
  cng: { L: 2.8, W: 1.4, v: [7, 11], m: 520, acc: 1.6, dec: 4 },
  bus: { L: 10.5, W: 2.5, v: [7, 12], m: 11000, acc: 0.9, dec: 3 },
  coach: { L: COACH_LENGTH, W: 2.55, v: [10, 15], m: 14000, acc: 0.8, dec: 3 },
  truck: { L: 8.5, W: 2.4, v: [6, 10], m: 9000, acc: 0.7, dec: 2.8 },
  car: { L: 4.3, W: 1.75, v: [8, 14], m: 1300, acc: 2.2, dec: 5 },
  bike: { L: 2.0, W: 0.7, v: [8, 13], m: 220, acc: 2.5, dec: 5 },
};
// which vehicles use which roads
const MIX = {
  big: ['rickshaw', 'cng', 'cng', 'cng', 'bus', 'bus', 'coach', 'coach', 'truck', 'car', 'car', 'car', 'bike', 'bike'],
  main: ['rickshaw', 'rickshaw', 'cng', 'cng', 'cng', 'bus', 'truck', 'car', 'car', 'bike', 'bike'],
  street: ['rickshaw', 'rickshaw', 'rickshaw', 'rickshaw', 'cng', 'cng', 'car', 'bike', 'bike'],
  lane: ['rickshaw', 'rickshaw', 'rickshaw', 'bike', 'cng'],
};

export class CityTraffic {
  constructor(scene, count) {
    this.scene = scene; this.count = count; this.list = []; this.seed = 3;
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  remove(i) { this.scene.remove(this.list[i].mesh); this.list.splice(i, 1); }

  // pick a road segment near the player, more often a big road, and put a
  // vehicle on it going the right way
  spawn(city, car, initial) {
    if (!this.pool || this.poolAt !== city.version || Math.hypot(this.poolX - car.x, this.poolZ - car.z) > 40) {
      this.pool = city.segsNear(car.x, car.z, 220).filter((s) => s.rank >= 1);
      this.poolAt = city.version; this.poolX = car.x; this.poolZ = car.z;
    }
    const pool = this.pool;
    if (!pool.length) return;
    for (let tries = 0; tries < 24; tries++) {
      const s = pool[Math.floor(this.rnd() * pool.length)];
      if (this.rnd() * 8 > s.rank + 1) continue; // lanes get fewer vehicles
      if (s.rank < 5 && this.rnd() < 0.5) continue; // main roads carry the crowd
      const t = this.rnd();
      const px = s.ax + (s.bx - s.ax) * t, pz = s.az + (s.bz - s.az) * t;
      const d = Math.hypot(px - car.x, pz - car.z);
      if (d > 140 || d < (initial ? 18 : 50)) continue;
      // more of them close by, where the player can see them
      if (this.rnd() > Math.pow(1 - d / 160, 1.3) * 1.8) continue;
      let fwd = s.oneway ? s.oneway > 0 : this.rnd() < 0.5;
      const A = city.graph.get(fwd ? s.a : s.b), B = city.graph.get(fwd ? s.b : s.a);
      if (!A || !B) continue;
      const e = A.adj.find((q) => q.to === B.id);
      if (!e || !e.ok) continue;
      const mix = e.rank >= 7 ? MIX.big : e.rank >= 5 ? MIX.main : e.rank >= 3 ? MIX.street : MIX.lane;
      let type = mix[Math.floor(this.rnd() * mix.length)];
      if (type === 'coach' && (!coachReady() || this.list.filter((n) => n.type === 'coach').length >= 2)) type = 'bus';
      if ((type === 'bus' || type === 'truck' || type === 'coach') && e.hw < 3.2) type = 'cng';
      const T = TYPES[type];
      const mesh = type === 'coach' ? makeCoach() : makeVehicle(type, this.rnd());
      const len = Math.hypot(B.x - A.x, B.z - A.z);
      const v = T.v[0] + this.rnd() * (T.v[1] - T.v[0]);
      const n = { type, T, a: A, b: B, e, d: (fwd ? t : 1 - t) * len, v: initial ? v * 0.6 : v, cruise: v, mesh, stopped: 0, laneK: type === 'rickshaw' ? 0.85 : type === 'bike' ? 0.35 + this.rnd() * 0.4 : 0.5 };
      this.pose(n, 1, true);
      if (Math.hypot(n.x - car.x, n.z - car.z) < 12 || this.list.some((o) => Math.hypot(o.x - n.x, o.z - n.z) < (o.T.L + T.L) / 2 + 2)) continue;
      this.scene.add(mesh);
      this.list.push(n);
      // on main roads vehicles come in bunches, as in Dhaka: a few more
      // queued up behind this one on the same road
      if (e.rank >= 5 && this.rnd() < 0.65) {
        let back = n.d - T.L / 2;
        const k = 1 + Math.floor(this.rnd() * 3);
        for (let i = 0; i < k && this.list.length < this.count + (this.count > 16 ? 3 : 0); i++) {
          let t2 = mix[Math.floor(this.rnd() * mix.length)];
          if (t2 === 'coach' || ((t2 === 'bus' || t2 === 'truck') && e.hw < 3.2)) t2 = 'cng';
          const T2 = TYPES[t2];
          const d2 = back - 1.6 - this.rnd() * 2.5 - T2.L / 2;
          if (d2 < 2) break;
          const v2 = Math.min(n.cruise, T2.v[0] + this.rnd() * (T2.v[1] - T2.v[0]));
          const f = { type: t2, T: T2, a: A, b: B, e, d: d2, v: v2 * 0.6, cruise: v2, mesh: makeVehicle(t2, this.rnd()), stopped: 0, laneK: t2 === 'rickshaw' ? 0.85 : t2 === 'bike' ? 0.35 + this.rnd() * 0.4 : 0.5 };
          this.pose(f, 1, true);
          if (Math.hypot(f.x - car.x, f.z - car.z) < 12) break;
          this.scene.add(f.mesh);
          this.list.push(f);
          back = d2 - T2.L / 2;
        }
      }
      return;
    }
  }

  // next road at a junction: no U-turn unless it is a dead end, rather the
  // same kind of road and straight on
  next(city, n) {
    const B = n.b;
    const dx = B.x - n.a.x, dz = B.z - n.a.z, l = Math.hypot(dx, dz) || 1;
    let best = null, bw = -1;
    for (const e of B.adj) {
      if (!e.ok || e.to === n.a.id) continue;
      const C = city.graph.get(e.to);
      if (!C) continue;
      const ex = C.x - B.x, ez = C.z - B.z, el = Math.hypot(ex, ez) || 1;
      const straight = (dx * ex + dz * ez) / (l * el);
      if (straight < -0.3) continue;
      if (n.T.L > 7 && e.hw < 3.2) continue;
      const w = (e.way === n.e.way ? 2 : 0.6) + straight + Math.min(e.rank, n.e.rank) * 0.15 + this.rnd() * 1.2;
      if (w > bw) { bw = w; best = { e, C }; }
    }
    if (!best) {
      const back = B.adj.find((e) => e.to === n.a.id && e.ok);
      if (!back) return false;
      best = { e: back, C: n.a };
    }
    n.a = B; n.b = best.C; n.e = best.e; n.d = 0;
    return true;
  }

  pose(n, dt, snap) {
    const A = n.a, B = n.b, len = Math.hypot(B.x - A.x, B.z - A.z) || 1;
    const dx = (B.x - A.x) / len, dz = (B.z - A.z) / len;
    const t = Math.min(1, n.d / len);
    const lane = Math.max(0.6, n.e.hw * n.laneK - n.T.W * 0.25) * (n.e.ow ? (n.laneK > 0.6 ? 1 : 0.2) : 1);
    const tx = A.x + dx * n.d + dz * lane, tz = A.z + dz * n.d - dx * lane;
    const ty = A.y + (B.y - A.y) * t;
    const tyaw = Math.atan2(-dx, -dz);
    n.fx = dx; n.fz = dz;
    if (snap) { n.x = tx; n.z = tz; n.y = ty; n.yaw = tyaw; }
    else {
      const k = Math.min(1, dt * 5);
      n.x += (tx - n.x) * k; n.z += (tz - n.z) * k; n.y += (ty - n.y) * Math.min(1, dt * 8);
      let dy = tyaw - n.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      n.yaw += dy * Math.min(1, dt * 4);
    }
    n.mesh.position.set(n.x, n.y + 0.05, n.z);
    n.mesh.rotation.y = n.yaw;
  }

  update(dt, city, car) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      if (Math.hypot(n.x - car.x, n.z - car.z) > 175 || !city.graph.has(n.a.id) || !city.graph.has(n.b.id)) this.remove(i);
    }
    let guard = 0;
    while (this.list.length < this.count && guard++ < 3) this.spawn(city, car, this.list.length < this.count / 2);
    for (const n of this.list) {
      // re-link to the current graph objects (the network is rebuilt as tiles load)
      if (n.a !== city.graph.get(n.a.id)) { n.a = city.graph.get(n.a.id); n.b = city.graph.get(n.b.id); }
      if (n.knock) { this.tumble(n, dt); this.collide(n, car); continue; }
      // car-following by the Intelligent Driver Model: a gap that grows with
      // speed, gentle acceleration, firmer braking when closing in fast
      const fx = -Math.sin(n.yaw), fz = -Math.cos(n.yaw);
      let gap = Infinity, lead = 0;
      const check = (ox, oz, ov, L) => {
        const rx = ox - n.x, rz = oz - n.z;
        const ahead = rx * fx + rz * fz, side = Math.abs(rx * -fz + rz * fx);
        if (ahead > 0 && ahead < 60 && side < 1.7) {
          const g = ahead - (n.T.L + L) / 2;
          if (g < gap) { gap = g; lead = ov; }
        }
      };
      for (const o of this.list) if (o !== n && Math.abs(o.x - n.x) < 60 && Math.abs(o.z - n.z) < 60) check(o.x, o.z, o.knock ? 0 : o.v * ((-Math.sin(o.yaw)) * fx + (-Math.cos(o.yaw)) * fz), o.T.L);
      check(car.x, car.z, car.speed * ((-Math.sin(car.yaw)) * fx + (-Math.cos(car.yaw)) * fz), 4.4);
      let v0 = n.cruise;
      const len = Math.hypot(n.b.x - n.a.x, n.b.z - n.a.z);
      if (len - n.d < 14 && n.b.adj.length > 2) v0 = Math.min(v0, 5.5); // slow for the junction
      if (n.stopped > 0) { n.stopped -= dt; v0 = 0.01; }
      // small vehicles squeeze up close, as in Dhaka's jams; heavy ones keep room
      const T = n.T, small = T.m < 600, s0 = small ? 1.1 : 2, headway = small ? 0.8 : 1.2;
      const sStar = s0 + Math.max(0, n.v * headway + (n.v * (n.v - lead)) / (2 * Math.sqrt(T.acc * T.dec)));
      let a = T.acc * (1 - Math.pow(n.v / Math.max(0.1, v0), 4) - (gap < Infinity ? Math.pow(sStar / Math.max(0.3, gap), 2) : 0));
      a = Math.max(-9, a);
      n.v = Math.max(0, n.v + a * dt);
      n.d += n.v * dt;
      while (n.d >= len) {
        const over = n.d - len;
        if (!this.next(city, n)) { n.v = 0; n.d = len; break; }
        n.d = over;
        break;
      }
      this.pose(n, dt, false);
      this.collide(n, car);
    }
  }

  // The player's car (three circles) against the vehicle's box: push apart,
  // exchange momentum by mass, and knock the vehicle off its lane if hit hard.
  collide(n, car) {
    const dx = car.x - n.x, dz = car.z - n.z;
    const reach = n.T.L / 2 + car.half + car.rad + 1;
    if (dx * dx + dz * dz > reach * reach || Math.abs(car.y - n.y) > 2) return;
    const fx = -Math.sin(n.yaw), fz = -Math.cos(n.yaw), lx = fz, lz = -fx;
    const cfx = -Math.sin(car.yaw), cfz = -Math.cos(car.yaw);
    const hl = n.T.L / 2, hw = n.T.W / 2;
    const st = n.knock || { vx: fx * n.v, vz: fz * n.v, r: 0 };
    let hit = 0;
    for (const k of [-car.half, 0, car.half]) {
      const cx = car.x + cfx * k, cz = car.z + cfz * k;
      const a = (cx - n.x) * fx + (cz - n.z) * fz, b = (cx - n.x) * lx + (cz - n.z) * lz;
      const qa = Math.max(-hl, Math.min(hl, a)), qb = Math.max(-hw, Math.min(hw, b));
      let nx, nz, pen;
      if (qa === a && qb === b) {
        // centre inside the box: leave by the nearest side
        const pa = hl - Math.abs(a), pb = hw - Math.abs(b);
        if (pa < pb) { nx = fx * Math.sign(a); nz = fz * Math.sign(a); pen = pa + car.rad; }
        else { nx = lx * Math.sign(b); nz = lz * Math.sign(b); pen = pb + car.rad; }
      } else {
        const qx = n.x + fx * qa + lx * qb, qz = n.z + fz * qa + lz * qb;
        const ddx = cx - qx, ddz = cz - qz, d = Math.hypot(ddx, ddz);
        if (d >= car.rad) continue;
        nx = ddx / (d || 1); nz = ddz / (d || 1); pen = car.rad - d;
      }
      const share = n.T.m / (n.T.m + car.phys.m);
      car.x += nx * pen * share; car.z += nz * pen * share;
      if (n.knock) { n.x -= nx * pen * (1 - share); n.z -= nz * pen * (1 - share); }
      const v = car.impulse(cfx * k - nx * car.rad, cfz * k - nz * car.rad, nx, nz, n.T.m, 0.2, 0.4, st);
      hit = Math.max(hit, v);
    }
    if (hit > 2) {
      if (hit > 4) { car.event('crash'); car.shake = Math.max(car.shake, Math.min(1, hit / 12)); }
      // light vehicles get knocked about; heavy ones barely move but stop
      const dv = Math.hypot(st.vx - fx * n.v, st.vz - fz * n.v);
      if (dv > 0.6) { n.knock = st; n.knock.t = 0; }
      n.v = 0; n.stopped = 2.5;
    }
  }

  // A vehicle shoved by a crash slides on its tyres until friction stops it,
  // then drives back into its lane.
  tumble(n, dt) {
    const k = n.knock;
    k.t += dt;
    const sp = Math.hypot(k.vx, k.vz);
    const dec = 0.8 * 9.81 * dt; // tyres scrubbing sideways
    const f = sp > dec ? (sp - dec) / sp : 0;
    k.vx *= f; k.vz *= f;
    k.r = (k.r || 0) * Math.max(0, 1 - dt * 3);
    n.x += k.vx * dt; n.z += k.vz * dt; n.yaw += k.r * dt;
    n.mesh.position.set(n.x, n.y + 0.05, n.z);
    n.mesh.rotation.y = n.yaw;
    if (sp < 0.15 && k.t > 1.2) {
      // back to the road it was on, from where it now is
      const len = Math.hypot(n.b.x - n.a.x, n.b.z - n.a.z) || 1;
      n.d = Math.max(0, Math.min(len, ((n.x - n.a.x) * (n.b.x - n.a.x) + (n.z - n.a.z) * (n.b.z - n.a.z)) / len));
      n.knock = null; n.stopped = 1.5; n.v = 0;
    }
  }

  clear() { while (this.list.length) this.remove(0); }
}

// People walking along the footpaths of the bigger roads and the edges of lanes.
export class CityPeople {
  constructor(scene, count) {
    this.count = count; this.list = []; this.seed = 11;
    const M = vehicleMaterials();
    this.meshes = [];
    for (let v = 0; v < VARIANTS.walker; v++) {
      const im = new THREE.InstancedMesh(vehicleGeometry('walker', v).solid, M.solid, count * 2);
      im.count = 0; im.frustumCulled = false;
      scene.add(im); this.meshes.push(im);
    }
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.one = new THREE.Vector3(1, 1, 1); this.v = new THREE.Vector3();
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  spawn(city, car) {
    const segs = city.segsNear(car.x, car.z, 120);
    if (!segs.length) return;
    for (let tries = 0; tries < 16; tries++) {
      const s = segs[Math.floor(this.rnd() * segs.length)];
      if (s.br || s.ay > 0.3 || s.by > 0.3 || s.rank > 7) continue;
      const a = city.graph.get(s.a), b = city.graph.get(s.b);
      if (!a || !b) continue;
      const e = a.adj.find((q) => q.to === b.id);
      if (!e) continue;
      const len = Math.hypot(b.x - a.x, b.z - a.z);
      const d0 = this.rnd() * len, px = a.x + (b.x - a.x) * d0 / len, pz = a.z + (b.z - a.z) * d0 / len;
      const dd = Math.hypot(px - car.x, pz - car.z);
      if (dd < 12 || this.rnd() > Math.pow(1 - dd / 130, 1.5) * 1.6) continue;
      const stand = this.rnd() < 0.25;
      const fwd = this.rnd() < 0.5;
      this.list.push({
        a: fwd ? a : b, b: fwd ? b : a, e, d: fwd ? d0 : len - d0, side: this.rnd() < 0.5 ? 1 : -1, edge: this.rnd(),
        v: stand ? 0 : 1.0 + this.rnd() * 0.6, look: this.rnd() * 6.28, variant: Math.floor(this.rnd() * VARIANTS.walker), phase: this.rnd() * 6.28, step: 0,
      });
      return;
    }
  }

  update(dt, city, car) {
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i];
      if (!city.graph.has(w.a.id) || !city.graph.has(w.b.id) || Math.hypot(w.a.x - car.x, w.a.z - car.z) > 170) this.list.splice(i, 1);
    }
    let guard = 0;
    while (this.list.length < this.count && guard++ < 4) this.spawn(city, car);
    const counts = new Array(this.meshes.length).fill(0), cap = this.meshes[0].instanceMatrix.count;
    for (const w of this.list) {
      if (w.a !== city.graph.get(w.a.id)) { w.a = city.graph.get(w.a.id); w.b = city.graph.get(w.b.id); }
      let len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1;
      w.d += w.v * dt; w.phase += w.v * dt * 7;
      if (w.d > len) {
        // carry on along another road from this corner, staying on the same side
        const opts = w.b.adj.filter((e) => e.to !== w.a.id && !e.br && city.graph.get(e.to));
        if (!opts.length) { w.v = 0; w.d = len; }
        else { const e = opts[Math.floor(this.rnd() * opts.length)]; w.a = w.b; w.b = city.graph.get(e.to); w.e = e; w.d = 0; len = Math.hypot(w.b.x - w.a.x, w.b.z - w.a.z) || 1; }
      }
      const dx = (w.b.x - w.a.x) / len, dz = (w.b.z - w.a.z) / len;
      const walk = w.e.rank >= 5;
      let off = w.e.hw + (walk ? 0.5 + w.edge * 1.4 : 0.3 + w.edge * 0.5);
      const lx = dz * w.side, lz = -dx * w.side;
      let x = w.a.x + dx * w.d + lx * off, z = w.a.z + dz * w.d + lz * off;
      const near = (car.x - x) ** 2 + (car.z - z) ** 2 < 16;
      w.step += ((near ? 1 : 0) - w.step) * Math.min(1, dt * 6);
      x += lx * w.step * 0.9; z += lz * w.step * 0.9;
      let tilt = 0;
      if (!w.fall && Math.abs(car.speed) > 2.5) {
        // hit by the player's car: the person is pushed along and falls over
        const cfx = -Math.sin(car.yaw), cfz = -Math.cos(car.yaw);
        for (const kk of [-car.half, 0, car.half]) {
          const cx = car.x + cfx * kk, cz = car.z + cfz * kk;
          const d = Math.hypot(x - cx, z - cz);
          if (d < car.rad + 0.3) {
            const nx = (x - cx) / (d || 1), nz = (z - cz) / (d || 1);
            car.impulse(cfx * kk + nx * car.rad, cfz * kk + nz * car.rad, -nx, -nz, 70, 0.1, 0.3, { vx: 0, vz: 0 });
            w.fall = { x, z, vx: car.vx * 0.9 + nx * 1.5, vz: car.vz * 0.9 + nz * 1.5, yaw: Math.atan2(-(car.vx), -(car.vz)), t: 0 };
            car.event('person');
            break;
          }
        }
      }
      if (w.fall) {
        const f = w.fall;
        f.t += dt;
        const sp = Math.hypot(f.vx, f.vz), dec = 0.7 * 9.81 * dt, k2 = sp > dec ? (sp - dec) / sp : 0;
        f.vx *= k2; f.vz *= k2; f.x += f.vx * dt; f.z += f.vz * dt;
        x = f.x; z = f.z;
        tilt = f.t < 3 ? Math.min(1, f.t / 0.35) : Math.max(0, 1 - (f.t - 3) / 0.8);
        if (f.t > 3.8) {
          // back on their feet, walking on from where they ended up
          w.fall = null;
          w.d = Math.max(0, Math.min(len, (x - w.a.x) * dx + (z - w.a.z) * dz));
        }
      }
      const walking = w.v > 0 && !near && !w.fall;
      const yaw = w.fall ? w.fall.yaw : walking ? Math.atan2(-dx, -dz) : w.look;
      const y = (walk ? 0.18 : 0.02) + (walking ? Math.abs(Math.sin(w.phase)) * 0.035 : 0) + tilt * 0.25;
      const im = this.meshes[w.variant], k = counts[w.variant];
      if (k >= cap) continue;
      this.e.set(-tilt * Math.PI / 2, yaw, walking ? Math.sin(w.phase) * 0.03 : 0, 'YXZ');
      this.q.setFromEuler(this.e); this.v.set(x, y, z);
      this.m4.compose(this.v, this.q, this.one);
      im.setMatrixAt(k, this.m4);
      counts[w.variant] = k + 1;
    }
    this.meshes.forEach((im, i) => { im.count = counts[i]; im.instanceMatrix.needsUpdate = true; });
  }
}
