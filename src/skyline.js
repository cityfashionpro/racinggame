// Distant city: low blocks beyond the detailed buildings that fade into the
// haze, so the horizon looks like dense Dhaka/Keraniganj rather than empty
// ground. Positions come from a fixed grid, so they stay put as you drive.
import * as THREE from 'three';

function hash(i, j, k) {
  let h = (i * 374761393 + j * 668265263 + k * 2246822519) >>> 0;
  h = ((h ^ (h >>> 13)) * 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

export class Skyline {
  constructor(scene, quality, world) {
    this.world = world;
    this.cell = 55;
    this.inner = quality.buildingRadius + 60;
    this.outer = quality.fogFar * 0.92;
    const max = 2600;
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    this.mesh = new THREE.InstancedMesh(geo, mat, max);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.max = max;
    scene.add(this.mesh);
    this.at = null;
    this.cache = new Map();
    this.colors = [0xd8d0c0, 0xcfc6b2, 0xe2dccd, 0xbfb6a4, 0xc9c0ae, 0xb8a58c].map((c) => new THREE.Color(c));
  }

  update(x, z) {
    if (this.at && Math.hypot(this.at.x - x, this.at.z - z) < 45) return;
    if (!this.world.routeGrid) return;
    this.at = { x, z };
    const m4 = new THREE.Matrix4();
    const c = this.cell, R = this.outer, r0 = this.inner;
    const i0 = Math.floor((x - R) / c), i1 = Math.floor((x + R) / c);
    const j0 = Math.floor((z - R) / c), j1 = Math.floor((z + R) / c);
    let n = 0;
    for (let i = i0; i <= i1 && n < this.max; i++) {
      for (let j = j0; j <= j1 && n < this.max; j++) {
        const cx = (i + 0.5) * c, cz = (j + 0.5) * c;
        const d = Math.hypot(cx - x, cz - z);
        if (d < r0 || d > R) continue;
        if (hash(i, j, 1) < 0.25) continue; // open fields, ponds, gaps
        // each cell is checked once: not on the road, not in the river
        const key = i + ',' + j;
        let ok = this.cache.get(key);
        if (ok === undefined) {
          ok = !(this.world.distToRoute(cx, cz, 60).d < 60) && !this.world.inWater(cx, cz);
          if (this.cache.size > 30000) this.cache.clear();
          this.cache.set(key, ok);
        }
        if (!ok) continue;
        const k = 1 + Math.floor(hash(i, j, 2) * 2);
        for (let q = 0; q < k && n < this.max; q++) {
          const w = 12 + hash(i, j, 3 + q) * 18, dpt = 10 + hash(i, j, 5 + q) * 18;
          const h = 6 + Math.pow(hash(i, j, 7 + q), 2) * 34;
          const ox = (hash(i, j, 9 + q) - 0.5) * (c - w), oz = (hash(i, j, 11 + q) - 0.5) * (c - dpt);
          m4.makeRotationY(hash(i, j, 13) * 0.6 - 0.3);
          m4.scale(new THREE.Vector3(w, h, dpt));
          m4.setPosition(cx + ox, 0, cz + oz);
          this.mesh.setMatrixAt(n, m4);
          this.mesh.setColorAt(n, this.colors[Math.floor(hash(i, j, 15 + q) * this.colors.length)]);
          n++;
        }
      }
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
}
