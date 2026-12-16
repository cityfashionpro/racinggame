// গ্রামবাসীদের 3D শরীর, পোশাক, হাঁটা আর কাজের নড়াচড়া, নামের ট্যাগ আর কথার বুদবুদ।
import * as THREE from 'three';
import { makeVillager, outfit } from './villager.js?v=25';

const SKIN = ['#8d5a3b', '#9c6644', '#7a4b30', '#a8734f', '#86563a'];
const matCache = new Map();
const M = (c, rough = 0.85) => { const k = c + rough; if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color: c, roughness: rough })); return matCache.get(k); };
const G = {
  limb: new THREE.CylinderGeometry(0.055, 0.045, 1, 6).translate(0, -0.5, 0),
  leg: new THREE.CylinderGeometry(0.075, 0.06, 1, 6).translate(0, -0.5, 0),
  torso: new THREE.CylinderGeometry(0.19, 0.17, 1, 8).translate(0, 0.5, 0),
  head: new THREE.SphereGeometry(0.125, 12, 9),
  hand: new THREE.SphereGeometry(0.05, 6, 5),
  foot: new THREE.BoxGeometry(0.09, 0.05, 0.2).translate(0, -0.02, 0.05),
  lungi: new THREE.CylinderGeometry(0.19, 0.24, 1, 10, 1, true).translate(0, -0.5, 0),
  skirt: new THREE.CylinderGeometry(0.2, 0.34, 1, 12, 1, true).translate(0, -0.5, 0),
  hair: new THREE.SphereGeometry(0.135, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.55),
  cap: new THREE.CylinderGeometry(0.115, 0.125, 0.09, 10),
  beard: new THREE.SphereGeometry(0.09, 8, 6),
  bun: new THREE.SphereGeometry(0.07, 8, 6),
  gamchha: new THREE.TorusGeometry(0.17, 0.035, 5, 10, Math.PI * 1.2),
  rod: new THREE.CylinderGeometry(0.012, 0.02, 3.2, 4).translate(0, 1.6, 0),
  sickle: new THREE.TorusGeometry(0.12, 0.015, 4, 8, Math.PI),
  broom: new THREE.CylinderGeometry(0.01, 0.08, 0.7, 6).translate(0, -0.35, 0),
  book: new THREE.BoxGeometry(0.22, 0.03, 0.16),
  umbrella: new THREE.ConeGeometry(0.55, 0.28, 8, 1, true),
  stick: new THREE.CylinderGeometry(0.015, 0.015, 1.1, 4).translate(0, -0.55, 0),
  pole: new THREE.CylinderGeometry(0.025, 0.025, 4.2, 5),
  ring: new THREE.RingGeometry(0.45, 0.6, 24).rotateX(-Math.PI / 2),
};

export function makeBody(v) {
  const L = v.look, kid = v.age < 14;
  const sc = v.age < 9 ? 0.66 : v.age < 12 ? 0.74 : v.age < 14 ? 0.84 : v.age < 17 ? 0.96 : v.g === 'f' ? 0.95 : 1;
  const skin = M(SKIN[v.i % SKIN.length]);
  const root = new THREE.Group();
  const body = new THREE.Group(); root.add(body);
  const hips = new THREE.Group(); hips.position.y = 0.82; body.add(hips);
  const legs = [];
  for (const s of [-1, 1]) {
    const leg = new THREE.Group(); leg.position.set(s * 0.09, 0, 0); hips.add(leg);
    const thigh = new THREE.Mesh(G.leg, L.pants ? M(L.pants) : L.salwar ? M(L.salwar) : skin); thigh.scale.y = 0.8; leg.add(thigh);
    const foot = new THREE.Mesh(G.foot, M('#3b2a1f')); foot.position.y = -0.8; leg.add(foot);
    legs.push(leg);
  }
  // lower garment
  let lower = null;
  const lowCol = L.lungi || L.dhuti || (L.sari ? L.sari : null) || (L.frock ? L.frock : null);
  if (L.lungi || L.dhuti) { lower = new THREE.Mesh(G.lungi, M(lowCol)); lower.scale.set(1, 0.74, 1); }
  else if (L.sari) { lower = new THREE.Mesh(G.skirt, M(L.sari)); lower.scale.set(1, 0.78, 1); }
  else if (L.frock) { lower = new THREE.Mesh(G.skirt, M(L.frock)); lower.scale.set(0.9, 0.36, 0.9); }
  else if (L.salwar) { lower = new THREE.Mesh(G.skirt, M(L.salwar)); lower.scale.set(0.85, 0.42, 0.85); }
  if (lower) hips.add(lower);
  if (L.sari) { const band = new THREE.Mesh(new THREE.CylinderGeometry(0.335, 0.34, 0.06, 12, 1, true), M(L.border)); band.position.y = -0.76; hips.add(band); }
  // torso
  const torsoCol = L.shirt || L.panjabi || L.salwar || L.frock || (L.sari ? L.sari : '#ddd');
  const torso = new THREE.Mesh(G.torso, M(torsoCol)); torso.scale.y = 0.56; hips.add(torso);
  if (L.panjabi) { const tail = new THREE.Mesh(G.skirt, M(L.panjabi)); tail.scale.set(0.75, 0.36, 0.75); tail.position.y = 0.05; hips.add(tail); }
  const chest = new THREE.Group(); chest.position.y = 0.56; hips.add(chest);
  if (L.sari) { const drape = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.62, 0.36), M(L.border)); drape.position.set(0.05, -0.25, 0); drape.rotation.z = 0.55; chest.add(drape); }
  if (L.orna) { const o = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.045, 5, 12, Math.PI), M(L.orna)); o.rotation.set(Math.PI / 2 + 0.3, 0, Math.PI); o.position.set(0, -0.08, 0.02); chest.add(o); }
  if (L.gamchha) { const gm = new THREE.Mesh(G.gamchha, M('#c0392b')); gm.rotation.set(Math.PI / 2, 0, -0.4); gm.position.set(0, -0.02, 0); chest.add(gm); }
  // arms
  const arms = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group(); arm.position.set(s * 0.23, -0.04, 0); chest.add(arm);
    const up = new THREE.Mesh(G.limb, L.frock || L.shirt && kid ? skin : M(torsoCol)); up.scale.y = 0.32; arm.add(up);
    const fore = new THREE.Mesh(G.limb, skin); fore.scale.y = 0.3; fore.position.y = -0.31; arm.add(fore);
    const hand = new THREE.Mesh(G.hand, skin); hand.position.y = -0.62; arm.add(hand);
    arm.rotation.z = s * 0.08;
    arms.push(arm);
  }
  // head
  const neck = new THREE.Group(); neck.position.y = 0.05; chest.add(neck);
  const head = new THREE.Mesh(G.head, skin); head.position.y = 0.15; neck.add(head);
  const hairCol = L.white ? '#e6e2da' : '#1d1713';
  const hair = new THREE.Mesh(G.hair, M(hairCol)); hair.position.y = 0.17; hair.rotation.x = -0.2; neck.add(hair);
  if (v.g === 'f' && !kid) { const bun = new THREE.Mesh(G.bun, M(hairCol)); bun.position.set(0, 0.17, -0.13); neck.add(bun); }
  if (v.g === 'f' && kid) { for (const s of [-1, 1]) { const b = new THREE.Mesh(G.bun, M(hairCol)); b.scale.set(0.6, 1.3, 0.6); b.position.set(s * 0.12, 0.08, -0.04); neck.add(b); } }
  if (L.cap) { const c = new THREE.Mesh(G.cap, M(L.cap)); c.position.y = 0.25; neck.add(c); }
  if (L.beard) { const b = new THREE.Mesh(G.beard, M(L.white ? '#e6e2da' : '#2a211b')); b.scale.set(1.1, 1, 0.7); b.position.set(0, 0.06, 0.07); neck.add(b); }
  if (L.sari && v.age > 45) { const veil = new THREE.Mesh(new THREE.SphereGeometry(0.15, 10, 7, 0, Math.PI * 2, 0, Math.PI * 0.62), M(L.sari)); veil.position.y = 0.155; veil.rotation.x = -0.35; neck.add(veil); }
  if (L.sindur) { const sd = new THREE.Mesh(new THREE.SphereGeometry(0.018, 6, 4), M('#d0021b')); sd.position.set(0, 0.24, 0.11); neck.add(sd); }
  // props
  const props = {};
  const hand = arms[1].children[2];
  const addProp = (name, geo, col, pos, rot) => { const p = new THREE.Mesh(geo, M(col)); p.position.copy(pos); p.rotation.set(...rot); p.visible = false; hand.add(p); props[name] = p; };
  addProp('rod', G.rod, '#8a6a3a', new THREE.Vector3(0, 0, 0), [1.0, 0, 0]);
  addProp('sickle', G.sickle, '#9aa0a6', new THREE.Vector3(0, -0.05, 0.1), [0, 0, 0]);
  addProp('broom', G.broom, '#c8a85a', new THREE.Vector3(0, -0.02, 0), [0, 0, 0]);
  addProp('book', G.book, '#2e86de', new THREE.Vector3(0, -0.03, 0.05), [0, 0, 0]);
  addProp('pole', G.pole, '#6e5232', new THREE.Vector3(0, 0, 0), [0.25, 0, 0]);
  if (L.stick) addProp('stick', G.stick, '#6e5232', new THREE.Vector3(0, 0, 0), [0, 0, 0]);
  const umb = new THREE.Group(); const ucan = new THREE.Mesh(G.umbrella, M('#1c1c1c')); ucan.position.y = 1.05; umb.add(ucan); const ush = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.1, 4), M('#444')); ush.position.y = 0.5; umb.add(ush); umb.visible = false; arms[0].children[2].add(umb); props.umbrella = umb;
  root.scale.setScalar(sc);
  root.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = false; } });
  return { root, body, hips, legs, arms, chest, neck, head, props, lower, sc };
}

function labelTex(text, sub) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 96;
  const x = c.getContext('2d');
  x.font = 'bold 34px "Noto Sans Bengali", "Nirmala UI", sans-serif';
  const w = Math.min(310, x.measureText(text).width + 34);
  x.fillStyle = 'rgba(20,28,24,0.72)'; x.beginPath(); x.roundRect((320 - w) / 2, 6, w, 50, 22); x.fill();
  x.fillStyle = '#fff'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(text, 160, 33);
  if (sub) { x.font = '24px "Noto Sans Bengali", sans-serif'; x.fillStyle = '#ffe08a'; x.strokeStyle = 'rgba(0,0,0,0.7)'; x.lineWidth = 4; x.strokeText(sub, 160, 78); x.fillText(sub, 160, 78); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function bubbleCanvas() { const c = document.createElement('canvas'); c.width = 512; c.height = 128; return c; }
function drawBubble(c, text) {
  const x = c.getContext('2d'); x.clearRect(0, 0, 512, 128);
  x.font = 'bold 36px "Noto Sans Bengali", "Nirmala UI", sans-serif';
  let t = text; while (x.measureText(t).width > 470 && t.length > 4) t = t.slice(0, -2);
  if (t !== text) t += '…';
  const w = Math.min(500, x.measureText(t).width + 40);
  x.fillStyle = 'rgba(255,255,255,0.95)'; x.strokeStyle = 'rgba(40,40,40,0.5)'; x.lineWidth = 3;
  x.beginPath(); x.roundRect((512 - w) / 2, 8, w, 72, 30); x.fill(); x.stroke();
  x.beginPath(); x.moveTo(240, 78); x.lineTo(256, 106); x.lineTo(272, 78); x.fill();
  x.fillStyle = '#222'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(t, 256, 45);
}

export class People {
  constructor(scene, sim, groundY, opts) {
    this.scene = scene; this.sim = sim; this.groundY = groundY; this.opts = opts;
    this.list = sim.v.map((v) => {
      const b = makeBody(v);
      scene.add(b.root);
      const lt = labelTex(v.name.replace('মাওলানা ', '').replace('কবিরাজ ', ''));
      const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: lt, depthWrite: false, transparent: true }));
      label.scale.set(1.6, 0.48, 1); label.position.y = 2.1 / b.sc; label.renderOrder = 5; b.root.add(label);
      const bc = bubbleCanvas(), bt = new THREE.CanvasTexture(bc); bt.colorSpace = THREE.SRGBColorSpace;
      const bubble = new THREE.Sprite(new THREE.SpriteMaterial({ map: bt, depthWrite: false, depthTest: false, transparent: true }));
      bubble.scale.set(2.6, 0.65, 1); bubble.position.y = 2.6 / b.sc; bubble.visible = false; bubble.renderOrder = 6; b.root.add(bubble);
      return { v, ...b, label, bubble, bc, bt, said: '', ph: Math.random() * 10, y: 0, vy: 0 };
    });
    this.byId = Object.fromEntries(this.list.map((p) => [p.v.id, p]));
    this.ring = new THREE.Mesh(G.ring, new THREE.MeshBasicMaterial({ color: '#ffd166', transparent: true, opacity: 0.9, depthWrite: false }));
    this.ring.visible = false; scene.add(this.ring);
  }

  seatOffset(v) {
    const a = v.act; if (!a || v.state !== 'do') return 0;
    if (a.anim !== 'sit' && a.anim !== 'study' && a.anim !== 'cheer') return 0;
    if (a.place === 'tea') return 0.45;
    if (a.place.startsWith('school')) return 0.3;
    return 0;
  }

  update(dt, timeScale, camPos, selectedId) {
    const sim = this.sim;
    const speech = new Map(sim.speech.map((s) => [s.id, s.text]));
    const raining = sim.weather.rain > 0.4;
    for (const p of this.list) {
      const v = p.v, a = v.act;
      const far = (v.x - camPos.x) ** 2 + (v.z - camPos.z) ** 2 > (this.opts.farDist || 110) ** 2;
      const hidden = v.hidden || (far && v.id !== selectedId);
      p.root.visible = !hidden;
      if (hidden) { p.bubble.visible = false; continue; }
      const down = v.downT > 0;
      const anim = down ? 'idle' : v.state === 'walk' ? 'walk' : (a ? a.anim : 'idle');
      const moving = !down && (v.state === 'walk' || (anim === 'play' && v.moving));
      let gy = this.groundY(v.x, v.z);
      const wy = this.opts.waterY ? this.opts.waterY(v.x, v.z) : null;
      if (v.boating) gy = (wy ?? gy) + 0.2;
      if (anim === 'bathe' && v.state === 'do' && wy != null) gy = Math.max(gy, wy - 0.75);
      const seat = this.seatOffset(v);
      // smooth y with a little gravity so steps and bridges feel physical
      const target = gy;
      if (p.y < target - 0.6 || p.y > target + 1.5 || !p.init) { p.y = target; p.vy = 0; p.init = true; }
      else if (p.y > target + 0.02) { p.vy -= 18 * dt; p.y += p.vy * dt; if (p.y < target) { p.y = target; p.vy = 0; } }
      else { p.y += (target - p.y) * Math.min(1, dt * 14); p.vy = 0; }
      p.root.position.set(v.x, p.y, v.z);
      // heading: smooth turn
      let dh = v.h - p.root.rotation.y; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      p.root.rotation.y += dh * Math.min(1, dt * 10);
      // animation
      const sp = Math.min(timeScale, 6);
      p.ph += dt * (moving ? (anim === 'play' ? 11 : 7.5) * Math.min(2.2, Math.sqrt(sp)) : 2.2 * Math.min(3, sp));
      const s = Math.sin(p.ph), c2 = Math.cos(p.ph);
      const [lL, lR] = p.legs, [aL, aR] = p.arms;
      // reset
      p.body.position.set(0, 0, 0); p.body.rotation.set(0, 0, 0); p.hips.rotation.set(0, 0, 0); p.hips.position.y = 0.82;
      lL.rotation.set(0, 0, 0); lR.rotation.set(0, 0, 0); aL.rotation.set(0, 0, -0.08); aR.rotation.set(0, 0, 0.08);
      p.chest.rotation.set(0, 0, 0); p.neck.rotation.set(0, 0, 0);
      for (const k in p.props) p.props[k].visible = false;
      if (p.props.stick) p.props.stick.visible = true;
      if (moving) {
        const amp = anim === 'play' ? 0.85 : 0.5;
        lL.rotation.x = s * amp; lR.rotation.x = -s * amp; aL.rotation.x = -s * amp * 0.8; aR.rotation.x = s * amp * 0.8;
        p.body.position.y = Math.abs(c2) * 0.04; if (anim === 'play') p.hips.rotation.x = 0.15;
        if (raining && !v.child && anim !== 'play') { p.props.umbrella.visible = true; aL.rotation.set(-1.25, 0, 0.25); }
      } else {
        switch (anim) {
          case 'sit': case 'study': case 'cheer': {
            const ground = seat === 0;
            p.hips.position.y = seat + (ground ? 0.12 : 0.02);
            lL.rotation.x = -1.45; lR.rotation.x = -1.45;
            if (ground) { lL.rotation.z = 0.5; lR.rotation.z = -0.5; lL.rotation.x = -1.35; lR.rotation.x = -1.35; }
            aL.rotation.x = -0.4; aR.rotation.x = -0.4 + (anim === 'cheer' ? Math.max(0, Math.sin(p.ph * 0.7)) * -2 : Math.sin(p.ph * 0.6) * 0.15);
            if (anim === 'study') { p.props.book.visible = true; aR.rotation.x = -1; aL.rotation.x = -1; p.neck.rotation.x = 0.4; }
            if (speech.has(v.id)) { aR.rotation.x = -0.9 + Math.sin(p.ph * 2.5) * 0.4; p.neck.rotation.y = Math.sin(p.ph * 0.5) * 0.3; }
            break;
          }
          case 'hoe': {
            p.hips.rotation.x = 0.85; p.neck.rotation.x = -0.4;
            lL.rotation.x = -0.6; lR.rotation.x = -0.2; p.hips.position.y = 0.72;
            aR.rotation.x = -0.6 + Math.sin(p.ph * 1.6) * 0.6; aL.rotation.x = -0.9;
            p.props.sickle.visible = true; break;
          }
          case 'fish': {
            p.props.rod.visible = true; aR.rotation.x = -0.9 + Math.max(0, Math.sin(p.ph * 0.4)) * -0.4; aL.rotation.x = -0.8;
            break;
          }
          case 'sell': case 'teach': case 'buy': case 'give': {
            const g = anim === 'teach' ? 1 : anim === 'give' ? 0.4 : 0.6;
            aR.rotation.x = -0.4 - Math.max(0, Math.sin(p.ph * 0.8)) * g; aR.rotation.z = 0.2;
            if (anim === 'give') aR.rotation.x = -1.3;
            p.neck.rotation.y = Math.sin(p.ph * 0.3) * 0.35; break;
          }
          case 'sew': case 'pot': case 'cook': {
            const squat = anim !== 'sew';
            if (squat) { p.hips.position.y = 0.38; lL.rotation.x = -1.9; lR.rotation.x = -1.9; p.hips.rotation.x = 0.3; }
            aR.rotation.x = -1.1 + Math.sin(p.ph * 2) * 0.25; aL.rotation.x = -1.1 + Math.cos(p.ph * 2) * 0.2; p.neck.rotation.x = 0.35;
            break;
          }
          case 'chores': {
            p.hips.rotation.x = 0.6; p.props.broom.visible = true; aR.rotation.x = -0.6; aR.rotation.z = Math.sin(p.ph * 1.5) * 0.5; aL.rotation.x = -0.5;
            break;
          }
          case 'pray': {
            aL.rotation.set(-1.2, 0, 0.5); aR.rotation.set(-1.2, 0, -0.5); p.neck.rotation.x = 0.2; break;
          }
          case 'bathe': {
            aR.rotation.x = -1.5 + Math.sin(p.ph * 2) * 0.8; aL.rotation.x = -1.5 + Math.cos(p.ph * 2) * 0.8; p.hips.rotation.x = 0.2; break;
          }
          case 'row': {
            p.props.pole.visible = true; aR.rotation.x = -1.3 + Math.sin(p.ph * 0.9) * 0.5; aL.rotation.x = -1.6 + Math.sin(p.ph * 0.9) * 0.5; p.hips.rotation.x = 0.15 + Math.sin(p.ph * 0.9) * 0.15; break;
          }
          case 'play': { aL.rotation.x = -0.3; aR.rotation.x = -0.3; break; }
          default: { aL.rotation.z = -0.1 - Math.sin(p.ph * 0.5) * 0.03; aR.rotation.z = 0.1 + Math.sin(p.ph * 0.5) * 0.03; if (speech.has(v.id)) aR.rotation.x = -0.5 - Math.max(0, Math.sin(p.ph * 2)) * 0.5; }
        }
      }
      if (down) {
        // flat on the back: a quick fall, a few seconds on the ground, then up again
        const k = Math.min(1, (v.downAt - v.downT) / 0.35, v.downT / 0.9);
        p.body.rotation.x = -1.45 * k; p.body.position.y = 0.12 * k;
        aL.rotation.set(-0.3 * k, 0, -0.08 - 0.9 * k); aR.rotation.set(-0.3 * k, 0, 0.08 + 0.9 * k);
        lL.rotation.set(-0.35 * k, 0, 0.15 * k); lR.rotation.set(0.05, 0, -0.12 * k); p.hips.position.y = 0.82;
        for (const q in p.props) p.props[q].visible = false;
      }
      if (v.boating) { p.props.pole.visible = true; aR.rotation.x = -1.3 + Math.sin(p.ph * 0.9) * 0.5; aL.rotation.x = -1.6 + Math.sin(p.ph * 0.9) * 0.5; }
      // labels and speech; only nearby people cast shadows (cheaper on phones)
      const d = camPos.distanceTo(p.root.position);
      if (p.vill) { driveVillager(p, moving, s, c2, anim === 'play' ? 0.85 : 0.5); p.vill.setLod(d > this.lodDist); }
      const sh = d < 40;
      if (sh !== p.shadow) { p.shadow = sh; p.root.traverse((o) => { if (o.isMesh) o.castShadow = sh; }); }
      const sel = v.id === selectedId;
      p.label.visible = sel || d < (this.opts.labelDist || 24);
      const text = speech.get(v.id);
      if (text && d < 45) {
        if (text !== p.said) { p.said = text; drawBubble(p.bc, text); p.bt.needsUpdate = true; }
        p.bubble.visible = true;
      } else { p.bubble.visible = false; p.said = text || ''; }
      if (sel) { this.ring.visible = true; this.ring.position.set(v.x, p.y + 0.04, v.z); this.ring.scale.setScalar(1 + Math.sin(performance.now() / 300) * 0.08); }
    }
    if (!selectedId || this.sim.byId[selectedId]?.hidden) this.ring.visible = false;
  }

  // swap each simple body for a real one made from the villager model; the simple body stays as an invisible puppet
  useKit(kit, lodDist = 22) {
    this.lodDist = lodDist;
    for (const p of this.list) {
      const vill = makeVillager(kit, outfit(p.v, SKIN[p.v.i % SKIN.length]));
      const keep = new Set(); for (const k in p.props) p.props[k].traverse((o) => keep.add(o));
      const drop = []; p.body.traverse((o) => { if (o.isMesh && !keep.has(o)) drop.push(o); });
      for (const o of drop) o.parent.remove(o);
      // props ride on the hands; a mount turns the hand back so the old prop offsets still fit
      const mount = (bone, z) => { const g = new THREE.Group(); g.rotation.z = z; g.position.y = 0.06; bone.add(g); return g; };
      const mR = mount(vill.bones.handR, vill.down), mL = mount(vill.bones.handL, -vill.down);
      for (const k in p.props) (k === 'umbrella' ? mL : mR).add(p.props[k]);
      p.body.add(vill.root); p.vill = vill;
      vill.root.traverse((o) => { if (o.isMesh) o.castShadow = !!p.shadow; });
    }
  }

  // screen-space pick: nearest villager head to (sx, sy)
  pick(sx, sy, camera, w, h) {
    let best = null, bd = 48 * 48;
    const v3 = new THREE.Vector3();
    for (const p of this.list) {
      if (!p.root.visible) continue;
      v3.set(p.v.x, p.y + 1.1 * p.sc, p.v.z).project(camera);
      if (v3.z > 1 || v3.z < -1) continue;
      const x = (v3.x + 1) / 2 * w, y = (1 - v3.y) / 2 * h;
      const d = (x - sx) ** 2 + (y - sy) ** 2;
      if (d < bd) { bd = d; best = p.v; }
    }
    return best;
  }
}

// copy the puppet's pose onto the real bones. The puppet's limbs hang straight down; the model's arms rest out to the side,
// so the arms get turned down by the model's own angle. Knees and elbows bend from how far the limb swings forward.
export function driveVillager(p, moving, s, c, amp) {
  const B = p.vill.bones, D = p.vill.down, [lL, lR] = p.legs, [aL, aR] = p.arms;
  p.vill.root.position.set(0, 0, 0);
  B.hips.position.y = B.hips.userData.y0 * (p.hips.position.y / 0.82);
  B.hips.rotation.copy(p.hips.rotation);
  B.spine.rotation.set(0, 0, 0); B.chest.rotation.copy(p.chest.rotation); B.neck.rotation.copy(p.neck.rotation); B.head.rotation.set(0, 0, 0);
  B.legL.rotation.copy(lL.rotation); B.legR.rotation.copy(lR.rotation);
  if (moving) {
    B.shinL.rotation.set(Math.max(0, -c) * amp * 1.5 + amp * 0.15, 0, 0); B.shinR.rotation.set(Math.max(0, c) * amp * 1.5 + amp * 0.15, 0, 0);
    B.footL.rotation.set(-Math.max(0, -c) * amp * 0.5, 0, 0); B.footR.rotation.set(-Math.max(0, c) * amp * 0.5, 0, 0);
  } else {
    // bend the knee with the thigh, but never push the foot into the ground: sitting on the ground keeps the shins out in front
    const h = B.hips.position.y, T = 0.37, S = 0.4;
    const kn = (l) => { const a = Math.max(0, -l.rotation.x), k0 = Math.min(2.3, a * 1.1), knee = h - T * Math.cos(a);
      if (knee - S * Math.cos(a - k0) >= 0.06) return k0;
      return Math.max(-0.2, a - Math.acos(Math.max(-1, Math.min(1, (knee - 0.06) / S)))); };
    B.shinL.rotation.set(kn(lL), 0, 0); B.shinR.rotation.set(kn(lR), 0, 0);
    B.footL.rotation.set(-kn(lL) * 0.25, 0, 0); B.footR.rotation.set(-kn(lR) * 0.25, 0, 0);
  }
  B.armL.rotation.set(aL.rotation.x, aL.rotation.y, aL.rotation.z + D); B.armR.rotation.set(aR.rotation.x, aR.rotation.y, aR.rotation.z - D);
  const eb = (a) => -0.15 - Math.max(0, -a.rotation.x) * 0.45;
  // the umbrella hand keeps a straight arm so the canopy stays over the head
  elbowBend(B.foreL, 1, p.props.umbrella.visible ? -0.1 : eb(aL), D); elbowBend(B.foreR, -1, eb(aR), D);
}
const _ax = new THREE.Vector3();
function elbowBend(b, side, ang, down) { _ax.set(Math.cos(down), -side * Math.sin(down), 0); b.quaternion.setFromAxisAngle(_ax, ang); }
