// গাছের মডেল হালকা করা: দুই মাপের (কাছে/দূরে) একটি করে মেশ, পাতায় স্বচ্ছতা, মিটারে মাপা, গোড়া (0,0,0)-তে।
// usage: node treepack.mjs in.gltf out.glb [--unit 0.0254] [--lod0 0.5] [--lod1 0.12] [--tex 512] [--drop grass,Groundcover]
import fs from 'fs'; import { execFileSync } from 'child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { clearNodeTransform, flatten, join, weld, prune, dedup, simplify, getBounds, transformMesh, reorder, quantize } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const a = process.argv.slice(2), inp = a[0], out = a[1];
const opt = { unit: 0.0254, lod0: 0.5, lod1: 0.12, tex: 512, drop: 'grass,Groundcover' };
for (let i = 2; i < a.length; i += 2) opt[a[i].slice(2)] = isNaN(+a[i + 1]) ? a[i + 1] : +a[i + 1];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp), root = doc.getRoot(), scene = root.getDefaultScene() || root.listScenes()[0];
const drop = new RegExp(opt.drop.split(',').join('|'), 'i');
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) if (p.getMaterial() && drop.test(p.getMaterial().getName())) p.dispose();
const walk = (n) => { clearNodeTransform(n); n.listChildren().forEach(walk); };
scene.listChildren().forEach(walk);
await doc.transform(prune(), flatten(), join({ keepNamed: false }), weld(), dedup(), prune());
// meters, trunk base at the origin
const b = getBounds(scene), meshes = root.listMeshes();
const cx = (b.min[0] + b.max[0]) / 2, cz = (b.min[2] + b.max[2]) / 2, s = opt.unit;
const M = [s, 0, 0, 0, 0, s, 0, 0, 0, 0, s, 0, -cx * s, -b.min[1] * s, -cz * s, 1];
for (const m of meshes) transformMesh(m, M);
for (const m of root.listMaterials()) {
  m.setMetallicFactor(0).setRoughnessFactor(1).setEmissiveFactor([0, 0, 0]);
  for (const t of [m.getMetallicRoughnessTexture(), m.getOcclusionTexture(), m.getEmissiveTexture()]) if (t && t !== m.getBaseColorTexture()) t.dispose();
  m.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
  if (/leaf|leaves|foliage/i.test(m.getName())) m.setAlphaMode('MASK').setAlphaCutoff(0.5).setDoubleSided(true);
}
// one node per level of detail
const nodes = root.listNodes().filter((n) => n.getMesh());
const base = doc.createMesh('base'); for (const n of nodes) for (const p of n.getMesh().listPrimitives()) base.addPrimitive(p);
for (const n of nodes) n.dispose();
const lods = [];
for (const [name, r] of [['lod0', opt.lod0], ['lod1', opt.lod1]]) {
  const m = doc.createMesh(name);
  for (const p of base.listPrimitives()) {
    const q = p.clone(); m.addPrimitive(q);
  }
  lods.push([name, m, r]);
}
base.dispose();
const tmp = new Map();
for (const [name, m, r] of lods) {
  const n = doc.createNode(name).setMesh(m); scene.addChild(n);
}
// simplify each lod on its own (simplify() works per mesh)
for (const [name, m, r] of lods) {
  const d2 = doc; // simplifyPrimitive keeps texture seams
  const { simplifyPrimitive } = await import('@gltf-transform/functions');
  for (const p of m.listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error: name === 'lod0' ? 0.006 : 0.1, lockBorder: false });
}
await doc.transform(prune());
// textures: max size, bark as JPEG, leaf keeps its alpha as PNG
const py = 'import sys,io\nfrom PIL import Image\nm=int(sys.argv[1]);im=Image.open(io.BytesIO(sys.stdin.buffer.read()))\nif max(im.size)>m: im.thumbnail((m,m),Image.LANCZOS)\nb=io.BytesIO()\na=im.mode in("RGBA","LA","P") and im.convert("RGBA").getchannel("A").getextrema()[0]<255\nif a: im.convert("RGBA").save(b,"PNG",optimize=True);t="image/png"\nelse: im.convert("RGB").save(b,"JPEG",quality=82,optimize=True);t="image/jpeg"\nsys.stdout.write(t+"\\n");sys.stdout.flush();sys.stdout.buffer.write(b.getvalue())';
for (const t of root.listTextures()) { const o = execFileSync('python3', ['-I', '-c', py, String(opt.tex)], { input: Buffer.from(t.getImage()), maxBuffer: 1 << 27 }); const nl = o.indexOf(10); t.setImage(new Uint8Array(o.subarray(nl + 1))).setMimeType(o.subarray(0, nl).toString()); t.setURI(''); }
await doc.transform(reorder({ encoder: MeshoptEncoder }), quantize());
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
const tri = (m) => m.listPrimitives().reduce((s, p) => s + (p.getIndices() ? p.getIndices().getCount() : p.getAttribute('POSITION').getCount()) / 3, 0);
const bb = getBounds(scene);
await io.write(out, doc);
console.log(JSON.stringify({ size: bb, lods: lods.map(([n, m]) => [n, tri(m)]), kb: Math.round(fs.statSync(out).size / 1024) }));
