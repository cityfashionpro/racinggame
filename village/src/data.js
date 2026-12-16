// স্নানঘাটা: গ্রামের নকশা আর গ্রামবাসীদের তথ্য। সব নাম আর জায়গা কাল্পনিক।
// Coordinates in metres: x east, z south. The river runs north-south east of the village.

export const MAP = 170; // half size of the playable square
export const WATER_Y = -0.55;

// River centre line and width
export const riverX = (z) => 55 + 9 * Math.sin(z * 0.035) + 3 * Math.sin(z * 0.011 + 1);
export const RIVER_W = 17;

export const POND = { x: -92, z: 52, r: 15 };

// Bridges (deck height above water, span across the river at a fixed z)
export const BRIDGES = [
  { z: 0, w: 3.4, deck: 1.6, kind: 'wood' },
  { z: -90, w: 2.0, deck: 1.1, kind: 'bamboo' },
];

// Path network backbone: nodes and edges (dirt roads and field ridges)
export const NODES = {
  w0: [-165, 0], w1: [-125, 0], w2: [-92, 0], w3: [-60, 0], w4: [-25, 0], w5: [5, 0], w6: [28, 0],
  b1w: [riverX(0) - RIVER_W / 2 - 3, 0], b1e: [riverX(0) + RIVER_W / 2 + 3, 0],
  e1: [95, 0], e2: [130, 0], e3: [165, 0],
  l1: [95, -125], l2: [95, -90], l3: [95, -45], l5: [95, 42], l6: [95, 90], l7: [95, 135],
  k1: [130, -90], k2: [130, -45], k5: [130, 42], k6: [130, 90],
  b2w: [riverX(-90) - RIVER_W / 2 - 2.5, -90], b2e: [riverX(-90) + RIVER_W / 2 + 2.5, -90],
  m1: [-60, 26], m2: [-70, 50], m3: [-60, 78],
  n1: [5, 26], n2: [2, 48], n3: [-30, 70], n4: [-5, 95],
  r1: [30, 32], r2: [36, 58], r3: [38, 85],
  s1: [-25, -18], s2: [-22, -45], s3: [0, -70], s4: [25, -88], s5: [-45, -45],
  p1: [-92, 26], p2: [-92, -30], p3: [-100, -62], p4: [-102, -95], p5: [-125, -60], p6: [-125, -20],
  q1: [-118, 30],
};
export const EDGES = [
  ['w0', 'w1'], ['w1', 'w2'], ['w2', 'w3'], ['w3', 'w4'], ['w4', 'w5'], ['w5', 'w6'], ['w6', 'b1w'],
  ['b1w', 'b1e', 'bridge'], ['b1e', 'e1'], ['e1', 'e2'], ['e2', 'e3'],
  ['e1', 'l3'], ['l3', 'l2'], ['l2', 'l1'], ['e1', 'l5'], ['l5', 'l6'], ['l6', 'l7'],
  ['e2', 'k2'], ['k2', 'k1'], ['e2', 'k5'], ['k5', 'k6'], ['l2', 'k1'], ['l3', 'k2'], ['l5', 'k5'], ['l6', 'k6'],
  ['b2w', 'b2e', 'bridge'], ['b2e', 'l2'],
  ['w3', 'm1'], ['m1', 'm2'], ['m2', 'm3'],
  ['w5', 'n1'], ['n1', 'n2'], ['n2', 'n3'], ['n2', 'n4'], ['n3', 'm3'],
  ['w6', 'r1'], ['r1', 'r2'], ['r2', 'r3'], ['r2', 'n2'],
  ['w4', 's1'], ['s1', 's2'], ['s2', 's3'], ['s3', 's4'], ['s4', 'b2w'], ['s2', 's5'],
  ['w2', 'p1'], ['p1', 'q1'], ['w2', 'p2'], ['p2', 'p3'], ['p3', 'p4'], ['p3', 'p5'], ['p5', 'p6'], ['p6', 'w1'],
  ['m1', 'p1'],
];

// Places. door = where the place meets the path; spots = where people stand/sit, with facing (rad)
const ring = (cx, cz, r, n, a0 = 0) => Array.from({ length: n }, (_, i) => {
  const a = a0 + (i / n) * Math.PI * 2;
  return [cx + Math.cos(a) * r, cz + Math.sin(a) * r, Math.atan2(-Math.cos(a), -Math.sin(a))];
});

export const HOMES = [
  { id: 'h1', name: 'রহিম মিয়ার বাড়ি', x: -112, z: -22, rot: 0.3, wall: '#c99a6b', big: true },
  { id: 'h2', name: 'জলিলের বাড়ি', x: 22, z: 58, rot: -1.5, wall: '#b98c5f' },
  { id: 'h3', name: 'হারুনের বাড়ি', x: -78, z: -20, rot: 0.1, wall: '#d2b48c', big: true },
  { id: 'h4', name: 'কাশেম চাচার বাড়ি', x: 8, z: -32, rot: 3.1, wall: '#b5835a' },
  { id: 'h5', name: 'সেলিম-নাসরিনের বাড়ি', x: -108, z: 22, rot: 1.4, wall: '#d6b98f' },
  { id: 'h6', name: 'ইমাম সাহেবের বাড়ি', x: -78, z: 66, rot: 1.0, wall: '#e2d2b5' },
  { id: 'h7', name: 'মনু মাঝির বাড়ি', x: 24, z: 90, rot: -1.6, wall: '#a97c52' },
  { id: 'h8', name: 'পাল বাড়ি', x: -138, z: -58, rot: 1.6, wall: '#c48a5c', big: true },
  { id: 'h9', name: 'কবিরাজের বাড়ি', x: -14, z: 50, rot: 0.2, wall: '#bfa07a' },
  { id: 'h10', name: 'করিমের বাড়ি', x: -112, z: -100, rot: 1.2, wall: '#b88f66' },
  { id: 'h11', name: 'আকবর আলীর বাড়ি', x: -32, z: 84, rot: 0.6, wall: '#cfa57c' },
];

export const PLACES = {
  hat: { name: 'হাট', x: 14, z: 16, node: 'n1', roof: true,
    spots: { grocer: [8, 12, Math.PI], tailor: [22, 12, Math.PI], potter: [16, 22, Math.PI],
      buy: [[8, 6, 0], [10, 6, 0.3], [22, 6, 0], [20, 6, -0.3], [15, 16, 0], [13, 18, 1], [18, 17, -1], [16, 27, Math.PI]] } },
  tea: { name: 'কাশেমের চায়ের দোকান', x: 18, z: -11, node: 'w5', roof: true,
    spots: { seller: [18, -13.2, 0], sit: [[14.5, -8.5, 0], [16.2, -8.5, 0], [19.8, -8.5, 0], [21.5, -8.5, 0], [24, -11, -Math.PI / 2], [24, -13, -Math.PI / 2], [12, -11, Math.PI / 2]] } },
  banyan: { name: 'বটতলা', x: -24, z: -24, node: 's1',
    spots: { sit: ring(-24, -24, 5.6, 10) } },
  mosque: { name: 'মসজিদ', x: -42, z: 34, node: 'm1', inside: true, spots: { yard: ring(-50, 34, 3, 6) } },
  school: { name: 'স্নানঘাটা প্রাথমিক বিদ্যালয়', x: -52, z: -62, node: 's5',
    spots: { teacher: [-52, -64.4, 0], seat: Array.from({ length: 12 }, (_, i) => [-60 + (i % 6) * 3.2, -62.6 + Math.floor(i / 6) * 1.6, Math.PI]) } },
  field: { name: 'খেলার মাঠ', x: -8, z: -52, node: 's2', w: 34, d: 22 },
  pond: { name: 'পুকুরঘাট', x: POND.x, z: POND.z - POND.r - 1, node: 'p1',
    spots: { bathe: [[-95, POND.z - POND.r + 2.2, Math.PI], [-92, POND.z - POND.r + 2.4, Math.PI], [-89, POND.z - POND.r + 2.2, Math.PI]],
      sit: [[-97.5, POND.z - POND.r - 1.2, Math.PI], [-86.5, POND.z - POND.r - 1.2, Math.PI]] } },
  fishing: { name: 'নদীর ঘাট', x: riverX(55) - RIVER_W / 2 - 1.2, z: 55, node: 'r2',
    spots: { fish: [[riverX(48) - RIVER_W / 2 - 1.2, 48, -Math.PI / 2], [riverX(55) - RIVER_W / 2 - 1.2, 55, -Math.PI / 2], [riverX(63) - RIVER_W / 2 - 1.2, 63, -Math.PI / 2]],
      sit: [[riverX(70) - RIVER_W / 2 - 2.5, 70, -Math.PI / 2], [riverX(74) - RIVER_W / 2 - 2.5, 74, -Math.PI / 2]] } },
  riverbank: { name: 'নদীর পাড়', x: riverX(-40) - RIVER_W / 2 - 2.5, z: -40, node: 'w6',
    spots: { sit: [[riverX(-36) - RIVER_W / 2 - 2.8, -36, -Math.PI / 2], [riverX(-40) - RIVER_W / 2 - 2.8, -40, -Math.PI / 2], [riverX(-44) - RIVER_W / 2 - 2.8, -44, -Math.PI / 2]] } },
};

// Paddy plots east of the river (December: golden Aman rice being harvested)
export const PLOTS = [];
{
  const cols = [[77, 16], [97, 14.5], [113.5, 14.5], [132, 28]];
  const rows = [[-148, -92], [-88, -47], [-43, -2.5], [2.5, 40], [44, 88], [92, 148]];
  cols.forEach(([x0, w], i) => rows.forEach(([z0, z1], j) => {
    PLOTS.push({ id: `p${i}${j}`, x: x0 + w / 2, z: (z0 + z1) / 2, w, d: z1 - z0 });
  }));
}
export const PLOT_OWNER = { rahim: 'p12', raju: 'p12', selim: 'p13', karim: 'p21' };

// Jobs: where, when (hours), which days (0=শনি..6=শুক্র), animation
export const JOBS = {
  farmer: { title: 'কৃষক', place: 'plot', from: 6.8, to: 16.5, days: [0, 1, 2, 3, 4, 5], anim: 'hoe', lunch: true },
  fisher: { title: 'জেলে', place: 'fishing', from: 5.8, to: 11.5, from2: 15, to2: 17.3, days: [0, 1, 2, 3, 4, 5, 6], anim: 'fish' },
  grocer: { title: 'মুদি দোকানদার', place: 'hat.grocer', from: 8, to: 20.5, days: [0, 1, 2, 3, 4, 5, 6], anim: 'sell', lunch: true },
  tailor: { title: 'দর্জি', place: 'hat.tailor', from: 9.5, to: 18.6, days: [0, 1, 2, 3, 4, 5], anim: 'sew', lunch: true },
  tea: { title: 'চা-দোকানি', place: 'tea.seller', from: 6.3, to: 21.5, days: [0, 1, 2, 3, 4, 5, 6], anim: 'sell' },
  teacher: { title: 'শিক্ষিকা', place: 'school.teacher', from: 8.9, to: 13.1, days: [1, 2, 3, 4, 5], anim: 'teach' },
  imam: { title: 'ইমাম', place: 'mosque', from: 0, to: 0, days: [], anim: 'idle' },
  boatman: { title: 'মাঝি', place: 'boat', from: 7, to: 17, days: [0, 1, 2, 3, 4, 5, 6], anim: 'row', lunch: true },
  potter: { title: 'কুমার', place: 'homeyard', from: 8, to: 16, days: [0, 1, 2, 3, 4, 5, 6], anim: 'pot', lunch: true },
  healer: { title: 'কবিরাজ', place: 'homeyard', from: 9, to: 17, days: [0, 1, 2, 3, 4, 5], anim: 'sit' },
  homemaker: { title: 'গৃহিণী', place: 'homeyard', from: 9, to: 11.5, days: [0, 1, 2, 3, 4, 5, 6], anim: 'chores' },
  student: { title: 'শিক্ষার্থী', place: 'school.seat', from: 8.95, to: 13, days: [1, 2, 3, 4, 5], anim: 'study' },
  retired: { title: 'অবসরপ্রাপ্ত', place: null, from: 0, to: 0, days: [], anim: 'idle' },
};

// Villagers. g: m/f, faith: muslim/hindu. traits 0..1: social, devout, diligent
export const VILLAGERS = [
  { id: 'rahim', name: 'রহিম মিয়া', age: 52, g: 'm', home: 'h1', job: 'farmer', social: 0.6, devout: 0.8, diligent: 0.9, look: { shirt: '#e8e2d0', lungi: '#2f5d8a', cap: '#f4f4f0', beard: true, gamchha: true } },
  { id: 'amena', name: 'আমেনা বেগম', age: 47, g: 'f', home: 'h1', job: 'homemaker', cook: true, social: 0.7, devout: 0.6, diligent: 0.8, look: { sari: '#7a2e5c', border: '#e8b923' } },
  { id: 'raju', name: 'রাজু', age: 16, g: 'm', home: 'h1', job: 'student', helps: 'farmer', social: 0.8, devout: 0.4, diligent: 0.6, look: { shirt: '#3a7bd5', pants: '#333' } },
  { id: 'mitu', name: 'মিতু', age: 10, g: 'f', home: 'h1', job: 'student', social: 0.9, devout: 0.3, diligent: 0.7, look: { frock: '#e0457b' } },
  { id: 'jalil', name: 'জলিল', age: 40, g: 'm', home: 'h2', job: 'fisher', social: 0.5, devout: 0.6, diligent: 0.8, look: { shirt: '#6b8e4e', lungi: '#5b3a29', gamchha: true } },
  { id: 'shahana', name: 'শাহানা', age: 35, g: 'f', home: 'h2', job: 'homemaker', cook: true, social: 0.8, devout: 0.5, diligent: 0.7, look: { sari: '#1f7a6d', border: '#f2c14e' } },
  { id: 'babu', name: 'বাবু', age: 8, g: 'm', home: 'h2', job: 'student', social: 0.9, devout: 0.2, diligent: 0.4, look: { shirt: '#f2a541', pants: '#2b4a6f' } },
  { id: 'harun', name: 'হারুন', age: 45, g: 'm', home: 'h3', job: 'grocer', social: 0.7, devout: 0.7, diligent: 0.85, look: { shirt: '#ffffff', lungi: '#3b3b6d', cap: '#ffffff' } },
  { id: 'rokeya', name: 'রোকেয়া', age: 40, g: 'f', home: 'h3', job: 'homemaker', cook: true, social: 0.6, devout: 0.7, diligent: 0.8, look: { sari: '#a33b20', border: '#2d6a4f' } },
  { id: 'sumi', name: 'সুমি', age: 13, g: 'f', home: 'h3', job: 'student', social: 0.7, devout: 0.4, diligent: 0.9, look: { frock: '#4c9f70' } },
  { id: 'kashem', name: 'কাশেম চাচা', age: 62, g: 'm', home: 'h4', job: 'tea', cook: true, social: 0.95, devout: 0.6, diligent: 0.7, look: { shirt: '#d9d2c3', lungi: '#4f6d3a', beard: true, white: true } },
  { id: 'tipu', name: 'টিপু', age: 11, g: 'm', home: 'h4', job: 'student', social: 0.85, devout: 0.3, diligent: 0.5, look: { shirt: '#c0392b', pants: '#34495e' } },
  { id: 'nasrin', name: 'নাসরিন', age: 32, g: 'f', home: 'h5', job: 'teacher', cook: true, social: 0.6, devout: 0.5, diligent: 0.95, look: { sari: '#2c5aa0', border: '#ffffff' } },
  { id: 'selim', name: 'সেলিম', age: 36, g: 'm', home: 'h5', job: 'farmer', social: 0.55, devout: 0.5, diligent: 0.75, look: { shirt: '#8e6c3a', lungi: '#7a1f1f', gamchha: true } },
  { id: 'yusuf', name: 'মাওলানা ইউসুফ', age: 58, g: 'm', home: 'h6', job: 'imam', social: 0.5, devout: 1, diligent: 0.9, look: { panjabi: '#f6f6f2', cap: '#ffffff', beard: true, white: true } },
  { id: 'fatema', name: 'ফাতেমা', age: 54, g: 'f', home: 'h6', job: 'homemaker', cook: true, social: 0.65, devout: 0.9, diligent: 0.8, look: { sari: '#3d3d3d', border: '#9b59b6' } },
  { id: 'monu', name: 'মনু মাঝি', age: 48, g: 'm', home: 'h7', job: 'boatman', cook: true, social: 0.75, devout: 0.5, diligent: 0.7, look: { shirt: '#a0522d', lungi: '#1e4d2b', gamchha: true, beard: true } },
  { id: 'shafiq', name: 'শফিক', age: 23, g: 'm', home: 'h7', job: 'fisher', social: 0.7, devout: 0.4, diligent: 0.6, look: { shirt: '#2e86ab', lungi: '#2d2d2d' } },
  { id: 'kamala', name: 'কমলা পাল', age: 44, g: 'f', home: 'h8', job: 'potter', cook: true, faith: 'hindu', social: 0.6, devout: 0.6, diligent: 0.85, look: { sari: '#d35400', border: '#c0392b', sindur: true } },
  { id: 'nitai', name: 'নিতাই পাল', age: 50, g: 'm', home: 'h8', job: 'potter', faith: 'hindu', social: 0.55, devout: 0.5, diligent: 0.8, look: { shirt: '#f0e6d2', dhuti: '#f7f3e8' } },
  { id: 'puja', name: 'পূজা পাল', age: 19, g: 'f', home: 'h8', job: 'potter', faith: 'hindu', social: 0.8, devout: 0.4, diligent: 0.7, look: { salwar: '#8e44ad', orna: '#f1c40f' } },
  { id: 'badal', name: 'কবিরাজ বাদল', age: 66, g: 'm', home: 'h9', job: 'healer', cook: true, social: 0.6, devout: 0.7, diligent: 0.6, look: { panjabi: '#e3d7b8', beard: true, white: true } },
  { id: 'karim', name: 'করিম', age: 27, g: 'm', home: 'h10', job: 'farmer', social: 0.65, devout: 0.55, diligent: 0.8, look: { shirt: '#d4ac0d', lungi: '#1a5276', gamchha: true } },
  { id: 'johra', name: 'জোহরা খাতুন', age: 61, g: 'f', home: 'h10', job: 'homemaker', cook: true, social: 0.75, devout: 0.85, diligent: 0.7, look: { sari: '#ecf0f1', border: '#16a085', white: true } },
  { id: 'lipi', name: 'লিপি', age: 24, g: 'f', home: 'h11', job: 'tailor', cook: true, social: 0.75, devout: 0.5, diligent: 0.85, look: { salwar: '#c2185b', orna: '#ffd54f' } },
  { id: 'akbar', name: 'আকবর আলী', age: 63, g: 'm', home: 'h11', job: 'retired', social: 0.9, devout: 0.75, diligent: 0.3, look: { panjabi: '#cfd8dc', cap: '#ffffff', beard: true, white: true, stick: true } },
];

// Family links (both ways are added automatically)
export const FAMILY = [
  ['rahim', 'amena', 'স্বামী-স্ত্রী'], ['rahim', 'raju', 'বাবা-ছেলে'], ['rahim', 'mitu', 'বাবা-মেয়ে'], ['amena', 'raju', 'মা-ছেলে'], ['amena', 'mitu', 'মা-মেয়ে'], ['raju', 'mitu', 'ভাই-বোন'],
  ['jalil', 'shahana', 'স্বামী-স্ত্রী'], ['jalil', 'babu', 'বাবা-ছেলে'], ['shahana', 'babu', 'মা-ছেলে'],
  ['harun', 'rokeya', 'স্বামী-স্ত্রী'], ['harun', 'sumi', 'বাবা-মেয়ে'], ['rokeya', 'sumi', 'মা-মেয়ে'],
  ['kashem', 'tipu', 'দাদা-নাতি'], ['nasrin', 'selim', 'স্বামী-স্ত্রী'], ['yusuf', 'fatema', 'স্বামী-স্ত্রী'],
  ['monu', 'shafiq', 'বাবা-ছেলে'], ['kamala', 'nitai', 'স্বামী-স্ত্রী'], ['kamala', 'puja', 'মা-মেয়ে'], ['nitai', 'puja', 'বাবা-মেয়ে'],
  ['karim', 'johra', 'ছেলে-মা'], ['lipi', 'akbar', 'মেয়ে-বাবা'],
];
// Starting friendships (others start from neighbourliness)
export const FRIENDS = [
  ['rahim', 'akbar', 60], ['rahim', 'selim', 45], ['kashem', 'akbar', 70], ['kashem', 'yusuf', 40], ['jalil', 'monu', 55],
  ['amena', 'rokeya', 50], ['shahana', 'amena', 35], ['fatema', 'johra', 60], ['mitu', 'sumi', 55], ['babu', 'tipu', 65],
  ['raju', 'shafiq', 40], ['raju', 'karim', 45], ['nasrin', 'lipi', 40], ['puja', 'lipi', 50], ['harun', 'kashem', 35],
  ['badal', 'akbar', 45], ['nitai', 'harun', 30], ['karim', 'selim', 50], ['harun', 'jalil', -10],
];
export const COURTSHIP = { a: 'shafiq', b: 'lipi', start: 78 };

export const DAY_NAMES = ['শনিবার', 'রবিবার', 'সোমবার', 'মঙ্গলবার', 'বুধবার', 'বৃহস্পতিবার', 'শুক্রবার'];
export const HAT_DAYS = [0, 3]; // শনি, মঙ্গল
// December prayer times in a Bangladeshi village (approximate)
export const PRAYERS = [
  { name: 'ফজর', t: 5.25 }, { name: 'যোহর', t: 12.25, fri: 13.25, friName: 'জুম্মা' }, { name: 'আসর', t: 15.5 },
  { name: 'মাগরিব', t: 17.3 }, { name: 'এশা', t: 18.8 },
];
export const SUNRISE = 6.55, SUNSET = 17.2;
