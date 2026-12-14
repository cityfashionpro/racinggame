// One game, one map: the whole of Dhaka built from OpenStreetMap as the car
// drives. Free driving anywhere, or the race from Babubazar to the Padma
// bridge on the same streets, in the red car or a CNG auto-rickshaw.
import * as THREE from 'three';
import { START, project, unproject } from './geo.js';
import { GOAL } from './route.js';
import { Mapillary, getToken, setToken } from './mapillary.js';
import { CityWorld } from './cityworld.js';
import { clearCityCache } from './citymap.js';
import { Car } from './car.js';
import { CityTraffic, CityPeople } from './citytraffic.js';
import { loadRoadKit } from './roadkit.js';
import { loadCoach, skyEnv } from './coach.js';
import { Input } from './input.js';
import { BigMap } from './bigmap.js';
import * as T from './textures.js';
import { loadBanglaFont, playerCarBody } from './vehicles.js';

await loadBanglaFont();

const $ = (id) => document.getElementById(id);
const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
if (isTouch) document.body.classList.add('touch');
const PARAMS = new URLSearchParams(location.search);

// ---------- quality presets ----------
const PRESETS = {
  low: { pr: 1.0, shadows: false, shadowSize: 0, fogFar: 380, buildingRadius: 90, detail: 170, traffic: 14, aniso: 1, aa: false },
  medium: { pr: 1.5, shadows: true, shadowSize: 1024, fogFar: 600, buildingRadius: 140, detail: 270, traffic: 32, aniso: 4, aa: true },
  high: { pr: 2.0, shadows: true, shadowSize: 2048, fogFar: 850, buildingRadius: 200, detail: 400, traffic: 44, aniso: 8, aa: true },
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
  console.error(err);
  $('webglWarn').textContent = 'এই ব্রাউজারে 3D (WebGL) চলছে না, তাই ছবি দেখা যাবে না। Chrome বা Firefox-এর নতুন ভার্সনে খুলে দেখো, আর ব্রাউজারের সেটিংসে hardware acceleration চালু আছে কিনা দেখো।';
  renderer = { shadowMap: {}, setPixelRatio() {}, setSize() {}, render() {}, outputColorSpace: '' };
}
let pixelRatio = Math.min(window.devicePixelRatio || 1, Q.pr);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = Q.shadows;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
const HAZE = 0xcfc9b8; // Dhaka's dusty, hazy daylight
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
  shutter: T.shutterTexture(Q.aniso), water: T.waterTexture(Q.aniso), ground: T.groundTexture(Q.aniso),
};
tex.facade = tex.facades[0];
tex.roadKit = await loadRoadKit(Q);
const GROUND_REP = 12, GROUND_SIZE = Math.ceil((Q.fogFar + 150) * 2 / GROUND_REP) * GROUND_REP;
tex.ground.repeat.set(GROUND_SIZE / GROUND_REP, GROUND_SIZE / GROUND_REP);

// sky dome following the camera, matched to the fog
const skyTex = T.skyTexture();
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(Q.fogFar * 0.98, 24, 12, 0, Math.PI * 2, 0, Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false }),
);
{
  const uv = sky.geometry.attributes.uv, pos = sky.geometry.attributes.position;
  for (let i = 0; i < uv.count; i++) uv.setY(i, Math.min(1, Math.max(0, pos.getY(i) / (Q.fogFar * 0.98)) * 1.6));
}
sky.renderOrder = -1;
scene.add(sky);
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
// the ground is a modest, finely divided sheet that follows the camera: one
// huge two-triangle plane breaks depth testing on many phone GPUs and draws
// over the roads
const ground = new THREE.Mesh(new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 24, 24), new THREE.MeshLambertMaterial({ map: tex.ground }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.06;
ground.receiveShadow = true;
scene.add(ground);

// ---------- game objects ----------
let pending = null; // waiting for the roads of a new place to load
function setStatus(msg) { $('loadStatus').textContent = msg; $('status').textContent = msg; }
const city = new CityWorld(scene, tex, Q);
city.status = (m) => { if (m || !pending) setStatus(m); };
const car = new Car(scene);
const traffic = new CityTraffic(scene, Q.traffic);
const people = new CityPeople(scene, Q.traffic * (Q.shadows ? 3 : 2));
loadCoach(renderer, Q.name); // buses stand in until the coach model is ready
const input = new Input();

// the player's vehicle
let vehicle = localStorage.getItem('rg-vehicle') || 'car';
async function applyVehicle(kind) {
  vehicle = kind;
  localStorage.setItem('rg-vehicle', kind);
  if (kind === 'cng') {
    const { buildUltraCNG } = await import('./ultra-cng.js');
    const g = buildUltraCNG({ quality: Q.name === 'high' ? 'ultra' : 'light' });
    const env = skyEnv(renderer);
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = Q.shadows; o.receiveShadow = false;
      const m = o.material;
      if (m && m.isMeshStandardMaterial) {
        m.envMap = env; m.envMapIntensity = 1;
        if (m.transmission) { m.transmission = 0; m.transparent = true; m.opacity = 0.35; m.color.set(0x3a4a4a); }
      }
    });
    car.setBody('cng', g);
  } else car.setBody('car', playerCarBody(0xc62828));
  for (const b of document.querySelectorAll('[data-veh]')) b.classList.toggle('on', b.dataset.veh === kind);
}

// optional Mapillary street photo in the corner
const mly = new Mapillary(setStatus);

// ---------- places, race and navigation ----------
const PLACES = [
  { name: 'বাবুবাজার', lat: START.lat, lon: START.lon, yaw: START.heading },
  { name: 'সদরঘাট', lat: 23.7058, lon: 90.4109 },
  { name: 'আহসান মঞ্জিল', lat: 23.7086, lon: 90.4061 },
  { name: 'লালবাগ কেল্লা', lat: 23.7190, lon: 90.3881 },
  { name: 'চকবাজার', lat: 23.7175, lon: 90.3965 },
  { name: 'গুলিস্তান', lat: 23.7246, lon: 90.4118 },
  { name: 'মতিঝিল (শাপলা চত্বর)', lat: 23.7262, lon: 90.4205 },
  { name: 'শাহবাগ', lat: 23.7383, lon: 90.3958 },
  { name: 'নিউ মার্কেট', lat: 23.7334, lon: 90.3846 },
  { name: 'ধানমন্ডি লেক', lat: 23.7445, lon: 90.3740 },
  { name: 'ফার্মগেট', lat: 23.7578, lon: 90.3897 },
  { name: 'কারওয়ান বাজার', lat: 23.7508, lon: 90.3934 },
  { name: 'হাতিরঝিল', lat: 23.7560, lon: 90.4045 },
  { name: 'গুলশান ১', lat: 23.7807, lon: 90.4162 },
  { name: 'গুলশান ২', lat: 23.7948, lon: 90.4144 },
  { name: 'বনানী', lat: 23.7937, lon: 90.4045 },
  { name: 'মিরপুর ১০', lat: 23.8069, lon: 90.3687 },
  { name: 'এয়ারপোর্ট', lat: 23.8516, lon: 90.4078 },
  { name: 'উত্তরা', lat: 23.8738, lon: 90.4005 },
  { name: 'কেরানীগঞ্জ', lat: 23.6985, lon: 90.3965 },
  { name: 'শহীদ মিনার', lat: 23.7266, lon: 90.3963 },
  { name: 'কার্জন হল', lat: 23.7255, lon: 90.4015 },
  { name: 'বায়তুল মোকাররম', lat: 23.7293, lon: 90.4140 },
  { name: 'সংসদ ভবন', lat: 23.7600, lon: 90.3785 },
  { name: 'তারা মসজিদ', lat: 23.7150, lon: 90.4010 },
];
const sel = $('placeSel');
PLACES.forEach((p, i) => { const o = document.createElement('option'); o.value = i; o.textContent = p.name; sel.appendChild(o); });

let mode = 'free'; // 'free' | 'race'
let raceT = 0, raceDone = false, navPath = [], navAt = 0;
const goal = project(GOAL.lat, GOAL.lon);
const camPos = new THREE.Vector3(0, 5, 10);
const look = new THREE.Vector3();

// compass heading (degrees clockwise from north) to the car's yaw
const yawOf = (deg) => { const h = deg * Math.PI / 180; return Math.atan2(-Math.sin(h), Math.cos(h)); };
function goTo(place) {
  const p = project(place.lat, place.lon);
  const yaw = place.yaw !== undefined ? yawOf(place.yaw) : car.yaw;
  car.x = p.x; car.z = p.z; car.y = 0; car.speed = 0; car.yaw = yaw;
  car.root.position.set(car.x, 0, car.z);
  pending = { x: p.x, z: p.z, yaw };
  traffic.clear();
  setStatus(`${place.name}-এর ম্যাপ আনছি…`);
}
function tryPlace() {
  if (!pending) return true;
  let n = city.nearestRoad(pending.x, pending.z, 220, 3) || city.nearestRoad(pending.x, pending.z, 220, 0);
  // the tile there is built but has no road this close (a lake, a field)
  if (!n && city.tileBuiltAt(pending.x, pending.z)) n = city.nearestRoad(pending.x, pending.z, 1500, 0);
  if (!n) return false;
  car.placeOnSeg(n.seg, pending.x, pending.z, pending.yaw);
  camPos.set(car.x + Math.sin(car.yaw) * 8, car.y + 3, car.z + Math.cos(car.yaw) * 8);
  pending = null;
  setStatus('');
  return true;
}
function resetToRoad() {
  const n = city.nearestRoad(car.x, car.z, 300, 2) || city.nearestRoad(car.x, car.z, 2000, 0);
  if (n) car.placeOnSeg(n.seg, car.x, car.z);
}

// shortest drive on the loaded roads towards the goal (A*), redone as the map grows
function planRoute() {
  const G = city.graph;
  if (!G.size) return [];
  const here = city.nearestRoad(car.x, car.z, 80, 0);
  if (!here) return [];
  let best = null, bd = Infinity;
  for (const n of city.nodeList) {
    const d = Math.hypot(n.x - goal.x, n.z - goal.z);
    if (d < bd && n.adj.some((e) => e.rank >= 3)) { bd = d; best = n; }
  }
  if (!best) return [];
  const s = here.seg;
  const startIds = [];
  for (const n of city.nodeList) if ((n.x === s.ax && n.z === s.az) || (n.x === s.bx && n.z === s.bz)) startIds.push(n.id);
  const h = (n) => Math.hypot(n.x - best.x, n.z - best.z);
  const g = new Map(), prev = new Map(), open = [], done = new Set();
  for (const id of startIds) { const n = G.get(id); g.set(id, Math.hypot(n.x - car.x, n.z - car.z)); open.push(id); }
  let it = 0;
  while (open.length && it++ < 30000) {
    let bi = 0, bf = Infinity;
    for (let i = 0; i < open.length; i++) { const f = g.get(open[i]) + h(G.get(open[i])); if (f < bf) { bf = f; bi = i; } }
    const id = open[bi]; open[bi] = open[open.length - 1]; open.pop();
    if (done.has(id)) continue;
    done.add(id);
    if (id === best.id) break;
    const n = G.get(id);
    for (const e of n.adj) {
      if (!e.ok || done.has(e.to)) continue;
      const m = G.get(e.to);
      if (!m) continue;
      // prefer the big roads, as a driver would
      const cost = Math.hypot(m.x - n.x, m.z - n.z) * (e.rank >= 6 ? 1 : e.rank >= 3 ? 1.3 : 2.2);
      const ng = g.get(id) + cost;
      if (!g.has(e.to) || ng < g.get(e.to)) { g.set(e.to, ng); prev.set(e.to, id); open.push(e.to); }
    }
  }
  if (!done.has(best.id)) return [];
  const path = [];
  for (let id = best.id; id !== undefined; id = prev.get(id)) path.push(G.get(id));
  return path.reverse();
}

// ---------- UI ----------
let running = false, paused = false, camMode = 0;
async function start(m) {
  mode = m;
  $('menu').classList.add('hidden');
  $('hud').classList.remove('hidden');
  document.body.classList.toggle('race', mode === 'race');
  running = true;
  raceT = 0; raceDone = false; navPath = []; navAt = 0;
  if (mode === 'race') { goTo(PLACES[0]); flash('পদ্মা সেতুর দিকে!', 1.5); }
  if (isTouch) {
    try { await document.documentElement.requestFullscreen?.(); } catch {}
    try { await screen.orientation?.lock?.('landscape'); } catch {}
  }
}
$('freeBtn').addEventListener('click', () => start('free'));
$('raceBtn').addEventListener('click', () => start('race'));
for (const b of document.querySelectorAll('[data-veh]')) b.addEventListener('click', () => applyVehicle(b.dataset.veh));
input.bindButton($('tLeft'), 'left');
input.bindButton($('tRight'), 'right');
input.bindButton($('tGas'), 'gas');
input.bindButton($('tBrake'), 'brake');
const togglePause = (v = !paused) => { paused = v; $('pause').classList.toggle('hidden', !paused); };
$('pauseBtn').addEventListener('click', () => togglePause(true));
$('resumeBtn').addEventListener('click', () => togglePause(false));
$('camBtn').addEventListener('click', () => { camMode = (camMode + 1) % 3; });
$('resetBtn').addEventListener('click', () => { resetToRoad(); togglePause(false); });
$('goBtn').addEventListener('click', () => {
  if (mode === 'race') { mode = 'free'; document.body.classList.remove('race'); }
  goTo(PLACES[+sel.value]); togglePause(false);
});
$('raceAgainBtn').addEventListener('click', () => { togglePause(false); start('race'); });
$('menuBtn').addEventListener('click', () => { togglePause(false); running = false; $('hud').classList.add('hidden'); $('menu').classList.remove('hidden'); });
$('clearBtn').addEventListener('click', async () => { await clearCityCache(); location.reload(); });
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
// ---------- the big map ----------
let mapPaused = false;
const bigmap = new BigMap({
  root: $('bigmap'), canvas: $('bigmapCanvas'), city, car, places: PLACES,
  status: $('bmStatus'), goBtn: $('bmGo'), pick: $('bmPick'),
  onGo: (place) => { goTo(place); },
  onClose: () => { if (mapPaused) { paused = false; mapPaused = false; } },
});
function openMap() {
  if (!running || bigmap.isOpen) return;
  if (!paused) { paused = true; mapPaused = true; }
  $('pause').classList.add('hidden');
  bigmap.open(mode !== 'race');
}
$('mapBtn').addEventListener('click', openMap);
$('mapBtn2').addEventListener('click', () => { paused = false; openMap(); });
$('bmClose').addEventListener('click', () => bigmap.close());
$('bmGo').addEventListener('click', () => bigmap.go());
$('bmIn').addEventListener('click', () => bigmap.zoom(1.6));
$('bmOut').addEventListener('click', () => bigmap.zoom(1 / 1.6));
$('bmCar').addEventListener('click', () => bigmap.centreOnCar());

input.onAction = (a) => {
  if (!running) return;
  if (a === 'map') { if (bigmap.isOpen) bigmap.close(); else openMap(); return; }
  if (bigmap.isOpen) return;
  if (a === 'camera') camMode = (camMode + 1) % 3;
  if (a === 'reset') resetToRoad();
  if (a === 'pause') togglePause();
};
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
document.addEventListener('visibilitychange', () => { if (document.hidden && running) togglePause(true); });

// ---------- HUD ----------
const bn = (n) => String(n).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
const clock = (t) => `${bn(Math.floor(t / 60))}:${bn(String(Math.floor(t % 60)).padStart(2, '0'))}`;
const stats = { crash: 0 };
let flashTimer = 0;
function flash(msg, t = 0.9) { $('flash').textContent = msg; $('flash').style.opacity = 1; flashTimer = t; }
const mmEl = $('minimap'), mm = mmEl.getContext('2d');
const RANK_W = (r) => (r >= 7 ? 7 : r >= 5 ? 5.5 : r >= 3 ? 4 : 2.5);
function drawMinimap() {
  const W = mmEl.width, c = W / 2, scale = 0.42, R = c / scale;
  mm.clearRect(0, 0, W, W);
  mm.save();
  mm.beginPath(); mm.arc(c, c, c - 1, 0, Math.PI * 2); mm.clip();
  mm.fillStyle = 'rgba(40,46,44,0.55)'; mm.fillRect(0, 0, W, W);
  mm.translate(c, c);
  mm.rotate(car.yaw);
  mm.lineCap = 'round';
  // water
  mm.fillStyle = 'rgba(80,140,170,0.75)';
  for (const w of city.water) {
    if (w.x1 < car.x - R || w.x0 > car.x + R || w.z1 < car.z - R || w.z0 > car.z + R) continue;
    mm.beginPath();
    w.pts.forEach((p, i) => { const x = (p.x - car.x) * scale, y = (p.z - car.z) * scale; i ? mm.lineTo(x, y) : mm.moveTo(x, y); });
    mm.fill();
  }
  // roads, big ones on top
  const g = city.roadGrid, cell = g.cell, seen = new Set(), byW = new Map();
  for (let i = Math.floor((car.x - R) / cell); i <= Math.floor((car.x + R) / cell); i++) {
    for (let j = Math.floor((car.z - R) / cell); j <= Math.floor((car.z + R) / cell); j++) {
      const a = g.map.get(i + ',' + j);
      if (!a) continue;
      for (const s of a) {
        if (seen.has(s)) continue; seen.add(s);
        const w = RANK_W(s.rank);
        let l = byW.get(w); if (!l) byW.set(w, l = []);
        l.push(s);
      }
    }
  }
  for (const [w, list] of [...byW].sort((a, b) => a[0] - b[0])) {
    mm.strokeStyle = w >= 5.5 ? 'rgba(255,214,140,0.95)' : 'rgba(255,255,255,0.85)';
    mm.lineWidth = w;
    mm.beginPath();
    for (const s of list) { mm.moveTo((s.ax - car.x) * scale, (s.az - car.z) * scale); mm.lineTo((s.bx - car.x) * scale, (s.bz - car.z) * scale); }
    mm.stroke();
  }
  if (mode === 'race') {
    // the way to the Padma bridge, and the goal (held on the rim when far)
    if (navPath.length > 1) {
      mm.strokeStyle = 'rgba(60,170,255,0.95)'; mm.lineWidth = 3.5;
      mm.beginPath();
      navPath.forEach((n, i) => { const x = (n.x - car.x) * scale, y = (n.z - car.z) * scale; i ? mm.lineTo(x, y) : mm.moveTo(x, y); });
      mm.stroke();
    }
    let gx = (goal.x - car.x) * scale, gy = (goal.z - car.z) * scale;
    const gl = Math.hypot(gx, gy), max = c - 8;
    if (gl > max) { gx *= max / gl; gy *= max / gl; }
    mm.fillStyle = '#ff5d5d';
    mm.beginPath(); mm.arc(gx, gy, 5, 0, Math.PI * 2); mm.fill();
  }
  mm.restore();
  mm.fillStyle = '#ffd166';
  mm.beginPath(); mm.moveTo(c, c - 8); mm.lineTo(c - 5, c + 6); mm.lineTo(c + 5, c + 6); mm.closePath(); mm.fill();
}
// the point on the race route about 25 m ahead of the car
function navTarget() {
  if (navPath.length < 2) return goal;
  let k = 0, best = Infinity;
  navPath.forEach((n, i) => { const d = Math.hypot(n.x - car.x, n.z - car.z); if (d < best) { best = d; k = i; } });
  for (let i = k; i < navPath.length; i++) {
    const n = navPath[i];
    if (Math.hypot(n.x - car.x, n.z - car.z) > 25 || i === navPath.length - 1) return n;
  }
  return goal;
}
function navArrow() {
  const t = navTarget();
  const want = Math.atan2(-(t.x - car.x), -(t.z - car.z));
  let d = want - car.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
  $('navArrow').style.transform = `rotate(${-d}rad)`;
}

// ---------- camera ----------
function updateCamera(dt) {
  const fx = -Math.sin(car.yaw), fz = -Math.cos(car.yaw);
  const sh = car.shake;
  const jitter = () => (Math.random() - 0.5) * sh * 0.25;
  const small = car.kind === 'cng';
  if (camMode === 1) {
    const k = small ? -0.2 : 0.3;
    camera.position.set(car.x + fx * k, car.y + (small ? 1.35 : 1.25) + car.susp, car.z + fz * k);
    look.set(car.x + fx * 20, car.y + 1.0, car.z + fz * 20);
    camera.position.y += jitter();
    camera.lookAt(look);
    return;
  }
  const dist = camMode === 2 ? 14 : small ? 6 : 7.5, h = camMode === 2 ? 6.5 : 3.0;
  const target = new THREE.Vector3(car.x - fx * dist, car.y + h, car.z - fz * dist);
  camPos.lerp(target, 1 - Math.exp(-dt * 5));
  const p = { x: camPos.x, z: camPos.z };
  city.pushOut(p, 0.6); // keep the camera out of buildings
  camera.position.set(p.x, camPos.y, p.z);
  camera.position.x += jitter(); camera.position.y += jitter();
  look.set(car.x + fx * 4, car.y + 1.2, car.z + fz * 4);
  camera.lookAt(look);
  // a fixed view for screenshots and testing (set from the console)
  const V = window.rgDebug?.view;
  if (V) { camera.position.set(V.x, V.y, V.z); look.set(V.tx, V.ty, V.tz); camera.lookAt(look); }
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

// ?auto drives by itself (for checking): the race route, or the road ahead
const AUTO = PARAMS.has('auto');
function autopilot() {
  let tx, tz;
  if (mode === 'race' && navPath.length > 1) { const n = navTarget(); tx = n.x; tz = n.z; }
  else {
    const here = city.support(car.x, car.z, car.y, 1);
    if (!here) return { steer: 0, throttle: 0, brake: 1, handbrake: false, touch: false };
    const s = here.seg, l = Math.hypot(s.bx - s.ax, s.bz - s.az) || 1;
    let dx = (s.bx - s.ax) / l, dz = (s.bz - s.az) / l;
    if (dx * -Math.sin(car.yaw) + dz * -Math.cos(car.yaw) < 0) { dx = -dx; dz = -dz; }
    const lane = Math.min(2, s.hw / 2);
    tx = here.px + dx * 15 + dz * lane; tz = here.pz + dz * 15 - dx * lane;
  }
  let d = Math.atan2(-(tx - car.x), -(tz - car.z)) - car.yaw;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  return { steer: Math.max(-1, Math.min(1, d * 2.5)), throttle: car.kmh < 40 ? 1 : 0, brake: 0, handbrake: false, touch: false };
}

window.rgDebug = { renderer, bigmap, city, car, traffic, people, scene, camera, goTo, PLACES, planRoute, start, applyVehicle, get navPath() { return navPath; }, get pending() { return pending; } };

// ---------- boot ----------
async function boot() {
  await applyVehicle(vehicle);
  goTo(PLACES[0]);
  const t0 = performance.now();
  while (pending && performance.now() - t0 < 90000) await new Promise((r) => setTimeout(r, 250));
  setStatus(pending ? 'ম্যাপ ডেটা আনা যাচ্ছে না। ইন্টারনেট দেখে পেজটা আবার খোলো।' : 'বাবুবাজার প্রস্তুত। চালাতে চালাতে শহরের বাকিটা তৈরি হবে।');
  for (const id of ['freeBtn', 'raceBtn']) $(id).disabled = false;
  if (PARAMS.has('play')) start(PARAMS.get('play') === 'race' ? 'race' : 'free');
}

// ---------- main loop ----------
let last = performance.now();
let mmFrame = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  city.update(car.x, car.z, camera.position.x, camera.position.z);
  if (pending) tryPlace();
  if (running && !paused && !pending) {
    const inp = AUTO ? autopilot() : input.read();
    const steps = Math.max(2, Math.ceil(dt / 0.008)); // small steps keep the tyre model stable
    for (let i = 0; i < steps; i++) car.updateFree(dt / steps, inp, city);
    traffic.update(dt, city, car);
    people.update(dt, city, car);
    for (const e of car.events.splice(0)) {
      if (e === 'crash') { stats.crash++; flash('ধাক্কা!'); }
      if (e === 'person') flash('সাবধান! মানুষ!', 1.2);
      if (e === 'splash') flash('নদীতে নেমে গেছিলে, রাস্তায় ফেরানো হলো', 1.5);
    }
    $('kmh').textContent = bn(car.kmh);
    if (mode === 'race') {
      if (!raceDone) raceT += dt;
      const toGoal = Math.hypot(goal.x - car.x, goal.z - car.z);
      if (!raceDone && toGoal < 150) { raceDone = true; flash(`পদ্মা সেতু! সময় ${clock(raceT)}`, 6); }
      if (now - navAt > 1500) { navAt = now; navPath = planRoute(); }
      navArrow();
      $('dist').textContent = `পদ্মা সেতু আরও ${bn((toGoal / 1000).toFixed(1))} কিমি · সময় ${clock(raceT)}`;
    } else {
      $('dist').textContent = `চালানো ${bn((car.s / 1000).toFixed(2))} কিমি`;
    }
    $('road').textContent = car.roadName || '';
    if (showPhoto && mly.enabled) {
      const ll = unproject(car.x, car.z);
      mly.updatePhoto(ll.lat, ll.lon, $('photoImg'), $('photoCap'), now);
    }
    $('stats').textContent = `ধাক্কা ${bn(stats.crash)}${fpsShown ? ' · ' + fpsShown + 'fps' : ''}`;
    if (++mmFrame % 4 === 0) drawMinimap();
    if (flashTimer > 0) { flashTimer -= dt; if (flashTimer <= 0) $('flash').style.opacity = 0; }
    adapt(dt);
  }
  updateCamera(dt);
  sky.position.set(camera.position.x, 0, camera.position.z);
  ground.position.set(Math.round(camera.position.x / GROUND_REP) * GROUND_REP, -0.06, Math.round(camera.position.z / GROUND_REP) * GROUND_REP);
  if (Q.shadows) {
    sun.position.set(car.x - 60, car.y + 120, car.z + 40);
    sun.target.position.set(car.x, car.y, car.z);
  }
  tex.water.offset.x += dt * 0.01;
  if (city.boatMesh) city.boatMesh.position.y = Math.sin(now / 900) * 0.05;
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);
boot();
