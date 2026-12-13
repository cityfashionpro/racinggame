// Dhaka traffic on the route: cycle rickshaws, CNG auto-rickshaws, buses,
// trucks, cars and motorbikes. Bangladesh drives on the LEFT.
import * as THREE from 'three';

import { makeVehicle } from './vehicles.js';
import { coachReady, makeCoach, COACH_LENGTH } from './coach.js';

// size (L, W in metres) and speed range (m/s) drive the traffic logic; the
// look comes from vehicles.js
const TYPES = {
  rickshaw: { L: 2.6, W: 1.1, v: [3.5, 5.5], weight: 3 },
  cng: { L: 2.8, W: 1.4, v: [8, 12], weight: 4 },
  bus: { L: 10.5, W: 2.5, v: [8, 13], weight: 2 },
  // long-distance coach (an optimised Scania model); falls back to a bus
  coach: { L: COACH_LENGTH, W: 2.55, v: [11, 16], weight: 2 },
  truck: { L: 8.5, W: 2.4, v: [7, 11], weight: 2 },
  car: { L: 4.3, W: 1.75, v: [10, 16], weight: 3 },
  bike: { L: 2.0, W: 0.7, v: [10, 15], weight: 3 },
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
    // Babubazar and the bridge are packed with rickshaws and CNGs
    const dense = car.s < 1200;
    let typeName = TYPE_LIST[Math.floor(this.rnd() * TYPE_LIST.length)];
    if (dense && this.rnd() < 0.35) typeName = this.rnd() < 0.55 ? 'rickshaw' : 'cng';
    // coaches run the highway, not the packed old-town streets, two at a time
    if (typeName === 'coach' && (!coachReady() || dense || this.list.filter((n) => n.type === 'coach').length >= 2)) typeName = 'bus';
    const T = TYPES[typeName];
    let s;
    for (let tries = 0; tries < 6; tries++) {
      // at the start, fill the road close around the player (more of it near)
      const r = this.rnd();
      s = car.s + (initial ? (r < 0.2 ? -70 + r * 250 : 18 + Math.pow(this.rnd(), 1.6) * 300) : (r < 0.75 ? (dense ? 160 : 220) + this.rnd() * 150 : -180 - this.rnd() * 60));
      if (s > 5 && s < route.length - 10 && Math.abs(s - car.s) > (initial ? 16 : 40)) break;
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
    const g = typeName === 'coach' ? makeCoach() : makeVehicle(typeName, this.rnd());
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
    const want = car.s < 1200 ? Math.round(this.count * 1.6) : this.count;
    while (this.list.length < want && guard++ < 3) this.spawn(route, car, this.list.length < want / 3);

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
      if (aheadCar > 0 && aheadCar < 7 + n.T.L && Math.abs(carFrac - myOff) < 0.45) {
        target = Math.min(target, Math.max(0, car.speed * n.dir));
        // stuck behind a slow player: pull out and go round, as everyone does in Dhaka
        n.blocked = (n.blocked || 0) + dt;
        if (n.blocked > 1.2 && n.laneTo == null) n.laneTo = Math.max(-0.85, Math.min(0.85, carFrac + (carFrac > 0 ? -0.6 : 0.6)));
      } else n.blocked = 0;
      if (n.laneTo != null) {
        n.laneFrac += Math.max(-dt * 0.5, Math.min(dt * 0.5, n.laneTo - n.laneFrac));
        if (Math.abs(n.laneTo - n.laneFrac) < 0.01) n.laneTo = null;
      }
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
