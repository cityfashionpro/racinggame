// ব্যবহারকারীর 3D মডেলে গ্রামের বাড়ি, হাট, মসজিদ, স্কুল আর মাঠের জায়গা বসানো।
// When the model has no named houses, the homes and places are spread over its walkable ground:
// the widest open spots get the playground, the market, the school and the banyan, the rest follow
// the shape of the walkable area. Every activity spot is moved onto walkable ground.
import { HOMES, PLACES, PLOTS, PLOT_OWNER } from './data.js';

export function fitLayout(F, opts = {}) {
  const { nx, nz } = F;
  // clearance: distance (cells) to the nearest non-walkable cell
  const clr = new Int16Array(nx * nz).fill(-1), q = [];
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) if (!F.ok(i, j)) { clr[j * nx + i] = 0; q.push(j * nx + i); }
  for (let h = 0; h < q.length; h++) {
    const k = q[h], i = k % nx, j = (k / nx) | 0;
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const n = z * nx + x; if (clr[n] < 0) { clr[n] = clr[k] + 1; q.push(n); } }
  }
  // keep only the biggest connected walkable area, so everyone can reach everything
  const comp = new Int32Array(nx * nz).fill(-1); let best = -1, bestN = 0, id = 0;
  for (let s = 0; s < nx * nz; s++) {
    if (comp[s] >= 0 || !F.walk[s]) continue;
    const st = [s]; comp[s] = id; let n = 0;
    while (st.length) { const k = st.pop(); n++; const i = k % nx, j = (k / nx) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const m = z * nx + x; if (comp[m] < 0 && F.walk[m]) { comp[m] = id; st.push(m); } } }
    if (n > bestN) { bestN = n; best = id; } id++;
  }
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
