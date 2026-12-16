// মানুষের মডেল (Joe) ফোনের জন্য হালকা করা আর হাঁটা-দৌড়ানো-সাঁতারের জন্য একটা সাদা-সিধে কঙ্কাল (skin) বসানো।
// মূল ফাইলে কোনো কঙ্কাল বা অ্যানিমেশন নেই, তাই হাড়গুলো এখানে মাপ দেখে বসানো হয় আর প্রতিটা বিন্দুর ওজন
// কাছের হাড় থেকে দূরত্ব দেখে ঠিক হয়। খেলা নিজেই হাড় ঘুরিয়ে হাঁটায়।
// usage: node joepack.mjs scene.gltf out.glb [--ratio 0.2] [--tex 512]
import fs from 'fs'; import { execFileSync } from 'child_process';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { clearNodeTransform, weld, prune, dedup, simplifyPrimitive, transformMesh, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const a = process.argv.slice(2), inp = a[0], out = a[1];
const opt = { tex: 512, height: 1.75 };
for (let i = 2; i < a.length; i += 2) opt[a[i].slice(2)] = +a[i + 1];
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp), root = doc.getRoot(), scene = root.listScenes()[0];

// 1. every mesh into world space (metres, +y up, facing +z), one node each
const parts = [];
scene.traverse((n) => { if (n.getMesh()) parts.push([n, n.getWorldMatrix()]); });
const body = doc.createNode('Joe');
for (const [n, W] of parts) { const m = n.getMesh(); transformMesh(m, W); n.setMesh(null); const k = doc.createNode(m.getName()).setMesh(m); body.addChild(k); }
for (const c of scene.listChildren()) c.dispose();
scene.addChild(body);
// scale to the wanted height, feet on y = 0
let ymin = 1e9, ymax = -1e9;
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const A = p.getAttribute('POSITION'); for (let i = 0; i < A.getCount(); i++) { const y = A.getElement(i, [])[1]; ymin = Math.min(ymin, y); ymax = Math.max(ymax, y); } }
const S = opt.height / (ymax - ymin);
for (const m of root.listMeshes()) transformMesh(m, [S, 0, 0, 0, 0, S, 0, 0, 0, 0, S, 0, 0, -ymin * S, 0, 1]);
console.log('height', (ymax - ymin).toFixed(3), '-> scale', S.toFixed(3));

// 2. fewer triangles: the face and the arms carry most of the 53k
// kept fairly detailed: this is the one person seen up close (about 26k triangles in all)
const RATIO = { Face: 0.32, Arms_Torso: 0.3, Arms_Hand: 0.4, Legs_Legs: 0.55, Hair: 0.6, Shoes: 0.45, Shorts: 0.65, TShirt: 1, Eyes: 0.4, Mouth: 0.12, Legs_Feet: 0.5 };
await doc.transform(weld(), dedup());
for (const m of root.listMeshes()) {
  const key = Object.keys(RATIO).find((k) => m.getName().startsWith(k));
  for (const p of m.listPrimitives()) {
    for (const k of ['TANGENT', 'TEXCOORD_1']) { const at = p.getAttribute(k); if (at) { p.setAttribute(k, null); } }
    const r = key ? RATIO[key] : 0.4;
    if (r < 1) simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: r, error: /Hair|Mouth/.test(m.getName()) ? 0.01 : 0.002, lockBorder: !/Hair|Mouth/.test(m.getName()) });
  }
}

// 3. textures: colour and the fabric/skin normal maps (they carry the creases and pores), sized by how much they show
for (const mat of root.listMaterials()) {
  for (const t of [mat.getMetallicRoughnessTexture(), mat.getOcclusionTexture()]) if (t) t.dispose();
  mat.setMetallicRoughnessTexture(null).setOcclusionTexture(null);
  if (/Hair/.test(mat.getName())) mat.setMetallicFactor(0).setRoughnessFactor(0.8); // the original's metal hair reads grey without a sky map
  const nm = mat.getName(), size = /Face/.test(nm) ? opt.tex * 2 : /Torso|Hand|Legs|Shorts|T-shirt/.test(nm) ? opt.tex : opt.tex / 2;
  for (const [tx, normal] of [[mat.getBaseColorTexture(), false], [mat.getNormalTexture(), true]]) {
    if (!tx) continue;
    const alpha = !normal && mat.getAlphaMode() !== 'OPAQUE';
    const img = sharp(Buffer.from(tx.getImage())).resize(normal ? Math.min(size, 512) : size, normal ? Math.min(size, 512) : size, { fit: 'fill' });
    const b = alpha ? await img.png({ compressionLevel: 9 }).toBuffer() : await img.jpeg({ quality: normal ? 90 : 86 }).toBuffer();
    tx.setImage(new Uint8Array(b)).setMimeType(alpha ? 'image/png' : 'image/jpeg').setURI('');
  }
  if (mat.getNormalTexture()) mat.setNormalScale(1);
}

// 4. a simple skeleton, in the model's own pose (arms angled down, facing +z)
const H = opt.height / 1.721; // the joint heights below were measured on the 1.721 m original
const J = {
  hips: [null, [0, 0.95, 0]], spine: ['hips', [0, 1.13, 0]], chest: ['spine', [0, 1.33, 0]], neck: ['chest', [0, 1.47, 0]], head: ['neck', [0, 1.56, 0.02]],
};
for (const [s, n] of [[-1, 'L'], [1, 'R']]) {
  Object.assign(J, {
    ['arm' + n]: ['chest', [s * 0.175, 1.40, -0.01]], ['fore' + n]: ['arm' + n, [s * 0.30, 1.17, -0.01]], ['hand' + n]: ['fore' + n, [s * 0.415, 0.97, 0.0]], ['tip' + n]: ['hand' + n, [s * 0.49, 0.86, 0.0]],
    ['leg' + n]: ['hips', [s * 0.10, 0.91, 0]], ['shin' + n]: ['leg' + n, [s * 0.11, 0.49, 0]], ['foot' + n]: ['shin' + n, [s * 0.11, 0.09, -0.02]], ['toe' + n]: ['foot' + n, [s * 0.11, 0.03, 0.15]],
  });
}
J.top = ['head', [0, 1.72, 0.02]];
for (const k in J) J[k][1] = J[k][1].map((v, i) => (i === 1 ? v * H : v * H));
const names = Object.keys(J), idx = Object.fromEntries(names.map((n, i) => [n, i]));
const nodes = {};
for (const n of names) {
  const [par, w] = J[n], pw = par ? J[par][1] : [0, 0, 0];
  nodes[n] = doc.createNode(n).setTranslation([w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]]);
  if (par) nodes[par].addChild(nodes[n]); else body.addChild(nodes[n]);
}
const skin = doc.createSkin('joe').setSkeleton(nodes.hips);
const ibm = new Float32Array(names.length * 16);
names.forEach((n, i) => { const w = J[n][1]; skin.addJoint(nodes[n]); ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -w[0], -w[1], -w[2], 1], i * 16); });
skin.setInverseBindMatrices(doc.createAccessor('ibm').setType('MAT4').setArray(ibm).setBuffer(root.listBuffers()[0]));
// segments a vertex can belong to (end points), and who may share its weight
const SEG = {
  hips: ['hips', 'spine'], spine: ['spine', 'chest'], chest: ['chest', 'neck'], neck: ['neck', 'head'], head: ['head', 'top'],
  armL: ['armL', 'foreL'], foreL: ['foreL', 'handL'], handL: ['handL', 'tipL'], armR: ['armR', 'foreR'], foreR: ['foreR', 'handR'], handR: ['handR', 'tipR'],
  legL: ['legL', 'shinL'], shinL: ['shinL', 'footL'], footL: ['footL', 'toeL'], legR: ['legR', 'shinR'], shinR: ['shinR', 'footR'], footR: ['footR', 'toeR'],
};
const segs = Object.keys(SEG);
const near = Object.fromEntries(segs.map((s) => [s, new Set([s, J[s][0], ...segs.filter((t) => J[t][0] === s)].filter((t) => t && SEG[t]))]));
function dSeg(p, s) {
  const A = J[SEG[s][0]][1], B = J[SEG[s][1]][1];
  const ab = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], ap = [p[0] - A[0], p[1] - A[1], p[2] - A[2]];
  const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / (ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2)));
  return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
}
// which part of the body a mesh may use (keeps a hand from sticking to a thigh)
const allow = (mesh, p) => {
  if (/Face|Hair|Eyes|Mouth/.test(mesh)) return ['neck', 'head', 'chest'];
  if (/Hand/.test(mesh)) return p[0] < 0 ? ['foreL', 'handL'] : ['foreR', 'handR'];
  if (/Legs|Feet|Shoes/.test(mesh)) return p[0] < 0 ? ['legL', 'shinL', 'footL'] : ['legR', 'shinR', 'footR'];
  if (/Shorts/.test(mesh)) return ['hips', 'spine', 'legL', 'legR'];
  return ['hips', 'spine', 'chest', 'neck', 'armL', 'foreL', 'armR', 'foreR'];
};
const buf = root.listBuffers()[0];
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  const A = p.getAttribute('POSITION'), n = A.getCount();
  const jt = new Uint8Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const v = A.getElement(i, []), ok = allow(m.getName(), v);
    let best = ok[0], bd = 1e9; for (const s of ok) { const d = dSeg(v, s); if (d < bd) { bd = d; best = s; } }
    // blend across each joint by where the point sits along its bone, not by raw distance: no hard creases at the shoulder
    const w = new Map(), [a0, b0] = SEG[best], A0 = J[a0][1], B0 = J[b0][1], ab = [B0[0] - A0[0], B0[1] - A0[1], B0[2] - A0[2]], len = Math.hypot(...ab);
    const u = ((v[0] - A0[0]) * ab[0] + (v[1] - A0[1]) * ab[1] + (v[2] - A0[2]) * ab[2]) / len;
    const BL = /arm|leg/.test(best) ? 0.07 : 0.05, ss = (e0, e1, x) => { const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0))); return t * t * (3 - 2 * t); };
    const par = J[best][0], kid = segs.find((t) => J[t][0] === best && ok.includes(t) && SEG[t][0] === b0);
    let ws = 1;
    if (par && SEG[par] && ok.includes(par) && u < BL) { const k = ss(-BL, BL, u); w.set(par, 1 - k); ws = k; }
    if (kid && u > len - BL) { const k = ss(-BL, BL, u - len); w.set(kid, (w.get(kid) || 0) + ws * k); ws *= 1 - k; }
    w.set(best, (w.get(best) || 0) + ws);
    const cand = [...w].filter((e) => e[1] > 0.002).sort((x, y) => y[1] - x[1]).slice(0, 4), tot = cand.reduce((t, c) => t + c[1], 0);
    cand.forEach((c, k) => { jt[i * 4 + k] = idx[c[0]]; wt[i * 4 + k] = c[1] / tot; });
  }
  p.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(jt).setBuffer(buf));
  p.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(wt).setBuffer(buf));
}
for (const k of body.listChildren()) if (k.getMesh()) k.setSkin(skin);

await doc.transform(prune({ keepLeaves: true, keepAttributes: true }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);
let tris = 0; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) tris += p.getIndices().getCount() / 3;
console.log('triangles', tris, 'bytes', fs.statSync(out).size, 'joints', names.length);
