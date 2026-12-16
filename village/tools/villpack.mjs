// গ্রামবাসীদের মানুষের মডেল (Mike Alger-এর রিগ করা মানুষ) ফোনের জন্য হালকা করা আর পোশাকের টুকরো বানানো।
// মূল মডেলের জ্যাকেট, ভেতরের শার্ট, প্যান্ট, জুতো আর চুল আলাদা টুকরো হিসেবে থাকে; লুঙ্গি, পাঞ্জাবির ঝুল,
// শাড়ি, আঁচল, গামছা, টুপি, দাড়ি, খোঁপা আর ঘোমটা এখানে নতুন করে বানানো হয়। খেলা প্রতিটা মানুষের পোশাক
// অনুযায়ী টুকরোগুলো বেছে রং করে একটা মেশে জোড়া দেয়, তাই একজন মানুষ মানে একটা ড্র কল।
// কঙ্কাল Joe-র মতোই ২২টা হাড়ের, তাই হাঁটা-বসার একই কোড দুজনকেই নাড়ায়।
// usage: node villpack.mjs scene.gltf texture.jpeg out.glb out_atlas.jpg [--lo 1]
import fs from 'fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { weld, prune, simplifyPrimitive, transformMesh } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier, MeshoptDecoder } from 'meshoptimizer';
import sharp from 'sharp';
await MeshoptEncoder.ready; await MeshoptDecoder.ready; await MeshoptSimplifier.ready;
const [inp, texIn, out, atlasOut, ...rest] = process.argv.slice(2);
const LO = rest.includes('--lo');
const HEIGHT = 1.68, TEX = 1024, STRIP = 128, TH = TEX + STRIP; // atlas: the model's own texture on top, a strip of cloth tiles below
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });
const doc = await io.read(inp), root = doc.getRoot(), scene = root.listScenes()[0], buf = root.listBuffers()[0];
const skin0 = root.listSkins()[0], mj = skin0.listJoints().map((j) => j.getName());

// 1. which of our 22 bones each of the original 86 joints belongs to (fingers go to the hand, the shoulder to the chest)
const ours = (n) => {
  const side = /Left/.test(n) ? 'R' : 'L'; // the model faces +z, so its left hand is on +x, our "R"
  if (/HandThumb|HandIndex|HandMiddle|HandRing|HandPinky|Hand_/.test(n)) return 'hand' + side;
  if (/ForeArm/.test(n)) return 'fore' + side;
  if (/Shoulder/.test(n)) return 'chest';
  if (/Arm_/.test(n)) return 'arm' + side;
  if (/UpLeg/.test(n)) return 'leg' + side;
  if (/Leg_/.test(n)) return 'shin' + side;
  if (/Foot|Toe/.test(n)) return 'foot' + side;
  if (/Spine2/.test(n)) return 'chest';
  if (/Spine/.test(n)) return 'spine';
  if (/Neck/.test(n)) return 'neck';
  if (/Head|Eye/.test(n)) return 'head';
  return 'hips';
};
const JW = skin0.listJoints().map((j) => { const m = j.getWorldMatrix(); return [j.getName(), [m[12], m[13], m[14]]]; }); // before the nodes are moved
const wpos = (re) => JW.find((x) => re.test(x[0]))[1];

// 2. meshes into metres at the original pose, then scaled to a Bangladeshi man's height with the feet on y = 0
const parts = [];
scene.traverse((n) => { if (n.getMesh()) parts.push(n); });
const body = doc.createNode('Villager');
const names = { Object_7: 'skin', Object_9: 'bracelet', Object_11: 'jacket', Object_13: 'pants', Object_15: 'hair', Object_17: 'inner', Object_19: 'shoes' };
for (const n of parts) { const m = n.getMesh(); transformMesh(m, n.getWorldMatrix()); n.setMesh(null); n.setSkin(null); m.setName(names[n.getName()] || m.getName()); body.addChild(doc.createNode(m.getName()).setMesh(m)); }
for (const c of scene.listChildren()) c.dispose();
scene.addChild(body);
for (const m of root.listMeshes()) if (m.getName() === 'bracelet') m.dispose();
const top0 = wpos(/HeadTop/)[1];
let ymin = 1e9; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const A = p.getAttribute('POSITION'); for (let i = 0; i < A.getCount(); i++) ymin = Math.min(ymin, A.getElement(i, [])[1]); }
const S = HEIGHT / (top0 - ymin);
for (const m of root.listMeshes()) transformMesh(m, [S, 0, 0, 0, 0, S, 0, 0, 0, 0, S, 0, 0, -ymin * S, 0, 1]);
const W = (re) => { const p = wpos(re); return [p[0] * S, (p[1] - ymin) * S, p[2] * S]; };
console.log('scale', S.toFixed(4), 'ymin', ymin.toFixed(4));

// 3. our skeleton at the original joint places (T pose, facing +z; "L" bones on -x)
const J = {
  hips: [null, W(/Hips/)], spine: ['hips', W(/Spine_02/)], chest: ['spine', W(/Spine2/)], neck: ['chest', W(/Neck_05$/)], head: ['neck', W(/Head_06$/)], top: ['head', W(/HeadTop/)],
};
for (const [n, m] of [['L', 'Right'], ['R', 'Left']]) Object.assign(J, {
  ['arm' + n]: ['chest', W(new RegExp(m + 'Arm_\\d+$'))], ['fore' + n]: ['arm' + n, W(new RegExp(m + 'ForeArm_\\d+$'))], ['hand' + n]: ['fore' + n, W(new RegExp(m + 'Hand_\\d+$'))],
  ['tip' + n]: ['hand' + n, W(new RegExp(m + 'HandMiddle4'))], ['leg' + n]: ['hips', W(new RegExp(m + 'UpLeg'))], ['shin' + n]: ['leg' + n, W(new RegExp(m + 'Leg_\\d+$'))],
  ['foot' + n]: ['shin' + n, W(new RegExp(m + 'Foot'))], ['toe' + n]: ['foot' + n, W(new RegExp(m + 'ToeBase'))],
});
const JN = Object.keys(J), idx = Object.fromEntries(JN.map((n, i) => [n, i]));
const nodes = {};
for (const n of JN) { const [par, w] = J[n], pw = par ? J[par][1] : [0, 0, 0]; nodes[n] = doc.createNode(n).setTranslation([w[0] - pw[0], w[1] - pw[1], w[2] - pw[2]]); if (par) nodes[par].addChild(nodes[n]); else body.addChild(nodes[n]); }
const skin = doc.createSkin('villager').setSkeleton(nodes.hips);
const ibm = new Float32Array(JN.length * 16);
JN.forEach((n, i) => { const w = J[n][1]; skin.addJoint(nodes[n]); ibm.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -w[0], -w[1], -w[2], 1], i * 16); });
skin.setInverseBindMatrices(doc.createAccessor('ibm').setType('MAT4').setArray(ibm).setBuffer(buf));
const map = mj.map((n) => idx[ours(n)]);
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  const JA = p.getAttribute('JOINTS_0'), WA = p.getAttribute('WEIGHTS_0'), n = JA.getCount();
  const jt = new Uint8Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const j = JA.getElement(i, []), w = WA.getElement(i, []), acc = new Map();
    for (let k = 0; k < 4; k++) if (w[k] > 0) acc.set(map[j[k]], (acc.get(map[j[k]]) || 0) + w[k]);
    const e = [...acc].sort((a, b) => b[1] - a[1]).slice(0, 4), t = e.reduce((s, x) => s + x[1], 0);
    e.forEach(([jj, ww], k) => { jt[i * 4 + k] = jj; wt[i * 4 + k] = ww / t; });
  }
  p.setAttribute('JOINTS_0', doc.createAccessor().setType('VEC4').setArray(jt).setBuffer(buf));
  p.setAttribute('WEIGHTS_0', doc.createAccessor().setType('VEC4').setArray(wt).setBuffer(buf));
}

// 4. cut the hood off the jacket, so it reads as a shirt; and make a half-sleeve copy
const meshBy = (n) => root.listMeshes().find((m) => m.getName() === n);
function keepTris(prim, keep) {
  const P = prim.getAttribute('POSITION'), I = prim.getIndices().getArray(), o = [];
  for (let t = 0; t < I.length; t += 3) { const a = P.getElement(I[t], []), b = P.getElement(I[t + 1], []), c = P.getElement(I[t + 2], []);
    if (keep([(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3])) o.push(I[t], I[t + 1], I[t + 2]); }
  prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(o)).setBuffer(buf));
}
const neckY = J.neck[1][1], chestZ = J.chest[1][2], elbowX = Math.abs(J.foreL[1][0]);
const hood = (c) => c[1] > neckY - 0.04 || (c[1] > neckY - 0.14 && c[2] < chestZ - 0.06 && Math.abs(c[0]) < 0.16);
const jacket = meshBy('jacket'); keepTris(jacket.listPrimitives()[0], (c) => !hood(c));
const half = jacket.clone().setName('shirtS'); half.listPrimitives()[0].clone && half.setPrimitive?.(0);
const hp = jacket.listPrimitives()[0].clone(); half.listPrimitives().forEach((p) => half.removePrimitive(p)); half.addPrimitive(hp);
keepTris(hp, (c) => Math.abs(c[0]) < elbowX - 0.07);
body.addChild(doc.createNode('shirtS').setMesh(half));
jacket.setName('shirtL');
// the skin mesh also holds eyes and teeth; split those off so skin tints don't darken them
{
  const sk = meshBy('skin'), sp = sk.listPrimitives()[0], ep = sp.clone(), U = sp.getAttribute('TEXCOORD_0');
  const isEye = (t, I) => { let u = 0, v = 0; for (let k = 0; k < 3; k++) { const e = U.getElement(I[t + k], []); u += e[0] / 3; v += e[1] / 3; } return u > 0.5 && u < 0.86 && v > 0.78; };
  const I = sp.getIndices().getArray(), a = [], b = [];
  for (let t = 0; t < I.length; t += 3) (isEye(t, I) ? b : a).push(I[t], I[t + 1], I[t + 2]);
  sp.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(a)).setBuffer(buf));
  ep.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(b)).setBuffer(buf));
  const em = doc.createMesh('eyes').addPrimitive(ep); body.addChild(doc.createNode('eyes').setMesh(em));
}

// 5. fewer triangles
const RATIO = LO ? { skin: 0.05, eyes: 0.15, shirtL: 0.04, shirtS: 0.04, pants: 0.035, hair: 0.25, inner: 0.15, shoes: 0.08 } : { skin: 0.17, eyes: 0.5, shirtL: 0.12, shirtS: 0.12, pants: 0.1, hair: 0.7, inner: 0.4, shoes: 0.2 };
await doc.transform(weld());
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
  if (!p.getAttribute('JOINTS_0')) continue;
  simplifyPrimitive(p, { simplifier: MeshoptSimplifier, ratio: RATIO[m.getName()] ?? 0.3, error: LO ? 0.03 : 0.006, lockBorder: false });
}

// 6. measure the body to fit the new clothes
const allPts = (names) => { const o = []; for (const nm of names) for (const p of meshBy(nm).listPrimitives()) { const A = p.getAttribute('POSITION'); for (let i = 0; i < A.getCount(); i++) o.push(A.getElement(i, [])); } return o; };
const lowPts = allPts(['skin', 'pants']), upPts = allPts(['skin', 'shirtL', 'inner']);
const sect = (pts, y0, y1, xmax = 0.3) => { let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; for (const p of pts) if (p[1] >= y0 && p[1] <= y1 && Math.abs(p[0]) < xmax) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]); } return { cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, rx: (x1 - x0) / 2, rz: (z1 - z0) / 2 }; };
const hipY = J.hips[1][1], kneeY = J.shinL[1][1], ankleY = J.footL[1][1];
const waist = sect(upPts, hipY + 0.06, hipY + 0.1), hipS = sect(lowPts, hipY - 0.12, hipY - 0.04);
const headC = J.head[1], topY = J.top[1][1];
const headS = sect(allPts(['skin']), headC[1] + 0.06, headC[1] + 0.1, 0.12);
console.log('hips', hipY.toFixed(3), 'knee', kneeY.toFixed(3), 'waist', JSON.stringify(waist), 'hip', JSON.stringify(hipS), 'head', JSON.stringify(headS));

// 7. new clothes as skinned meshes. Tiles in the atlas strip: 0 plain cloth, 1 lungi check, 2 gamchha check, 3 hair, 4 sari border
const TILE = (k, u, v) => [(k + 0.02 + u * 0.96) / 8, (TEX + (0.02 + v * 0.96) * STRIP) / TH];
const sm = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function addMesh(name, P, N, U, I, weights) {
  const n = P.length / 3, jt = new Uint8Array(n * 4), wt = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { const w = Object.entries(weights([P[i * 3], P[i * 3 + 1], P[i * 3 + 2]])).filter((e) => e[1] > 0.001).sort((a, b) => b[1] - a[1]).slice(0, 4), t = w.reduce((s, e) => s + e[1], 0);
    w.forEach(([j, x], k) => { jt[i * 4 + k] = idx[j]; wt[i * 4 + k] = x / t; }); }
  const acc = (type, arr) => doc.createAccessor().setType(type).setArray(arr).setBuffer(buf);
  const p = doc.createPrimitive().setAttribute('POSITION', acc('VEC3', new Float32Array(P))).setAttribute('NORMAL', acc('VEC3', new Float32Array(N)))
    .setAttribute('TEXCOORD_0', acc('VEC2', new Float32Array(U))).setAttribute('JOINTS_0', acc('VEC4', jt)).setAttribute('WEIGHTS_0', acc('VEC4', wt)).setIndices(acc('SCALAR', new Uint32Array(I)));
  p.setMaterial(root.listMaterials()[0]);
  body.addChild(doc.createNode(name).setMesh(doc.createMesh(name).addPrimitive(p)));
}
// a tube through rings {y, cx, cz, rx, rz}; u goes round once across the tile, v down the rings
function tube(name, rings, seg, tile, weights, { vrep = 1, cap = false } = {}) {
  const P = [], N = [], U = [], I = [];
  rings.forEach((r, j) => { for (let i = 0; i <= seg; i++) { const a = (i / seg) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    P.push(r.cx + c * r.rx, r.y, r.cz + s * r.rz); const nl = Math.hypot(c * r.rz, s * r.rx); N.push((c * r.rz) / nl, 0, (s * r.rx) / nl);
    U.push(...TILE(tile, i / seg, ((j / (rings.length - 1)) * vrep) % 1.0001)); } });
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < seg; i++) { const a = j * (seg + 1) + i, b = a + seg + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  // inside faces too, so a skirt seen from below isn't hollow
  const n = P.length / 3; for (let k = 0; k < n; k++) { P.push(P[k * 3], P[k * 3 + 1], P[k * 3 + 2]); N.push(-N[k * 3], -N[k * 3 + 1], -N[k * 3 + 2]); U.push(U[k * 2], U[k * 2 + 1]); }
  const m = I.length; for (let k = 0; k < m; k += 3) I.push(I[k] + n, I[k + 2] + n, I[k + 1] + n);
  if (cap) { const c = P.length / 3, r = rings[0]; P.push(r.cx, r.y + 0.01, r.cz); N.push(0, 1, 0); U.push(...TILE(tile, 0.5, 0.5)); for (let i = 0; i < seg; i++) I.push(c, i + 1, i); }
  addMesh(name, P, N, U, I, weights);
}
const seg = LO ? 10 : 20;
// skirts: hips at the top, each side going with its own thigh lower down
const skirtW = (y0, y1) => (p) => { const t = sm(y0, y0 - (y0 - y1) * 0.35, p[1]), side = Math.max(0, Math.min(1, 0.5 - p[0] / 0.16)); return { hips: 1 - t, legL: t * side, legR: t * (1 - side) }; };
// the jacket makes the measured waist puffy; cloth on a thin villager sits closer in
const W0 = { cx: waist.cx, cz: waist.cz, rx: Math.max(waist.rx, hipS.rx) * 0.84 + 0.012, rz: Math.max(waist.rz, hipS.rz) * 0.92 + 0.012 };
const ring = (y, k, dx = 0, dz = 0) => ({ y, cx: W0.cx, cz: W0.cz + dz, rx: W0.rx * k + dx, rz: W0.rz * k + dz * 0.3 });
// the top ring sits snug at the waist so a skirt doesn't start as a box
const ringTop = (y) => ({ y, cx: waist.cx, cz: waist.cz, rx: waist.rx * 0.8 + 0.01, rz: waist.rz * 0.92 + 0.01 });
const lungiTop = hipY + 0.07, lungiBot = ankleY + 0.02;
tube('lungi', [0, 0.15, 0.35, 0.6, 0.8, 1].map((t) => (t === 0 ? ringTop(lungiTop) : ring(lungiTop + (lungiBot - lungiTop) * t, 1 + t * 0.12, t * 0.03, 0))), seg, 1, skirtW(lungiTop, lungiBot));
tube('sari', [0, 0.15, 0.35, 0.6, 0.8, 1].map((t) => (t === 0 ? ringTop(lungiTop + 0.03) : ring(lungiTop + 0.03 + (lungiBot - 0.02 - lungiTop - 0.03) * t, 1.03 + t * 0.22, t * 0.04, 0))), seg, 0, skirtW(lungiTop + 0.03, lungiBot - 0.02));
{ const y0 = lungiBot - 0.02 + 0.07, y1 = lungiBot - 0.02; const k0 = 1.03 + 0.22 * 0.94, k1 = 1.25; tube('sariBand', [ring(y0, k0 + 0.008, 0.04 * 0.94 + 0.004), ring(y1, k1 + 0.008, 0.04 + 0.004)], seg, 4, skirtW(lungiTop + 0.03, lungiBot - 0.02)); }
const tailTop = hipY + 0.14, tailBot = kneeY + 0.06;
tube('tail', [0, 0.3, 0.7, 1].map((t) => ring(tailTop + (tailBot - tailTop) * t, 1.04 + t * 0.1, 0.005 + t * 0.015)), seg, 0, skirtW(tailTop - 0.06, tailBot));
const frockBot = kneeY + 0.1;
tube('frock', [0, 0.3, 0.7, 1].map((t) => ring(tailTop + (frockBot - tailTop) * t, 1.05 + t * 0.32, 0.005 + t * 0.03)), seg, 0, skirtW(tailTop - 0.06, frockBot));
// a band from one hip, across the chest, over the left shoulder: the sari's anchal or a scarf
function sash(name, tile, wdt, thick, path) {
  const P = [], N = [], U = [], I = [], n = path.length;
  for (let i = 0; i < n; i++) {
    const p = path[i], q = path[Math.min(n - 1, i + 1)], o = path[Math.max(0, i - 1)], t = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
    const out = [p[0] - J.chest[1][0], 0, p[2] - J.chest[1][2]], ol = Math.hypot(...out) || 1; out[0] /= ol; out[2] /= ol;
    let s = [t[1] * out[2] - t[2] * out[1], t[2] * out[0] - t[0] * out[2], t[0] * out[1] - t[1] * out[0]]; const sl = Math.hypot(...s) || 1; s = s.map((v) => (v / sl) * wdt / 2);
    for (const k of [-1, 1]) { P.push(p[0] + s[0] * k + out[0] * thick, p[1] + s[1] * k, p[2] + s[2] * k + out[2] * thick); N.push(out[0], 0, out[2]); U.push(...TILE(tile, (k + 1) / 2, i / (n - 1))); }
  }
  for (let i = 0; i < n - 1; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  addMesh(name, P, N, U, I, (p) => (p[1] > J.neck[1][1] - 0.04 ? { chest: 0.6, neck: 0.4 } : p[1] > J.chest[1][1] - 0.08 ? { chest: 1 } : p[1] > hipY + 0.08 ? { spine: 0.6, chest: 0.4 } : { hips: 0.7, spine: 0.3 }));
}
const sh = J.armR[1], ch = J.chest[1], fz = waist.cz + waist.rz + 0.03, bz = waist.cz - waist.rz - 0.03;
// front: from the right hip up over the chest to the left (+x) shoulder, down the back
const anchal = [[-waist.rx * 0.8, hipY + 0.05, fz - 0.02], [-waist.rx * 0.3, hipY + 0.2, fz], [0.02, ch[1] - 0.02, fz + 0.03], [sh[0] * 0.55, ch[1] + 0.09, ch[2] + 0.09], [sh[0] * 0.75, sh[1] + 0.04, ch[2] + 0.01], [sh[0] * 0.7, sh[1] - 0.04, ch[2] - 0.1], [sh[0] * 0.55, ch[1] - 0.15, bz], [sh[0] * 0.4, hipY + 0.05, bz - 0.04]];
sash('anchal', 0, 0.34, 0.025, anchal);
// gamchha / orna: round the back of the neck, both ends hanging down the front
const nk = J.neck[1], nr = 0.085;
const scarfPath = (len) => { const o = []; for (let i = 0; i <= 4; i++) o.push([-nr * 1.35 + i * 0.0, 0, 0]); return o; };
{
  const P = [], N = [], U = [], I = [], wdt = 0.07, pts = [];
  for (const s of [-1, 1]) { const end = []; for (let i = 0; i <= 5; i++) end.push([s * (0.09 + i * 0.004), nk[1] - 0.02 - i * 0.065, ch[2] + 0.105 + Math.min(i, 2) * 0.012 - (i === 0 ? 0.04 : 0)]); pts.push(end); }
  const back = []; for (let i = 0; i <= 8; i++) { const a = Math.PI * (i / 8); back.push([Math.cos(a) * (nr + 0.035), nk[1] - 0.02 + Math.sin(a) * 0.0, nk[2] - Math.sin(a) * (nr + 0.035) + 0.02]); }
  const path = [...pts[1].slice().reverse(), ...back.slice(1, -1), ...pts[0]];
  // reuse the sash builder's maths with a fixed outward direction per point
  const n = path.length;
  for (let i = 0; i < n; i++) {
    const p = path[i], q = path[Math.min(n - 1, i + 1)], o = path[Math.max(0, i - 1)], t = [q[0] - o[0], q[1] - o[1], q[2] - o[2]];
    const out = [p[0] - nk[0], 0, p[2] - nk[2]], ol = Math.hypot(...out) || 1; out[0] /= ol; out[2] /= ol;
    let s = [t[1] * out[2] - t[2] * out[1], t[2] * out[0] - t[0] * out[2], t[0] * out[1] - t[1] * out[0]]; const sl = Math.hypot(...s) || 1; s = s.map((v) => (v / sl) * wdt / 2);
    for (const k of [-1, 1]) { P.push(p[0] + s[0] * k + out[0] * 0.012, p[1] + s[1] * k, p[2] + s[2] * k + out[2] * 0.012); N.push(out[0], 0, out[2]); U.push(...TILE(2, (k + 1) / 2, i / (n - 1))); }
  }
  for (let i = 0; i < n - 1; i++) { const a = i * 2; I.push(a, a + 1, a + 2, a + 1, a + 3, a + 2, a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  addMesh('gamchha', P, N, U, I, (p) => (p[1] > nk[1] - 0.06 ? { neck: 0.5, chest: 0.5 } : { chest: 1 }));
}
// head things: prayer cap, bun, beard, the sari pulled over the head
const hc = { x: headS.cx, z: headS.cz };
const capY = topY - 0.075;
tube('cap', [{ y: capY + 0.07, cx: hc.x, cz: hc.z - 0.005, rx: headS.rx * 0.98, rz: headS.rz * 0.98 }, { y: capY - 0.005, cx: hc.x, cz: hc.z - 0.005, rx: headS.rx + 0.012, rz: headS.rz + 0.012 }], LO ? 8 : 16, 0, () => ({ head: 1 }), { cap: true });
function blob(name, c, r, tile, weights, sq = [1, 1, 1], half = false) {
  const P = [], N = [], U = [], I = [], st = LO ? 6 : 10, sl = LO ? 5 : 8;
  for (let j = 0; j <= sl; j++) { const ph = (j / sl) * Math.PI * (half ? 0.5 : 1); for (let i = 0; i <= st; i++) { const th = (i / st) * Math.PI * 2;
    const n = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)]; P.push(c[0] + n[0] * r * sq[0], c[1] + n[1] * r * sq[1], c[2] + n[2] * r * sq[2]); N.push(...n); U.push(...TILE(tile, i / st, j / sl)); } }
  for (let j = 0; j < sl; j++) for (let i = 0; i < st; i++) { const a = j * (st + 1) + i, b = a + st + 1; I.push(a, b, a + 1, a + 1, b, b + 1); }
  addMesh(name, P, N, U, I, weights);
}
blob('bun', [hc.x, J.head[1][1] + 0.06, hc.z - headS.rz - 0.03], 0.055, 3, () => ({ head: 1 }), [1.1, 0.9, 0.9]);
// beard: the lower half of an egg round the jaw, open at the back
{
  const P = [], N = [], U = [], I = [], st = LO ? 8 : 14, sl = LO ? 3 : 5, c = [hc.x, J.head[1][1] - 0.005, hc.z + 0.005];
  for (let j = 0; j <= sl; j++) { const ph = Math.PI * 0.5 + (j / sl) * Math.PI * 0.42; for (let i = 0; i <= st; i++) { const th = Math.PI * 0.08 + (i / st) * Math.PI * 0.84;
    const n = [Math.sin(ph) * Math.cos(th), Math.cos(ph), Math.sin(ph) * Math.sin(th)]; P.push(c[0] + n[0] * (headS.rx + 0.012), c[1] + n[1] * 0.11, c[2] + n[2] * (headS.rz + 0.016)); N.push(...n); U.push(...TILE(3, i / st, j / sl)); } }
  for (let j = 0; j < sl; j++) for (let i = 0; i < st; i++) { const a = j * (st + 1) + i, b = a + st + 1; I.push(a, a + 1, b, a + 1, b + 1, b); }
  addMesh('beard', P, N, U, I, () => ({ head: 1 }));
}
// ghomta: a hood over the back of the head and down to the shoulders
{
  const rings = [];
  for (const [t, k] of [[0, 0.35], [0.2, 0.85], [0.45, 1.06], [0.7, 1.1], [1, 1.35]]) rings.push({ y: topY + 0.01 - t * (topY - J.neck[1][1] + 0.02), cx: hc.x, cz: hc.z - 0.015, rx: (headS.rx + 0.025) * k, rz: (headS.rz + 0.025) * k });
  const P = [], N = [], U = [], I = [], st = LO ? 10 : 18, a0 = -0.15 * Math.PI, a1 = 1.15 * Math.PI; // open at the face
  rings.forEach((r, j) => { for (let i = 0; i <= st; i++) { const a = -(a0 + (i / st) * (a1 - a0)), c = Math.cos(a), s = Math.sin(a); P.push(r.cx + c * r.rx, r.y, r.cz + s * r.rz); N.push(c, 0.3, s); U.push(...TILE(0, i / st, j / (rings.length - 1))); } });
  for (let j = 0; j < rings.length - 1; j++) for (let i = 0; i < st; i++) { const a = j * (st + 1) + i, b = a + st + 1; I.push(a, b, a + 1, a + 1, b, b + 1, a, a + 1, b, a + 1, b + 1, b); }
  addMesh('ghomta', P, N, U, I, (p) => (p[1] > J.head[1][1] - 0.02 ? { head: 1 } : { head: 0.4, neck: 0.4, chest: 0.2 }));
}
for (const k of body.listChildren()) if (k.getMesh()) k.setSkin(skin);

// 8. the atlas: brighten the dark jacket and jeans so the game can dye them any colour; hair gets its own light tile
for (const m of root.listMeshes()) for (const p of m.listPrimitives()) p.setMaterial(root.listMaterials()[0]);
const img = await sharp(texIn).resize(TEX, TEX).removeAlpha().raw().toBuffer();
const mask = new Uint8Array(TEX * TEX);
function rasterUV(meshName) {
  for (const p of meshBy(meshName).listPrimitives()) { const U = p.getAttribute('TEXCOORD_0'), I = p.getIndices().getArray();
    for (let t = 0; t < I.length; t += 3) { const v = [0, 1, 2].map((k) => U.getElement(I[t + k], []).map((x) => x * TEX));
      const x0 = Math.max(0, Math.floor(Math.min(v[0][0], v[1][0], v[2][0])) - 2), x1 = Math.min(TEX - 1, Math.ceil(Math.max(v[0][0], v[1][0], v[2][0])) + 2);
      const y0 = Math.max(0, Math.floor(Math.min(v[0][1], v[1][1], v[2][1])) - 2), y1 = Math.min(TEX - 1, Math.ceil(Math.max(v[0][1], v[1][1], v[2][1])) + 2);
      const e = (a, b, x, y) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]), ar = e(v[0], v[1], v[2][0], v[2][1]);
      if (Math.abs(ar) < 1e-9) continue;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const px = x + 0.5, py = y + 0.5, pad = 2.5 * Math.abs(ar) / Math.max(1, Math.hypot(v[1][0] - v[0][0], v[1][1] - v[0][1]));
        const w0 = e(v[1], v[2], px, py) / ar, w1 = e(v[2], v[0], px, py) / ar, w2 = e(v[0], v[1], px, py) / ar; if (w0 > -0.08 && w1 > -0.08 && w2 > -0.08) mask[y * TEX + x] = 1; } } }
}
for (const n of ['shirtL', 'pants', 'inner']) rasterUV(n);
for (let i = 0; i < TEX * TEX; i++) if (mask[i]) { const r = img[i * 3], g = img[i * 3 + 1], b = img[i * 3 + 2], l = (0.3 * r + 0.59 * g + 0.11 * b) / 255;
  const v = Math.max(0.4, Math.min(1, 0.66 + (l - 0.1) * 2.1)) * 255; img[i * 3] = img[i * 3 + 1] = img[i * 3 + 2] = v; }
// cloth tiles
const strip = Buffer.alloc(TEX * STRIP * 3);
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const nz = new Float32Array(TEX * STRIP).map(() => rnd());
for (let y = 0; y < STRIP; y++) for (let x = 0; x < TEX; x++) {
  const k = Math.floor(x / 128), u = x % 128, v = y, n = nz[y * TEX + x];
  const weave = 0.93 + 0.05 * ((u + v) % 2) + 0.03 * n;
  let c = weave;
  if (k === 1) { const a = (u % 16) < 5 ? 0.6 : (u % 16) === 9 ? 0.78 : 1, b = (v % 16) < 5 ? 0.6 : (v % 16) === 9 ? 0.78 : 1; c = weave * Math.min(a, b) * (a < 1 && b < 1 ? 0.8 : 1); }
  if (k === 2) { const a = (u % 21) < 7 ? 0.42 : 1, b = (v % 21) < 7 ? 0.42 : 1; c = weave * (a < 1 && b < 1 ? 0.3 : Math.min(a, b) < 1 ? 0.62 : 1); }
  if (k === 3) { c = 0.72 + 0.26 * Math.sin(u * 1.7 + n * 2.5) * 0.5 + 0.12 * n; }
  if (k === 4) { const m = Math.abs(((u % 16) - 8)) < 3 && Math.abs((v % 32) - 16) < 6 ? 0.55 : 1; c = weave * m; }
  for (let ch = 0; ch < 3; ch++) strip[(y * TEX + x) * 3 + ch] = Math.max(0, Math.min(255, c * 236));
}
const atlas = Buffer.concat([img, strip]);
fs.writeFileSync(atlasOut, await sharp(atlas, { raw: { width: TEX, height: TH, channels: 3 } }).jpeg({ quality: 84 }).toBuffer());
// original UVs squeeze into the top of the taller atlas; hair moves to the hair tile
for (const m of root.listMeshes()) {
  if (['lungi', 'sari', 'sariBand', 'tail', 'frock', 'anchal', 'gamchha', 'cap', 'bun', 'beard', 'ghomta'].includes(m.getName())) continue;
  for (const p of m.listPrimitives()) { const U = p.getAttribute('TEXCOORD_0'), a = U.getArray().slice(), P = p.getAttribute('POSITION');
    for (let i = 0; i < a.length; i += 2) {
      if (m.getName() === 'hair') { const q = P.getElement(i / 2, []); const t = TILE(3, (Math.atan2(q[2] - hc.z, q[0] - hc.x) / Math.PI + 1) / 2, Math.max(0, Math.min(1, (topY - q[1]) / 0.2))); a[i] = t[0]; a[i + 1] = t[1]; }
      else a[i + 1] = (a[i + 1] * TEX) / TH;
    }
    p.setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(a).setBuffer(buf)); }
}
const mat = root.listMaterials()[0];
mat.setBaseColorTexture(null).setMetallicFactor(0).setRoughnessFactor(0.9).setName('villager');
for (const t of root.listTextures()) t.dispose();
await doc.transform(prune({ keepLeaves: true, keepAttributes: true }));
doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.FILTER });
await io.write(out, doc);
let tris = 0; const per = {}; for (const m of root.listMeshes()) for (const p of m.listPrimitives()) { const t = p.getIndices().getCount() / 3; tris += t; per[m.getName()] = t; }
console.log('triangles', tris, JSON.stringify(per), 'bytes', fs.statSync(out).size, 'atlas', fs.statSync(atlasOut).size);
