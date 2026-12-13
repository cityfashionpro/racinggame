import * as THREE from 'three';
import { START, OsmStore, clearCache, unproject, project, tileKey, TILE, loadErrors, loadLog } from './geo.js';
import { Route, fallbackRaw, GOAL } from './route.js';
import { Mapillary, getToken, setToken } from './mapillary.js';
import { RoadBuilder } from './road.js';
import { World } from './world.js';
import { Skyline } from './skyline.js';
import { Car } from './car.js';
import { Traffic } from './traffic.js';
import { loadRoadKit } from './roadkit.js';
import { loadCoach } from './coach.js';
import { Pedestrians } from './people.js';
import { Input } from './input.js';
import * as T from './textures.js';
import { loadBanglaFont } from './vehicles.js';

await loadBanglaFont();

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');

// ---------- quality presets ----------
const PRESETS = {
  low: { pr: 1.0, shadows: false, shadowSize: 0, fogFar: 380, buildingRadius: 90, traffic: 8, aniso: 1, aa: false, fillers: true },
  medium: { pr: 1.5, shadows: true, shadowSize: 1024, fogFar: 650, buildingRadius: 140, traffic: 14, aniso: 4, aa: true, fillers: true },
  high: { pr: 2.0, shadows: true, shadowSize: 2048, fogFar: 950, buildingRadius: 200, traffic: 20, aniso: 8, aa: true, fillers: true },
};
const savedQ = localStorage.getItem('rg-quality') || 'auto';
const qName = savedQ === 'auto' ? (isTouch || Math.min(screen.width, screen.height) < 700 ? 'low' : 'medium') : savedQ;
const Q = { ...(PRESETS[qName] || PRESETS.medium), name: PRESETS[qName] ? qName : 'medium' };
for (const id of ['quality', 'quality2']) {
  $(id).value = savedQ;
  $(id).addEventListener('change', (e) => { localStorage.setItem('rg-quality', e.target.value); location.reload(); });
}

// ---------- renderer / scene ----------
const canvas = $('game');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: Q.aa, powerPreference: 'high-performance' });
} catch (err) {
  // No 3D here: keep the game logic running (useful for checks) but say so plainly.
  console.error(err);
  $('webglWarn').textContent = 'এই ব্রাউজারে 3D (WebGL) চলছে না, তাই ছবি দেখা যাবে না। Chrome বা Firefox-এর নতুন ভার্সনে খুলে দেখো, আর ব্রাউজারের সেটিংসে hardware acceleration চালু আছে কিনা দেখো।';
  renderer = { shadowMap: {}, setPixelRatio() {}, setSize() {}, render() {}, outputColorSpace: '' };
}
let pixelRatio = Math.min(window.devicePixelRatio || 1, Q.pr);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
// filmic response keeps the bright hazy sky from clipping and softens colours
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const HAZE = 0xcfc9b8; // Dhaka's dusty, hazy daylight: warm beige near the ground
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.Fog(HAZE, 40, Q.fogFar);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.3, Q.fogFar + 50);

scene.add(new THREE.HemisphereLight(0xe9ecee, 0x7a6a52, 1.5));
const sun = new THREE.DirectionalLight(0xffe7c2, 2.3);
sun.position.set(-60, 120, 40);
scene.add(sun, sun.target);
if (Q.shadows) {
  sun.castShadow = true;
  sun.shadow.mapSize.set(Q.shadowSize, Q.shadowSize);
  const c = sun.shadow.camera;
  c.left = -60; c.right = 60; c.top = 60; c.bottom = -60; c.near = 10; c.far = 300;
  sun.shadow.bias = -0.0005;
}

const tex = {
  facades: T.facadeTextures(Q.aniso), fascia: T.fasciaTexture(Q.aniso), pier: T.pierTexture(Q.aniso),
  asphalt: T.asphaltTexture(Q.aniso), plainRoad: T.plainRoadTexture(Q.aniso), sidewalk: T.sidewalkTexture(Q.aniso),
  shutter: T.shutterTexture(Q.aniso), water: T.waterTexture(Q.aniso),
  pothole: T.potholeTexture(), patch: T.patchTexture(), ground: T.groundTexture(Q.aniso),
};
tex.facade = tex.facades[0];
tex.roadKit = await loadRoadKit(Q);
tex.ground.repeat.set(2500, 2500);

// Sky dome that follows the camera: washed-out blue overhead, dusty beige at
// the horizon, matching the fog so far buildings melt into the haze.
const skyTex = T.skyTexture();
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(Q.fogFar * 0.98, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
);
{
  // v from the horizon (0) to the zenith (1)
  const uv = sky.geometry.attributes.uv, pos = sky.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setY(i, Math.min(1, Math.max(0, pos.getY(i) / (Q.fogFar * 0.98)) * 1.6));
}
sky.renderOrder = -1;
scene.add(sky);
// a soft sun glow sprite
const glowC = document.createElement('canvas'); glowC.width = glowC.height = 128;
{
  const g = glowC.getContext('2d');
  if (g) {
    const grd = g.createRadialGradient(64, 64, 2, 64, 64, 64);
    grd.addColorStop(0, 'rgba(255,250,235,1)'); grd.addColorStop(0.15, 'rgba(255,240,210,0.6)'); grd.addColorStop(1, 'rgba(255,230,200,0)');
    g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  }
}
const sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(glowC), fog: false, depthWrite: false, transparent: true }));
sunGlow.scale.setScalar(Q.fogFar * 0.35);
sky.add(sunGlow);
sunGlow.position.set(-60, 120, 40).normalize().multiplyScalar(Q.fogFar * 0.9);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(30000, 30000), new THREE.MeshLambertMaterial({ map: tex.ground, polygonOffset: true, polygonOffsetFactor: 4, polygonOffsetUnits: 8 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.04; // pushed back so it never covers the road far from the camera
ground.receiveShadow = true;
scene.add(ground);

// ---------- game objects ----------
const store = new OsmStore();
const route = new Route(store);
const road = new RoadBuilder(scene, tex);
const world = new World(scene, tex, Q);
const skyline = new Skyline(scene, Q, world);
const car = new Car(scene);
const traffic = new Traffic(scene, Q.traffic);
// the coach model loads in the background; buses stand in until it is ready
loadCoach(renderer, Q.name);
const people = new Pedestrians(scene, Q.traffic * 2);
const input = new Input();
let usingFallback = false;

function setStatus(msg) { $('loadStatus').textContent = msg; $('status').textContent = msg; }

// Optional Mapillary layer: detected lamps, poles, signals, billboards + real photo.
const mly = new Mapillary(setStatus);
function addMapillary(lat, lon) {
  if (!mly.enabled) return;
  const key = tileKey(lat, lon);
  const [ty, tx] = key.split('_').map(Number);
  mly.featuresForTile(ty * TILE, tx * TILE, (ty + 1) * TILE, (tx + 1) * TILE, key).then((nodes) => {
    if (!nodes.length) return;
    world.addData({ ways: [], nodes });
    if (route.fine.length > 1) world.update(route);
  });
}

// Load map tiles and walk the road forward until it is `target` metres long.
let growing = null;
function grow(target) {
  if (growing || route.done) return growing;
  growing = (async () => {
    let guard = 0;
    while (route.length < target && !route.done && guard++ < 12) {
      const r = route.extend(target - route.length + 100);
      if (r.need) {
        const fresh = await store.ensure(r.need.lat, r.need.lon, setStatus);
        if (fresh) { world.addData(fresh); addMapillary(r.need.lat, r.need.lon); }
      } else if (!r.added) break;
    }
    road.update(route);
    world.update(route);
    setStatus(route.done ? 'রাস্তার ম্যাপ ডেটা এখানে শেষ' : '');
  })().catch((err) => {
    console.error(err);
    setStatus('সামনের রাস্তার ডেটা আনা যায়নি, একটু পরে আবার চেষ্টা করব');
    retryAt = performance.now() + 8000;
  }).finally(() => { growing = null; });
  return growing;
}
let retryAt = 0;

async function boot() {
  try {
    setStatus('বাবুবাজারের ম্যাপ ডেটা আনছি…');
    const fresh = await store.ensure(START.lat, START.lon, setStatus);
    if (fresh) world.addData(fresh);
    addMapillary(START.lat, START.lon);
    // also preload the tile in the driving direction
    const h = (START.heading * Math.PI) / 180;
    const ahead = unproject(Math.sin(h) * 500, -Math.cos(h) * 500);
    const f2 = await store.ensure(ahead.lat, ahead.lon, setStatus);
    if (f2) world.addData(f2);
    if (!route.start()) throw new Error('No road near the start point');
    await grow(1500);
    if (route.length < 50) throw new Error('Route too short');
  } catch (err) {
    console.warn('Using fallback road', err);
    usingFallback = true;
    route.raw = fallbackRaw();
    route.done = true;
    route.fine = [];
    route.rebuildFine(0);
    road.update(route);
    world.update(route);
  }
  car.placeAt(route, 6, route.fine[3].w / 4);
  setStatus(usingFallback
    ? 'OpenStreetMap থেকে ডেটা আনা যায়নি, তাই আনুমানিক রাস্তা দেখাচ্ছি। ইন্টারনেট ঠিক থাকলে পরে আবার খোলো।'
    : `রাস্তা তৈরি: ${(route.length / 1000).toFixed(1)} কিমি, চালালে সামনে আরও তৈরি হবে`);
  $('startBtn').disabled = false;
  if (new URLSearchParams(location.search).has('diag')) showDiag();
}

// ?diag in the address shows which real roads the route follows (for checking).
function showDiag() {
  const parts = [];
  let s = 0, prev = null, last = null;
  for (let i = 0; i < route.raw.length; i++) {
    const r = route.raw[i];
    if (last) s += Math.hypot(r.x - last.x, r.z - last.z);
    last = r;
    const t = r.attr || {};
    const label = [t.ref, t.name, t.highway, t.bridge && t.bridge !== 'no' ? 'bridge' : ''].filter(Boolean).join(' / ');
    if (label !== prev) { parts.push(`${(s / 1000).toFixed(2)} km: ${label}`); prev = label; }
  }
  const end = route.raw[route.raw.length - 1];
  parts.push(`end ${(route.length / 1000).toFixed(2)} km at ${end.lat.toFixed(5)}, ${end.lon.toFixed(5)} done=${route.done} fallback=${usingFallback}`);
  parts.push(`car ${(car.s / 1000).toFixed(2)} km, ${car.kmh} km/h, tiles ${store.loadedTiles.size}, chunks ${road.chunks.filter((c) => !c.pruned).length}`);
  $('diag').textContent = parts.concat(loadLog, loadErrors.map((e) => 'ERR ' + e)).join('\n');
}
window.rgDebug = { route, car, store, showDiag, world, traffic, people, scene, road };

// ---------- UI ----------
let running = false, paused = false, camMode = 0;
$('startBtn').addEventListener('click', async () => {
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  running = true;
  $('status').textContent = usingFallback ? 'আনুমানিক রাস্তা (ম্যাপ ডেটা আসেনি)' : '';
  if (isTouch) {
    try { await document.documentElement.requestFullscreen?.(); } catch {}
    try { await screen.orientation?.lock?.('landscape'); } catch {}
  }
});
input.bindButton($('tLeft'), 'left');
input.bindButton($('tRight'), 'right');
input.bindButton($('tGas'), 'gas');
input.bindButton($('tBrake'), 'brake');
const togglePause = (v = !paused) => { paused = v; $('pause').classList.toggle('hidden', !paused); };
$('pauseBtn').addEventListener('click', () => togglePause(true));
$('resumeBtn').addEventListener('click', () => togglePause(false));
$('camBtn').addEventListener('click', () => { camMode = (camMode + 1) % 3; });
$('resetBtn').addEventListener('click', () => { resetToRoad(); togglePause(false); });
$('restartBtn').addEventListener('click', () => {
  if (road.pruned || world.pruned) { location.reload(); return; } // start area was freed from memory
  car.placeAt(route, 6, route.fine[3].w / 4); stats.t = 0; stats.holes = 0; stats.crash = 0; togglePause(false); });
$('clearBtn').addEventListener('click', () => { clearCache(); location.reload(); });
$('mlyToken').value = getToken();
$('mlySave').addEventListener('click', () => { setToken($('mlyToken').value); location.reload(); });
let showPhoto = !!getToken();
$('photoBtn').classList.toggle('hidden', !getToken());
$('photoBtn').addEventListener('click', () => { showPhoto = !showPhoto; $('photo').classList.toggle('hidden', !showPhoto); });
if (getToken()) $('osm').textContent = '© OpenStreetMap contributors · Mapillary (CC BY-SA)';
$('tiltBtn').addEventListener('click', async () => {
  if (input.useTilt) { input.useTilt = false; }
  else if (!(await input.enableTilt())) { $('tiltBtn').textContent = 'এই ফোনে কাত করে স্টিয়ারিং চলছে না'; return; }
  $('tiltBtn').textContent = 'ফোন কাত করে স্টিয়ারিং: ' + (input.useTilt ? 'চালু' : 'বন্ধ');
});
$('tiltInvBtn').addEventListener('click', () => {
  input.tiltInvert = !input.tiltInvert;
  localStorage.setItem('rg-tilt-invert', input.tiltInvert ? '1' : '0');
});
input.onAction = (a) => {
  if (!running) return;
  if (a === 'camera') camMode = (camMode + 1) % 3;
  if (a === 'reset') resetToRoad();
  if (a === 'pause') togglePause();
};
function resetToRoad() {
  const p = route.sampleAt(Math.max(6, car.s));
  car.placeAt(route, Math.max(6, Math.min(route.length - 10, car.s)), p.w / 4);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && running) togglePause(true); });

// ---------- HUD ----------
const bn = (n) => String(n).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const stats = { t: 0, holes: 0, crash: 0 };
let flashTimer = 0;
function flash(msg) { $('flash').textContent = msg; $('flash').style.opacity = 1; flashTimer = 0.9; }
const mm = $('minimap').getContext('2d');
function drawMinimap() {
  const W = 160, c = W / 2, scale = 0.32; // px per metre
  mm.clearRect(0, 0, W, W);
  mm.save();
  mm.beginPath(); mm.arc(c, c, c - 1, 0, Math.PI * 2); mm.clip();
  mm.translate(c, c);
  mm.rotate(car.yaw);
  mm.lineCap = 'round';
  const F = route.fine;
  const i0 = Math.max(0, car.idx - 260), i1 = Math.min(F.length - 1, car.idx + 260);
  mm.strokeStyle = 'rgba(255,255,255,0.85)'; mm.lineWidth = 5;
  mm.beginPath();
  for (let i = i0; i <= i1; i += 2) {
    const x = (F[i].x - car.x) * scale, y = (F[i].z - car.z) * scale;
    i === i0 ? mm.moveTo(x, y) : mm.lineTo(x, y);
  }
  mm.stroke();
  mm.restore();
  mm.fillStyle = '#ffd166';
  mm.beginPath(); mm.moveTo(c, c - 8); mm.lineTo(c - 5, c + 6); mm.lineTo(c + 5, c + 6); mm.closePath(); mm.fill();
}

// ---------- camera ----------
const camPos = new THREE.Vector3(0, 5, 10);
const look = new THREE.Vector3();
function updateCamera(dt) {
  const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  const sh = car.shake;
  const jitter = () => (Math.random() - 0.5) * sh * 0.25;
  if (camMode === 1) {
    camera.position.set(car.x + fx * 0.3, car.y + 1.25 + car.susp, car.z + fz * 0.3);
    look.set(car.x + fx * 20, car.y + 1.0, car.z + fz * 20);
    camera.position.y += jitter();
    camera.lookAt(look);
    return;
  }
  const dist = camMode === 2 ? 14 : 7.5, h = camMode === 2 ? 6.5 : 3.0;
  const target = new THREE.Vector3(car.x - fx * dist, car.y + h, car.z - fz * dist);
  camPos.lerp(target, 1 - Math.exp(-dt * 5));
  camera.position.copy(camPos);
  camera.position.x += jitter(); camera.position.y += jitter();
  look.set(car.x + fx * 4, car.y + 1.2, car.z + fz * 4);
  camera.lookAt(look);
}

// ---------- adaptive resolution ----------
let fpsAcc = 0, fpsFrames = 0, fpsShown = 0;
function adapt(dt) {
  fpsAcc += dt; fpsFrames++;
  if (fpsAcc < 2) return;
  const fps = fpsFrames / fpsAcc;
  fpsShown = Math.round(fps);
  fpsAcc = 0; fpsFrames = 0;
  const maxPR = Math.min(window.devicePixelRatio || 1, Q.pr);
  if (fps < 40 && pixelRatio > 0.6) pixelRatio = Math.max(0.6, pixelRatio - 0.15);
  else if (fps > 57 && pixelRatio < maxPR) pixelRatio = Math.min(maxPR, pixelRatio + 0.1);
  else return;
  renderer.setPixelRatio(pixelRatio);
}

// ?auto drives by itself along the left lane (for checking long stretches).
const PARAMS = new URLSearchParams(location.search);
const AUTO = PARAMS.has('auto');
function autopilot() {
  const p = route.fine[car.idx];
  const ahead = route.sampleAt(car.s + 12);
  let d = Math.atan2(-ahead.dx, -ahead.dz) - car.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  // pick the lane nearest the left that is clear for the next stretch, and
  // slow down behind anything we cannot pass
  const hw = p.w / 2;
  const lanes = [hw / 2, 0, -hw / 2, hw + 1.2];
  let want = lanes[0], gapAhead = Infinity;
  for (const off of lanes) {
    let gap = Infinity;
    for (const n of traffic.list) {
      const d = (n.s - car.s);
      const reach = n.dir > 0 ? 28 : 45;
      if (d > -2 && d < reach && Math.abs(n.laneFrac * hw - off) < 2.3) gap = Math.min(gap, d > 3 ? d : 1e9);
    }
    if (gap === Infinity) { want = off; gapAhead = Infinity; break; }
    // only something in front makes us slow down; a vehicle alongside or just
    // behind (which itself waits for us) only stops us changing into its lane
    if (off === lanes[0]) gapAhead = gap;
  }
  const steer = Math.max(-1, Math.min(1, (want - car.off) * 0.25 + d * 2.5));
  const slow = gapAhead < 14 && want === lanes[0];
  if (slow) return { steer, throttle: 0, brake: car.kmh > 5 ? 1 : 0, handbrake: false, touch: false };
  return { steer, throttle: car.kmh < 60 ? 1 : 0, brake: 0, handbrake: false, touch: false };
}
let diagAt = 0;

// ---------- main loop ----------
let last = performance.now();
let mmFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (running && !paused && route.fine.length > 1) {
    const inp = AUTO ? autopilot() : input.read();
    const steps = 2;
    for (let i = 0; i < steps; i++) car.update(dt / steps, inp, route, road.potholes);
    traffic.update(dt, route, car);
    people.update(dt, route, car);
    stats.t += dt;
    for (const e of car.events.splice(0)) {
      if (e === 'pothole') { stats.holes++; flash('গর্ত!'); }
      if (e === 'crash') { stats.crash++; flash('ধাক্কা!'); }
      if (e === 'end' && flashTimer <= 0) flash(route.done ? 'রাস্তা শেষ' : 'সামনের রাস্তা আসছে…');
    }
    // stream the road ahead
    if (!usingFallback && !route.done && car.s > route.length - 900 && !growing && now > retryAt) grow(route.length + 1500);
    // HUD
    $('kmh').textContent = bn(car.kmh);
    const g = project(GOAL.lat, GOAL.lon);
    const toGoal = Math.hypot(g.x - car.x, g.z - car.z) / 1000;
    $('dist').textContent = `বাবুবাজার থেকে ${bn((Math.max(0, car.s) / 1000).toFixed(2))} কিমি · পদ্মা সেতু আরও ${bn(toGoal.toFixed(1))} কিমি`;
    if (showPhoto && mly.enabled) {
      const ll = unproject(car.x, car.z);
      mly.updatePhoto(ll.lat, ll.lon, $('photoImg'), $('photoCap'), now);
    }
    if (mmFrame % 120 === 0) { road.prune(car.s); world.prune(car.s); }
    if (PARAMS.has('diag') && now - diagAt > 3000) { diagAt = now; showDiag(); }
    const p = route.fine[car.idx];
    $('road').textContent = p ? p.name : '';
    $('stats').textContent = `সময় ${bn(Math.floor(stats.t / 60))}:${bn(String(Math.floor(stats.t % 60)).padStart(2, '0'))} · গর্ত ${bn(stats.holes)} · ধাক্কা ${bn(stats.crash)}${fpsShown ? ' · ' + fpsShown + 'fps' : ''}`;
    if (++mmFrame % 4 === 0) drawMinimap();
    if (flashTimer > 0) { flashTimer -= dt; if (flashTimer <= 0) $('flash').style.opacity = 0; }
    adapt(dt);
  }
  if (route.fine.length > 1) updateCamera(dt);
  sky.position.set(camera.position.x, 0, camera.position.z);
  if (route.fine.length > 1) skyline.update(car.x, car.z);
  if (Q.shadows) {
    sun.position.set(car.x - 60, car.y + 120, car.z + 40);
    sun.target.position.set(car.x, car.y, car.z);
  }
  tex.water.offset.x += dt * 0.01;
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
boot();
