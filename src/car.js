// The player's car: a simple arcade model that drives on the route,
// climbs onto bridges, scrapes parapets and bounces through potholes.
import * as THREE from 'three';
import { playerCarBody } from './vehicles.js';

// physical data of the player's vehicles: mass (kg), yaw inertia, centre of
// mass to front/rear axle and height (m), tyre cornering stiffness (N/rad),
// engine force and power, brake force, drag (½ρCdA), share of drive at the rear
const PHYS = {
  car: { m: 1250, I: 1900, a: 1.2, b: 1.4, h: 0.55, Cf: 70000, Cr: 80000, F: 6500, power: 80000, brake: 13000, drag: 0.42, rearDrive: 0, lock: 0.6 },
  cng: { m: 520, I: 380, a: 1.15, b: 0.8, h: 0.75, Cf: 14000, Cr: 26000, F: 1900, power: 8000, brake: 4200, drag: 0.85, rearDrive: 1, lock: 0.7 },
};
export { PHYS };

export class Car {
  constructor(scene, color = 0xc62828) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    // same sedan shape as the white cars in traffic, in the player's colour
    this.body.add(playerCarBody(color));
    this.wheels = [];
    const wg = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateZ(Math.PI / 2);
    const wm = new THREE.MeshLambertMaterial({ color: 0x151515 });
    const hg = new THREE.CylinderGeometry(0.2, 0.2, 0.26, 12).rotateZ(Math.PI / 2);
    const hm = new THREE.MeshLambertMaterial({ color: 0xc3c7cb });
    for (const [x, z] of [[0.82, -1.35], [-0.82, -1.35], [0.82, 1.35], [-0.82, 1.35]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.33, z);
      const w = new THREE.Mesh(wg, wm);
      w.castShadow = true;
      w.add(new THREE.Mesh(hg, hm)); // alloy hub
      pivot.add(w);
      this.root.add(pivot);
      this.wheels.push({ pivot, w, front: z < 0 });
    }
    scene.add(this.root);

    this.x = 0; this.z = 0; this.y = 0; this.yaw = 0;
    this.speed = 0; this.steer = 0;
    this.idx = 0; this.s = 0; this.off = 0;
    this.susp = 0; this.suspV = 0; this.roll = 0; this.rollV = 0; this.pitch = 0;
    this.shake = 0;
    this.hitPotholes = new Set();
    this.events = [];
    this.maxSpeed = 36; // m/s ≈ 130 km/h
    this.kind = 'car';
    this.half = 1.45; this.rad = 1.0; // collision circles along the body
  }

  // Swap the player's vehicle: the red car, or a CNG auto-rickshaw (a group
  // with its own wheels, front along -z, standing on y 0).
  setBody(kind, group) {
    this.kind = kind;
    while (this.body.children.length) this.body.remove(this.body.children[0]);
    this.body.add(group);
    const own = kind !== 'car';
    for (const w of this.wheels) w.pivot.visible = !own;
    if (kind === 'cng') { this.maxSpeed = 19; this.half = 0.95; this.rad = 0.8; }
    else { this.maxSpeed = 36; this.half = 1.45; this.rad = 1.0; }
    this.phys = PHYS[kind] || PHYS.car;
  }

  placeAt(route, s, laneOffset) {
    const p = route.sampleAt(s);
    if (!p) return;
    const lx = p.dz, lz = -p.dx;
    this.x = p.x + lx * laneOffset; this.z = p.z + lz * laneOffset;
    this.yaw = Math.atan2(-p.dx, -p.dz);
    this.speed = 0; this.idx = p.i; this.y = p.y;
  }

  update(dt, input, route, potholes) {
    const F = route.fine;
    if (F.length < 2) return;
    // --- steering & throttle
    const steerTarget = input.steer;
    this.steer += (steerTarget - this.steer) * Math.min(1, dt * (input.touch ? 5 : 7));
    const spd = Math.abs(this.speed);
    const maxSteer = 0.6 / (1 + spd / 9);
    let acc = 0;
    if (input.throttle > 0) acc += 7.5 * input.throttle * Math.max(0, 1 - this.speed / this.maxSpeed);
    if (input.brake > 0) {
      if (this.speed > 0.5) acc -= 13 * input.brake;
      else acc -= 4 * input.brake * (this.speed > -7 ? 1 : 0); // reverse
    }
    if (input.handbrake) acc -= Math.sign(this.speed) * 9;
    acc -= 0.0035 * this.speed * Math.abs(this.speed) + 0.35 * Math.sign(this.speed);

    // --- where are we relative to the road
    this.idx = route.nearest(this.x, this.z, this.idx, 40);
    let p = F[this.idx];
    let lx = p.dz, lz = -p.dx;
    let off = (this.x - p.x) * lx + (this.z - p.z) * lz;
    const along = (this.x - p.x) * p.dx + (this.z - p.z) * p.dz;
    this.s = p.s + along;
    this.off = off;
    const hw = p.w / 2;
    const elevated = p.bridge || p.y > 0.2;
    const onFootpath = !elevated && Math.abs(off) > hw - 0.2 && Math.abs(off) < hw + 2.2;
    const offRoad = !elevated && Math.abs(off) >= hw + 2.2;
    if (offRoad) acc -= Math.sign(this.speed) * Math.min(spd, 3 + spd * 0.25);
    if (onFootpath && spd > 3) this.suspV += (Math.random() - 0.5) * 0.4;

    const prevSpeed = this.speed;
    this.speed += acc * dt;
    if (prevSpeed > 0 && this.speed < 0 && input.brake > 0 && prevSpeed > 0.5) this.speed = 0;
    if (Math.abs(this.speed) < 0.05 && input.throttle === 0 && input.brake === 0) this.speed = 0;

    // bicycle model with a grip limit
    let yawRate = (this.speed * Math.tan(this.steer * maxSteer)) / 2.6;
    const maxYaw = 8.5 / Math.max(1, spd);
    yawRate = Math.max(-maxYaw, Math.min(maxYaw, yawRate));
    if (input.handbrake && spd > 5) yawRate *= 1.35;
    this.yaw += yawRate * dt;
    this.x += -Math.sin(this.yaw) * this.speed * dt;
    this.z += -Math.cos(this.yaw) * this.speed * dt;

    // --- keep within the road corridor
    this.idx = route.nearest(this.x, this.z, this.idx, 40);
    p = F[this.idx];
    lx = p.dz; lz = -p.dx;
    off = (this.x - p.x) * lx + (this.z - p.z) * lz;
    const limit = (p.bridge || p.y > 0.2) ? p.w / 2 - 0.95 : p.w / 2 + 2.2 + 4;
    if (Math.abs(off) > limit) {
      const push = Math.abs(off) - limit;
      this.x -= lx * Math.sign(off) * push;
      this.z -= lz * Math.sign(off) * push;
      // turn the nose back along the road and scrape speed
      const roadYaw = Math.atan2(-p.dx, -p.dz) + (this.speed < 0 ? Math.PI : 0);
      let d = roadYaw - this.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) < Math.PI / 2) this.yaw += d * Math.min(1, dt * 4);
      if (spd > 4) { this.speed *= 1 - Math.min(0.5, dt * 2.5); this.shake = Math.max(this.shake, 0.25); this.event('scrape'); }
    }
    // ends of the known road
    const along2 = (this.x - p.x) * p.dx + (this.z - p.z) * p.dz;
    this.s = p.s + along2;
    const endS = route.length - 4;
    if (this.s > endS && this.speed > 0) { this.speed = Math.min(this.speed, Math.max(0, (endS + 4 - this.s) * 2)); this.event('end'); }
    if (this.s < -20 && this.speed < 0) this.speed = 0;

    // height: road (bridge deck) or footpath kerb
    const sp = route.sampleAt(Math.max(0, Math.min(route.length, this.s)));
    let targetY = (p.bridge || p.y > 0.2) ? sp.y : 0;
    if (onFootpath) targetY += 0.18;
    this.y += (targetY - this.y) * Math.min(1, dt * 12);
    this.off = off;

    // --- potholes
    if (potholes && spd > 1.5) this.checkPotholes(potholes, spd);

    // --- suspension spring
    const accel = (this.speed - prevSpeed) / Math.max(dt, 1e-3);
    this.suspV += (-this.susp * 120 - this.suspV * 9) * dt;
    this.susp += this.suspV * dt;
    this.rollV += (-this.roll * 90 - this.rollV * 8 + (-yawRate * spd * 0.004)) * dt;
    this.roll += this.rollV * dt;
    this.pitch += ((accel * 0.004) - this.pitch) * Math.min(1, dt * 6);
    this.shake = Math.max(0, this.shake - dt * 1.5);

    // --- apply to the 3D model
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    this.body.position.y = this.susp;
    this.body.rotation.z = this.roll;
    this.body.rotation.x = this.pitch;
    for (const w of this.wheels) {
      w.w.rotation.x -= (this.speed * dt) / 0.33;
      if (w.front) w.pivot.rotation.y = this.steer * maxSteer;
    }
  }

  // Free driving in the open city, with a real vehicle model: mass and yaw
  // inertia, tyres whose grip saturates (so the car can slide and spin),
  // weight moving between the axles under braking and acceleration, engine
  // power, air drag, slopes, and collisions that push back with impulses.
  updateFree(dt, input, city) {
    const P = this.phys || (this.phys = PHYS[this.kind] || PHYS.car);
    if (this.vx === undefined) { this.vx = 0; this.vz = 0; this.r = 0; this.ax = 0; this.ay = 0; }
    const g = 9.81, m = P.m, L = P.a + P.b;
    let fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    let lx = fz, lz = -fx; // left
    let u = this.vx * fx + this.vz * fz;      // forward speed
    let w = this.vx * lx + this.vz * lz;      // sideways speed (+ left)
    const spd = Math.hypot(u, w);
    // driver inputs: smooth steering, less lock at speed
    this.steer += (input.steer - this.steer) * Math.min(1, dt * (input.touch ? 5 : 7));
    const delta = this.steer * P.lock / (1 + Math.abs(u) / 12);
    // what is under the wheels
    const here = city.support(this.x, this.z, this.y, 0.9);
    this.surface = here ? here.surface : 'ground';
    this.roadName = here ? here.seg.name : '';
    const mu = here ? (here.surface === 'road' ? 1.0 : 0.85) : 0.6;
    const roll0 = here ? 0.013 : 0.05;
    // engine, brakes, reverse
    let drive = 0, brake = 0;
    if (input.throttle > 0) drive = input.throttle * Math.min(P.F, P.power / Math.max(1, Math.abs(u)));
    if (input.brake > 0) {
      if (u > 0.8) brake = input.brake * P.brake;
      else drive = -input.brake * P.F * 0.45 * (u > -6 ? 1 : 0); // reverse gear
    }
    // weight transfer between the axles
    const Fzf = Math.max(0.15 * m * g, m * g * P.b / L - m * this.ax * P.h / L);
    const Fzr = Math.max(0.15 * m * g, m * g * P.a / L + m * this.ax * P.h / L);
    // slope along the car (bridge ramps)
    let slope = 0;
    if (here && (here.seg.ay > 0.05 || here.seg.by > 0.05)) {
      const s = here.seg, sl = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
      slope = ((s.by - s.ay) / sl) * (((s.bx - s.ax) * fx + (s.bz - s.az) * fz) / sl);
    }
    // tyre forces: lateral from slip angles, limited by the friction circle
    const uu = Math.max(Math.abs(u), 2.5);
    const alphaF = Math.atan2(w + P.a * this.r, uu) - delta * Math.sign(u || 1);
    const alphaR = Math.atan2(w - P.b * this.r, uu);
    const sat = (C, al, cap) => -cap * Math.tanh((C * al) / cap);
    const hand = input.handbrake ? 1 : 0;
    const capF = mu * Fzf, capR = mu * Fzr * (hand ? 0.45 : 1);
    let Fxr = drive * P.rearDrive, Fxf = drive * (1 - P.rearDrive);
    const bs = -Math.sign(u) * brake;
    Fxf += bs * 0.65; Fxr += bs * 0.35;
    if (hand) Fxr -= Math.sign(u) * Math.min(capR, 0.6 * m * g);
    Fxf = Math.max(-capF, Math.min(capF, Fxf)); Fxr = Math.max(-capR, Math.min(capR, Fxr));
    let Fyf = sat(P.Cf, alphaF, Math.sqrt(Math.max(0, capF * capF - Fxf * Fxf)) + 1);
    let Fyr = sat(P.Cr, alphaR, Math.sqrt(Math.max(0, capR * capR - Fxr * Fxr)) + 1);
    const drag = P.drag * u * Math.abs(u) + roll0 * m * g * Math.sign(u) * Math.min(1, Math.abs(u));
    const cd = Math.cos(delta), sd = Math.sin(delta);
    const Fx = Fxr + Fxf * cd - Fyf * sd - drag - m * g * slope;
    const Fy = Fyr + Fyf * cd + Fxf * sd;
    const Mz = P.a * (Fyf * cd + Fxf * sd) - P.b * Fyr;
    // dynamic model, blended into a rolling (kinematic) model at walking pace
    let du = Fx / m + w * this.r, dw = Fy / m - u * this.r, dr = Mz / P.I;
    const prevU = u;
    u += du * dt; w += dw * dt; this.r += dr * dt;
    if (prevU > 0 && u < 0 && input.brake > 0) u = 0; // brakes stop, they don't reverse
    if (Math.abs(u) < 0.08 && !input.throttle && !input.brake) u = 0;
    const kin = Math.max(0, Math.min(1, (spd - 1.5) / 3));
    const rKin = (u * Math.tan(delta)) / L;
    this.r = this.r * kin + rKin * (1 - kin);
    w *= kin + (1 - kin) * Math.max(0, 1 - dt * 12);
    this.ax += ((Fx / m) - this.ax) * Math.min(1, dt * 10);
    this.ay += ((u * this.r + dw * kin) - this.ay) * Math.min(1, dt * 10);
    this.yaw += this.r * dt;
    this.vx = fx * u + lx * w; this.vz = fz * u + lz * w;
    const ox = this.x, oz = this.z, oy = this.y;
    this.x += this.vx * dt; this.z += this.vz * dt;
    this.speed = u;
    this.slip = Math.abs(w) > 1.5 && spd > 6;

    // --- collisions with building walls: impulses at the contact points
    fx = -Math.sin(this.yaw); fz = -Math.cos(this.yaw);
    let hitMax = 0;
    for (const k of [-this.half, 0, this.half]) {
      const cx = this.x + fx * k, cz = this.z + fz * k;
      const p = { x: cx, z: cz };
      const pen = city.pushOut(p, this.rad);
      if (pen <= 0.001) continue;
      let nx = p.x - cx, nz = p.z - cz; const nl = Math.hypot(nx, nz) || 1; nx /= nl; nz /= nl;
      this.x += p.x - cx; this.z += p.z - cz;
      const v = this.impulse(fx * k - nx * this.rad, fz * k - nz * this.rad, nx, nz, Infinity, 0.25, 0.5);
      hitMax = Math.max(hitMax, v);
    }
    if (hitMax > 6) { this.shake = Math.max(this.shake, Math.min(1, hitMax / 14)); this.event('crash'); }
    else if (hitMax > 1.5) this.event('scrape');

    // --- height: bridge deck, road, footpath or ground; kerbs give a jolt
    const sup = city.support(this.x, this.z, this.y, 0.9);
    const target = sup ? sup.y : 0;
    if (sup && sup.seg.br && sup.surface === 'road') {
      // bridge parapets are walls too
      const lim = sup.seg.hw - 0.95;
      if (sup.lat > lim && sup.y > 1.2) {
        const nx = (sup.seg.bz - sup.seg.az) / sup.l, nz = -(sup.seg.bx - sup.seg.ax) / sup.l;
        const sg = Math.sign(sup.off), d = sup.lat - lim;
        this.x -= nx * sg * d; this.z -= nz * sg * d;
        const v = this.impulse(nx * sg * 0.9, nz * sg * 0.9, -nx * sg, -nz * sg, Infinity, 0.2, 0.4);
        if (v > 1.5) { this.shake = Math.max(this.shake, 0.25); this.event('scrape'); }
      }
    }
    if (!sup && oy > 1.5) {
      this.vy = (this.vy || 0) - g * dt; // off the edge: falling
      this.y += this.vy * dt;
      if (this.y <= 0) { this.y = 0; this.suspV -= Math.min(4, -this.vy) * 0.8; this.vy = 0; this.shake = 1; this.event('crash'); }
    } else {
      const step = target - this.y;
      if (Math.abs(step) > 0.08 && spd > 1 && !(sup && sup.seg.br)) this.suspV += -Math.sign(step) * Math.min(2.5, spd * 0.12); // kerb bump
      this.vy = 0;
      this.y += step * Math.min(1, dt * 14);
    }
    if (!here && spd > 4) this.suspV += (Math.random() - 0.5) * 0.25;
    if (here && here.surface === 'walk' && spd > 3) this.suspV += (Math.random() - 0.5) * 0.3;
    // --- water: back onto the nearest road
    if (!sup && city.inWater(this.x, this.z)) {
      this.event('splash');
      const n = city.nearestRoad(ox, oz, 400, 2) || city.nearestRoad(ox, oz, 2000, 0);
      if (n) this.placeOnSeg(n.seg, ox, oz);
      else { this.x = ox; this.z = oz; this.stop(); }
    }
    this.s = (this.s || 0) + Math.hypot(this.x - ox, this.z - oz);

    // --- body on its springs: pitch from braking/acceleration, roll from cornering
    this.suspV += (-this.susp * 120 - this.suspV * 9) * dt;
    this.susp += this.suspV * dt;
    this.rollV += (-this.roll * 90 - this.rollV * 8 + (-this.ay * P.h * 0.012)) * dt;
    this.roll += this.rollV * dt;
    this.pitch += ((this.ax * P.h * 0.008) - this.pitch) * Math.min(1, dt * 6);
    this.shake = Math.max(0, this.shake - dt * 1.5);
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
    this.body.position.y = this.susp;
    this.body.rotation.z = this.roll;
    this.body.rotation.x = this.pitch;
    for (const wh of this.wheels) {
      wh.w.rotation.x -= (u * dt) / 0.33;
      if (wh.front) wh.pivot.rotation.y = delta;
    }
  }

  // Impulse at a contact point (rx, rz from the centre) with normal (nx, nz)
  // pointing away from the obstacle. Returns the closing speed. otherMass
  // Infinity for walls; e is bounce, f friction.
  impulse(rx, rz, nx, nz, otherMass, e, f, other) {
    const P = this.phys || PHYS.car;
    const vpx = this.vx + this.r * rz, vpz = this.vz - this.r * rx; // v + ω × r (ω about +y)
    let rvx = vpx, rvz = vpz;
    if (other) { rvx -= other.vx; rvz -= other.vz; }
    const vn = rvx * nx + rvz * nz;
    if (vn >= 0) return 0;
    const rn = rx * nz - rz * nx;
    const invM = 1 / P.m + (otherMass === Infinity ? 0 : 1 / otherMass) + (rn * rn) / P.I;
    const j = (-(1 + e) * vn) / invM;
    // friction along the contact
    const tx = -nz, tz = nx, vt = rvx * tx + rvz * tz;
    const rt = rx * tz - rz * tx;
    const jt = Math.max(-f * j, Math.min(f * j, -vt / (1 / P.m + (rt * rt) / P.I)));
    const Jx = nx * j + tx * jt, Jz = nz * j + tz * jt;
    this.vx += Jx / P.m; this.vz += Jz / P.m;
    this.r += (rx * Jz - rz * Jx) * -1 / P.I;
    if (other && otherMass !== Infinity) { other.vx -= Jx / otherMass; other.vz -= Jz / otherMass; other.r = (other.r || 0) + (Math.random() - 0.5) * j / otherMass * 0.3; }
    const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    this.speed = this.vx * fx + this.vz * fz;
    return -vn;
  }

  stop() { this.vx = 0; this.vz = 0; this.r = 0; this.speed = 0; this.ax = 0; this.ay = 0; }

  // Put the car in the left lane of a road segment, facing along it.
  placeOnSeg(s, nearX, nearZ, prefYaw) {
    const vx = s.bx - s.ax, vz = s.bz - s.az, l = Math.hypot(vx, vz) || 1;
    let t = nearX === undefined ? 0.5 : Math.max(0.05, Math.min(0.95, ((nearX - s.ax) * vx + (nearZ - s.az) * vz) / (l * l)));
    let dx = vx / l, dz = vz / l;
    const py = prefYaw === undefined ? this.yaw : prefYaw;
    if (dx * -Math.sin(py) + dz * -Math.cos(py) < 0) { dx = -dx; dz = -dz; }
    const lane = Math.min(s.hw * 0.5, 2);
    this.x = s.ax + vx * t + dz * lane; this.z = s.az + vz * t - dx * lane;
    this.y = s.ay + (s.by - s.ay) * t;
    this.yaw = Math.atan2(-dx, -dz);
    this.stop(); this.vy = 0; this.steer = 0;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.yaw;
  }

  checkPotholes(list, spd) {
    // list is ordered by s (built chunk by chunk); binary search near s
    let lo = 0, hi = list.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].s < this.s - 3) lo = m + 1; else hi = m; }
    for (let i = lo; i < list.length && list[i].s < this.s + 3; i++) {
      const h = list[i];
      if (Math.abs(h.s - this.s) > h.r + 1.4) continue; // wheelbase
      for (const side of [0.82, -0.82]) {
        if (Math.abs(this.off + side - h.off) < h.r) {
          if (this.hitPotholes.has(h)) continue;
          this.hitPotholes.add(h);
          const k = Math.min(1, spd / 20);
          this.suspV -= 2.5 * h.depth * 10 * k;
          this.rollV += side * 1.8 * h.depth * 10 * k;
          this.shake = Math.max(this.shake, 0.2 + k * 0.5);
          this.speed *= 1 - Math.min(0.12, h.depth * 0.6 * k);
          this.event('pothole');
        }
      }
    }
    if (this.hitPotholes.size > 200) this.hitPotholes.clear();
  }

  event(name) {
    this.events.push(name);
  }

  get kmh() { return Math.round(Math.abs(this.speed) * 3.6); }
}
