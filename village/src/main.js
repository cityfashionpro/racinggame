// স্নানঘাটা: খেলার মূল ফাইল। রেন্ডার, দর্শনার্থীর পদার্থবিদ্যা, ক্যামেরা, নিয়ন্ত্রণ আর পর্দার তথ্য।
import * as THREE from 'three';
import { Sim, clockText, toBn, gen } from './sim.js?v=25';
import { Stage } from './stage.js?v=25';
import { fitLayout, fitReal } from './layout.js?v=25';
import { RealWorld, CORE, CREDIT_HTML } from './realmap.js?v=25';
import { Trees } from './trees.js?v=25';
import { buildAirport } from './airport.js?v=25';
import { People, makeBody } from './people.js?v=25';
import { loadHuman, poseHuman, poseRider } from './human.js?v=25';
import { Ride } from './ride.js?v=25';
import { Police } from './police.js?v=25';
import { loadVillagerKit } from './villager.js?v=25';
import { MAP, HOMES, PLACES, DAY_NAMES, JOBS } from './data.js?v=25';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
const small = Math.min(innerWidth, innerHeight) < 600;
const quality = { low: isTouch || small, shadow: isTouch ? 1024 : 2048 };

// ---------- renderer & scene ----------
const canvas = $('#c');
let renderer, no3d = false;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: !quality.low, powerPreference: 'high-performance' }); }
catch (e) {
  // no 3D on this device or browser: keep the village alive on the map instead
  no3d = true;
  renderer = { setPixelRatio() {}, setSize() {}, render() {}, shadowMap: {}, toneMappingExposure: 1 };
  document.body.classList.add('no3d');
}
renderer.setPixelRatio(Math.min(devicePixelRatio, quality.low ? 1.5 : 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.fog = new THREE.Fog('#cfe0ea', 60, 320);
const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.25, 1600);
const sun = new THREE.DirectionalLight('#fff4e0', 2.5);
sun.castShadow = true;
sun.shadow.mapSize.set(quality.shadow, quality.shadow);
const SC = quality.low ? 38 : 55;
Object.assign(sun.shadow.camera, { left: -SC, right: SC, top: SC, bottom: -SC, near: 1, far: 300 });
sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.04;
scene.add(sun, sun.target);
const hemi = new THREE.HemisphereLight('#cfe6ff', '#5b5235', 1.0);
scene.add(hemi);

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const stage = new Stage(scene, quality);
const groundY = (x, z, y) => stage.groundY(x, z, y);
const base = params.get('models') || 'models/';
$('#load').style.display = 'block';
const say = (t) => { $('#load').textContent = t; };
// the real map: the place the user chose, about 5 km across (OpenStreetMap and open height data)
let world = null, bigAll = false;
if (params.get('real') !== '0') {
  try { world = await new RealWorld(scene, quality).load(say); }
  catch (e) { console.error(e); world = null; $('#err').style.display = 'block'; $('#err').textContent += 'আসল ম্যাপ আনা গেল না, তাই শুধু আপনার 3D মডেল দেখাচ্ছি: ' + e.message + '\n'; }
}
const loaded = await stage.load(base, (f) => { say(`আপনার 3D মডেল আসছে... ${toBn(Math.round(f * 100))}%`); }, { noSkirt: !!world })
  .catch((e) => { console.error(e); $('#err').style.display = 'block'; $('#err').textContent += '3D গ্রাম লোড হলো না: ' + e.message + '\n'; if (!world) stage.placeholder(); return { ready: false }; });
if (world) {
  say('গ্রাম সাজাচ্ছি...'); await new Promise((r) => setTimeout(r, 30));
  if (stage.model && stage.field) world.placeModel(stage.model, stage.field);
  world.seams = stage.meta && stage.meta.seams;
  world.build();
  try { world.airport = buildAirport(world, scene); } catch (e) { console.error(e); }
  for (const m of world.seamMats || []) stage.unlit.push({ m, c: m.color.clone() });
  stage.modelField = stage.field; stage.field = world.core; stage.world = world;
}
$('#load').style.display = 'none';
// fit homes and places onto the user's model (or the real map) before the villagers are created
const fit = world ? fitReal(world.core, world, CORE) : stage.field && !(stage.meta && stage.meta.layout) ? fitLayout(stage.field) : null;
const sim = new Sim(Number(params.get('seed') || 7));
if (stage.field) sim.useNav(stage.field);
if (world) sim.noRiver = true;
// trees: the user's big banyan at the village's gathering spots, maples along the roads
const forest = [];
let trees = null;
// a spot near a place where a big tree fits: open ground, clear of homes and the places villagers use
function bigTreeSpot(id, taken) {
  const P = PLACES[id]; if (!P) return null;
  if (id === 'banyan') return [P.x, P.z];
  const F = stage.field, ok = (x, z) => {
    if (taken.some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 30)) return false;
    if (HOMES.some((h) => Math.hypot(h.x - x, h.z - z) < 16)) return false;
    for (const k in PLACES) { const q = PLACES[k]; if (Math.hypot(q.x - x, q.z - z) < 10) return false; }
    if (world) return world.open(x, z, 4);
    if (!F) return true; const c = F.cellOf(x, z); return F.okMain(c[0], c[1]);
  };
  for (const r of [14, 18, 22, 27, 33, 40]) for (let a = 0; a < 16; a++) { const x = P.x + Math.cos(a * 0.3927) * r, z = P.z + Math.sin(a * 0.3927) * r; if (ok(x, z)) return [x, z]; }
  return null;
}
if (stage.field && stage.meta && stage.meta.props) {
  const avoid = [];
  for (const id in sim.homes) { const h = sim.homes[id]; avoid.push([h.x, h.z, 6]); const f = h.f; for (const k of ['door', 'stove', 'work', 'yard', 'tulsi']) avoid.push([f[k][0], f[k][1], 2.5]); f.mats.forEach((m) => avoid.push([m[0], m[1], 2])); }
  for (const id in PLACES) { const p = PLACES[id]; avoid.push([p.x, p.z, p.w ? Math.max(p.w, p.d) / 2 + 2 : 6]); for (const k in p.spots || {}) { const L = Array.isArray(p.spots[k][0]) ? p.spots[k] : [p.spots[k]]; for (const sp of L) avoid.push([sp[0], sp[1], 2]); } }
  if (stage.meta.spawn && !world) avoid.push([stage.meta.spawn[0], stage.meta.spawn[1], 4]);
  if (world) avoid.push([world.spawn[0], world.spawn[1], 4]);
  for (const prop of stage.meta.props) {
    try {
      const t = new Trees(scene, quality);
      if (prop.near) t.near = prop.near;
      if (prop.at) {
        // a few big trees at named places
        const taken = [], list = [], r = (n) => { const x = Math.sin(n * 91.7) * 43758.5; return x - Math.floor(x); };
        prop.at.forEach((id, i) => {
          const p = bigTreeSpot(id, taken); if (!p) return; taken.push(p);
          const sc = prop.scale || [1, 1], s = sc[0] + r(i + 1) * (sc[1] - sc[0]);
          list.push({ x: p[0], z: p[1], y: groundY(p[0], p[1]) - 0.2, s, rot: r(i + 7) * 6.28, lean: 0, at: id });
          avoid.push([p[0], p[1], 12 * s]);
          if (stage.field) stage.field.block(p[0], p[1], (prop.block || 2) * s);
        });
        t.far = prop.far || 600;
        await t.load(base, { ...prop, list }, stage.field, avoid);
      } else if (world) {
        // the full tree up close, a lighter one a little further, then a simple crown out to the haze
        t.far = quality.low ? 80 : 140; t.far2 = quality.low ? 520 : 820;
        await t.load(base, { ...prop, list: world.treeSpots(prop, avoid, quality.low ? 1200 : 1900, quality.low ? 7000 : 24000) }, stage.field, avoid);
      }
      else await t.load(base, prop, stage.field, avoid);
      forest.push(t); if (!prop.at) trees = t;
    } catch (e) { console.error(e); $('#err').style.display = 'block'; $('#err').textContent += 'গাছ লোড হলো না: ' + e.message + '\n'; }
  }
}
stage.addLabels && stage.addLabels(fit);
// the 3D models' licences ask for credit: show it on the start card and the map
const allCredits = [...((stage.meta && stage.meta.credits) || []), ...(((stage.meta && stage.meta.props) || []).map((p) => p.credit).filter(Boolean)), ...(stage.meta && stage.meta.player && stage.meta.player.credit ? [stage.meta.player.credit] : []), ...(stage.meta && stage.meta.villager && stage.meta.villager.credit ? [stage.meta.villager.credit] : []), ...['bike', 'police'].map((k) => stage.meta && stage.meta[k] && stage.meta[k].credit).filter(Boolean)];
if (allCredits.length) {
  const link = (t) => esc(t).replace(/(https?:\/\/[^\s)]+)/g, '<a href="$1" target="_blank" rel="noopener">$1</a>');
  const html = '3D মডেল: ' + allCredits.map((c) => `"${link(c.title || '')}"${c.author ? ' by ' + link(c.author) : ''}${c.source ? ' (' + link(c.source) + ')' : ''}${c.license ? ', ' + link(c.license) : ''}`).join('; ');
  $('#credits').innerHTML = html; $('#mapcredits').innerHTML = html;
}
if (world) {
  for (const id of ['#credits', '#mapcredits']) $(id).innerHTML = CREDIT_HTML + ($(id).innerHTML ? '<br>' + $(id).innerHTML : '');
  const S = world.summary();
  const area = S.centre ? S.centre + ' এলাকা' : 'আপনার বাছাই করা জায়গা';
  $('#start .sub').textContent = `আসল ম্যাপের ওপর বানানো গ্রাম: ${area}, চারপাশে প্রায় ৫ কিমি। এখানে ২৬ জন মানুষ নিজের মতো বাঁচে।`;
  $('#map h3').textContent = `${area}: আসল ম্যাপ`;
  window.__realSummary = S;
  if (params.has('debug')) { const d = document.createElement('pre'); d.id = 'dbg'; d.textContent = JSON.stringify({ ...S, places: S.places, build: world.buildMs, fromFile: world.fromFile, demOk: world.demOk, roads: world.data.roads.length, water: world.data.water.length, rivers: world.data.rivers.length, land: world.data.land.length, pois: world.data.pois.length, model: world.model && [Math.round(world.model.cx), Math.round(world.model.cz), +world.model.oy.toFixed(2)], spawn: world.spawn.map(Math.round), synthHouses: world.synthHouses || 0, realBuildings: world.realBuildings, trees: forest.map((t) => t.list.length), banyans: (forest.find((t) => t.list[0] && t.list[0].at) || { list: [] }).list.map((b) => [b.at, Math.round(b.x), Math.round(b.z)]), placesReal: Object.keys(PLACES).filter((k) => PLACES[k].real), homesReal: HOMES.filter((h) => h.real).length, mid: [world.cx, world.cz], modelBox: world.model && [world.model.x0, world.model.z0, world.model.x1, world.model.z1].map(Math.round), housesInModel: world.data.buildings.filter((b) => world.inModel(b.c[0], b.c[1], 0)).length, homesFar: HOMES.map((h) => Math.round(Math.hypot(h.x - world.cx, h.z - world.cz))), placesAt: Object.fromEntries(Object.keys(PLACES).map((k) => [k, [Math.round(PLACES[k].x), Math.round(PLACES[k].z)]])), coreMain: Math.round(world.core.mainArea), land: world.landStats, linkRoads: world.linkRoads, sea: world.sea != null && +world.sea.toFixed(2), port: world.port && [world.port.x, world.port.z, +world.port.y.toFixed(2)], portRoad: world.portRoad && [Math.round(world.portRoad.pts.length), world.portRoad.wet], airport: !!world.airport }, null, 1); document.body.appendChild(d);
    if (params.has('land') && world.land) { const L = world.land, cv = document.createElement('canvas'); cv.width = L.nx; cv.height = L.nz; cv.id = 'landdbg'; cv.style.cssText = 'position:fixed;right:0;top:0;height:96vh;z-index:99;image-rendering:pixelated;background:#000'; const g2 = cv.getContext('2d'), im = g2.createImageData(L.nx, L.nz);
      for (let j = 0; j < L.nz; j++) for (let i = 0; i < L.nx; i++) { const k = j * L.nx + i, gx = (L.G[Math.min(k + 1, L.G.length - 1)] - L.G[Math.max(k - 1, 0)]), gz = (L.G[Math.min(k + L.nx, L.G.length - 1)] - L.G[Math.max(k - L.nx, 0)]), sh = Math.max(0, Math.min(1, 0.6 - (gx * 0.6 + gz * 0.4) / (2 * L.C))), hgt = Math.max(0, Math.min(1, L.raise[k] / 16)); const o = k * 4; im.data[o] = L.covered[k] ? 255 : sh * 200 * (1 - hgt) + hgt * 120; im.data[o + 1] = L.known[k] ? 60 : sh * 200; im.data[o + 2] = L.known[k] ? 220 : sh * 120; im.data[o + 3] = 255; }
      g2.putImageData(im, 0, 0); document.body.appendChild(cv); } }
  if (params.has('mapall')) bigAll = true;
}
if (!loaded.ready && !world) $('#wait3d').style.display = 'block';
const B = world ? world.bounds : stage.field ? { x0: stage.field.minX, z0: stage.field.minZ, x1: stage.field.minX + stage.field.nx * stage.field.cell, z1: stage.field.minZ + stage.field.nz * stage.field.cell } : { x0: -MAP, z0: -MAP, x1: MAP, z1: MAP };
// square box around the whole world, for the maps (the world can be long and thin)
const SB = (() => { const L = Math.max(B.x1 - B.x0, B.z1 - B.z0); return { x0: (B.x0 + B.x1) / 2 - L / 2, z0: (B.z0 + B.z1) / 2 - L / 2, L }; })();
const people = new People(scene, sim, groundY, { labelDist: quality.low ? 18 : 26, farDist: quality.low ? 85 : 120, waterY: (x, z) => stage.waterY(x, z) });
// real bodies for the villagers (one model, many outfits); the simple bodies stand in until it loads
let villagerKit = null;
if (params.get('simple') == null) loadVillagerKit(base).then((kit) => { villagerKit = kit; people.useKit(kit, quality.low ? 14 : 22); window.__villagers = 'real'; }).catch((e) => console.error('villager model', e));

// jump the clock for testing or for a chosen start time (?t=17.5)
if (params.get('t')) {
  const target = 6 * 60 + ((Number(params.get('t')) - 6 + 24) % 24) * 60 + (Number(params.get('day') || 1) - 1) * 1440;
  while (sim.t < target) sim.update(0.5, 1);
}

// ---------- the visitor (player) ----------
const playerBody = makeBody({ i: 3, age: 26, g: 'm', look: { shirt: '#f39c12', pants: '#24425f' } });
scene.add(playerBody.root);
playerBody.root.rotation.order = 'YXZ';
// the user's realistic person model replaces the simple body once it has loaded
let human = null;
if (stage.meta && stage.meta.player) loadHuman(base + stage.meta.player.model).then((hm) => {
  human = hm; playerBody.root.add(hm.root); playerBody.body.visible = false;
}).catch((e) => console.error('player model', e));
const P = { x: -20, z: -10, y: 0, vx: 0, vz: 0, vy: 0, h: Math.PI * 0.75, ground: true, swim: false, ph: 0, run: false, r: 0.32 };
P.x = 6; P.z = -4;
if (world) { [P.x, P.z] = world.spawn; } else if (stage.meta && stage.meta.spawn) { [P.x, P.z] = stage.meta.spawn; }
P.y = groundY(P.x, P.z);
P.down = 0; P.downAt = 1; P.pushT = 0;

// ---------- input ----------
const keys = new Set();
addEventListener('keydown', (e) => { if (e.target.tagName === 'INPUT') return; keys.add(e.code); if (e.code === 'Space') { wantJump = true; e.preventDefault(); } if (e.code === 'KeyF' && selected) toggleFollow(); if (e.code === 'KeyM') toggleMap(); if (e.code === 'KeyP') setSpeed(speed ? 0 : 1); if (e.code === 'KeyE') toggleRide(); if (e.code === 'KeyG') doPush(); window.__audioOk = true; });
addEventListener('pointerdown', () => { window.__audioOk = true; }, { capture: true });
addEventListener('keyup', (e) => keys.delete(e.code));
let wantJump = false;
const joy = { id: null, x: 0, y: 0, ox: 0, oy: 0 };
const cam = { yaw: Math.PI * 0.75, pitch: 0.42, dist: 9, lastDrag: 0, tx: P.x, ty: P.y + 1.4, tz: P.z };
if (params.get('cam')) { const [y, p, d] = params.get('cam').split(',').map(Number); cam.yaw = y; cam.pitch = p; cam.dist = d; }
const pointers = new Map();
let pinch0 = 0, dist0 = 0;
const joyEl = $('#joy'), knob = $('#knob');
canvas.addEventListener('pointerdown', (e) => {
  canvas.setPointerCapture(e.pointerId);
  const left = e.clientX < innerWidth * 0.42 && e.clientY > innerHeight * 0.35;
  if (e.pointerType === 'touch' && left && joy.id === null) {
    joy.id = e.pointerId; joy.ox = e.clientX; joy.oy = e.clientY; joy.x = joy.y = 0;
    joyEl.style.left = e.clientX + 'px'; joyEl.style.top = e.clientY + 'px'; joyEl.classList.add('on'); knob.style.transform = 'translate(-50%,-50%)';
    return;
  }
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, t: performance.now() });
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch0 = Math.hypot(a.x - b.x, a.y - b.y); dist0 = cam.dist; }
});
canvas.addEventListener('pointermove', (e) => {
  if (e.pointerId === joy.id) {
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy; const d = Math.hypot(dx, dy), R = 56;
    if (d > R) { dx *= R / d; dy *= R / d; }
    joy.x = dx / R; joy.y = dy / R; knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
    return;
  }
  const p = pointers.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY;
  if (pointers.size === 2) { const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y); cam.dist = THREE.MathUtils.clamp(dist0 * pinch0 / Math.max(10, d), 3, 60); return; }
  cam.yaw -= dx * 0.006; cam.pitch = THREE.MathUtils.clamp(cam.pitch + dy * 0.005, -0.15, 1.45); cam.lastDrag = performance.now();
});
const endPtr = (e) => {
  if (e.pointerId === joy.id) { joy.id = null; joy.x = joy.y = 0; joyEl.classList.remove('on'); return; }
  const p = pointers.get(e.pointerId); pointers.delete(e.pointerId);
  if (p && e.type === 'pointerup' && Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < 10 && performance.now() - p.t < 400) tap(e.clientX, e.clientY);
};
canvas.addEventListener('pointerup', endPtr); canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('wheel', (e) => { cam.dist = THREE.MathUtils.clamp(cam.dist * (1 + Math.sign(e.deltaY) * 0.12), 3, 60); e.preventDefault(); }, { passive: false });
const jumpBtn = $('#jump'), runBtn = $('#run');
jumpBtn.addEventListener('pointerdown', (e) => { wantJump = true; R.brake = true; e.preventDefault(); });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) jumpBtn.addEventListener(ev, () => { R.brake = false; });
$('#ride').addEventListener('pointerdown', (e) => { toggleRide(); e.preventDefault(); });
$('#push').addEventListener('pointerdown', (e) => { doPush(); e.preventDefault(); });
runBtn.addEventListener('pointerdown', (e) => { P.runToggle = !P.runToggle; runBtn.classList.toggle('on', P.runToggle); e.preventDefault(); });
if (isTouch) document.body.classList.add('touch');

function tap(x, y) {
  const v = people.pick(x, y, camera, innerWidth, innerHeight);
  if (v) select(v.id, true);
}

// ---------- physics for the visitor ----------
const colliders = [];
function collide(nx, nz, y) {
  const r = P.r;
  for (const c of colliders) {
    if (c.type === 'circle') {
      const dx = nx - c.x, dz = nz - c.z, d2 = dx * dx + dz * dz, R = c.r + r;
      if (d2 < R * R && d2 > 1e-8) { const d = Math.sqrt(d2); nx = c.x + dx / d * R; nz = c.z + dz / d * R; }
    } else if (c.type === 'box') {
      const cs = Math.cos(c.rot), sn = Math.sin(c.rot);
      const dx = nx - c.x, dz = nz - c.z;
      const lx = dx * cs - dz * sn, lz = dx * sn + dz * cs;
      const ex = c.hw + r, ez = c.hd + r;
      if (Math.abs(lx) < ex && Math.abs(lz) < ez) {
        const px = ex - Math.abs(lx), pz = ez - Math.abs(lz);
        let ox = 0, oz = 0;
        if (px < pz) ox = Math.sign(lx) * px; else oz = Math.sign(lz) * pz;
        nx += ox * cs + oz * sn; nz += -ox * sn + oz * cs;
      }
    } else if (c.type === 'rail') {
      if (nx > c.x0 && nx < c.x1 && y > c.y - 0.7 && Math.abs(nz - c.z) < c.hw + 0.6) {
        const lim = c.hw - r;
        if (nz > c.z + lim) nz = c.z + lim; else if (nz < c.z - lim) nz = c.z - lim;
      }
    }
  }
  // villagers are solid bodies too: they nudge you aside
  for (const p of people.list) {
    if (!p.root.visible || Math.abs(p.y - y) > 1.2) continue;
    const dx = nx - p.v.x, dz = nz - p.v.z, d2 = dx * dx + dz * dz, R = r + 0.28 * p.sc;
    if (d2 < R * R && d2 > 1e-8) { const d = Math.sqrt(d2); nx = p.v.x + dx / d * R; nz = p.v.z + dz / d * R; }
  }
  return [THREE.MathUtils.clamp(nx, B.x0 + 2, B.x1 - 2), THREE.MathUtils.clamp(nz, B.z0 + 2, B.z1 - 2)];
}

function stepPlayer(dt) {
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (joy.id !== null) { ix += joy.x; iz -= joy.y; }
  if (P.down > 0) { ix = 0; iz = 0; P.down = Math.max(0, P.down - dt); wantJump = false; }
  P.pushT = Math.max(0, P.pushT - dt);
  const mag = Math.min(1, Math.hypot(ix, iz));
  if (mag > 0.05 && following) stopFollow();
  const fx = Math.sin(cam.yaw), fz = Math.cos(cam.yaw), rx = -fz, rz = fx;
  let wx = (fx * iz + rx * ix), wz = (fz * iz + rz * ix); const wl = Math.hypot(wx, wz);
  if (wl > 1e-3) { wx /= wl; wz /= wl; }
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight') || P.runToggle || (joy.id !== null && mag > 0.97);
  const maxV = P.swim ? 1.9 : running ? 7.2 : 3.6;
  const acc = P.swim ? 6 : P.ground ? 28 : 7;
  const tvx = wx * maxV * mag, tvz = wz * maxV * mag;
  // accelerate toward the wanted velocity; friction when there is no input
  const k = Math.min(1, (mag > 0.05 ? acc : (P.ground ? 14 : 1.5)) * dt / Math.max(0.5, maxV) * 2.2);
  P.vx += (tvx - P.vx) * k; P.vz += (tvz - P.vz) * k;
  const floor = groundY(P.x, P.z, P.y + 0.6), wy = stage.waterY(P.x, P.z);
  const deep = wy != null && wy - floor > 0.75;
  const swimY = (wy ?? 0) - 1.05;
  if (wantJump && (P.ground || P.swim)) { P.vy = P.swim ? 4.2 : 6.8; P.ground = false; P.swim = false; }
  wantJump = false;
  P.vy -= 21 * dt;
  if (deep && P.y < swimY + 0.15) { P.vy += (swimY - P.y) * 30 * dt; P.vy *= Math.pow(0.04, dt); P.swim = true; }
  else P.swim = deep && P.y < swimY + 0.3;
  P.y += P.vy * dt;
  let [nx, nz] = collide(P.x + P.vx * dt, P.z + P.vz * dt, P.y);
  // the island: a swimmer can go a little way out to sea, not off over the horizon
  if (world && world.coast(nx, nz) < -140) { nx = P.x; nz = P.z; P.vx *= -0.3; P.vz *= -0.3; }
  // steep step check: cannot walk up more than a knee at once (river banks are climbable but slow)
  const nf = groundY(nx, nz, P.y + 0.6);
  if (P.ground && nf - P.y > 0.55) { nx = P.x; nz = P.z; P.vx *= 0.3; P.vz *= 0.3; }
  P.x = nx; P.z = nz;
  const g = groundY(P.x, P.z, P.y + 0.6);
  if (P.y <= g) {
    if (P.vy < -9) { addNews('আপনি ধপাস করে পড়লেন! একটু সাবধানে।'); }
    P.y = g; P.vy = 0; P.ground = true;
  } else if (P.ground && P.y - g < 0.35 && P.vy <= 0) { P.y = g; P.vy = 0; } // stick to gentle slopes and ramps
  else P.ground = false;
  const sp = Math.hypot(P.vx, P.vz);
  if (sp > 0.2) { const th = Math.atan2(P.vx, P.vz); let dh = th - P.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); P.h += dh * Math.min(1, dt * 12); }
  // soft camera: swing behind the visitor while walking and not dragging
  if (sp > 1 && performance.now() - cam.lastDrag > 1800 && !following) { let dh = P.h - cam.yaw; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); cam.yaw += dh * dt * 0.6; }
  animatePlayer(dt, sp);
}

function animatePlayer(dt, sp) {
  const b = playerBody;
  b.root.position.set(P.x, P.y, P.z); b.root.rotation.set(0, P.h, 0);
  // thrown off the bike: flat on the back for a moment, then up
  const lie = P.down > 0 ? Math.min(1, (P.downAt - P.down) / 0.25, P.down / 0.6) : 0;
  if (lie > 0) { b.root.rotation.x = -1.42 * lie; b.root.position.y += 0.14 * lie; sp = 0; }
  P.ph += dt * (sp > 0.3 ? 2.2 + sp * 1.25 : 2);
  const s = Math.sin(P.ph), amp = Math.min(1, sp / 3.6) * (sp > 5 ? 0.95 : 0.55);
  const [lL, lR] = b.legs, [aL, aR] = b.arms;
  lL.rotation.set(s * amp, 0, 0); lR.rotation.set(-s * amp, 0, 0);
  aL.rotation.set(-s * amp * 0.8, 0, -0.08); aR.rotation.set(s * amp * 0.8, 0, 0.08);
  b.hips.rotation.x = sp > 5 ? 0.18 : 0;
  b.body.position.y = sp > 0.3 ? Math.abs(Math.cos(P.ph)) * 0.05 : 0;
  if (!P.ground && !P.swim) { lL.rotation.x = -0.6; lR.rotation.x = 0.3; aL.rotation.set(-2.2, 0, -0.3); aR.rotation.set(-2.2, 0, 0.3); }
  if (P.swim) { const w = Math.sin(P.ph * 1.3); aL.rotation.set(-2.6 + w, 0, -0.3); aR.rotation.set(-2.6 - w, 0, 0.3); b.hips.rotation.x = 0.9; lL.rotation.x = w * 0.4; lR.rotation.x = -w * 0.4; }
  if (human) poseHuman(human, { ph: P.ph, sp, air: !P.ground && !P.swim && lie === 0, swim: P.swim, dt });
  if (human && lie > 0) { const B = human.bones; B.armL.rotation.set(-0.2, 0, 1.2); B.armR.rotation.set(-0.2, 0, -1.2); B.legL.rotation.set(-0.3, 0, 0.1); }
  if (human && P.pushT > 0) { const B = human.bones, k = Math.sin(Math.min(1, (0.35 - P.pushT) / 0.35) * Math.PI); B.armL.rotation.set(-1.5 * k, 0, 0.42 * (1 - k * 0.7)); B.armR.rotation.set(-1.5 * k, 0, -0.42 * (1 - k * 0.7)); B.chest.rotation.x = 0.15 * k; }
}

// ---------- the motorbike ----------
// tree trunks, for the bike to hit (the visitor walks between them)
const treeHash = new Map(), TH = 8;
for (const t of forest) for (const b of t.list) { const k = Math.floor(b.x / TH) * 100003 + Math.floor(b.z / TH); (treeHash.get(k) || treeHash.set(k, []).get(k)).push([b.x, b.z, b.at ? 1.2 : 0.22 + 0.12 * (b.s || 1)]); }
function treeAt(x, z, r) {
  const gi = Math.floor(x / TH), gj = Math.floor(z / TH);
  for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) for (const [tx, tz, tr] of treeHash.get((gi + a) * 100003 + gj + c) || []) if ((x - tx) ** 2 + (z - tz) ** 2 < (tr + r) ** 2) return true;
  return false;
}
const R = { on: false, brake: false, off: false, foot: 1, crashT: 0 };
const ride = new Ride({ scene, world, groundY, waterY: (x, z) => stage.waterY(x, z), raining: () => sim.weather.rain || 0, colliders, treeAt, bounds: B });
ride.attach(scene);
const bikeMeta = stage.meta && stage.meta.bike;
if (bikeMeta && params.get('nobike') == null) ride.load(base + bikeMeta.model).then(() => {
  const g = ride.placeGarage(P.x, P.z);
  const d = $('#dbg'); if (d) d.textContent += '\nbike ' + JSON.stringify({ garage: [g.x, g.z, g.y, g.rot].map((v) => +v.toFixed(2)), fromStart: +Math.hypot(g.x - P.x, g.z - P.z).toFixed(1), surface: ride.surface(ride.x, ride.z) });
  if (params.has('ridetest')) rideTest();
}).catch((e) => console.error('bike model', e));
const RIDER_Y = 0.95 - 0.966 - 0.03; // the hip joint over the seat
function mount() {
  if (!ride.ready || ride.fallen > 0 || P.down > 0) return;
  R.on = true; R.off = false; following = false;
  ride.lean.add(playerBody.root); playerBody.root.position.set(0, RIDER_Y, -0.14); playerBody.root.rotation.set(0, 0, 0);
  P.vx = P.vz = P.vy = 0; P.swim = false; ride.roll = 0.08;
  document.body.classList.add('riding'); jumpBtn.textContent = 'ব্রেক';
  R.camDist = cam.dist; cam.dist = Math.max(cam.dist, 7.5);
}
function dismount(thrown) {
  R.on = false; R.off = false; scene.add(playerBody.root);
  document.body.classList.remove('riding'); jumpBtn.textContent = 'লাফ';
  const h = ride.h, cs = Math.cos(h), sn = Math.sin(h);
  let x, z;
  if (thrown) { x = ride.x + sn * 1.6; z = ride.z + cs * 1.6; } else { x = ride.x + cs * 0.85; z = ride.z - sn * 0.85; }
  if (Math.hypot(x - ride.x, z - ride.z) > 0) [x, z] = collide(x, z, ride.y);
  P.x = x; P.z = z; P.y = Math.max(groundY(x, z, ride.y + 0.6), ride.y - 0.5); P.h = h; P.vy = 0; P.ground = true;
  P.vx = thrown ? sn * Math.min(6, Math.abs(ride.v) * 0.5) : 0; P.vz = thrown ? cs * Math.min(6, Math.abs(ride.v) * 0.5) : 0;
  if (!thrown) { ride.v = 0; ride.roll = -0.12; ride.steer = 0; ride.pose(0); }
  if (R.camDist) cam.dist = R.camDist;
}
function toggleRide() {
  if (R.on) { if (Math.abs(ride.v) < 3) dismount(false); else R.off = true; return; }
  if (ride.ready && ride.near(P.x, P.z) < 3.1) mount();
}
function rideInput() {
  let thr = 0, brk = 0, st = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) thr = 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) brk = 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) st -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) st += 1;
  if (keys.has('Space') || R.brake) brk = 1;
  if (joy.id !== null) {
    const y = -joy.y;
    if (y > 0.15) thr = Math.max(thr, Math.min(1, (y - 0.15) / 0.65));
    if (y < -0.25) brk = Math.max(brk, Math.min(1, (-y - 0.25) / 0.55));
    st += joy.x;
  }
  if (R.off) { thr = 0; brk = 1; }
  if (R.test) ({ thr, brk, st } = R.test(thr, brk, st));
  return { throttle: thr, brake: brk, steer: THREE.MathUtils.clamp(st, -1, 1), touch: joy.id !== null };
}
function stepRide(dt) {
  if (R.on) {
    ride.step(dt, rideInput());
    // the visitor goes where the bike goes
    P.x = ride.x; P.z = ride.z; P.y = ride.y; P.h = ride.h;
    const sp = Math.abs(ride.v);
    R.foot += ((sp < 0.6 && !ride.air ? 1 : 0) - R.foot) * Math.min(1, dt * 6);
    if (human) poseRider(human, { steer: ride.barAngle(), crouch: 0.15 + Math.min(1, sp / 25) * 0.55, foot: R.foot });
    if (R.off && sp < 3) dismount(false);
    // riding into people knocks them over, and that is a crime
    if (R.on && sp > 2.5) {
      const fx = ride.x + Math.sin(ride.h) * 0.75 * Math.sign(ride.v), fz = ride.z + Math.cos(ride.h) * 0.75 * Math.sign(ride.v);
      for (const p of people.list) {
        const v = p.v; if (!p.root.visible || v.hidden || v.downT > 0 || Math.abs(p.y - ride.y) > 1.2) continue;
        if (Math.hypot(v.x - fx, v.z - fz) < 0.75 || Math.hypot(v.x - ride.x, v.z - ride.z) < 0.55) {
          if (sim.knock(v, 'bike')) { police.crime(sp > 12 ? 2 : 1); ride.v *= 0.7; if (sp > 16) ride.crash('person'); }
        }
      }
    }
  } else if (ride.fallen > 0) ride.step(dt, { throttle: 0, brake: 0, steer: 0 });
  // crashes and bumps
  for (const e of ride.events.splice(0)) {
    if (e.type !== 'crash') continue;
    R.lastCrash = { why: e.why, kmh: Math.round(e.sp * 3.6), at: [Math.round(ride.x), Math.round(ride.z)] };
    const wet = e.why === 'water';
    if (R.on) { dismount(true); if (!wet) { P.down = P.downAt = 2.2; } }
    R.crashT = wet ? 0.01 : 2.6;
    addNews(wet ? 'বাইক নিয়ে পানিতে পড়লেন! বাইকটা গ্যারেজে ফিরিয়ে রাখা হলো।' : e.why === 'car' ? 'পুলিশের গাড়ি বাইকে ধাক্কা দিল! আপনি ছিটকে পড়লেন।' : e.why === 'slide' ? 'বাইক পিছলে পড়ে গেল! আস্তে বাঁক নিন, বৃষ্টিতে আর কাঁচা রাস্তায় গ্রিপ কম।' : 'দুর্ঘটনা! আপনি বাইক থেকে ছিটকে পড়লেন।');
  }
  if (R.crashT > 0) { R.crashT -= dt; if (R.crashT <= 0) { if (ride.fallen > 0) { const wy = stage.waterY(ride.x, ride.z); if (wy != null && wy > groundY(ride.x, ride.z) + 0.3) ride.park(); else ride.pickUp(); } ride.pose(0); } }
}
// someone in front within reach
function nearVictim(r) {
  let best = null, bd = r;
  for (const p of people.list) {
    const v = p.v; if (!p.root.visible || v.hidden || v.downT > 0 || Math.abs(p.y - P.y) > 1) continue;
    const d = Math.hypot(v.x - P.x, v.z - P.z); if (d >= bd) continue;
    let dh = Math.atan2(v.x - P.x, v.z - P.z) - P.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    if (Math.abs(dh) < 1.7 || d < 0.9) { bd = d; best = v; }
  }
  return best;
}
function doPush() {
  if (R.on || P.down > 0 || P.pushT > 0) return;
  const v = nearVictim(1.7); P.pushT = 0.35;
  if (!v) return;
  P.h = Math.atan2(v.x - P.x, v.z - P.z);
  if (sim.knock(v, 'push')) police.crime(1);
}

// ---------- the police ----------
const police = new Police({ scene, world, groundY, waterY: (x, z) => stage.waterY(x, z), get kit() { return villagerKit; }, addNews: (t) => addNews(t), bounds: B });
const policeMeta = stage.meta && stage.meta.police;
if (policeMeta && params.get('nopolice') == null) police.load(base + policeMeta.model).catch((e) => console.error('police model', e));
const PS = { x: 0, z: 0, h: 0, speed: 0, riding: false, push(dx, dz) { const [x, z] = collide(P.x + dx, P.z + dz, P.y); P.x = x; P.z = z; } };
function stepPolice(dt) {
  PS.x = P.x; PS.z = P.z; PS.h = P.h; PS.riding = R.on; PS.speed = R.on ? Math.abs(ride.v) : P.down > 0 ? 0 : Math.hypot(P.vx, P.vz);
  const r = police.update(dt, PS);
  if (r === 'ram' && R.on) ride.crash('car');
  if (r === 'arrest') {
    if (R.on) dismount(false);
    police.clear(); ride.park();
    const [fx, fz] = ride.front || [ride.x + 2, ride.z];
    P.x = fx; P.z = fz; P.y = groundY(fx, fz) + 0.1; P.vx = P.vz = P.vy = 0; P.down = 0; P.h = ride.h + Math.PI;
    cam.tx = P.x; cam.tz = P.z; cam.ty = P.y + 1.4;
    addNews('পুলিশ আপনাকে ধরে ফেলল! থানায় কিছুক্ষণ বসিয়ে সতর্ক করে ছেড়ে দিয়েছে। আপনি আবার গ্যারেজের সামনে।');
  }
}

// a scripted ride for checking on a machine with no screen: ?ridetest
function rideTest() {
  const out = { start: [ride.x, ride.z].map((v) => +v.toFixed(1)) };
  [P.x, P.z] = ride.front; mount(); out.mounted = R.on;
  // follow the roads to a point some 250 m off, the way a player would
  const G = police.ensureGraph();
  let path = null;
  if (G && G.count) { const s0 = G.nearest(ride.x, ride.z, 80); let best = -1, bd = 1e9; for (let i = 0; i < G.count; i += 7) { const d = Math.abs(Math.hypot(G.X[i] - ride.x, G.Z[i] - ride.z) - 250); if (d < bd) { bd = d; best = i; } } path = G.path(s0, best, 20000); }
  out.pathLen = path ? path.length : 0;
  let t = 0, maxV = 0, dist = 0, lx = ride.x, lz = ride.z, pi = 0, roadT = 0, frames = 0;
  R.test = () => {
    t += 1 / 60; frames++; if (ride.surface(ride.x, ride.z) === 'road') roadT++;
    if (!path) return { thr: 0.6, brk: 0, st: 0 };
    while (pi < path.length - 1 && Math.hypot(path[pi][0] - ride.x, path[pi][1] - ride.z) < 6) pi++;
    const [tx, tz] = path[pi]; let dh = Math.atan2(tx - ride.x, tz - ride.z) - ride.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
    const turn = Math.abs(dh);
    return { thr: turn > 0.6 ? 0.2 : Math.abs(ride.v) < 16 ? 1 : 0.3, brk: turn > 0.9 && ride.v > 6 ? 1 : 0, st: THREE.MathUtils.clamp(-dh * 2, -1, 1) };
  };
  const iv = setInterval(() => {
    maxV = Math.max(maxV, Math.abs(ride.v)); dist += Math.hypot(ride.x - lx, ride.z - lz); lx = ride.x; lz = ride.z;
    if (t > 25 || !R.on || (path && pi >= path.length - 1)) {
      clearInterval(iv); R.test = null;
      Object.assign(out, { secs: +t.toFixed(1), maxKmh: Math.round(maxV * 3.6), dist: Math.round(dist), end: [ride.x, ride.z].map((v) => +v.toFixed(1)), pathDone: path ? pi + '/' + path.length : '-', onRoad: frames ? Math.round(roadT / frames * 100) + '%' : '-', crash: R.lastCrash || null, riding: R.on });
      const d = $('#dbg'); if (d) d.textContent += '\nridetest ' + JSON.stringify(out);
      if (params.has('crimetest')) crimeTest();
    }
  }, 100);
}
function crimeTest() {
  if (R.on) { ride.v = 0; dismount(false); }
  const out = {};
  police.crime(2, 'test'); out.stars = police.stars;
  let n = 0; const iv = setInterval(() => {
    n++;
    if (n === 20 || n === 80 || n === 160) { const c = police.cars[0]; out['t' + n / 10] = { cars: police.cars.length, d: c ? Math.round(Math.hypot(c.x - P.x, c.z - P.z)) : null, v: c ? +c.v.toFixed(1) : null, mode: c && c.mode, officer: !!(c && c.officer), stars: police.stars }; }
    if (n >= 160) { clearInterval(iv); out.graph = police.graph && police.graph.count; const d = $('#dbg'); if (d) d.textContent += '\ncrimetest ' + JSON.stringify(out); }
  }, 100);
}

// ---------- selection, follow ----------
let selected = null, following = false;
function select(id, follow = false) {
  selected = id; panelOpen = true; renderInfo(true); $('#info').classList.add('open');
  if (follow) startFollow();
}
function startFollow() { if (!selected) return; following = true; renderInfo(true); }
function stopFollow() { following = false; renderInfo(true); }
function toggleFollow() { following ? stopFollow() : startFollow(); }
function goNear() {
  const v = sim.byId[selected]; if (!v) return;
  let x = v.x, z = v.z;
  if (v.hidden) { const f = sim.homes[v.home].f; if (v.act && v.act.place === 'mosque') { x = PLACES.mosque.x; z = PLACES.mosque.z + 6; } else { x = f.door[0]; z = f.door[1]; } }
  else { x -= Math.sin(v.h) * 2.2; z -= Math.cos(v.h) * 2.2; }
  const [cx, cz] = collide(x, z, groundY(x, z)); P.x = cx; P.z = cz; P.y = groundY(cx, cz) + 0.2; P.vx = P.vz = P.vy = 0;
  following = false; cam.yaw = Math.atan2(v.x - P.x, v.z - P.z); renderInfo(true);
}
let panelOpen = false;
$('#info .close').onclick = () => { $('#info').classList.remove('open'); panelOpen = false; selected = null; following = false; };

// ---------- HUD ----------
let speed = Number(params.get('speed') ?? 1);
const SPEEDS = [0, 1, 4, 15, 60];
function setSpeed(s) { speed = s; document.querySelectorAll('#speeds button').forEach((b) => b.classList.toggle('on', Number(b.dataset.s) === s)); }
document.querySelectorAll('#speeds button').forEach((b) => (b.onclick = () => setSpeed(Number(b.dataset.s))));
setSpeed(speed);

const newsEl = $('#news');
function addNews(text, who = null) {
  const d = document.createElement('div'); d.className = 'n';
  d.innerHTML = `<b>${clockText(sim.t)}</b> ${esc(text)}`;
  if (who) { d.classList.add('who'); d.onclick = () => select(who, true); }
  newsEl.prepend(d);
  while (newsEl.children.length > (quality.low ? 3 : 5)) newsEl.lastChild.remove();
  setTimeout(() => d.classList.add('old'), 14000);
}
sim.listeners.push((t, who) => addNews(t, who));
for (const n of sim.news.slice(-3)) addNews(n.text, n.who);

const NEED_NAMES = [['food', 'পেট ভরা'], ['energy', 'শক্তি'], ['social', 'সঙ্গ'], ['fun', 'মন ভালো'], ['hygiene', 'পরিচ্ছন্ন']];
let lastInfoKey = '';
function renderInfo(force) {
  const box = $('#info .body');
  const v = sim.byId[selected]; if (!v) return;
  const home = sim.homes[v.home];
  const st = sim.status(v) + (v.sick ? ' (জ্বর)' : '');
  const where = v.hidden ? (v.act?.place === 'mosque' ? 'মসজিদের ভেতরে' : 'ঘরের ভেতরে') : '';
  const fam = Object.entries(v.relKind).map(([id, k]) => `${sim.byId[id].name} <i>(${k})</i>`).join(', ');
  const friends = Object.entries(v.rel).filter(([id]) => !v.relKind[id]).sort((a, b) => b[1] - a[1]).slice(0, 3)
    .map(([id, n]) => `${sim.byId[id].name} <i>${relWord(n)}</i>`).join(', ');
  const foes = Object.entries(v.rel).filter(([id, n]) => n < -5).map(([id]) => sim.byId[id].name).join(', ');
  const key = selected + st + where + following + Math.round(Object.values(v.needs).reduce((a, b) => a + b, 0)) + v.diary.length + home.money + fam + friends;
  if (!force && key === lastInfoKey) return; lastInfoKey = key;
  const job = JOBS[v.job].title + (v.job === 'student' && v.helps ? ', বাবার সাথে মাঠেও যায়' : '');
  box.innerHTML = `
    <div class="who"><span class="nm">${esc(v.name)}</span> <span class="ag">${toBn(v.age)} বছর · ${job}</span></div>
    <div class="st">${esc(st)}${where ? ` <span class="wh">· ${where}</span>` : ''}</div>
    <div class="btns"><button id="bFollow" class="${following ? 'on' : ''}">${following ? 'অনুসরণ থামান' : 'অনুসরণ করুন'}</button><button id="bNear">কাছে যান</button></div>
    <div class="needs">${NEED_NAMES.map(([k, n]) => `<div class="nd"><span>${n}</span><i><b style="width:${Math.round(v.needs[k])}%;background:${barCol(v.needs[k])}"></b></i></div>`).join('')}</div>
    <div class="fam"><b>${esc(home.name)}</b>: চাল ${toBn(Math.round(home.rice))} কেজি · মাছ ${toBn(Math.round(home.fish))}টা · ${toBn(Math.round(home.money))} টাকা</div>
    ${fam ? `<div class="rel"><b>পরিবার:</b> ${fam}</div>` : ''}
    ${friends ? `<div class="rel"><b>কাছের মানুষ:</b> ${friends}</div>` : ''}
    ${foes ? `<div class="rel bad"><b>মনোমালিন্য:</b> ${foes}</div>` : ''}
    <div class="diary"><b>আজকের দিনলিপি</b>${v.diary.slice(-6).reverse().map((d) => `<div><span>${clockText(d.t)}</span> ${esc(d.text)}</div>`).join('')}</div>`;
  $('#bFollow').onclick = toggleFollow; $('#bNear').onclick = goNear;
}
const relWord = (n) => (n > 85 ? '(খুব আপন)' : n > 50 ? '(বন্ধু)' : n > 25 ? '(পরিচিত)' : '');
const barCol = (n) => (n > 55 ? '#5cb85c' : n > 28 ? '#f0ad4e' : '#d9534f');

// villager list
function renderList() {
  const el = $('#list .grid');
  el.innerHTML = sim.v.map((v) => `<button data-id="${v.id}"><b>${esc(v.name)}</b><span>${esc(sim.status(v))}</span></button>`).join('');
  el.querySelectorAll('button').forEach((b) => (b.onclick = () => { $('#list').classList.remove('open'); select(b.dataset.id, true); }));
}
$('#bList').onclick = () => { renderList(); $('#list').classList.toggle('open'); $('#map').classList.remove('open'); };
$('#list .close').onclick = () => $('#list').classList.remove('open');
$('#bMap').onclick = () => toggleMap();
$('#map .close').onclick = () => $('#map').classList.remove('open');
function toggleMap() { $('#map').classList.toggle('open'); $('#list').classList.remove('open'); }
$('#bHelp').onclick = () => $('#start').classList.remove('gone');

// ---------- maps ----------
function drawBase(ctx, S, labels) {
  const k = S / SB.L, X = (x) => (x - SB.x0) * k, Z = (z) => (z - SB.z0) * k;
  const f = stage.field;
  if (f) {
    // shade the baked height grid: water blue, high places (roofs) brown, ground green
    const img = ctx.createImageData(f.nx, f.nz); let lo = 1e9, hi = -1e9;
    for (let i = 0; i < f.g.length; i++) { const h = f.g[i] / 100; if (h > 300) continue; if (h < lo) lo = h; if (h > hi) hi = h; }
    for (let j = 0; j < f.nz; j++) for (let i = 0; i < f.nx; i++) {
      const h = f.gh(i, j), w = f.wh(i, j), o = (j * f.nx + i) * 4;
      let c;
      if (h > 300) c = [38, 51, 43];
      else if (w != null && w > h + 0.1) c = [63, 127, 176];
      else if (!f.ok(i, j) && h > lo + 1.5) c = [150, 105, 70];
      else { const t = Math.min(1, (h - lo) / Math.max(1, hi - lo)); c = [110 + t * 60, 160 + t * 30, 85]; }
      img.data.set([...c, 255], o);
    }
    const tmp = document.createElement('canvas'); tmp.width = f.nx; tmp.height = f.nz; tmp.getContext('2d').putImageData(img, 0, 0);
    ctx.fillStyle = '#26332b'; ctx.fillRect(0, 0, S, S);
    ctx.imageSmoothingEnabled = true; ctx.drawImage(tmp, X(f.minX), Z(f.minZ), f.nx * f.cell * k, f.nz * f.cell * k);
    if (trees) { ctx.fillStyle = '#2f6b2a'; for (const t of trees.list) { if (t.x < f.minX || t.z < f.minZ || t.x > f.minX + f.nx * f.cell || t.z > f.minZ + f.nz * f.cell) continue; ctx.beginPath(); ctx.arc(X(t.x), Z(t.z), Math.max(1.2, 3.5 * t.s * k * 2), 0, 7); ctx.fill(); } }
  } else {
    ctx.fillStyle = '#7fae5a'; ctx.fillRect(0, 0, S, S);
    for (const h of HOMES) { ctx.fillStyle = '#9a6b45'; ctx.save(); ctx.translate(X(h.x), Z(h.z)); ctx.rotate(-h.rot); const w = (h.big ? 10 : 8) * k, d = (h.big ? 7 : 6) * k; ctx.fillRect(-w / 2, -d / 2, w, d); ctx.restore(); }
    for (const id in PLACES) { const p = PLACES[id]; ctx.fillStyle = '#d9c38f'; ctx.beginPath(); ctx.arc(X(p.x), Z(p.z), Math.max(3, 4 * k), 0, 7); ctx.fill(); }
  }
  if (labels) {
    ctx.font = `bold ${Math.round(S / 46)}px "Noto Sans Bengali", sans-serif`; ctx.textAlign = 'center';
    const lab = (t, x, z) => { ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 3; ctx.strokeText(t, X(x), Z(z)); ctx.fillStyle = '#fff'; ctx.fillText(t, X(x), Z(z)); };
    for (const id of ['hat', 'tea', 'mosque', 'school', 'banyan', 'field', 'pond']) { const p = PLACES[id]; lab(p.name.replace('স্নানঘাটা প্রাথমিক বিদ্যালয়', 'স্কুল').replace('কাশেমের চায়ের দোকান', 'চায়ের দোকান'), p.x, p.z - 5); }
    for (const h of HOMES) lab(h.name.replace(' বাড়ি', '').replace('র বাড়ি', ''), h.x, h.z + 9);
  }
}
const mini = $('#mini'), mctx = mini.getContext('2d');
const big = $('#bigmap'), bctx = big.getContext('2d');
const miniBase = document.createElement('canvas'); miniBase.width = miniBase.height = 300; if (!world) drawBase(miniBase.getContext('2d'), 300, false);
const bigBase = document.createElement('canvas'); bigBase.width = bigBase.height = 900; if (!world) drawBase(bigBase.getContext('2d'), 900, true);
if (world) {
  $('#mapView').style.display = 'inline-block'; $('#mapHint').textContent = 'কারও বিন্দুতে চাপলে তাঁকে অনুসরণ করবেন। ফাঁকা জায়গায় চাপলে সেখানে চলে যাবেন। কমলা তীর আপনি, হলুদ দাগ আপনার টানেলের রাস্তা।';
  $('#mapView').onclick = () => { bigAll = !bigAll; $('#mapView').textContent = bigAll ? 'গ্রামের কাছে দেখুন' : 'পুরো ৫ কিমি দেখুন'; drawBig(); };
}
// real map: crop of the painted ground, at any zoom
const bigBox = () => (!world ? SB : bigAll ? SB : { x0: -620, z0: -620, L: 1240 });
function drawWorld(ctx, S, box, labels) {
  const c = world.canvas, W = c.width, k = W / (world.bounds.x1 - world.bounds.x0);
  ctx.fillStyle = '#26332b'; ctx.fillRect(0, 0, S, S);
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(c, (box.x0 - world.bounds.x0) * k, (box.z0 - world.bounds.z0) * k, box.L * k, box.L * k, 0, 0, S, S);
  const q = S / box.L, X = (x) => (x - box.x0) * q, Z = (z) => (z - box.z0) * q;
  // roads on top, so they read at any zoom
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const rd of world.data.roads) { ctx.strokeStyle = rd.paved >= 1 ? '#6d6b66' : '#b59670'; ctx.lineWidth = Math.max(1.2, rd.w * q); ctx.beginPath(); rd.pts.forEach((p, i) => (i ? ctx.lineTo(X(p[0]), Z(p[1])) : ctx.moveTo(X(p[0]), Z(p[1])))); ctx.stroke(); }
  if (box.L > 2000) { ctx.fillStyle = '#5f554a'; for (const b of world.data.buildings) ctx.fillRect(X(b.c[0]) - 1, Z(b.c[1]) - 1, 2, 2); }
  for (const t of forest) if (t.list[0] && t.list[0].at) for (const b of t.list) { ctx.fillStyle = 'rgba(40,90,30,0.85)'; ctx.beginPath(); ctx.arc(X(b.x), Z(b.z), Math.max(3, 10 * b.s * q), 0, 7); ctx.fill(); }
  if (world.model) { const m = world.model; ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.strokeRect(X(m.x0), Z(m.z0), (m.x1 - m.x0) * q, (m.z1 - m.z0) * q); }
  if (!labels) return;
  ctx.font = `bold ${Math.round(S / 50)}px "Noto Sans Bengali", sans-serif`; ctx.textAlign = 'center';
  const lab = (t, x, z, col = '#fff') => { if (x < box.x0 || z < box.z0 || x > box.x0 + box.L || z > box.z0 + box.L) return; ctx.strokeStyle = 'rgba(0,0,0,0.65)'; ctx.lineWidth = 3; ctx.strokeText(t, X(x), Z(z)); ctx.fillStyle = col; ctx.fillText(t, X(x), Z(z)); };
  for (const p of world.data.places) if (p.name) lab(p.name, p.x, p.z, '#ffe9a8');
  if (world.model) lab('আপনার টানেল আর রাস্তা', world.model.cx, world.model.z0 - 12, '#ffd166');
  if (box.L < 2000) {
    for (const id of ['hat', 'tea', 'mosque', 'school', 'banyan', 'field', 'pond']) { const p = PLACES[id]; lab(p.name.replace('স্নানঘাটা প্রাথমিক বিদ্যালয়', 'স্কুল').replace('কাশেমের চায়ের দোকান', 'চায়ের দোকান'), p.x, p.z - 6); }
    for (const h of HOMES) lab(h.name.replace(' বাড়ি', '').replace('র বাড়ি', ''), h.x, h.z + 10);
  }
}
function drawDots(ctx, S, scale, box = SB) {
  const k = S / box.L, X = (x) => (x - box.x0) * k, Z = (z) => (z - box.z0) * k;
  for (const v of sim.v) {
    if (v.hidden) continue;
    ctx.fillStyle = v.id === selected ? '#ffd166' : v.child ? '#7fd4ff' : v.g === 'f' ? '#ff8fb1' : '#ffffff';
    ctx.beginPath(); ctx.arc(X(v.x), Z(v.z), (v.id === selected ? 5 : 3) * scale, 0, 7); ctx.fill();
    ctx.strokeStyle = '#222'; ctx.lineWidth = scale; ctx.stroke();
  }
  ctx.save(); ctx.translate(X(P.x), Z(P.z)); ctx.rotate(-P.h + Math.PI);
  ctx.fillStyle = '#ff5a36'; ctx.beginPath(); ctx.moveTo(0, -7 * scale); ctx.lineTo(5 * scale, 5 * scale); ctx.lineTo(-5 * scale, 5 * scale); ctx.fill(); ctx.restore();
}
function drawMini() {
  const S = mini.width; mctx.clearRect(0, 0, S, S);
  if (world) {
    const box = { x0: P.x - 130, z0: P.z - 130, L: 260 };
    mctx.save(); mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2 - 2, 0, 7); mctx.clip();
    drawWorld(mctx, S, box, false); drawDots(mctx, S, 0.8, box); mctx.restore();
    mctx.strokeStyle = 'rgba(255,255,255,0.85)'; mctx.lineWidth = 3; mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2 - 2, 0, 7); mctx.stroke();
    return;
  }
  // centred on the player, zoomed
  const zoom = 2.6 * SB.L / (MAP * 2), k = 300 / SB.L;
  mctx.save(); mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2 - 2, 0, 7); mctx.clip();
  mctx.translate(S / 2, S / 2); mctx.scale(zoom * S / 300, zoom * S / 300); mctx.translate(-(P.x - SB.x0) * k, -(P.z - SB.z0) * k);
  mctx.drawImage(miniBase, 0, 0); drawDots(mctx, 300, 0.45); mctx.restore();
  mctx.strokeStyle = 'rgba(255,255,255,0.85)'; mctx.lineWidth = 3; mctx.beginPath(); mctx.arc(S / 2, S / 2, S / 2 - 2, 0, 7); mctx.stroke();
}
function drawBig() { if (world) { const b = bigBox(); drawWorld(bctx, 900, b, true); drawDots(bctx, 900, bigAll ? 1.2 : 2.2, b); return; } bctx.drawImage(bigBase, 0, 0); drawDots(bctx, 900, 2.2); }
big.addEventListener('click', (e) => {
  const box = bigBox(), r = big.getBoundingClientRect(), x = box.x0 + (e.clientX - r.left) / r.width * box.L, z = box.z0 + (e.clientY - r.top) / r.height * box.L;
  let best = null, bd = (box.L / 900 * 14) ** 2;
  for (const v of sim.v) { if (v.hidden) continue; const d = (v.x - x) ** 2 + (v.z - z) ** 2; if (d < bd) { bd = d; best = v; } }
  if (best) { $('#map').classList.remove('open'); select(best.id, true); return; }
  // real map: tap anywhere else to go there
  if (world && x > B.x0 + 5 && x < B.x1 - 5 && z > B.z0 + 5 && z < B.z1 - 5) {
    const [cx, cz] = collide(x, z, groundY(x, z)); P.x = cx; P.z = cz; P.y = groundY(cx, cz) + 0.3; P.vx = P.vz = P.vy = 0; following = false;
    cam.tx = P.x; cam.tz = P.z; cam.ty = P.y + 1.4; $('#map').classList.remove('open');
  }
});
mini.onclick = () => toggleMap();

// ---------- start screen ----------
$('#go').onclick = () => { $('#start').classList.add('gone'); };
if (params.has('nostart')) $('#start').classList.add('gone');
if (params.get('follow')) select(params.get('follow'), true);
if (no3d) { $('#no3d').style.display = 'block'; $('#start').classList.add('gone'); $('#map').classList.add('open'); }

// ---------- main loop ----------
const clock = new THREE.Clock();
let hudT = 0, mapT = 0, fps = 60, fpsT = 0, frames = 0, lowered = false;
const camPos = new THREE.Vector3(), tgt = new THREE.Vector3();
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, clock.getDelta());
  // simulation (substeps keep walking smooth at high speed)
  let dm = dt * 0.5 * speed, mv = dt * speed;
  const n = Math.max(1, Math.ceil(dm / 0.5));
  for (let i = 0; i < n; i++) sim.update(dm / n, mv / n);
  if (R.on) stepRide(dt); else { stepPlayer(dt); stepRide(dt); }
  stepPolice(dt);
  if (world && world.airport) world.airport.tick(dt);
  // camera target
  if (following && selected) {
    const p = people.byId[selected];
    if (!p.v.hidden) tgt.set(p.v.x, p.y + 1.3 * p.sc, p.v.z);
  } else tgt.set(P.x, P.y + 1.4, P.z);
  // on the bike the camera swings round behind it (unless the screen was dragged just now)
  if (R.on && performance.now() - cam.lastDrag > 1500 && ride.v > 1) { let dh = ride.h - cam.yaw; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); cam.yaw += dh * Math.min(1, dt * 2.4); }
  const ease = 1 - Math.pow(0.0005, dt);
  cam.tx += (tgt.x - cam.tx) * ease; cam.ty += (tgt.y - cam.ty) * ease; cam.tz += (tgt.z - cam.tz) * ease;
  const cp = Math.cos(cam.pitch);
  camPos.set(cam.tx - Math.sin(cam.yaw) * cam.dist * cp, cam.ty + Math.sin(cam.pitch) * cam.dist, cam.tz - Math.cos(cam.yaw) * cam.dist * cp);
  // in the tunnel the camera stays inside it: it comes closer rather than go into a wall or the roof
  if (world && world.inTube(cam.tx, cam.tz)) {
    const dx = camPos.x - cam.tx, dy = camPos.y - cam.ty, dz = camPos.z - cam.tz, D = Math.hypot(dx, dy, dz);
    for (let s = 0.3; s <= D; s += 0.3) { const f = s / D; if (world.camSolid(cam.tx + dx * f, cam.ty + dy * f, cam.tz + dz * f)) { const t = Math.max(0.6 / D, (s - 0.7) / D); camPos.set(cam.tx + dx * t, cam.ty + dy * t, cam.tz + dz * t); break; } }
  }
  const gy = Math.max(stage.camFloor(camPos.x, camPos.z, camPos.y), stage.waterY(camPos.x, camPos.z) ?? -99) + 0.4; if (camPos.y < gy) camPos.y = gy;
  camera.position.copy(camPos); camera.lookAt(cam.tx, cam.ty, cam.tz);
  sun.target.position.set(cam.tx, 0, cam.tz);
  stage.update(dt, sim, camPos, sun, hemi, scene, renderer);
  people.update(dt, speed, camPos, selected);
  for (const t of forest) t.update(dt, camPos);
  playerBody.root.visible = !(following && cam.dist < 2);
  // HUD
  hudT -= dt; mapT -= dt;
  if (hudT <= 0) {
    hudT = 0.25;
    const w = sim.weather.raining ? 'বৃষ্টি' : (sim.hour() > 6.6 && sim.hour() < 17.2 ? 'রোদ' : 'রাত');
    $('#clock').textContent = clockText(sim.t);
    $('#day').textContent = `${DAY_NAMES[sim.dow()]} · দিন ${toBn(sim.day())} · ${w}${sim.isHat() ? ' · হাটবার' : ''}`;
    if (selected && panelOpen) renderInfo(false);
    if ($('#list').classList.contains('open')) { const bs = $('#list .grid').children; sim.v.forEach((v, i) => { if (bs[i]) bs[i].lastChild.textContent = sim.status(v); }); }
    $('#swim').classList.toggle('on', P.swim);
    // the bike's buttons: get on near it, get off while riding; push someone close by
    const nearBike = ride.ready && !R.on && ride.fallen === 0 && P.down <= 0 && ride.near(P.x, P.z) < 3.1;
    const rb = $('#ride'); rb.classList.toggle('show', R.on || nearBike); rb.textContent = R.on ? (isTouch ? 'নামুন' : 'নামুন (E)') : (isTouch ? 'বাইকে উঠুন' : 'বাইকে উঠুন (E)');
    $('#push').classList.toggle('show', !R.on && P.down <= 0 && !!nearVictim(1.9));
    if (!isTouch) $('#push').textContent = 'ধাক্কা (G)';
    if (R.on) $('#speedo').textContent = toBn(Math.round(Math.abs(ride.v) * 3.6)) + ' কিমি/ঘ';
  }
  if (mapT <= 0) { mapT = quality.low ? 0.2 : 0.1; drawMini(); if ($('#map').classList.contains('open')) drawBig(); }
  renderer.render(scene, camera);
  // adaptive quality on slow phones
  frames++; fpsT += dt;
  if (fpsT > 2) { fps = frames / fpsT; frames = 0; fpsT = 0; if (fps < 28 && !lowered) { lowered = true; renderer.setPixelRatio(1); renderer.shadowMap.enabled = false; sun.castShadow = false; scene.traverse((o) => { if (o.material) o.material.needsUpdate = true; }); } }
}
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });
frame();
window.__village = { sim, P, cam, select, setSpeed, ride, police, R };
document.body.classList.add('ready');
