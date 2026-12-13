// Dhaka traffic on the route: cycle rickshaws, CNG auto-rickshaws, buses,
// trucks, cars and motorbikes. Bangladesh drives on the LEFT.
import * as THREE from 'three';

const lam = (c, e = 0) => new THREE.MeshLambertMaterial({ color: c, emissive: e });
const M = {
  dark: lam(0x1a1a1a), glass: lam(0x2b3a48), white: lam(0xeeeeee), grey: lam(0x9a9a9a),
  cng: lam(0x1e8a3c), bus1: lam(0xc0392b), bus2: lam(0x1b7f5a), bus3: lam(0x2e5aa8),
  truck: lam(0xe39c1d), truck2: lam(0x2c7d3a), wood: lam(0x7a5530),
  rick: [lam(0xd81b60), lam(0x1e88e5), lam(0xfdd835), lam(0x43a047)], skin: lam(0x8d5a3b),
  car: [lam(0xf2f2f2), lam(0xb0b6bc), lam(0x2a2a2a), lam(0x8e1b1b), lam(0x1d3557)],
};
const geoCache = new Map();
function boxGeo(w, h, l) {
  const k = w + ',' + h + ',' + l;
  if (!geoCache.has(k)) geoCache.set(k, new THREE.BoxGeometry(w, h, l));
  return geoCache.get(k);
}
const wheelGeo = new THREE.CylinderGeometry(1, 1, 1, 10).rotateZ(Math.PI / 2);

function part(g, w, h, l, mat, x, y, z) {
  const m = new THREE.Mesh(boxGeo(w, h, l), mat);
  m.position.set(x, y, z); g.add(m); return m;
}
function wheel(g, r, t, x, y, z) {
  const m = new THREE.Mesh(wheelGeo, M.dark);
  m.scale.set(t, r, r); m.position.set(x, y, z); g.add(m);
}

const TYPES = {
  rickshaw: { L: 2.6, W: 1.1, v: [3.5, 5.5], weight: 3, make(g, r) {
    part(g, 1.0, 0.5, 1.2, M.rick[Math.floor(r * 4)], 0, 0.75, 0.45);
    part(g, 1.05, 0.9, 0.9, M.rick[(Math.floor(r * 4) + 1) % 4], 0, 1.55, 0.6); // hood
    part(g, 0.45, 0.8, 0.35, M.skin, 0, 1.25, -0.75); // rider
    part(g, 0.08, 0.6, 1.0, M.grey, 0, 0.6, -0.7);
    wheel(g, 0.35, 0.06, 0.45, 0.35, 0.55); wheel(g, 0.35, 0.06, -0.45, 0.35, 0.55); wheel(g, 0.35, 0.06, 0, 0.35, -1.15);
  } },
  cng: { L: 2.8, W: 1.4, v: [8, 12], weight: 4, make(g) {
    part(g, 1.35, 0.7, 2.6, M.cng, 0, 0.65, 0);
    part(g, 1.3, 0.75, 1.9, M.cng, 0, 1.35, 0.3);
    part(g, 1.2, 0.5, 0.05, M.glass, 0, 1.35, -0.68);
    part(g, 1.36, 0.05, 1.95, M.dark, 0, 1.74, 0.3);
    wheel(g, 0.25, 0.15, 0.6, 0.25, 0.8); wheel(g, 0.25, 0.15, -0.6, 0.25, 0.8); wheel(g, 0.25, 0.15, 0, 0.25, -1.0);
  } },
  bus: { L: 10.5, W: 2.5, v: [8, 13], weight: 2, make(g, r) {
    const c = [M.bus1, M.bus2, M.bus3][Math.floor(r * 3)];
    part(g, 2.5, 2.4, 10.5, c, 0, 1.75, 0);
    part(g, 2.52, 0.9, 9.6, M.glass, 0, 2.2, 0.2);
    part(g, 2.52, 0.18, 10.4, M.white, 0, 1.35, 0);
    part(g, 2.3, 1.0, 0.05, M.glass, 0, 2.2, -5.26);
    for (const z of [-3.6, 3.3]) { wheel(g, 0.5, 0.3, 1.15, 0.5, z); wheel(g, 0.5, 0.3, -1.15, 0.5, z); }
  } },
  truck: { L: 8.5, W: 2.4, v: [7, 11], weight: 2, make(g, r) {
    const c = r < 0.5 ? M.truck : M.truck2;
    part(g, 2.3, 2.0, 2.2, c, 0, 1.6, -3.0);
    part(g, 2.1, 0.8, 0.05, M.glass, 0, 2.0, -4.11);
    part(g, 2.4, 1.6, 5.8, M.wood, 0, 1.6, 1.2);
    part(g, 2.42, 0.35, 5.82, c, 0, 2.3, 1.2);
    for (const z of [-3.0, 0.8, 3.0]) { wheel(g, 0.5, 0.3, 1.1, 0.5, z); wheel(g, 0.5, 0.3, -1.1, 0.5, z); }
  } },
  car: { L: 4.3, W: 1.75, v: [10, 16], weight: 3, make(g, r) {
    const c = M.car[Math.floor(r * M.car.length)];
    part(g, 1.75, 0.6, 4.3, c, 0, 0.65, 0);
    part(g, 1.55, 0.5, 2.1, M.glass, 0, 1.18, 0.2);
    for (const z of [-1.4, 1.4]) { wheel(g, 0.32, 0.22, 0.8, 0.32, z); wheel(g, 0.32, 0.22, -0.8, 0.32, z); }
  } },
  bike: { L: 2.0, W: 0.7, v: [10, 15], weight: 3, make(g) {
    part(g, 0.3, 0.45, 1.4, M.dark, 0, 0.7, 0);
    part(g, 0.45, 0.7, 0.35, M.skin, 0, 1.3, 0.15);
    part(g, 0.35, 0.3, 0.35, M.dark, 0, 1.8, 0.1);
    wheel(g, 0.3, 0.1, 0, 0.3, -0.7); wheel(g, 0.3, 0.1, 0, 0.3, 0.7);
  } },
};
const TYPE_LIST = Object.entries(TYPES).flatMap(([k, t]) => Array(t.weight).fill(k));

export class Traffic {
  constructor(scene, count) {
    this.scene = scene;
    this.count = count;
    this.list = [];
    this.seed = 1;
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  spawn(route, car, initial) {
    const F = route.fine;
    if (F.length < 10) return;
    const typeName = TYPE_LIST[Math.floor(this.rnd() * TYPE_LIST.length)];
    const T = TYPES[typeName];
    let s;
    for (let tries = 0; tries < 6; tries++) {
      s = car.s + (initial ? -100 + this.rnd() * 450 : (this.rnd() < 0.75 ? 220 + this.rnd() * 150 : -180 - this.rnd() * 60));
      if (s > 5 && s < route.length - 10 && Math.abs(s - car.s) > 40) break;
      s = null;
    }
    if (s == null) return;
    const p = route.sampleAt(s);
    const oneway = p.oneway;
    let dir = 1;
    if (!oneway && this.rnd() < 0.45) dir = -1;
    const hw = p.w / 2;
    let lane;
    if (typeName === 'rickshaw') lane = hw - 0.9;
    else if (typeName === 'bike') lane = hw * (0.3 + this.rnd() * 0.5);
    else lane = oneway ? (this.rnd() < 0.5 ? hw * 0.5 : -hw * 0.3) : hw * 0.5;
    if (dir < 0) lane = -lane; // oncoming traffic keeps to its own left
    const laneFrac = lane / hw;
    const g = new THREE.Group();
    T.make(g, this.rnd());
    g.traverse((o) => { if (o.isMesh) o.castShadow = false; });
    this.scene.add(g);
    const v = T.v[0] + this.rnd() * (T.v[1] - T.v[0]);
    this.list.push({ type: typeName, T, s, laneFrac, dir, v, cruise: v, mesh: g, stopped: 0 });
  }

  update(dt, route, car) {
    if (route.fine.length < 10) return;
    // despawn far ones
    for (let i = this.list.length - 1; i >= 0; i--) {
      const n = this.list[i];
      if (Math.abs(n.s - car.s) > 420 || n.s < 0 || n.s > route.length - 2) {
        this.scene.remove(n.mesh);
        this.list.splice(i, 1);
      }
    }
    let guard = 0;
    while (this.list.length < this.count && guard++ < 3) this.spawn(route, car, this.list.length < this.count / 2 && car.s < 50);

    for (const n of this.list) {
      // follow the vehicle ahead in the same lane, including the player
      let target = n.cruise;
      if (n.stopped > 0) { n.stopped -= dt; target = 0; }
      const myOff = n.laneFrac;
      for (const o of this.list) {
        if (o === n || o.dir !== n.dir) continue;
        const ahead = (o.s - n.s) * n.dir;
        if (ahead > 0 && ahead < 8 + n.T.L && Math.abs(o.laneFrac - myOff) < 0.35) target = Math.min(target, o.v * 0.9);
      }
      const p0 = route.sampleAt(n.s);
      const carFrac = car.off / (p0.w / 2);
      const aheadCar = (car.s - n.s) * n.dir;
      if (aheadCar > 0 && aheadCar < 7 + n.T.L && Math.abs(carFrac - myOff) < 0.45) target = Math.min(target, Math.max(0, car.speed * n.dir));
      n.v += Math.max(-8 * dt, Math.min(3 * dt, target - n.v));
      n.s += n.v * n.dir * dt;
      const p = route.sampleAt(n.s);
      const off = n.laneFrac * p.w / 2;
      const lx = p.dz, lz = -p.dx;
      n.x = p.x + lx * off; n.z = p.z + lz * off;
      n.yaw = Math.atan2(-p.dx, -p.dz) + (n.dir < 0 ? Math.PI : 0);
      n.mesh.position.set(n.x, p.y + 0.05, n.z);
      n.mesh.rotation.y = n.yaw;
      this.collide(n, car);
    }
  }

  collide(n, car) {
    const dx = car.x - n.x, dz = car.z - n.z;
    if (dx * dx + dz * dz > 200) return;
    // NPC local frame: forward f, left l
    const fx = -Math.sin(n.yaw), fz = -Math.cos(n.yaw);
    const lx = -fz, lz = fx;
    const a = dx * fx + dz * fz, b = dx * lx + dz * lz;
    const pa = n.T.L / 2 + 2.0 - Math.abs(a), pb = n.T.W / 2 + 0.9 - Math.abs(b);
    if (pa <= 0 || pb <= 0) return;
    if (pa < pb) { car.x += fx * Math.sign(a) * pa; car.z += fz * Math.sign(a) * pa; }
    else { car.x += lx * Math.sign(b) * pb; car.z += lz * Math.sign(b) * pb; }
    // a real hit stops the other vehicle for a moment; a gentle nudge must not
    // freeze it, or a car resting against its bumper would hold it forever
    const rvx = -Math.sin(car.yaw) * car.speed - fx * n.v, rvz = -Math.cos(car.yaw) * car.speed - fz * n.v;
    const rel = Math.hypot(rvx, rvz);
    if (rel > 2) {
      if (Math.abs(car.speed) > 2) car.event('crash');
      car.speed *= 0.35;
      car.shake = Math.max(car.shake, 0.6);
      n.v = 0; n.stopped = 2.5;
    } else {
      car.speed *= 0.9;
    }
  }
}
