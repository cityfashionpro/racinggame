// গ্রামের মঞ্চ: আকাশ, সূর্য-চাঁদ, বৃষ্টি আর ব্যবহারকারীর দেওয়া 3D গ্রাম (village.glb) লোড করা।
// The village itself comes from the user's own 3D files, packed by tools/pack.mjs into models/.
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/meshopt_decoder.module.js';
import { loadField } from './nav.js';
import { HOMES, PLACES } from './data.js';

function rng(seed) { return () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }; }
const LAMP = /window|lamp|lantern|light|bulb|glow|janala|batti/i;

export class Stage {
  constructor(scene, quality) {
    this.scene = scene; this.q = quality;
    this.field = null; this.model = null; this.glow = []; this.info = null; this.unlit = [];
    this.buildSky(); this.buildRain();
  }

  async load(base, onProgress) {
    let meta = null;
    try { const r = await fetch(base + 'village.json', { cache: 'no-cache' }); if (r.ok) meta = await r.json(); } catch (e) { /* no village yet */ }
    if (!meta) { this.placeholder(); return { ready: false }; }
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.loadAsync(base + (meta.model || 'village.glb'), (e) => onProgress && e.total && onProgress(e.loaded / e.total));
    this.model = gltf.scene;
    this.model.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = !/ground|terrain|land|floor|water|river|pond/i.test(o.name);
      o.receiveShadow = true;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of mats) {
        if (LAMP.test(m.name) || LAMP.test(o.name)) { m.emissive = m.emissive || new THREE.Color(); m.emissive.set('#ffb347'); m.emissiveIntensity = 0; this.glow.push(m); }
        if (m.map) m.map.anisotropy = this.q.low ? 2 : 4;
        if (m.isMeshBasicMaterial && !this.unlit.some((u) => u.m === m)) this.unlit.push({ m, c: m.color.clone() }); // scans with baked light: darken at night by hand
      }
    });
    this.scene.add(this.model);
    this.field = await loadField(base, meta.field);
    this.meta = meta;
    return { ready: true, meta };
  }

  // Until the user's files arrive: plain ground with a marker at each house and place the villagers use
  placeholder() {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(360, 360).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#7fae5a', roughness: 1 }));
    g.receiveShadow = true; this.scene.add(g);
    const mark = (x, z, w, d, rot, col, text) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), new THREE.MeshStandardMaterial({ color: col, roughness: 1 }));
      m.position.set(x, 0.04, z); m.rotation.y = rot; m.receiveShadow = true; this.scene.add(m);
      this.sign(x, 3, z, text);
    };
    for (const h of HOMES) mark(h.x, h.z, h.big ? 10 : 8, h.big ? 7 : 6, h.rot, '#b99773', h.name);
    for (const id of ['hat', 'tea', 'mosque', 'school', 'banyan', 'field', 'pond', 'fishing']) { const p = PLACES[id]; mark(p.x, p.z, 6, 6, 0, '#c9b48a', p.name); }
  }

  sign(x, y, z, text) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 96; const x2 = c.getContext('2d');
    x2.font = 'bold 40px "Noto Sans Bengali", sans-serif'; x2.textAlign = 'center'; x2.textBaseline = 'middle';
    x2.fillStyle = 'rgba(20,30,24,0.7)'; x2.fillRect(0, 10, 512, 76); x2.fillStyle = '#fff'; x2.fillText(text, 256, 48);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(5, 0.95, 1); s.position.set(x, y, z); this.scene.add(s);
    return s;
  }
  // The user's model has no houses yet: mark each home and place with a sign and a round patch on the ground
  addLabels(fit) {
    if (!this.field || !fit) return;
    const disc = new THREE.CircleGeometry(1.6, 20).rotateX(-Math.PI / 2);
    const put = (x, z, text, col) => {
      const y = this.groundY(x, z);
      const m = new THREE.Mesh(disc, new THREE.MeshStandardMaterial({ color: col, roughness: 1, transparent: true, opacity: 0.75, depthWrite: false }));
      m.position.set(x, y + 0.04, z); m.receiveShadow = true; this.scene.add(m);
      this.sign(x, y + 3.2, z, text);
    };
    for (const h of HOMES) put(h.x, h.z, h.name, '#b99773');
    for (const id of ['hat', 'tea', 'mosque', 'school', 'banyan', 'field', 'pond', 'fishing']) { const p = PLACES[id]; put(p.x, p.z, p.name, '#d8c38f'); }
  }

  groundY(x, z) { return this.field ? this.field.h(x, z) : 0; }
  camFloor(x, z) { return this.field ? this.field.camFloor(x, z) : 0; }
  waterY(x, z) { return this.field ? this.field.water(x, z) : null; }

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
    const n = 900, p = new Float32Array(n * 3), r = rng(5);
    for (let i = 0; i < n; i++) { const th = r() * Math.PI * 2, ph = Math.acos(r() * 0.95); p[i * 3] = Math.sin(ph) * Math.cos(th) * 800; p[i * 3 + 1] = Math.cos(ph) * 800; p[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * 800; }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.starMat = new THREE.PointsMaterial({ color: '#ffffff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0, fog: false, depthWrite: false });
    this.stars = new THREE.Points(sg, this.starMat); this.scene.add(this.stars);
    this.moon = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 10), new THREE.MeshBasicMaterial({ color: '#f4f1de', fog: false, transparent: true }));
    this.scene.add(this.moon);
  }
  buildRain() {
    const n = this.q.low ? 1400 : 3000, p = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) { const x = (Math.random() - 0.5) * 60, y = Math.random() * 30, z = (Math.random() - 0.5) * 60; p.set([x, y, z, x + 0.05, y - 0.7, z], i * 6); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    this.rainMat = new THREE.LineBasicMaterial({ color: '#b8c8d8', transparent: true, opacity: 0 });
    this.rain = new THREE.LineSegments(g, this.rainMat); this.rain.frustumCulled = false; this.scene.add(this.rain);
  }

  update(dt, sim, camPos, light, hemi, scene, renderer) {
    const hr = sim.hour();
    const ang = ((hr - 6.55) / (17.2 - 6.55)) * Math.PI;
    const sunDir = new THREE.Vector3(Math.cos(ang), Math.sin(ang) * 0.85, 0.42).normalize();
    const nightT = Math.max(0, Math.min(1, (-sunDir.y + 0.02) / 0.18));
    const twi = Math.max(0, 1 - Math.abs(sunDir.y) / 0.22) * (sunDir.y > -0.2 ? 1 : 0);
    const rain = sim.weather.rain;
    const top = new THREE.Color('#4f8fd8').lerp(new THREE.Color('#060b1c'), nightT);
    const hor = new THREE.Color('#d7e6ef').lerp(new THREE.Color('#1b2538'), nightT).lerp(new THREE.Color('#f08a4b'), twi * 0.55 * (1 - nightT * 0.6));
    const grey = new THREE.Color('#8e979e').multiplyScalar(1 - nightT * 0.8);
    top.lerp(grey, rain * 0.7); hor.lerp(grey, rain * 0.7);
    this.skyMat.uniforms.top.value.copy(top); this.skyMat.uniforms.hor.value.copy(hor);
    this.skyMat.uniforms.sunDir.value.copy(sunDir.y > -0.1 ? sunDir : new THREE.Vector3(0, -1, 0));
    this.skyMat.uniforms.sunCol.value.set(twi > 0.3 ? '#ffb070' : '#fff3c4').multiplyScalar(1 - rain * 0.9);
    this.sky.position.copy(camPos); this.stars.position.copy(camPos);
    this.starMat.opacity = nightT * (1 - rain);
    const moonDir = sunDir.clone().negate(); moonDir.y = Math.abs(moonDir.y) * 0.8 + 0.25; moonDir.normalize();
    this.moon.position.copy(camPos).addScaledVector(moonDir, 700); this.moon.material.opacity = nightT * (1 - rain);
    scene.fog.color.copy(hor); scene.fog.near = 60 - rain * 30; scene.fog.far = (this.q.low ? 240 : 320) - rain * 140;
    const sunUp = Math.max(0, sunDir.y);
    light.intensity = (sunUp > 0 ? 0.4 + Math.min(1, sunUp * 3) * 2.4 : 0) * (1 - rain * 0.7);
    light.color.set(twi > 0.25 ? '#ffc58a' : '#fff4e0');
    const L = sunDir.y > 0 ? sunDir : moonDir;
    if (sunDir.y <= 0) { light.intensity = 0.28 * (1 - rain); light.color.set('#9bb3ff'); }
    light.position.copy(light.target.position).addScaledVector(L, 120);
    hemi.intensity = 0.35 + (1 - nightT) * 0.75 - rain * 0.15;
    hemi.color.copy(top).lerp(new THREE.Color('#ffffff'), 0.4); hemi.groundColor.set(nightT > 0.5 ? '#141a24' : '#5b5235');
    renderer.toneMappingExposure = 1.0 - nightT * 0.25;
    const lampOn = Math.min(1, nightT * 1.5 + twi * 0.4);
    for (const m of this.glow) m.emissiveIntensity = lampOn * 1.6;
    if (this.unlit.length) { const k = Math.max(0.16, (1 - nightT * 0.84) * (1 - rain * 0.3)); for (const u of this.unlit) u.m.color.copy(u.c).multiplyScalar(k); }
    this.rainMat.opacity = rain * 0.55; this.rain.visible = rain > 0.02;
    if (this.rain.visible) { const p = this.rain.geometry.attributes.position.array; for (let i = 0; i < p.length; i += 6) { p[i + 1] -= dt * 22; p[i + 4] -= dt * 22; if (p[i + 4] < -2) { p[i + 1] += 32; p[i + 4] += 32; } } this.rain.geometry.attributes.position.needsUpdate = true; this.rain.position.set(camPos.x, camPos.y - 12, camPos.z); }
    return { nightT, lampOn };
  }
}
