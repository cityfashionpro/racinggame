// People on foot: they walk along the footpaths (and along the kerb on the
// bridge, which has no footpath), stop to chat, and step aside when a car
// comes too close. One instanced mesh per kind of person keeps it cheap.
import * as THREE from 'three';
import { vehicleGeometry, vehicleMaterials, VARIANTS } from './vehicles.js';

export class Pedestrians {
  constructor(scene, count) {
    this.count = count;
    this.list = [];
    this.seed = 7;
    const M = vehicleMaterials();
    this.meshes = [];
    for (let v = 0; v < VARIANTS.walker; v++) {
      const im = new THREE.InstancedMesh(vehicleGeometry('walker', v).solid, M.solid, count);
      im.count = 0;
      im.frustumCulled = false;
      scene.add(im);
      this.meshes.push(im);
    }
    this.m4 = new THREE.Matrix4(); this.q = new THREE.Quaternion(); this.e = new THREE.Euler();
    this.one = new THREE.Vector3(1, 1, 1); this.v = new THREE.Vector3();
  }
  rnd() { this.seed = (this.seed * 16807) % 2147483647; return this.seed / 2147483647; }

  spawn(route, car, initial) {
    let s = car.s + (initial ? -40 + Math.pow(this.rnd(), 1.4) * 230 : (this.rnd() < 0.8 ? 160 + this.rnd() * 70 : -40 - this.rnd() * 20));
    if (s < 1 || s > route.length - 2) return;
    // Babubazar end of the bridge is crowded
    const stand = this.rnd() < 0.3;
    this.list.push({
      s, side: this.rnd() < 0.5 ? 1 : -1, edge: this.rnd(), dir: this.rnd() < 0.5 ? 1 : -1,
      v: stand ? 0 : 1.0 + this.rnd() * 0.6, look: this.rnd() * 6.28, variant: Math.floor(this.rnd() * VARIANTS.walker),
      phase: this.rnd() * 6.28, step: 0,
    });
  }

  update(dt, route, car) {
    if (route.fine.length < 10) return;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const w = this.list[i];
      if (Math.abs(w.s - car.s) > 260 || w.s < 0 || w.s > route.length - 1) this.list.splice(i, 1);
    }
    // more people near the start, around the Babubazar foot of the bridge
    const want = car.s < 400 ? Math.round(this.count * 1.5) : this.count;
    let guard = 0;
    while (this.list.length < Math.min(want, this.count * 1.5) && guard++ < 4) this.spawn(route, car, this.list.length < want * 0.4);
    const counts = new Array(this.meshes.length).fill(0);
    const cap = this.meshes[0].instanceMatrix.count;
    for (const w of this.list) {
      w.s += w.v * w.dir * dt;
      w.phase += w.v * dt * 7;
      const p = route.sampleAt(w.s);
      if (!p) continue;
      const fi = route.fine[p.i];
      const bridge = fi.bridge || fi.y > 0.2;
      const hw = p.w / 2;
      const lx = p.dz * w.side, lz = -p.dx * w.side;
      let off = bridge ? hw - 0.42 - w.edge * 0.3 : hw + 0.5 + w.edge * 1.4;
      let y = p.y + (bridge ? 0.05 : 0.23);
      // a car coming close: step up onto the kerb (bridge) or back from the road
      const cx = car.x - (p.x + lx * off), cz = car.z - (p.z + lz * off);
      const near = cx * cx + cz * cz < 16;
      w.step += ((near ? 1 : 0) - w.step) * Math.min(1, dt * 6);
      if (bridge) { off += w.step * 0.6; y += w.step * 0.55; } else off += w.step * 0.8;
      const x = p.x + lx * off, z = p.z + lz * off;
      const walking = w.v > 0 && !near;
      const yaw = walking ? Math.atan2(-p.dx, -p.dz) + (w.dir < 0 ? Math.PI : 0) : w.look;
      const bob = walking ? Math.abs(Math.sin(w.phase)) * 0.035 : 0;
      const im = this.meshes[w.variant], k = counts[w.variant];
      if (k >= cap) continue;
      this.e.set(0, yaw, walking ? Math.sin(w.phase) * 0.03 : 0);
      this.q.setFromEuler(this.e);
      this.v.set(x, y + bob, z);
      this.m4.compose(this.v, this.q, this.one);
      im.setMatrixAt(k, this.m4);
      counts[w.variant] = k + 1;
    }
    this.meshes.forEach((im, i) => { im.count = counts[i]; im.instanceMatrix.needsUpdate = true; });
  }
}
