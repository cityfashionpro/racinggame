// স্নানঘাটা বিমানবন্দর: the island's small airport, north of the village. A 1.5 km runway with its
// markings, a taxiway and apron, a glass terminal, a control tower, a hangar, a fence round the grounds
// and planes: two parked by the terminal and one that takes off, flies off over the sea, comes back,
// lands and taxis back to the end of the runway, again and again. All made here; no outside models.
import * as THREE from 'three';

function canvas(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function speckle(g, w, h, n, a) { for (let i = 0; i < n; i++) { const l = Math.random() * 255 | 0; g.fillStyle = `rgba(${l},${l},${l},${a})`; g.fillRect(Math.random() * w, Math.random() * h, 1.5, 1.5); } }

// the runway: asphalt, white edge lines, the dashed centre line, the striped thresholds and the numbers
// 09 and 27 at the ends (it runs east and west), read the right way up by a pilot coming in
function runwayTex() {
  return canvas(4096, 112, (g, W, H) => {
    const k = W / 1500, kv = H / 40;
    g.fillStyle = '#3f4042'; g.fillRect(0, 0, W, H); speckle(g, W, H, 26000, 0.07);
    g.fillStyle = 'rgba(20,20,20,0.25)'; for (let i = 0; i < 40; i++) g.fillRect(Math.random() * W, H * (0.35 + Math.random() * 0.3), 30 + Math.random() * 120, 3 + Math.random() * 5);
    g.fillStyle = '#e9e9e4';
    g.fillRect(0, 1.2 * kv, W, 0.9 * kv); g.fillRect(0, H - 2.1 * kv, W, 0.9 * kv);
    for (let u = 120; u < 1380; u += 50) g.fillRect(u * k, H / 2 - 0.45 * kv, 30 * k, 0.9 * kv);
    for (const end of [0, 1]) {
      const u0 = end ? 1500 - 36 : 6;
      for (let i = 0; i < 8; i++) { const v = 4 + i * 4.2 + (i >= 4 ? 1.6 : 0); g.fillRect(u0 * k, v * kv, 30 * k, 1.8 * kv); }
      g.save(); g.translate((end ? 1500 - 62 : 62) * k, H / 2); g.rotate(end ? -Math.PI / 2 : Math.PI / 2);
      g.font = `bold ${Math.round(18 * kv)}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.scale(1, (k / kv) * 1.4); g.fillText(end ? '27' : '09', 0, 0); g.restore();
      g.fillRect((end ? 1500 - 300 : 270) * k, 8 * kv, 30 * k, 3 * kv); g.fillRect((end ? 1500 - 300 : 270) * k, H - 11 * kv, 30 * k, 3 * kv);
    }
  });
}
const taxiTex = () => canvas(256, 64, (g, W, H) => { g.fillStyle = '#4c4d4c'; g.fillRect(0, 0, W, H); speckle(g, W, H, 1600, 0.08); g.fillStyle = '#e8c23c'; g.fillRect(0, H / 2 - 2, W, 4); g.fillRect(0, 2, W, 2); g.fillRect(0, H - 4, W, 2); });
const apronTex = () => canvas(512, 512, (g, W, H) => { g.fillStyle = '#9d9c97'; g.fillRect(0, 0, W, H); speckle(g, W, H, 9000, 0.06); g.strokeStyle = 'rgba(70,70,68,0.5)'; g.lineWidth = 2; for (let i = 0; i <= W; i += 64) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.moveTo(0, i); g.lineTo(W, i); g.stroke(); } });
const parkTex = () => canvas(512, 128, (g, W, H) => { g.fillStyle = '#4a4a49'; g.fillRect(0, 0, W, H); speckle(g, W, H, 4000, 0.07); g.fillStyle = '#e6e6e0'; for (let x = 8; x < W; x += 26) { g.fillRect(x, 6, 2, 38); g.fillRect(x, H - 44, 2, 38); } });
const glassTex = () => canvas(64, 64, (g, W, H) => { const gr = g.createLinearGradient(0, 0, 0, H); gr.addColorStop(0, '#5d7f99'); gr.addColorStop(1, '#2d4b63'); g.fillStyle = gr; g.fillRect(0, 0, W, H); g.fillStyle = '#c9d1d6'; g.fillRect(0, 0, 4, H); g.fillRect(0, H / 2 - 1, W, 2); });
const signTex = () => canvas(1024, 96, (g, W, H) => { g.fillStyle = '#1f5b45'; g.fillRect(0, 0, W, H); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = 'bold 50px "Noto Sans Bengali", "Hind Siliguri", sans-serif'; g.fillText('স্নানঘাটা বিমানবন্দর', W / 2, H * 0.42); g.font = '20px sans-serif'; g.fillText('SNANGHATA AIRPORT', W / 2, H * 0.85); });

function flat(w, d, mat, u, v, y) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), mat); m.position.set(u, y, v); m.receiveShadow = true; return m; }
function box(w, h, d, mat, u, y, v) { const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(u, y + h / 2, v); m.castShadow = true; m.receiveShadow = true; return m; }

// a twin-engine airliner, nose along +x, wheels at y = 0
export function makePlane(livery = '#1f5fa8') {
  const g = new THREE.Group();
  const white = new THREE.MeshStandardMaterial({ color: '#f3f4f2', roughness: 0.35, metalness: 0.2 });
  const blue = new THREE.MeshStandardMaterial({ color: livery, roughness: 0.4, metalness: 0.2 });
  const dark = new THREE.MeshStandardMaterial({ color: '#30363b', roughness: 0.5 });
  const glass = new THREE.MeshStandardMaterial({ color: '#1d2a33', roughness: 0.15, metalness: 0.4 });
  const Y = 3.1, add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz); m.castShadow = true; g.add(m); return m; };
  add(new THREE.CylinderGeometry(1.75, 1.75, 24, 14), white, 0, Y, 0, 0, 0, Math.PI / 2);
  add(new THREE.SphereGeometry(1.75, 14, 10).scale(1.9, 1, 1), white, 12, Y, 0);
  add(new THREE.CylinderGeometry(0.45, 1.75, 8, 14), white, -16, Y + 0.45, 0, 0, 0, Math.PI / 2);
  add(new THREE.BoxGeometry(23, 0.5, 3.6), blue, -1, Y + 0.25, 0);
  add(new THREE.BoxGeometry(1.0, 0.5, 2.6), glass, 13.4, Y + 1.0, 0);
  add(new THREE.BoxGeometry(5.2, 0.35, 29), white, 0.5, Y - 0.9, 0);
  add(new THREE.BoxGeometry(2.8, 0.25, 10.5), white, -17.6, Y + 0.9, 0);
  add(new THREE.BoxGeometry(4.2, 5.4, 0.3), blue, -17.4, Y + 3.3, 0, 0, 0, -0.32);
  for (const z of [-5.6, 5.6]) add(new THREE.CylinderGeometry(0.85, 0.75, 3.6, 12), dark, 1.8, Y - 1.85, z, 0, 0, Math.PI / 2);
  for (const [x, z] of [[9.5, 0], [-1.2, -2.4], [-1.2, 2.4]]) { add(new THREE.CylinderGeometry(0.12, 0.12, Y - 1.2, 6), dark, x, (Y - 1.2) / 2 + 0.45, z); add(new THREE.CylinderGeometry(0.45, 0.45, 0.4, 10), dark, x, 0.45, z, Math.PI / 2); }
  g.userData.lights = add(new THREE.SphereGeometry(0.18, 6, 4), new THREE.MeshBasicMaterial({ color: '#ff4a3a' }), -1, Y + 1.8, 0);
  return g;
}

export function buildAirport(world, scene) {
  const P = world.port; if (!P) return null;
  const root = new THREE.Group(); root.name = 'airport';
  root.position.set(P.x, P.y, P.z); root.rotation.y = -P.ang; scene.add(root);
  const off = (f) => ({ polygonOffset: true, polygonOffsetFactor: f, polygonOffsetUnits: f });
  const rw = new THREE.MeshStandardMaterial({ map: runwayTex(), roughness: 0.9, ...off(-3) });
  root.add(flat(1500, 40, rw, 0, 0, 0.06));
  const shoulder = new THREE.MeshStandardMaterial({ color: '#8f8c7c', roughness: 1, ...off(-2) });
  root.add(flat(1520, 52, shoulder, 0, 0, 0.03));
  const tt = taxiTex(); tt.wrapS = THREE.RepeatWrapping; tt.repeat.set(1400 / 40, 1);
  const taxi = new THREE.MeshStandardMaterial({ map: tt, roughness: 0.9, ...off(-3) });
  root.add(flat(1400, 18, taxi, 0, 85, 0.05));
  const tc = taxiTex(); tc.wrapS = THREE.RepeatWrapping; tc.repeat.set(70 / 40, 1);
  const conn = new THREE.MeshStandardMaterial({ map: tc, roughness: 0.9, ...off(-2) });
  for (const u of [-700, 0, 700]) { const m = flat(70, 18, conn, u, 54, 0.045); m.rotation.y = Math.PI / 2; root.add(m); }
  const at = apronTex(); at.wrapS = at.wrapT = THREE.RepeatWrapping; at.repeat.set(400 / 32, 80 / 32);
  root.add(flat(400, 80, new THREE.MeshStandardMaterial({ map: at, roughness: 0.95, ...off(-3) }), -60, 140, 0.05));
  const pt = parkTex(); pt.wrapS = THREE.RepeatWrapping; pt.repeat.set(160 / 60, 1);
  root.add(flat(160, 34, new THREE.MeshStandardMaterial({ map: pt, roughness: 0.95, ...off(-3) }), -90, 243, 0.05));

  // the terminal: a long glass hall under a white roof, an upper floor with the airport's name
  const gl = glassTex(); gl.wrapS = THREE.RepeatWrapping; gl.repeat.set(140 / 4, 1);
  const glass = new THREE.MeshStandardMaterial({ map: gl, roughness: 0.2, metalness: 0.35 });
  const white = new THREE.MeshStandardMaterial({ color: '#ecebe6', roughness: 0.7 });
  const grey = new THREE.MeshStandardMaterial({ color: '#b9bab6', roughness: 0.8 });
  root.add(box(140, 8, 30, glass, -90, 0, 205));
  root.add(box(148, 1.2, 38, white, -90, 8, 205));
  root.add(box(64, 5, 24, white, -90, 9.2, 203));
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(56, 5.2), new THREE.MeshBasicMaterial({ map: signTex() })); sign.position.set(-90, 11.7, 215.06); root.add(sign);
  const sign2 = sign.clone(); sign2.rotation.y = Math.PI; sign2.position.z = 190.94; root.add(sign2);
  root.add(box(30, 0.4, 10, white, -90, 4.2, 226)); for (const u of [-103, -77]) root.add(box(0.6, 4.2, 0.6, grey, u, 0, 230));
  // a covered walkway from the hall out to the parked planes
  root.add(box(4, 3.2, 14, white, -150, 3.4, 184)); root.add(box(4, 3.2, 14, white, -30, 3.4, 184));
  // the control tower
  const tower = new THREE.Group(); tower.position.set(120, 0, 215); root.add(tower);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.2, 26, 16), white); shaft.position.y = 13; shaft.castShadow = true; tower.add(shaft);
  const cab = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 4.4, 4, 8), new THREE.MeshStandardMaterial({ color: '#2f4d63', roughness: 0.15, metalness: 0.5 })); cab.position.y = 28; cab.castShadow = true; tower.add(cab);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(6, 6, 0.7, 8), white); cap.position.y = 30.35; tower.add(cap);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 5, 6), grey); mast.position.y = 33; tower.add(mast);
  const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), new THREE.MeshBasicMaterial({ color: '#ff3b2f' })); beacon.position.y = 35.6; tower.add(beacon);
  // the hangar: a curved steel roof, open toward the apron
  const hm = new THREE.MeshStandardMaterial({ color: '#8e979b', roughness: 0.55, metalness: 0.45, side: THREE.DoubleSide });
  const arch = new THREE.Mesh(new THREE.CylinderGeometry(25, 25, 50, 28, 1, true, Math.PI / 2, Math.PI).rotateX(Math.PI / 2).scale(1, 0.5, 1), hm);
  arch.position.set(-380, 0, 150); arch.castShadow = true; arch.receiveShadow = true; root.add(arch);
  const back = new THREE.Mesh(new THREE.CircleGeometry(25, 28, 0, Math.PI).scale(1, 0.5, 1), hm); back.position.set(-380, 0, 175); root.add(back);
  // the fence round the grounds, with a gap at the gate
  const posts = [], fence = [];
  const U0 = P.U0 + 4, U1 = P.U1 - 4, V0 = P.V0 + 4, V1 = P.V1 - 4, G0 = P.gate[0] - 7, G1 = P.gate[0] + 7;
  const side = (a, b) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (let s = 0; s <= L; s += 8) posts.push([a[0] + ((b[0] - a[0]) * s) / L, a[1] + ((b[1] - a[1]) * s) / L]); fence.push([a, b]); };
  side([U0, V0], [U1, V0]); side([U1, V0], [U1, V1]); side([U1, V1], [G1, V1]); side([G0, V1], [U0, V1]); side([U0, V1], [U0, V0]);
  const pm = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 2.2, 0.12), grey, posts.length), mx = new THREE.Matrix4();
  posts.forEach(([u, v], i) => { mx.makeTranslation(u, 1.1, v); pm.setMatrixAt(i, mx); }); root.add(pm);
  const net = new THREE.MeshBasicMaterial({ color: '#6d7377', transparent: true, opacity: 0.28, side: THREE.DoubleSide, depthWrite: false });
  for (const [a, b] of fence) { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); const m = new THREE.Mesh(new THREE.PlaneGeometry(L, 1.9), net); m.position.set((a[0] + b[0]) / 2, 1.15, (a[1] + b[1]) / 2); m.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); root.add(m); }
  // a windsock by the runway
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 7, 6), grey); pole.position.set(560, 3.5, -55); root.add(pole);
  const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.25, 3.4, 10, 1, true).rotateZ(Math.PI / 2), new THREE.MeshStandardMaterial({ color: '#f26b1d', side: THREE.DoubleSide })); sock.position.set(561.8, 6.6, -55); root.add(sock);

  // two planes parked by the terminal, noses toward it
  for (const [u, liv] of [[-170, '#1f5fa8'], [-10, '#c2402b']]) { const p = makePlane(liv); p.position.set(u, 0, 150); p.rotation.y = -Math.PI / 2; root.add(p); }
  // and one that keeps flying: it waits at the west end, takes off to the east, flies off over the sea,
  // comes back in from the west, lands, rolls to the east end, turns and taxis back to wait again
  const flyer = makePlane('#178a63'); root.add(flyer);
  const legs = []; let T = 0; const leg = (d, f) => { legs.push([T, T + d, f]); T += d; };
  const A = 2.6, VR = A * 26;
  leg(25, () => [-700, 0, 0, 0, 0]);
  leg(26, (t) => [-700 + 0.5 * A * t * t, 0, 0, 0, Math.max(0, (t - 23) / 3) * 0.1]);
  leg(80, (t) => [-700 + 0.5 * A * 26 * 26 + VR * t, 7 * t, 0, 0, 0.1 - Math.min(1, t / 12) * 0.03]);
  leg(30, () => null);
  leg(70, (t) => [-600 - 70 * (70 - t), 3.6 * (70 - t), 0, 0, 0.04]);
  leg(26, (t) => [-600 + 70 * t - 1.15 * t * t, 0, 0, 0, 0.04 * Math.max(0, 1 - t / 3)]);
  const uStop = -600 + 70 * 26 - 1.15 * 26 * 26;
  leg((700 - uStop) / 10, (t) => [uStop + 10 * t, 0, 0, 0, 0]);
  leg(10, (t) => [700, 0, 0, (t / 10) * Math.PI, 0]);
  leg(140, (t) => [700 - 10 * t, 0, 0, Math.PI, 0]);
  leg(10, (t) => [-700, 0, 0, Math.PI + (t / 10) * Math.PI, 0]);
  let clock = 0, blink = 0;
  const tick = (dt) => {
    clock = (clock + dt) % T; blink += dt;
    const l = legs.find((L) => clock >= L[0] && clock < L[1]) || legs[0], s = l[2](clock - l[0]);
    if (!s) { flyer.visible = false; } else {
      flyer.visible = true; const [u, alt, v, head, pitch] = s;
      flyer.position.set(u, alt, v); flyer.rotation.set(0, -head, pitch, 'YXZ');
    }
    const on = blink % 1.2 < 0.15; flyer.userData.lights.visible = on; beacon.visible = blink % 2 < 1;
  };
  return { root, tick };
}
