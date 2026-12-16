// গ্রামবাসীদের আসল মানুষের শরীর: একটা মডেল থেকে পোশাকের টুকরো বেছে, রং করে, একটা মেশে জোড়া দেওয়া।
// একই পোশাকের দুজন একই জ্যামিতি ভাগ করে নেয়; প্রত্যেকের শুধু নিজের হাড় থাকে। দূরে গেলে হালকা মডেল।
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/meshopt_decoder.module.js';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';

const lin = (hex) => new THREE.Color(hex); // three keeps colours linear inside
const TEX_SKIN = lin('#e1aa8c'); // the skin colour painted in the model's texture

async function loadParts(url) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  const parts = {}; let skel = null;
  gltf.scene.updateMatrixWorld(true);
  gltf.scene.traverse((o) => { if (o.isSkinnedMesh) { parts[o.name] = o.geometry; if (!skel) skel = o.skeleton; } });
  const bones = skel.bones.map((b) => ({ name: b.name, pos: b.position.clone(), parent: skel.bones.indexOf(b.parent) }));
  return { parts, bones, inv: skel.boneInverses.map((m) => m.clone()) };
}

export async function loadVillagerKit(base) {
  const [hi, lo, map] = await Promise.all([loadParts(base + 'villager.glb'), loadParts(base + 'villager_lo.glb'), new THREE.TextureLoader().loadAsync(base + 'villager.jpg')]);
  map.flipY = false; map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map, vertexColors: true, roughness: 0.88, metalness: 0 });
  return { hi, lo, mat, cache: new Map() };
}

// what a villager wears, as [part, colour] pairs, from the look in data.js
export function outfit(v, skinHex) {
  const L = v.look, kid = v.age < 14, f = v.g === 'f';
  const skin = lin(skinHex), tint = new THREE.Color(Math.min(1.2, skin.r / TEX_SKIN.r), Math.min(1.2, skin.g / TEX_SKIN.g), Math.min(1.2, skin.b / TEX_SKIN.b));
  const hair = L.white ? '#d9d4ca' : '#211a15';
  const o = [['skin', tint], ['eyes', null], ['hair', hair]];
  const top = L.shirt || L.panjabi || L.salwar || L.frock;
  if (L.sari) {
    o.push(['shirtS', L.border], ['inner', L.border], ['sari', L.sari], ['sariBand', L.border], ['anchal', L.sari]);
    o.push(v.age > 45 ? ['ghomta', L.sari] : ['bun', hair]);
  } else {
    // long sleeves for panjabi, kameez and older men; half sleeves for boys, girls and young men
    const long = L.panjabi || L.salwar || (!kid && v.age > 30);
    o.push([long ? 'shirtL' : 'shirtS', top], ['inner', top]);
    if (L.panjabi || L.salwar) o.push(['tail', top]);
    if (L.frock) o.push(['frock', L.frock]);
    if (L.lungi || L.dhuti) o.push(['lungi', L.lungi || L.dhuti]);
    else if (L.pants) o.push(['pants', L.pants], ['shoes', '#ffffff']);
    else if (L.salwar) o.push(['pants', L.salwar]);
    else if (L.panjabi) o.push(['pants', '#efeee8']);
    else if (L.frock) o.push(['pants', L.frock]);
    if (f) o.push(['bun', hair]);
  }
  if (!o.some((x) => x[0] === 'shoes')) o.push(['shoes', '#4a3426']); // sandals
  if (L.cap) o.push(['cap', L.cap]);
  if (L.beard) o.push(['beard', L.white ? '#e2ddd3' : '#2a211b']);
  if (L.gamchha) o.push(['gamchha', '#c0392b']);
  if (L.orna) o.push(['gamchha', L.orna]);
  return o;
}

function build(set, fit) {
  const gs = [];
  for (const [name, col] of fit) {
    const g0 = set.parts[name]; if (!g0) continue;
    // plain float copies of every attribute, so parts packed in different ways still join up
    const g = new THREE.BufferGeometry(), n = g0.attributes.position.count, c = new Float32Array(n * 3);
    for (const a of ['position', 'normal', 'uv', 'skinIndex', 'skinWeight']) {
      const s0 = g0.attributes[a], sz = s0.itemSize, arr = a === 'skinIndex' ? new Uint16Array(n * sz) : new Float32Array(n * sz);
      for (let i = 0; i < n; i++) for (let j = 0; j < sz; j++) arr[i * sz + j] = s0.getComponent ? s0.getComponent(i, j) : [s0.getX, s0.getY, s0.getZ, s0.getW][j].call(s0, i);
      g.setAttribute(a, new THREE.BufferAttribute(arr, sz));
    }
    g.setIndex(Array.from(g0.index.array));
    const k = col == null ? new THREE.Color(1, 1, 1) : col.isColor ? col : lin(col);
    for (let i = 0; i < n; i++) { c[i * 3] = k.r; c[i * 3 + 1] = k.g; c[i * 3 + 2] = k.b; }
    g.setAttribute('color', new THREE.BufferAttribute(c, 3));
    gs.push(g);
  }
  const m = mergeGeometries(gs, false);
  m.computeBoundingSphere(); m.boundingSphere.radius = 1.2;
  return m;
}

// one villager: shared geometry (per outfit), own bones; hi and lo detail share the same bones
export function makeVillager(kit, fit) {
  const key = JSON.stringify(fit.map(([n, c]) => [n, c && c.isColor ? c.getHexString() : c]));
  if (!kit.cache.has(key)) kit.cache.set(key, { hi: build(kit.hi, fit), lo: build(kit.lo, fit) });
  const geo = kit.cache.get(key);
  const T = kit.hi.bones, bones = T.map((b) => { const o = new THREE.Bone(); o.name = b.name; o.position.copy(b.pos); return o; });
  T.forEach((b, i) => { if (b.parent >= 0) bones[b.parent].add(bones[i]); });
  const root = new THREE.Group();
  const top = bones[T.findIndex((b) => b.parent < 0)]; root.add(top);
  const skel = new THREE.Skeleton(bones, kit.hi.inv);
  const mk = (g) => { const m = new THREE.SkinnedMesh(g, kit.mat); m.bind(skel, new THREE.Matrix4()); m.frustumCulled = false; m.castShadow = true; root.add(m); return m; };
  const hi = mk(geo.hi), lo = mk(geo.lo); lo.visible = false;
  const byName = Object.fromEntries(bones.map((b) => [b.name, b]));
  byName.hips.userData.y0 = byName.hips.position.y;
  return { root, bones: byName, hi, lo, down: 1.42, setLod(far) { hi.visible = !far; lo.visible = far; } };
}
