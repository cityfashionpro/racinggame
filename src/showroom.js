// Vehicle showroom: every vehicle of the game parked on a road, to look at
// each one up close. showroom.html?type=rickshaw shows all its variants;
// &view=front|side|back|top|angle and &solo=N pick a camera and one model.
import * as THREE from 'three';
import { makeVehicle, VARIANTS, loadBanglaFont } from './vehicles.js';
import * as T from './textures.js';

await loadBanglaFont();
const q = new URLSearchParams(location.search);
const type = q.get('type') || 'all';
const NAMES = { rickshaw: 'রিকশা', cng: 'সিএনজি', bus: 'বাস', truck: 'ট্রাক', car: 'কার ও মাইক্রো', bike: 'মোটরসাইকেল' };

const bar = document.getElementById('bar');
for (const [k, n] of [['all', 'সব'], ...Object.entries(NAMES)]) {
  const a = document.createElement('a'); a.href = '?type=' + k; a.textContent = n;
  if (k === type) a.className = 'on';
  bar.appendChild(a);
}
const ultra = document.createElement('a'); ultra.href = 'ultra.html'; ultra.textContent = 'আল্ট্রা সিএনজি'; bar.appendChild(ultra);
const back = document.createElement('a'); back.href = './'; back.textContent = 'খেলায় ফেরো'; bar.appendChild(back);

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const HAZE = 0xcfc9b8;
scene.background = new THREE.Color(HAZE);
scene.fog = new THREE.Fog(HAZE, 60, 220);
scene.add(new THREE.HemisphereLight(0xe9ecee, 0x7a6a52, 1.5));
const sun = new THREE.DirectionalLight(0xffe7c2, 2.3);
sun.position.set(-30, 60, -20);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 40, bottom: -40, near: 1, far: 200 });
sun.shadow.bias = -0.0004;
scene.add(sun, sun.target);

const asphalt = T.asphaltTexture(8);
asphalt.repeat.set(6, 20);
const road = new THREE.Mesh(new THREE.PlaneGeometry(60, 200), new THREE.MeshLambertMaterial({ map: asphalt }));
road.rotation.x = -Math.PI / 2; road.receiveShadow = true;
scene.add(road);
const g2 = T.groundTexture(4); g2.repeat.set(60, 60);
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.MeshLambertMaterial({ map: g2 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.02; ground.receiveShadow = true;
scene.add(ground);

// park them side by side, fronts lined up at z = 0 facing -z
const list = [];
if (type === 'all') for (const k of Object.keys(NAMES)) list.push([k, 0]);
else for (let i = 0; i < VARIANTS[type]; i++) list.push([type, i]);
const solo = q.get('solo');
const show = solo != null ? [list[Number(solo) % list.length]] : list;
const SIZE = { rickshaw: [2.6, 1.1], cng: [2.8, 1.4], bus: [10.5, 2.5], truck: [8.5, 2.4], car: [4.3, 1.75], bike: [2.0, 0.7] };
let x = 0, maxL = 0;
const labels = [];
for (const [k, i] of show) {
  const g = makeVehicle(k, (i + 0.01) / VARIANTS[k]);
  const [L, W] = SIZE[k];
  // +x is a vehicle's left; lay them out toward -x so the row reads left to right from the front
  x -= W / 2;
  g.position.set(x, 0, L / 2);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  scene.add(g);
  const el = document.createElement('div'); el.className = 'lbl';
  el.textContent = NAMES[k] + (type === 'all' ? '' : ' ' + (i + 1));
  document.body.appendChild(el);
  labels.push({ el, pos: new THREE.Vector3(x, k === 'bus' || k === 'truck' ? 3.6 : 2.3, 0.3) });
  x -= W / 2 + 1.4;
  maxL = Math.max(maxL, L);
}
const rowW = -x - 1.4;
const mid = new THREE.Vector3(x / 2 + 0.7, 1.0, show.length === 1 ? maxL / 2 : Math.min(maxL, 4) / 2);
const z = Math.max(rowW, maxL);
const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 0.1, 500);

// orbit camera
const view = q.get('view') || 'angle';
const VIEWS = { angle: [-0.65, 0.32], front: [0, 0.12], side: [-Math.PI / 2, 0.1], back: [Math.PI, 0.15], top: [-0.5, 1.0], right: [Math.PI / 2, 0.1] };
let [az, el] = VIEWS[view] || VIEWS.angle;
let dist = show.length === 1 ? Math.max(4.8, maxL * 1.45) : Math.max(7, z * 1.05);
if (q.get('dist')) dist = Number(q.get('dist'));
function place() {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  // azimuth 0 looks at the fronts (from -z); -PI/2 looks at the left sides
  camera.position.set(mid.x - Math.sin(az) * Math.cos(el) * dist, mid.y + Math.sin(el) * dist, mid.z - Math.cos(az) * Math.cos(el) * dist);
  camera.lookAt(mid);
}
let drag = null, pinch = 0;
addEventListener('pointerdown', (e) => { drag = [e.clientX, e.clientY]; });
addEventListener('pointerup', () => { drag = null; });
addEventListener('pointermove', (e) => {
  if (!drag) return;
  az -= (e.clientX - drag[0]) * 0.008; el = Math.min(1.4, Math.max(0.02, el + (e.clientY - drag[1]) * 0.006));
  drag = [e.clientX, e.clientY];
});
addEventListener('wheel', (e) => { dist = Math.min(150, Math.max(3, dist * (1 + Math.sign(e.deltaY) * 0.1))); });
addEventListener('touchmove', (e) => {
  if (e.touches.length !== 2) { pinch = 0; return; }
  const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
  if (pinch) dist = Math.min(150, Math.max(3, dist * pinch / d));
  pinch = d; drag = null;
});
addEventListener('resize', () => renderer.setSize(innerWidth, innerHeight));

const v = new THREE.Vector3();
let frames = 0;
renderer.setAnimationLoop(() => {
  place();
  renderer.render(scene, camera);
  for (const L of labels) {
    v.copy(L.pos).project(camera);
    L.el.style.display = v.z < 1 && q.get('labels') !== '0' ? '' : 'none';
    L.el.style.left = ((v.x + 1) / 2 * innerWidth) + 'px';
    L.el.style.top = ((1 - v.y) / 2 * innerHeight) + 'px';
  }
  if (++frames === 5) window.__ready = true;
});
