// Long-distance coach for the highway toward the Padma bridge: an optimised
// copy of "Scania Touring (2026)" by geyges (see assets/bus/CREDITS.txt).
// Two files: a near one (~50k triangles) and a far one (~4k) that swap with
// distance. If the files are missing the game keeps its own painted buses.
import * as THREE from 'three';
import { GLTFLoader } from '../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../vendor/meshopt_decoder.module.js';

// model space of the file: front +z, ground y -0.81, centre x ~0.15
// game vehicle space: front -z, ground y 0, centre at the origin
const FILE_FRONT = 2.85, FILE_REAR = -12.0, FILE_GROUND = -0.81, FILE_CX = 0.145;
export const COACH_LENGTH = FILE_FRONT - FILE_REAR - 0.6; // mirrors stick out front
const FAR_AT = 45; // metres: switch to the light copy beyond this

let ready = null, near = null, far = null;

// a soft sky-and-road light probe so the paint and chrome reflect something
// that matches the hazy Dhaka sky, made once from a tiny gradient scene
function skyProbe(renderer) {
  const s = new THREE.Scene();
  const geo = new THREE.SphereGeometry(10, 32, 16);
  const col = [], c = new THREE.Color();
  const top = new THREE.Color(0xd9e2e8), hor = new THREE.Color(0xf3ead8), gnd = new THREE.Color(0x6b6252);
  const P = geo.attributes.position;
  for (let i = 0; i < P.count; i++) {
    const y = P.getY(i) / 10;
    if (y > 0) c.copy(hor).lerp(top, Math.pow(y, 0.6)); else c.copy(hor).lerp(gnd, Math.min(1, -y * 4));
    col.push(c.r, c.g, c.b);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  s.add(new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })));
  // a bright sun patch gives the paint its highlight
  const sun = new THREE.Mesh(new THREE.SphereGeometry(1.2, 12, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color(6, 5.4, 4.6) }));
  sun.position.set(5, 7, 4); s.add(sun);
  const pm = new THREE.PMREMGenerator(renderer);
  const env = pm.fromScene(s, 0.02).texture;
  pm.dispose(); geo.dispose();
  return env;
}

// phones get plain Lambert (cheap); PC keeps the file's PBR paint, without
// the costly extras, lit by the sky probe
function adapt(root, qName, env) {
  const cache = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = qName !== 'low';
    o.receiveShadow = false;
    const m0 = o.material;
    let m = cache.get(m0);
    if (!m) {
      const glass = m0.transparent && m0.opacity < 0.9 || /glass|glas/i.test(m0.name);
      if (qName === 'low') {
        m = new THREE.MeshLambertMaterial({ name: m0.name, map: m0.map, color: m0.color, emissive: m0.emissive, emissiveMap: m0.emissiveMap, transparent: m0.transparent, opacity: m0.opacity, alphaTest: m0.alphaTest, side: m0.side });
        if (glass) { m.color = new THREE.Color(0x10161b); m.opacity = 0.82; m.transparent = true; }
      } else {
        m = new THREE.MeshStandardMaterial();
        THREE.MeshStandardMaterial.prototype.copy.call(m, m0); // drops clearcoat, sheen, transmission
        m.envMap = env; m.envMapIntensity = 1.0;
        if (qName === 'high' && m0.clearcoat) { m = m0; m.envMap = env; m.transmission = 0; }
        if (glass) { m.transparent = true; m.opacity = Math.max(m.opacity, 0.78); m.roughness = 0.05; m.metalness = 0.2; m.color = new THREE.Color(0x0c1216); }
      }
      if (m.transparent) m.depthWrite = false;
      cache.set(m0, m);
    }
    o.material = m;
    if (m.transparent) { o.castShadow = false; o.renderOrder = 1; }
  });
}

function place(root) {
  // turn the coach round (front to -z), stand it on the road, centre it
  const pivot = new THREE.Group();
  root.rotation.y = Math.PI;
  root.position.set(FILE_CX, -FILE_GROUND, (FILE_FRONT + FILE_REAR) / 2);
  pivot.add(root);
  return pivot;
}

export function loadCoach(renderer, qName) {
  if (ready) return ready;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const get = (f) => new Promise((res) => loader.load(f, (g) => res(g.scene), undefined, () => res(null)));
  ready = (async () => {
    const [a, b] = await Promise.all([get('assets/bus/scania.glb'), get('assets/bus/scania_far.glb')]);
    if (!a || !b) return false; // files not there: keep the painted buses
    const env = skyEnv(renderer);
    adapt(a, qName, env); adapt(b, qName, env);
    near = place(a); far = place(b);
    return true;
  })().catch(() => false);
  return ready;
}

let envCache = null;
// the same hazy-sky light probe, for other shiny vehicles (the player's CNG)
export function skyEnv(renderer) { return envCache || (envCache = skyProbe(renderer)); }

export function coachReady() { return !!near; }

export function makeCoach() {
  const lod = new THREE.LOD();
  lod.addLevel(near.clone(), 0);
  lod.addLevel(far.clone(), FAR_AT);
  return lod;
}
