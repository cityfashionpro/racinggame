// পুলিশের গাড়ির মডেল (Mateusz Woliński-এর "Police car") ফোনের জন্য হালকা করা।
// শরীর, কাচ, ভেতরটা আর ছাদের বাতির খাঁচা এক অংশে; চারটা চাকার জন্য একটাই চাকা (খেলা চারবার বসায়);
// ছাদের বাতি দুই ভাগে, লাল আর নীল, যাতে খেলা পালা করে জ্বালাতে পারে। টেক্সচার ছোট JPEG।
// সামনের দিক +z, মাটি y=0, গাড়ির মাঝখান মূলবিন্দু, মাপ মিটারে (আসল ক্রাউন ভিক্টোরিয়ার মতো ৫.৩৯ মিটার লম্বা)।
// usage: node carpack.mjs scene.gltf texturesDir out.glb
import fs from 'fs';
import { NodeIO, Document, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const [inp, texDir, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const src = await io.read(inp);
const all = getBounds(src.getRoot().listScenes()[0]);
const S = 5.39 / (all.max[2] - all.min[2]);
// the body sits off-centre in x in the source; centre it between the wheels
const wheels = src.getRoot().listNodes().filter((n) => n.getMesh() && /Wheel\.(Ft|Bk)\.[LR](_0)?$/.test(n.getName()));
const wb = wheels.map((n) => getBounds(n));
const cx = (Math.min(...wb.map((b) => b.min[0])) + Math.max(...wb.map((b) => b.max[0]))) / 2;
const cz = (Math.min(...wb.map((b) => b.min[2])) + Math.max(...wb.map((b) => b.max[2]))) / 2;
const toCar = (p) => [(p[0] - cx) * S, (p[1] - all.min[1]) * S, (p[2] - cz) * S];

const acc = {}; // key -> {P, U, I}
const add = (key, prim, M, pivot = [0, 0, 0], filter = null) => {
  const P = prim.getAttribute('POSITION'), T = prim.getAttribute('TEXCOORD_0'), I = prim.getIndices().getArray();
  const pts = []; const v = [0, 0, 0], t = [0, 0];
  for (let i = 0; i < P.getCount(); i++) { P.getElement(i, v); const w = [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]]; pts.push(toCar(w)); }
  for (let k = 0; k < I.length; k += 3) {
    const tri = [I[k], I[k + 1], I[k + 2]]; const c = [0, 1, 2].map((q) => (pts[tri[0]][q] + pts[tri[1]][q] + pts[tri[2]][q]) / 3);
    const kk = filter ? filter(c) : key; if (!kk) continue;
    const A = (acc[kk] ||= { P: [], U: [], I: [] });
    for (const i of tri) { A.P.push(pts[i][0] - pivot[0], pts[i][1] - pivot[1], pts[i][2] - pivot[2]); if (T) { T.getElement(i, t); A.U.push(t[0], t[1]); } else A.U.push(0, 0); A.I.push(A.I.length); }
  }
};
let wheelPos = [];
for (const n of src.getRoot().listNodes()) {
  const m = n.getMesh(); if (!m) continue; const M = n.getWorldMatrix(), name = n.getName();
  for (const prim of m.listPrimitives()) {
    const mat = prim.getMaterial().getName();
    if (/Wheel\.(Ft|Bk)\.[LR](_0)?$/.test(name)) {
      const b = getBounds(n), c = toCar([(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2]);
      wheelPos.push(c.map((x) => +x.toFixed(3)));
      if (/Ft\.L(_0)?$/.test(name)) add('wheel', prim, M, c); // one wheel is enough; the game places it four times
      continue;
    }
    if (mat === 'brake') continue;
    if (mat === 'roof_lights') { add(null, prim, M, [0, 0, 0], (c) => (c[0] < 0 ? 'lightA' : 'lightB')); continue; }
    add(mat, prim, M);
  }
}

const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene('police');
const jpg = async (file, size, q = 82) => { const b = await sharp(texDir + '/' + file).resize(size, size, { fit: 'fill' }).jpeg({ quality: q }).toBuffer(); return doc.createTexture(file).setImage(b).setMimeType('image/jpeg'); };
const sm = src.getRoot().listMaterials(); const srcMat = (n) => sm.find((m) => m.getName() === n);
const mats = {
  body: doc.createMaterial('car_body').setBaseColorTexture(await jpg('body_baseColor.png', 1024, 80)).setMetallicFactor(0.35).setRoughnessFactor(0.42),
  interior: doc.createMaterial('car_interior').setBaseColorTexture(await jpg('interior_baseColor.png', 256)).setMetallicFactor(0).setRoughnessFactor(0.8),
  glass: doc.createMaterial('car_glass').setBaseColorFactor([0.03, 0.035, 0.04, 0.55]).setAlphaMode('BLEND').setMetallicFactor(0.2).setRoughnessFactor(0.08),
  roof_light_bar: doc.createMaterial('car_lightbar').setBaseColorFactor([0.12, 0.12, 0.13, 1]).setMetallicFactor(0.3).setRoughnessFactor(0.4),
  lightA: doc.createMaterial('car_light_red').setBaseColorFactor([0.6, 0.05, 0.05, 1]).setEmissiveFactor([1, 0.05, 0.05]),
  lightB: doc.createMaterial('car_light_blue').setBaseColorFactor([0.05, 0.1, 0.6, 1]).setEmissiveFactor([0.1, 0.25, 1]),
  wheel: doc.createMaterial('car_wheel').setBaseColorTexture(await jpg('wheel_baseColor.png', 256)).setMetallicFactor(0.3).setRoughnessFactor(0.6),
};
const RATIO = { body: 0.06, interior: 0.3, glass: 0.25, roof_light_bar: 0.08, lightA: 0.3, lightB: 0.3, wheel: 0.03 };
const root = doc.createNode('police'); scene.addChild(root);
const meshFor = {};
for (const key of Object.keys(acc)) {
  const A = acc[key]; const a = (t, arr) => doc.createAccessor().setType(t).setArray(arr).setBuffer(buf);
  const prim = doc.createPrimitive().setAttribute('POSITION', a('VEC3', new Float32Array(A.P))).setAttribute('TEXCOORD_0', a('VEC2', new Float32Array(A.U))).setIndices(a('SCALAR', new Uint32Array(A.I))).setMaterial(mats[key]);
  const mesh = doc.createMesh(key).addPrimitive(prim); meshFor[key] = mesh;
}
await doc.transform(weld({ tolerance: 0.0002 }));
for (const key in meshFor) for (const p of meshFor[key].listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: RATIO[key], error: key === 'body' ? 0.004 : 0.01, lockBorder: false });
const body = doc.createNode('body'); root.addChild(body);
for (const key of ['body', 'interior', 'roof_light_bar', 'glass']) if (meshFor[key]) body.addChild(doc.createNode(key).setMesh(meshFor[key]));
root.addChild(doc.createNode('lightA').setMesh(meshFor.lightA)); root.addChild(doc.createNode('lightB').setMesh(meshFor.lightB));
root.addChild(doc.createNode('wheel').setMesh(meshFor.wheel)); // the game hides this one and copies it to the four places below
root.setExtras({ wheels: wheelPos, scale: S });
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);
let tris = 0; const per = {}; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const t = p.getIndices().getCount() / 3; tris += t; per[m.getName()] = t; }
console.log('scale', S.toFixed(4), 'wheels', JSON.stringify(wheelPos), 'triangles', tris, JSON.stringify(per), 'bytes', fs.statSync(out).size);
