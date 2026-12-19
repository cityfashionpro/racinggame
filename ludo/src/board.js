// লুডু আড্ডা: the board, drawn in SVG (1 unit = 1 square of the 15x15 grid).
import { COLORS, START, HOME, LAST_TRACK, absPos, isSafeAbs } from './rules.js?v=30';

const NS = 'http://www.w3.org/2000/svg';
export const PAL = {
  red: { main: '#e5484d', dark: '#a8262b', light: '#fbd6d7' },
  green: { main: '#2fa36b', dark: '#1b6e46', light: '#cdeedd' },
  yellow: { main: '#f2b62c', dark: '#b57f07', light: '#fdeec4' },
  blue: { main: '#3b7be0', dark: '#1f4f9c', light: '#d3e2fa' },
};
// physical corner of each colour: 0 top-left, 1 top-right, 2 bottom-right, 3 bottom-left
export const CORNER = { red: 0, green: 1, yellow: 2, blue: 3 };
const YARD = { red: [0, 0], green: [9, 0], yellow: [9, 9], blue: [0, 9] };

// the 52 squares of the main track, clockwise, index 0 = red's start square
export const TRACK = (() => {
  const t = [];
  for (let x = 1; x <= 5; x++) t.push([x, 6]);
  for (let y = 5; y >= 0; y--) t.push([6, y]);
  t.push([7, 0]);
  for (let y = 0; y <= 5; y++) t.push([8, y]);
  for (let x = 9; x <= 14; x++) t.push([x, 6]);
  t.push([14, 7]);
  for (let x = 14; x >= 9; x--) t.push([x, 8]);
  for (let y = 9; y <= 14; y++) t.push([8, y]);
  t.push([7, 14]);
  for (let y = 14; y >= 9; y--) t.push([6, y]);
  for (let x = 5; x >= 0; x--) t.push([x, 8]);
  t.push([0, 7]);
  t.push([0, 6]);
  return t;
})();

function homeCol(color, k) { // k 0..4
  return color === 'red' ? [1 + k, 7] : color === 'green' ? [7, 1 + k] : color === 'yellow' ? [13 - k, 7] : [7, 13 - k];
}
const HOME_SPOT = { red: [6.55, 7.5], green: [7.5, 6.55], yellow: [8.45, 7.5], blue: [7.5, 8.45] };

/** centre point [x,y] of a token at relative position `rel` (token index i for the yard). */
export function spot(color, rel, i = 0) {
  if (rel === -1) {
    const [ox, oy] = YARD[color];
    const d = [[2, 2], [4, 2], [2, 4], [4, 4]][i];
    return [ox + d[0], oy + d[1]];
  }
  if (rel === HOME) return HOME_SPOT[color];
  if (rel > LAST_TRACK) { const [x, y] = homeCol(color, rel - 51); return [x + 0.5, y + 0.5]; }
  const [x, y] = TRACK[absPos(color, rel)];
  return [x + 0.5, y + 0.5];
}

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}

function starPath(cx, cy, r1, r2) {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, r = i % 2 ? r2 : r1;
    d += (i ? 'L' : 'M') + (cx + Math.cos(a) * r).toFixed(3) + ' ' + (cy + Math.sin(a) * r).toFixed(3);
  }
  return d + 'Z';
}

export class Board {
  constructor(svg) {
    this.svg = svg;
    svg.setAttribute('viewBox', '-0.25 -0.25 15.5 15.5');
    this.rot = el('g', {}, svg);
    this.rotation = 0;
    this.drawStatic();
    this.hintLayer = el('g', {}, this.rot);
    this.tokenLayer = el('g', {}, this.rot);
    this.fxLayer = el('g', { 'pointer-events': 'none' }, this.rot);
    this.topLayer = el('g', { 'pointer-events': 'none' }, svg);   // drawn the way the screen faces, not turned with the board
    this.tokens = {}; // color -> [g]
    this.shown = {};  // color -> displayed positions
    this.colors = [];
    this.onTap = null;
    svg.addEventListener('pointerdown', e => { if (this.capturing) { this.skip = true; return; } this.pointer(e); });
  }

  drawStatic() {
    const g = el('g', {}, this.rot);
    el('rect', { x: -0.15, y: -0.15, width: 15.3, height: 15.3, rx: 0.5, fill: '#3a2a1d' }, g);
    el('rect', { x: 0, y: 0, width: 15, height: 15, rx: 0.3, fill: '#fffaf0' }, g);
    // track squares
    TRACK.forEach(([x, y], i) => {
      let fill = '#fffdf7';
      for (const c of COLORS) if (START[c] === i) fill = PAL[c].main;
      el('rect', { x: x + 0.04, y: y + 0.04, width: 0.92, height: 0.92, rx: 0.12, fill, stroke: '#e2d6bf', 'stroke-width': 0.04 }, g);
      if (isSafeAbs(i) && fill === '#fffdf7') el('path', { d: starPath(x + 0.5, y + 0.5, 0.36, 0.16), fill: '#c9b99a' }, g);
      for (const c of COLORS) if (START[c] === i) {
        el('path', { d: starPath(x + 0.5, y + 0.5, 0.34, 0.15), fill: '#ffffffcc' }, g);
      }
    });
    // home columns
    for (const c of COLORS) for (let k = 0; k < 5; k++) {
      const [x, y] = homeCol(c, k);
      el('rect', { x: x + 0.04, y: y + 0.04, width: 0.92, height: 0.92, rx: 0.12, fill: PAL[c].main, stroke: PAL[c].dark, 'stroke-width': 0.04, opacity: 0.92 }, g);
    }
    // arrows showing the turn into each home column
    const arrows = { red: [0.5, 7.5, 0], green: [7.5, 0.5, 90], yellow: [14.5, 7.5, 180], blue: [7.5, 14.5, 270] };
    for (const c of COLORS) {
      const [x, y, a] = arrows[c];
      el('path', { d: 'M-0.28 -0.22 L0.22 0 L-0.28 0.22 Z', fill: PAL[c].main, transform: `translate(${x} ${y}) rotate(${a})` }, g);
    }
    // yards
    for (const c of COLORS) {
      const [ox, oy] = YARD[c];
      el('rect', { x: ox + 0.08, y: oy + 0.08, width: 5.84, height: 5.84, rx: 0.55, fill: PAL[c].main }, g);
      el('rect', { x: ox + 0.08, y: oy + 0.08, width: 5.84, height: 5.84, rx: 0.55, fill: 'url(#yardShine)' }, g);
      el('rect', { x: ox + 0.95, y: oy + 0.95, width: 4.1, height: 4.1, rx: 0.6, fill: '#fffdf7', stroke: PAL[c].dark, 'stroke-width': 0.06 }, g);
      for (const [dx, dy] of [[2, 2], [4, 2], [2, 4], [4, 4]]) {
        el('circle', { cx: ox + dx, cy: oy + dy, r: 0.62, fill: PAL[c].light, stroke: PAL[c].main, 'stroke-width': 0.07 }, g);
      }
      // glow ring shown while it is this colour's turn
      el('rect', { x: ox + 0.08, y: oy + 0.08, width: 5.84, height: 5.84, rx: 0.55, fill: 'none', stroke: '#ffffff', 'stroke-width': 0.16, class: 'yard-glow', 'data-color': c }, g);
      // little lotus mark in the yard corner
      el('path', { d: starPath(ox + 0.55, oy + 0.55, 0.28, 0.12), fill: '#ffffff88' }, g);
    }
    // centre home
    const tri = { red: '6,6 6,9 7.5,7.5', green: '6,6 9,6 7.5,7.5', yellow: '9,6 9,9 7.5,7.5', blue: '6,9 9,9 7.5,7.5' };
    for (const c of COLORS) el('polygon', { points: tri[c], fill: PAL[c].main, stroke: '#fffaf0', 'stroke-width': 0.05 }, g);
    el('circle', { cx: 7.5, cy: 7.5, r: 0.42, fill: '#fffaf0' }, g);
    el('path', { d: starPath(0, 0, 0.3, 0.13), fill: '#e0a92c', class: 'center-star', transform: 'translate(7.5 7.5)' }, g);
    // defs
    const defs = el('defs', {}, this.svg);
    const lg = el('linearGradient', { id: 'yardShine', x1: 0, y1: 0, x2: 1, y2: 1 }, defs);
    el('stop', { offset: 0, 'stop-color': '#ffffff', 'stop-opacity': 0.28 }, lg);
    el('stop', { offset: 0.6, 'stop-color': '#ffffff', 'stop-opacity': 0 }, lg);
    for (const c of COLORS) {
      const rg = el('radialGradient', { id: 'tok-' + c, cx: 0.35, cy: 0.3, r: 0.75 }, defs);
      el('stop', { offset: 0, 'stop-color': '#ffffff', 'stop-opacity': 0.9 }, rg);
      el('stop', { offset: 0.28, 'stop-color': PAL[c].main }, rg);
      el('stop', { offset: 1, 'stop-color': PAL[c].dark }, rg);
    }
  }

  setRotation(quarters) {
    this.rotation = ((quarters % 4) + 4) % 4;
    this.rot.setAttribute('transform', `rotate(${this.rotation * 90} 7.5 7.5)`);
  }

  // screen corner (0 TL,1 TR,2 BR,3 BL) where a colour's yard shows
  screenCorner(color) { return (CORNER[color] + this.rotation) % 4; }

  makeToken(color, i) {
    const g = el('g', { class: 'token' }, this.tokenLayer);
    const inner = el('g', {}, g);
    el('ellipse', { cx: 0.04, cy: 0.3, rx: 0.36, ry: 0.13, fill: '#00000040' }, inner);
    el('path', { d: 'M-0.34 0.26 Q-0.36 -0.02 -0.17 -0.12 A0.24 0.24 0 1 1 0.17 -0.12 Q0.36 -0.02 0.34 0.26 Q0 0.4 -0.34 0.26 Z', fill: `url(#tok-${color})`, stroke: PAL[color].dark, 'stroke-width': 0.05 }, inner);
    el('circle', { cx: 0, cy: -0.27, r: 0.1, fill: '#ffffffaa' }, inner);
    g.inner = inner;
    g.dataset.color = color;
    g.dataset.i = i;
    return g;
  }

  /** set up tokens for a game (no animation) */
  reset(state) {
    this.tokenLayer.innerHTML = '';
    this.tokens = {};
    this.shown = {};
    this.colors = state.colors.slice();
    for (const c of state.colors) {
      this.tokens[c] = [0, 1, 2, 3].map(i => this.makeToken(c, i));
      this.shown[c] = state.tokens[c].slice();
    }
    this.layout();
  }

  // Place every token at its shown spot, spreading out tokens that share a square.
  layout(skip = null) {
    const groups = new Map();
    for (const c of this.colors) this.shown[c].forEach((p, i) => {
      const [x, y] = spot(c, p, i);
      const key = p === -1 ? `y${c}${i}` : x.toFixed(2) + ',' + y.toFixed(2);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ c, i, x, y, p });
    });
    for (const list of groups.values()) {
      const n = list.length;
      list.forEach((t, k) => {
        if (skip && skip.c === t.c && skip.i === t.i) return;
        let { x, y } = t, sc = 1;
        if (n > 1) {
          sc = n === 2 ? 0.78 : 0.62;
          const off = n === 2 ? [[-0.2, 0], [0.2, 0]] : [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2], [0, 0], [0, 0], [0, 0], [0, 0]];
          x += off[k][0]; y += off[k][1];
        }
        if (t.p === HOME) sc *= 0.7;
        this.place(this.tokens[t.c][t.i], x, y, sc);
      });
    }
  }

  place(g, x, y, sc = 1, lift = 0, sx = 1, sy = 1, spin = 0) {
    // keep the pawn upright whichever way the board is turned
    g.setAttribute('transform', `translate(${x} ${y}) rotate(${-this.rotation * 90}) translate(0 ${-lift}) rotate(${spin}) scale(${sc * sx} ${sc * sy})`);
    g.pos = [x, y];
    g.sc = sc;
  }

  frames(ms, fn) {
    return new Promise(res => {
      const t0 = performance.now();
      const step = now => {
        const k = this.skip ? 1 : Math.min(1, (now - t0) / ms);
        fn(k);
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  }

  // a little squash when a pawn lands
  squash(g, ms = 70) {
    const [x, y] = g.pos;
    return this.frames(ms, k => { const s = Math.sin(Math.PI * k); this.place(g, x, y, 1, 0, 1 + 0.16 * s, 1 - 0.2 * s); });
  }

  /** burst of little sparks at board point x,y */
  burst(x, y, color, n = 14, star = false) {
    const parts = [];
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 0.9 + Math.random() * 1.6;
      const p = star ? el('path', { d: starPath(0, 0, 0.16, 0.07), fill: color }, this.fxLayer) : el('circle', { r: 0.07 + Math.random() * 0.08, fill: color }, this.fxLayer);
      parts.push({ p, a, v, r: Math.random() * 360 });
    }
    this.frames(650, k => {
      for (const q of parts) {
        const d = q.v * (1 - Math.pow(1 - k, 3));
        q.p.setAttribute('transform', `translate(${x + Math.cos(q.a) * d} ${y + Math.sin(q.a) * d + 0.6 * k * k}) rotate(${q.r + k * 300})`);
        q.p.setAttribute('opacity', 1 - k);
      }
    }).then(() => parts.forEach(q => q.p.remove()));
  }

  ripple(x, y, color) {
    const c = el('circle', { cx: x, cy: y, r: 0.2, fill: 'none', stroke: color, 'stroke-width': 0.12 }, this.fxLayer);
    this.frames(500, k => { c.setAttribute('r', 0.2 + k * 1.1); c.setAttribute('opacity', 1 - k); }).then(() => c.remove());
  }

  setActive(color) {
    this.rot.querySelectorAll('.yard-glow').forEach(r => r.classList.toggle('on', r.dataset.color === color));
  }

  /** pawns drop into their yards one after another */
  async intro() {
    const all = [];
    for (const c of this.colors) this.tokens[c].forEach((g, i) => all.push({ g, c, i }));
    all.forEach(t => { t.g.style.opacity = 0; });
    await Promise.all(all.map((t, n) => wait(n * 45).then(async () => {
      const to = t.g.pos;
      t.g.style.opacity = 1;
      await this.frames(380, k => { const e = 1 - Math.pow(1 - k, 3); this.place(t.g, to[0], to[1], t.g.sc || 1, (1 - e) * 3); });
      await this.squash(t.g, 110);
    })));
    this.layout();
  }

  tween(g, from, to, ms, hop = 0.35) {
    return new Promise(res => {
      const t0 = performance.now();
      const step = now => {
        const k = Math.min(1, (now - t0) / ms);
        const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        const x = from[0] + (to[0] - from[0]) * e, y = from[1] + (to[1] - from[1]) * e;
        const sn = Math.sin(Math.PI * k);
        this.place(g, x, y, 1 + 0.1 * sn, hop * sn, 1 - 0.08 * sn, 1 + 0.12 * sn);
        if (k < 1) requestAnimationFrame(step); else res();
      };
      requestAnimationFrame(step);
    });
  }

  /** animate the change from the shown positions to `state`; calls onStep each square */
  async animateTo(state, { stepMs = 160, onStep, onCapture, onHiss, onRetreat, onScare, onHome } = {}) {
    const ev = state.last;
    if (ev && ev.type === 'move' && this.shown[ev.color]) {
      const g = this.tokens[ev.color][ev.token];
      const from = this.shown[ev.color][ev.token];
      // bring the moving pawn to the front
      this.tokenLayer.appendChild(g);
      let cur = g.pos || spot(ev.color, from, ev.token);
      const path = [];
      if (from === -1) path.push(0); else for (let p = from + 1; p <= ev.to; p++) path.push(p);
      if (from === -1) this.burst(cur[0], cur[1], PAL[ev.color].main, 10);
      for (const p of path) {
        const nxt = spot(ev.color, p, ev.token);
        await this.tween(g, cur, nxt, stepMs * 0.62);
        await this.squash(g, stepMs * 0.3);
        cur = nxt;
        onStep && onStep(p);
      }
      this.ripple(cur[0], cur[1], PAL[ev.color].main);
      this.shown[ev.color][ev.token] = ev.to;
      if (ev.captures && ev.captures.length) {
        const victims = ev.captures.map(cp => ({ cp, cg: this.tokens[cp.color] && this.tokens[cp.color][cp.token], at: this.shown[cp.color] ? this.shown[cp.color][cp.token] : -1 })).filter(v => v.cg);
        this.capturing = true; this.skip = false;
        try {
          if (victims.length) {
            // first the cobra jumps out of the screen at the player, then turns round to the board
            if (onScare) await onScare(ev.color);
            // a big cobra rises from the capturer's own yard, the camera swings in, and it strikes
            await this.cobraStrike(ev.color, victims[0].cg, {
              onHiss, onRetreat,
              onBite: () => {
                onCapture && onCapture();
                const [bx, by] = victims[0].cg.pos;
                this.burst(bx, by, PAL[victims[0].cp.color].main, 22);
                this.burst(bx, by, '#ffffff', 10, true);
                this.burst(bx, by, '#7ee06b', 10);
                for (const v of victims) v.cg.classList.add('bitten');
              },
            });
          } else onCapture && onCapture();
          this.place(g, cur[0], cur[1]);
          // the bitten pawns walk back home square by square, the way they came
          await Promise.all(victims.map(({ cp, cg, at }) => this.walkHome(cg, cp.color, cp.token, at, stepMs)));
        } finally { this.capturing = false; this.skip = false; }
      }
      if (ev.to === HOME) { onHome && onHome(); this.burst(7.5, 7.5, '#f2b62c', 20, true); this.burst(7.5, 7.5, PAL[ev.color].main, 16); }
    }
    // whatever else differs (reconnects, missed messages): snap
    for (const c of state.colors) if (this.shown[c]) this.shown[c] = state.tokens[c].slice();
    this.layout();
  }

  /** board point to the un-turned screen layer */
  toScreen([x, y]) {
    const a = this.rotation * Math.PI / 2, c = Math.cos(a), si = Math.sin(a), dx = x - 7.5, dy = y - 7.5;
    return [7.5 + dx * c - dy * si, 7.5 + dx * si + dy * c];
  }

  /** a captured pawn walks back along the track, square by square, then into its yard */
  async walkHome(cg, color, token, from, stepMs = 160) {
    const path = [];
    if (from > 0 && from <= LAST_TRACK) for (let p = from - 1; p >= 0; p--) path.push(spot(color, p, token));
    path.push(spot(color, -1, token));
    this.shown[color][token] = -1;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // long trips go quicker, so even a full lap stays short
    const per = reduce ? 0 : Math.max(65, Math.min(170, 2300 / path.length));
    let cur = cg.pos;
    for (let n = 0; n < path.length; n++) {
      const nxt = path[n], last = n === path.length - 1;
      if (per) await this.tween(cg, cur, nxt, last ? Math.max(per * 2.4, 340) : per, last ? 0.9 : 0.26);
      cur = nxt;
      if (this.skip) break;
    }
    this.place(cg, path[path.length - 1][0], path[path.length - 1][1]);
    cg.classList.remove('bitten');
    await this.squash(cg, 120);
  }

  /**
   * A big cobra rises out of the capturer's yard with its hood spread, the camera
   * swings in like a phone being tilted, and the cobra strikes the captured pawn.
   * Resolves when it has struck and left; tapping the board hurries it along.
   */
  async cobraStrike(color, target, { onHiss, onBite, onRetreat } = {}) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const T = reduce ? 0.35 : 1;
    if (!this.cobraDefs) {
      this.cobraDefs = true;
      const defs = el('defs', {}, this.svg);
      const sk = el('linearGradient', { id: 'cobraSkin', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
      [['0', '#2a1e0a'], ['.35', '#7d6128'], ['.55', '#c3a356'], ['.75', '#7d6128'], ['1', '#2a1e0a']].forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, sk));
      const hd = el('radialGradient', { id: 'cobraHood', cx: 0.5, cy: 0.45, r: 0.6 }, defs);
      [['0', '#e3cd86'], ['.42', '#ad8b3e'], ['.8', '#5f481b'], ['1', '#261b08']].forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, hd));
      const hl = el('radialGradient', { id: 'cobraHole', cx: 0.5, cy: 0.45, r: 0.6 }, defs);
      [['0', '#000'], ['.7', '#1b120a'], ['1', '#1b120a00']].forEach(([o, c]) => el('stop', { offset: o, 'stop-color': c }, hl));
    }
    const ease = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const [bx, by] = this.toScreen([YARD[color][0] + 3, YARD[color][1] + 3]);
    const tgt = this.toScreen(target.pos);
    const root = el('g', {}, this.topLayer);
    const hole = el('ellipse', { cx: bx, cy: by, rx: 0, ry: 0, fill: 'url(#cobraHole)' }, root);
    const body = el('path', { fill: 'none', stroke: 'url(#cobraSkin)', 'stroke-width': 0.8, 'stroke-linecap': 'round' }, root);
    const belly = el('path', { fill: 'none', stroke: '#ecdda8', 'stroke-width': 0.26, 'stroke-linecap': 'round', opacity: 0.9 }, root);
    const bands = el('path', { fill: 'none', stroke: '#1d1406', 'stroke-width': 0.82, 'stroke-dasharray': '0.08 0.45', opacity: 0.45 }, root);
    const head = el('g', {}, root);
    const hood = el('g', {}, head);
    el('path', { d: 'M0 -0.2 C -0.95 -0.55, -1.05 0.55, -0.35 1.15 L0 1.25 L0.35 1.15 C 1.05 0.55, 0.95 -0.55, 0 -0.2 Z', fill: 'url(#cobraHood)', stroke: '#1d1406', 'stroke-width': 0.07 }, hood);
    el('path', { d: 'M-0.28 0.35 Q 0 0.15 0.28 0.35 Q 0.18 0.62 0 0.55 Q -0.18 0.62 -0.28 0.35 Z', fill: 'none', stroke: '#1d1406', 'stroke-width': 0.07 }, hood);   // spectacle mark
    for (const sx of [-1, 1]) el('path', { d: `M${0.12 * sx} 0.05 C ${0.55 * sx} 0.1, ${0.7 * sx} 0.55, ${0.3 * sx} 1.08`, fill: 'none', stroke: '#3a2a0e', 'stroke-width': 0.05, opacity: 0.7 }, hood);   // ribs
    const face = el('g', { transform: 'translate(0 -0.12) scale(1.55)' }, head);
    el('path', { d: 'M-0.32 -0.05 C -0.36 -0.5, 0.36 -0.5, 0.32 -0.05 C 0.28 0.22, -0.28 0.22, -0.32 -0.05 Z', fill: '#7a6228', stroke: '#1d1406', 'stroke-width': 0.04 }, face);
    for (const sx of [-1, 1]) {
      el('ellipse', { cx: 0.15 * sx, cy: -0.16, rx: 0.08, ry: 0.06, fill: '#f5a400' }, face);
      el('ellipse', { cx: 0.15 * sx, cy: -0.16, rx: 0.022, ry: 0.055, fill: '#111' }, face);
    }
    const mouth = el('g', {}, face);
    el('path', { d: 'M-0.2 0.06 Q 0 0.42 0.2 0.06 Z', fill: '#c0283c' }, mouth);
    el('path', { d: 'M-0.1 0.07 L -0.07 0.24 L -0.04 0.07 Z M0.1 0.07 L 0.07 0.24 L 0.04 0.07 Z', fill: '#fff' }, mouth);
    const tongue = el('path', { d: 'M0 0.12 L0 0.5 M0 0.5 L-0.07 0.6 M0 0.5 L0.07 0.6', stroke: '#e0304a', 'stroke-width': 0.035, fill: 'none', 'stroke-linecap': 'round' }, face);

    // where the head sits upright at full height, beside its yard (up on the screen)
    // it rears up towards the middle of the board, so it always stays on the board
    const dl = Math.hypot(7.5 - bx, 7.5 - by) || 1;
    const top = [bx + (7.5 - bx) / dl * 2.7, by + (7.5 - by) / dl * 2.7 - 0.6];
    let hx = bx, hy = by, hoodS = 0.15, size = 0.55, ang = 0, open = 0, tng = 0;
    const draw = () => {
      // an S-shaped neck from the hole to the head
      const mx = (bx + hx) / 2, my = (by + hy) / 2;
      const d = `M${bx} ${by} C ${bx - 0.9} ${by - 0.9}, ${mx + 0.9} ${my + 0.2}, ${mx} ${my} S ${hx - 0.2} ${hy + 0.9}, ${hx} ${hy}`;
      body.setAttribute('d', d); belly.setAttribute('d', d); bands.setAttribute('d', d);
      head.setAttribute('transform', `translate(${hx} ${hy}) rotate(${ang}) scale(${size})`);
      hood.setAttribute('transform', `scale(${hoodS} 1)`);
      mouth.setAttribute('transform', `scale(1 ${0.2 + open})`);
      tongue.setAttribute('opacity', tng);
    };
    draw();

    // camera: tilt and swing in on the pawn, like turning a phone; driven by the same frames as the cobra
    const ox = ((tgt[0] + 0.25) / 15.5) * 100, oy = ((tgt[1] + 0.25) / 15.5) * 100;
    const svgSt = this.svg.style;
    const cam = !reduce;
    if (cam) svgSt.transformOrigin = `${ox}% ${oy}%`;
    const setCam = (rx, rz, sc) => { if (cam) svgSt.transform = `perspective(900px) rotateX(${rx}deg) rotateZ(${rz}deg) scale(${sc})`; };
    const lerp = (a, b, k) => a + (b - a) * k;

    // rise out of the yard, hood spreading
    await this.frames(160 * T, k => { hole.setAttribute('rx', 1.1 * ease(k)); hole.setAttribute('ry', 0.42 * ease(k)); });
    onHiss && onHiss();
    await this.frames(520 * T, k => {
      const e = ease(k);
      hx = bx + (top[0] - bx) * e + Math.sin(k * Math.PI * 2.5) * 0.35 * (1 - k * 0.5);
      hy = by + (top[1] - by) * e;
      size = 0.55 + 0.75 * e; hoodS = 0.15 + 0.85 * Math.min(1, k * 1.4); tng = (Math.sin(k * Math.PI * 7) + 1) / 2;
      ang = Math.sin(k * Math.PI * 3) * 10;
      setCam(16 * e, -7 * e, 1 + 0.12 * e);
      draw();
    });
    // rear back, mouth open
    let toT = Math.atan2(tgt[1] - top[1], tgt[0] - top[0]) * 180 / Math.PI + 90; if (toT > 180) toT -= 360;   // the face (up in its own drawing) turns to the pawn
    await this.frames(260 * T, k => { const e = ease(k); hy = top[1] - 0.35 * e; size = 1.3 + 0.15 * e; ang = toT * 0.35 * e; open = 0.8 * e; tng = 0; setCam(lerp(16, 26, e), lerp(-7, 5, e), lerp(1.12, 1.75, e)); draw(); });
    // strike
    const s0 = [hx, hy];
    await this.frames(170 * T, k => { const e = k * k; hx = s0[0] + (tgt[0] - s0[0]) * e; hy = s0[1] + (tgt[1] - 0.25 - s0[1]) * e; ang = toT * (0.35 + 0.65 * e); size = 1.45 - 0.25 * e; draw(); });
    open = 0.15; draw();
    onBite && onBite();
    await this.frames(170 * T, k => { size = 1.2 + 0.08 * Math.sin(k * Math.PI); draw(); });
    // let go and sink back into the yard while the bitten pawn starts walking home
    onRetreat && onRetreat();
    this.cobraGone = this.cobraLeave({ hx, hy, top, bx, by, toT, ease, T, root, hole, setCam, svgSt, draw: (x, y, a, o, t, sz, hs) => { hx = x; hy = y; ang = a; open = o; tng = t; if (sz !== undefined) size = sz; if (hs !== undefined) hoodS = hs; draw(); } });
  }

  async cobraLeave({ hx, hy, top, bx, by, toT, ease, T, root, hole, setCam, svgSt, draw }) {
    const s1 = [hx, hy];
    await this.frames(420 * T, k => { const e = ease(k); draw(s1[0] + (top[0] - s1[0]) * e, s1[1] + (top[1] - s1[1]) * e, toT * (1 - e), 0.15 + 0.4 * Math.sin(Math.PI * k), e); setCam(26 * (1 - e), 5 * (1 - e), 1 + 0.75 * (1 - e)); });
    svgSt.transform = ''; svgSt.transformOrigin = '';
    await this.frames(340 * T, k => { const e = k * k; draw(top[0] + (bx - top[0]) * e, top[1] + (by - top[1]) * e, 0, 0.1, 1 - k, 1.2 - 0.7 * e, 1 - 0.85 * e); root.setAttribute('opacity', 1 - Math.max(0, k - 0.75) * 4); });
    await this.frames(120 * T, k => { hole.setAttribute('rx', 1.1 * (1 - k)); hole.setAttribute('ry', 0.42 * (1 - k)); });
    root.remove();
  }

  /**
   * A cartoon snake pops out of a hole next to the captured pawn, bites it and
   * slides back down. onHiss fires as it rises, onBite at the moment of the bite.
   * Resolves when the bite has landed; the snake finishes leaving on its own.
   */
  snakeBite(target, { onHiss, onBite, mover = null } = {}) {
    if (!this.snakeDefs) {
      this.snakeDefs = true;
      const defs = el('defs', {}, this.svg);
      const body = el('linearGradient', { id: 'snakeBody', x1: 0, y1: 0, x2: 1, y2: 0 }, defs);
      el('stop', { offset: 0, 'stop-color': '#2f8f3a' }, body); el('stop', { offset: 0.5, 'stop-color': '#6fd65a' }, body); el('stop', { offset: 1, 'stop-color': '#237a31' }, body);
      const head = el('radialGradient', { id: 'snakeHead', cx: 0.4, cy: 0.35, r: 0.8 }, defs);
      el('stop', { offset: 0, 'stop-color': '#9be87a' }, head); el('stop', { offset: 0.55, 'stop-color': '#45b24a' }, head); el('stop', { offset: 1, 'stop-color': '#1f6e2b' }, head);
      const hole = el('radialGradient', { id: 'snakeHole', cx: 0.5, cy: 0.45, r: 0.6 }, defs);
      el('stop', { offset: 0, 'stop-color': '#0b0604' }, hole); el('stop', { offset: 0.7, 'stop-color': '#2a1a0e' }, hole); el('stop', { offset: 1, 'stop-color': '#5a3d22', 'stop-opacity': 0.6 }, hole);
    }
    const [tx, ty] = target.pos;
    // come from the side that faces the middle of the board, as seen on screen
    const r = this.rotation * Math.PI / 2;
    const dx = 7.5 - tx, dy = 7.5 - ty;
    const sx = dx * Math.cos(r) - dy * Math.sin(r);
    const side = sx >= 0 ? 1 : -1; // +1: snake sits to the right of the pawn
    // push the two pawns apart: the bitten one towards the snake, the winner away
    const ux = Math.cos(r), uy = -Math.sin(r); // one screen step to the right, in board units
    this.tokenLayer.appendChild(target);
    const tFrom = [tx, ty], tTo = [tx + side * 0.22 * ux, ty + side * 0.22 * uy];
    const mFrom = mover && mover.pos, mTo = mFrom && [mFrom[0] - side * 0.24 * ux, mFrom[1] - side * 0.24 * uy];
    this.frames(200, k => {
      const e = 1 - Math.pow(1 - k, 3);
      this.place(target, tFrom[0] + (tTo[0] - tFrom[0]) * e, tFrom[1] + (tTo[1] - tFrom[1]) * e, 0.92);
      if (mover) this.place(mover, mFrom[0] + (mTo[0] - mFrom[0]) * e, mFrom[1] + (mTo[1] - mFrom[1]) * e, 0.92);
    });
    const root = el('g', { 'pointer-events': 'none' }, this.fxLayer);
    root.setAttribute('transform', `translate(${tx} ${ty}) rotate(${-this.rotation * 90}) scale(${-side * 1.12} 1.12) translate(-1.15 0.32)`);
    // in this frame the hole is at 0,0 and the pawn's head at about (1.15, -0.55)
    const hole = el('ellipse', { cx: 0, cy: 0.02, rx: 0, ry: 0, fill: 'url(#snakeHole)' }, root);
    const cid = 'snakeClip' + (++Board.clipN);
    const clip = el('clipPath', { id: cid }, root);
    el('rect', { x: -1.5, y: -3, width: 4, height: 3.04 }, clip);
    const clipped = el('g', { 'clip-path': `url(#${cid})` }, root);
    const snake = el('g', {}, clipped);
    const bodyD = (hx, hy) => `M0 0.4 L0 0.05 C -0.4 -0.25, 0.38 -0.42, 0.04 -0.7 S ${hx - 0.34} ${hy + 0.08}, ${hx} ${hy}`;
    const body = el('path', { fill: 'none', stroke: 'url(#snakeBody)', 'stroke-width': 0.28, 'stroke-linecap': 'round' }, snake);
    const belly = el('path', { fill: 'none', stroke: '#e8f7a8', 'stroke-width': 0.08, 'stroke-linecap': 'round', opacity: 0.85 }, snake);
    const spots = el('path', { fill: 'none', stroke: '#1d5f27', 'stroke-width': 0.16, 'stroke-dasharray': '0.05 0.2', 'stroke-linecap': 'round', opacity: 0.55 }, snake);
    const head = el('g', {}, snake);
    // tongue (behind the head)
    const tongue = el('path', { d: 'M0.2 0.06 L0.5 0.06 L0.6 0 M0.5 0.06 L0.6 0.12', fill: 'none', stroke: '#e8384f', 'stroke-width': 0.045, 'stroke-linecap': 'round' }, head);
    const jaw = el('g', {}, head);
    el('path', { d: 'M-0.18 0.04 Q0.05 0.2 0.3 0.06 Q0.1 0.04 -0.18 0.04 Z', fill: '#2f8f3a', stroke: '#1d5f27', 'stroke-width': 0.025 }, jaw);
    el('path', { d: 'M-0.1 0.07 Q0.08 0.15 0.26 0.07', fill: 'none', stroke: '#f6a5b0', 'stroke-width': 0.04 }, jaw);
    el('path', { d: 'M-0.24 0.02 C -0.26 -0.2, 0.0 -0.26, 0.2 -0.17 C 0.34 -0.11, 0.38 0.0, 0.32 0.05 Q 0.05 0.06 -0.24 0.02 Z', fill: 'url(#snakeHead)', stroke: '#1d5f27', 'stroke-width': 0.03 }, head);
    el('path', { d: 'M0.22 0.04 L0.25 0.13 L0.28 0.04 Z M0.11 0.05 L0.14 0.13 L0.17 0.05 Z', fill: '#fff' }, head);
    el('circle', { cx: 0.31, cy: -0.05, r: 0.018, fill: '#0e3a14' }, head);
    el('circle', { cx: 0.07, cy: -0.12, r: 0.085, fill: '#fff', stroke: '#1d5f27', 'stroke-width': 0.02 }, head);
    const pupil = el('ellipse', { cx: 0.095, cy: -0.115, rx: 0.025, ry: 0.05, fill: '#111' }, head);
    el('path', { d: 'M-0.03 -0.22 L0.16 -0.17', stroke: '#1d5f27', 'stroke-width': 0.04, 'stroke-linecap': 'round' }, head);

    const ease = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const rest = [0.36, -1.05], aim = [0.66, -0.48];
    let hx = rest[0], hy = rest[1], lift = 1.4, ang = 0, open = 0, tongueOut = 0;
    const draw = () => {
      const d = bodyD(hx, hy);
      body.setAttribute('d', d); belly.setAttribute('d', d); spots.setAttribute('d', d);
      snake.setAttribute('transform', `translate(0 ${lift})`);
      head.setAttribute('transform', `translate(${hx} ${hy}) rotate(${ang})`);
      jaw.setAttribute('transform', `rotate(${open} -0.18 0.04)`);
      tongue.setAttribute('opacity', tongueOut);
      tongue.setAttribute('transform', `scale(${0.4 + 0.6 * tongueOut} 1)`);
    };
    draw();
    const done = (async () => {
      await this.frames(110, k => { hole.setAttribute('rx', 0.5 * ease(k)); hole.setAttribute('ry', 0.16 * ease(k)); });
      onHiss && onHiss();
      await this.frames(380, k => {
        lift = 1.4 * (1 - ease(k));
        ang = Math.sin(k * Math.PI * 3) * 14;
        tongueOut = (Math.sin(k * Math.PI * 6) + 1) / 2;
        pupil.setAttribute('cx', 0.095 + 0.02 * Math.sin(k * 9));
        draw();
      });
      // wind up: pull back and open wide
      await this.frames(150, k => { const e = ease(k); hx = rest[0] - 0.14 * e; hy = rest[1] - 0.05 * e; ang = -14 * e; open = 38 * e; tongueOut = 0; draw(); });
      // strike
      const from = [hx, hy];
      await this.frames(110, k => { const e = k * k; hx = from[0] + (aim[0] - from[0]) * e; hy = from[1] + (aim[1] - from[1]) * e; ang = -14 + 34 * e; open = 38 * (1 - e * 0.2); draw(); });
      open = 4; draw();
      onBite && onBite();
    })();
    // after the bite: hold on, let go and slide back into the hole
    done.then(async () => {
      await wait(160);
      const from = [hx, hy];
      await this.frames(260, k => { const e = ease(k); hx = from[0] + (rest[0] - from[0]) * e; hy = from[1] + (rest[1] - from[1]) * e; ang = 20 * (1 - e); open = 4 + 10 * Math.sin(Math.PI * k); tongueOut = e; draw(); });
      await this.frames(300, k => { lift = 1.5 * k * k; tongueOut = 1 - k; draw(); });
      await this.frames(140, k => { hole.setAttribute('rx', 0.5 * (1 - k)); hole.setAttribute('ry', 0.16 * (1 - k)); });
      root.remove();
    });
    return done;
  }

  /** highlight tokens the player may move; moves: [{color, token, ...}] */
  setHints(moves) {
    this.hintLayer.innerHTML = '';
    this.hints = moves || [];
    for (const g of this.tokenLayer.children) g.classList.remove('can-move');
    for (const m of this.hints) {
      // every pawn sharing the square can be tapped
      const p = this.shown[m.color][m.token];
      this.shown[m.color].forEach((q, i) => {
        if (q !== p) return;
        this.tokens[m.color][i].classList.add('can-move');
        const tp = this.tokens[m.color][i].pos;
        if (tp) {
          const rg = el('g', { transform: `translate(${tp[0]} ${tp[1]})` }, this.hintLayer);
          el('circle', { r: 0.46, class: 'pulse-ring', fill: 'none', stroke: '#ffffff', 'stroke-width': 0.08 }, rg);
        }
      });
      if (m.to !== undefined) {
        const [x, y] = spot(m.color, m.to, m.token);
        el('circle', { cx: x, cy: y, r: 0.3, class: 'target-dot', fill: PAL[m.color].main }, this.hintLayer);
      }
    }
  }

  pointer(e) {
    if (!this.hints || !this.hints.length || !this.onTap) return;
    const pt = this.svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(this.rot.getScreenCTM().inverse());
    let best = null, bd = 1.1;
    for (const m of this.hints) {
      // tap the pawn or the square it would land on
      // the pawn under the finger is the one that moves: pawns on the same square (or all in the yard) are the same move
      const cand = [];
      this.shown[m.color].forEach((q, i) => { if (q === this.shown[m.color][m.token]) cand.push([this.tokens[m.color][i].pos, i, 0]); });
      cand.push([spot(m.color, m.to, m.token), m.token, 0.25]);   // its landing square counts too, a little less
      for (const [c, tok, extra] of cand) {
        if (!c) continue;
        const d = Math.hypot(c[0] - p.x, c[1] - p.y) + extra;
        if (d < bd) { bd = d; best = tok === m.token ? m : { ...m, token: tok }; }
      }
    }
    if (best) { e.preventDefault(); this.onTap(best); }
  }
}
Board.clipN = 0;
