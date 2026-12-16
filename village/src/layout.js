// ব্যবহারকারীর 3D মডেলে গ্রামের বাড়ি, হাট, মসজিদ, স্কুল আর মাঠের জায়গা বসানো।
// When the model has no named houses, the homes and places are spread over its walkable ground:
// the widest open spots get the playground, the market, the school and the banyan, the rest follow
// the shape of the walkable area. Every activity spot is moved onto walkable ground.
import { HOMES, PLACES, PLOTS, PLOT_OWNER } from './data.js?v=16';

export function fitLayout(F, opts = {}) {
  const { nx, nz } = F;
  // clearance: distance (cells) to the nearest non-walkable cell
  const clr = new Int16Array(nx * nz).fill(-1), q = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (!F.ok(i, j)) { clr[j * nx + i] = 0; q.push(j * nx + i); }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % nx, j = (k / nx) | 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const n = z * nx + x; if (clr[n] < 0) { clr[n] = clr[k] + 1; q.push(n); } }
  }
  const comp = F.comp, best = F.mainComp, bestN = F.mainArea / (F.cell * F.cell);
  const cand = [];
  for (let k = 0; k < nx * nz; k++) if (comp[k] === best && clr[k] >= 2) cand.push(k);
  if (!cand.length) return null;
  // main direction of the walkable area
  let mx = 0, mz = 0; for (const k of cand) { mx += k % nx; mz += (k / nx) | 0; } mx /= cand.length; mz /= cand.length;
  let sxx = 0, szz = 0, sxz = 0; for (const k of cand) { const dx = k % nx - mx, dz = ((k / nx) | 0) - mz; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; }
  const ang = 0.5 * Math.atan2(2 * sxz, sxx - szz), ax = Math.cos(ang), az = Math.sin(ang);
  const along = (k) => (k % nx - mx) * ax + (((k / nx) | 0) - mz) * az;
  // anchors to place
  const big = ['field', 'hat', 'school', 'banyan'];
  const small = ['tea', 'mosque', 'pond', 'fishing', 'riverbank'];
  const owned = [...new Set(Object.values(PLOT_OWNER))];
  const anchors = [...big.map((p) => ({ kind: 'place', id: p })), ...small.map((p) => ({ kind: 'place', id: p })), ...HOMES.map((h) => ({ kind: 'home', id: h.id })), ...owned.map((p) => ({ kind: 'plot', id: p }))];
  // farthest-point sampling, weighted toward open spots
  const N = anchors.length, pts = [];
  const dist = new Float32Array(cand.length).fill(1e9);
  let first = 0; for (let c = 1; c < cand.length; c++) if (clr[cand[c]] > clr[cand[first]]) first = c;
  for (let n = 0; n < N; n++) {
    const pick = n === 0 ? first : (() => { let b = 0, bv = -1; for (let c = 0; c < cand.length; c++) { const v = dist[c] * (0.6 + Math.min(clr[cand[c]], 12) / 12); if (v > bv) { bv = v; b = c; } } return b; })();
    const k = cand[pick]; pts.push(k);
    const pi = k % nx, pj = (k / nx) | 0;
    for (let c = 0; c < cand.length; c++) { const d = Math.hypot(cand[c] % nx - pi, ((cand[c] / nx) | 0) - pj); if (d < dist[c]) dist[c] = d; }
  }
  // widest four get the big places, the rest go along the main direction
  pts.sort((a, b) => clr[b] - clr[a]);
  const bigPts = pts.slice(0, big.length), rest = pts.slice(big.length).sort((a, b) => along(a) - along(b));
  const origAlong = (a) => { const p = a.kind === 'home' ? HOMES.find((h) => h.id === a.id) : a.kind === 'plot' ? PLOTS.find((p) => p.id === a.id) : PLACES[a.id]; return p.z; };
  const restAnchors = anchors.slice(big.length).sort((a, b) => origAlong(a) - origAlong(b));
  const roadRot = Math.atan2(ax, az);
  const snap = (x, z) => { const c = F.nearestWalkable(...F.cellOf(x, z), 30); return c ? F.center(...c) : [x, z]; };
  const put = (a, k) => {
    const [x, z] = F.center(k % nx, (k / nx) | 0);
    if (a.kind === 'home') { const h = HOMES.find((o) => o.id === a.id); h.x = x; h.z = z; h.rot = roadRot + (HOMES.indexOf(h) % 2 ? 0 : Math.PI); h.big = false; }
    else if (a.kind === 'plot') { const p = PLOTS.find((o) => o.id === a.id); p.x = x; p.z = z; p.w = 6; p.d = 7; }
    else {
      const P = PLACES[a.id], dx = x - P.x, dz = z - P.z;
      // squeeze spots toward the centre so they stay on narrow ground, then snap them onto it
      const sq = Math.min(1, Math.max(0.35, clr[k] * F.cell / 8));
      P.x = x; P.z = z;
      if (P.w) { P.w = Math.max(6, Math.min(P.w, clr[k] * F.cell * 2)); P.d = Math.max(6, Math.min(P.d, clr[k] * F.cell * 2)); }
      for (const key in P.spots || {}) {
        const fix = (s) => { const ox = s[0] + dx - x, oz = s[1] + dz - z; const [sx, sz] = snap(x + ox * sq, z + oz * sq); s[0] = sx; s[1] = sz; };
        const L = P.spots[key]; if (Array.isArray(L[0])) L.forEach(fix); else fix(L);
      }
    }
  };
  big.forEach((p, i) => put({ kind: 'place', id: p }, bigPts[i]));
  restAnchors.forEach((a, i) => put(a, rest[i]));
  return { axis: [ax, az], walkable: bestN * F.cell * F.cell };
}

// On the real map: run the spread above first, then move each family into a real house near its
// spot, and the mosque, school, market and pond onto the real ones when the map has them nearby.
export function fitReal(F, world, core) {
  const fit = fitLayout(F);
  const inCore = (x, z, m) => (world.inCore ? world.inCore(x, z, m) : Math.abs(x) < core - m && Math.abs(z) < core - m);
  const OX = world.cx || 0, OZ = world.cz || 0;
  const snap = (x, z) => { const c = F.nearestWalkable(...F.cellOf(x, z), 40); return c ? F.center(...c) : null; };
  const open = (x, z) => { const c = F.cellOf(x, z); return F.okMain(c[0], c[1]) ? 1 : 0; };
  // families: ordinary homes, not too big, spread out
  const cands = world.data.buildings.filter((b) => !b.big && b.area >= 18 && b.area <= 260 && inCore(b.c[0], b.c[1], 70));
  const used = [];
  for (const h of HOMES) {
    let best = null, bd = 1e18;
    for (const b of cands) {
      if (used.some((u) => Math.hypot(u.c[0] - b.c[0], u.c[1] - b.c[1]) < 24)) continue;
      const d = (b.c[0] - OX - (h.x - OX) * 0.45) ** 2 + (b.c[1] - OZ - (h.z - OZ) * 0.45) ** 2; if (d < bd) { bd = d; best = b; }
    }
    if (!best) continue;
    used.push(best);
    h.x = best.c[0]; h.z = best.c[1]; h.big = false; h.real = true;
    // face the door to the side with the most open ground
    let br = h.rot, bs = -1;
    for (let i = 0; i < best.ring.length; i++) {
      const p = best.ring[i], q = best.ring[(i + 1) % best.ring.length];
      const base = Math.atan2(q[1] - p[1], q[0] - p[0]);
      for (const rot of [base, base + Math.PI]) {
        const c = Math.cos(rot), s = Math.sin(rot), at = (lx, lz) => [h.x + lx * c + lz * s, h.z - lx * s + lz * c];
        const D = Math.sqrt(best.area) / 2;
        const sc = [[0, D + 2.2], [0, D + 5], [-3.6, D + 3.2], [3.2, D + 4.5], [0, D + 7]].reduce((a, [lx, lz]) => a + open(...at(lx, lz)), 0);
        if (sc > bs) { bs = sc; br = rot; }
      }
    }
    h.rot = br;
  }
  // real places of the same kind, when there is one in the villagers' area
  const move = (id, x, z) => {
    const P = PLACES[id]; if (!P) return;
    const c = snap(x, z); if (!c) return;
    const dx = c[0] - P.x, dz = c[1] - P.z; P.x = c[0]; P.z = c[1]; P.real = true;
    for (const key in P.spots || {}) {
      const fix = (s) => { const q = snap(s[0] + dx, s[1] + dz); if (q) { s[0] = q[0]; s[1] = q[1]; } };
      const L = P.spots[key]; if (Array.isArray(L[0])) L.forEach(fix); else fix(L);
    }
  };
  const nearest = (L) => L.filter((p) => inCore(p.x, p.z, 40)).sort((a, b) => Math.hypot(a.x - OX, a.z - OZ) - Math.hypot(b.x - OX, b.z - OZ))[0];
  const pois = world.data.pois;
  const mosque = nearest(pois.filter((p) => p.kind === 'place_of_worship' && (!p.religion || p.religion === 'muslim')));
  if (mosque) move('mosque', mosque.x, mosque.z);
  const school = nearest(pois.filter((p) => /school|college|kindergarten/.test(p.kind)));
  if (school) move('school', school.x, school.z);
  const market = nearest(pois.filter((p) => p.kind === 'marketplace'));
  if (market) { move('hat', market.x, market.z); move('tea', market.x + 14, market.z + 6); }
  const pitch = nearest(pois.filter((p) => p.kind === 'pitch' || p.kind === 'playground'));
  if (pitch) move('field', pitch.x, pitch.z);
  // pond and the fishing spot: real water nearest the middle
  const ponds = world.data.water.filter((w) => w.area < 8000).map((w) => { let x = 0, z = 0; for (const p of w.rings[0]) { x += p[0]; z += p[1]; } return { x: x / w.rings[0].length, z: z / w.rings[0].length }; });
  const pond = nearest(ponds);
  if (pond) move('pond', pond.x, pond.z);
  // fishing: the water's edge nearest the old spot
  let fx = null, fd = 1e18;
  for (let j = 0; j < F.nz; j += 2) for (let i = 0; i < F.nx; i += 2) {
    if (F.wh(i, j) == null) continue;
    const [x, z] = F.center(i, j); if (pond && Math.hypot(x - pond.x, z - pond.z) < 30) continue;
    const d = (x - PLACES.fishing.x) ** 2 + (z - PLACES.fishing.z) ** 2; if (d < fd) { fd = d; fx = [x, z]; }
  }
  if (fx) move('fishing', fx[0], fx[1]);
  return fit;
}
