// মাটির উচ্চতা-জাল (heightfield) আর হাঁটার পথ খোঁজা (A*)।
// The packer bakes the user's 3D village into a height grid: ground.bin (top surface, cm)
// and water.bin (water surface, cm, -32768 = none). Villagers and the visitor walk on it.

export class Field {
  constructor(meta, ground, water) {
    this.minX = meta.minX; this.minZ = meta.minZ; this.cell = meta.cell; this.nx = meta.nx; this.nz = meta.nz;
    this.g = ground; this.w = water;
    this.walk = new Uint8Array(this.nx * this.nz);
    this.hasWater = !!water && water.some((v) => v !== -32768);
    this.buildWalkable();
    this.buildComponents();
  }
  idx(i, j) { return j * this.nx + i; }
  gh(i, j) { i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i; j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j; return this.g[j * this.nx + i] / 100; }
  wh(i, j) { if (!this.w) return null; i = i < 0 ? 0 : i >= this.nx ? this.nx - 1 : i; j = j < 0 ? 0 : j >= this.nz ? this.nz - 1 : j; const v = this.w[j * this.nx + i]; return v === -32768 ? null : v / 100; }
  h(x, z) {
    const fx = (x - this.minX) / this.cell - 0.5, fz = (z - this.minZ) / this.cell - 0.5;
    const i = Math.floor(fx), j = Math.floor(fz), tx = fx - i, tz = fz - j;
    const a = this.gh(i, j), b = this.gh(i + 1, j), c = this.gh(i, j + 1), d = this.gh(i + 1, j + 1);
    // near a wall, take the nearest sample so the cliff stays sharp
    const mx = Math.max(a, b, c, d), mn = Math.min(a, b, c, d);
    if (mx - mn > 0.6) return this.gh(Math.round(fx), Math.round(fz));
    return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
  }
  // camera floor: ignores holes outside the model
  camFloor(x, z) { const h = this.h(x, z); return h > 300 ? -1e9 : h; }
  water(x, z) { return this.wh(Math.round((x - this.minX) / this.cell - 0.5), Math.round((z - this.minZ) / this.cell - 0.5)); }
  cellOf(x, z) { return [Math.round((x - this.minX) / this.cell - 0.5), Math.round((z - this.minZ) / this.cell - 0.5)]; }
  center(i, j) { return [this.minX + (i + 0.5) * this.cell, this.minZ + (j + 0.5) * this.cell]; }
  buildWalkable() {
    const { nx, nz } = this, step = 0.45 * this.cell;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const h = this.gh(i, j), w = this.wh(i, j);
      let ok = h < 300 && !(w != null && w - h > 0.45);
      if (ok) for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { if (Math.abs(this.gh(i + di, j + dj) - h) > step) { ok = false; break; } }
      this.walk[j * nx + i] = ok ? 1 : 0;
    }
  }
  // label connected walkable areas; villagers keep to the biggest one, so every trip can be walked
  buildComponents() {
    const { nx, nz } = this, comp = new Int32Array(nx * nz).fill(-1), sizes = [];
    for (let s = 0; s < nx * nz; s++) {
      if (comp[s] >= 0 || !this.walk[s]) continue;
      const id = sizes.length, st = [s]; comp[s] = id; let n = 0;
      while (st.length) { const k = st.pop(); n++; const i = k % nx, j = (k / nx) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const m = z * nx + x; if (comp[m] < 0 && this.walk[m]) { comp[m] = id; st.push(m); } } }
      sizes.push(n);
    }
    this.comp = comp; this.mainComp = sizes.indexOf(Math.max(-1, ...sizes)); this.mainArea = (sizes[this.mainComp] || 0) * this.cell * this.cell;
  }
  okMain(i, j) { return this.ok(i, j) && this.comp[j * this.nx + i] === this.mainComp; }
  nearestWalkable(i, j, R = 40) {
    if (this.okMain(i, j)) return [i, j];
    for (let r = 1; r <= R; r++) for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) {
      if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
      if (this.okMain(i + di, j + dj)) return [i + di, j + dj];
    }
    return null;
  }
  // mark ground as blocked (a tree trunk, a house wall) so paths go round it
  block(x, z, r) {
    const [ci, cj] = this.cellOf(x, z), R = Math.ceil(r / this.cell);
    for (let dj = -R; dj <= R; dj++) for (let di = -R; di <= R; di++) { const i = ci + di, j = cj + dj; if (i < 0 || j < 0 || i >= this.nx || j >= this.nz) continue; if (Math.hypot(di, dj) * this.cell <= r) this.walk[j * this.nx + i] = 0; }
  }
  ok(i, j) { return i >= 0 && j >= 0 && i < this.nx && j < this.nz && this.walk[j * this.nx + i] === 1; }
  los(i0, j0, i1, j1) {
    const n = Math.max(Math.abs(i1 - i0), Math.abs(j1 - j0)) * 2;
    for (let k = 1; k < n; k++) { const t = k / n; if (!this.ok(Math.round(i0 + (i1 - i0) * t), Math.round(j0 + (j1 - j0) * t))) return false; }
    return true;
  }
  // A* over the walkable grid, then string-pulled to a few straight legs. Returns [[x,z],...] or null
  path(x0, z0, x1, z1) {
    const s = this.nearestWalkable(...this.cellOf(x0, z0)), e = this.nearestWalkable(...this.cellOf(x1, z1));
    if (!s || !e) return null;
    const { nx } = this, N = nx * this.nz, start = s[1] * nx + s[0], goal = e[1] * nx + e[0];
    if (!this._g || this._g.length !== N) { this._g = new Float32Array(N); this._from = new Int32Array(N); this._seen = new Uint32Array(N); this._stamp = 0; }
    const G = this._g, from = this._from, seen = this._seen, stamp = ++this._stamp;
    const heap = [], H = (k) => { const dx = Math.abs(k % nx - e[0]), dz = Math.abs(((k / nx) | 0) - e[1]); return (Math.max(dx, dz) + 0.414 * Math.min(dx, dz)) * 1.15; };
    const push = (k, f) => { heap.push([f, k]); let c = heap.length - 1; while (c > 0) { const p = (c - 1) >> 1; if (heap[p][0] <= heap[c][0]) break; [heap[p], heap[c]] = [heap[c], heap[p]]; c = p; } };
    const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let c = 0; for (;;) { const l = c * 2 + 1, r = l + 1; let m = c; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return top; };
    seen[start] = stamp; G[start] = 0; from[start] = -1; push(start, H(start));
    const D = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 1.414], [1, -1, 1.414], [-1, 1, 1.414], [-1, -1, 1.414]];
    let found = false, iter = 0;
    while (heap.length && iter++ < 400000) {
      const [, k] = pop();
      if (k === goal) { found = true; break; }
      const i = k % nx, j = (k / nx) | 0, g = G[k];
      for (const [di, dj, c] of D) {
        const a = i + di, b = j + dj; if (!this.ok(a, b)) continue;
        if (di && dj && (!this.ok(i + di, j) || !this.ok(i, j + dj))) continue;
        const n = b * nx + a, ng = g + c + Math.abs(this.gh(a, b) - this.gh(i, j)) * 2;
        if (seen[n] === stamp && ng >= G[n]) continue;
        seen[n] = stamp; G[n] = ng; from[n] = k; push(n, ng + H(n));
      }
    }
    if (!found) return null;
    const cells = []; for (let k = goal; k !== -1; k = from[k]) cells.unshift([k % nx, (k / nx) | 0]);
    // string-pull: walk forward while the straight line stays on walkable ground
    const out = []; let a = 0;
    while (a < cells.length - 1) { let b = a + 1; while (b + 1 < cells.length && this.los(cells[a][0], cells[a][1], cells[b + 1][0], cells[b + 1][1])) b++; out.push(this.center(...cells[b])); a = b; }
    if (out.length && this.ok(...this.cellOf(x1, z1))) out[out.length - 1] = [x1, z1];
    return out;
  }
}

export async function loadField(base, meta) {
  const get = async (f) => { const r = await fetch(base + f); if (!r.ok) throw new Error(f); return new Int16Array(await r.arrayBuffer()); };
  const ground = await get(meta.ground || 'ground.bin');
  const water = meta.water ? await get(meta.water) : null;
  return new Field(meta, ground, water);
}
