// নীলপুর প্যাকার: ব্যবহারকারীর 3D ফাইলগুলো (GLB, glTF, FBX, OBJ) এক গ্রামে জোড়া দিয়ে ফোনের জন্য হালকা করে।
// Usage (run from a folder that has three, @gltf-transform/{core,functions,extensions} and meshoptimizer installed):
//   node pack.mjs --out ../models [--simplify 0.5] [--tex 1024] [--cell 0.5] [--place layout.json] file1.glb file2.fbx ...
// Output in --out: village.glb (meshopt-compressed), ground.bin + water.bin (height grid, cm),
// village.json (what the game reads) and objects.json (named parts with their positions, to place homes and shops).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { NodeIO, Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, prune, weld, flatten, join, simplify, reorder, quantize, mergeDocuments, getBounds, resample, instance, palette } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';

// ---------- args ----------
const argv = process.argv.slice(2), opt = { out: 'models', simplify: 0.6, tex: 1024, cell: 0.5, place: null, error: 0.002 };
const files = [];
for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (a.startsWith('--')) opt[a.slice(2)] = argv[++i]; else files.push(a); }
opt.simplify = Number(opt.simplify); opt.tex = Number(opt.tex); opt.cell = Number(opt.cell); opt.error = Number(opt.error);
if (!files.length) { console.error('no input files'); process.exit(1); }
fs.mkdirSync(opt.out, { recursive: true });
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const credits = [];
const place = opt.place ? JSON.parse(fs.readFileSync(opt.place, 'utf8')) : {};

// ---------- FBX / OBJ through three.js -> GLB ----------
async function viaThree(file) {
  globalThis.self = globalThis; globalThis.window = globalThis;
  globalThis.FileReader = class { readAsArrayBuffer(b) { b.arrayBuffer().then((r) => { this.result = r; this.onloadend && this.onloadend(); this.onload && this.onload({ target: this }); }); } readAsDataURL(b) { b.arrayBuffer().then((r) => { this.result = 'data:' + (b.type || 'application/octet-stream') + ';base64,' + Buffer.from(r).toString('base64'); this.onloadend && this.onloadend(); }); } };
  const THREE = await import('three');
  const { GLTFExporter } = await import('three/examples/jsm/exporters/GLTFExporter.js');
  const ext = path.extname(file).toLowerCase();
  let root;
  if (ext === '.obj') {
    const { OBJLoader } = await import('three/examples/jsm/loaders/OBJLoader.js');
    root = new OBJLoader().parse(fs.readFileSync(file, 'utf8'));
  } else {
    const { FBXLoader } = await import('three/examples/jsm/loaders/FBXLoader.js');
    // textures are re-attached below from the files next to the model, since node cannot decode images here
    THREE.TextureLoader.prototype.load = function () { const t = new THREE.Texture(); return t; };
    const buf = fs.readFileSync(file);
    root = new FBXLoader().parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), path.dirname(file) + '/');
  }
  // FBX is usually in centimetres
  if (ext === '.fbx') { const b = new THREE.Box3().setFromObject(root), s = b.getSize(new THREE.Vector3()); if (Math.max(s.x, s.z) > 2000) root.scale.multiplyScalar(0.01); }
  root.traverse((o) => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; o.material = ms.map((m) => { const n = new THREE.MeshStandardMaterial({ name: m.name, color: m.color || 0xffffff, transparent: m.transparent, opacity: m.opacity ?? 1, side: m.side }); return n; }); if (o.material.length === 1) o.material = o.material[0]; } });
  const glb = await new GLTFExporter().parseAsync(root, { binary: true });
  return io.readBinary(new Uint8Array(glb));
}

async function readAny(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === '.glb' || ext === '.gltf') return io.read(file);
  if (ext === '.fbx' || ext === '.obj') return viaThree(file);
  throw new Error('unsupported: ' + file);
}

// ---------- merge ----------
const doc = new Document(); doc.createBuffer();
let mainScene = doc.createScene('village');
for (const f of files) {
  const src = await readAny(f);
  const ex = src.getRoot().getAsset().extras || {}; if (ex.title || ex.author) credits.push({ title: ex.title, author: ex.author, license: ex.license, source: ex.source });
  const map = mergeDocuments(doc, src);
  const key = path.basename(f).replace(/\.[^.]+$/, '');
  const holder = doc.createNode(key);
  const T = place[key] || place[path.basename(f)] || {};
  if (T.pos) holder.setTranslation(T.pos); if (T.scale) holder.setScale(Array.isArray(T.scale) ? T.scale : [T.scale, T.scale, T.scale]);
  if (T.rotY) holder.setRotation([0, Math.sin(T.rotY / 2), 0, Math.cos(T.rotY / 2)]);
  for (const s of src.getRoot().listScenes()) { const ms = map.get(s); for (const n of ms.listChildren()) holder.addChild(n); ms.dispose(); }
  mainScene.addChild(holder);
  console.log('merged', f);
}
for (const s of doc.getRoot().listScenes()) if (s !== mainScene) s.dispose();
doc.getRoot().setDefaultScene(mainScene);
const buffers = doc.getRoot().listBuffers(); for (let i = 1; i < buffers.length; i++) { for (const a of doc.getRoot().listAccessors()) if (a.getBuffer() === buffers[i]) a.setBuffer(buffers[0]); buffers[i].dispose(); }

// ---------- list named parts (to place homes, mosque, shops) ----------
const objects = [];
for (const n of mainScene.listChildren()) (function walk(node, depth) {
  if (node.getMesh() || depth <= 2) { try { const b = getBounds(node); if (isFinite(b.min[0])) objects.push({ name: node.getName(), center: b.min.map((v, i) => +((v + b.max[i]) / 2).toFixed(2)), size: b.max.map((v, i) => +(v - b.min[i]).toFixed(2)) }); } catch (e) { /* empty */ } }
  if (depth < 4) for (const c of node.listChildren()) walk(c, depth + 1);
})(n, 0);

// ---------- bake height grid from the merged meshes (before names are lost) ----------
const before = stats(doc);
const W = /water|river|pond|lake|nodi|nodi|jol|pukur/i, SKIP = /leaf|leaves|foliage|grass_blade|plant|flower|canopy|cloud|sky|bird|smoke|rope|wire|cable/i;
const bb = getBounds(mainScene), cell = opt.cell;
const minX = Math.floor(bb.min[0]) - 2, minZ = Math.floor(bb.min[2]) - 2;
const nx = Math.ceil((bb.max[0] + 2 - minX) / cell), nz = Math.ceil((bb.max[2] + 2 - minZ) / cell);
if (nx * nz > 9e6) console.warn('very large grid', nx, nz, '- use a bigger --cell');
const ground = new Float32Array(nx * nz).fill(1e9), water = new Float32Array(nx * nz).fill(-1e9);
const walls = []; let tris = 0;
// floor = the lowest flat surface in each cell (a road under a tunnel roof stays walkable);
// steep faces that stand in the way of a person on that floor make the cell a wall
for (const node of listMeshNodes(mainScene)) {
  const M = node.getWorldMatrix(), name = node.getName() + ' ' + node.getMesh().getName();
  for (const prim of node.getMesh().listPrimitives()) {
    if (prim.getMode() !== 4) continue;
    const mname = prim.getMaterial()?.getName() || '';
    const isW = W.test(name) || W.test(mname); if (!isW && (SKIP.test(name) || SKIP.test(mname))) continue;
    const pos = prim.getAttribute('POSITION'), idx = prim.getIndices();
    const n = idx ? idx.getCount() : pos.getCount(), v = [0, 0, 0];
    const P = (k) => { pos.getElement(k, v); return [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]]; };
    for (let t = 0; t + 2 < n; t += 3) {
      const a = P(idx ? idx.getScalar(t) : t), b = P(idx ? idx.getScalar(t + 1) : t + 1), c = P(idx ? idx.getScalar(t + 2) : t + 2);
      tris++;
      if (isW) { raster(water, a, b, c, true); continue; }
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
      const cx = uy * vz - uz * vy, cy = uz * vx - ux * vz, cz = ux * vy - uy * vx, L = Math.hypot(cx, cy, cz) || 1;
      if (Math.abs(cy / L) > 0.55) raster(ground, a, b, c, false); else walls.push(a, b, c);
    }
  }
}
// second pass: walls between knee and head height above the floor block the cell
const blocked = new Uint8Array(nx * nz);
for (let k = 0; k < walls.length; k += 3) {
  const a = walls[k], b = walls[k + 1], c = walls[k + 2];
  const lo = Math.min(a[1], b[1], c[1]), hi = Math.max(a[1], b[1], c[1]);
  const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - minX) / cell)), x1 = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - minX) / cell));
  const z0 = Math.max(0, Math.floor((Math.min(a[2], b[2], c[2]) - minZ) / cell)), z1 = Math.min(nz - 1, Math.floor((Math.max(a[2], b[2], c[2]) - minZ) / cell));
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    const f = ground[j * nx + i]; if (f > 1e8) continue;
    if (hi > f + 0.45 && lo < f + 1.7 && segNear(i, j, a, b, c)) blocked[j * nx + i] = 1;
  }
}
for (let i = 0; i < ground.length; i++) if (ground[i] > 1e8) ground[i] = -1e9;
// cells nothing covered (holes) take the lowest neighbour level so the visitor does not fall forever
let lowest = 1e9; for (const h of ground) if (h > -1e8 && h < lowest) lowest = h; if (lowest > 1e8) lowest = 0;
for (let i = 0; i < ground.length; i++) if (ground[i] < -1e8) ground[i] = 320; // outside the model: marked as a hole (no floor)
for (let i = 0; i < ground.length; i++) if (blocked[i]) ground[i] += 2.5;
const g16 = Int16Array.from(ground, (h) => Math.max(-32000, Math.min(32000, Math.round(h * 100))));
const hasWater = water.some((h) => h > -1e8);
const w16 = Int16Array.from(water, (h) => (h < -1e8 ? -32768 : Math.round(h * 100)));
fs.writeFileSync(path.join(opt.out, 'ground.bin'), Buffer.from(g16.buffer));
if (hasWater) fs.writeFileSync(path.join(opt.out, 'water.bin'), Buffer.from(w16.buffer));

// ---------- optimise ----------
await doc.transform(dedup(), instance({ min: 5 }), ...(opt.palette ? [palette({ min: 5 })] : []), flatten(), join(), weld(), resample(), prune());
if (opt.simplify < 1) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: opt.simplify, error: opt.error, lockBorder: !!opt.lock }), weld());
await doc.transform(prune());
resizeTextures(doc, opt.tex);

// ---------- compress and write ----------
await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize({ pattern: /^(TEXCOORD|NORMAL|TANGENT|COLOR)/ }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
await io.write(path.join(opt.out, 'village.glb'), doc);
const meta = { model: 'village.glb', field: { minX, minZ, cell, nx, nz, ground: 'ground.bin', water: hasWater ? 'water.bin' : null }, spawn: place.spawn || [(bb.min[0] + bb.max[0]) / 2, (bb.min[2] + bb.max[2]) / 2], bounds: bb, credits, ...(place.props ? { props: place.props } : {}), ...(place.seams ? { seams: place.seams } : {}), built: new Date().toISOString() };
fs.writeFileSync(path.join(opt.out, 'village.json'), JSON.stringify(meta, null, 1));
fs.writeFileSync(path.join(opt.out, 'objects.json'), JSON.stringify(objects, null, 1));
const after = stats(doc), size = fs.statSync(path.join(opt.out, 'village.glb')).size;
console.log(JSON.stringify({ before, after, glbMB: +(size / 1048576).toFixed(2), grid: [nx, nz], bakedTris: tris, water: hasWater, objects: objects.length }));

// ---------- helpers ----------
function* listMeshNodes(scene) { const st = [...scene.listChildren()]; while (st.length) { const n = st.pop(); if (n.getMesh()) yield n; st.push(...n.listChildren()); } }
function stats(d) {
  let t = 0, v = 0; for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const i = p.getIndices(); t += (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; v += p.getAttribute('POSITION').getCount(); }
  return { meshes: d.getRoot().listMeshes().length, materials: d.getRoot().listMaterials().length, textures: d.getRoot().listTextures().length, tris: Math.round(t), verts: v };
}
function raster(F, a, b, c, useMax = true) {
  const x0 = Math.max(0, Math.floor((Math.min(a[0], b[0], c[0]) - minX) / cell)), x1 = Math.min(nx - 1, Math.floor((Math.max(a[0], b[0], c[0]) - minX) / cell));
  const z0 = Math.max(0, Math.floor((Math.min(a[2], b[2], c[2]) - minZ) / cell)), z1 = Math.min(nz - 1, Math.floor((Math.max(a[2], b[2], c[2]) - minZ) / cell));
  const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
  if (Math.abs(d) < 1e-9) { // vertical wall: mark its top along the cells it crosses
    return;
  }
  for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) {
    const px = minX + (i + 0.5) * cell, pz = minZ + (j + 0.5) * cell;
    const l1 = ((b[2] - c[2]) * (px - c[0]) + (c[0] - b[0]) * (pz - c[2])) / d, l2 = ((c[2] - a[2]) * (px - c[0]) + (a[0] - c[0]) * (pz - c[2])) / d, l3 = 1 - l1 - l2;
    const e = -0.02;
    if (l1 < e || l2 < e || l3 < e) continue;
    const y = l1 * a[1] + l2 * b[1] + l3 * c[1];
    const k = j * nx + i; if (useMax ? y > F[k] : y < F[k]) F[k] = y;
  }
}
function segNear(i, j, a, b, c) {
  const px = minX + (i + 0.5) * cell, pz = minZ + (j + 0.5) * cell;
  for (const [p, q] of [[a, b], [b, c], [c, a]]) { const dx = q[0] - p[0], dz = q[2] - p[2], L = dx * dx + dz * dz; const t = L > 0 ? Math.max(0, Math.min(1, ((px - p[0]) * dx + (pz - p[2]) * dz) / L)) : 0; if (Math.hypot(p[0] + dx * t - px, p[2] + dz * t - pz) < cell * 0.75) return true; }
  return false;
}
function resizeTextures(d, max) {
  const py = 'import sys,io\nfrom PIL import Image\nm=int(sys.argv[1]);d=sys.stdin.buffer.read();im=Image.open(io.BytesIO(d));fmt=(im.format or "PNG").upper()\nif max(im.size)>m:\n im.thumbnail((m,m),Image.LANCZOS)\nb=io.BytesIO()\nop=im.mode in("RGB","L","CMYK") or (im.mode in("RGBA","LA") and im.getchannel("A").getextrema()[0]==255)\nif fmt in("JPEG","JPG") or op:\n im.convert("RGB").save(b,"JPEG",quality=82,optimize=True);t="image/jpeg"\nelse:\n im.save(b,"PNG",optimize=True);t="image/png"\nsys.stdout.write(t+"\\n");sys.stdout.flush();sys.stdout.buffer.write(b.getvalue())';
  // normal and roughness maps matter less on a phone screen: half size
  const detail = new Set();
  for (const m of d.getRoot().listMaterials()) for (const x of [m.getNormalTexture(), m.getMetallicRoughnessTexture(), m.getOcclusionTexture()]) if (x) detail.add(x);
  for (const t of d.getRoot().listTextures()) {
    const img = t.getImage(); if (!img) continue;
    try {
      const out = execFileSync('python3', ['-I', '-c', py, String(detail.has(t) ? Math.max(256, max >> 1) : max)], { input: Buffer.from(img), maxBuffer: 256 << 20 });
      const nl = out.indexOf(10), mime = out.subarray(0, nl).toString();
      const data = out.subarray(nl + 1);
      if (data.length < img.byteLength) { t.setImage(new Uint8Array(data)); t.setMimeType(mime); }
    } catch (e) { console.warn('texture skipped', t.getName(), e.message.slice(0, 80)); }
  }
}
