// The big map of all of Dhaka: the city's big roads, rivers, lakes and parks
// from an OpenStreetMap overview, the streets already loaded around the car,
// the named places, and the car. Drag to move, pinch or wheel to zoom, tap a
// spot and press "go" to drive from there.
import { project, unproject } from './geo.js';
import { loadOverview, CITY_BOUNDS } from './citymap.js';

const ROAD_STYLE = [
  { w: 4.5, c: '#f4b860' }, // motorway, trunk
  { w: 3.4, c: '#f7d38f' }, // primary
  { w: 2.4, c: '#fbe7b8' }, // secondary
  { w: 1.4, c: '#ffffff' }, // tertiary
];
const bn = (s) => String(s).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);

export class BigMap {
  constructor({ root, canvas, city, car, places, onGo, onClose, status, goBtn, pick }) {
    Object.assign(this, { root, canvas, city, car, places, onGo, onClose, status, goBtn, pick });
    this.ctx = canvas.getContext('2d');
    this.scale = 0.12; // screen pixels per metre
    this.cx = 0; this.cz = 0;
    this.ov = null; this.loading = false;
    this.target = null;
    this.allowGo = true;
    this.pointers = new Map();
    this.dirty = true;
    const B = CITY_BOUNDS;
    const a = project(B.n, B.w), b = project(B.s, B.e);
    this.bounds = { x0: a.x, z0: a.z, x1: b.x, z1: b.z };
    this.bind();
  }

  open(allowGo = true) {
    this.allowGo = allowGo;
    this.root.classList.remove('hidden');
    this.cx = this.car.x; this.cz = this.car.z;
    this.target = null;
    this.updatePick();
    this.resize();
    if (!this.ov && !this.loading) this.fetch();
    this.loop();
  }
  close() {
    this.root.classList.add('hidden');
    cancelAnimationFrame(this.raf);
    this.onClose?.();
  }
  get isOpen() { return !this.root.classList.contains('hidden'); }

  async fetch() {
    this.loading = true;
    this.status.textContent = 'পুরো শহরের ম্যাপ আনছি…';
    try {
      const ov = await loadOverview((m) => { this.status.textContent = m; });
      this.ov = this.prepare(ov);
      this.status.textContent = '';
    } catch (err) {
      console.warn('overview', err);
      this.status.textContent = 'পুরো শহরের ম্যাপ আনা যায়নি। কাছের রাস্তা আর জায়গার নাম দেখাচ্ছি; ম্যাপ আবার খুললে আবার চেষ্টা করবে।';
    }
    this.loading = false;
    this.dirty = true;
  }

  // lat/lon pairs to local metres, with a bounding box per line for culling
  prepare(ov) {
    const conv = (g) => {
      const a = new Float32Array(g.length);
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (let i = 0; i < g.length; i += 2) {
        const p = project(g[i], g[i + 1]);
        a[i] = p.x; a[i + 1] = p.z;
        x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); z0 = Math.min(z0, p.z); z1 = Math.max(z1, p.z);
      }
      return { a, x0, x1, z0, z1 };
    };
    return {
      roads: ov.roads.map((list) => list.map(conv)),
      water: ov.water.map(conv), lakes: ov.lakes.map(conv), parks: ov.parks.map(conv),
      places: ov.places.map(([la, lo, name, kind]) => ({ ...project(la, lo), name, kind })),
    };
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = this.canvas.getBoundingClientRect();
    this.W = r.width; this.H = r.height;
    this.canvas.width = Math.round(r.width * dpr); this.canvas.height = Math.round(r.height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.dirty = true;
  }

  toScreen(x, z) { return [(x - this.cx) * this.scale + this.W / 2, (z - this.cz) * this.scale + this.H / 2]; }
  toWorld(sx, sy) { return { x: (sx - this.W / 2) / this.scale + this.cx, z: (sy - this.H / 2) / this.scale + this.cz }; }

  zoom(f, sx = this.W / 2, sy = this.H / 2) {
    const before = this.toWorld(sx, sy);
    this.scale = Math.max(0.012, Math.min(2.5, this.scale * f));
    const after = this.toWorld(sx, sy);
    this.cx += before.x - after.x; this.cz += before.z - after.z;
    this.clampView();
    this.dirty = true;
  }
  clampView() {
    const B = this.bounds;
    this.cx = Math.max(B.x0, Math.min(B.x1, this.cx));
    this.cz = Math.max(B.z0, Math.min(B.z1, this.cz));
    // zoomed out past the whole city: keep it in the middle of the screen
    if ((B.x1 - B.x0) * this.scale < this.W) this.cx = (B.x0 + B.x1) / 2;
    if ((B.z1 - B.z0) * this.scale < this.H) this.cz = (B.z0 + B.z1) / 2;
  }

  bind() {
    const c = this.canvas;
    c.addEventListener('pointerdown', (e) => {
      c.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, { x: e.offsetX, y: e.offsetY, x0: e.offsetX, y0: e.offsetY });
    });
    c.addEventListener('pointermove', (e) => {
      const p = this.pointers.get(e.pointerId);
      if (!p) return;
      if (this.pointers.size === 2) {
        const [a, b] = [...this.pointers.values()];
        const d0 = Math.hypot(a.x - b.x, a.y - b.y);
        p.x = e.offsetX; p.y = e.offsetY;
        const d1 = Math.hypot(a.x - b.x, a.y - b.y);
        if (d0 > 10) this.zoom(d1 / d0, (a.x + b.x) / 2, (a.y + b.y) / 2);
        p.moved = true;
        return;
      }
      const dx = e.offsetX - p.x, dy = e.offsetY - p.y;
      p.x = e.offsetX; p.y = e.offsetY;
      if (Math.hypot(e.offsetX - p.x0, e.offsetY - p.y0) > 8) p.moved = true;
      if (p.moved) { this.cx -= dx / this.scale; this.cz -= dy / this.scale; this.clampView(); this.dirty = true; }
    });
    const up = (e) => {
      const p = this.pointers.get(e.pointerId);
      this.pointers.delete(e.pointerId);
      if (p && !p.moved && this.pointers.size === 0) this.tap(e.offsetX, e.offsetY);
    };
    c.addEventListener('pointerup', up);
    c.addEventListener('pointercancel', (e) => this.pointers.delete(e.pointerId));
    c.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom(Math.exp(-e.deltaY * 0.0015), e.offsetX, e.offsetY); }, { passive: false });
    window.addEventListener('resize', () => { if (this.isOpen) this.resize(); });
  }

  tap(sx, sy) {
    const w = this.toWorld(sx, sy);
    const B = this.bounds;
    if (w.x < B.x0 || w.x > B.x1 || w.z < B.z0 || w.z > B.z1) { this.target = null; this.pick.textContent = 'এটা ঢাকার ম্যাপের বাইরে'; this.goBtn.disabled = true; this.dirty = true; return; }
    // a tap near a named place snaps to it
    let best = null, bd = 22 / this.scale;
    for (const p of this.places) { const q = project(p.lat, p.lon), d = Math.hypot(q.x - w.x, q.z - w.z); if (d < bd) { bd = d; best = { x: q.x, z: q.z, name: p.name, place: p }; } }
    this.target = best || { x: w.x, z: w.z, name: this.areaName(w.x, w.z) };
    this.updatePick();
    this.dirty = true;
  }
  areaName(x, z) {
    let best = null, bd = 1500;
    for (const p of this.ov?.places || []) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = p.name; } }
    return best ? `${best}-এর কাছে` : 'এই জায়গা';
  }
  updatePick() {
    if (!this.target) {
      this.pick.textContent = this.allowGo ? 'ম্যাপে যেখানে যেতে চাও সেখানে চাপ দাও' : 'রেসের সময় অন্য জায়গায় যাওয়া যায় না';
      this.goBtn.disabled = true;
      return;
    }
    const d = Math.hypot(this.target.x - this.car.x, this.target.z - this.car.z) / 1000;
    this.pick.textContent = `${this.target.name} · গাড়ি থেকে ${bn(d.toFixed(1))} কিমি`;
    this.goBtn.disabled = !this.allowGo;
  }
  go() {
    if (!this.target || !this.allowGo) return;
    const t = this.target;
    const ll = unproject(t.x, t.z);
    this.close();
    this.onGo(t.place || { name: t.name.replace(/-এর কাছে$/, ''), lat: ll.lat, lon: ll.lon });
  }
  centreOnCar() { this.cx = this.car.x; this.cz = this.car.z; this.dirty = true; }

  loop() {
    this.raf = requestAnimationFrame(() => this.loop());
    if (this.dirty) { this.dirty = false; this.draw(); }
  }

  visible(o, pad) {
    const v = this.view;
    return !(o.x1 < v.x0 - pad || o.x0 > v.x1 + pad || o.z1 < v.z0 - pad || o.z0 > v.z1 + pad);
  }
  path(o) {
    const ctx = this.ctx, a = o.a, s = this.scale, ox = this.W / 2 - this.cx * s, oz = this.H / 2 - this.cz * s;
    ctx.moveTo(a[0] * s + ox, a[1] * s + oz);
    for (let i = 2; i < a.length; i += 2) ctx.lineTo(a[i] * s + ox, a[i + 1] * s + oz);
  }

  draw() {
    const ctx = this.ctx, W = this.W, H = this.H, s = this.scale;
    const tl = this.toWorld(0, 0), br = this.toWorld(W, H);
    this.view = { x0: tl.x, z0: tl.z, x1: br.x, z1: br.z };
    ctx.fillStyle = '#2b302e'; ctx.fillRect(0, 0, W, H);
    // the city area
    const [bx0, bz0] = this.toScreen(this.bounds.x0, this.bounds.z0), [bx1, bz1] = this.toScreen(this.bounds.x1, this.bounds.z1);
    ctx.fillStyle = '#3a403c'; ctx.fillRect(bx0, bz0, bx1 - bx0, bz1 - bz0);
    ctx.lineJoin = ctx.lineCap = 'round';
    const ov = this.ov;
    if (ov) {
      ctx.fillStyle = '#4d6b3f';
      ctx.beginPath(); for (const o of ov.parks) if (this.visible(o, 0)) { this.path(o); ctx.closePath(); } ctx.fill();
      ctx.fillStyle = '#4f86a3';
      ctx.beginPath(); for (const o of ov.lakes) if (this.visible(o, 0)) { this.path(o); ctx.closePath(); } ctx.fill();
      ctx.strokeStyle = '#4f86a3'; ctx.lineWidth = Math.max(3, 250 * s);
      ctx.beginPath(); for (const o of ov.water) if (this.visible(o, 300)) this.path(o); ctx.stroke();
      for (let k = 3; k >= 0; k--) {
        if (k === 3 && s < 0.05) continue;
        ctx.strokeStyle = ROAD_STYLE[k].c; ctx.lineWidth = Math.max(0.8, ROAD_STYLE[k].w * Math.min(1.6, Math.max(0.5, s * 12)));
        ctx.beginPath(); for (const o of ov.roads[k]) if (this.visible(o, 50)) this.path(o); ctx.stroke();
      }
    }
    // the streets already loaded around the car
    if (s > 0.06) {
      ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1;
      ctx.beginPath();
      const seen = new Set();
      for (const a of this.city.roadGrid.map.values()) for (const g of a) {
        if (seen.has(g)) continue; seen.add(g);
        if (g.rank >= 5 && ov) continue;
        const [x0, y0] = this.toScreen(g.ax, g.az), [x1, y1] = this.toScreen(g.bx, g.bz);
        if ((x0 < 0 && x1 < 0) || (x0 > W && x1 > W) || (y0 < 0 && y1 < 0) || (y0 > H && y1 > H)) continue;
        ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
      }
      ctx.stroke();
    }
    // the game's own places first, then area names where there is room;
    // a label that would cover another one is left out until you zoom in
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const boxes = [];
    if (this.target) { const [tx, ty] = this.toScreen(this.target.x, this.target.z); boxes.push([tx, ty - 14, 20, 28]); }
    const free = (x, y, w, h) => !boxes.some((q) => Math.abs(q[0] - x) < (q[2] + w) / 2 + 4 && Math.abs(q[1] - y) < (q[3] + h) / 2 + 2);
    ctx.font = 'bold 13px "Noto Sans Bengali", sans-serif';
    const spots = [];
    for (const p of this.places) {
      const q = project(p.lat, p.lon); const [x, y] = this.toScreen(q.x, q.z);
      if (x < -60 || x > W + 60 || y < -20 || y > H + 20) continue;
      const w = ctx.measureText(p.name).width;
      let ly = null;
      for (const dy of [-13, 13]) if (free(x, y + dy, w, 16)) { ly = y + dy; break; }
      if (ly !== null) boxes.push([x, ly, w, 16]);
      boxes.push([x, y, 10, 10]);
      spots.push([x, y, ly, p.name]);
    }
    if (ov && s > 0.02) {
      ctx.font = '12px "Noto Sans Bengali", sans-serif'; ctx.fillStyle = 'rgba(235,235,225,0.8)';
      for (const p of ov.places) {
        if (p.kind === 'neighbourhood' && s < 0.09) continue;
        const [x, y] = this.toScreen(p.x, p.z);
        if (x < -40 || x > W + 40 || y < -10 || y > H + 10) continue;
        const w = ctx.measureText(p.name).width;
        if (!free(x, y, w, 14) || this.places.some((g) => g.name.startsWith(p.name))) continue;
        boxes.push([x, y, w, 14]);
        ctx.fillText(p.name, x, y);
      }
    }
    ctx.font = 'bold 13px "Noto Sans Bengali", sans-serif';
    for (const [x, y, ly, name] of spots) {
      ctx.fillStyle = '#ffcf4a'; ctx.beginPath(); ctx.arc(x, y, 5, 0, Math.PI * 2); ctx.fill();
      if (ly === null) continue;
      ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 3; ctx.strokeText(name, x, ly);
      ctx.fillStyle = '#fff'; ctx.fillText(name, x, ly);
    }
    // the chosen spot
    if (this.target) {
      const [x, y] = this.toScreen(this.target.x, this.target.z);
      ctx.fillStyle = '#e8453c'; ctx.beginPath(); ctx.arc(x, y - 16, 9, Math.PI, 0); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(x, y - 16, 3.5, 0, Math.PI * 2); ctx.fill();
    }
    // the car: an arrow pointing where it faces
    const [cx, cy] = this.toScreen(this.car.x, this.car.z);
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(-this.car.yaw);
    ctx.fillStyle = '#39a7ff'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(0, -11); ctx.lineTo(8, 9); ctx.lineTo(0, 4); ctx.lineTo(-8, 9); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // scale bar
    const m = [100, 200, 500, 1000, 2000, 5000].find((v) => v * s > 70) || 5000;
    ctx.fillStyle = '#fff'; ctx.fillRect(14, H - 22, m * s, 3);
    ctx.font = '12px "Noto Sans Bengali", sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(m >= 1000 ? `${bn(m / 1000)} কিমি` : `${bn(m)} মিটার`, 14, H - 34);
  }
}
