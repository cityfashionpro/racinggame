// দর্শনার্থীর মোটরবাইক: শুরুর জায়গার পাশে টিনের গ্যারেজে রাখা থাকে, চড়ে রাস্তায় চালানো যায়।
// চালানোর নিয়ম সাদা-সিধে কিন্তু বাস্তবের মতো: ওজন আর ইঞ্জিনের টান, রাস্তা আর কাঁচা মাটিতে আলাদা গ্রিপ,
// বৃষ্টিতে পিছলে যাওয়া, বাঁকে কাত হওয়া, ব্রেক, লাফিয়ে পড়া, দেয়াল-গাছে বা পানিতে পড়ে দুর্ঘটনা।
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/meshopt_decoder.module.js';

const G = 9.81;
// the garage: an open-front tin shed, 3.6 m wide and 4.6 m deep, door toward the visitor's start
const GW = 3.6, GD = 4.6, GH = 2.5;

// a strip of corrugated tin, drawn once
function tinTexture(base, line) {
  const c = document.createElement('canvas'); c.width = 64; c.height = 8;
  const g = c.getContext('2d'); g.fillStyle = base; g.fillRect(0, 0, 64, 8);
  for (let i = 0; i < 64; i += 8) { g.fillStyle = line; g.fillRect(i, 0, 3, 8); g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(i + 4, 0, 2, 8); }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t;
}

export class Ride {
  // env: { scene, world, groundY(x,z,y), waterY(x,z), raining(), people, solid(x,z) -> tree radius hit, colliders }
  constructor(env) {
    this.env = env;
    this.ready = false;
    this.riding = false;
    this.root = new THREE.Group(); // position + heading
    this.tilt = new THREE.Group(); // pitch on slopes
    this.lean = new THREE.Group(); // roll in turns
    this.root.add(this.tilt); this.tilt.add(this.lean);
    this.x = 0; this.z = 0; this.y = 0; this.h = 0; this.v = 0; this.vy = 0;
    this.steer = 0; this.roll = 0; this.pitch = 0; this.air = false;
    this.slide = 0; this.over = 0; this.fallen = 0; this.fallSide = 1;
    this.L = 1.45; this.wr = 0.3;
    this.events = [];
  }

  async load(url) {
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
    const m = gltf.scene.getObjectByName('bike') || gltf.scene;
    const ex = m.userData || {};
    this.axis = new THREE.Vector3().fromArray(ex.steerAxis || [0, 0.914, -0.407]).normalize();
    this.L = ex.wheelbase || 1.45; this.wr = ex.wheelR || 0.3;
    this.steerNode = m.getObjectByName('steer'); this.wheelF = m.getObjectByName('wheelF'); this.wheelR = m.getObjectByName('wheelR');
    m.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; const mt = o.material; if (mt) { mt.vertexColors = true; mt.envMapIntensity = 0.7; } } });
    this.model = m; this.lean.add(m);
    this.ready = true;
  }

  // a flat dry spot near the start, off the road, with no house on it; the shed's open side faces the start
  placeGarage(sx, sz) {
    const { world, groundY } = this.env;
    let best = null;
    for (let r = 7; r <= 26 && !best; r += 1.5) {
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2 + r * 0.37, x = sx + Math.cos(a) * r, z = sz + Math.sin(a) * r;
        const rot = Math.atan2(sx - x, sz - z); // local +z (the open side) toward the start
        const cs = Math.cos(rot), sn = Math.sin(rot);
        let lo = 1e9, hi = -1e9, ok = true;
        for (let i = -1; i <= 1 && ok; i++) for (let j = -1; j <= 1 && ok; j++) {
          const lx = i * (GW / 2 + 0.6), lz = j * (GD / 2 + 0.6);
          const px = x + lx * cs + lz * sn, pz = z - lx * sn + lz * cs;
          if (world) {
            if (world.buildingAt(px, pz) || world.roadLift(px, pz) > 0 || world.inModel(px, pz, 2)) ok = false;
            if (world.inTube(px, pz)) ok = false;
          }
          const w = this.env.waterY(px, pz), g = groundY(px, pz);
          if (w != null && w > g - 0.05) ok = false;
          if (this.env.treeAt && this.env.treeAt(px, pz, 0.8)) ok = false;
          lo = Math.min(lo, g); hi = Math.max(hi, g);
        }
        if (!ok || hi - lo > 0.45) continue;
        best = { x, z, rot, y: lo };
        break;
      }
    }
    if (!best) { const rot = 0; best = { x: sx + 6, z: sz, rot, y: groundY(sx + 6, sz) }; }
    this.garage = best;
    this.buildGarage(best);
    this.park();
    return best;
  }

  buildGarage(g) {
    const grp = new THREE.Group(); grp.position.set(g.x, g.y, g.z); grp.rotation.y = g.rot;
    const tinW = tinTexture('#8f9ea6', '#6f7d85'), tinR = tinTexture('#9a6a48', '#7a4f33');
    const wall = new THREE.MeshLambertMaterial({ map: tinW, side: THREE.DoubleSide });
    const roofM = new THREE.MeshLambertMaterial({ map: tinR, side: THREE.DoubleSide });
    const wood = new THREE.MeshLambertMaterial({ color: '#6b4a2f' });
    const floor = new THREE.MeshLambertMaterial({ color: '#9c9890' });
    const box = (w, h, d, mat, x, y, z, rep) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      if (rep) { const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * rep[0], uv.getY(i) * rep[1]); }
      const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; grp.add(m); return m;
    };
    // concrete floor, a little proud of the ground so the slope under it never shows through
    box(GW + 0.4, 0.3, GD + 0.4, floor, 0, -0.1, 0);
    // back and side walls of tin on wooden posts
    box(GW, GH, 0.05, wall, 0, GH / 2, -GD / 2, [GW * 1.6, 1]);
    box(0.05, GH, GD, wall, -GW / 2, GH / 2, 0, [GD * 1.6, 1]);
    box(0.05, GH, GD, wall, GW / 2, GH / 2, 0, [GD * 1.6, 1]);
    for (const [x, z] of [[-GW / 2, -GD / 2], [GW / 2, -GD / 2], [-GW / 2, GD / 2], [GW / 2, GD / 2]]) box(0.1, GH + 0.25, 0.1, wood, x, (GH + 0.25) / 2, z);
    box(GW + 0.1, 0.1, 0.1, wood, 0, GH + 0.2, GD / 2);
    // a roof sloping to the back
    const roof = box(GW + 0.7, 0.04, GD + 0.8, roofM, 0, GH + 0.32, 0.1, [1, (GD + 0.8) * 1.6]);
    roof.rotation.x = -0.09; roof.material.map.rotation = Math.PI / 2;
    this.env.scene.add(grp);
    this.garageMesh = grp;
    // the walls are solid for the visitor, the bike and the police
    const cs = Math.cos(g.rot), sn = Math.sin(g.rot);
    const at = (lx, lz) => [g.x + lx * cs + lz * sn, g.z - lx * sn + lz * cs];
    const W = this.env.colliders;
    if (W) {
      const [bx, bz] = at(0, -GD / 2); W.push({ type: 'box', x: bx, z: bz, hw: GW / 2 + 0.05, hd: 0.08, rot: g.rot, garage: true });
      const [lx, lz] = at(-GW / 2, 0); W.push({ type: 'box', x: lx, z: lz, hw: 0.08, hd: GD / 2, rot: g.rot, garage: true });
      const [rx, rz] = at(GW / 2, 0); W.push({ type: 'box', x: rx, z: rz, hw: 0.08, hd: GD / 2, rot: g.rot, garage: true });
    }
    // where the visitor stands to get on: just in front of the shed
    this.front = at(0, GD / 2 + 1.2);
    this.floorY = g.y + 0.05;
  }

  // back in the shed, nose out
  park() {
    const g = this.garage; if (!g) return;
    const cs = Math.cos(g.rot), sn = Math.sin(g.rot);
    this.x = g.x + -0.3 * sn; this.z = g.z + -0.3 * cs; this.y = g.y + 0.05; this.h = g.rot;
    this.v = 0; this.vy = 0; this.steer = 0; this.roll = -0.12; this.pitch = 0; this.fallen = 0; this.air = false;
    this.root.visible = true;
    this.pose(0);
  }

  attach(scene) { scene.add(this.root); }

  near(px, pz) { return Math.hypot(px - this.x, pz - this.z); }

  // which kind of ground is under a wheel
  surface(x, z) {
    const w = this.env.world;
    if (w && (w.roadLift(x, z) > 0 || w.inModel(x, z, 0))) return 'road';
    return 'dirt';
  }

  // collision: a step up (a wall, a house), a tree trunk, the garage walls; returns null or how hard
  blocked(x, z, y) {
    const g = this.env.groundY(x, z, y + 0.7);
    if (g - y > 0.42) return 'wall';
    if (this.env.treeAt && this.env.treeAt(x, z, 0.35)) return 'tree';
    for (const c of this.env.colliders || []) {
      if (c.type !== 'box') continue;
      const cs = Math.cos(c.rot), sn = Math.sin(c.rot), dx = x - c.x, dz = z - c.z;
      const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      if (Math.abs(lx) < c.hw + 0.25 && Math.abs(lz) < c.hd + 0.25) return 'wall';
    }
    return null;
  }

  // input: { throttle 0..1, brake 0..1, steer -1..1 (right +) }
  step(dt, input) {
    if (!this.ready) return;
    const ev = this.events;
    if (this.fallen > 0) {
      // lying on its side, sliding to a stop
      this.fallen += dt;
      const dec = 7 * dt; this.v = Math.abs(this.v) <= dec ? 0 : this.v - Math.sign(this.v) * dec;
      this.roll += (this.fallSide * 1.35 - this.roll) * Math.min(1, dt * 8);
      this.move(dt, true);
      this.pose(dt);
      return;
    }
    const surf = this.surface(this.x, this.z);
    const rain = this.env.raining ? this.env.raining() : 0;
    const mu = (surf === 'road' ? 1.0 : 0.62) * (1 - rain * 0.35);
    const vmax = surf === 'road' ? 28 : 14;
    // steering: smooth, and less lock at speed (as a rider counter-steers less)
    this.steer += ((input.steer || 0) - this.steer) * Math.min(1, dt * (input.touch ? 5 : 7));
    const sp = Math.abs(this.v);
    // full lock asks a little more than the tyres can give, so a hard turn drifts wide instead of falling
    this.lock = Math.min(0.62 / (1 + sp / 7), Math.atan(1.2 * mu * G * this.L / Math.max(1, sp * sp)));
    const delta = this.steer * this.lock;
    // engine with a power limit, brakes, a slow reverse when stopped
    let a = 0;
    if (!this.air) {
      if (input.throttle > 0) a += input.throttle * (this.v < vmax ? Math.min(7.5, 95 / Math.max(4, this.v)) : -2);
      if (input.brake > 0) {
        if (this.v > 0.6) a -= 10.5 * input.brake * Math.min(1, mu + 0.1);
        else a -= 2.5 * input.brake * (this.v > -3 ? 1 : 0);
      }
      if (input.throttle > 0 && this.v < -0.3) a += 6;
      // rolling resistance and air
      a -= Math.sign(this.v) * (0.35 + 0.0017 * this.v * this.v + (surf === 'road' ? 0 : 0.8));
    }
    const pv = this.v;
    this.v += a * dt;
    if (pv > 0 && this.v < 0 && input.brake > 0 && pv > 0.6) this.v = 0;
    if (Math.abs(this.v) < 0.05 && !input.throttle && !input.brake) this.v = 0;
    // turning: the bicycle model; the tyres give at most mu*g sideways
    let yawRate = -this.v * Math.tan(delta) / this.L;
    const lat = Math.abs(this.v * yawRate), limit = mu * G;
    if (lat > limit && sp > 2) {
      yawRate *= limit / lat; this.slide = Math.min(1, this.slide + dt * 2);
      this.v -= Math.sign(this.v) * this.slide * 2.5 * dt;
      this.over += (lat / limit > 1.45 ? dt : -dt * 0.5);
      if (this.over > 0.5 && sp > 9) { this.crash('slide'); return; }
    } else { this.slide = Math.max(0, this.slide - dt * 3); this.over = Math.max(0, this.over - dt); }
    // hard braking on loose ground or in the rain while leaned over: the front tucks
    if (input.brake > 0.8 && Math.abs(this.roll) > 0.55 && mu < 0.8 && sp > 10) { this.crash('slide'); return; }
    if (!this.air) this.h += yawRate * dt;
    // lean into the turn: tan(lean) = v²κ/g
    const target = THREE.MathUtils.clamp(-Math.atan(this.v * yawRate / G), -0.85, 0.85);
    this.roll += (target - this.roll) * Math.min(1, dt * (sp > 1 ? 6 : 3));
    if (sp < 0.4) this.roll += ((input.throttle ? 0 : 0.08) - this.roll) * Math.min(1, dt * 3);
    this.move(dt, false);
    this.pose(dt);
    // water: a wheel-deep river stops the bike; deeper and the rider goes in
    const wy = this.env.waterY(this.x, this.z), gy = this.env.groundY(this.x, this.z, this.y + 0.5);
    if (wy != null && wy - gy > 0.55 && !this.air) { this.crash('water'); return; }
    if (wy != null && wy - gy > 0.25) this.v *= Math.pow(0.25, dt);
    void ev;
  }

  // move along the heading, follow the ground, hit things
  move(dt, sliding) {
    const fx = Math.sin(this.h), fz = Math.cos(this.h);
    const nx = this.x + fx * this.v * dt, nz = this.z + fz * this.v * dt;
    // the front wheel (or the back one in reverse) runs into things first
    const ahead = this.v >= 0 ? 0.95 : -0.95;
    const hit = Math.abs(this.v) > 0.05 ? this.blocked(nx + fx * ahead, nz + fz * ahead, this.y) : null;
    if (hit) {
      const sp = Math.abs(this.v);
      if (!sliding && sp > 8) { this.crash(hit); return; }
      this.v = -this.v * 0.15;
      if (sp > 3) this.events.push({ type: 'bump', sp });
    } else {
      const w = this.env.world, B = this.env.bounds;
      if (w && w.coast(nx, nz) < -40) { this.v = 0; }
      else if (B && (nx < B.x0 + 3 || nx > B.x1 - 3 || nz < B.z0 + 3 || nz > B.z1 - 3)) { this.v = 0; }
      else { this.x = nx; this.z = nz; }
    }
    // ground: wheels on it, or a jump off a bank
    const gy = this.env.groundY(this.x, this.z, this.y + 0.6);
    if (this.air) {
      this.vy -= 21 * dt; this.y += this.vy * dt;
      if (this.y <= gy) {
        const hard = this.vy < -10;
        this.y = gy; this.air = false;
        if (hard && !sliding) { this.vy = 0; this.crash('land'); return; }
        if (this.vy < -4) this.events.push({ type: 'land', vy: this.vy });
        this.vy = 0;
      }
    } else if (gy < this.y - 0.35 && Math.abs(this.v) > 6) {
      // the ground drops away: fly, keeping the slope's upward speed
      this.air = true; this.vy = Math.max(0, this.vyGround || 0);
    } else {
      const vyg = (gy - this.y) / Math.max(dt, 1e-3);
      this.vyGround = THREE.MathUtils.clamp(vyg, -6, 8);
      this.y += (gy - this.y) * Math.min(1, dt * 18);
    }
    // pitch from the two wheels' ground
    if (!this.air) {
      const gF = this.env.groundY(this.x + fx * this.L / 2, this.z + fz * this.L / 2, this.y + 0.6);
      const gR = this.env.groundY(this.x - fx * this.L / 2, this.z - fz * this.L / 2, this.y + 0.6);
      const p = THREE.MathUtils.clamp(-Math.atan2(gF - gR, this.L), -0.5, 0.5);
      this.pitch += (p - this.pitch) * Math.min(1, dt * 10);
    } else this.pitch += (0.05 - this.pitch) * Math.min(1, dt * 2);
  }

  crash(why) {
    if (this.fallen > 0) return;
    this.fallen = 0.001; this.fallSide = this.roll >= 0 ? 1 : -1;
    if (why === 'wall' || why === 'tree') this.v *= -0.1;
    this.events.push({ type: 'crash', why, sp: Math.abs(this.v) });
  }

  // put the bike back on its wheels where it lies
  pickUp() { this.fallen = 0; this.roll = 0; this.v = 0; this.over = 0; this.slide = 0; this.air = false; }

  pose(dt) {
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = this.h;
    this.tilt.rotation.x = this.pitch;
    this.lean.rotation.z = this.roll;
    if (this.steerNode) this.steerNode.quaternion.setFromAxisAngle(this.axis, this.barAngle());
    const spin = (this.fallen > 0 ? 0 : this.v) * dt / this.wr;
    if (this.wheelF) this.wheelF.rotation.x += spin;
    if (this.wheelR) this.wheelR.rotation.x += spin;
  }

  // the handlebar turn for the rider's arms (radians, + = bars turned left)
  barAngle() { return -this.steer * (this.lock ?? 0.62); }
}
