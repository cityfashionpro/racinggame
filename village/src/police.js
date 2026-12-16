// গ্রামের পুলিশ: কাউকে ধাক্কা দিলে বা বাইক দিয়ে মারলে খবর যায়, তারকা (★) বাড়ে।
// পুলিশের গাড়ি রাস্তা ধরে আসে, কাছে এলে সোজা ধাওয়া করে, থেমে একজন পুলিশ নেমে দৌড়ে এসে ধরে।
// দূরে সরে থাকলে আস্তে আস্তে তারকা কমে যায়। সবকিছু খেলার মতো, কোনো রক্তারক্তি নেই।
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/meshopt_decoder.module.js';
import { poseHuman } from './human.js?v=25';
import { makeVillager, outfit } from './villager.js?v=25';

const COOL = 20; // seconds out of sight of the police to lose one star
const WB = 2.89; // the car's wheelbase

// a small binary heap for the road search
class Heap {
  constructor() { this.a = []; }
  push(k, v) { const a = this.a; a.push([k, v]); let i = a.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (a[p][0] <= a[i][0]) break; [a[p], a[i]] = [a[i], a[p]]; i = p; } }
  pop() { const a = this.a, top = a[0], last = a.pop(); if (a.length) { a[0] = last; let i = 0; for (;;) { const l = i * 2 + 1, r = l + 1; let m = i; if (l < a.length && a[l][0] < a[m][0]) m = l; if (r < a.length && a[r][0] < a[m][0]) m = r; if (m === i) break; [a[m], a[i]] = [a[i], a[m]]; i = m; } } return top; }
  get size() { return this.a.length; }
}

// the roads as a graph: points every ~8 m, joined along each road and where roads meet
function roadGraph(roads) {
  const X = [], Z = [], adj = [], C = 6, grid = new Map();
  const key = (x, z) => Math.floor(x / C) * 100003 + Math.floor(z / C);
  const node = (x, z) => {
    // reuse a node within 2.5 m (a junction shared by two roads)
    const gi = Math.floor(x / C), gj = Math.floor(z / C);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const n of grid.get((gi + a) * 100003 + gj + b) || []) if (Math.hypot(X[n] - x, Z[n] - z) < 2.5) return n;
    const n = X.length; X.push(x); Z.push(z); adj.push([]);
    const k = key(x, z); (grid.get(k) || grid.set(k, []).get(k)).push(n); return n;
  };
  const link = (a, b) => { if (a === b) return; const d = Math.hypot(X[a] - X[b], Z[a] - Z[b]); adj[a].push(b, d); adj[b].push(a, d); };
  for (const rd of roads) {
    if (!rd.pts || rd.pts.length < 2) continue;
    let prev = node(rd.pts[0][0], rd.pts[0][1]);
    for (let i = 1; i < rd.pts.length; i++) {
      const [x0, z0] = rd.pts[i - 1], [x1, z1] = rd.pts[i], L = Math.hypot(x1 - x0, z1 - z0), n = Math.max(1, Math.ceil(L / 8));
      for (let s = 1; s <= n; s++) { const t = s / n, cur = node(x0 + (x1 - x0) * t, z0 + (z1 - z0) * t); link(prev, cur); prev = cur; }
    }
  }
  const nearest = (x, z, maxR = 60) => {
    let best = -1, bd = maxR * maxR; const R = Math.ceil(maxR / C), gi = Math.floor(x / C), gj = Math.floor(z / C);
    for (let a = -R; a <= R; a++) for (let b = -R; b <= R; b++) for (const n of grid.get((gi + a) * 100003 + gj + b) || []) { const d = (X[n] - x) ** 2 + (Z[n] - z) ** 2; if (d < bd) { bd = d; best = n; } }
    return best;
  };
  const path = (s, t, cap = 6000) => {
    if (s < 0 || t < 0) return null;
    const g = new Map([[s, 0]]), from = new Map(), open = new Heap(); open.push(0, s); let seen = 0;
    while (open.size && seen++ < cap) {
      const [, u] = open.pop(); if (u === t) break;
      const gu = g.get(u), A = adj[u];
      for (let i = 0; i < A.length; i += 2) { const v = A[i], nd = gu + A[i + 1]; if (nd < (g.get(v) ?? 1e18)) { g.set(v, nd); from.set(v, u); open.push(nd + Math.hypot(X[v] - X[t], Z[v] - Z[t]), v); } }
    }
    if (!from.has(t) && s !== t) return null;
    const out = []; for (let u = t; u !== undefined; u = from.get(u)) { out.push([X[u], Z[u]]); if (u === s) break; }
    return out.reverse();
  };
  return { X, Z, nearest, path, count: X.length };
}

export class Police {
  // env: { scene, world, groundY, waterY, roads, kit (villager kit or null), addNews, bounds }
  constructor(env) {
    this.env = env;
    this.stars = 0; this.calm = 0; this.cars = []; this.ready = false;
    this.flashT = 0; this.audio = null;
    this.hud = document.getElementById('wanted');
    this.graph = null;
    this.setHud();
  }

  async load(url) {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    const m = gltf.scene.getObjectByName('police') || gltf.scene;
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
    this.proto = m;
    this.wheelsAt = (m.userData && m.userData.wheels) || [[0.755, 0.32, 1.444], [-0.755, 0.32, 1.444], [0.755, 0.32, -1.444], [-0.755, 0.32, -1.444]];
    this.ready = true;
  }

  // a crime was seen: more stars, up to three
  crime(add, text) {
    const before = this.stars;
    this.stars = Math.min(3, this.stars + add); this.calm = 0;
    if (text) this.env.addNews(text);
    if (before === 0 && this.stars > 0) this.env.addNews('কেউ থানায় খবর দিয়েছে। পুলিশ আসছে!');
    this.setHud();
  }

  clear() { this.stars = 0; this.calm = 0; for (const c of this.cars) this.removeCar(c); this.cars = []; this.setHud(); this.siren(0); }

  setHud() {
    if (!this.hud) return;
    this.hud.classList.toggle('on', this.stars > 0);
    this.hud.querySelector('.st').textContent = '★'.repeat(this.stars) + '☆'.repeat(3 - this.stars);
    const cool = this.stars > 0 && this.calm > 2;
    this.hud.classList.toggle('cool', cool);
  }

  // a car comes in on a road some way off, out of the visitor's sight if it can
  ensureGraph() { if (!this.graph && this.env.world) this.graph = roadGraph(this.env.world.data.roads); return this.graph; }

  spawnCar(px, pz) {
    const { world, groundY, waterY } = this.env;
    this.ensureGraph();
    let sx = null, sz = null;
    const G = this.graph;
    for (let t = 0; t < 40 && sx == null; t++) {
      const a = Math.random() * Math.PI * 2, r = 80 + Math.random() * 60;
      let x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      if (G && G.count) { const n = G.nearest(x, z, 40); if (n < 0) continue; x = G.X[n]; z = G.Z[n]; }
      if (Math.hypot(x - px, z - pz) < 60) continue;
      const g = groundY(x, z), w = waterY(x, z);
      if (w != null && w > g - 0.1) continue;
      if (world && (world.buildingAt(x, z) || world.inTube(x, z))) continue;
      if (Math.abs(g - groundY(px, pz)) > 25) continue;
      sx = x; sz = z;
    }
    if (sx == null) return null;
    const root = this.proto.clone(true);
    const body = root.getObjectByName('body'), lightA = root.getObjectByName('lightA'), lightB = root.getObjectByName('lightB'), wheel = root.getObjectByName('wheel');
    const wheels = [];
    if (wheel) {
      wheel.parent.remove(wheel);
      for (const [x, y, z] of this.wheelsAt) { const w = wheel.clone(); w.position.set(x, y, z); if (x < 0) w.scale.x = -1; root.add(w); wheels.push(w); }
    }
    const holder = new THREE.Group(); holder.add(root); this.env.scene.add(holder);
    const car = { holder, root, body, lightA, lightB, wheels, x: sx, z: sz, y: groundY(sx, sz), h: Math.atan2(px - sx, pz - sz), v: 0, steer: 0, path: null, pi: 0, pathT: 0, back: 0, stuckT: 0, mode: 'chase', officer: null, leaveT: 0, pitch: 0, roll: 0 };
    this.cars.push(car);
    return car;
  }

  removeCar(c) {
    this.env.scene.remove(c.holder);
    if (c.officer) this.env.scene.remove(c.officer.root);
  }

  // the officer: a villager in a navy uniform and cap
  makeOfficer() {
    const kit = this.env.kit; if (!kit) return null;
    const v = { g: 'm', age: 32, look: { shirt: '#2b3e63', pants: '#1d2738', cap: '#1d2738' } };
    const fit = outfit(v, '#9c6644').map(([n, c]) => (n === 'shoes' ? [n, '#151515'] : [n, c]));
    const vill = makeVillager(kit, fit);
    const root = new THREE.Group(); root.add(vill.root); this.env.scene.add(root);
    return { root, vill, h: { bones: vill.bones, down: vill.down }, x: 0, z: 0, y: 0, hd: 0, ph: 0, hold: 0, back: false };
  }

  // drive one car: road path when far, straight at the visitor when near; feel for walls and water ahead
  driveCar(c, dt, P) {
    const { groundY, waterY, world } = this.env;
    const dx = P.x - c.x, dz = P.z - c.z, dist = Math.hypot(dx, dz);
    let tx = P.x, tz = P.z, vWant = 20;
    if (c.mode === 'leave') { tx = c.x + Math.sin(c.h) * 50; tz = c.z + Math.cos(c.h) * 50; vWant = 14; }
    else if (dist > 38 && this.graph && this.graph.count) {
      c.pathT -= dt;
      if (!c.path || c.pathT <= 0) { c.pathT = 2; c.path = this.graph.path(this.graph.nearest(c.x, c.z, 40), this.graph.nearest(P.x, P.z, 60)); c.pi = 0; }
      if (c.path) {
        while (c.pi < c.path.length - 1 && Math.hypot(c.path[c.pi][0] - c.x, c.path[c.pi][1] - c.z) < 7) c.pi++;
        [tx, tz] = c.path[Math.min(c.pi, c.path.length - 1)];
      }
    } else { vWant = Math.min(18, Math.max(0, (dist - 5) * 0.9)); }
    if (c.mode === 'stop') vWant = 0;
    const onRoad = world && (world.roadLift(c.x, c.z) > 0 || world.inModel(c.x, c.z, 0));
    vWant = Math.min(vWant, onRoad ? 22 : 11);
    // heading toward the target, with a feel for what is ahead
    let want = Math.atan2(tx - c.x, tz - c.z);
    const look = 3.2 + Math.abs(c.v) * 0.35;
    const bad = (ang) => {
      const x = c.x + Math.sin(ang) * look, z = c.z + Math.cos(ang) * look, g = groundY(x, z, c.y + 1), w = waterY(x, z);
      return g - c.y > 0.6 || (w != null && w - g > 0.35) || (world && world.coast(x, z) < 0);
    };
    if (c.back <= 0 && bad(want)) {
      let found = false;
      for (const off of [0.45, -0.45, 0.9, -0.9, 1.4, -1.4]) if (!bad(want + off)) { want += off; found = true; break; }
      if (!found) vWant = Math.min(vWant, 2);
    }
    let dh = want - c.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    let steer = THREE.MathUtils.clamp(dh * 1.6, -0.6, 0.6);
    let accel;
    if (c.back > 0) { c.back -= dt; steer = -c.backSteer; accel = c.v > -4 ? -5 : 0; }
    else accel = THREE.MathUtils.clamp((vWant - c.v) * 2.5, -10, 6);
    c.steer += (steer - c.steer) * Math.min(1, dt * 5);
    c.v += accel * dt;
    const yawRate = c.v * Math.tan(c.steer) / WB;
    c.h += THREE.MathUtils.clamp(yawRate, -1.6, 1.6) * dt;
    // move, unless a wall is right there
    const nx = c.x + Math.sin(c.h) * c.v * dt, nz = c.z + Math.cos(c.h) * c.v * dt;
    const fx = nx + Math.sin(c.h) * Math.sign(c.v || 1) * 2.4, fz = nz + Math.cos(c.h) * Math.sign(c.v || 1) * 2.4;
    if (groundY(fx, fz, c.y + 1) - c.y > 0.6) { c.v *= -0.2; }
    else { c.x = nx; c.z = nz; }
    // stuck against something: back up and turn the other way
    if (c.mode === 'chase' && vWant > 3 && Math.abs(c.v) < 1) { c.stuckT += dt; if (c.stuckT > 1.6) { c.stuckT = 0; c.back = 1.4; c.backSteer = steer >= 0 ? 0.5 : -0.5; } } else c.stuckT = 0;
    // sit on the ground, tilt with it
    const g0 = groundY(c.x, c.z, c.y + 1);
    c.y += (g0 - c.y) * Math.min(1, dt * 12);
    const sh = Math.sin(c.h), ch = Math.cos(c.h);
    const gF = groundY(c.x + sh * 1.4, c.z + ch * 1.4, c.y + 1), gB = groundY(c.x - sh * 1.4, c.z - ch * 1.4, c.y + 1);
    const gL = groundY(c.x + ch * 0.75, c.z - sh * 0.75, c.y + 1), gR = groundY(c.x - ch * 0.75, c.z + sh * 0.75, c.y + 1);
    c.pitch += (THREE.MathUtils.clamp(-Math.atan2(gF - gB, 2.8), -0.4, 0.4) - c.pitch) * Math.min(1, dt * 8);
    c.roll += (THREE.MathUtils.clamp(Math.atan2(gL - gR, 1.5), -0.3, 0.3) - c.roll) * Math.min(1, dt * 8);
    c.holder.position.set(c.x, c.y, c.z); c.holder.rotation.set(0, c.h, 0);
    c.root.rotation.set(c.pitch, 0, c.roll);
    for (const w of c.wheels) w.rotation.x += c.v * dt / 0.32 * (w.scale.x < 0 ? 1 : 1);
    return dist;
  }

  // the officer runs to the visitor; close and slow for a moment means caught
  stepOfficer(c, o, dt, P) {
    const { groundY } = this.env;
    let tx = P.x, tz = P.z;
    if (o.back) { tx = c.x - Math.cos(c.h) * 1.3; tz = c.z + Math.sin(c.h) * 1.3; }
    const dx = tx - o.x, dz = tz - o.z, d = Math.hypot(dx, dz);
    const sp = o.back ? 3 : 5.4;
    let moving = false;
    if (d > (o.back ? 0.6 : 0.9)) {
      const step = Math.min(d, sp * dt), nx = o.x + dx / d * step, nz = o.z + dz / d * step;
      if (groundY(nx, nz, o.y + 0.6) - o.y < 0.55) { o.x = nx; o.z = nz; }
      else { const sx = o.x - dz / d * step, sz = o.z + dx / d * step; if (groundY(sx, sz, o.y + 0.6) - o.y < 0.55) { o.x = sx; o.z = sz; } }
      o.hd = Math.atan2(dx, dz); moving = true;
    }
    o.y += (groundY(o.x, o.z, o.y + 0.6) - o.y) * Math.min(1, dt * 14);
    o.ph += dt * (moving ? 11 : 2);
    o.root.position.set(o.x, o.y, o.z); o.root.rotation.y = o.hd;
    poseHuman(o.h, { ph: o.ph, sp: moving ? sp : 0, air: false, swim: false, dt });
    if (!moving && !o.back) { o.h.bones.armR.rotation.set(-1.4, 0, -0.6); } // "stop!"
    o.vill.setLod(false);
    return d;
  }

  // the siren, made with the browser's own sound, quieter with distance
  siren(level) {
    if (!this.audio) {
      if (level <= 0 || !window.__audioOk) return;
      const A = window.AudioContext || window.webkitAudioContext; if (!A) return;
      const ctx = new A(), o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.value = 700; g.gain.value = 0; o.connect(g); g.connect(ctx.destination); o.start();
      this.audio = { ctx, o, g };
    }
    const { ctx, o, g } = this.audio, t = ctx.currentTime;
    o.frequency.setTargetAtTime(650 + 450 * (0.5 + 0.5 * Math.sin(t * 3.2)), t, 0.05);
    g.gain.setTargetAtTime(Math.max(0, Math.min(0.06, level * 0.06)), t, 0.1);
  }

  // returns 'arrest' when the visitor is caught, 'ram' when a car hits the bike
  update(dt, P) {
    if (!this.ready) return null;
    let result = null;
    // cars to match the stars: one for one star, two from two
    const want = this.stars === 0 ? 0 : this.stars === 1 ? 1 : 2;
    const active = this.cars.filter((c) => c.mode !== 'leave');
    if (active.length < want && (this.spawnT = (this.spawnT || 0) - dt) <= 0) { this.spawnT = 4; this.spawnCar(P.x, P.z); }
    if (this.stars === 0) for (const c of this.cars) if (c.mode !== 'leave') { c.mode = 'leave'; c.leaveT = 12; if (c.officer) c.officer.back = true; }
    let nearest = 1e9;
    this.flashT += dt;
    const flash = Math.floor(this.flashT * 4) % 2 === 0;
    for (const c of this.cars) {
      const o = c.officer;
      // the officer gets out when the car has stopped near the visitor; back in when the visitor gets away
      const dist = this.driveCar(c, dt, P);
      if (c.mode === 'chase' && dist < 14 && P.speed < 5 && !o) c.mode = 'stop';
      if (c.mode === 'stop' && Math.abs(c.v) < 0.5 && !c.officer && this.env.kit) {
        c.officer = this.makeOfficer();
        if (c.officer) { const oo = c.officer; oo.x = c.x - Math.cos(c.h) * 1.3; oo.z = c.z + Math.sin(c.h) * 1.3; oo.y = c.y; oo.hd = c.h; }
      }
      if (c.mode === 'stop' && !this.env.kit && dist < 4 && P.speed < 2.5) result = 'arrest';
      if (c.officer) {
        const oo = c.officer;
        const od = this.stepOfficer(c, oo, dt, P);
        const pd = Math.hypot(P.x - oo.x, P.z - oo.z);
        if (!oo.back && pd > 32) oo.back = true;
        if (!oo.back && pd < 1.2 && P.speed < 3) { oo.hold += dt; if (oo.hold > 1.0) result = 'arrest'; } else oo.hold = Math.max(0, oo.hold - dt);
        if (oo.back && od < 0.8) { this.env.scene.remove(oo.root); c.officer = null; if (c.mode !== 'leave') c.mode = 'chase'; }
        nearest = Math.min(nearest, pd);
      }
      if (c.mode === 'stop' && dist > 30 && !c.officer) c.mode = 'chase';
      // the car rams the bike, or pushes the visitor aside
      if (dist < 2.6 && c.mode !== 'leave') {
        const rel = Math.abs(c.v - P.speed * Math.cos(P.h - c.h));
        if (P.riding && rel > 6) result = result || 'ram';
        else if (!P.riding) { const k = (2.6 - dist) / Math.max(0.1, dist); P.push(-(c.x - P.x) * k, -(c.z - P.z) * k); }
      }
      if (c.lightA) c.lightA.visible = flash; if (c.lightB) c.lightB.visible = !flash;
      nearest = Math.min(nearest, dist);
      if (c.mode === 'leave') { c.leaveT -= dt; }
    }
    for (const c of this.cars.filter((c) => c.mode === 'leave' && (c.leaveT <= 0 || Math.hypot(c.x - P.x, c.z - P.z) > 160))) this.removeCar(c);
    this.cars = this.cars.filter((c) => !(c.mode === 'leave' && (c.leaveT <= 0 || Math.hypot(c.x - P.x, c.z - P.z) > 160)));
    // keep the cars apart
    for (let i = 0; i < this.cars.length; i++) for (let j = i + 1; j < this.cars.length; j++) {
      const a = this.cars[i], b = this.cars[j], dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d < 4.5 && d > 1e-3) { const p = (4.5 - d) / 2; a.x -= dx / d * p; a.z -= dz / d * p; b.x += dx / d * p; b.z += dz / d * p; }
    }
    // cooling off: far from every car and officer, the stars go one by one
    if (this.stars > 0) {
      if (nearest > 60) { this.calm += dt; if (this.calm > COOL) { this.calm = 0; this.stars--; if (this.stars === 0) this.env.addNews('পুলিশ আপনাকে খোঁজা ছেড়ে দিয়েছে।'); } }
      else this.calm = Math.max(0, this.calm - dt * 2);
      this.setHud();
    }
    this.siren(this.cars.length && this.stars > 0 ? Math.max(0, 1 - nearest / 150) : 0);
    return result;
  }
}
