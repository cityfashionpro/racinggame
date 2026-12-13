// A Dhaka CNG auto-rickshaw built for close-up viewing: real proportions
// (about 2.64 m long, 1.30 m wide, 1.70 m tall, 8-inch wheels), physically
// based materials with colour, roughness and bump maps painted in code (dust,
// mud, scratches, dents, worn tyres, rubbed vinyl), the welded steel mesh
// cage that Dhaka CNGs carry, and the Bangla lettering on the body.
// Model space: front is -z, +x is the vehicle's left (kerb side), y is up.
import * as THREE from 'three';
import { RoundedBoxGeometry } from '../vendor/RoundedBoxGeometry.js';

// ---------------------------------------------------------------- noise
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 16807) % 2147483647) / 2147483647); }
function lattice(seed) { const r = rng(seed), a = new Float32Array(256 * 256); for (let i = 0; i < a.length; i++) a[i] = r(); return a; }
const LAT = lattice(11);
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const i0 = xi & 255, i1 = (xi + 1) & 255, j0 = (yi & 255) * 256, j1 = ((yi + 1) & 255) * 256;
  const a = LAT[j0 + i0], b = LAT[j0 + i1], c = LAT[j1 + i0], d = LAT[j1 + i1];
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, oct = 4) { let s = 0, a = 0.5, f = 1; for (let i = 0; i < oct; i++) { s += a * vnoise(x * f, y * f); f *= 2.03; a *= 0.5; } return s / (1 - Math.pow(0.5, oct)); }
const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
function tex(c, srgb, repeat) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}
// normal map from a height field (Float32Array w*h), strength in "pixels"
function normalTex(h, w, hh, strength, repeat) {
  const c = canvas(w, hh), g = c.getContext('2d'), img = g.createImageData(w, hh), d = img.data;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const l = h[y * w + ((x - 1 + w) % w)], r = h[y * w + ((x + 1) % w)];
    const u = h[((y - 1 + hh) % hh) * w + x], b = h[((y + 1) % hh) * w + x];
    let nx = (l - r) * strength, ny = (b - u) * strength, nz = 1;
    const k = 1 / Math.hypot(nx, ny, nz); nx *= k; ny *= k; nz *= k;
    const o = (y * w + x) * 4;
    d[o] = (nx * 0.5 + 0.5) * 255; d[o + 1] = (ny * 0.5 + 0.5) * 255; d[o + 2] = (nz * 0.5 + 0.5) * 255; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return tex(c, false, repeat);
}
function greyTex(v, w, h, repeat) {
  const c = canvas(w, h), g = c.getContext('2d'), img = g.createImageData(w, h), d = img.data;
  for (let i = 0; i < w * h; i++) { const k = Math.max(0, Math.min(255, v[i] * 255)); d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = k; d[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return tex(c, false, repeat);
}

// ---------------------------------------------------------------- paint
// One set of maps covers the whole body. Every painted part gets planar UVs
// in metres (u along the body, v = height), so dust gathers low down, streaks
// run down from the roof and mud is thrown up behind the wheels.
const U0 = -1.45, U1 = 1.45, V1 = 1.8;
function paintMaps(S, base) {
  const W = S, H = S, col = new Uint8ClampedArray(W * H * 4), rough = new Float32Array(W * H), hgt = new Float32Array(W * H);
  const r = rng(5);
  const br = base[0], bg = base[1], bb = base[2];
  for (let y = 0; y < H; y++) {
    const v = 1 - y / H; // 0 = ground, 1 = 1.8 m
    for (let x = 0; x < W; x++) {
      const u = x / W, i = y * W + x;
      const lo = fbm(u * 6, v * 6, 3), hi = fbm(u * 60, v * 60, 3);
      // faded paint up high, slightly blotchy everywhere
      let R = br * (0.93 + lo * 0.12), G = bg * (0.93 + lo * 0.12), B = bb * (0.93 + lo * 0.12);
      const fade = smooth(0.55, 0.95, v) * 0.18; R += (150 - R) * fade * 0.4; G += (190 - G) * fade * 0.3; B += (150 - B) * fade * 0.4;
      // road dust from the bottom up, patchy
      const dust = Math.min(1, smooth(0.36, 0.05, v) * (0.55 + 0.6 * fbm(u * 9 + 3, v * 4, 4)) + 0.08 + 0.1 * hi);
      R += (158 - R) * dust; G += (139 - G) * dust; B += (108 - B) * dust;
      col[i * 4] = R; col[i * 4 + 1] = G; col[i * 4 + 2] = B; col[i * 4 + 3] = 255;
      rough[i] = 0.34 + dust * 0.5 + hi * 0.06;
      hgt[i] = fbm(u * 220, v * 220, 2) * 0.35 + dust * 0.25 * hi; // orange peel and grit
    }
  }
  const c = canvas(W, H), g = c.getContext('2d');
  g.putImageData(new ImageData(col, W, H), 0, 0);
  const px = (u) => u * W, py = (v) => (1 - v) * H;
  // rain streaks running down from the roof line and the belt line
  for (let k = 0; k < 160; k++) {
    const u = r(), v0 = r() < 0.5 ? 0.92 : 0.44, len = 0.05 + r() * 0.3;
    const grd = g.createLinearGradient(0, py(v0), 0, py(v0 - len));
    grd.addColorStop(0, `rgba(60,52,40,${0.12 + r() * 0.18})`); grd.addColorStop(1, 'rgba(60,52,40,0)');
    g.fillStyle = grd; g.fillRect(px(u), py(v0), 1 + r() * 3, len * H);
  }
  // mud thrown up around the wheels
  for (const uc of [(-1.0 - U0) / (U1 - U0), (0.95 - U0) / (U1 - U0)]) {
    for (let k = 0; k < 900; k++) {
      const a = r() * Math.PI, d = 0.02 + Math.pow(r(), 2) * 0.12;
      const u = uc + Math.cos(a) * d * 1.3, v = 0.12 + Math.sin(a) * d * 2.2 + r() * 0.03;
      g.fillStyle = `rgba(${70 + r() * 40},${55 + r() * 30},${35 + r() * 20},${0.25 + r() * 0.5})`;
      g.beginPath(); g.arc(px(u), py(v), 0.5 + r() * 2.2 * (S / 1024), 0, 6.28); g.fill();
    }
  }
  // scratches through to grey primer, and rust where water sits
  g.lineCap = 'round';
  for (let k = 0; k < 70; k++) {
    const u = r(), v = 0.15 + r() * 0.35, l = 4 + r() * 40, a = (r() - 0.5) * 0.6;
    g.strokeStyle = `rgba(${170 + r() * 40},${172 + r() * 30},${160 + r() * 30},${0.5 + r() * 0.4})`;
    g.lineWidth = 0.6 + r() * 1.2;
    g.beginPath(); g.moveTo(px(u), py(v)); g.lineTo(px(u) + Math.cos(a) * l, py(v) + Math.sin(a) * l); g.stroke();
  }
  for (let k = 0; k < 45; k++) {
    const u = r(), v = 0.18 + r() * 0.06 + (r() < 0.3 ? 0.27 : 0), s = 1 + r() * 4;
    g.fillStyle = `rgba(${110 + r() * 30},${55 + r() * 20},${25},${0.4 + r() * 0.4})`;
    g.beginPath(); g.ellipse(px(u), py(v), s, s * (0.6 + r()), r() * 3, 0, 6.28); g.fill();
  }
  // dents in the panels (bus mirrors and rickshaw axles)
  const dents = [];
  for (let k = 0; k < 14; k++) dents.push([r(), 0.15 + r() * 0.4, 0.01 + r() * 0.03]);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = 1 - y / H; let h = 0;
    for (const [du, dv, rad] of dents) { const q = ((u - du) ** 2 + ((v - dv) * 0.62) ** 2) / (rad * rad); if (q < 4) h -= Math.exp(-q) * 2.5; }
    hgt[y * W + x] += h;
  }
  // roughness: scratches and streaks are matte
  const sc = g.getImageData(0, 0, W, H).data;
  for (let i = 0; i < W * H; i++) {
    const lum = (sc[i * 4] + sc[i * 4 + 1] + sc[i * 4 + 2]) / 765;
    const baseLum = (br + bg + bb) / 765;
    rough[i] = Math.min(1, rough[i] + Math.abs(lum - baseLum) * 0.5);
  }
  return { map: tex(c, true), roughnessMap: greyTex(rough, W, H), normalMap: normalTex(hgt, W, H, 1.2) };
}

// planar UVs in body metres, chosen by the face's main direction
function bodyUV(geo, m) {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (m) g.applyMatrix4(m);
  g.computeVertexNormals();
  const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
  for (let t = 0; t < p.count; t += 3) {
    let nx = 0, ny = 0, nz = 0;
    for (let k = 0; k < 3; k++) { nx += Math.abs(n.getX(t + k)); ny += Math.abs(n.getY(t + k)); nz += Math.abs(n.getZ(t + k)); }
    for (let k = 0; k < 3; k++) {
      const x = p.getX(t + k), y = p.getY(t + k), z = p.getZ(t + k);
      let u, v;
      if (ny > nx && ny > nz) { u = (z - U0) / (U1 - U0); v = 0.86 + x * 0.04; }
      else if (nz > nx) { u = (x + 0.7) / (U1 - U0) + 0.25; v = y / V1; }
      else { u = (z - U0) / (U1 - U0); v = y / V1; }
      uv[(t + k) * 2] = u; uv[(t + k) * 2 + 1] = v;
    }
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

// ---------------------------------------------------------------- shapes
// A lofted hull: rounded-rectangle sections along z. open = no top edge.
function loft(zs, sec, { open = false, cap0 = true, cap1 = true, ring = 10 } = {}) {
  const rows = [];
  for (const z of zs) {
    const s = sec(z), pts = [];
    const { hw, yb, yt, rb, rt = rb, hwt = hw } = s;
    const arc = (cx, cy, r, a0, a1) => { for (let k = 0; k <= ring; k++) { const a = a0 + (a1 - a0) * (k / ring); pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); } };
    // start at the top on the left (+x), go down, across the bottom, up the right
    if (open) pts.push([hwt, yt]);
    else arc(hwt - rt, yt - rt, rt, Math.PI / 2, 0);
    arc(hw - rb, yb + rb, rb, 0, -Math.PI / 2);
    arc(-hw + rb, yb + rb, rb, -Math.PI / 2, -Math.PI);
    if (open) pts.push([-hwt, yt]);
    else { arc(-hwt + rt, yt - rt, rt, Math.PI, Math.PI / 2); pts.push(pts[0].slice()); }
    rows.push({ z, pts });
  }
  const pos = [];
  const P = (r, k) => [rows[r].pts[k][0], rows[r].pts[k][1], rows[r].z];
  for (let r = 0; r < rows.length - 1; r++) for (let k = 0; k < rows[r].pts.length - 1; k++) {
    const a = P(r, k), b = P(r, k + 1), c = P(r + 1, k + 1), d = P(r + 1, k);
    pos.push(...a, ...d, ...b, ...b, ...d, ...c);
  }
  const cap = (r, flip) => {
    const pts = rows[r].pts, z = rows[r].z; let cx = 0, cy = 0;
    for (const p of pts) { cx += p[0]; cy += p[1]; } cx /= pts.length; cy /= pts.length;
    if (open) cy = Math.max(...pts.map((p) => p[1])) * 0.5 + Math.min(...pts.map((p) => p[1])) * 0.5;
    for (let k = 0; k < pts.length - 1; k++) {
      const a = [pts[k][0], pts[k][1], z], b = [pts[k + 1][0], pts[k + 1][1], z], c = [cx, cy, z];
      if (flip) pos.push(...a, ...b, ...c); else pos.push(...a, ...c, ...b);
    }
    if (open) { // close the top of an open end plate
      const a = [pts[pts.length - 1][0], pts[pts.length - 1][1], z], b = [pts[0][0], pts[0][1], z], c = [cx, cy, z];
      if (flip) pos.push(...a, ...b, ...c); else pos.push(...a, ...c, ...b);
    }
  };
  if (cap0) cap(0, false);
  if (cap1) cap(rows.length - 1, true);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return g;
}
// round off the ends of a loft: sections shrink like a quarter circle
function rounded(z, z0, z1, e) { const d = Math.max(z0 + e - z, z - (z1 - e), 0) / e; return Math.sqrt(Math.max(0, 1 - d * d * 0.9)); }
function range(a, b, n) { const o = []; for (let i = 0; i <= n; i++) o.push(a + (b - a) * (i / n)); return o; }
function ends(a, b, n, e) { // dense near the ends for a smooth rounding
  const o = new Set(range(a, b, n).map((v) => +v.toFixed(4)));
  for (const t of range(0, 1, 8)) { o.add(+(a + e * (1 - Math.cos(t * Math.PI / 2))).toFixed(4)); o.add(+(b - e * (1 - Math.cos(t * Math.PI / 2))).toFixed(4)); }
  return [...o].sort((x, y) => x - y);
}
function tube(points, r, seg = 12, closed = false) {
  const c = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), closed, 'catmullrom', 0.2);
  return new THREE.TubeGeometry(c, Math.max(8, points.length * 10), r, seg, closed);
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- textures for parts
function tyreMaps(S) {
  const W = S, H = S / 4, h = new Float32Array(W * H), col = new Uint8ClampedArray(W * H * 4), rough = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H, i = y * W + x;
    let e = 0.5;
    const tread = v > 0.36 && v < 0.64;
    if (tread) {
      const c = Math.abs(v - 0.5);
      const ch = ((u * 34 + c * 3.2) % 1 + 1) % 1; // chevron blocks
      e = ch < 0.28 ? 0.05 : 0.9;
      if (c < 0.018) e = 0.1; // centre groove
      e *= 0.85 + 0.15 * fbm(u * 300, v * 40, 2); // worn
    } else {
      e = 0.5 + 0.05 * fbm(u * 200, v * 30, 2);
      if (Math.abs(v - 0.2) < 0.008 || Math.abs(v - 0.8) < 0.008) e = 0.8; // rim protector rib
      const band = (v > 0.1 && v < 0.16) || (v > 0.84 && v < 0.9); // moulded lettering
      if (band) { const q = (u * 90) % 1, row = Math.floor(u * 90) % 11; if (row < 7 && q > 0.2 && q < 0.75 && vnoise(Math.floor(u * 90), 3) > 0.35) e = 0.85; }
    }
    h[i] = e;
    const dusty = tread ? 0.2 : 0.35 * fbm(u * 20, v * 8, 2);
    const k = 24 + (tread && e > 0.5 ? 8 : 0);
    col[i * 4] = k + dusty * 90; col[i * 4 + 1] = k + dusty * 78; col[i * 4 + 2] = k + dusty * 60; col[i * 4 + 3] = 255;
    rough[i] = 0.82 + dusty * 0.15;
  }
  const c = canvas(W, H); c.getContext('2d').putImageData(new ImageData(col, W, H), 0, 0);
  return { map: tex(c, true, true), roughnessMap: greyTex(rough, W, H, true), normalMap: normalTex(h, W, H, 6, true) };
}
function meshMaps(S) { // welded diamond wire mesh
  const W = S, c = canvas(W, W), g = c.getContext('2d');
  g.clearRect(0, 0, W, W);
  const n = 8, step = W / n, lw = W / 72;
  g.strokeStyle = '#fff'; g.lineWidth = lw; g.lineCap = 'round';
  for (let k = -n; k <= n * 2; k++) {
    g.beginPath(); g.moveTo(k * step, 0); g.lineTo(k * step + W, W); g.stroke();
    g.beginPath(); g.moveTo(k * step, 0); g.lineTo(k * step - W, W); g.stroke();
  }
  const a = g.getImageData(0, 0, W, W).data, h = new Float32Array(W * W);
  for (let i = 0; i < W * W; i++) h[i] = a[i * 4 + 3] / 255;
  // soften for a round-wire normal
  const h2 = new Float32Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) { let s = 0; for (let d = -2; d <= 2; d++) s += h[y * W + ((x + d + W) % W)] + h[((y + d + W) % W) * W + x]; h2[y * W + x] = s / 10; }
  return { alphaMap: tex(c, false, true), normalMap: normalTex(h2, W, W, 3, true) };
}
function vinylMaps(S) { // stitched channels on the seats, rubbed shiny where people sit
  const W = S, h = new Float32Array(W * W), rough = new Float32Array(W * W);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / W, ch = (u * 6) % 1;
    const i = y * W + x;
    h[i] = Math.sin(ch * Math.PI) * 0.8 + fbm(u * 120, v * 120, 2) * 0.12;
    if (ch < 0.03 || ch > 0.97) h[i] -= 0.3; // stitch line
    rough[i] = 0.55 - 0.25 * Math.exp(-((u - 0.5) ** 2 + (v - 0.5) ** 2) * 8) + fbm(u * 30, v * 30, 2) * 0.12;
  }
  return { roughnessMap: greyTex(rough, W, W), normalMap: normalTex(h, W, W, 4) };
}
function asphaltMaps(S) {
  const W = S, col = new Uint8ClampedArray(W * W * 4), h = new Float32Array(W * W), rough = new Float32Array(W * W);
  const r = rng(9);
  for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / W, i = y * W + x;
    const agg = vnoise(u * 300, v * 300), agg2 = vnoise(u * 700 + 9, v * 700);
    const big = fbm(u * 5, v * 5, 4);
    let k = 70 + big * 40 + (agg > 0.72 ? 50 : 0) + agg2 * 18;
    const dust = smooth(0.45, 0.8, fbm(u * 3 + 7, v * 3, 4));
    const R = k + dust * 55, G = k * 0.97 + dust * 45, B = k * 0.92 + dust * 32;
    col[i * 4] = R; col[i * 4 + 1] = G; col[i * 4 + 2] = B; col[i * 4 + 3] = 255;
    h[i] = agg * 0.6 + agg2 * 0.4;
    rough[i] = 0.78 + agg2 * 0.15 + dust * 0.05;
  }
  const c = canvas(W, W), g = c.getContext('2d');
  g.putImageData(new ImageData(col, W, W), 0, 0);
  // tar-sealed cracks and oil drips
  g.lineJoin = 'round';
  for (let k = 0; k < 2; k++) {
    let x = r() * W, y = r() * W; g.strokeStyle = 'rgba(20,18,16,0.7)'; g.lineWidth = 1 + r() * 2; g.beginPath(); g.moveTo(x, y);
    for (let s = 0; s < 18; s++) { x += (r() - 0.5) * W * 0.06; y += (r() - 0.3) * W * 0.05; g.lineTo(x, y); }
    g.stroke();
  }
  for (let k = 0; k < 10; k++) { g.fillStyle = `rgba(15,14,13,${0.15 + r() * 0.25})`; g.beginPath(); g.ellipse(r() * W, r() * W, 6 + r() * 30, 4 + r() * 20, r() * 3, 0, 6.28); g.fill(); }
  return { map: tex(c, true, true), roughnessMap: greyTex(rough, W, W, true), normalMap: normalTex(h, W, W, 2.5, true) };
}
function kerbMap() { // Dhaka kerbs are painted in black and yellow bands
  const c = canvas(512, 64), g = c.getContext('2d'), r = rng(4);
  for (let k = 0; k < 8; k++) { g.fillStyle = k % 2 ? '#1d1d1b' : '#d8b329'; g.fillRect(k * 64, 0, 64, 64); }
  for (let k = 0; k < 2500; k++) { g.fillStyle = `rgba(${150 + r() * 60},${140 + r() * 50},${120 + r() * 40},${r() * 0.5})`; g.fillRect(r() * 512, r() * 64, 1 + r() * 4, 1 + r() * 3); }
  const gr = g.createLinearGradient(0, 64, 0, 30); gr.addColorStop(0, 'rgba(120,100,70,0.7)'); gr.addColorStop(1, 'rgba(120,100,70,0)'); g.fillStyle = gr; g.fillRect(0, 0, 512, 64);
  const t = tex(c, true, true); return t;
}
function plateTex(lines, w = 512, h = 160) {
  const c = canvas(w, h), g = c.getContext('2d'), r = rng(21);
  g.fillStyle = '#f2f1ea'; g.fillRect(0, 0, w, h);
  g.strokeStyle = '#151515'; g.lineWidth = 8; g.strokeRect(8, 8, w - 16, h - 16);
  g.fillStyle = '#151515'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${h * 0.3}px "Noto Sans Bengali", sans-serif`; g.fillText(lines[0], w / 2, h * 0.32);
  g.font = `bold ${h * 0.4}px "Noto Sans Bengali", sans-serif`; g.fillText(lines[1], w / 2, h * 0.7);
  for (let k = 0; k < 900; k++) { g.fillStyle = `rgba(110,90,60,${r() * 0.18})`; g.fillRect(r() * w, r() * h, 2 + r() * 6, 1 + r() * 3); }
  return tex(c, true);
}
function letterTex(text, color, w = 1024, h = 160, shadow = true) {
  const c = canvas(w, h), g = c.getContext('2d'), r = rng(31);
  g.clearRect(0, 0, w, h); g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `bold ${h * 0.62}px "Noto Sans Bengali", sans-serif`;
  if (shadow) { g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillText(text, w / 2 + 3, h / 2 + 3); }
  g.fillStyle = color; g.fillText(text, w / 2, h / 2);
  g.globalCompositeOperation = 'destination-out'; // brush-painted, chipped
  for (let k = 0; k < 500; k++) { g.fillStyle = `rgba(0,0,0,${r() * 0.6})`; g.fillRect(r() * w, r() * h, 1 + r() * 5, 1 + r() * 2); }
  return tex(c, true);
}

// ---------------------------------------------------------------- the CNG
export function buildUltraCNG({ quality = 'ultra' } = {}) {
  const hiq = quality === 'ultra';
  const S = hiq ? 1024 : 512;
  const group = new THREE.Group();
  const P = paintMaps(S, [14, 84, 38]);
  const Phys = hiq ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const paint = new Phys({ color: 0xffffff, ...P, normalScale: new THREE.Vector2(0.6, 0.6), metalness: 0.05, side: THREE.DoubleSide, ...(hiq ? { clearcoat: 0.25, clearcoatRoughness: 0.4 } : {}) });
  const P2 = paintMaps(S / 2, [26, 92, 46]);
  const cageMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: P2.map, roughnessMap: P2.roughnessMap, metalness: 0.35, roughness: 1, side: THREE.DoubleSide });
  const M = meshMaps(hiq ? 256 : 128);
  const wire = new THREE.MeshStandardMaterial({ color: 0x255c34, metalness: 0.45, roughness: 0.5, alphaMap: M.alphaMap, normalMap: M.normalMap, alphaTest: 0.5, side: THREE.DoubleSide, alphaToCoverage: true });
  const T = tyreMaps(hiq ? 1024 : 512);
  const tyre = new THREE.MeshStandardMaterial({ ...T, normalScale: new THREE.Vector2(1.2, 1.2), metalness: 0, roughness: 1 });
  const chrome = new THREE.MeshStandardMaterial({ color: 0xe8e8e8, metalness: 1, roughness: 0.12 });
  const steel = new THREE.MeshStandardMaterial({ color: 0xb9bcbd, metalness: 0.85, roughness: 0.38 });
  const blackMetal = new THREE.MeshStandardMaterial({ color: 0x1c1d1d, metalness: 0.5, roughness: 0.55 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x151515, metalness: 0, roughness: 0.75 });
  const VM = vinylMaps(hiq ? 512 : 256);
  const vinyl = new THREE.MeshPhysicalMaterial({ color: 0x5a1416, ...VM, roughness: 1, metalness: 0, sheen: hiq ? 0.3 : 0, sheenColor: new THREE.Color(0x8a4a4a) });
  const vinylBlack = vinyl.clone(); vinylBlack.color = new THREE.Color(0x1a1a1a);
  const glass = hiq
    ? new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0, roughness: 0.04, transmission: 1, thickness: 0.005, ior: 1.5, transparent: true, opacity: 1, side: THREE.DoubleSide })
    : new THREE.MeshStandardMaterial({ color: 0x3a4a4a, metalness: 0.2, roughness: 0.05, transparent: true, opacity: 0.32, side: THREE.DoubleSide });
  const lensRed = new THREE.MeshPhysicalMaterial({ color: 0xb01010, roughness: 0.15, metalness: 0, emissive: 0x400000, transparent: true, opacity: 0.92 });
  const lensAmber = lensRed.clone(); lensAmber.color = new THREE.Color(0xe08a10); lensAmber.emissive = new THREE.Color(0x3a1c00);
  const lensClear = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.35 });
  const mirror = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 0.02 });
  const engine = new THREE.MeshStandardMaterial({ color: 0x2b2a27, metalness: 0.6, roughness: 0.6 });
  const exhaust = new THREE.MeshStandardMaterial({ color: 0x5a4636, metalness: 0.8, roughness: 0.5 });
  const mat = new THREE.MeshStandardMaterial({ color: 0x262626, roughness: 0.9 });

  const add = (geo, m, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, painted = false) => {
    const mesh = new THREE.Mesh(painted ? bodyUV(geo, new THREE.Matrix4().compose(V(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), V(1, 1, 1))) : geo, m);
    if (!painted) { mesh.position.set(x, y, z); mesh.rotation.set(rx, ry, rz); }
    mesh.castShadow = true; mesh.receiveShadow = true;
    group.add(mesh); return mesh;
  };

  // ---- lower tub: nose cowl, floor skirt between the wheels, raised rear over the axle
  const Z0 = -1.33, Z1 = 1.31;
  const tub = loft(ends(Z0, Z1, 60, 0.09), (z) => {
    const f = rounded(z, Z0, Z1, 0.09);
    const front = smooth(-0.72, -1.05, z), rear = smooth(0.62, 0.74, z);
    const hw = (0.65 - 0.085 * front) * (0.86 + 0.14 * f);
    const yb = 0.30 + 0.15 * front + 0.17 * rear + (1 - f) * 0.05;
    const yt = 0.80 + 0.18 * smooth(-0.93, -1.13, z) - (1 - f) * 0.04;
    return { hw, yb, yt, rb: 0.075 };
  }, { open: true });
  add(tub, paint, 0, 0, 0, 0, 0, 0, true);
  // rolled lip along the belt line, where the sheet is folded over
  for (const s of [1, -1]) add(tube([[s * 0.648, 0.8, -0.93], [s * 0.648, 0.8, 0.0], [s * 0.648, 0.8, 0.45]], 0.012, 8), paint, 0, 0, 0, 0, 0, 0, true);
  // dashboard cowl top
  add(new RoundedBoxGeometry(1.12, 0.06, 0.3, 4, 0.025), paint, 0, 0.97, -1.07, 0.18, 0, 0, true);
  add(new RoundedBoxGeometry(0.9, 0.05, 0.14, 3, 0.02), rubber, 0, 0.965, -0.93, 0.0);
  // cabin floor and rubber mat
  add(new THREE.BoxGeometry(1.24, 0.02, 1.35), mat, 0, 0.36, -0.25);

  // ---- rear upper body (behind the passenger door) with a small rear window
  const R0 = 0.42, R1 = 1.31;
  const rearBody = loft(ends(R0, R1, 20, 0.08), (z) => {
    const f = rounded(z, R0 - 0.2, R1, 0.08);
    return { hw: 0.65 * (0.9 + 0.1 * f), hwt: 0.62 * (0.9 + 0.1 * f), yb: 0.77, yt: 1.66 - (1 - f) * 0.05, rb: 0.02, rt: 0.07 };
  }, { cap0: true, cap1: true });
  add(rearBody, paint, 0, 0, 0, 0, 0, 0, true);
  add(new RoundedBoxGeometry(0.82, 0.24, 0.02, 3, 0.008), glass, 0, 1.36, 1.322);
  add(new RoundedBoxGeometry(0.86, 0.28, 0.012, 3, 0.012), rubber, 0, 1.36, 1.318);
  // rear quarter windows
  for (const s of [1, -1]) {
    add(new RoundedBoxGeometry(0.02, 0.26, 0.46, 3, 0.008), glass, s * 0.632, 1.36, 0.86);
    add(new RoundedBoxGeometry(0.012, 0.3, 0.5, 3, 0.012), rubber, s * 0.628, 1.36, 0.86);
  }

  // ---- roof with a soft crown and a drip rail
  const roof = new RoundedBoxGeometry(1.36, 0.07, 2.46, 5, 0.03);
  { const p = roof.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i); if (p.getY(i) > 0) p.setY(i, p.getY(i) + 0.035 * (1 - (x / 0.68) ** 2) * (1 - (z / 1.23) ** 4)); } }
  add(roof, paint, 0, 1.69, 0.12, 0, 0, 0, true);
  for (const s of [1, -1]) add(tube([[s * 0.675, 1.665, -1.08], [s * 0.68, 1.665, 0.2], [s * 0.675, 1.665, 1.33]], 0.009, 6), steel);

  // ---- windscreen: bent back at the edges, in a black rubber surround
  const wsGeo = (() => {
    const nu = 24, nv = 8, pos = [], idx = [];
    const pt = (s, t) => { const bx = s * 0.5, tx = s * 0.585; return [bx + (tx - bx) * t, 0.995 + 0.63 * t, -1.13 + 0.075 * s * s + 0.12 * t + 0.06 * s * s * t]; };
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(...pt(-1 + 2 * i / nu, j / nv));
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, b = a + 1, c = a + nu + 1, d = c + 1; idx.push(a, c, b, b, c, d); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
    const border = []; for (let i = 0; i <= nu; i++) border.push(pt(-1 + 2 * i / nu, 0)); for (let j = 1; j <= nv; j++) border.push(pt(1, j / nv));
    for (let i = nu - 1; i >= 0; i--) border.push(pt(-1 + 2 * i / nu, 1)); for (let j = nv - 1; j >= 1; j--) border.push(pt(-1, j / nv));
    return { g, border, pt };
  })();
  add(wsGeo.g, glass);
  add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(wsGeo.border.map((p) => V(...p)), true, 'catmullrom', 0.05), 160, 0.016, 6, true), rubber);
  // A-pillars, B-pillars
  for (const s of [1, -1]) {
    const a = wsGeo.pt(s, 0), b = wsGeo.pt(s, 1);
    add(tube([[a[0] + s * 0.03, a[1] - 0.03, a[2]], [b[0] + s * 0.035, b[1] + 0.04, b[2] + 0.01]], 0.026, 10), paint, 0, 0, 0, 0, 0, 0, true);
    add(new RoundedBoxGeometry(0.045, 0.9, 0.07, 3, 0.015), paint, s * 0.632, 1.22, -0.22, 0, 0, 0, true);
  }
  // wiper
  add(tube([[0.12, 1.02, -1.14], [-0.05, 1.3, -1.115], [-0.18, 1.52, -1.09]], 0.005, 6), blackMetal);
  add(new RoundedBoxGeometry(0.02, 0.45, 0.012, 2, 0.004), rubber, -0.035, 1.27, -1.105, -0.18, 0, 0.55);

  // ---- the Dhaka mesh cage: welded frames with diamond mesh on both doorways
  const gate = (s, za, zb) => {
    const ya = 0.82, yb = 1.62, w = zb - za, h = yb - ya, zc = (za + zb) / 2, yc = (ya + yb) / 2, x = s * 0.668;
    const plane = new THREE.PlaneGeometry(w, h); plane.rotateY(s * Math.PI / 2);
    const uv = plane.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / 0.35, uv.getY(i) * h / 0.35);
    add(plane, wire, x, yc, zc).castShadow = true;
    const bar = (len, horiz, yy, zz) => add(new RoundedBoxGeometry(0.026, horiz ? 0.026 : len, horiz ? len : 0.026, 2, 0.006), cageMat, x, yy, zz, 0, 0, 0, true);
    bar(w + 0.026, true, ya, zc); bar(w + 0.026, true, yb, zc); bar(w + 0.026, true, ya + h * 0.52, zc);
    bar(h, false, yc, za); bar(h, false, yc, zb);
    for (const hy of [ya + 0.12, yb - 0.12]) add(new THREE.CylinderGeometry(0.014, 0.014, 0.07, 10), steel, x - s * 0.01, hy, za - 0.005);
    // latch and a padlock
    add(new RoundedBoxGeometry(0.03, 0.05, 0.05, 2, 0.006), steel, x + s * 0.01, ya + h * 0.52, zb - 0.03);
    add(new RoundedBoxGeometry(0.022, 0.05, 0.04, 2, 0.008), new THREE.MeshStandardMaterial({ color: 0xb08a3a, metalness: 0.9, roughness: 0.35 }), x + s * 0.03, ya + h * 0.52 - 0.05, zb - 0.03);
  };
  for (const s of [1, -1]) { gate(s, -0.95, -0.25); gate(s, -0.2, 0.41); }
  // mesh over the rear window too
  { const pl = new THREE.PlaneGeometry(0.86, 0.3); const uv = pl.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.86 / 0.35, uv.getY(i) * 0.3 / 0.35); add(pl, wire, 0, 1.36, 1.34); }

  // ---- wheels: 4.00-8 tyres on pressed steel rims
  const tyreGeo = (() => {
    const pr = [];
    const prof = [[0.103, -0.042], [0.12, -0.05], [0.15, -0.054], [0.175, -0.053], [0.192, -0.047], [0.2, -0.038], [0.204, -0.026], [0.2055, -0.012], [0.206, 0], [0.2055, 0.012], [0.204, 0.026], [0.2, 0.038], [0.192, 0.047], [0.175, 0.053], [0.15, 0.054], [0.12, 0.05], [0.103, 0.042]];
    // resample so the tread sits in the middle third of v
    for (const [r, y] of prof) pr.push(new THREE.Vector2(r, y));
    return new THREE.LatheGeometry(pr, hiq ? 64 : 36);
  })();
  const rimGeo = new THREE.LatheGeometry([[0.106, -0.044], [0.101, -0.04], [0.097, -0.03], [0.097, 0.03], [0.101, 0.04], [0.106, 0.044]].map(([a, b]) => new THREE.Vector2(a, b)), 36);
  const discGeo = new THREE.LatheGeometry([[0.098, 0.004], [0.075, 0.008], [0.06, 0.024], [0.04, 0.027], [0.022, 0.024], [0.0, 0.024]].map(([a, b]) => new THREE.Vector2(a, b)), 36);
  const rimPaint = new THREE.MeshStandardMaterial({ color: 0x9a9d9e, metalness: 0.7, roughness: 0.42 });
  const wheel = (x, y, z, axis, out) => {
    const w = new THREE.Group();
    const part = (geo, m) => { const mm = new THREE.Mesh(geo, m); mm.castShadow = mm.receiveShadow = true; w.add(mm); return mm; };
    part(tyreGeo, tyre); part(rimGeo, rimPaint); part(discGeo, rimPaint);
    const cap = part(new THREE.SphereGeometry(0.032, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), chrome); cap.position.y = 0.024;
    for (let k = 0; k < 4; k++) { const n = part(new THREE.CylinderGeometry(0.0075, 0.0075, 0.012, 6), steel); const a = k * Math.PI / 2 + 0.4; n.position.set(Math.cos(a) * 0.045, 0.031, Math.sin(a) * 0.045); }
    if (axis === 'x') w.rotation.z = out > 0 ? -Math.PI / 2 : Math.PI / 2;
    else w.rotation.x = Math.PI / 2;
    w.position.set(x, y, z);
    group.add(w); return w;
  };
  const R = 0.206;
  wheel(0, R, -1.0, 'x', 1);
  wheel(0.575, R, 0.95, 'x', 1);
  wheel(-0.575, R, 0.95, 'x', -1);
  // front fork, mudguard and axle
  for (const s of [1, -1]) add(tube([[s * 0.075, R, -1.0], [s * 0.08, 0.36, -1.04], [s * 0.075, 0.5, -1.08]], 0.017, 10), chrome);
  add(new THREE.CylinderGeometry(0.012, 0.012, 0.19, 10), steel, 0, R, -1.0, 0, 0, Math.PI / 2);
  { const mg = new THREE.CylinderGeometry(0.235, 0.235, 0.14, 32, 1, true, -1.2, 2.4); add(mg, paint, 0, R, -1.0, 0, 0, Math.PI / 2, true); }
  // rear axle, engine and gearbox under the seat, exhaust out the right
  add(new THREE.CylinderGeometry(0.028, 0.028, 1.0, 12), blackMetal, 0, R, 0.95, 0, 0, Math.PI / 2);
  add(new RoundedBoxGeometry(0.5, 0.26, 0.5, 3, 0.04), engine, 0.05, 0.38, 0.8);
  add(new THREE.CylinderGeometry(0.09, 0.09, 0.22, 18), engine, 0.12, 0.42, 0.62, Math.PI / 2, 0, 0);
  add(tube([[-0.15, 0.36, 0.65], [-0.32, 0.3, 0.9], [-0.36, 0.3, 1.25], [-0.36, 0.32, 1.38]], 0.022, 10), exhaust);
  // mud flaps
  for (const s of [1, -1]) add(new RoundedBoxGeometry(0.16, 0.2, 0.008, 2, 0.003), rubber, s * 0.575, 0.27, 1.2, -0.08, 0, 0);

  // ---- front face: round headlamp, indicators, crash guard, plate
  add(new THREE.TorusGeometry(0.083, 0.012, 12, 40), chrome, 0, 0.86, -1.345);
  add(new THREE.SphereGeometry(0.082, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), mirror, 0, 0.86, -1.32, Math.PI / 2, 0, 0).scale.set(1, 0.5, 1);
  add(new THREE.SphereGeometry(0.08, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), lensClear, 0, 0.86, -1.345, -Math.PI / 2, 0, 0).scale.set(1, 0.25, 1);
  for (const s of [1, -1]) {
    add(new RoundedBoxGeometry(0.09, 0.05, 0.03, 2, 0.01), lensAmber, s * 0.36, 0.9, -1.3, 0, -s * 0.25, 0);
    add(new RoundedBoxGeometry(0.06, 0.04, 0.03, 2, 0.01), lensRed, s * 0.55, 0.95, 1.315);
    add(new RoundedBoxGeometry(0.06, 0.04, 0.03, 2, 0.01), lensAmber, s * 0.55, 1.01, 1.315);
  }
  add(tube([[0.42, 0.52, -1.27], [0.4, 0.5, -1.4], [0, 0.49, -1.43], [-0.4, 0.5, -1.4], [-0.42, 0.52, -1.27]], 0.017, 10), blackMetal);
  for (const s of [1, -1]) add(tube([[s * 0.2, 0.49, -1.42], [s * 0.2, 0.7, -1.4]], 0.014, 8), blackMetal);
  add(new THREE.PlaneGeometry(0.3, 0.095), new THREE.MeshStandardMaterial({ map: plateTex(['ঢাকা মেট্রো-থ', '১১-৪৮২১']), roughness: 0.5, metalness: 0.2 }), 0, 0.63, -1.333, 0, Math.PI, 0);
  // rear plate, bumper, spare wheel
  add(new THREE.PlaneGeometry(0.3, 0.095), new THREE.MeshStandardMaterial({ map: plateTex(['ঢাকা মেট্রো-থ', '১১-৪৮২১']), roughness: 0.5, metalness: 0.2 }), 0, 0.72, 1.322);
  add(tube([[0.6, 0.5, 1.28], [0.58, 0.48, 1.4], [0, 0.47, 1.42], [-0.58, 0.48, 1.4], [-0.6, 0.5, 1.28]], 0.018, 10), blackMetal);
  wheel(0, 1.05, 1.42, 'z', 1);
  add(new THREE.CylinderGeometry(0.02, 0.02, 0.12, 10), steel, 0, 1.05, 1.36, Math.PI / 2, 0, 0);

  // ---- mirrors on stalks
  for (const s of [1, -1]) {
    const a = wsGeo.pt(s, 0.05);
    add(tube([[a[0] + s * 0.03, a[1], a[2]], [a[0] + s * 0.14, a[1] + 0.12, a[2] - 0.02], [a[0] + s * 0.17, a[1] + 0.22, a[2] - 0.02]], 0.007, 6), chrome);
    const m = add(new THREE.CylinderGeometry(0.06, 0.06, 0.022, 28), blackMetal, a[0] + s * 0.17, a[1] + 0.27, a[2] - 0.02, Math.PI / 2, 0, 0);
    add(new THREE.CircleGeometry(0.054, 28), mirror, a[0] + s * 0.17, a[1] + 0.27, a[2] - 0.008, 0, 0, 0);
    void m;
  }

  // ---- inside: handlebar, driver's seat, passenger bench
  add(tube([[0, 0.97, -1.0], [0, 1.03, -0.92]], 0.022, 10), blackMetal);
  add(tube([[0.3, 1.08, -0.86], [0.15, 1.05, -0.9], [0, 1.04, -0.91], [-0.15, 1.05, -0.9], [-0.3, 1.08, -0.86]], 0.012, 8), chrome);
  for (const s of [1, -1]) add(new THREE.CylinderGeometry(0.018, 0.018, 0.12, 14), rubber, s * 0.33, 1.085, -0.85, 0, 0, Math.PI / 2);
  add(new RoundedBoxGeometry(0.46, 0.1, 0.38, 4, 0.04), vinylBlack, 0, 0.78, -0.52);
  add(new RoundedBoxGeometry(0.44, 0.3, 0.07, 4, 0.03), vinylBlack, 0, 1.0, -0.33, -0.12, 0, 0);
  add(new THREE.BoxGeometry(0.3, 0.38, 0.3), blackMetal, 0, 0.55, -0.52);
  add(new RoundedBoxGeometry(1.16, 0.14, 0.44, 4, 0.05), vinyl, 0, 0.68, 0.19);
  add(new RoundedBoxGeometry(1.16, 0.44, 0.1, 4, 0.045), vinyl, 0, 0.98, 0.41, -0.1, 0, 0);
  add(new THREE.BoxGeometry(1.1, 0.3, 0.4), blackMetal, 0, 0.47, 0.2);

  // ---- lettering: "ভাড়ায় চালিত" on both sides, registration painted at the back
  const words = letterTex('ভাড়ায় চালিত', '#f4f0e2');
  const band = new THREE.MeshStandardMaterial({ map: words, transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 });
  for (const s of [1, -1]) {
    const p = new THREE.PlaneGeometry(0.78, 0.12); p.rotateY(s * Math.PI / 2);
    add(p, band, s * 0.653, 0.55, 0.1).castShadow = false;
    const reg = new THREE.PlaneGeometry(0.5, 0.08); reg.rotateY(s * Math.PI / 2);
    add(reg, new THREE.MeshStandardMaterial({ map: letterTex('ঢাকা মেট্রো-থ ১১-৪৮২১', '#f4f0e2', 1024, 120, false), transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 }), s * 0.6525 * 0.99, 1.06, 0.86).castShadow = false;
  }
  const back = new THREE.PlaneGeometry(0.7, 0.1);
  add(back, new THREE.MeshStandardMaterial({ map: letterTex('দূরত্ব বজায় রাখুন', '#f4f0e2'), transparent: true, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: -2 }), 0, 1.585, 1.323).castShadow = false;

  return group;
}

// ---------------------------------------------------------------- the street under it
export function buildStreet({ quality = 'ultra' } = {}) {
  const hiq = quality === 'ultra';
  const g = new THREE.Group();
  const A = asphaltMaps(hiq ? 1024 : 512);
  for (const t of [A.map, A.roughnessMap, A.normalMap]) t.repeat.set(20, 20);
  // a disc of road that fades into the photo sky at its edge
  const fade = canvas(256, 256), fg = fade.getContext('2d');
  const gr = fg.createRadialGradient(128, 128, 60, 128, 128, 128); gr.addColorStop(0, '#fff'); gr.addColorStop(1, '#000');
  fg.fillStyle = gr; fg.fillRect(0, 0, 256, 256);
  const road = new THREE.Mesh(new THREE.CircleGeometry(36, 96), new THREE.MeshStandardMaterial({ ...A, normalScale: new THREE.Vector2(0.35, 0.35), roughness: 1, alphaMap: tex(fade, false), transparent: true, depthWrite: true }));
  road.rotation.x = -Math.PI / 2; road.receiveShadow = true; g.add(road);
  // worn lane line
  const lineC = canvas(64, 1024), lg = lineC.getContext('2d'), r = rng(3);
  lg.fillStyle = '#e8e4d6'; lg.fillRect(0, 0, 64, 1024);
  lg.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < 2500; k++) { lg.fillStyle = `rgba(0,0,0,${r()})`; lg.fillRect(r() * 64, r() * 1024, 2 + r() * 10, 2 + r() * 14); }
  const line = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 24), new THREE.MeshStandardMaterial({ map: tex(lineC, true), transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
  line.rotation.x = -Math.PI / 2; line.position.set(-1.9, 0.002, 0); line.receiveShadow = true; g.add(line);
  // painted kerb on the left (kerb side) and a cracked footpath beyond it
  const km = kerbMap(); km.repeat.set(24 / 4, 1);
  const kerb = new THREE.Mesh(new RoundedBoxGeometry(0.3, 0.22, 24, 3, 0.03), new THREE.MeshStandardMaterial({ map: km, roughness: 0.85 }));
  { const uv = kerb.geometry.attributes.uv, p = kerb.geometry.attributes.position; for (let i = 0; i < uv.count; i++) uv.setXY(i, (p.getZ(i) + 12) / 4, p.getY(i) / 0.22 + 0.5); }
  kerb.position.set(1.35, 0.11, 0); kerb.castShadow = kerb.receiveShadow = true; g.add(kerb);
  const foot = asphaltMaps(hiq ? 512 : 256);
  for (const t of [foot.map, foot.roughnessMap, foot.normalMap]) t.repeat.set(3, 12);
  const fp = new THREE.Mesh(new THREE.BoxGeometry(3, 0.2, 24), new THREE.MeshStandardMaterial({ ...foot, color: 0xd8cfbd, roughness: 1 }));
  fp.position.set(3.0, 0.1, 0); fp.receiveShadow = true; g.add(fp);
  return g;
}

// soft contact shadow right under the body (ambient occlusion the shadow map misses)
export function contactShadow() {
  const c = canvas(256, 512), g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, 256, 512);
  g.filter = 'blur(18px)'; g.fillStyle = '#bbb';
  g.beginPath(); g.roundRect(48, 40, 160, 432, 40); g.fill();
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.1), new THREE.MeshBasicMaterial({ color: 0x000000, alphaMap: tex(c, false), transparent: true, depthWrite: false, opacity: 0.8 }));
  m.rotation.x = -Math.PI / 2; m.position.y = 0.004; m.renderOrder = 1;
  return m;
}
