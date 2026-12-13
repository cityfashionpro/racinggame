// The player's car: a simple arcade model that drives on the route,
// climbs onto bridges, scrapes parapets and bounces through potholes.
import * as THREE from 'three';

export class Car {
  constructor(scene, color = 0xc62828) {
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);
    const paint = new THREE.MeshLambertMaterial({ color });
    const dark = new THREE.MeshLambertMaterial({ color: 0x1b1f24 });
    const glass = new THREE.MeshLambertMaterial({ color: 0x2c3e50, emissive: 0x0a1018 });
    const light = new THREE.MeshLambertMaterial({ color: 0xfff6d5, emissive: 0x887755 });
    const tail = new THREE.MeshLambertMaterial({ color: 0xaa1111, emissive: 0x330000 });
    const box = (w, h, l, mat, x, y, z) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), mat);
      m.position.set(x, y, z); m.castShadow = true; this.body.add(m); return m;
    };
    box(1.76, 0.55, 4.1, paint, 0, 0.62, 0);
    box(1.6, 0.5, 2.0, glass, 0, 1.12, 0.25);
    box(1.5, 0.06, 1.9, paint, 0, 1.4, 0.25);
    box(1.8, 0.18, 0.2, dark, 0, 0.42, -2.08);
    box(1.8, 0.18, 0.2, dark, 0, 0.42, 2.08);
    box(0.35, 0.14, 0.05, light, 0.6, 0.72, -2.06);
    box(0.35, 0.14, 0.05, light, -0.6, 0.72, -2.06);
    box(0.35, 0.12, 0.05, tail, 0.62, 0.74, 2.06);
    box(0.35, 0.12, 0.05, tail, -0.62, 0.74, 2.06);
    // registration plate (Dhaka Metro style, plain)
    box(0.5, 0.14, 0.03, new THREE.MeshLambertMaterial({ color: 0xffffff }), 0, 0.5, 2.19);
    this.wheels = [];
    const wg = new THREE.CylinderGeometry(0.33, 0.33, 0.24, 14).rotateZ(Math.PI / 2);
    const wm = new THREE.MeshLambertMaterial({ color: 0x151515 });
    for (const [x, z] of [[0.82, -1.35], [-0.82, -1.35], [0.82, 1.35], [-0.82, 1.35]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.33, z);
      const w = new THREE.Mesh(wg, wm);
      w.castShadow = true;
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
