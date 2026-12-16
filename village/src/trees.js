// রাস্তার ধারে গাছ: ব্যবহারকারীর গাছের মডেল দিয়ে, মাঝে মাঝে ফাঁকা রেখে।
// Trees go on the edge of the walkable ground (the road side), never against a cliff, never on a
// home or a place the villagers use. Gaps and a few longer clearings keep it from looking planted.
// Drawn with instancing: full tree up close, a lighter one further away, none past the fog.
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/meshopt_decoder.module.js';

function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

export function placeTrees(F, prop, avoid, seed = 11) {
  const r = rng(seed), { nx, nz } = F;
  const sp = prop.spacing || [9, 15], gap = prop.gap ?? 0.25, edge = prop.edge || [1, 3];
  // distance (cells) to the nearest cell nobody can walk on
  // (small holes in the middle of a road are not a road side: ignore blocked patches under ~12 m²)
  const blk = new Uint8Array(nx * nz), seen = new Uint8Array(nx * nz), small = Math.round(12 / (F.cell * F.cell));
  for (let s0 = 0; s0 < nx * nz; s0++) {
    if (F.walk[s0] || seen[s0]) continue;
    const st = [s0], part = []; seen[s0] = 1;
    while (st.length) { const k = st.pop(); part.push(k); const i = k % nx, j = (k / nx) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const m = z * nx + x; if (!seen[m] && !F.walk[m]) { seen[m] = 1; st.push(m); } } }
    if (part.length >= small || part.some((k) => k % nx === 0 || k % nx === nx - 1 || k < nx || k >= nx * (nz - 1))) for (const k of part) blk[k] = 1;
  }
  const clr = new Int16Array(nx * nz).fill(-1), q = [];
  for (let k = 0; k < nx * nz; k++) if (blk[k]) { clr[k] = 0; q.push(k); }
  for (let h = 0; h < q.length; h++) { const k = q[h], i = k % nx, j = (k / nx) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, z = j + b; if (x < 0 || z < 0 || x >= nx || z >= nz) continue; const n = z * nx + x; if (clr[n] < 0) { clr[n] = clr[k] + 1; q.push(n); } } }
  const cand = [];
  for (let j = 2; j < nz - 2; j++) for (let i = 2; i < nx - 2; i++) {
    const k = j * nx + i; if (!F.okMain(i, j) || clr[k] < edge[0] || clr[k] > edge[1]) continue;
    // no wall or cliff right beside it (the crown would sit inside the rock)
    const h0 = F.gh(i, j), R = Math.round(3 / F.cell); let wall = false;
    for (let dj = -R; dj <= R && !wall; dj += 2) for (let di = -R; di <= R; di += 2) { const h = F.gh(i + di, j + dj); if (h < 300 && h - h0 > 2.2) { wall = true; break; } }
    if (!wall) cand.push(k);
  }
  for (let a = cand.length - 1; a > 0; a--) { const b = Math.floor(r() * (a + 1)); [cand[a], cand[b]] = [cand[b], cand[a]]; }
  // a few longer open stretches
  const clear = [];
  for (let c = 0; c < (prop.clearings ?? 4) && cand.length; c++) { const k = cand[Math.floor(r() * cand.length)]; clear.push([...F.center(k % nx, (k / nx) | 0), 14 + r() * 14]); }
  const cellSz = 16, grid = new Map(), out = [];
  const near = (x, z, d) => { const gi = Math.floor(x / cellSz), gj = Math.floor(z / cellSz); for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of grid.get((gi + a) + ',' + (gj + b)) || []) if (Math.hypot(t.x - x, t.z - z) < Math.max(d, t.sp)) return true; return false; };
  for (const k of cand) {
    const [x, z] = F.center(k % nx, (k / nx) | 0);
    if (clear.some(([cx, cz, cr]) => Math.hypot(cx - x, cz - z) < cr)) continue;
    if (avoid.some(([ax, az, ar]) => Math.hypot(ax - x, az - z) < ar)) continue;
    const s = sp[0] + r() * (sp[1] - sp[0]);
    if (near(x, z, s)) continue;
    if (r() < gap) { // leave this spot empty, and keep the next tree away from it too
      const key = Math.floor(x / cellSz) + ',' + Math.floor(z / cellSz); (grid.get(key) || grid.set(key, []).get(key)).push({ x, z, sp: s }); continue;
    }
    const sc = (prop.scale || [0.45, 0.65]); const t = { x, z, y: F.h(x, z) - 0.15, sp: s, s: sc[0] + r() * (sc[1] - sc[0]), rot: r() * Math.PI * 2, lean: (r() - 0.5) * 0.06 };
    const key = Math.floor(x / cellSz) + ',' + Math.floor(z / cellSz); (grid.get(key) || grid.set(key, []).get(key)).push(t);
    out.push(t);
  }
  for (const t of out) F.block(t.x, t.z, 0.5 * t.s + 0.2); // trunk
  return out;
}

export class Trees {
  constructor(scene, quality) { this.scene = scene; this.q = quality; this.list = []; this.lods = []; this.t = 0; this.timer = 0; this.uTime = { value: 0 }; }
  async load(base, prop, F, avoid) {
    this.list = prop.list || placeTrees(F, prop, avoid, prop.seed || 11);
    const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(base + prop.model);
    const n = this.list.length, uTime = this.uTime;
    for (const name of ['lod0', 'lod1']) {
      const node = gltf.scene.getObjectByName(name); if (!node) continue;
      const parts = [];
      node.traverse((o) => {
        if (!o.isMesh) return;
        const m = o.material;
        if (m.alphaTest > 0 || m.transparent) { m.alphaTest = Math.max(m.alphaTest, 0.5); m.transparent = false; m.side = THREE.DoubleSide; }
        if (!m.userData.sway && /leaf|leaves|foliage/i.test(m.name)) {
          m.userData.sway = true;
          m.onBeforeCompile = (sh) => {
            sh.uniforms.uTime = uTime;
            sh.vertexShader = 'uniform float uTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
              #ifdef USE_INSTANCING
              float ph = instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.17;
              #else
              float ph = 0.0;
              #endif
              float sw = max(position.y - 4.0, 0.0) * 0.012;
              transformed.x += sin(uTime * 1.4 + ph + position.y * 0.2) * sw;
              transformed.z += cos(uTime * 1.1 + ph * 1.3 + position.x * 0.2) * sw * 0.7;`);
          };
        }
        const im = new THREE.InstancedMesh(o.geometry, m, Math.max(1, n));
        im.count = 0; im.frustumCulled = false; im.castShadow = name === 'lod0' && !this.q.low; im.receiveShadow = false;
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        this.scene.add(im); parts.push(im);
      });
      this.lods.push(parts);
    }
    const q = new THREE.Quaternion(), e = new THREE.Euler(), p = new THREE.Vector3(), s = new THREE.Vector3();
    for (const t of this.list) { e.set(t.lean, t.rot, t.lean * 0.5); q.setFromEuler(e); p.set(t.x, t.y, t.z); s.setScalar(t.s); t.m = new THREE.Matrix4().compose(p, q, s); }
    return this.list.length;
  }
  update(dt, camPos) {
    this.uTime.value += dt; this.timer -= dt;
    if (this.timer > 0 || !this.lods.length) return;
    this.timer = 0.25;
    const near = this.near || (this.q.low ? 30 : 55), far = this.far || (this.q.low ? 150 : 230), c = [0, 0];
    for (const t of this.list) {
      const d = Math.hypot(t.x - camPos.x, t.z - camPos.z);
      const l = d < near ? 0 : d < far ? 1 : -1;
      if (l < 0 || !this.lods[l]) continue;
      for (const im of this.lods[l]) im.setMatrixAt(c[l], t.m);
      c[l]++;
    }
    this.lods.forEach((parts, l) => { for (const im of parts) { im.count = c[l]; im.instanceMatrix.needsUpdate = true; } });
  }
}
