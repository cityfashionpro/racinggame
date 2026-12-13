// Close-up showcase of the most detailed vehicle: a Dhaka CNG on a street,
// lit by a real sky photo (an HDR panorama) so paint, chrome and glass show
// real reflections. ?q=ultra (PC) or ?q=light (phones); &view=angle|front|side|back|rear|top.
import * as THREE from 'three';
import { RGBELoader } from '../vendor/RGBELoader.js';
import { loadBanglaFont } from './vehicles.js';
import { buildUltraCNG, buildStreet, contactShadow } from './ultra-cng.js';

const q = new URLSearchParams(location.search);
const phone = matchMedia('(pointer: coarse)').matches || Math.min(innerWidth, innerHeight) < 600;
const quality = q.get('q') || (phone ? 'light' : 'ultra');
const hiq = quality === 'ultra';

const bar = document.getElementById('bar');
const link = (href, text, on) => { const a = document.createElement('a'); a.href = href; a.textContent = text; if (on) a.className = 'on'; bar.appendChild(a); };
link('?q=ultra', 'আল্ট্রা (পিসি)', hiq);
link('?q=light', 'হালকা (ফোন)', !hiq);
link('showroom.html', 'সব গাড়ির শোরুম');
link('./', 'খেলায় ফেরো');

await loadBanglaFont();

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, hiq ? 2 : 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.9;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(32, innerWidth / innerHeight, 0.05, 400);

// the sky photo: reflections and soft light from it, and the sun placed where
// the photo's brightest spot is, so the hard shadow agrees with the reflections
const hdr = await new RGBELoader().loadAsync('assets/hdri/pedestrian_overpass_1k.hdr');
hdr.mapping = THREE.EquirectangularReflectionMapping;
const pm = new THREE.PMREMGenerator(renderer);
scene.environment = pm.fromEquirectangular(hdr).texture;
scene.background = hdr;
scene.backgroundBlurriness = 0.06;
scene.backgroundIntensity = 0.9;
scene.environmentIntensity = 1.0;

const sunDir = (() => {
  const { data, width: W, height: H } = hdr.image;
  const f = data instanceof Uint16Array ? THREE.DataUtils.fromHalfFloat : (x) => x;
  let best = -1, bi = 0;
  for (let i = 0; i < W * H; i++) { const l = f(data[i * 4]) * 0.2 + f(data[i * 4 + 1]) * 0.7 + f(data[i * 4 + 2]) * 0.1; if (l > best) { best = l; bi = i; } }
  const x = bi % W, y = Math.floor(bi / W);
  const u = (x + 0.5) / W, v = 1 - (y + 0.5) / H;
  const phi = (u - 0.5) * Math.PI * 2, theta = (v - 0.5) * Math.PI;
  const d = new THREE.Vector3(Math.cos(theta) * Math.cos(phi), Math.sin(theta), Math.cos(theta) * Math.sin(phi));
  if (d.y < 0.25) d.y = 0.25;
  return d.normalize();
})();
const sun = new THREE.DirectionalLight(0xfff0dc, 2.6);
sun.position.copy(sunDir).multiplyScalar(20);
sun.castShadow = true;
sun.shadow.mapSize.set(hiq ? 4096 : 2048, hiq ? 4096 : 2048);
Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 50 });
sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.02; sun.shadow.radius = 3;
scene.add(sun, sun.target);

scene.add(buildStreet({ quality }));
const cng = buildUltraCNG({ quality });
scene.add(cng);
scene.add(contactShadow());

// orbit camera
const VIEWS = { angle: [-35, 9, 5.6], front: [0, 6, 5.4], side: [-90, 6, 5.6], back: [180, 9, 5.4], rear: [140, 12, 5.6], top: [-35, 45, 6.5], left: [90, 6, 5.6] };
let [yaw, pitch, dist] = VIEWS[q.get('view')] || VIEWS.angle;
if (q.get('dist')) dist = +q.get('dist');
const target = new THREE.Vector3(0, 0.78, 0);
function place() {
  const y = THREE.MathUtils.degToRad(yaw), p = THREE.MathUtils.degToRad(pitch);
  camera.position.set(target.x + Math.sin(y) * Math.cos(p) * dist, target.y + Math.sin(p) * dist, target.z - Math.cos(y) * Math.cos(p) * dist);
  camera.lookAt(target);
}
let drag = null; const pts = new Map();
const el = renderer.domElement;
el.addEventListener('pointerdown', (e) => { pts.set(e.pointerId, [e.clientX, e.clientY]); drag = [e.clientX, e.clientY]; el.setPointerCapture(e.pointerId); });
el.addEventListener('pointermove', (e) => {
  if (!pts.has(e.pointerId)) return;
  if (pts.size === 2) {
    const [a, b] = [...pts.values()]; const d0 = Math.hypot(a[0] - b[0], a[1] - b[1]);
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    const [c, d] = [...pts.values()]; const d1 = Math.hypot(c[0] - d[0], c[1] - d[1]);
    dist = THREE.MathUtils.clamp(dist * d0 / Math.max(1, d1), 2.2, 14); return;
  }
  pts.set(e.pointerId, [e.clientX, e.clientY]);
  yaw += (e.clientX - drag[0]) * 0.35; pitch = THREE.MathUtils.clamp(pitch + (e.clientY - drag[1]) * 0.25, 1, 80); drag = [e.clientX, e.clientY];
});
const up = (e) => { pts.delete(e.pointerId); drag = pts.size ? [...pts.values()][0] : null; };
el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
el.addEventListener('wheel', (e) => { dist = THREE.MathUtils.clamp(dist * (1 + Math.sign(e.deltaY) * 0.08), 2.2, 14); e.preventDefault(); }, { passive: false });
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

document.getElementById('msg').remove();
let frames = 0;
renderer.setAnimationLoop(() => {
  place();
  renderer.render(scene, camera);
  if (++frames === 3) window.__ready = true;
});
