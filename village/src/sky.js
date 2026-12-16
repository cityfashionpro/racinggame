// স্নানঘাটার আকাশ: সূর্যের উচ্চতা ধরে আকাশের রং (দুপুরের নীল, ভোর-সন্ধ্যার কমলা-গোলাপি, রাতের গাঢ় নীল),
// সূর্যের চাকতি আর তার চারপাশের আলো, তিথি মেনে চাঁদের কলা, রাতে মিটমিট করা তারা আর বাতাসে ভেসে চলা মেঘ।
// বৃষ্টিতে মেঘ ঘন হয়ে আকাশ ধূসর হয়। সব একটা শেডারেই আঁকা, কোনো ছবি লাগে না, তাই ফোনেও হালকা।
import * as THREE from 'three';

// sky colours by the sun's height (sunDir.y): zenith, horizon towards the sun, horizon away from it,
// the sun's own colour, and the lit and shaded sides of the clouds
const KEYS = [
  [-0.35, '#040a1c', '#0c1629', '#0a1324', '#000000', '#1b2232', '#0b1019'],
  [-0.12, '#0a1430', '#2b2946', '#121a33', '#000000', '#383450', '#171a2a'],
  [-0.04, '#1c3263', '#b85b3f', '#3a3e66', '#ff4a10', '#c06a55', '#3a3550'],
  [0.0, '#2e5490', '#f27b3a', '#8a7da2', '#ff6a1e', '#ff9a6a', '#69597a'],
  [0.08, '#3a6fb5', '#f2b179', '#b8bed0', '#ffb066', '#ffd2a8', '#8a8a9e'],
  [0.25, '#3a78c8', '#cfe0ee', '#bcd5ea', '#fff0d0', '#ffffff', '#a8afbc'],
  [1.0, '#2c6dc5', '#c3daef', '#b4cfea', '#fffaf0', '#ffffff', '#adb5c2'],
].map(([e, ...c]) => [e, c.map((h) => new THREE.Color(h))]);
const RAIN = ['#5b636b', '#848c93', '#80888f', '#c8ccd0', '#8c949a', '#4b525a'].map((h) => new THREE.Color(h));

export function sunPath(a) { return new THREE.Vector3(Math.cos(a), Math.sin(a) * 0.85, 0.42).normalize(); }

// everything the sky needs at a given hour, day and amount of rain (0..1)
export function skyState(hr, day, rain) {
  const ang = ((hr - 6.55) / (17.2 - 6.55)) * Math.PI, sunDir = sunPath(ang);
  // the moon follows the sun's path, a little later each day: new moon with the sun, full moon opposite
  const phase = ((day - 1 + hr / 24 + 13) % 29.53) / 29.53, moonDir = sunPath(ang - phase * Math.PI * 2);
  const e = sunDir.y; let k = 0; while (k < KEYS.length - 2 && e > KEYS[k + 1][0]) k++;
  const [e0, c0] = KEYS[k], [e1, c1] = KEYS[k + 1], t = Math.max(0, Math.min(1, (e - e0) / (e1 - e0)));
  const cols = c0.map((c, i) => c.clone().lerp(c1[i], t));
  const night = Math.max(0, Math.min(1, (-e + 0.02) / 0.18)), day1 = 1 - night * 0.88;
  RAIN.forEach((c, i) => { if (i !== 3) cols[i].lerp(c.clone().multiplyScalar(day1), rain * 0.85); });
  // fair-weather clouds come and go over the days; rain closes the sky over
  const fair = 0.34 + 0.14 * Math.sin(day * 1.7 + hr * 0.21) + 0.06 * Math.sin(day * 0.6 + 1);
  const cover = fair + (0.97 - fair) * rain;
  const lit = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2); // how much of the moon is lit
  // light on the moon's face: from behind it at new moon, from our side at full moon, from the sun's side between
  const th = phase * Math.PI * 2, tg = sunDir.clone().addScaledVector(moonDir, -sunDir.dot(moonDir)).normalize();
  const moonLight = moonDir.clone().multiplyScalar(Math.cos(th)).addScaledVector(tg, Math.sin(th)).normalize();
  return { ang, sunDir, moonDir, moonLight, phase, lit, night, rain, cover, zen: cols[0], horS: cols[1], horA: cols[2], sunCol: cols[3], cloudLit: cols[4], cloudShade: cols[5], sunUp: Math.max(0, Math.min(1, (e + 0.04) / 0.06)), starRot: (hr / 24) * Math.PI * 2 };
}

export function makeSky(low) {
  const oct = low ? 3 : 5;
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: {
      zen: { value: new THREE.Color() }, horS: { value: new THREE.Color() }, horA: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) }, sunCol: { value: new THREE.Color() }, sunUp: { value: 1 },
      moonDir: { value: new THREE.Vector3(0, -1, 0) }, moonLight: { value: new THREE.Vector3(0, 1, 0) }, night: { value: 0 }, cover: { value: 0.4 },
      cloudLit: { value: new THREE.Color() }, cloudShade: { value: new THREE.Color() }, time: { value: 0 }, starRot: { value: 0 }, rain: { value: 0 }, moonLit: { value: 0 },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    fragmentShader: `
      uniform vec3 zen, horS, horA, sunDir, sunCol, moonDir, moonLight, cloudLit, cloudShade; uniform float sunUp, night, cover, time, starRot, rain, moonLit;
      varying vec3 vP;
      float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y); }
      float fbm(vec2 p){ float s = 0.0, a = 0.5; for (int i = 0; i < ${oct}; i++) { s += a * noise(p); p = vec2(p.x * 1.6 - p.y * 1.2, p.x * 1.2 + p.y * 1.6) + 7.3; a *= 0.5; } return s / ${(1 - Math.pow(0.5, oct)).toFixed(4)}; }
      void main(){
        vec3 d = normalize(vP); float h = d.y, hc = max(h, 0.0);
        vec2 sh = normalize(sunDir.xz + 1e-4), dh = normalize(d.xz + 1e-4);
        float az = dot(sh, dh) * 0.5 + 0.5;
        vec3 hor = mix(horA, horS, az * az);
        vec3 c = mix(hor, zen, pow(hc, 0.45));
        c += hor * 0.12 * exp(-hc * 18.0);
        c += vec3(0.05, 0.07, 0.12) * moonLit * night * smoothstep(-0.1, 0.3, moonDir.y) * (1.0 - hc * 0.5);
        if (h < 0.0) c = hor * 0.94;
        float cs = dot(d, sunDir), clear = 1.0 - cover * 0.85;
        c += sunCol * (pow(max(cs, 0.0), 8.0) * 0.22 + pow(max(cs, 0.0), 90.0) * 0.6) * sunUp * clear;
        c += sunCol * smoothstep(0.99968, 0.99982, cs) * 8.0 * sunUp * (1.0 - cover * 0.95) * step(0.0, h);
        // stars, turning slowly through the night and twinkling
        float ca = cos(starRot), sa = sin(starRot); vec3 sd = vec3(ca * d.x - sa * d.y, sa * d.x + ca * d.y, d.z);
        vec2 uv = vec2(atan(sd.z, sd.x), asin(clamp(sd.y, -1.0, 1.0))) * 85.0, id = floor(uv), f = fract(uv) - 0.5;
        float r = hash(id), o = hash(id + 3.1) - 0.5, o2 = hash(id + 9.7) - 0.5;
        float star = step(0.955, r) * smoothstep(0.16, 0.0, length(f - vec2(o, o2) * 0.6)) * (0.55 + 0.45 * sin(time * 2.7 + r * 80.0)) * (0.4 + 2.0 * (r - 0.955) / 0.045);
        c += vec3(0.9, 0.93, 1.0) * star * night * smoothstep(0.02, 0.2, h) * (1.0 - cover);
        // the moon: a lit sphere, so its phase follows where the sun is; faint by day
        float cm = dot(d, moonDir), rad = 0.028;
        if (cm > 0.999) {
          vec3 p = (d - moonDir * cm) / rad; float q = dot(p, p);
          vec3 nrm = normalize(p - moonDir * sqrt(max(0.0, 1.0 - q)));
          float lit = smoothstep(-0.04, 0.12, dot(nrm, moonLight)), mare = 0.82 + 0.18 * noise(nrm.xy * 5.0 + nrm.z * 3.0);
          vec3 mc = vec3(0.96, 0.94, 0.86) * mare * (lit * (0.5 + 1.3 * night) + 0.03 * night);
          float disc = smoothstep(1.0, 0.9, q) * step(0.0, h) * (1.0 - cover * 0.9);
          c = mix(c, c * (1.0 - night * 0.97) + mc, disc);
        }
        c += vec3(0.55, 0.65, 0.85) * pow(max(cm, 0.0), 300.0) * 0.18 * night * (1.0 - cover) * step(0.0, moonDir.y);
        // clouds on a flat layer, drifting with the wind; lit from the sun's side, dark underneath
        if (h > 0.0) {
          vec2 p = d.xz / (h + 0.07) * 0.55 + vec2(time * 0.006, time * 0.0025);
          float n = fbm(p * 2.2), n2 = fbm(p * 2.2 + sunDir.xz * 0.12);
          float dens = smoothstep(1.0 - cover - 0.12, 1.0 - cover + 0.28, n);
          float shade = mix(clamp((n - n2) * 4.0 + 0.55, 0.0, 1.0), 0.45 + 0.2 * n, rain * 0.8);
          vec3 cc = mix(cloudShade, cloudLit, shade);
          cc += sunCol * pow(max(cs, 0.0), 10.0) * 0.7 * (1.0 - dens) * sunUp;
          cc = mix(cc, hor, exp(-h * 9.0) * 0.6);
          c = mix(c, cc, dens * smoothstep(0.0, 0.1, h) * (0.9 + 0.1 * rain));
        }
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(900, 32, 16), mat);
  mesh.renderOrder = -10; mesh.frustumCulled = false;
  return { mesh, mat };
}

// set the shader's inputs from a sky state
export function applySky(mat, S, time) {
  const u = mat.uniforms;
  u.zen.value.copy(S.zen); u.horS.value.copy(S.horS); u.horA.value.copy(S.horA);
  u.sunDir.value.copy(S.sunDir); u.sunCol.value.copy(S.sunCol); u.sunUp.value = S.sunUp;
  u.moonDir.value.copy(S.moonDir); u.moonLight.value.copy(S.moonLight); u.night.value = S.night; u.cover.value = S.cover; u.rain.value = S.rain;
  u.cloudLit.value.copy(S.cloudLit); u.cloudShade.value.copy(S.cloudShade); u.time.value = time; u.starRot.value = S.starRot; u.moonLit.value = S.lit;
}
