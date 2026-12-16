// Offline helper (run in node with a small harness that builds the real-map world): scores every
// spot and direction on the island for a 1.5 km runway and its grounds, and prints the best ones.
// The pick is written into PORT in src/realmap.js.
import fs from 'fs';
import { buildWorld } from './world.mjs';
const src = fs.readFileSync('/home/claude/racinggame/village/src/realmap.js', 'utf8');
const { w } = await buildWorld('ps', src, { model: 'd_v5' });
const M = w.model, ends = [[M.cx, M.z0], [M.cx, M.z1]];
console.log('model', M.x0, M.z0, M.x1, M.z1, 'mid', w.cx, w.cz, 'sea', w.sea.toFixed(2));
const U0 = -850, U1 = 850, V0 = -110, V1 = 260;
const res = [];
for (let a = 0; a < 180; a += 10) {
  const an = a * Math.PI / 180, ux = Math.cos(an), uz = Math.sin(an), vx = -uz, vz = ux;
  for (let cz = -2100; cz <= 2100; cz += 60) for (let cx = -2100; cx <= 2100; cx += 60) {
    const P = (u, v) => [cx + ux * u + vx * v, cz + uz * u + vz * v];
    let okc = true; for (const [u, v] of [[U0, V0], [U1, V0], [U0, V1], [U1, V1], [0, V0], [0, V1]]) { const [x, z] = P(u, v); if (w.coast(x, z) < 140) { okc = false; break; } }
    if (!okc) continue;
    let sc = 0, bad = false, hs = 0, hs2 = 0, n = 0;
    for (let u = U0; u <= U1 && !bad; u += 30) for (let v = V0; v <= V1; v += 30) {
      const [x, z] = P(u, v);
      if (w.inModel(x, z, 120) || (Math.abs(x - w.cx) < 420 + 150 && Math.abs(z - w.cz) < 420 + 150)) { bad = true; break; }
      const s = w.mcell(x, z), c = w.coverAt(x, z);
      sc += (w.Wm[s] ? 10 : 0) + (w.Rm[s] ? 4 : 0) + (c === 3 ? 6 : 0) + (c === 1 ? 1.5 : 0);
      const h = w.rawElev(x, z); hs += h; hs2 += h * h; n++;
    }
    if (bad) continue;
    const [gx, gz] = P(0, V1 + 30), dist = Math.min(...ends.map(([ex, ez]) => Math.hypot(gx - ex, gz - ez)));
    const sd = Math.sqrt(Math.max(0, hs2 / n - (hs / n) ** 2));
    const tot = sc + dist * 0.15 + sd * 25;
    res.push({ a, cx, cz, sc: Math.round(sc), dist: Math.round(dist), sd: +sd.toFixed(2), tot: Math.round(tot), y: +(hs / n).toFixed(2) });
  }
}
res.sort((p, q) => p.tot - q.tot);
console.log(res.slice(0, 15));
fs.writeFileSync('/tmp/port_res.json', JSON.stringify(res.slice(0, 50)));
