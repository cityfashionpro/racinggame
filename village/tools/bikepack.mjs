// মোটরবাইকের মডেল (Jamie Hamel-Smith-এর তিন সিলিন্ডারের নেকেড বাইক) ফোনের জন্য হালকা করা।
// মূল মডেলে ৫৭৪টা টুকরো আর সাড়ে পাঁচ লাখ ত্রিভুজ; এখানে চারটা চলমান অংশে ভাগ করে জোড়া দেওয়া হয়:
// শরীর, হ্যান্ডেল-ফর্ক (স্টিয়ারিং অক্ষে ঘোরে), সামনের চাকা আর পেছনের চাকা (নিজের অক্ষে ঘোরে)।
// রং থাকে প্রতিটা বিন্দুতে, তাই প্রতি অংশে তিনটা উপাদান: রং, ধাতু আর কালো রাবার-প্লাস্টিক।
// সামনের দিক +z, মাটি y=0, দুই চাকার মাঝখান মূলবিন্দু, মাপ মিটারে।
// usage: node bikepack.mjs scene.gltf out.glb
import fs from 'fs';
import { NodeIO, Document, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, simplifyPrimitive } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const [inp, out] = process.argv.slice(2);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const src = await io.read(inp);

// size: the real bike is about 2.06 m long
const all = getBounds(src.getRoot().listScenes()[0]);
const S = 2.06 / (all.max[2] - all.min[2]);
// pivots in source units: axles and the steering head bearings
const FRONT_AXLE = [0, 47.95, -117.7], REAR_AXLE = [0, 49.7, 117.7], HEAD_LO = [0, 125.3, -74.7], HEAD_HI = [0, 155.4, -61.3];
const MID_Z = (FRONT_AXLE[2] + REAR_AXLE[2]) / 2;
// source (cm, front -z) to bike space (m, front +z, origin on the ground between the axles)
const toBike = (p) => [-p[0] * S, (p[1] - all.min[1]) * S, -(p[2] - MID_Z) * S];
const fA = toBike(FRONT_AXLE), rA = toBike(REAR_AXLE), hL = toBike(HEAD_LO), hH = toBike(HEAD_HI);

const FRONT_WHEEL = /front tire surface|front rim|valve stem$|front rotor|fromt rotor|front +abs sensor ring|front abs ring/;
const REAR_WHEEL = /rear tire surface|rear wheel geometry|rear sprocket|rear rotor|sprocket nuts|sprocket studs|rear abs (ring spacers|sensor ring|bolts)|valve stem\.001/;
const groupOf = (path) => {
  if (path.includes('head stem')) return FRONT_WHEEL.test(path) ? 'wheelF' : 'steer';
  return REAR_WHEEL.test(path) ? 'wheelR' : 'body';
};
const PIVOT = { body: [0, 0, 0], steer: hL, wheelF: fA, wheelR: rA };
const classOf = (m) => {
  const n = m.getName();
  if (/Glass|Brake_Fluid|Milky/.test(n)) return null; // see-through bits are not worth their cost
  if (/Paint$|Red_Plastic|Anodized|Forks|Shock_Coil|Coolant|Brass|Headers|SMD|PCB|Projector|Caliper_Spring/.test(n) && !/Flat_Black|Black_Paint/.test(n)) return 'paint';
  if ((m.getMetallicFactor() > 0.4 && m.getBaseColorFactor()[0] > 0.1) || /Chrome|Chain|Aluminum|Engine_Bolt|Dull_Metal/.test(n)) return 'metal';
  return 'black';
};
const lin = (c) => c; // the source colours are already linear factors

// gather triangles per group and class
const acc = {};
let dropped = 0;
for (const node of src.getRoot().listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue;
  let path = [], q = node; while (q) { path.unshift(q.getName()); q = q.getParentNode(); }
  const p0 = path.join('/'), g = groupOf(p0);
  const b = getBounds(node), size = Math.max(...b.max.map((v, i) => v - b.min[i]));
  if (size < 3.5) { dropped++; continue; } // tiny bolts and clips vanish at game distance
  const M = node.getWorldMatrix();
  for (const prim of mesh.listPrimitives()) {
    const mat = prim.getMaterial(); const cls = mat ? classOf(mat) : 'black'; if (!cls) continue;
    const col = mat ? mat.getBaseColorFactor() : [0.2, 0.2, 0.2, 1];
    const P = prim.getAttribute('POSITION'), N = prim.getAttribute('NORMAL'), I = prim.getIndices();
    const k = g + ':' + cls; const A = (acc[k] ||= { P: [], N: [], C: [], I: [] }); const base = A.P.length / 3;
    const v = [0, 0, 0], n = [0, 0, 0];
    for (let i = 0; i < P.getCount(); i++) {
      P.getElement(i, v); const w = [M[0] * v[0] + M[4] * v[1] + M[8] * v[2] + M[12], M[1] * v[0] + M[5] * v[1] + M[9] * v[2] + M[13], M[2] * v[0] + M[6] * v[1] + M[10] * v[2] + M[14]];
      const bp = toBike(w), pv = PIVOT[g]; A.P.push(bp[0] - pv[0], bp[1] - pv[1], bp[2] - pv[2]);
      if (N) { N.getElement(i, n); const wn = [M[0] * n[0] + M[4] * n[1] + M[8] * n[2], M[1] * n[0] + M[5] * n[1] + M[9] * n[2], M[2] * n[0] + M[6] * n[1] + M[10] * n[2]]; const l = Math.hypot(...wn) || 1; A.N.push(-wn[0] / l, wn[1] / l, -wn[2] / l); } else A.N.push(0, 1, 0);
      A.C.push(lin(col[0]), lin(col[1]), lin(col[2]));
    }
    const ix = I ? I.getArray() : Array.from({ length: P.getCount() }, (_, i) => i);
    // the x and z flips keep the winding (a half turn about y), so triangles stay as they are
    for (let i = 0; i < ix.length; i++) A.I.push(base + ix[i]);
  }
}

// a new, small document. No normals: the simplifier can only join triangles whose corners are shared, and
// the hard edges of a machine look right flat-shaded anyway (three.js shades a mesh without normals flat).
const doc = new Document(); const buf = doc.createBuffer(); const scene = doc.createScene('bike');
const mats = {
  paint: doc.createMaterial('bike_paint').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0.1).setRoughnessFactor(0.3),
  metal: doc.createMaterial('bike_metal').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0.85).setRoughnessFactor(0.35),
  black: doc.createMaterial('bike_black').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0).setRoughnessFactor(0.6),
};
const RATIO = { body: 0.035, steer: 0.05, wheelF: 0.03, wheelR: 0.03 };
const nodes = {};
for (const g of ['body', 'steer', 'wheelF', 'wheelR']) {
  const node = doc.createNode(g); const mesh = doc.createMesh(g); node.setMesh(mesh); nodes[g] = node;
  for (const cls of ['paint', 'metal', 'black']) {
    const A = acc[g + ':' + cls]; if (!A || !A.I.length) continue;
    const a = (t, arr) => doc.createAccessor().setType(t).setArray(arr).setBuffer(buf);
    const prim = doc.createPrimitive().setAttribute('POSITION', a('VEC3', new Float32Array(A.P)))
      .setAttribute('COLOR_0', a('VEC3', new Float32Array(A.C))).setIndices(a('SCALAR', new Uint32Array(A.I))).setMaterial(mats[cls]);
    mesh.addPrimitive(prim);
  }
}
await doc.transform(weld({ tolerance: 0.0004 }));
for (const g in nodes) for (const p of nodes[g].getMesh().listPrimitives()) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: RATIO[g], error: 0.012, lockBorder: false });
// hierarchy: bike > body, steer (at the head bearing) > front wheel (at the axle), rear wheel (at its axle)
const root = doc.createNode('bike'); scene.addChild(root);
root.addChild(nodes.body);
nodes.steer.setTranslation(hL); root.addChild(nodes.steer);
nodes.wheelF.setTranslation([fA[0] - hL[0], fA[1] - hL[1], fA[2] - hL[2]]); nodes.steer.addChild(nodes.wheelF);
nodes.wheelR.setTranslation(rA); root.addChild(nodes.wheelR);
const axis = [hH[0] - hL[0], hH[1] - hL[1], hH[2] - hL[2]], al = Math.hypot(...axis);
root.setExtras({ steerAxis: axis.map((v) => v / al), wheelR: (all.max[1] - all.min[1]) * 0 + fA[1], wheelbase: fA[2] - rA[2], scale: S });
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);
let tris = 0; const per = {}; for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const t = p.getIndices().getCount() / 3; tris += t; per[m.getName()] = (per[m.getName()] || 0) + t; }
console.log('scale', S.toFixed(5), 'front axle', fA.map((v) => v.toFixed(3)), 'rear axle', rA.map((v) => v.toFixed(3)), 'head', hL.map((v) => v.toFixed(3)), 'axis', axis.map((v) => (v / al).toFixed(3)));
console.log('dropped tiny parts', dropped, 'triangles', tris, JSON.stringify(per), 'bytes', fs.statSync(out).size);
