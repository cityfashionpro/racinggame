// Optimise the Scania Touring coach for the game (credits: assets/bus/CREDITS.txt).
// Needs: npm i @gltf-transform/core @gltf-transform/extensions @gltf-transform/functions meshoptimizer sharp
// near: DIRECT=1 XFER=1 PERMISSIVE=1 ERR_EXT=0.08 REL=0.012 BODY_ERR=0.01 BODY_ROUGH=0.3 ERR_INT=0.15 SMALL=0.1 SEAT_RATIO=0.015 SEAT_ERR=0.2 TEX=512 node tools/optimize-coach.mjs scene.gltf assets/bus/scania.glb
// far:  DROP_INTERIOR=1 SLOPPY=0.3 SMALL=0.4 TEX=128 CREASE=50 node tools/optimize-coach.mjs scene.gltf assets/bus/scania_far.glb
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds, flatten, dedup, prune, weld, join, palette, textureCompress, meshopt, simplifyPrimitive, weldPrimitive } from '@gltf-transform/functions';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import sharp from 'sharp';
const [,, src, out] = process.argv;
const ERR_EXT = +(process.env.ERR_EXT || 0.012), ERR_INT = +(process.env.ERR_INT || 0.06), TEX = +(process.env.TEX || 512), CREASE = +(process.env.CREASE || 40);
const DROP_INTERIOR = process.env.DROP_INTERIOR === '1';
const SEAT_RATIO = +(process.env.SEAT_RATIO || 0), SLOPPY = +(process.env.SLOPPY || 0), SMALL = +(process.env.SMALL || 0);
function sloppy(p, ratio, absErr) {
  const P = p.getAttribute('POSITION').getArray(), I = new Uint32Array(p.getIndices().getArray());
  const scale = MeshoptSimplifier.getScale(P, 3);
  const target = Math.max(3, Math.floor(I.length / 3 * ratio) * 3);
  const [out] = MeshoptSimplifier.simplifySloppy(I, P, 3, null, target, absErr / scale);
  if (process.env.DBG) console.error("sloppy", I.length/3, "->", out.length/3, "scale", scale.toFixed(2));
  p.getIndices().setArray(out);
}
await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder });
const doc = await io.read(src);
const root = doc.getRoot();
const tris = () => { let t = 0; for (const n of root.listNodes()) { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) t += p.getIndices() ? p.getIndices().getCount() / 3 : p.getAttribute('POSITION').getCount() / 3; } return t; };
const t0 = tris();
await doc.transform(flatten(), dedup());
let hull = null;
for (const node of root.listNodes()) { const m = node.getMesh(); if (!m) continue; if (m.listPrimitives().some((p) => /Main_Body/.test(p.getMaterial()?.getName() || ''))) { const b = getBounds(node); hull = hull ? { min: hull.min.map((v, i) => Math.min(v, b.min[i])), max: hull.max.map((v, i) => Math.max(v, b.max[i])) } : b; } }
const INTERIOR_MAT = /seat|curtain|steering|driver_panel|controllunit|wood|floor|ambient_interior|LED_.*inte|door_panel/i;
const textured = (mat) => mat && (mat.getBaseColorTexture() || mat.getNormalTexture() || mat.getMetallicRoughnessTexture() || mat.getEmissiveTexture());

const qk = (A, v) => Math.round(A[v * 3] * 2000) + ',' + Math.round(A[v * 3 + 1] * 2000) + ',' + Math.round(A[v * 3 + 2] * 2000);
function creaseNormals(prim, angleDeg, orig) {
  // unweld, then give every corner the average of the neighbouring faces
  // that meet it at less than the crease angle: hard edges stay hard
  const P = prim.getAttribute('POSITION').getArray(), I = prim.getIndices().getArray();
  const nf = I.length / 3, fn = new Float32Array(nf * 3);
  for (let f = 0; f < nf; f++) {
    const a = I[f * 3] * 3, b = I[f * 3 + 1] * 3, c = I[f * 3 + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2], vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; const l = Math.hypot(x, y, z) || 1;
    fn[f * 3] = x / l; fn[f * 3 + 1] = y / l; fn[f * 3 + 2] = z / l;
  }
  const faces = new Map(); // vertex index -> faces
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) { const v = I[f * 3 + k]; let a = faces.get(v); if (!a) faces.set(v, a = []); a.push(f); }
  const cos = Math.cos(angleDeg * Math.PI / 180);
  const pos = new Float32Array(nf * 9), nor = new Float32Array(nf * 9);
  const other = prim.listSemantics().filter((s) => s !== 'POSITION' && s !== 'NORMAL' && s !== 'TANGENT');
  const oth = other.map((s) => { const a = prim.getAttribute(s); return { s, a, size: a.getElementSize(), src: a.getArray(), dst: new (a.getArray().constructor)(nf * 3 * a.getElementSize()) }; });
  for (let f = 0; f < nf; f++) for (let k = 0; k < 3; k++) {
    const v = I[f * 3 + k], o = (f * 3 + k) * 3;
    pos[o] = P[v * 3]; pos[o + 1] = P[v * 3 + 1]; pos[o + 2] = P[v * 3 + 2];
    let x = 0, y = 0, z = 0;
    for (const g of faces.get(v)) { const d = fn[f * 3] * fn[g * 3] + fn[f * 3 + 1] * fn[g * 3 + 1] + fn[f * 3 + 2] * fn[g * 3 + 2]; if (d >= cos) { x += fn[g * 3]; y += fn[g * 3 + 1]; z += fn[g * 3 + 2]; } }
    const l = Math.hypot(x, y, z) || 1; nor[o] = x / l; nor[o + 1] = y / l; nor[o + 2] = z / l;
    const cand = orig && orig.get(qk(P, v));
    if (cand) { let best = 0.5, bi = -1; for (let c = 0; c < cand.length; c += 3) { const d = cand[c] * nor[o] + cand[c + 1] * nor[o + 1] + cand[c + 2] * nor[o + 2]; if (d > best) { best = d; bi = c; } } if (bi >= 0) { nor[o] = cand[bi]; nor[o + 1] = cand[bi + 1]; nor[o + 2] = cand[bi + 2]; } }
    for (const t of oth) for (let e = 0; e < t.size; e++) t.dst[(f * 3 + k) * t.size + e] = t.src[v * t.size + e];
  }
  prim.getAttribute('POSITION').setArray(pos);
  let nA = prim.getAttribute('NORMAL'); if (!nA) { nA = doc.createAccessor().setType('VEC3').setBuffer(root.listBuffers()[0]); prim.setAttribute('NORMAL', nA); } nA.setArray(nor);
  for (const t of oth) t.a.setArray(t.dst);
  const tan = prim.getAttribute('TANGENT'); if (tan) { prim.setAttribute('TANGENT', null); }
  prim.setIndices(null);
  weldPrimitive(prim, { tolerance: 0 });
}

for (const m of root.listMaterials()) if (/Main_Body/.test(m.getName()) && process.env.BODY_ROUGH) {
  m.setRoughnessFactor(+process.env.BODY_ROUGH);
  const cc = m.getExtension('KHR_materials_clearcoat'); if (cc) cc.setClearcoatRoughnessFactor(Math.max(cc.getClearcoatRoughnessFactor(), +process.env.BODY_ROUGH * 0.6));
}
let removed = 0; const seen = new Set();
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh || seen.has(mesh)) continue; seen.add(mesh);
  const b = getBounds(node);
  const inside = b.min[0] > hull.min[0] + 0.1 && b.max[0] < hull.max[0] - 0.1 && b.min[1] > hull.min[1] + 0.9 && b.max[1] < hull.max[1] - 0.12 && b.min[2] > hull.min[2] + 0.25 && b.max[2] < hull.max[2] - 0.25;
  const radius = Math.hypot(...b.max.map((v, i) => v - b.min[i])) / 2 || 1;
  for (const p of mesh.listPrimitives()) {
    const mat = p.getMaterial(), name = mat?.getName() || '';
    const n = p.getIndices() ? p.getIndices().getCount() / 3 : 0;
    const interior = inside || INTERIOR_MAT.test(name);
    const size = radius * 2;
    if (interior && (DROP_INTERIOR || size < 0.35 || /LED|controllunit|panel|steering|curtain/i.test(name))) { p.dispose(); removed += n; continue; }
    if (!p.getIndices()) continue;
    for (const sm of p.listSemantics()) p.setAttribute(sm, p.getAttribute(sm).clone());
    p.setIndices(p.getIndices().clone());
    let orig = null;
    if (process.env.XFER && p.getAttribute('NORMAL')) { orig = new Map(); const OP = p.getAttribute('POSITION').getArray(), ON = p.getAttribute('NORMAL').getArray(); for (let v = 0; v < OP.length / 3; v++) { const k = qk(OP, v); let a = orig.get(k); if (!a) orig.set(k, a = []); a.push(ON[v * 3], ON[v * 3 + 1], ON[v * 3 + 2]); } }
    if (!textured(mat) && !process.env.KEEPN) { for (const s of p.listSemantics()) if (s !== 'POSITION' && s !== 'COLOR_0') p.setAttribute(s, null); }
    else if (!textured(mat)) { for (const s of p.listSemantics()) if (!['POSITION', 'NORMAL', 'COLOR_0'].includes(s)) p.setAttribute(s, null); }
    else if (p.getAttribute('TANGENT')) p.setAttribute('TANGENT', null);
    weldPrimitive(p, { tolerance: textured(mat) ? 0.0001 : 0.0005 });
    if (SMALL && size < SMALL && (interior || DROP_INTERIOR)) { p.dispose(); removed += n; continue; }
    const seat = SEAT_RATIO > 0 && /seat/i.test(name);
    if (seat) { sloppy(p, SEAT_RATIO, +(process.env.SEAT_ERR || 0.1)); if (p.getIndices().getCount() === 0) { p.dispose(); continue; } creaseNormals(p, CREASE); continue; }
    if (SLOPPY) { sloppy(p, 0, SLOPPY); if (p.getIndices().getCount() === 0) { p.dispose(); continue; } creaseNormals(p, CREASE); continue; }
    if (process.env.DIRECT) {
      const P = p.getAttribute('POSITION').getArray(), I = new Uint32Array(p.getIndices().getArray());
      const flags = ['ErrorAbsolute']; if (process.env.PRUNE) flags.push('Prune'); if (process.env.PERMISSIVE && !/wheel/i.test(name)) flags.push('Permissive');
      const [o] = MeshoptSimplifier.simplify(I, P, 3, 0, interior ? ERR_INT : Math.min(/Main_Body/.test(name) ? +(process.env.BODY_ERR || 0.006) : /wheel|tyre|tire|rubber/i.test(name) ? 0.006 : ERR_EXT, size * +(process.env.REL || 0.03)), flags);
      p.getIndices().setArray(o);
      if (process.env.KEEPN && p.getAttribute('NORMAL')) { if (o.length === 0) { p.dispose(); } continue; }
    } else simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: 0.0, error: Math.min(0.5, (interior ? ERR_INT : ERR_EXT) / radius), lockBorder: false });
    if (p.getIndices().getCount() === 0) { p.dispose(); continue; }
    creaseNormals(p, CREASE, orig);
  }
}
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (p.getIndices() && p.getIndices().getCount() === 0) p.dispose();
console.log('afterLoop', tris());
if (process.env.DBG) { const by = {}; for (const n of root.listNodes()) { const m = n.getMesh(); if (m) for (const p of m.listPrimitives()) { const k = p.getMaterial()?.getName(); by[k] = (by[k] || 0) + p.getIndices().getCount() / 3; } } console.log(Object.entries(by).sort((a, b) => b[1] - a[1]).slice(0, 25).map(e=>e.join(':')).join(' ')); }
await doc.transform(prune(), palette({ min: 3 }), join({ keepNamed: false }), weld(), prune(), dedup(),
  textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [TEX, TEX], quality: 80 }));
const t1 = tris();
console.log(JSON.stringify({ start: t0, removedInterior: removed, end: t1, materials: root.listMaterials().length, prims: root.listMeshes().reduce((a, m) => a + m.listPrimitives().length, 0), textures: root.listTextures().length }));
await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
await io.write(out, doc);
