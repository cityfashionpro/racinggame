// লুডু আড্ডা: the board, drawn in SVG (1 unit = 1 square of the 15x15 grid).
import { COLORS, START, HOME, LAST_TRACK, absPos, isSafeAbs } from './rules.js?v=11';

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
    this.tokens = {}; // color -> [g]
    this.shown = {};  // color -> displayed positions
    this.colors = [];
    this.onTap = null;
    svg.addEventListener('pointerdown', e => this.pointer(e));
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
        const k = Math.min(1, (now - t0) / ms);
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
  async animateTo(state, { stepMs = 160, onStep, onCapture, onHome } = {}) {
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
        onCapture && onCapture();
        this.burst(cur[0], cur[1], PAL[ev.captures[0].color].main, 22);
        this.burst(cur[0], cur[1], '#ffffff', 10, true);
        await Promise.all(ev.captures.map(cp => {
          const cg = this.tokens[cp.color] && this.tokens[cp.color][cp.token];
          if (!cg) return null;
          this.shown[cp.color][cp.token] = -1;
          const a = cg.pos, b = spot(cp.color, -1, cp.token);
          // knocked pawn spins away in an arc back to its yard
          return this.frames(700, k => {
            const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
            this.place(cg, a[0] + (b[0] - a[0]) * e, a[1] + (b[1] - a[1]) * e, 1 + 0.4 * Math.sin(Math.PI * k), 2.2 * Math.sin(Math.PI * k), 1, 1, k * 720);
          }).then(() => this.squash(cg, 120));
        }));
      }
      if (ev.to === HOME) { onHome && onHome(); this.burst(7.5, 7.5, '#f2b62c', 20, true); this.burst(7.5, 7.5, PAL[ev.color].main, 16); }
    }
    // whatever else differs (reconnects, missed messages): snap
    for (const c of state.colors) if (this.shown[c]) this.shown[c] = state.tokens[c].slice();
    this.layout();
  }

  /** highlight tokens the player may move; moves: [{color, token, ...}] */
  setHints(moves) {
    this.hintLayer.innerHTML = '';
    this.hints = moves || [];
    for (const g of this.tokenLayer.children) g.classList.remove('can-move');
    for (const m of this.hints) {
      // every pawn sharing the square can be tapped
      const p = this.shown[m.color][m.token];
      this.shown[m.color].forEach((q, i) => { if (q === p) this.tokens[m.color][i].classList.add('can-move'); });
      const tp = this.tokens[m.color][m.token].pos;
      if (tp) {
        const rg = el('g', { transform: `translate(${tp[0]} ${tp[1]})` }, this.hintLayer);
        el('circle', { r: 0.46, class: 'pulse-ring', fill: 'none', stroke: '#ffffff', 'stroke-width': 0.08 }, rg);
      }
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
      const cand = [];
      this.shown[m.color].forEach((q, i) => { if (q === this.shown[m.color][m.token]) cand.push(this.tokens[m.color][i].pos); });
      cand.push(spot(m.color, m.to, m.token));
      for (const c of cand) {
        if (!c) continue;
        const d = Math.hypot(c[0] - p.x, c[1] - p.y);
        if (d < bd) { bd = d; best = m; }
      }
    }
    if (best) { e.preventDefault(); this.onTap(best); }
  }
}
