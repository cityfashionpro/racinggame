// গ্রামের জীবন্ত সিমুলেশন: প্রত্যেক গ্রামবাসীর চাহিদা, কাজ, সিদ্ধান্ত, সম্পর্ক, টাকা-পয়সা আর গ্রামের ঘটনা।
// Pure logic, no three.js, so it can run and be tested anywhere.
import {
  NODES, EDGES, HOMES, PLACES, PLOTS, PLOT_OWNER, JOBS, VILLAGERS, FAMILY, FRIENDS, COURTSHIP,
  DAY_NAMES, HAT_DAYS, PRAYERS, riverX, RIVER_W, BRIDGES,
} from './data.js?v=25';

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function mulberry(seed) { return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const bn = (n) => String(n).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[d]);
export const toBn = bn;
// Bangla case endings: রাজুর / হারুনের, রাজুকে
const VOW = /[\u09BE-\u09CC\u0985-\u0994]$/;
export const gen = (n) => (VOW.test(n) ? n + 'র' : n + 'ের');
export const acc = (n) => n + 'কে';
const homeAt = (n) => n + 'তে';
export function clockText(t) {
  const m = Math.floor(t % 1440), h = Math.floor(m / 60), mm = m % 60;
  const part = h < 4 ? 'রাত' : h < 6 ? 'ভোর' : h < 12 ? 'সকাল' : h < 15 ? 'দুপুর' : h < 17.5 ? 'বিকেল' : h < 19 ? 'সন্ধ্যা' : 'রাত';
  const h12 = ((h + 11) % 12) + 1;
  return `${part} ${bn(h12)}:${bn(String(mm).padStart(2, '0'))}`;
}

// Local (house frame) -> world. Heading convention: forward = (sin h, cos h)
export function homeFrame(home) {
  const c = Math.cos(home.rot), s = Math.sin(home.rot);
  const d = home.big ? 7 : 6;
  const W = (lx, lz, f = 0) => [home.x + lx * c + lz * s, home.z - lx * s + lz * c, home.rot + f];
  return {
    d, w: home.big ? 10 : 8,
    door: W(0, d / 2 + 2.2), inside: W(0, 0),
    stove: W(-3.6, d / 2 + 3.2, -Math.PI / 2), work: W(3.2, d / 2 + 4.5, Math.PI), wheel2: W(4.8, d / 2 + 3.2, Math.PI),
    mats: [W(-1.4, d / 2 + 6.2, Math.PI), W(1.4, d / 2 + 6.2, Math.PI), W(0, d / 2 + 4, 0), W(-2.6, d / 2 + 5, Math.PI / 2)],
    tulsi: W(2.2, d / 2 + 7, Math.PI), yard: W(0, d / 2 + 5),
    W,
  };
}

const sideOf = (x, z) => (x < riverX(z) ? 0 : 1);

class Graph {
  constructor() { this.pos = {}; this.adj = {}; }
  add(id, x, z) { this.pos[id] = [x, z]; this.adj[id] = this.adj[id] || []; }
  link(a, b) {
    const [ax, az] = this.pos[a], [bx, bz] = this.pos[b];
    const d = Math.hypot(ax - bx, az - bz);
    this.adj[a].push([b, d]); this.adj[b].push([a, d]);
  }
  nearest(x, z, side) {
    let best = null, bd = 1e9;
    for (const id in this.pos) {
      if (id.startsWith('d:')) continue;
      const [px, pz] = this.pos[id];
      if (side != null && sideOf(px, pz) !== side) continue;
      const d = (px - x) ** 2 + (pz - z) ** 2;
      if (d < bd) { bd = d; best = id; }
    }
    return best;
  }
  route(a, b) {
    if (a === b) return [a];
    const dist = { [a]: 0 }, prev = {}, open = new Set([a]), done = new Set();
    while (open.size) {
      let u = null, ud = 1e18;
      for (const n of open) if (dist[n] < ud) { ud = dist[n]; u = n; }
      open.delete(u); done.add(u);
      if (u === b) break;
      for (const [v, w] of this.adj[u]) {
        if (done.has(v)) continue;
        const nd = ud + w;
        if (dist[v] == null || nd < dist[v]) { dist[v] = nd; prev[v] = u; open.add(v); }
      }
    }
    if (dist[b] == null) return null;
    const out = [b];
    while (out[0] !== a) out.unshift(prev[out[0]]);
    return out;
  }
}

const LINES = {
  hitBike: ['উফ! দেখে চালান!', 'আরে আরে, বাইক থামান!', 'মেরে ফেলবেন নাকি!', 'চোখ কোথায় রাখেন ভাই!'],
  pushed: ['ধাক্কা দিলেন কেন!', 'আরে, এটা কী হলো!', 'কী বেয়াদব রে বাবা!', 'পুলিশ ডাকব কিন্তু!'],
  saw: ['পুলিশ! পুলিশ!', 'কেউ থানায় খবর দাও!', 'ইশ, লোকটা পড়ে গেল!'],
  upAgain: ['কোমরটা গেল রে...', 'যাক, হাড় ভাঙেনি।', 'উফ, ব্যথা পেলাম।', 'কী দিনকাল পড়ল!'],
  greetM: ['আসসালামু আলাইকুম', 'কেমন আছেন?', 'কই যান?', 'ভালো তো?'],
  greetR: ['ওয়ালাইকুম আসসালাম', 'আলহামদুলিল্লাহ, ভালো', 'এই তো, কাজে যাই', 'ভালো আছি'],
  greetH: ['নমস্কার', 'কেমন আছো?', 'ভালো আছি গো'],
  kid: ['চল খেলি!', 'আমার ঘুড়ি দেখ!', 'গোল!!', 'পাস দে!', 'ধর ধর!', 'আমি জিতব!', 'কাল পরীক্ষা'],
  tea: ['এক কাপ দুধ চা দেন', 'চিনি কম দিয়েন', 'আরেক কাপ', 'বিস্কুটও দেন', 'কাশেম ভাই, চা হলো?'],
  teaSell: ['এই নেন গরম চা', 'বসেন, বসেন', 'আজ ভিড় বেশি', 'পান খাবেন?'],
  adda: ['এবার ধান ভালো হয়েছে', 'চালের দাম আবার বাড়ল', 'নদীতে মাছ কমে গেছে', 'শীত পড়েছে জোরে', 'হাটে নতুন শিম এসেছে', 'ছেলেটা পড়ায় ভালো', 'সার পাওয়া যায় না', 'কাল বৃষ্টি হবে নাকি?', 'খেজুরের রস পেলে হতো', 'ঢাকায় সব দাম বেশি', 'মাঠের ধান কাটা শেষ হলো?', 'পুকুরে মাছ ছাড়তে হবে'],
  women: ['পিঠা বানাবো কাল', 'নকশিকাঁথা প্রায় শেষ', 'মেয়েটার পরীক্ষা সামনে', 'লাউ শাক রেঁধেছি', 'হাঁসগুলো ডিম দিচ্ছে', 'চাল ঝাড়তে হবে'],
  rain: ['বৃষ্টি নামল!', 'তাড়াতাড়ি চলো', 'ছাতা আনিনি'],
  sell: ['টাটকা সবজি!', 'চাল নেন, ভালো চাল', 'দাম কম রাখলাম', 'আর কী লাগবে?'],
  buy: ['চাল কত করে?', 'দুই কেজি দেন', 'একটু কম রাখেন', 'মাছ টাটকা তো?'],
  teach: ['সবাই পড়া শুরু করো', 'বলো তো, ৭ দুগুণে কত?', 'হাতের লেখা সুন্দর করো', 'বাংলা বই বের করো'],
  study: ['অ আ ক খ...', 'চৌদ্দ!', 'আপা, আমি পারি!', 'এক এককে এক...'],
  fish: ['মাছ ধরেছি!', 'আজ বড় একটা রুই!', 'জাল ফেলি...'],
  farm: ['ধান কাটি, আঁটি বাঁধি', 'উফ, রোদ উঠেছে', 'আর একটু'],
  wedding: ['মোবারক হো!', 'কী সুন্দর লাগছে!', 'বিরিয়ানির গন্ধ!', 'সুখে থাকো দুজন', 'বর এসেছে!'],
  romanceA: ['আজ খুব সুন্দর লাগছে', 'চলো নদীর পাড়ে হাঁটি', 'তোমার জন্য চুড়ি আনলাম'],
  romanceB: ['ধ্যাৎ!', 'কী যে বলো', 'আব্বা দেখে ফেলবে', 'আচ্ছা, বিকেলে'],
  sick: ['মাথাটা ব্যথা করছে', 'গা গরম লাগছে'],
  healer: ['এই পাচন তিনবেলা খাবেন', 'বিশ্রাম নেন', 'ভয় নাই, সেরে যাবেন'],
  lunch: ['ভাত এনেছি, খেয়ে নাও', 'আজ ডাল আর মাছ'],
};

export class Sim {
  constructor(seed = 7) {
    this.rand = mulberry(seed);
    this.t = 6 * 60 + 0; // game minutes since day 1 00:00
    this.startDow = 4; // বুধবার
    this.weather = { rain: 0, raining: false, next: 60 * (8 + this.rand() * 10), until: 0 };
    this.news = []; this.speech = []; this.events = []; this.wedding = null; this.courtship = { ...COURTSHIP, value: COURTSHIP.start, proposed: false, married: false };
    this.market = { rice: 60, fish: 6, pots: 0, money: 2500 };
    this.boat = { z: 52, dir: 1, x: riverX(52), y: 0, docked: true, passengers: 0 };
    this.listeners = [];
    this.lastAzan = -1;
    this.buildGraph();
    this.buildPeople();
    this.lastHour = Math.floor(this.hour());
    this.log(`স্নানঘাটা গ্রামে নতুন দিন শুরু, ${DAY_NAMES[this.dow()]}। ঘুম ভাঙছে সবার।`);
  }

  // ---------- time helpers ----------
  hour() { return (this.t % 1440) / 60; }
  day() { return Math.floor(this.t / 1440) + 1; }
  dow() { return (this.startDow + this.day() - 1) % 7; }
  isHat() { return HAT_DAYS.includes(this.dow()); }
  log(text, who = null) { this.news.push({ t: this.t, text, who }); if (this.news.length > 120) this.news.shift(); for (const f of this.listeners) f(text, who); }
  // the visitor knocked someone over (pushed them, or hit them with the bike)
  knock(v, how) {
    if (v.downT > 0 || v.hidden || v.boating) return false;
    v.downT = 4.5; v.downAt = 4.5;
    this.say(v, this.pick(how === 'bike' ? LINES.hitBike : LINES.pushed), 4);
    for (const o of this.v) if (o !== v && !o.hidden && Math.hypot(o.x - v.x, o.z - v.z) < 14 && !(o.downT > 0)) { this.say(o, this.pick(LINES.saw), 3); break; }
    this.log(how === 'bike' ? `${v.name}কে বাইক দিয়ে ধাক্কা দিলেন! তিনি পড়ে গেলেন।` : `${v.name}কে ধাক্কা দিয়ে ফেলে দিলেন!`, v.id);
    return true;
  }
  say(v, text, dur = 4) { this.speech.push({ id: v.id, text, until: this.t + dur }); }
  pick(arr) { return arr[Math.floor(this.rand() * arr.length)]; }

  // ---------- world graph ----------
  buildGraph() {
    const g = this.g = new Graph();
    for (const id in NODES) g.add(id, ...NODES[id]);
    for (const [a, b] of EDGES) g.link(a, b);
    const door = (id, x, z) => { g.add('d:' + id, x, z); g.link('d:' + id, g.nearest(x, z, sideOf(x, z))); };
    this.homes = {};
    for (const h of HOMES) {
      const f = homeFrame(h);
      this.homes[h.id] = { ...h, f, members: [], rice: 12, fish: 1, meals: 0, pots: 0, money: 400 };
      door(h.id, f.door[0], f.door[1]);
    }
    for (const id in PLACES) { const p = PLACES[id]; door(id, p.x, p.z); }
    this.plots = {};
    for (const p of PLOTS) {
      this.plots[p.id] = { ...p, cut: 0 };
      const dx = (p.x < 95 ? 1 : p.x < 112 ? -1 : p.x < 130 ? 1 : -1) * (p.w / 2 - 0.5);
      door(p.id, p.x + dx, p.z);
    }
    this.occ = new Map();
  }

  buildPeople() {
    this.v = VILLAGERS.map((d, i) => {
      const job = JOBS[d.job];
      const v = {
        ...d, i, faith: d.faith || 'muslim', jobDef: job,
        child: d.age < 14, elder: d.age >= 60,
        needs: { food: 70 + this.rand() * 20, energy: 75 + this.rand() * 20, social: 50 + this.rand() * 40, fun: 50 + this.rand() * 40, hygiene: 60 + this.rand() * 30 },
        x: 0, z: 0, h: 0, speed: 0, state: 'do', act: null, path: [], pi: 0, hidden: true,
        diary: [], rel: {}, relKind: {}, money: 0, sick: 0, greeted: {}, fedToday: -1, paidToday: -1, soldToday: -1,
        anim: 'sleep', moving: false, wake: d.job === 'imam' ? 4.9 : d.job === 'farmer' || d.job === 'fisher' ? 5.2 : d.age < 14 ? 6.6 : 5.9 + (i % 3) * 0.2,
        bed: d.age < 14 ? 20.8 : d.age >= 60 ? 21.2 : 21.8 + (i % 4) * 0.2,
        walk: d.age < 14 ? 1.75 : d.age >= 60 ? 1.25 : 1.55,
      };
      if (d.stick) v.walk = 1.1;
      return v;
    });
    this.byId = Object.fromEntries(this.v.map((v) => [v.id, v]));
    for (const v of this.v) {
      this.homes[v.home].members.push(v.id);
      for (const o of this.v) if (o !== v) v.rel[o.id] = (this.homes[o.home] === this.homes[v.home] ? 60 : 8) + Math.round((this.rand() - 0.5) * 16);
    }
    for (const [a, b, k] of FAMILY) { const [ka, kb] = k.split('-'); this.byId[a].rel[b] = 80; this.byId[b].rel[a] = 80; this.byId[a].relKind[b] = kb; this.byId[b].relKind[a] = ka; }
    for (const [a, b, n] of FRIENDS) { this.byId[a].rel[b] = n; this.byId[b].rel[a] = n; }
    // everyone starts asleep at home
    for (const v of this.v) {
      const f = this.homes[v.home].f;
      v.x = f.inside[0]; v.z = f.inside[1]; v.h = f.door[2];
      v.act = { type: 'sleep', label: ['ঘুমাচ্ছেন', 'ঘুমাচ্ছে'], until: this.t + 1, anim: 'sleep', hidden: true, place: 'home' };
      v.state = 'do'; v.hidden = true;
      v.needs.energy = 88 + this.rand() * 10;
    }
  }

  // ---------- locations ----------
  // Returns { node, spot, hidden, occ: [key, index] } for an activity place key
  spotFor(v, key) {
    const home = this.homes[v.home];
    const free = (k, list) => {
      const used = this.occ.get(k) || new Set();
      const ids = list.map((_, i) => i).filter((i) => !used.has(i));
      const i = ids.length ? ids[Math.floor(this.rand() * ids.length)] : Math.floor(this.rand() * list.length);
      return { spot: list[i], occ: [k, i] };
    };
    if (key === 'home') return { node: 'd:' + v.home, spot: home.f.inside, hidden: true };
    if (key.startsWith('yard')) {
      const f = home.f, kind = key.split('.')[1] || 'mat';
      if (f[kind] && kind !== 'mats') return { node: 'd:' + v.home, spot: f[kind] };
      return { node: 'd:' + v.home, ...free('yard:' + v.home, f.mats) };
    }
    if (key.startsWith('visit:')) {
      const hid = key.slice(6);
      return { node: 'd:' + hid, ...free('yard:' + hid, this.homes[hid].f.mats) };
    }
    if (key.startsWith('plot:')) {
      const p = this.plots[key.slice(5)], r = this.rand;
      return { node: 'd:' + p.id, spot: [p.x + (r() - 0.5) * (p.w - 3), p.z + (r() - 0.5) * (p.d - 4), r() * 6.28] };
    }
    if (key === 'boat') return this.noRiver ? { node: 'd:fishing', spot: PLACES.fishing.spots.fish[0] } : { node: 'd:fishing', spot: [riverX(52) - RIVER_W / 2 - 0.6, 52, -Math.PI / 2] };
    const [pid, sub0] = key.split('.');
    const P = PLACES[pid];
    if (pid === 'field') return { node: 'd:field', spot: [P.x + (this.rand() - 0.5) * (P.w - 4), P.z + (this.rand() - 0.5) * (P.d - 4), this.rand() * 6.28] };
    if (pid === 'mosque') return { node: 'd:mosque', spot: [P.x, P.z, 0], hidden: true };
    const sub = sub0 || (P.spots.sit ? 'sit' : 'buy');
    const list = P.spots[sub];
    if (!Array.isArray(list[0])) return { node: 'd:' + pid, spot: list };
    return { node: 'd:' + pid, ...free(pid + '.' + sub, list) };
  }
  placePos(v, key) {
    if (key === 'home' || key.startsWith('yard')) return [this.homes[v.home].x, this.homes[v.home].z];
    if (key.startsWith('visit:')) { const h = this.homes[key.slice(6)]; return [h.x, h.z]; }
    if (key.startsWith('plot:')) { const p = this.plots[key.slice(5)]; return [p.x, p.z]; }
    if (key === 'boat') return [PLACES.fishing.x, PLACES.fishing.z];
    const P = PLACES[key.split('.')[0]];
    return [P.x, P.z];
  }
  claim(v, occ) {
    this.release(v);
    if (!occ) return;
    if (!this.occ.has(occ[0])) this.occ.set(occ[0], new Set());
    this.occ.get(occ[0]).add(occ[1]);
    v.claim = occ;
  }
  release(v) { if (v.claim) { this.occ.get(v.claim[0])?.delete(v.claim[1]); v.claim = null; } }

  // Route from the villager's position to a spot through the path network
  planPath(v, node, spot) {
    if (this.nav) { const p = this.nav.path(v.x, v.z, spot[0], spot[1]); if (p) return p; }
    const g = this.g;
    const side = this.onBridge(v.x, v.z) ? null : sideOf(v.x, v.z);
    const start = g.nearest(v.x, v.z, side);
    const r = g.route(start, node) || [node];
    const pts = [];
    const sx = g.pos[start];
    if (Math.hypot(sx[0] - v.x, sx[1] - v.z) > 1) pts.push([...sx]);
    for (let i = 1; i < r.length; i++) pts.push([...g.pos[r[i]]]);
    pts.push([spot[0], spot[1]]);
    // shortcut: if the first path point is behind us relative to the second, skip it
    if (pts.length > 2) {
      const [a, b] = pts;
      const d1 = Math.hypot(a[0] - v.x, a[1] - v.z), d2 = Math.hypot(b[0] - v.x, b[1] - v.z), ab = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (d2 < ab && d1 < 12 && sideOf(b[0], b[1]) === sideOf(v.x, v.z) && !this.onBridge(b[0], b[1])) pts.shift();
    }
    // when start and target are the same node area, walk straight
    if (r.length <= 1 && Math.hypot(spot[0] - v.x, spot[1] - v.z) < 30) return [[spot[0], spot[1]]];
    return pts;
  }
  // walk on the user's model: move every yard, stove and mat spot of a home onto walkable ground
  useNav(F) {
    this.nav = F; this.noRiver = !F.hasWater;
    const snap = (p) => { const c = F.nearestWalkable(...F.cellOf(p[0], p[1]), 30); if (c) { const [x, z] = F.center(...c); p[0] = x; p[1] = z; } };
    for (const id in this.homes) { const f = this.homes[id].f; for (const k of ['door', 'stove', 'work', 'wheel2', 'tulsi', 'yard']) snap(f[k]); f.mats.forEach(snap); }
  }
  onBridge(x, z) { return BRIDGES.some((b) => Math.abs(z - b.z) < b.w && Math.abs(x - riverX(b.z)) < RIVER_W / 2 + 3); }

  // ---------- decision making (utility AI) ----------
  options(v) {
    const h = this.hour(), N = v.needs, dow = this.dow(), job = v.jobDef, home = this.homes[v.home];
    const rain = this.weather.raining ? 1 : 0;
    const out = [];
    const add = (o) => { o.score += (this.rand() - 0.5) * 8; out.push(o); };
    const night = h >= v.bed || h < v.wake;
    const adult = !v.child;
    const K = (a, c) => (v.child ? c : a);

    if (this.wedding && this.t >= this.wedding.from - 25 && this.t < this.wedding.to && !v.sick) {
      const role = v.id === this.courtship.a || v.id === this.courtship.b;
      add({ type: 'wedding', score: 400, place: 'banyan', label: [role ? 'নিজের বিয়েতে বসেছেন' : 'বিয়ের অনুষ্ঠানে এসেছেন', 'বিয়ের অনুষ্ঠানে এসেছে'], dest: 'বটতলায় বিয়েতে', anim: role ? 'sit' : 'cheer', dur: 30, social: true });
    }
    // sleep
    let sleepScore = night ? 120 + (100 - N.energy) * 0.6 : (100 - N.energy) * 0.9 - 45;
    if (v.sick) sleepScore = Math.max(sleepScore, 150);
    add({ type: 'sleep', score: sleepScore, place: 'home', label: v.sick ? ['অসুস্থ, শুয়ে আছেন', 'অসুস্থ, শুয়ে আছে'] : ['ঘুমাচ্ছেন', 'ঘুমাচ্ছে'], dest: 'বাড়িতে', anim: 'sleep', dur: night ? 60 : 40 });
    if (night && !v.sick) return out;

    // eat
    const meal = (h > 7 && h < 9.5) || (h > 12.8 && h < 14.5) || (h > 19.6 && h < 21.5);
    let eatS = (100 - N.food) * 1.3 + (meal && N.food < 85 ? 55 : 0) + (N.food < 30 ? 45 : 0);
    if (v.act && v.act.type === 'cook' && v.state === 'do' && N.food > 15) eatS -= 45;
    const atField = v.act && v.act.type === 'work' && job.place === 'plot';
    if (atField && this.lunchComing(v)) eatS -= 80;
    if (home.rice > 0.3 || home.meals > 0) add({ type: 'eat', score: eatS, place: 'home', label: ['খেতে বসেছেন', 'ভাত খাচ্ছে'], dest: 'বাড়িতে খেতে', anim: 'sit', dur: 25, hidden: true });
    else if (adult) add({ type: 'shop', score: eatS + 10, place: 'hat.buy', label: ['হাটে চাল কিনছেন', ''], dest: 'হাটে বাজার করতে', anim: 'buy', dur: 18 });

    // cooking
    if (v.cook && !v.child && home.meals < home.members.length && home.rice > 1 && (h > 6.3 && h < 8 || h > 11.8 && h < 13 || h > 18.3 && h < 20)) {
      add({ type: 'cook', score: 95 * (0.6 + v.diligent * 0.4), place: 'yard.stove', label: ['মাটির চুলায় রান্না করছেন', ''], dest: 'রান্না করতে', anim: 'cook', dur: 40 });
    }
    // deliver lunch to a family member working in the field
    const fieldWorker = this.lunchTarget(v);
    if (fieldWorker) add({ type: 'lunch', score: 125, place: 'plot:' + PLOT_OWNER[fieldWorker.id], to: fieldWorker.id, label: [`${acc(fieldWorker.name.split(' ')[0])} মাঠে ভাত দিচ্ছেন`, ''], dest: 'মাঠে ভাত নিয়ে', anim: 'give', dur: 22 });

    // shopping when food stock runs low
    if (adult && home.rice < 4 && (v.cook || v.job === 'homemaker') && h > 8 && h < 19.5 && home.money >= 150) add({ type: 'shop', score: 85 + (4 - home.rice) * 8, place: 'hat.buy', label: ['হাটে বাজার করছেন', ''], dest: 'হাটে বাজার করতে', anim: 'buy', dur: 20 });

    // work
    const working = job.days.includes(dow) && ((h >= job.from && h < job.to) || (job.from2 && h >= job.from2 && h < job.to2));
    if (working && !rain || (working && ['grocer', 'tailor', 'tea', 'teacher', 'student', 'healer', 'potter', 'homemaker'].includes(v.job))) {
      let place = job.place, label = ['কাজ করছেন', ''], dest = 'কাজে', anim = job.anim, score = 70 + v.diligent * 50;
      if (place === 'plot') { place = 'plot:' + PLOT_OWNER[v.id]; label = ['মাঠে আমন ধান কাটছেন', '']; dest = 'মাঠে'; }
      else if (v.job === 'fisher') { place = 'fishing.fish'; label = ['নদীতে মাছ ধরছেন', '']; dest = 'নদীর ঘাটে'; }
      else if (v.job === 'grocer') { label = ['হাটে মুদি দোকান চালাচ্ছেন', '']; dest = 'দোকানে'; }
      else if (v.job === 'tailor') { label = ['দোকানে সেলাই করছেন', '']; dest = 'দর্জি দোকানে'; }
      else if (v.job === 'tea') { label = ['চা বানাচ্ছেন', '']; dest = 'চায়ের দোকানে'; }
      else if (v.job === 'teacher') { label = ['স্কুলে পড়াচ্ছেন', '']; dest = 'স্কুলে'; }
      else if (v.job === 'student') { label = ['', 'স্কুলে ক্লাস করছে']; dest = 'স্কুলে'; score = 160; if (v.age >= 14) label = ['স্কুলে ক্লাস করছে', 'স্কুলে ক্লাস করছে']; }
      else if (v.job === 'boatman') { place = 'boat'; label = [this.noRiver ? 'ঘাটে নৌকা মেরামত করছেন' : 'খেয়া নৌকা বাইছেন', '']; dest = 'ঘাটে নৌকার কাছে'; if (this.noRiver) anim = 'chores'; }
      else if (v.job === 'potter') {
        place = this.isHat() && v.id === 'nitai' && h >= 10 && h < 16 ? 'hat.potter' : v.id === 'puja' ? 'yard.wheel2' : 'yard.work';
        label = place === 'hat.potter' ? ['হাটে হাঁড়ি-পাতিল বেচছেন', ''] : ['চাকায় মাটির হাঁড়ি বানাচ্ছেন', ''];
        anim = place === 'hat.potter' ? 'sell' : 'pot'; dest = place === 'hat.potter' ? 'হাটে' : 'উঠোনে';
      } else if (v.job === 'healer') { place = 'yard'; label = ['উঠোনে রোগী দেখছেন', '']; dest = 'বাড়িতে'; anim = 'sit'; }
      else if (v.job === 'homemaker') { place = 'yard'; label = [this.pick(['উঠোন ঝাড়ু দিচ্ছেন', 'ধান শুকাচ্ছেন', 'হাঁস-মুরগিকে খাবার দিচ্ছেন', 'নকশিকাঁথা সেলাই করছেন']), '']; dest = 'উঠোনে'; anim = 'chores'; score = 55 + v.diligent * 25; }
      if (rain && place.startsWith('plot')) score -= 80;
      add({ type: 'work', score, place, label, dest, anim, dur: 45 });
    }
    // after school the older boy helps his father in the field
    if (v.helps === 'farmer' && h > 14 && h < 16.5 && job.days && !rain) add({ type: 'work', score: 70, place: 'plot:' + PLOT_OWNER[v.id], label: ['বাবার সাথে ধান কাটছে', 'বাবার সাথে ধান কাটছে'], dest: 'মাঠে', anim: 'hoe', dur: 45 });

    // selling surplus
    if (adult && v.job === 'farmer' && home.rice > 30 && h > 15 && h < 19 && this.soldOk(v)) add({ type: 'sell', score: 95, place: 'hat.buy', label: ['হাটে ধান বেচছেন', ''], dest: 'হাটে ধান বেচতে', anim: 'buy', dur: 15 });
    if (adult && v.job === 'fisher' && home.fish > 3 && h > 10.5 && h < 19 && this.soldOk(v)) add({ type: 'sell', score: 100, place: 'hat.buy', label: ['হাটে মাছ বেচছেন', ''], dest: 'হাটে মাছ বেচতে', anim: 'buy', dur: 15 });

    // prayers
    if (v.faith === 'muslim') {
      for (const p of PRAYERS) {
        const pt = this.dow() === 6 && p.fri ? p.fri : p.t;
        const dt = (h - pt) * 60;
        if (dt > -22 && dt < 12) {
          const mosqueGoer = v.g === 'm' && (v.age >= 14 || this.dow() === 6) && v.devout >= 0.45;
          let s = v.job === 'imam' ? 300 : 70 + v.devout * 90 + (this.dow() === 6 && p.fri ? 60 : 0);
          if (v.child && this.dow() !== 6) s -= 60;
          if (mosqueGoer) add({ type: 'pray', score: s, place: 'mosque', prayer: p.name, label: [`মসজিদে ${this.dow() === 6 && p.fri ? 'জুম্মার' : gen(p.name)} নামাজ পড়ছেন`, 'মসজিদে নামাজ পড়ছে'], dest: 'মসজিদে', anim: 'pray', dur: 18 });
          else if (!v.child || v.age > 9) add({ type: 'pray', score: s - 25, place: 'home', prayer: p.name, label: [`ঘরে ${gen(p.name)} নামাজ পড়ছেন`, 'ঘরে নামাজ পড়ছে'], dest: 'বাড়িতে', anim: 'pray', dur: 12, hidden: true });
        }
      }
    } else if (v.id === 'kamala' && h > 17.0 && h < 17.8) {
      add({ type: 'pray', score: 150, place: 'yard.tulsi', label: ['তুলসীতলায় সন্ধ্যাপ্রদীপ জ্বালাচ্ছেন', ''], dest: 'উঠোনে', anim: 'pray', dur: 12 });
    }

    // hygiene: pond bath
    if (!rain && h > 6.5 && h < 17) add({ type: 'bathe', score: (100 - N.hygiene) * 1.35 + ((h > 7 && h < 10) || (h > 12 && h < 13.5) ? 18 : 0) - (this.isWinterCold(h) ? 10 : 0), place: 'pond.bathe', label: ['পুকুরে গোসল করছেন', 'পুকুরে গোসল করছে'], dest: 'পুকুরঘাটে', anim: 'bathe', dur: 15 });

    // social life
    const evening = h > 15.5 && h < 21.3;
    const socNeed = (100 - N.social) * (0.4 + v.social * 0.9);
    if (adult) {
      if (v.g === 'm' || v.elder) add({ type: 'social', score: socNeed + (evening ? 30 : 0) + (rain ? 15 : 0), place: 'tea', label: ['চায়ের দোকানে আড্ডা দিচ্ছেন', ''], dest: 'চায়ের দোকানে', anim: 'sit', dur: 35, social: true, tea: true });
      if (!rain && h < 18) add({ type: 'social', score: socNeed + (h > 14 ? 18 : 0) - 5, place: 'banyan', label: ['বটতলায় বসে গল্প করছেন', ''], dest: 'বটতলায়', anim: 'sit', dur: 35, social: true });
      // visit a friend's home yard
      const friend = this.bestFriend(v, (o) => o.home !== v.home && !o.child);
      if (friend && !rain && h < 19) add({ type: 'social', score: socNeed + (v.g === 'f' ? 22 : 0), place: 'visit:' + friend.home, label: [`${homeAt(this.homes[friend.home].name)} বেড়াতে গেছেন`, ''], dest: homeAt(this.homes[friend.home].name), anim: 'sit', dur: 35, social: true });
      if (!rain && h > 15 && h < 17.4) add({ type: 'leisure', score: (100 - N.fun) * 0.7 + 5, place: this.rand() < 0.5 ? 'riverbank' : 'fishing.sit', label: ['নদীর পাড়ে বসে হাওয়া খাচ্ছেন', ''], dest: 'নদীর পাড়ে', anim: 'sit', dur: 30 });
      if (this.isHat() && h > 10 && h < 18) add({ type: 'hat', score: (100 - N.fun) * 0.6 + 28, place: 'hat.buy', label: ['হাটে ঘুরে দেখছেন', ''], dest: 'হাটবারে হাটে', anim: 'buy', dur: 25, social: true });
    } else {
      if (!rain && h > 6.8 && h < 17.4) add({ type: 'play', score: (100 - N.fun) * 1.1 + (h > 14 ? 35 : 0), place: 'field', label: ['', 'মাঠে খেলছে'], dest: 'খেলার মাঠে', anim: 'play', dur: 30, social: true });
      if (h > 18.8 && h < 20.6) add({ type: 'study', score: 85, place: 'yard.mat', label: ['', 'হারিকেনের আলোয় পড়ছে'], dest: 'বাড়িতে', anim: 'study', dur: 40 });
    }
    // romance pull
    const c = this.courtship;
    if (!c.married && !c.proposed && (v.id === c.a) && ((h > 17.35 && h < 18.4) || (h > 11.6 && h < 12.1)) && !rain) {
      add({ type: 'social', score: 120, place: 'hat.buy', label: ['হাটে লিপির দর্জি দোকানের সামনে ঘুরঘুর করছেন', ''], dest: 'হাটে', anim: 'idle', dur: 25, social: true, romance: true });
    }
    // healer goes to sick people
    if (v.job === 'healer') {
      const s = this.v.find((o) => o.sick && !o.healed);
      if (s && h > 7 && h < 20) add({ type: 'heal', score: 140, place: 'visit:' + s.home, to: s.id, label: [`${acc(s.name)} দেখতে গেছেন`, ''], dest: homeAt(this.homes[s.home].name), anim: 'give', dur: 20 });
    }
    // idle at home yard
    add({ type: 'idle', score: 22, place: adult ? 'yard' : 'yard.mat', label: [this.pick(['উঠোনে বসে আছেন', 'বাড়িতে বিশ্রাম নিচ্ছেন']), 'উঠোনে খেলছে'], dest: 'বাড়িতে', anim: 'sit', dur: 25 });
    return out;
  }
  isWinterCold(h) { return h < 8.5 || h > 16.5; }
  soldOk(v) { return v.soldToday !== this.day(); }
  lunchComing(v) { return this.v.some((o) => o.lunchFor === v.id); }
  lunchTarget(v) {
    if (v.child || !(v.job === 'homemaker')) return null;
    const h = this.hour();
    if (h < 12.4 || h > 14.2) return null;
    for (const id of this.homes[v.home].members) {
      const o = this.byId[id];
      if (o !== v && o.job === 'farmer' && o.act && o.act.type === 'work' && o.fedToday !== this.day() && !this.v.some((x) => x !== v && x.lunchFor === o.id)) return o;
    }
    return null;
  }
  bestFriend(v, filter) {
    let best = null, bs = 25;
    for (const id in v.rel) { const o = this.byId[id]; if (!filter(o)) continue; const s = v.rel[id] + this.rand() * 20; if (s > bs) { bs = s; best = o; } }
    return best;
  }

  decide(v, force = false) {
    const opts = this.options(v).filter((o) => o.place);
    for (const o of opts) {
      const p = this.placePos(v, o.place), d = Math.hypot(p[0] - v.x, p[1] - v.z);
      o.dist = d;
      if (!['sleep', 'wedding', 'pray', 'lunch', 'heal'].includes(o.type) && !(o.type === 'work' && o.score > 150)) o.score -= d * 0.1;
      o.dur *= 1 + d / 160;
    }
    opts.sort((a, b) => b.score - a.score);
    let best = opts[0];
    if (!best) return;
    if (!force && v.act && v.act.type === best.type && v.act.place === best.place && v.state === 'do') { v.act.until = this.t + best.dur; return; }
    if (!force && v.act && this.t < v.act.until) {
      const cur = opts.find((o) => o.type === v.act.type && o.place === v.act.place);
      if (cur && best.score < cur.score + 20) return;
    }
    this.start(v, best);
  }

  start(v, o) {
    const loc = this.spotFor(v, o.place);
    this.claim(v, loc.occ);
    v.act = { ...o, spot: loc.spot, hidden: o.hidden || loc.hidden, until: this.t + o.dur + 999 };
    if (o.type === 'lunch') v.lunchFor = o.to; else v.lunchFor = null;
    const d = Math.hypot(loc.spot[0] - v.x, loc.spot[1] - v.z);
    if (d < 0.6) { this.arrive(v); return; }
    v.path = this.planPath(v, loc.node, loc.spot);
    v.pi = 0; v.state = 'walk'; v.hidden = false;
    if (v.boating) { v.boating = false; this.boat.docked = true; }
    this.diary(v, `${o.dest} যাচ্ছ${v.child ? 'ে' : 'েন'}`);
  }

  arrive(v) {
    const a = v.act;
    v.state = 'do';
    v.x = a.spot[0]; v.z = a.spot[1]; v.h = a.spot[2] ?? v.h;
    v.hidden = !!a.hidden;
    a.until = this.t + a.dur * (0.75 + this.rand() * 0.5);
    a.started = this.t;
    const lbl = this.label(v);
    this.diary(v, lbl);
    // notable news
    const first = (k) => { const key = `${k}:${this.day()}`; if (this[key]) return false; this[key] = true; return true; };
    if (a.type === 'work' && v.job === 'teacher' && first('school')) this.log(`স্কুলে ক্লাস শুরু হলো। ${v.name} পড়াচ্ছেন।`, v.id);
    if (a.type === 'work' && v.job === 'grocer' && first('shop')) this.log(`${v.name} হাটে মুদি দোকান খুললেন।`, v.id);
    if (a.type === 'work' && v.job === 'tea' && first('tea')) this.log(`কাশেম চাচার চায়ের দোকানে চুলা জ্বলল। প্রথম কাপ চা তৈরি।`, v.id);
    if (a.type === 'work' && v.job === 'farmer') { if (first('farm' + v.id)) this.log(`${v.name} মাঠে ধান কাটতে নামলেন।`, v.id); }
    if (a.type === 'work' && v.job === 'boatman' && !this.noRiver) { v.boating = true; this.boat.docked = false; if (first('boat')) this.log(`মনু মাঝি খেয়া নৌকা ছাড়লেন। নদী পারাপার শুরু।`, v.id); }
    if (a.type === 'lunch') {
      const o = this.byId[a.to];
      if (o && o.act && o.act.type === 'work') { o.needs.food = clamp(o.needs.food + 55, 0, 100); o.fedToday = this.day(); this.say(v, this.pick(LINES.lunch), 5); this.say(o, 'আহ, খিদে লেগেছিল', 5); this.log(`${v.name} মাঠে গিয়ে ${acc(o.name)} দুপুরের ভাত খাওয়ালেন।`, v.id); this.diary(o, 'মাঠেই দুপুরের ভাত খেলেন'); }
      v.lunchFor = null;
    }
    if (a.type === 'heal') {
      const o = this.byId[a.to];
      if (o && o.sick) { o.healed = true; o.sickUntil = this.t + 60 * (4 + this.rand() * 4); this.say(v, this.pick(LINES.healer), 5); this.homes[o.home].money -= 100; this.homes[v.home].money += 100; this.log(`কবিরাজ বাদল ${acc(o.name)} দেখে পাচন দিলেন। শিগগির সেরে উঠবেন।`, v.id); }
    }
    if (a.type === 'shop') this.doShop(v);
    if (a.type === 'sell') this.doSell(v);
    if (a.type === 'pray' && a.place === 'mosque' && v.job === 'imam') this.azan(a.prayer);
    if (a.type === 'wedding' && (v.id === this.courtship.a || v.id === this.courtship.b) && !this.wedding.started) { this.wedding.started = true; this.log('বটতলায় শফিক আর লিপির বিয়ের অনুষ্ঠান শুরু! গ্রামের সবাই এসেছে।'); }
  }

  azan(name) {
    const key = `${this.day()}:${name}`;
    if (this.lastAzan === key) return;
    this.lastAzan = key;
    this.log(`মসজিদ থেকে ${this.dow() === 6 && name === 'যোহর' ? 'জুম্মার' : gen(name)} আজান ভেসে এলো।`, 'yusuf');
    this.say(this.byId.yusuf, 'আল্লাহু আকবার...', 6);
    for (const v of this.v) if (v.state === 'do' && !v.sick && !(v.act && v.act.type === 'sleep')) v.act.until = Math.min(v.act.until, this.t + 1 + this.rand() * 5);
  }

  doShop(v) {
    const home = this.homes[v.home], grocer = this.byId.harun;
    const open = grocer.act && grocer.act.type === 'work' && grocer.state === 'do';
    if (!open) { this.say(v, 'দোকান বন্ধ!', 4); this.diary(v, 'দোকান বন্ধ পেয়ে ফিরলেন'); return; }
    const kg = Math.min(6, this.market.rice, Math.floor(home.money / 62));
    if (kg <= 0) { this.say(v, 'টাকা কম, বাকিতে দেবেন?', 4); this.say(grocer, 'আচ্ছা, লিখে রাখলাম', 4); home.rice += 3; return; }
    home.rice += kg; home.money -= kg * 62; this.homes[grocer.home].money += kg * 62; this.market.rice -= kg;
    let txt = `${toBn(kg)} কেজি চাল`;
    if (this.market.fish > 0 && home.money > 150) { home.fish += 1; home.money -= 140; this.homes[grocer.home].money += 140; this.market.fish -= 1; txt += ' আর একটা মাছ'; }
    this.say(v, this.pick(LINES.buy), 4); this.say(grocer, this.pick(LINES.sell), 4);
    this.diary(v, `হাট থেকে ${txt} কিনলেন`);
    this.log(`${v.name} হারুনের দোকান থেকে ${txt} কিনলেন।`, v.id);
  }
  doSell(v) {
    const home = this.homes[v.home], grocer = this.byId.harun, gh = this.homes[grocer.home];
    const open = grocer.act && grocer.act.type === 'work' && grocer.state === 'do';
    v.soldToday = this.day();
    if (!open) { this.diary(v, 'দোকান বন্ধ, বেচা হলো না'); return; }
    if (v.job === 'farmer') {
      const kg = Math.min(20, Math.floor(home.rice - 15), Math.floor(gh.money / 45));
      if (kg > 0) { home.rice -= kg; home.money += kg * 45; gh.money -= kg * 45; this.market.rice += kg; this.log(`${v.name} হাটে ${toBn(kg)} কেজি নতুন চাল বেচে ${toBn(kg * 45)} টাকা পেলেন।`, v.id); this.say(v, 'নতুন চাল, একদম ঝরঝরে', 4); }
    } else {
      const n = Math.min(home.fish - 2, Math.floor(gh.money / 100));
      if (n > 0) { home.fish -= n; home.money += n * 100; gh.money -= n * 100; this.market.fish += n; this.log(`${v.name} হাটে ${toBn(n)}টা মাছ বেচলেন।`, v.id); this.say(v, 'টাটকা নদীর মাছ!', 4); }
    }
  }

  label(v) { const a = v.act; if (!a) return ''; const l = v.child ? (a.label[1] || a.label[0]) : (a.label[0] || a.label[1]); return l; }
  status(v) {
    if (!v.act) return '';
    if (v.state === 'walk') return `${v.act.dest} যাচ্ছ${v.child ? 'ে' : 'েন'}`;
    return this.label(v);
  }
  diary(v, text) { v.diary.push({ t: this.t, text }); if (v.diary.length > 14) v.diary.shift(); }

  // ---------- per-minute effects while doing an activity ----------
  applyEffects(v, dm) {
    const N = v.needs, a = v.act;
    const asleep = a && a.type === 'sleep' && v.state === 'do';
    N.food -= dm * (asleep ? 2.2 : v.child ? 6.5 : 6) / 60;
    N.energy -= dm * (asleep ? -15 : (v.sick ? 7 : 3.9) + (a && a.type === 'work' && ['farmer', 'fisher', 'boatman', 'potter'].includes(v.job) ? 1.4 : 0) + (a && a.type === 'play' ? 2.5 : 0)) / 60;
    N.social -= dm * (asleep ? 0.5 : 2.5 + v.social * 3) / 60;
    N.fun -= dm * (asleep ? 0.3 : v.child ? 7 : 2.2) / 60;
    N.hygiene -= dm * (asleep ? 0.5 : a && a.type === 'work' && ['farmer', 'potter', 'fisher'].includes(v.job) ? 4 : 2.2) / 60;
    if (v.state !== 'do' || !a) { this.clampNeeds(v); return; }
    const home = this.homes[v.home];
    switch (a.type) {
      case 'eat': {
        if (!a.ate) { a.ate = true; if (home.meals > 0) home.meals--; else home.rice = Math.max(0, home.rice - 0.4); const fish = home.fish > 0 && this.rand() < 0.5; if (fish) home.fish--; N.food = clamp(N.food + (fish ? 65 : 55), 0, 100); if (fish) N.fun += 6; this.diary(v, fish ? 'মাছ দিয়ে ভাত খেলেন' : 'ডাল-ভাত খেলেন'); }
        break;
      }
      case 'cook': { a.cooked = (a.cooked || 0) + dm; if (a.cooked >= 10 && home.rice > 0.4 && home.meals < home.members.length + 1) { a.cooked = 0; home.meals++; home.rice -= 0.4; } break; }
      case 'work': {
        N.fun -= dm * 1 / 60;
        if (v.job === 'farmer' || a.place.startsWith('plot')) { home.rice += dm * 2.2 / 60; const p = this.plots[a.place.slice(5)]; if (p) p.cut = Math.min(1, p.cut + dm / (60 * 40)); if (this.rand() < dm / 25) v.h += (this.rand() - 0.5) * 2; }
        if (v.job === 'fisher' && this.rand() < dm / 38) { home.fish += 1; this.say(v, this.pick(LINES.fish), 4); if (this.rand() < 0.12) this.log(`${v.name} নদীতে একটা বড় রুই মাছ ধরলেন!`, v.id); }
        if (v.job === 'tailor') home.money += dm * 30 / 60;
        if (v.job === 'potter') { if (a.place === 'hat.potter') { if (home.pots > 0 && this.rand() < dm / 30) { home.pots--; home.money += 80; this.diary(v, 'একটা হাঁড়ি বেচলেন'); } } else home.pots += dm * 0.7 / 60; }
        if (v.job === 'boatman') { /* boat moves in updateBoat */ }
        if (v.job === 'student' || v.job === 'teacher') { N.fun -= dm * 1.5 / 60; N.social += dm * 3 / 60; }
        if (v.job === 'homemaker') { N.fun += dm * 3 / 60; N.social += dm * 4 / 60; }
        N.fun += dm * 1.5 / 60;
        break;
      }
      case 'pray': N.fun += dm * 6 / 60; N.social += dm * 10 / 60; break;
      case 'bathe': N.hygiene = clamp(N.hygiene + dm * 6, 0, 100); break;
      case 'wedding': N.food = clamp(N.food + dm * 1.2, 0, 100); N.social += dm * 32 / 60; N.fun += dm * 20 / 60; break;
      case 'social': case 'hat': N.social += dm * 32 / 60; N.fun += dm * 16 / 60; break;
      case 'leisure': N.fun += dm * 18 / 60; N.social += dm * 2 / 60; break;
      case 'play': N.fun += dm * 28 / 60; N.social += dm * 12 / 60; N.hygiene -= dm * 3 / 60; break;
      case 'study': N.fun -= dm * 2 / 60; break;
      case 'idle': N.fun += dm * 8 / 60; N.social += dm * 8 / 60; N.energy += dm * 2 / 60; break;
      case 'cook': case 'eat': break;
    }
    this.clampNeeds(v);
  }
  clampNeeds(v) { for (const k in v.needs) v.needs[k] = clamp(v.needs[k], 0, 100); }

  // ---------- conversations ----------
  conversations() {
    const groups = {};
    for (const v of this.v) {
      if (v.state !== 'do' || v.hidden || !v.act) continue;
      if (!(v.act.social || ['work', 'shop', 'sell', 'lunch', 'heal', 'bathe'].includes(v.act.type))) continue;
      const key = v.act.place.startsWith('plot') ? 'plot' : v.act.place.split('.')[0];
      (groups[key] = groups[key] || []).push(v);
    }
    for (const key in groups) {
      const g = groups[key];
      if (g.length < 2) continue;
      if (this.rand() > 0.55) continue;
      const c = this.courtship;
      const ca = g.find((x) => x.id === c.a), cb = g.find((x) => x.id === c.b);
      if (ca && cb && !c.married && this.rand() < 0.6) { this.chat(ca, cb, key, true); continue; }
      const a = this.pick(g); let b = this.pick(g); if (a === b) b = g[(g.indexOf(a) + 1) % g.length];
      this.chat(a, b, key);
    }
  }
  chat(a, b, place, near = false) {
    if (!near && Math.hypot(a.x - b.x, a.z - b.z) > 14) return;
    const c = this.courtship;
    const pair = (a.id === c.a && b.id === c.b) || (a.id === c.b && b.id === c.a);
    let l1, l2;
    if (pair && !c.married) {
      const sh = a.id === c.a ? a : b, li = sh === a ? b : a;
      this.say(sh, this.pick(LINES.romanceA), 4); this.say(li, this.pick(LINES.romanceB), 4);
      c.value = clamp(c.value + 4 + this.rand() * 5, 0, 100);
      sh.rel[li.id] = clamp(sh.rel[li.id] + 3, -100, 100); li.rel[sh.id] = clamp(li.rel[sh.id] + 3, -100, 100);
      this.diary(sh, 'লিপির সাথে কথা হলো'); this.diary(li, 'শফিকের সাথে কথা হলো');
      if (c.value >= 90 && !c.proposed) this.propose();
      return;
    }
    if (place === 'wedding' || (this.wedding && this.wedding.started && place === 'banyan')) { l1 = this.pick(LINES.wedding); l2 = this.pick(LINES.wedding); }
    else if (a.child && b.child) { l1 = this.pick(LINES.kid); l2 = this.pick(LINES.kid); }
    else if (place === 'school') { const t = a.job === 'teacher' ? a : b.job === 'teacher' ? b : null; if (t) { const s = t === a ? b : a; this.say(t, this.pick(LINES.teach), 4); this.say(s, this.pick(LINES.study), 4); return; } l1 = this.pick(LINES.study); l2 = this.pick(LINES.kid); }
    else if (place === 'tea') { const s = a.job === 'tea' ? a : b.job === 'tea' ? b : null; if (s) { const c2 = s === a ? b : a; this.say(c2, this.pick(LINES.tea), 4); this.say(s, this.pick(LINES.teaSell), 4); if (this.homes[c2.home].money > 10) { this.homes[c2.home].money -= 10; this.homes[s.home].money += 10; } return; } l1 = this.pick(LINES.adda); l2 = this.pick(LINES.adda); }
    else if (this.weather.raining && this.rand() < 0.5) { l1 = this.pick(LINES.rain); l2 = this.pick(LINES.rain); }
    else if (a.g === 'f' && b.g === 'f' && this.rand() < 0.6) { l1 = this.pick(LINES.women); l2 = this.pick(LINES.women); }
    else { l1 = this.pick(LINES.adda); l2 = this.pick(LINES.adda); }
    this.say(a, l1, 4); this.say(b, l2, 4);
    // relationship change
    const compat = 1 - Math.abs(a.social - b.social) * 0.6 + (a.relKind[b.id] ? 0.3 : 0);
    let d = (1 + this.rand() * 2.5) * compat;
    const before = a.rel[b.id];
    if (before < 15 && this.rand() < 0.03 && !a.relKind[b.id]) {
      d = -6;
      if (a.child && b.child) { this.log(`${a.name} আর ${gen(b.name)} মধ্যে খেলা নিয়ে ঝগড়া হলো, পরে আবার ভাব।`, a.id); this.say(a, 'আমি আর খেলব না!', 4); this.say(b, 'যা, তোর সাথে আড়ি!', 4); }
      else if (!a.child && !b.child) { this.log(`${a.name} আর ${gen(b.name)} মধ্যে ${this.pick(['জমির আল নিয়ে', 'পাওনা টাকা নিয়ে', 'হাঁস-মুরগি নিয়ে', 'কথায় কথায়'])} একটু কথা কাটাকাটি হলো।`, a.id); this.say(a, 'এটা কেমন কথা!', 4); this.say(b, 'আপনিই তো শুরু করলেন!', 4); }
      else d = 1;
    }
    a.rel[b.id] = clamp(a.rel[b.id] + d, -100, 100); b.rel[a.id] = clamp(b.rel[a.id] + d, -100, 100);
    a.needs.social = clamp(a.needs.social + 4, 0, 100); b.needs.social = clamp(b.needs.social + 4, 0, 100);
    if (before < 50 && a.rel[b.id] >= 50 && !a.relKind[b.id]) this.log(`${a.name} আর ${b.name} এখন ভালো বন্ধু।`, a.id);
  }
  propose() {
    const c = this.courtship;
    c.proposed = true;
    const dayStart = (this.day()) * 1440; // next day 00:00
    this.wedding = { from: dayStart + 10.4 * 60, to: dayStart + 12.1 * 60, started: false };
    this.log('শফিক লিপিকে বিয়ের প্রস্তাব দিল! মনু মাঝি আর আকবর আলী রাজি। কাল সকালে বটতলায় বিয়ে, দুপুরে খাওয়াদাওয়া।', 'shafiq');
    this.say(this.byId.shafiq, 'লিপি, আমাকে বিয়ে করবে?', 6); this.say(this.byId.lipi, 'হুঁ...', 6);
  }
  finishWedding() {
    const c = this.courtship;
    c.married = true; this.marriedAt = this.t;
    const li = this.byId[c.b], sh = this.byId[c.a];
    const oldHome = this.homes[li.home];
    oldHome.members = oldHome.members.filter((id) => id !== li.id);
    li.home = sh.home; this.homes[sh.home].members.push(li.id);
    li.relKind[sh.id] = 'স্বামী'; sh.relKind[li.id] = 'স্ত্রী';
    li.rel[sh.id] = 95; sh.rel[li.id] = 95;
    this.byId.akbar.cook = true;
    this.log('শফিক আর লিপির বিয়ে হয়ে গেল। লিপি এখন মনু মাঝির বাড়িতে থাকবে।', 'lipi');
    this.wedding = null;
  }

  // ---------- weather, sickness, boat ----------
  updateWeather(dm) {
    const w = this.weather;
    if (!w.raining && this.t > w.next) {
      w.raining = true; w.until = this.t + 30 + this.rand() * 80;
      this.log('আকাশ কালো করে শীতের বৃষ্টি নামল। মাঠ থেকে সবাই ছাউনির দিকে ছুটছে।');
      for (const v of this.v) if (v.state === 'do' && v.act && !v.act.hidden && ['work', 'play', 'bathe', 'leisure', 'social'].includes(v.act.type)) v.act.until = Math.min(v.act.until, this.t + 2);
    } else if (w.raining && this.t > w.until) {
      w.raining = false; w.next = this.t + 60 * (10 + this.rand() * 26);
      this.log('বৃষ্টি থামল। মাটির সোঁদা গন্ধ।');
    }
    w.rain += ((w.raining ? 1 : 0) - w.rain) * Math.min(1, dm * 0.15);
  }
  updateSickness() {
    for (const v of this.v) {
      if (!v.sick && this.rand() < (v.needs.hygiene < 25 ? 0.03 : 0.004) * (v.elder ? 2 : 1) / 24) {
        v.sick = true; v.healed = false; v.sickUntil = this.t + 60 * 30;
        this.log(`${gen(v.name)} জ্বর এসেছে। বাড়িতে শুয়ে আছেন।`, v.id);
        this.say(v, this.pick(LINES.sick), 4);
        if (v.act) v.act.until = this.t;
      } else if (v.sick && this.t > v.sickUntil) {
        v.sick = false; v.healed = false;
        this.log(`${v.name} সেরে উঠেছেন।`, v.id);
      }
    }
  }
  updateBoat(dm, move) {
    const b = this.boat, m = this.byId.monu;
    if (m.boating && m.state === 'do') {
      if (b.wait > 0) b.wait -= dm;
      else {
        b.z += b.dir * move * 1.2;
        if (b.z > 120) { b.z = 120; b.dir = -1; b.wait = 3; }
        if (b.z < -125) { b.z = -125; b.dir = 1; b.wait = 3; }
        for (const gz of [52, 0.5, -90]) if (Math.abs(b.z - gz) < move * 1.2 && !b.justStopped) { b.wait = 2 + this.rand() * 3; b.justStopped = 1; const n = Math.floor(this.rand() * 4); this.homes[m.home].money += n * 10; b.passengers = n; }
        if (b.wait <= 0) b.justStopped = 0;
      }
      b.x = riverX(b.z) + Math.sin(b.z * 0.08) * 2.5;
      m.x = b.x; m.z = b.z; m.h = b.dir > 0 ? 0 : Math.PI;
      b.h = m.h;
    } else {
      // drift back to the ghat
      b.z += (52 - b.z) * Math.min(1, move * 0.05); b.x = riverX(b.z) - RIVER_W / 2 + 2; b.h = 0; b.passengers = 0;
    }
  }

  // ---------- main update ----------
  // dm: game minutes elapsed. move: walking scale (real seconds * speed factor)
  update(dm, move) {
    const prevDay = this.day();
    this.t += dm;
    if (this.day() !== prevDay) {
      this.log(`নতুন দিন: ${DAY_NAMES[this.dow()]}${this.isHat() ? ', আজ হাটবার' : ''}।`);
      for (const h in this.homes) this.homes[h].meals = Math.min(this.homes[h].meals, 1);
    }
    const hourNow = Math.floor(this.hour());
    if (hourNow !== this.lastHour) {
      this.lastHour = hourNow;
      this.updateSickness();
      if (hourNow === 10 && this.isHat()) this.log('আজ হাটবার! দূর গ্রাম থেকেও লোক এসেছে, হাট জমজমাট।');
      if (hourNow === 13 && this.byId.nasrin.jobDef.days.includes(this.dow())) this.log('স্কুল ছুটি হলো। বাচ্চারা হইচই করে বাড়ি ফিরছে।');
      if (hourNow === 18) this.log('সন্ধ্যা নামল। ঘরে ঘরে হারিকেন জ্বলছে।');
      if (hourNow === 22) this.log('গ্রাম ঘুমিয়ে পড়েছে। শুধু ঝিঁঝিঁ পোকার ডাক।');
      // teacher & imam pay
      if (hourNow === 14) { const n = this.byId.nasrin; if (n.jobDef.days.includes(this.dow()) && n.paidToday !== this.day()) { n.paidToday = this.day(); this.homes[n.home].money += 350; } }
      if (hourNow === 20) this.homes[this.byId.yusuf.home].money += 250;
    }
    if (this.wedding && this.t >= this.wedding.to) this.finishWedding();
    this.updateWeather(dm);
    this.updateBoat(dm, move);

    for (const v of this.v) {
      this.applyEffects(v, dm);
      // knocked down by the visitor: on the ground for a few seconds, then up again
      if (v.downT > 0) { v.downT -= move; v.moving = false; if (v.downT <= 0) { v.downT = 0; this.say(v, this.pick(LINES.upAgain), 3); } continue; }
      if (v.state === 'walk') this.walk(v, move * (this.weather.raining ? 1.3 : 1) * (v.act.type === 'play' ? 1.3 : 1));
      else if (this.t >= v.act.until) this.decide(v, false);
      else if ((v.lastCheck ?? -99) + 10 < this.t) { v.lastCheck = this.t; this.decide(v, false); }
      if (v.state === 'do' && v.act && v.act.type === 'play' && !v.hidden) this.playMove(v, move);
    }
    this.separate();
    this.greetings();
    this.convT = (this.convT || 0) + dm;
    if (this.convT > 2.5) { this.convT = 0; this.conversations(); }
    this.speech = this.speech.filter((s) => s.until > this.t);
  }

  walk(v, move) {
    let dist = v.walk * move;
    while (dist > 0 && v.pi < v.path.length) {
      const [tx, tz] = v.path[v.pi];
      const dx = tx - v.x, dz = tz - v.z, d = Math.hypot(dx, dz);
      if (d <= dist) { v.x = tx; v.z = tz; dist -= d; v.pi++; if (d > 0.05) v.h = Math.atan2(dx, dz); }
      else { v.x += (dx / d) * dist; v.z += (dz / d) * dist; const th = Math.atan2(dx, dz); let dh = th - v.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); v.h += dh * Math.min(1, 0.25 + move * 3); dist = 0; }
    }
    v.moving = true;
    if (v.pi >= v.path.length) { v.moving = false; this.arrive(v); }
  }
  playMove(v, move) {
    const P = PLACES.field;
    if (!v.playT || v.playT.d < 0.5) {
      let x = P.x + (this.rand() - 0.5) * (P.w - 4), z = P.z + (this.rand() - 0.5) * (P.d - 4);
      if (this.nav) { const c = this.nav.nearestWalkable(...this.nav.cellOf(x, z), 20); if (c) [x, z] = this.nav.center(...c); }
      v.playT = { x, z, d: 9 };
    }
    const dx = v.playT.x - v.x, dz = v.playT.z - v.z, d = Math.hypot(dx, dz);
    v.playT.d = d;
    const step = Math.min(d, 2.4 * move);
    if (d > 0.01) { v.x += dx / d * step; v.z += dz / d * step; v.h = Math.atan2(dx, dz); }
    v.moving = d > 0.3;
  }
  separate() {
    const vs = this.v;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i]; if (a.hidden || a.boating) continue;
      for (let j = i + 1; j < vs.length; j++) {
        const b = vs[j]; if (b.hidden || b.boating) continue;
        const dx = b.x - a.x, dz = b.z - a.z, d2 = dx * dx + dz * dz;
        if (d2 < 0.36 && d2 > 1e-6 && (a.state === 'walk' || b.state === 'walk' || a.act?.type === 'play')) {
          const d = Math.sqrt(d2), p = (0.6 - d) * 0.5;
          const ax = (dx / d) * p, az = (dz / d) * p;
          if (a.state === 'walk' || a.act?.type === 'play') { a.x -= ax; a.z -= az; }
          if (b.state === 'walk' || b.act?.type === 'play') { b.x += ax; b.z += az; }
        }
      }
    }
  }
  greetings() {
    const vs = this.v;
    for (let i = 0; i < vs.length; i++) {
      const a = vs[i]; if (a.state !== 'walk' || a.hidden) continue;
      for (const b of vs) {
        if (b === a || b.hidden || b.child && a.child) continue;
        if (Math.abs(b.x - a.x) > 3 || Math.abs(b.z - a.z) > 3) continue;
        if ((a.greeted[b.id] || -999) > this.t - 90) continue;
        a.greeted[b.id] = b.greeted[a.id] = this.t;
        if (a.rel[b.id] < 0) continue;
        const hindu = a.faith === 'hindu' || b.faith === 'hindu';
        this.say(a, this.pick(hindu ? LINES.greetH : LINES.greetM), 3);
        this.say(b, this.pick(hindu ? LINES.greetH : LINES.greetR), 3);
        a.rel[b.id] = clamp(a.rel[b.id] + 0.5, -100, 100); b.rel[a.id] = clamp(b.rel[a.id] + 0.5, -100, 100);
      }
    }
  }
}
