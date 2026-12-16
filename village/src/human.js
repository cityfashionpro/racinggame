// দর্শনার্থীর আসল মানুষের মডেল (joe.glb): লোড করা আর হাড় ঘুরিয়ে হাঁটা, দৌড়, লাফ আর সাঁতার দেখানো।
// মূল মডেলে কোনো অ্যানিমেশন ছিল না; tools/joepack.mjs একটা সাদা-সিধে কঙ্কাল বসিয়েছে, এখানে সেটা নড়ানো হয়।
import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/GLTFLoader.js';
import { MeshoptDecoder } from '../../vendor/meshopt_decoder.module.js';

export async function loadHuman(url) {
  const gltf = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync(url);
  const root = gltf.scene, bones = {};
  root.traverse((o) => {
    if (o.isBone) bones[o.name] = o;
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = false; o.frustumCulled = false;
      const m = o.material; if (m) { m.envMapIntensity = 0.6; if (m.map) m.map.anisotropy = 4; }
    }
  });
  if (!bones.hips || !bones.armL) throw new Error('no skeleton in ' + url);
  root.position.y = 0.03; // soles on the ground, not in it
  return { root, bones, lean: 0 };
}

// the model stands with its arms angled out (an "A" pose); this brings them down to the sides
const DOWN = 0.42, _ax = new THREE.Vector3();
// bend an elbow forward: the turn axis is the body's side-to-side line, seen from inside the upper arm
// (down = how far the arm was turned down from the model's own pose: Joe stands in an A, villagers in a T)
export function elbow(b, side, ang, down = DOWN) { _ax.set(Math.cos(down), -side * Math.sin(down), 0); b.quaternion.setFromAxisAngle(_ax, ang); }
export function poseHuman(h, { ph, sp, air, swim, dt }) {
  const DOWN = h.down ?? 0.42, B = h.bones, s = Math.sin(ph), c = Math.cos(ph);
  const run = sp > 5, a = Math.min(1, sp / 3.6) * (run ? 0.95 : 0.55);
  const set = (b, x, y, z) => b.rotation.set(x, y, z);
  set(B.hips, run ? 0.12 : 0, 0, 0); B.hips.position.y = B.hips.userData.y0 ?? (B.hips.userData.y0 = B.hips.position.y);
  set(B.spine, 0, -s * a * 0.12, 0); set(B.chest, 0, -s * a * 0.12, 0); set(B.neck, 0, 0, 0); set(B.head, 0, s * a * 0.1, 0);
  // legs swing, knees bend as the foot comes through, feet stay flat-ish
  set(B.legL, s * a, 0, 0); set(B.legR, -s * a, 0, 0);
  set(B.shinL, Math.max(0, -c) * a * 1.5 + a * 0.15, 0, 0); set(B.shinR, Math.max(0, c) * a * 1.5 + a * 0.15, 0, 0);
  set(B.footL, -Math.max(0, -c) * a * 0.5, 0, 0); set(B.footR, -Math.max(0, c) * a * 0.5, 0, 0);
  // arms opposite to the legs, elbows a little bent (more when running)
  set(B.armL, -s * a * 0.8, 0, DOWN); set(B.armR, s * a * 0.8, 0, -DOWN);
  const eb = -0.12 - a * (run ? 1.3 : 0.4) - (run ? Math.max(0, s) * 0.3 : 0);
  elbow(B.foreL, 1, eb, DOWN); elbow(B.foreR, -1, -0.12 - a * (run ? 1.3 : 0.4) - (run ? Math.max(0, -s) * 0.3 : 0), DOWN);
  set(B.handL, 0, 0, 0); set(B.handR, 0, 0, 0);
  // a slow breath when standing still
  if (sp < 0.3) { const br = Math.sin(performance.now() * 0.0015) * 0.015; B.chest.rotation.x = -br; B.spine.rotation.x = br * 0.5; }
  // a small bob while moving
  B.hips.position.y = B.hips.userData.y0 + (sp > 0.3 ? Math.abs(c) * 0.04 - 0.02 : 0);
  if (air) {
    set(B.legL, -0.7, 0, 0); set(B.legR, 0.25, 0, 0); set(B.shinL, 1.0, 0, 0); set(B.shinR, 0.45, 0, 0);
    set(B.armL, -2.2, 0, 0.3); set(B.armR, -2.2, 0, -0.3); set(B.foreL, -0.3, 0, 0); set(B.foreR, -0.3, 0, 0);
  }
  if (swim) {
    // front crawl: body flat in the water, arms over by turns, legs kicking
    const w = Math.sin(ph * 1.3), k = Math.sin(ph * 3.2);
    set(B.hips, 1.25, 0, 0); B.hips.position.y = B.hips.userData.y0 - 0.05;
    set(B.armL, -2.6 + w * 1.4, 0, 0.25); set(B.armR, -2.6 - w * 1.4, 0, -0.25); set(B.foreL, -0.2, 0, 0); set(B.foreR, -0.2, 0, 0);
    set(B.legL, k * 0.35, 0, 0); set(B.legR, -k * 0.35, 0, 0); set(B.shinL, 0.2, 0, 0); set(B.shinR, 0.2, 0, 0);
    set(B.neck, -0.5, 0, 0); set(B.head, -0.2, w * 0.3, 0);
  }
}

// on the motorbike: sitting on the seat, feet on the pegs, hands on the grips, leaning with the bike
// (lean: the bike's roll, steer: the handlebar turn, both in radians; the rider sits in the bike's frame)
export function poseRider(h, { steer = 0, crouch = 0.3, foot = 0 }) {
  const DOWN = h.down ?? 0.42, B = h.bones;
  const set = (b, x, y, z) => b.rotation.set(x, y, z);
  if (B.hips.userData.y0 == null) B.hips.userData.y0 = B.hips.position.y;
  B.hips.position.y = B.hips.userData.y0;
  // the whole body leans from the hips (the lower back of the model bends badly on its own)
  const lean = 0.36 + crouch * 0.25;
  set(B.hips, lean, 0, 0);
  set(B.spine, 0.12, -steer * 0.25, 0); set(B.chest, 0.08 + crouch * 0.1, -steer * 0.2, 0);
  set(B.neck, -0.35 - crouch * 0.2, 0, 0); set(B.head, -0.25 - crouch * 0.1, steer * 0.4, 0);
  // thighs forward along the tank, knees in against it, shins back down to the pegs
  set(B.legL, -1.0 - lean, 0, 0.1); set(B.legR, -1.0 - lean, 0, -0.1);
  set(B.shinL, 1.75, 0, 0); set(B.shinR, 1.75, 0, 0);
  set(B.footL, -0.55, 0, 0); set(B.footR, -0.55, 0, 0);
  // a foot down at a standstill
  if (foot > 0) { set(B.legL, -1.0 - lean + foot * 0.75, 0, 0.1 + foot * 0.25); set(B.shinL, 1.75 - foot * 1.55, 0, 0); set(B.footL, -0.55 + foot * 0.5, 0, 0); }
  // arms forward and down to the grips; the inside hand pulls in as the bars turn
  const AD = DOWN * 0.95, ax = -1.12 + crouch * 0.1;
  set(B.armL, ax - steer * 0.3, 0, AD); set(B.armR, ax + steer * 0.3, 0, -AD);
  elbow(B.foreL, 1, -0.4 - steer * 0.35, AD); elbow(B.foreR, -1, -0.4 + steer * 0.35, AD);
  set(B.handL, 0, 0, 0); set(B.handR, 0, 0, 0);
}
