// গ্রামের 3D জগৎ: মাটি, নদী, পুকুর, ধানক্ষেত, ঘরবাড়ি, হাট, মসজিদ, স্কুল, গাছপালা, আকাশ।
import * as THREE from 'three';
import { mergeGeometries } from '../../vendor/BufferGeometryUtils.js';
import { MAP, WATER_Y, riverX, RIVER_W, POND, BRIDGES, NODES, EDGES, HOMES, PLACES, PLOTS, PLOT_OWNER } from './data.js';
import { homeFrame } from './sim.js';

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;
function hash(x, z) { const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453; return s - Math.floor(s); }
function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }

export function terrainH(x, z) {
  let h = 0.6 + 0.32 * Math.sin(x * 0.021 + 1.3) * Math.cos(z * 0.017 - 0.4) + 0.16 * Math.sin(x * 0.05 + z * 0.043);
  const dr = x - riverX(z);
  if (dr > 0) h = lerp(h, 0.22, smooth(8, 18, dr));
  const ad = Math.abs(dr);
  if (ad < RIVER_W / 2 + 3.5) h = lerp(-2.4, h, smooth(RIVER_W / 2 - 2.8, RIVER_W / 2 + 3.5, ad));
  const pd = Math.hypot(x - POND.x, z - POND.z);
  if (pd < POND.r + 3) h = lerp(-2.1, h, smooth(POND.r - 3.5, POND.r + 3, pd));
  const e = Math.max(Math.abs(x), Math.abs(z));
  if (e > MAP - 12) h += (e - (MAP - 12)) * 0.25;
  return h;
}
export function bridgeY(x, z) {
  for (const b of BRIDGES) {
    if (Math.abs(z - b.z) > b.w / 2 + 0.05) continue;
    const L = RIVER_W / 2 + 3, dx = Math.abs(x - riverX(b.z));
    if (dx > L + 3) continue;
    if (dx < L - 2) return b.deck;
    return lerp(b.deck, terrainH(x, z), (dx - (L - 2)) / 5);
  }
  return null;
}
export function groundY(x, z) {
  const t = terrainH(x, z), b = bridgeY(x, z);
  return b != null ? Math.max(t, b) : t;
}

// ---------- geometry helpers ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3();
function paint(g, color) {
  const c = new THREE.Color(color), n = g.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return g;
}
function place(g, x, y, z, ry = 0, rx = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz, 'YXZ'); _q.setFromEuler(_e); _p.set(x, y, z); _s.set(sx, sy, sz);
  _m.compose(_p, _q, _s); g.applyMatrix4(_m); return g;
}
function clean(g) { if (!g.index) return g; return g; }
class Builder {
  constructor() { this.parts = {}; }
  add(key, g, color) { paint(g, color); (this.parts[key] = this.parts[key] || []).push(clean(g)); return g; }
  box(key, color, w, h, d, x, y, z, ry = 0, rx = 0, rz = 0) { return this.add(key, place(new THREE.BoxGeometry(w, h, d), x, y, z, ry, rx, rz), color); }
  cyl(key, color, r1, r2, h, x, y, z, seg = 8, ry = 0, rx = 0, rz = 0) { return this.add(key, place(new THREE.CylinderGeometry(r1, r2, h, seg), x, y, z, ry, rx, rz), color); }
  sph(key, color, r, x, y, z, sx = 1, sy = 1, sz = 1, seg = 7) { return this.add(key, place(new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2)), x, y, z, 0, 0, 0, sx, sy, sz), color); }
  build(mats, parent) {
    for (const k in this.parts) {
      const list = this.parts[k].map((g) => (g.index ? g.toNonIndexed() : g));
      for (const g of list) { for (const n of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(n)) g.deleteAttribute(n); if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2)); }
      const merged = mergeGeometries(list, false);
      const mesh = new THREE.Mesh(merged, mats[k]);
      mesh.castShadow = k !== 'glow'; mesh.receiveShadow = true;
      parent.add(mesh);
    }
  }
}
// gable roof: ridge along local x
function gableRoof(w, d, h, over = 0.5) {
  const W = w / 2 + over, D = d / 2 + over;
  const pos = [
    -W, 0, -D, W, 0, -D, W, h, 0, -W, h, 0, // back slope
    -W, h, 0, W, h, 0, W, 0, D, -W, 0, D, // front slope
    -W, 0, -D, -W, h, 0, -W, 0, D, // left gable
    W, 0, -D, W, 0, D, W, h, 0, // right gable
  ];
  const idx = [0, 2, 1, 0, 3, 2, 4, 6, 5, 4, 7, 6, 8, 10, 9, 11, 13, 12];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(14 * 2).fill(0), 2));
  g.setIndex(idx); g.computeVertexNormals();
  const ng = g.toNonIndexed(); ng.computeVertexNormals();
  // double sided look: add underside copy
  const under = ng.clone(); const p = under.attributes.position.array;
  for (let i = 0; i < p.length; i += 9) { for (let k = 0; k < 3; k++) { const t = p[i + 3 + k]; p[i + 3 + k] = p[i + 6 + k]; p[i + 6 + k] = t; } }
  under.translate(0, -0.03, 0); under.computeVertexNormals();
  return mergeGeometries([ng, under]);
}
function shed(w, d, h) { // single slope roof
  const g = new THREE.BoxGeometry(w, 0.06, d); g.rotateX(0.18); g.translate(0, h, 0); return g;
}

// ---------- canvas textures ----------
function canvasTex(w, h, draw) { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; }

export class World {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality;
    this.group = new THREE.Group(); scene.add(this.group);
    this.colliders = []; // {type:'box', x,z,hw,hd,rot,top} or {type:'circle',x,z,r}
    this.anim = []; // per-frame animated bits
    this.mats = {
      matte: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }),
      metal: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.55 }),
      leaf: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide }),
      glow: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: new THREE.Color('#ffb347'), emissiveIntensity: 0 }),
    };
    this.buildSky();
    this.buildTerrain();
    this.buildWater();
    const B = this.B = new Builder();
    this.buildHomes(B); this.buildHat(B); this.buildTea(B); this.buildMosque(B); this.buildSchool(B); this.buildBanyan(B);
    this.buildPond(B); this.buildBridges(B); this.buildMisc(B);
    B.build(this.mats, this.group);
    this.buildFields();
    this.buildTrees();
    this.buildBoats();
    this.buildAnimals();
    this.buildRain();
    this.buildLanterns();
  }

  // ---------- sky, sun, stars ----------
  buildSky() {
    const geo = new THREE.SphereGeometry(900, 24, 12);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color('#5d9be0') }, hor: { value: new THREE.Color('#cfe3f2') }, sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color('#fff3c4') } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
      fragmentShader: `uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vP;
        void main(){ float h = max(vP.y, 0.0); vec3 c = mix(hor, top, pow(h, 0.55)); if (vP.y < 0.0) c = hor * 0.92;
        float s = max(dot(vP, sunDir), 0.0); c += sunCol * (pow(s, 900.0) * 1.6 + pow(s, 12.0) * 0.18);
        gl_FragColor = vec4(c, 1.0); }`,
    });
    this.sky = new THREE.Mesh(geo, this.skyMat); this.sky.renderOrder = -10; this.scene.add(this.sky);
    // stars
    const n = 900, p = new Float32Array(n * 3), r = rng(5);
    for (let i = 0; i < n; i++) { const th = r() * Math.PI * 2, ph = Math.acos(r() * 0.95); p[i * 3] = Math.sin(ph) * Math.cos(th) * 800; p[i * 3 + 1] = Math.cos(ph) * 800; p[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 800; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.stars = new THREE.Points(sg, this.starMat); this.scene.add(this.stars);
    // moon
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 10), new THREE.MeshBasicMaterial({ color: '#f4f1de', fog: false, transparent: true }));
    this.scene.add(this.moon);
  }

  // ---------- terrain ----------
  buildTerrain() {
    const size = MAP * 2 + 40, seg = this.q.low ? 130 : 190;
    const g = new THREE.PlaneGeometry(size, size, seg, seg); g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position, n = pos.count, col = new Float32Array(n * 3);
    const segs = EDGES.map(([a, b]) => [NODES[a], NODES[b]]);
    // home and place yards
    const yards = HOMES.map((h) => { const f = homeFrame(h); return [f.yard[0], f.yard[1], 7]; });
    const grassA = new THREE.Color('#5f8f3a'), grassB = new THREE.Color('#7aa548'), grassC = new THREE.Color('#4e7a32');
    const dirt = new THREE.Color('#a8865a'), mud = new THREE.Color('#6e5a40'), sand = new THREE.Color('#b9a27a');
    const gold = new THREE.Color('#c9a23f'), stub = new THREE.Color('#a98b52'), ridge = new THREE.Color('#6f9a3e'), yard = new THREE.Color('#b39468');
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = terrainH(x, z);
      pos.setY(i, y);
      const nz = hash(Math.floor(x * 0.7), Math.floor(z * 0.7));
      c.copy(grassA).lerp(grassB, smooth(0.2, 0.9, 0.5 + 0.5 * Math.sin(x * 0.08 + Math.cos(z * 0.06) * 2))).lerp(grassC, nz * 0.35);
      // fields
      const dr = x - riverX(z);
      let inPlot = null;
      for (const p of PLOTS) if (Math.abs(x - p.x) < p.w / 2 && Math.abs(z - p.z) < p.d / 2) { inPlot = p; break; }
      if (inPlot) c.copy(stub).lerp(gold, 0.3 + nz * 0.2);
      else if (dr > 12) c.lerp(ridge, 0.6);
      // paths
      let pd = 1e9;
      for (const [a, b] of segs) {
        const ax = b[0] - a[0], az = b[1] - a[1], L2 = ax * ax + az * az;
        let t = ((x - a[0]) * ax + (z - a[1]) * az) / L2; t = Math.max(0, Math.min(1, t));
        const d = Math.hypot(x - a[0] - ax * t, z - a[1] - az * t);
        if (d < pd) pd = d;
      }
      const pw = dr > 12 ? 1.4 : 2.4;
      if (pd < pw + 1.5) c.lerp(dirt, (1 - smooth(pw - 0.5, pw + 1.5, pd)) * 0.92);
      for (const [yx, yz, r] of yards) { const d = Math.hypot(x - yx, z - yz); if (d < r) c.lerp(yard, (1 - smooth(r * 0.5, r, d)) * 0.8); }
      for (const k of ['hat', 'tea', 'banyan', 'mosque', 'school']) { const P = PLACES[k]; const d = Math.hypot(x - P.x, z - P.z); const r = k === 'school' ? 14 : k === 'hat' ? 15 : 9; if (d < r) c.lerp(yard, (1 - smooth(r * 0.5, r, d)) * 0.85); }
      { const P = PLACES.field; const inF = Math.abs(x - P.x) < P.w / 2 + 2 && Math.abs(z - P.z) < P.d / 2 + 2; if (inF) c.lerp(new THREE.Color('#8fae55'), 0.5); }
      // banks
      if (y < 0.1) c.lerp(mud, smooth(0.1, -0.9, y));
      else if (y < 0.35 && Math.abs(dr) < RIVER_W) c.lerp(sand, 0.4);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    const tex = canvasTex(256, 256, (x, w, h) => {
      const r = rng(9); x.fillStyle = '#808080'; x.fillRect(0, 0, w, h);
      for (let i = 0; i < 4000; i++) { const v = 100 + r() * 60; x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 3); }
    });
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.repeat.set(size / 6, size / 6); tex.colorSpace = THREE.NoColorSpace;
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, map: tex });
    mat.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', 'vec4 texelColor = texture2D( map, vMapUv ); diffuseColor.rgb *= 0.55 + texelColor.r * 0.9;'); };
    this.ground = new THREE.Mesh(g, mat); this.ground.receiveShadow = true;
    this.group.add(this.ground);
  }
  buildWater() {
    const g = new THREE.PlaneGeometry(MAP * 2 + 40, MAP * 2 + 40, 1, 1); g.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.MeshStandardMaterial({ color: '#3f6f73', roughness: 0.12, metalness: 0.25, transparent: true, opacity: 0.88 });
    this.waterMat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.waterTime = { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWp = (modelMatrix * vec4(transformed,1.0)).xyz;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWp; uniform float uTime;')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          float w1 = sin(vWp.x*0.9 + uTime*1.3 + sin(vWp.z*0.5)) + sin(vWp.z*1.3 - uTime*1.7 + vWp.x*0.3);
          float w2 = sin(vWp.x*2.1 - uTime*2.0) * sin(vWp.z*1.9 + uTime*1.1);
          normal = normalize(normal + vec3(w1*0.06 + w2*0.04, 0.0, w2*0.06 - w1*0.03));`)
        .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb += vec3(0.05,0.07,0.06) * sin(vWp.x*0.35+vWp.z*0.2+uTime*0.6);');
    };
    this.water = new THREE.Mesh(g, this.waterMat); this.water.position.y = WATER_Y; this.water.receiveShadow = true;
    this.group.add(this.water);
  }

  // ---------- homes ----------
  buildHomes(B) {
    const r = rng(21);
    this.homeLights = [];
    for (const h of HOMES) {
      const f = homeFrame(h), w = f.w, d = f.d, y0 = terrainH(h.x, h.z);
      const W = (lx, lz) => { const c = Math.cos(h.rot), s = Math.sin(h.rot); return [h.x + lx * c + lz * s, h.z - lx * s + lz * c]; };
      const plinth = 0.55;
      B.box('matte', '#7d6447', w + 1.6, plinth + 1.5, d + 1.6, h.x, y0 - 1.5 / 2 + plinth / 2 - 0.2, h.z, h.rot);
      B.box('matte', h.wall, w, 2.5, d, h.x, y0 + plinth + 1.25 - 0.2, h.z, h.rot);
      // wall base band (mud plaster darker)
      B.box('matte', '#8b6a4a', w + 0.04, 0.35, d + 0.04, h.x, y0 + plinth + 0.0, h.z, h.rot);
      const roofCol = ['#9aa3a8', '#8d979c', '#a7aeb0', '#8f7a66', '#b0b8bb'][Math.floor(r() * 5)];
      const roof = gableRoof(w, d, 1.6, 0.7); place(roof, h.x, y0 + plinth + 2.3 - 0.2, h.z, h.rot);
      B.add('metal', roof, roofCol);
      // door & windows on the front (+z local)
      const [dx, dz] = W(0, d / 2 + 0.03);
      B.box('matte', '#4a3426', 1.1, 1.9, 0.08, dx, y0 + plinth + 0.95 - 0.2, dz, h.rot);
      for (const sx of [-w / 3, w / 3]) { const [wx, wz] = W(sx, d / 2 + 0.04); B.box('glow', '#2c2620', 0.9, 0.8, 0.06, wx, y0 + plinth + 1.4, wz, h.rot); }
      // door step
      const [sx2, sz2] = W(0, d / 2 + 1.1); B.box('matte', '#6e563d', 1.6, 0.3, 0.8, sx2, y0 + 0.2, sz2, h.rot);
      this.colliders.push({ type: 'box', x: h.x, z: h.z, hw: w / 2 + 0.8, hd: d / 2 + 0.8, rot: h.rot });
      // clay stove (chula) and small kitchen shed
      const [cx, cz] = f.stove; const cy = terrainH(cx, cz);
      B.cyl('matte', '#9c6b45', 0.45, 0.55, 0.45, cx, cy + 0.22, cz, 10);
      B.cyl('matte', '#3a2a20', 0.3, 0.3, 0.05, cx, cy + 0.46, cz, 10);
      const [kx, kz] = W(-3.6, d / 2 + 3.2);
      for (const [px, pz] of [[-1.3, -1.2], [1.3, -1.2], [-1.3, 1.2], [1.3, 1.2]]) { const [qx, qz] = W(-3.6 + px, d / 2 + 3.2 + pz); B.cyl('matte', '#c9b27a', 0.06, 0.06, 2.1, qx, terrainH(qx, qz) + 1.05, qz, 5); }
      const s = shed(3.2, 3, 0); place(s, kx, terrainH(kx, kz) + 2.15, kz, h.rot); B.add('matte', s, '#cdb36a');
      this.stoveSpots = this.stoveSpots || []; this.stoveSpots.push({ home: h.id, x: cx, y: cy + 0.5, z: cz });
      // haystack for farming homes, potter wheel for potters, tulsi stand for the Pal house
      if (['h1', 'h5', 'h10'].includes(h.id)) { const [hx, hz] = W(-w / 2 - 3.5, -1); const hy = terrainH(hx, hz); B.cyl('matte', '#d4b45e', 1.5, 1.6, 1.8, hx, hy + 0.9, hz, 12); B.add('matte', place(new THREE.ConeGeometry(1.75, 1.6, 12), hx, hy + 2.6, hz), '#c9a650'); B.cyl('matte', '#6e5232', 0.06, 0.06, 1, hx, hy + 3.6, hz, 4); }
      if (h.id === 'h8') {
        for (const k of ['work', 'wheel2']) { const [px, pz] = f[k]; const py = terrainH(px, pz); B.cyl('matte', '#5b4636', 0.55, 0.55, 0.25, px + Math.sin(f[k][2]) * 0.8, py + 0.13, pz + Math.cos(f[k][2]) * 0.8, 12); }
        const [tx, tz] = f.tulsi; const ty = terrainH(tx, tz); B.box('matte', '#e9e1cf', 0.8, 0.9, 0.8, tx + Math.sin(f.tulsi[2]) * 0.9, ty + 0.45, tz + Math.cos(f.tulsi[2]) * 0.9); B.sph('leaf', '#3f7a2e', 0.45, tx + Math.sin(f.tulsi[2]) * 0.9, ty + 1.15, tz + Math.cos(f.tulsi[2]) * 0.9, 1, 0.8, 1);
        // drying clay pots
        for (let i = 0; i < 9; i++) { const [px, pz] = W(-w / 2 - 2 + (i % 3) * 0.9, -1 + Math.floor(i / 3) * 0.9); B.sph('matte', '#b5643a', 0.32, px, terrainH(px, pz) + 0.3, pz, 1, 0.85, 1, 8); }
      }
      // sitting mat (pati)
      const [mx, mz] = f.mats[0], [m2x, m2z] = f.mats[1];
      B.box('matte', '#c7a35a', 3.6, 0.03, 1.6, (mx + m2x) / 2, terrainH(mx, mz) + 0.03, (mz + m2z) / 2, h.rot);
      // clothes line
      const [l1x, l1z] = W(w / 2 + 1.5, -1), [l2x, l2z] = W(w / 2 + 1.5, 3);
      B.cyl('matte', '#7b5b3b', 0.05, 0.05, 1.9, l1x, terrainH(l1x, l1z) + 0.95, l1z, 4); B.cyl('matte', '#7b5b3b', 0.05, 0.05, 1.9, l2x, terrainH(l2x, l2z) + 0.95, l2z, 4);
      const [clx, clz] = W(w / 2 + 1.5, 1); const cly = terrainH(clx, clz) + 1.55;
      const cols = ['#c0392b', '#2471a3', '#f1c40f', '#8e44ad', '#16a085'];
      for (let i = 0; i < 3; i++) { const [px, pz] = W(w / 2 + 1.5, -0.2 + i * 1.1); B.box('leaf', cols[(i + h.x | 0) % 5 < 0 ? 0 : (i + Math.abs(h.x | 0)) % 5], 0.04, 0.7, 0.9, px, cly - 0.35, pz, h.rot); }
      this.homeLights.push({ x: dx, y: y0 + plinth + 1.9, z: dz, id: h.id });
    }
  }
  buildHat(B) {
    const P = PLACES.hat, y = (x, z) => terrainH(x, z);
    const stalls = [[8, 12, '#e67e22'], [22, 12, '#2980b9'], [15, 22, '#7f8c8d']];
    for (const [x, z] of stalls) {
      for (const [px, pz] of [[-2.4, -1.6], [2.4, -1.6], [-2.4, 1.6], [2.4, 1.6]]) B.cyl('matte', '#c8b07a', 0.08, 0.08, 2.6, x + px, y(x + px, z + pz) + 1.3, z + pz, 5);
      const s = new THREE.BoxGeometry(5.6, 0.06, 4.2); s.rotateX(-0.15); s.translate(x, y(x, z) + 2.65, z); B.add('metal', s, '#9aa3a8');
      B.box('matte', '#8a6a45', 4, 0.8, 1, x, y(x, z) + 0.4, z - 1.3);
      this.colliders.push({ type: 'box', x, z: z - 1.3, hw: 2.1, hd: 0.6, rot: 0 });
    }
    // grocer goods: rice sacks, pumpkins, vegetables
    const gx = 8, gz = 12, gy = y(gx, gz);
    for (let i = 0; i < 4; i++) B.cyl('matte', '#e6dcc0', 0.3, 0.33, 0.6, gx - 1.5 + i * 1, gy + 1.1, gz - 1.3, 8);
    for (let i = 0; i < 6; i++) B.sph('matte', ['#d35400', '#27ae60', '#c0392b', '#f39c12', '#7d3c98', '#2ecc71'][i], 0.17, gx - 1.6 + i * 0.6, gy + 0.95, gz - 1.5, 1, 0.8, 1);
    B.sph('matte', '#e08e0b', 0.4, gx + 1.8, gy + 0.3, gz - 2.4, 1.2, 0.8, 1.2);
    // tailor: sewing machine and cloth rolls
    const tx = 22, tz = 12, ty = y(tx, tz);
    B.box('matte', '#1c1c1c', 0.5, 0.3, 0.25, tx, ty + 0.95, tz - 1.3);
    for (let i = 0; i < 5; i++) B.cyl('leaf', ['#c0392b', '#1abc9c', '#f1c40f', '#9b59b6', '#ecf0f1'][i], 0.12, 0.12, 0.9, tx - 1.6 + i * 0.32, ty + 0.92, tz - 1.0, 8, 0, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) B.box('leaf', ['#e84393', '#0984e3', '#fdcb6e', '#00b894'][i], 0.8, 1.2, 0.02, tx - 1.5 + i * 1, ty + 1.85, tz + 1.5);
    // potter display (shown on hat days)
    const pg = new Builder();
    const px = 15, pz = 22, py = y(px, pz);
    for (let i = 0; i < 14; i++) pg.sph('matte', '#b5643a', 0.3 + (i % 3) * 0.06, px - 2 + (i % 7) * 0.6, py + 0.3 + Math.floor(i / 7) * 0.5, pz - 1.6 + Math.floor(i / 7) * 0.2, 1, 0.85, 1, 8);
    this.hatExtras = new THREE.Group(); this.group.add(this.hatExtras);
    // extra hat-day vendors: umbrellas and goods on mats
    const r = rng(44);
    for (let i = 0; i < 7; i++) {
      const x = -2 + i * 5.2, z = 28 + (i % 2) * 3, yy = y(x, z);
      pg.box('matte', ['#c7a35a', '#a8d5ba', '#d8c3a5'][i % 3], 2.2, 0.04, 1.6, x, yy + 0.03, z);
      for (let k = 0; k < 6; k++) pg.sph('matte', ['#e74c3c', '#27ae60', '#f39c12', '#8e44ad', '#ecf0f1', '#d35400'][Math.floor(r() * 6)], 0.15, x - 0.8 + (k % 3) * 0.6, yy + 0.15, z - 0.4 + Math.floor(k / 3) * 0.6);
      pg.cyl('matte', '#555', 0.03, 0.03, 2.2, x + 0.9, yy + 1.1, z + 0.6, 4);
      pg.add('leaf', place(new THREE.ConeGeometry(1.3, 0.5, 8, 1, true), x + 0.9, yy + 2.35, z + 0.6), ['#c0392b', '#2c3e50', '#27ae60', '#e67e22'][i % 4]);
    }
    pg.build(this.mats, this.hatExtras);
  }
  buildTea(B) {
    const x = 18, z = -14.5, y = terrainH(x, z);
    B.box('matte', '#a57c52', 5, 2.4, 3, x, y + 1.2, z - 0.5);
    const roof = new THREE.BoxGeometry(6.4, 0.06, 5.4); roof.rotateX(0.16); roof.translate(x, y + 2.75, z + 0.6); B.add('metal', roof, '#8f969a');
    for (const px of [-3, 3]) B.cyl('matte', '#c8b07a', 0.07, 0.07, 2.5, x + px, y + 1.25, z + 3, 5);
    B.box('matte', '#6b4a2e', 4.2, 0.9, 0.7, x, y + 0.45, z + 1.6);
    B.cyl('metal', '#c0c4c4', 0.2, 0.18, 0.35, x - 1.2, y + 1.08, z + 1.6, 10);
    B.cyl('matte', '#3d2b1f', 0.35, 0.4, 0.4, x + 1.3, y + 1.1, z + 1.6, 10);
    for (let i = 0; i < 5; i++) B.cyl('glow', '#f5f5f5', 0.05, 0.04, 0.1, x - 0.4 + i * 0.22, y + 0.95, z + 1.65, 6);
    // benches
    B.box('matte', '#7b5b3b', 3.2, 0.12, 0.45, 15.3, terrainH(15.3, -8.5) + 0.45, -8.5); B.box('matte', '#7b5b3b', 3.2, 0.12, 0.45, 20.6, terrainH(20.6, -8.5) + 0.45, -8.5);
    B.box('matte', '#7b5b3b', 0.45, 0.12, 3.2, 24, terrainH(24, -12) + 0.45, -12); B.box('matte', '#7b5b3b', 0.45, 0.12, 2, 12, terrainH(12, -11) + 0.45, -11);
    for (const [bx, bz] of [[14, -8.5], [16.6, -8.5], [19.3, -8.5], [21.9, -8.5]]) B.box('matte', '#5e4430', 0.1, 0.42, 0.4, bx, terrainH(bx, bz) + 0.2, bz);
    this.colliders.push({ type: 'box', x, z: z - 0.5, hw: 2.6, hd: 1.6, rot: 0 }, { type: 'box', x, z: z + 1.6, hw: 2.1, hd: 0.4, rot: 0 });
    this.teaLamp = new THREE.Vector3(x, y + 2.2, z + 1.8);
    // sign board
    const sign = canvasTex(256, 64, (c, w, h) => { c.fillStyle = '#f5d04c'; c.fillRect(0, 0, w, h); c.fillStyle = '#7a1f1f'; c.font = 'bold 30px "Noto Sans Bengali", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('কাশেম টি স্টল', w / 2, h / 2 + 2); });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(3, 0.75), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.8 }));
    sm.position.set(x, y + 2.35, z + 1.03); this.group.add(sm);
  }
  buildMosque(B) {
    const x = -42, z = 34, y = terrainH(x, z) + 0.3;
    B.box('matte', '#d8d2c2', 13, 0.6, 11, x, y - 0.2, z);
    B.box('matte', '#f2efe6', 10, 4.2, 8, x, y + 2.1, z);
    B.box('matte', '#3e7d5a', 10.2, 0.35, 8.2, x, y + 4.3, z);
    B.add('matte', place(new THREE.SphereGeometry(2.6, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), x, y + 4.45, z), '#3f8f63');
    B.cyl('matte', '#e9e5da', 0.15, 0.04, 1.2, x, y + 7.6, z, 6);
    for (const [mx, mz] of [[-5.5, 4.5], [5.5, 4.5]]) {
      B.cyl('matte', '#f2efe6', 0.45, 0.55, 8.5, x + mx, y + 4.25, z + mz, 10);
      B.cyl('matte', '#3e7d5a', 0.65, 0.65, 0.3, x + mx, y + 7.2, z + mz, 10);
      B.add('matte', place(new THREE.ConeGeometry(0.55, 1.4, 10), x + mx, y + 9.2, z + mz), '#3f8f63');
    }
    // arched doors (dark) on the west face toward the village path
    for (const dz of [-2.5, 0, 2.5]) { B.box('matte', '#4a5a50', 0.08, 2.2, 1.2, x - 5.03, y + 1.1, z + dz); B.add('matte', place(new THREE.CylinderGeometry(0.6, 0.6, 0.08, 12, 1, false, 0, Math.PI), x - 5.04, y + 2.2, z + dz, 0, 0, Math.PI / 2), '#4a5a50'); }
    for (const dx of [-3, 0, 3]) B.box('glow', '#3b4a40', 1, 1.2, 0.06, x + dx, y + 2.2, z + 4.03);
    // tube well in the yard
    B.cyl('metal', '#3d5a6a', 0.07, 0.07, 1.1, x - 8, terrainH(x - 8, z + 4) + 0.55, z + 4, 6); B.box('matte', '#b8b0a0', 1.2, 0.15, 1.2, x - 8, terrainH(x - 8, z + 4) + 0.07, z + 4);
    this.colliders.push({ type: 'box', x, z, hw: 5.3, hd: 4.3, rot: 0 });
    for (const [mx, mz] of [[-5.5, 4.5], [5.5, 4.5]]) this.colliders.push({ type: 'circle', x: x + mx, z: z + mz, r: 0.7 });
    this.mosqueLamp = new THREE.Vector3(x - 5.6, y + 2.8, z);
  }
  buildSchool(B) {
    const x = -52, z = -69, y = terrainH(x, z) + 0.2;
    B.box('matte', '#9c5b43', 22, 0.5, 11, x, y - 0.1, z + 2);
    B.box('matte', '#d9c9a6', 21, 3, 6, x, y + 1.5, z);
    const roof = gableRoof(21, 10, 1.3, 0.5); place(roof, x, y + 3, z + 2); B.add('metal', roof, '#a33d2b');
    for (let i = 0; i < 8; i++) B.cyl('matte', '#e8e1cf', 0.12, 0.12, 3, x - 10 + i * (20 / 7), y + 1.5, z + 7, 6);
    // blackboard on the verandah wall
    B.box('matte', '#2d4a3a', 4.5, 1.4, 0.06, x, y + 1.6, z + 3.04);
    for (let i = 0; i < 4; i++) B.box('glow', '#2b2b2b', 1.4, 1.1, 0.06, x - 9 + i * 6 + (i > 1 ? 0 : 0), y + 1.7, z - 3.03);
    // benches for students
    for (let r = 0; r < 2; r++) B.box('matte', '#7b5b3b', 18, 0.1, 0.4, x - 0.5 + 0.5, y + 0.45, z + 6.4 + r * 1.6 - 0.3);
    // flag
    const fx = x + 13, fz = z + 9, fy = terrainH(fx, fz);
    B.cyl('metal', '#c8c8c8', 0.06, 0.06, 7, fx, fy + 3.5, fz, 6);
    const flag = canvasTex(96, 58, (c, w, h) => { c.fillStyle = '#006a4e'; c.fillRect(0, 0, w, h); c.fillStyle = '#f42a41'; c.beginPath(); c.arc(w * 0.45, h / 2, h * 0.31, 0, Math.PI * 2); c.fill(); });
    this.flag = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.95, 8, 1), new THREE.MeshStandardMaterial({ map: flag, side: THREE.DoubleSide, roughness: 0.8 }));
    this.flag.position.set(fx + 0.82, fy + 6.4, fz); this.group.add(this.flag);
    this.flagBase = this.flag.geometry.attributes.position.array.slice();
    // goal posts on the playground
    const F = PLACES.field;
    for (const s of [-1, 1]) {
      const gx = F.x + s * (F.w / 2 - 1), gz = F.z;
      for (const o of [-2, 2]) B.cyl('matte', '#e0d6b5', 0.07, 0.07, 2, gx, terrainH(gx, gz + o) + 1, gz + o, 5);
      B.cyl('matte', '#e0d6b5', 0.06, 0.06, 4, gx, terrainH(gx, gz) + 2, gz, 5, 0, Math.PI / 2, 0);
    }
    this.colliders.push({ type: 'box', x, z, hw: 10.6, hd: 3.1, rot: 0 });
    // school sign
    const sign = canvasTex(512, 64, (c, w, h) => { c.fillStyle = '#ffffff'; c.fillRect(0, 0, w, h); c.fillStyle = '#1d4e89'; c.font = 'bold 34px "Noto Sans Bengali", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('নীলপুর প্রাথমিক বিদ্যালয়', w / 2, h / 2 + 2); });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(7, 0.9), new THREE.MeshStandardMaterial({ map: sign, roughness: 0.8 }));
    sm.position.set(x, y + 3.35, z + 7.25); sm.rotation.x = -0.1; this.group.add(sm);
  }
  buildBanyan(B) {
    const P = PLACES.banyan, x = P.x, z = P.z, y = terrainH(x, z);
    B.cyl('matte', '#a0522d', 4.6, 4.8, 0.55, x, y + 0.25, z, 24);
    B.cyl('matte', '#c9b79a', 4.7, 4.7, 0.08, x, y + 0.55, z, 24);
    B.cyl('matte', '#6d5a48', 1.1, 1.6, 6, x, y + 3, z, 10);
    const r = rng(3);
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; B.cyl('matte', '#6d5a48', 0.35, 0.5, 5, x + Math.cos(a) * 2.2, y + 6, z + Math.sin(a) * 2.2, 6, 0, Math.cos(a) * 0.9, -Math.sin(a) * 0.9); }
    for (let i = 0; i < 16; i++) { const a = r() * Math.PI * 2, d = 3 + r() * 6; B.cyl('matte', '#7b6852', 0.05, 0.08, 6.5, x + Math.cos(a) * d, y + 4.5, z + Math.sin(a) * d, 4); }
    for (let i = 0; i < 14; i++) { const a = r() * Math.PI * 2, d = r() * 7; B.sph('leaf', ['#2f5d27', '#3a6b2c', '#28531f'][i % 3], 3 + r() * 1.5, x + Math.cos(a) * d, y + 8.5 + r() * 2.5, z + Math.sin(a) * d, 1.3, 0.7, 1.3, 7); }
    this.colliders.push({ type: 'circle', x, z, r: 1.7 });
    this.banyanPos = new THREE.Vector3(x, y, z);
    // wedding decorations (shown only during the wedding)
    const wd = new Builder();
    for (let i = 0; i < 4; i++) { const a = i / 4 * Math.PI * 2 + 0.4; wd.cyl('matte', '#f1c40f', 0.08, 0.08, 3.4, x + Math.cos(a) * 9, terrainH(x + Math.cos(a) * 9, z + Math.sin(a) * 9) + 1.7, z + Math.sin(a) * 9, 5); }
    for (let i = 0; i < 40; i++) { const a = i / 40 * Math.PI * 2; wd.sph('glow', ['#e74c3c', '#f1c40f', '#2ecc71', '#3498db', '#e84393'][i % 5], 0.12, x + Math.cos(a) * 9, y + 3.1 + Math.sin(i * 1.7) * 0.15, z + Math.sin(a) * 9, 1, 1, 1, 5); }
    const gate = canvasTex(512, 96, (c, w, h) => { c.fillStyle = '#c0392b'; c.fillRect(0, 0, w, h); c.fillStyle = '#ffd700'; c.font = 'bold 44px "Noto Sans Bengali", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('শুভ বিবাহ', w / 2, h / 2 + 3); });
    this.weddingDeco = new THREE.Group(); wd.build(this.mats, this.weddingDeco);
    const gm = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.95), new THREE.MeshStandardMaterial({ map: gate, side: THREE.DoubleSide }));
    gm.position.set(x, y + 3.6, z + 9.2); this.weddingDeco.add(gm);
    this.weddingDeco.visible = false; this.group.add(this.weddingDeco);
  }
  buildPond(B) {
    const { x, z, r } = POND;
    // brick ghat steps on the north edge
    for (let i = 0; i < 6; i++) { const zz = z - r - 2 + i * 0.75, yy = terrainH(x, z - r - 3) - i * 0.4; B.box('matte', '#a0522d', 6, 0.35, 0.8, x, yy - 0.1, zz); }
    B.box('matte', '#a0522d', 0.6, 1, 5.5, x - 3.3, terrainH(x, z - r) - 0.3, z - r + 0.2); B.box('matte', '#a0522d', 0.6, 1, 5.5, x + 3.3, terrainH(x, z - r) - 0.3, z - r + 0.2);
  }
  buildBridges(B) {
    for (const b of BRIDGES) {
      const rx = riverX(b.z), L = RIVER_W / 2 + 3, wood = b.kind === 'wood' ? '#7a5a3a' : '#bda26a';
      B.box('matte', wood, (L - 2) * 2, 0.18, b.w, rx, b.deck - 0.09, b.z);
      for (const s of [-1, 1]) {
        const x0 = rx + s * (L - 2), x1 = rx + s * (L + 3), y1 = terrainH(x1, b.z);
        const len = Math.hypot(x1 - x0, b.deck - y1), ang = Math.atan2(b.deck - y1, Math.abs(x1 - x0));
        B.box('matte', wood, len, 0.18, b.w, (x0 + x1) / 2, (b.deck + y1) / 2 - 0.09, b.z, 0, 0, s > 0 ? -ang : ang);
      }
      for (let px = -L + 2; px <= L - 2; px += b.kind === 'wood' ? 3 : 2.2) for (const s of [-1, 1]) {
        B.cyl('matte', wood, 0.1, 0.12, b.deck + 3, rx + px, b.deck - (b.deck + 3) / 2, b.z + s * (b.w / 2 - 0.1), 6);
        B.cyl('matte', wood, 0.05, 0.05, 1.1, rx + px, b.deck + 0.55, b.z + s * (b.w / 2 - 0.05), 4);
      }
      for (const s of [-1, 1]) B.cyl('matte', wood, 0.05, 0.05, (L - 2) * 2, rx, b.deck + 1.05, b.z + s * (b.w / 2 - 0.05), 4, 0, 0, Math.PI / 2);
      this.colliders.push({ type: 'rail', z: b.z, hw: b.w / 2, x0: rx - L + 2, x1: rx + L - 2, y: b.deck });
    }
  }
  buildMisc(B) {
    // a few tube wells and a small shrine stone at village edge; rickety fences around fields
    const r = rng(8);
    for (const [x, z] of [[-70, -12], [-5, 40], [30, 70], [-120, -40]]) { const y = terrainH(x, z); B.cyl('metal', '#3d5a6a', 0.07, 0.07, 1.1, x, y + 0.55, z, 6); B.box('matte', '#b8b0a0', 1.2, 0.15, 1.2, x, y + 0.07, z); B.box('metal', '#3d5a6a', 0.5, 0.06, 0.06, x + 0.25, y + 1.05, z); }
    // bamboo fence along part of the main road
    for (let x = -150; x < -40; x += 2.5) { if (r() < 0.35) continue; for (const s of [-1, 1]) { const zz = s * 4.6; B.cyl('matte', '#b9a26a', 0.04, 0.05, 1.1, x, terrainH(x, zz) + 0.55, zz, 4); } }
    // electric-free village: a signboard at the entrance
    const sign = canvasTex(256, 80, (c, w, h) => { c.fillStyle = '#2d6a4f'; c.fillRect(0, 0, w, h); c.strokeStyle = '#fff'; c.lineWidth = 4; c.strokeRect(4, 4, w - 8, h - 8); c.fillStyle = '#fff'; c.font = 'bold 34px "Noto Sans Bengali", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('গ্রাম: নীলপুর', w / 2, h / 2 + 2); });
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.8), new THREE.MeshStandardMaterial({ map: sign, side: THREE.DoubleSide }));
    sm.position.set(-140, terrainH(-140, 5.5) + 2, 5.5); sm.rotation.y = Math.PI / 2; this.group.add(sm);
    B.cyl('matte', '#6e5232', 0.06, 0.06, 2, -140, terrainH(-140, 5.5) + 1, 5.5 - 1.1, 5); B.cyl('matte', '#6e5232', 0.06, 0.06, 2, -140, terrainH(-140, 5.5) + 1, 5.5 + 1.1, 5);
  }

  // ---------- paddy fields ----------
  buildFields() {
    const blade = new THREE.ConeGeometry(0.28, 1.05, 5, 1, true); blade.translate(0, 0.52, 0);
    const per = [];
    const r = rng(17);
    for (const p of PLOTS) {
      const sx = 1.15, sz = 1.15;
      for (let x = p.x - p.w / 2 + 0.7; x < p.x + p.w / 2 - 0.5; x += sx) for (let z = p.z - p.d / 2 + 0.7; z < p.z + p.d / 2 - 0.5; z += sz) {
        if (this.q.low && r() < 0.35) continue;
        per.push({ p, x: x + (r() - 0.5) * 0.35, z: z + (r() - 0.5) * 0.35, u: (z - (p.z - p.d / 2)) / p.d, s: 0.8 + r() * 0.4, c: r() });
      }
    }
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = this.windTime = this.windTime || { value: 0 };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace('#include <begin_vertex>', `#include <begin_vertex>
        vec4 ip = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
        float sway = sin(uTime*1.6 + ip.x*0.15 + ip.z*0.1) * 0.12 * position.y;
        transformed.x += sway; transformed.z += sway*0.5;`);
    };
    const mesh = new THREE.InstancedMesh(blade, mat, per.length);
    const m = new THREE.Matrix4(), c = new THREE.Color();
    per.forEach((e, i) => {
      m.makeScale(e.s, e.s, e.s); m.setPosition(e.x, terrainH(e.x, e.z), e.z); mesh.setMatrixAt(i, m);
      c.set('#d9b44a').lerp(new THREE.Color('#b58d2c'), e.c * 0.6); mesh.setColorAt(i, c);
    });
    mesh.castShadow = !this.q.low; mesh.receiveShadow = true;
    this.group.add(mesh);
    this.rice = { mesh, per, cut: {} };
    // sheaves (aanti) that appear where rice has been cut
    const sheaf = new THREE.CylinderGeometry(0.22, 0.32, 0.9, 6); sheaf.translate(0, 0.45, 0);
    const shM = new THREE.MeshStandardMaterial({ color: '#c9a44a', roughness: 0.95 });
    const sheaves = [];
    for (const p of PLOTS) for (let k = 0; k < 10; k++) sheaves.push({ p, x: p.x + (r() - 0.5) * (p.w - 3), z: p.z - p.d / 2 + 2 + (k / 10) * (p.d - 4), u: (k + 0.5) / 10 });
    const sm = new THREE.InstancedMesh(sheaf, shM, sheaves.length); sm.castShadow = true;
    sheaves.forEach((e, i) => { m.makeScale(0.001, 0.001, 0.001); m.setPosition(e.x, terrainH(e.x, e.z), e.z); sm.setMatrixAt(i, m); });
    this.group.add(sm);
    this.sheaves = { mesh: sm, list: sheaves };
  }
  // initial harvest progress (December: many plots are already cut) and live updates from the sim
  updateFields(plots, force = false) {
    const m = new THREE.Matrix4();
    let dirty = false, dirtyS = false;
    const { per, mesh } = this.rice;
    for (let i = 0; i < per.length; i++) {
      const e = per[i], cut = plots[e.p.id].cut;
      if (!force && this.rice.cut[e.p.id] === cut) continue;
      const done = e.u < cut;
      const s = done ? 0.22 : e.s;
      m.makeScale(e.s, s, e.s); m.setPosition(e.x, terrainH(e.x, e.z), e.z); mesh.setMatrixAt(i, m); dirty = true;
    }
    const sl = this.sheaves.list;
    for (let i = 0; i < sl.length; i++) {
      const e = sl[i], cut = plots[e.p.id].cut;
      if (!force && this.rice.cut[e.p.id] === cut) continue;
      const on = e.u < cut;
      m.makeScale(on ? 1 : 0.001, on ? 1 : 0.001, on ? 1 : 0.001); m.setPosition(e.x, terrainH(e.x, e.z), e.z); this.sheaves.mesh.setMatrixAt(i, m); dirtyS = true;
    }
    for (const id in plots) this.rice.cut[id] = plots[id].cut;
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
    if (dirtyS) this.sheaves.mesh.instanceMatrix.needsUpdate = true;
  }

  // ---------- trees ----------
  buildTrees() {
    const r = rng(31);
    const okSpot = (x, z, clear = 4) => {
      if (Math.abs(x) > MAP - 6 || Math.abs(z) > MAP - 6) return false;
      const dr = x - riverX(z);
      if (Math.abs(dr) < RIVER_W / 2 + 2) return false;
      if (dr > 10 && x < MAP) { // fields: only on the far edge
        if (x < 160) return false;
      }
      if (Math.hypot(x - POND.x, z - POND.z) < POND.r + 2.5) return false;
      for (const [a, b] of EDGES) {
        const A = NODES[a], Bn = NODES[b], ax = Bn[0] - A[0], az = Bn[1] - A[1], L2 = ax * ax + az * az;
        let t = ((x - A[0]) * ax + (z - A[1]) * az) / L2; t = Math.max(0, Math.min(1, t));
        if (Math.hypot(x - A[0] - ax * t, z - A[1] - az * t) < clear) return false;
      }
      for (const h of HOMES) { const f = homeFrame(h); if (Math.hypot(x - h.x, z - h.z) < 7.5 || Math.hypot(x - f.yard[0], z - f.yard[1]) < 6.5) return false; }
      for (const k in PLACES) { const P = PLACES[k]; const rr = k === 'hat' ? 18 : k === 'school' ? 15 : k === 'field' ? 22 : k === 'banyan' ? 11 : k === 'mosque' ? 10 : 7; if (Math.hypot(x - P.x, z - P.z) < rr) return false; }
      if (Math.abs(x - (-52)) < 14 && Math.abs(z - (-66)) < 10) return false;
      return true;
    };
    const lists = { coconut: [], mango: [], banana: [], bamboo: [], betel: [] };
    // around homes
    for (const h of HOMES) {
      for (let k = 0; k < 7; k++) {
        const a = r() * Math.PI * 2, d = 9 + r() * 9, x = h.x + Math.cos(a) * d, z = h.z + Math.sin(a) * d;
        if (!okSpot(x, z, 3)) continue;
        const t = r(); (t < 0.3 ? lists.banana : t < 0.55 ? lists.coconut : t < 0.8 ? lists.mango : lists.betel).push([x, z, r()]);
      }
    }
    // river bank rows of palms
    for (let z = -160; z < 160; z += 7 + r() * 6) { const x = riverX(z) - RIVER_W / 2 - 4.5 - r() * 3; if (okSpot(x, z, 2.5)) lists[r() < 0.6 ? 'coconut' : 'betel'].push([x, z, r()]); }
    for (let z = -160; z < 160; z += 9 + r() * 8) { const x = riverX(z) + RIVER_W / 2 + 4 + r() * 2; if (Math.abs(z) > 4 && Math.abs(z + 90) > 4 && r() < 0.6) lists.coconut.push([x, z, r()]); }
    // scattered groves
    for (let i = 0; i < (this.q.low ? 230 : 380); i++) {
      const x = -MAP + r() * (MAP * 2), z = -MAP + r() * (MAP * 2);
      if (!okSpot(x, z)) continue;
      const nearEdge = x < -130 || Math.abs(z) > 130;
      const t = r(); (nearEdge && t < 0.35 ? lists.bamboo : t < 0.55 ? lists.mango : t < 0.75 ? lists.coconut : t < 0.88 ? lists.betel : lists.banana).push([x, z, r()]);
    }
    // far east beyond fields: a tree line
    for (let z = -160; z < 160; z += 5) lists[r() < 0.5 ? 'mango' : 'coconut'].push([163 + r() * 5, z + r() * 3, r()]);
    for (let x = -160; x < 160; x += 6) { for (const zz of [-163, 163]) if (Math.abs(x - riverX(zz)) > 14) lists[r() < 0.6 ? 'mango' : 'bamboo'].push([x + r() * 3, zz + (r() - 0.5) * 4, r()]); }
    this.trees = lists;
    const mk = (parts) => { const g = mergeGeometries(parts.map(([geo, col]) => { const gg = geo.index ? geo.toNonIndexed() : geo; for (const n of Object.keys(gg.attributes)) if (!['position', 'normal', 'uv'].includes(n)) gg.deleteAttribute(n); return paint(gg, col); })); return g; };
    // coconut palm: curved trunk + drooping fronds
    const coconut = () => {
      const parts = [];
      for (let i = 0; i < 6; i++) { const t = new THREE.CylinderGeometry(0.17 - i * 0.012, 0.2 - i * 0.012, 1.6, 6); t.translate(0, 0.8, 0); t.rotateZ(0.05 + i * 0.025); t.translate(i * i * 0.035, i * 1.55, 0); parts.push([t, i % 2 ? '#8a7356' : '#7c664c']); }
      const top = new THREE.Vector3(0.95, 9.3, 0);
      for (let k = 0; k < 9; k++) {
        const f = new THREE.PlaneGeometry(0.9, 3.6, 1, 3); f.translate(0, 1.8, 0);
        const p = f.attributes.position; for (let j = 0; j < p.count; j++) { const yy = p.getY(j); p.setZ(j, -0.12 * yy * yy); }
        f.rotateX(1.15); f.rotateY(k / 9 * Math.PI * 2); f.translate(top.x, top.y, top.z); parts.push([f, k % 2 ? '#3d7a2a' : '#4d8a34']);
      }
      for (let k = 0; k < 4; k++) { const c = new THREE.SphereGeometry(0.2, 5, 4); c.translate(top.x + Math.cos(k * 1.6) * 0.3, top.y - 0.35, Math.sin(k * 1.6) * 0.3); parts.push([c, '#5b6b2a']); }
      return mk(parts);
    };
    const mango = () => {
      const parts = [];
      const t = new THREE.CylinderGeometry(0.3, 0.45, 3.2, 7); t.translate(0, 1.6, 0); parts.push([t, '#5d4a37']);
      const rr = rng(77);
      for (let k = 0; k < 5; k++) { const s = new THREE.IcosahedronGeometry(1.8 + rr() * 0.9, 0); s.scale(1, 0.8, 1); s.translate((rr() - 0.5) * 2.6, 4.2 + rr() * 1.6, (rr() - 0.5) * 2.6); parts.push([s, k % 2 ? '#2e5e24' : '#386d2b']); }
      return mk(parts);
    };
    const banana = () => {
      const parts = [];
      const t = new THREE.CylinderGeometry(0.16, 0.22, 2.2, 6); t.translate(0, 1.1, 0); parts.push([t, '#7d8a45']);
      for (let k = 0; k < 7; k++) { const l = new THREE.PlaneGeometry(0.75, 2.4, 1, 3); l.translate(0, 1.2, 0); const p = l.attributes.position; for (let j = 0; j < p.count; j++) { const yy = p.getY(j); p.setZ(j, -0.18 * yy * yy); } l.rotateX(0.7 + (k % 2) * 0.3); l.rotateY(k / 7 * Math.PI * 2); l.translate(0, 2.1, 0); parts.push([l, k % 2 ? '#5fa83a' : '#73b947']); }
      return mk(parts);
    };
    const bamboo = () => {
      const parts = [];
      const rr = rng(5);
      for (let k = 0; k < 9; k++) { const a = rr() * 6.28, d = rr() * 0.9; const t = new THREE.CylinderGeometry(0.06, 0.08, 7 + rr() * 3, 5); t.translate(0, 4, 0); t.rotateZ((rr() - 0.5) * 0.35); t.rotateX((rr() - 0.5) * 0.35); t.translate(Math.cos(a) * d, 0, Math.sin(a) * d); parts.push([t, '#8fa34a']); }
      for (let k = 0; k < 6; k++) { const s = new THREE.IcosahedronGeometry(1.3, 0); s.scale(1, 1.6, 1); s.translate((rr() - 0.5) * 2.4, 6 + rr() * 3, (rr() - 0.5) * 2.4); parts.push([s, '#5f8a36']); }
      return mk(parts);
    };
    const betel = () => {
      const parts = [];
      const t = new THREE.CylinderGeometry(0.1, 0.13, 10, 6); t.translate(0, 5, 0); parts.push([t, '#9a9283']);
      for (let k = 0; k < 7; k++) { const f = new THREE.PlaneGeometry(0.6, 2.4, 1, 3); f.translate(0, 1.2, 0); const p = f.attributes.position; for (let j = 0; j < p.count; j++) { const yy = p.getY(j); p.setZ(j, -0.2 * yy * yy); } f.rotateX(0.9); f.rotateY(k / 7 * Math.PI * 2); f.translate(0, 9.9, 0); parts.push([f, '#4f8a35']); }
      return mk(parts);
    };
    const geos = { coconut: coconut(), mango: mango(), banana: banana(), bamboo: bamboo(), betel: betel() };
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    this.treeMeshes = [];
    for (const k in lists) {
      const L = lists[k]; if (!L.length) continue;
      const mesh = new THREE.InstancedMesh(geos[k], this.mats.leaf, L.length);
      L.forEach(([x, z, rv], i) => {
        const sc = k === 'mango' ? 0.8 + rv * 0.6 : 0.8 + rv * 0.45;
        q.setFromAxisAngle(up, rv * 50); s.set(sc, sc * (k === 'coconut' ? 0.9 + rv * 0.3 : 1), sc); p.set(x, terrainH(x, z) - 0.05, z);
        m.compose(p, q, s); mesh.setMatrixAt(i, m);
        const rr = k === 'mango' ? 0.6 * sc : k === 'bamboo' ? 0.9 : 0.3;
        this.colliders.push({ type: 'circle', x, z, r: rr });
      });
      mesh.castShadow = true; mesh.receiveShadow = true;
      this.group.add(mesh); this.treeMeshes.push(mesh);
    }
  }

  // ---------- boats ----------
  boatGeo(len = 6, wid = 1.4, canopy = false) {
    const g = new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2);
    g.scale(len / 2, 0.55, wid / 2);
    const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i); p.setY(i, p.getY(i) + Math.pow(Math.abs(x) / (len / 2), 3) * 0.55); }
    g.computeVertexNormals();
    const parts = [[g, '#5a3d27']];
    const rim = new THREE.TorusGeometry(1, 0.05, 4, 20); rim.rotateX(Math.PI / 2); rim.scale(len / 2, 1, wid / 2); rim.translate(0, 0.02, 0); parts.push([rim, '#3e2a1b']);
    const floor = new THREE.BoxGeometry(len * 0.7, 0.04, wid * 0.8); floor.translate(0, -0.15, 0); parts.push([floor, '#8a6a45']);
    if (canopy) { const c = new THREE.CylinderGeometry(0.75, 0.75, 1.6, 10, 1, true, -Math.PI / 2, Math.PI); c.rotateZ(Math.PI / 2); c.rotateY(Math.PI / 2); c.rotateY(Math.PI / 2); c.translate(-0.4, 0.15, 0); parts.push([c, '#7c6a3e']); }
    return mergeGeometries(parts.map(([gg, col]) => { const ng = gg.index ? gg.toNonIndexed() : gg; for (const n of Object.keys(ng.attributes)) if (!['position', 'normal', 'uv'].includes(n)) ng.deleteAttribute(n); return paint(ng, col); }));
  }
  buildBoats() {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    this.ferry = new THREE.Mesh(this.boatGeo(7, 1.6, true), mat); this.ferry.castShadow = true; this.group.add(this.ferry);
    // passengers on the ferry (simple seated figures)
    this.ferryPass = [];
    for (let i = 0; i < 3; i++) { const g = new THREE.Group(); const b = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.6, 6), new THREE.MeshStandardMaterial({ color: ['#c0392b', '#2471a3', '#d4ac0d'][i] })); b.position.y = 0.3; const hd = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), new THREE.MeshStandardMaterial({ color: '#8d5a3b' })); hd.position.y = 0.72; g.add(b, hd); g.position.set(1.4 - i * 0.9, 0, 0); this.ferry.add(g); this.ferryPass.push(g); }
    // moored boats and a fishing boat drifting
    this.moored = [];
    for (const z of [44, 62, -12, -100, 110]) { const b = new THREE.Mesh(this.boatGeo(5 + (z % 3), 1.2, z === 62), mat); const x = riverX(z) - RIVER_W / 2 + 2.2; b.position.set(x, WATER_Y + 0.15, z); b.rotation.y = Math.PI / 2 + 0.15; this.group.add(b); this.moored.push(b); }
  }
  // ---------- animals: cows near homes, ducks on the pond ----------
  buildAnimals() {
    const cow = () => {
      const g = new THREE.Group(), m = new THREE.MeshStandardMaterial({ color: ['#e8e0d0', '#8a5a3b', '#6b4b35', '#d8c8b0'][Math.floor(Math.random() * 4)], roughness: 0.9 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.7, 1.6), m); body.position.y = 1; g.add(body);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.42, 0.55), m); head.position.set(0, 1.25, 0.95); g.add(head); g.userData.head = head;
      for (const [x, z] of [[-0.25, -0.6], [0.25, -0.6], [-0.25, 0.6], [0.25, 0.6]]) { const l = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.7, 0.14), m); l.position.set(x, 0.35, z); g.add(l); }
      const hornM = new THREE.MeshStandardMaterial({ color: '#d8d0b8' }); for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.25, 4), hornM); h.position.set(s * 0.15, 0.3, 0); h.rotation.z = -s * 0.6; head.add(h); }
      g.traverse((o) => { o.castShadow = true; });
      return g;
    };
    this.cows = [];
    for (const [hid, ox, oz] of [['h1', -10, 6], ['h5', -8, -8], ['h10', 9, 5], ['h3', -9, -7], ['h8', 8, 9], ['h7', -6, 10]]) {
      const h = HOMES.find((e) => e.id === hid); const c = cow(); const x = h.x + ox, z = h.z + oz;
      c.position.set(x, terrainH(x, z), z); c.rotation.y = (x * 7) % 6; this.group.add(c); this.cows.push({ g: c, x, z, a: Math.random() * 6, home: [x, z] });
      const stake = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.6, 4), new THREE.MeshStandardMaterial({ color: '#5d4630' })); stake.position.set(x, terrainH(x, z) + 0.3, z); this.group.add(stake);
    }
    this.ducks = [];
    const dm = new THREE.MeshStandardMaterial({ color: '#f4f1ea', roughness: 0.7 }), bm = new THREE.MeshStandardMaterial({ color: '#e69b2e' });
    for (let i = 0; i < 7; i++) {
      const d = new THREE.Group(); const b = new THREE.Mesh(new THREE.SphereGeometry(0.22, 8, 6), i % 3 === 0 ? new THREE.MeshStandardMaterial({ color: '#7a5a3a' }) : dm); b.scale.set(1, 0.7, 1.4); d.add(b);
      const h = new THREE.Mesh(new THREE.SphereGeometry(0.11, 8, 6), b.material); h.position.set(0, 0.18, 0.22); d.add(h);
      const k = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 4), bm); k.rotation.x = Math.PI / 2; k.position.set(0, 0.17, 0.36); d.add(k);
      this.group.add(d); this.ducks.push({ g: d, a: i * 0.9, r: 4 + (i % 3) * 3, s: 0.04 + (i % 4) * 0.012 });
    }
  }
  buildRain() {
    const n = this.q.low ? 1400 : 3000, p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60; p.set([x, y, z, x + 0.05, y - 0.7, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: '#b8c8d8', transparent: true, opacity: 0 });
    this.rain = new THREE.LineSegments(g, this.rainMat); this.rain.frustumCulled = false; this.scene.add(this.rain);
  }
  buildLanterns() {
    // soft glow sprites for lanterns at doors, tea stall and mosque, visible at night
    const tex = canvasTex(64, 64, (c, w) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,220,140,1)'); g.addColorStop(0.25, 'rgba(255,170,60,0.55)'); g.addColorStop(1, 'rgba(255,140,40,0)'); c.fillStyle = g; c.fillRect(0, 0, w, w); });
    this.glowMat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0 });
    this.glows = [];
    const add = (v, s) => { const sp = new THREE.Sprite(this.glowMat); sp.position.copy(v); sp.scale.set(s, s, s); this.group.add(sp); this.glows.push(sp); };
    for (const l of this.homeLights) add(new THREE.Vector3(l.x, l.y, l.z), 2.2);
    add(this.teaLamp, 4); add(this.mosqueLamp, 3);
    for (const s of this.stoveSpots) add(new THREE.Vector3(s.x, s.y + 0.1, s.z), 1.6);
    // a few real lights for the brightest spots (cheap enough)
    this.teaLight = new THREE.PointLight('#ffb35a', 0, 14, 1.6); this.teaLight.position.copy(this.teaLamp); this.group.add(this.teaLight);
    // smoke puffs for cooking fires
    const st = canvasTex(64, 64, (c, w) => { const g = c.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(230,230,230,0.8)'); g.addColorStop(1, 'rgba(230,230,230,0)'); c.fillStyle = g; c.fillRect(0, 0, w, w); });
    this.smokeMat = new THREE.SpriteMaterial({ map: st, transparent: true, depthWrite: false, opacity: 0.5 });
    this.smoke = [];
    for (const s of this.stoveSpots) for (let k = 0; k < 4; k++) { const sp = new THREE.Sprite(this.smokeMat.clone()); sp.position.set(s.x, s.y, s.z); sp.visible = false; this.group.add(sp); this.smoke.push({ sp, home: s.home, base: [s.x, s.y, s.z], t: k / 4 }); }
  }

  // ---------- per-frame updates ----------
  update(dt, sim, camPos, light, hemi, scene, renderer) {
    const time = performance.now() / 1000;
    if (this.waterTime) this.waterTime.value = time;
    if (this.windTime) this.windTime.value = time;
    const hr = sim.hour();
    // sun path: east (+x) at sunrise, west at sunset, tilted south (+z)
    const dayT = (hr - 6.55) / (17.2 - 6.55);
    const ang = dayT * Math.PI;
    const sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang) * 0.85, 0.42).normalize();
    const nightT = Math.max(0, Math.min(1, (-sunDir.y + 0.02) / 0.18));
    const twi = Math.max(0, 1 - Math.abs(sunDir.y) / 0.22) * (sunDir.y > -0.2 ? 1 : 0);
    const rain = sim.weather.rain;
    const dayTop = new THREE.Color('#4f8fd8'), dayHor = new THREE.Color('#d7e6ef');
    const nTop = new THREE.Color('#060b1c'), nHor = new THREE.Color('#1b2538');
    const tw = new THREE.Color('#f08a4b');
    const top = dayTop.clone().lerp(nTop, nightT), hor = dayHor.clone().lerp(nHor, nightT).lerp(tw, twi * 0.55 * (1 - nightT * 0.6));
    const grey = new THREE.Color('#8e979e');
    top.lerp(grey.clone().multiplyScalar(1 - nightT * 0.8), rain * 0.7); hor.lerp(grey.clone().multiplyScalar(1 - nightT * 0.8), rain * 0.7);
    this.skyMat.uniforms.top.value.copy(top); this.skyMat.uniforms.hor.value.copy(hor);
    this.skyMat.uniforms.sunDir.value.copy(sunDir.y > -0.1 ? sunDir : new THREE.Vector3(0, -1, 0));
    this.skyMat.uniforms.sunCol.value.set(twi > 0.3 ? '#ffb070' : '#fff3c4').multiplyScalar(1 - rain * 0.9);
    this.sky.position.copy(camPos); this.stars.position.copy(camPos);
    this.starMat.opacity = nightT * (1 - rain);
    const moonDir = sunDir.clone().negate(); moonDir.y = Math.abs(moonDir.y) * 0.8 + 0.25; moonDir.normalize();
    this.moon.position.copy(camPos).addScaledVector(moonDir, 700); this.moon.material.opacity = nightT * (1 - rain);
    scene.fog.color.copy(hor);
    scene.fog.near = 60 - rain * 30; scene.fog.far = (this.q.low ? 240 : 320) - rain * 140;
    // lights
    const sunUp = Math.max(0, sunDir.y);
    light.intensity = (sunUp > 0 ? 0.4 + Math.min(1, sunUp * 3) * 2.4 : 0) * (1 - rain * 0.7);
    light.color.set(twi > 0.25 ? '#ffc58a' : '#fff4e0');
    const L = sunDir.y > 0 ? sunDir : moonDir;
    if (sunDir.y <= 0) { light.intensity = 0.28 * (1 - rain); light.color.set('#9bb3ff'); }
    light.position.copy(light.target.position).addScaledVector(L, 120);
    hemi.intensity = 0.35 + (1 - nightT) * 0.75 - rain * 0.15;
    hemi.color.copy(top).lerp(new THREE.Color('#ffffff'), 0.4); hemi.groundColor.set(nightT > 0.5 ? '#141a24' : '#5b5235');
    renderer.toneMappingExposure = 1.0 - nightT * 0.25;
    // windows and lanterns
    const lampOn = Math.min(1, nightT * 1.5 + twi * 0.4);
    this.mats.glow.emissiveIntensity = lampOn * 1.6;
    this.glowMat.opacity = lampOn;
    this.teaLight.intensity = lampOn * 9;
    // flag waves
    if (this.flag) { const a = this.flag.geometry.attributes.position, b = this.flagBase; for (let i = 0; i < a.count; i++) { const x = b[i * 3] + 0.8; a.array[i * 3 + 2] = Math.sin(x * 3 - time * 4) * 0.08 * x; } a.needsUpdate = true; }
    // wedding decorations and hat-day stalls
    this.weddingDeco.visible = !!(sim.wedding && sim.t > sim.wedding.from - 180) || !!(sim.courtship.married && sim.t < (sim.marriedAt || 0) + 600);
    this.hatExtras.visible = sim.isHat() && hr > 9 && hr < 19;
    // ferry boat
    const b = sim.boat;
    this.ferry.position.set(b.x, WATER_Y + 0.12 + Math.sin(time * 1.5) * 0.04, b.z);
    this.ferry.rotation.y = (b.h || 0) + Math.PI / 2; this.ferry.rotation.z = Math.sin(time * 1.2) * 0.03;
    this.ferryPass.forEach((p, i) => { p.visible = i < b.passengers; });
    for (const m of this.moored) { m.position.y = WATER_Y + 0.12 + Math.sin(time * 1.3 + m.position.z) * 0.04; }
    // cooking smoke
    const cooking = new Set(sim.v.filter((v) => v.state === 'do' && v.act && v.act.type === 'cook').map((v) => v.home));
    for (const s of this.smoke) {
      s.sp.visible = cooking.has(s.home);
      if (!s.sp.visible) continue;
      s.t = (s.t + dt * 0.25) % 1;
      s.sp.position.set(s.base[0] + Math.sin(s.t * 6 + s.base[2]) * 0.3 + s.t * 0.8, s.base[1] + 0.3 + s.t * 4, s.base[2]);
      const sc = 0.5 + s.t * 2.2; s.sp.scale.set(sc, sc, sc); s.sp.material.opacity = 0.45 * (1 - s.t);
    }
    // cows graze, ducks swim
    for (const c of this.cows) { c.a += dt * 0.15; c.g.userData.head.rotation.x = 0.35 + Math.sin(c.a * 3) * 0.25; c.g.rotation.y += Math.sin(c.a) * dt * 0.08; }
    for (const d of this.ducks) { d.a += dt * d.s * 3; const x = POND.x + Math.cos(d.a) * d.r, z = POND.z + Math.sin(d.a * 1.3) * d.r * 0.8; d.g.rotation.y = Math.atan2(x - d.g.position.x, z - d.g.position.z); d.g.position.set(x, WATER_Y + 0.05, z); }
    // rain
    this.rainMat.opacity = rain * 0.55;
    this.rain.visible = rain > 0.02;
    if (this.rain.visible) { const p = this.rain.geometry.attributes.position.array; for (let i = 0; i < p.length; i += 6) { p[i + 1] -= dt * 22; p[i + 4] -= dt * 22; if (p[i + 4] < -2) { p[i + 1] += 32; p[i + 4] += 32; } } this.rain.geometry.attributes.position.needsUpdate = true; this.rain.position.set(camPos.x, camPos.y - 12, camPos.z); }
    return { nightT, lampOn };
  }
}
