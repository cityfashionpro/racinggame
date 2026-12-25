// লুডু আড্ডা: the board, drawn in SVG (1 unit = 1 square of the 15x15 grid).
import { COLORS, START, HOME, LAST_TRACK, absPos, isSafeAbs, walkHomeMs } from './rules.js?v=82';
import { emblem } from './closet.js?v=82';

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
    // v67: the board is drawn once; the pieces, hints and effects move on a second picture laid over it,
    // so a moving piece never makes the phone redraw the whole board (that made the game stutter)
    const stack = this.stack = document.createElement('div');
    stack.className = 'board-stack';
    if (svg.parentNode) { svg.parentNode.insertBefore(stack, svg); stack.appendChild(svg); }
    const top = this.top = document.createElementNS(NS, 'svg');
    top.setAttribute('viewBox', '-0.25 -0.25 15.5 15.5');
    top.setAttribute('class', 'board-top');
    stack.appendChild(top);
    this.rot = el('g', {}, svg);
    this.rot2 = el('g', {}, top);
    this.rotation = 0;
    this.glowLayer = el('g', { 'pointer-events': 'none' }, this.rot2);
    this.drawStatic();
    this.hintLayer = el('g', {}, this.rot2);
    this.tokenLayer = el('g', {}, this.rot2);
    this.fxLayer = el('g', { 'pointer-events': 'none' }, this.rot2);
    this.topLayer = el('g', { 'pointer-events': 'none' }, top);   // drawn the way the screen faces, not turned with the board
    this.tokens = {}; // color -> [g]
    this.shown = {};  // color -> displayed positions
    this.colors = [];
    this.onTap = null;
    top.addEventListener('pointerdown', e => { if (this.capturing) { this.skip = true; return; } this.pointer(e); });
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
      el('rect', { x: ox + 0.08, y: oy + 0.08, width: 5.84, height: 5.84, rx: 0.55, fill: 'none', stroke: '#ffffff', 'stroke-width': 0.16, class: 'yard-glow', 'data-color': c }, this.glowLayer);
      // little lotus mark in the yard corner
      el('path', { d: starPath(ox + 0.55, oy + 0.55, 0.28, 0.12), fill: '#ffffff88' }, g);
    }
    // centre home
    const tri = { red: '6,6 6,9 7.5,7.5', green: '6,6 9,6 7.5,7.5', yellow: '9,6 9,9 7.5,7.5', blue: '6,9 9,9 7.5,7.5' };
    for (const c of COLORS) el('polygon', { points: tri[c], fill: PAL[c].main, stroke: '#fffaf0', 'stroke-width': 0.05 }, g);
    el('circle', { cx: 7.5, cy: 7.5, r: 0.42, fill: '#fffaf0' }, g);
    el('path', { d: starPath(0, 0, 0.3, 0.13), fill: '#e0a92c', transform: 'translate(7.5 7.5)' }, g);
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
    this.rot2.setAttribute('transform', `rotate(${this.rotation * 90} 7.5 7.5)`);
  }

  // screen corner (0 TL,1 TR,2 BR,3 BL) where a colour's yard shows
  screenCorner(color) { return (CORNER[color] + this.rotation) % 4; }

  makeToken(color, i) {
    const g = el('g', { class: 'token' }, this.tokenLayer);
    const inner = el('g', {}, g);
    el('ellipse', { cx: 0.04, cy: 0.3, rx: 0.36, ry: 0.13, fill: '#00000040' }, inner);
    el('path', { d: 'M-0.34 0.26 Q-0.36 -0.02 -0.17 -0.12 A0.24 0.24 0 1 1 0.17 -0.12 Q0.36 -0.02 0.34 0.26 Q0 0.4 -0.34 0.26 Z', fill: `url(#tok-${color})`, stroke: PAL[color].dark, 'stroke-width': 0.05 }, inner);
    el('circle', { cx: 0, cy: -0.27, r: 0.1, fill: '#ffffffaa' }, inner);
    g.badge = el('g', { class: 'badge' }, inner);   // v42: the badge the player wears
    g.badge.innerHTML = emblem(this.skins && this.skins[color]);
    g.inner = inner;
    g.dataset.color = color;
    g.dataset.i = i;
    return g;
  }

  /** v42: the badge a colour's tokens wear (looks only) */
  setSkin(color, id) {
    this.skins = this.skins || {};
    if ((this.skins[color] || '') === (id || '')) return;
    this.skins[color] = id || '';
    for (const g of (this.tokens && this.tokens[color]) || []) if (g.badge) g.badge.innerHTML = emblem(id);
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
    this.rot2.querySelectorAll('.yard-glow').forEach(r => r.classList.toggle('on', r.dataset.color === color));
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
  async animateTo(state, { stepMs = 160, onStep, onCapture, onHiss, onRetreat, onHome } = {}) {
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
            // one cobra, one move: up out of the ground beside the pawn, strike, back down
            await this.cobra(victims[0].cg, {
              mover: g, onHiss, onRetreat,
              onBite: () => {
                onCapture && onCapture();
                const [bx, by] = victims[0].cg.pos;
                this.burst(bx, by, PAL[victims[0].cp.color].main, 22);
                this.burst(bx, by, '#ffffff', 10, true);
                for (const v of victims) v.cg.classList.add('bitten');
              },
            });
          } else onCapture && onCapture();
          this.tween(g, g.pos, cur, 180, 0.1);   // the capturer settles back on its square
          // the bitten pawns hurry back home along the track while the cobra sinks away
          await Promise.all(victims.map(({ cp, cg, at }) => this.walkHome(cg, cp.color, cp.token, at)));
        } finally { this.capturing = false; this.skip = false; }
      }
      // v74: a pair split beside an opponent: the piece left behind is cut and walks home
      if (ev.lost && ev.lost.length) {
        const left = ev.lost.map(cp => ({ cp, cg: this.tokens[cp.color] && this.tokens[cp.color][cp.token], at: this.shown[cp.color] ? this.shown[cp.color][cp.token] : -1 })).filter(v => v.cg && v.cg.pos);
        for (const v of left) { const [bx, by] = v.cg.pos; this.burst(bx, by, PAL[v.cp.color].main, 16); v.cg.classList.add('bitten'); }
        onCapture && onCapture();
        await Promise.all(left.map(({ cp, cg, at }) => this.walkHome(cg, cp.color, cp.token, at)));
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
  async walkHome(cg, color, token, from) {
    const pts = [cg.pos];
    if (from > 0 && from <= LAST_TRACK) for (let p = from - 1; p >= 0; p--) pts.push(spot(color, p, token));
    pts.push(spot(color, -1, token));
    this.shown[color][token] = -1;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // v39: a slow, clear walk back, hop by hop, so everyone sees the cut pawn going home:
    // about 150 ms a square, 1 to 6 seconds however far (a tap on the board hurries it)
    const n = pts.length - 1, total = reduce ? 1 : walkHomeMs(n);
    const main = (PAL[color] || {}).main || '#fff';
    const trail = (x, y) => {   // a faint footprint on each square it passes, fading away
      if (reduce || this.skip) return;
      const c = el('circle', { cx: x, cy: y, r: 0.26, fill: main, opacity: 0.5 }, this.fxLayer);
      this.frames(900, k => { c.setAttribute('opacity', 0.5 * (1 - k)); c.setAttribute('r', 0.26 + 0.12 * k); }).then(() => c.remove());
    };
    // the last hop (into the yard) is longer, so it gets a bigger share of the time
    const w = pts.slice(1).map((_, i) => i === n - 1 ? 3 : 1), sum = w.reduce((s, x) => s + x, 0);
    const cum = [0]; w.forEach(x => cum.push(cum[cum.length - 1] + x / sum));
    let i = 0;
    await this.frames(total, k => {
      const e = k < 1 ? (k < 0.08 ? k * k / 0.16 : k - 0.04) / 0.96 : 1;   // a steady walk after a short start
      while (i < n - 1 && e > cum[i + 1]) { i++; trail(pts[i][0], pts[i][1]); }
      const f = Math.min(1, Math.max(0, (e - cum[i]) / (cum[i + 1] - cum[i])));
      const [x0, y0] = pts[i], [x1, y1] = pts[i + 1];
      const hop = Math.sin(Math.PI * f) * (i === n - 1 ? 0.8 : 0.32);
      this.place(cg, x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, 1, hop);
    });
    this.place(cg, pts[n][0], pts[n][1]);
    cg.classList.remove('bitten');
    if (!reduce) this.burst(pts[n][0], pts[n][1], main, 8);   // a little puff as it lands in the yard
    await this.squash(cg, 140);
  }

  /**
   * The one capture animation: the two pawns on the square step apart, a cobra
   * bursts out of the capturing pawn, grows big towards the player with its hood
   * spread, strikes the pawn and sinks back down. Resolves at the bite; the
   * cobra leaves on its own (this.cobraGone) while the pawn walks home.
   * Tapping the board hurries every part along.
   */
  async cobra(target, { mover = null, onHiss, onBite, onRetreat } = {}) {
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const T = reduce ? 0.3 : 0.65;   // v67: the cobra strikes faster (it took 1.6 s), so a captured piece is home within 3 s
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
    if (this.cobraRoot) { this.cobraRoot.remove(); this.cobraRoot = null; }   // never two cobras at once
    const ease = k => k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
    const back = k => 1 + 2.2 * Math.pow(k - 1, 3) + 1.2 * Math.pow(k - 1, 2);   // overshoots a little, then settles
    // the two pawns share a square: step them apart, the capturer to one side, the pawn being cut to the other
    const screenRight = (() => { const [x, y] = this.fromScreen([8.5, 7.5]); return [x - 7.5, y - 7.5]; })();
    const here = this.toScreen(target.pos), side = here[0] < 7.5 ? 1 : -1;   // the pawn being cut moves towards the middle
    const vFrom = target.pos, vTo = [vFrom[0] + side * 0.36 * screenRight[0], vFrom[1] + side * 0.36 * screenRight[1]];
    const mFrom = mover ? mover.pos : vFrom, mTo = [mFrom[0] - side * 0.36 * screenRight[0], mFrom[1] - side * 0.36 * screenRight[1]];
    this.tokenLayer.appendChild(target);
    if (mover) this.tokenLayer.appendChild(mover);
    await this.frames(160 * T, k => {
      const e = 1 - Math.pow(1 - k, 3);
      this.place(target, vFrom[0] + (vTo[0] - vFrom[0]) * e, vFrom[1] + (vTo[1] - vFrom[1]) * e, 0.94);
      if (mover) this.place(mover, mFrom[0] + (mTo[0] - mFrom[0]) * e, mFrom[1] + (mTo[1] - mFrom[1]) * e, 1.04);
    });
    const tgt = this.toScreen(target.pos);
    // v33: it comes up out of the middle of the capturing player's home yard (the big corner square),
    // rears up between the yard and the pawn, then stretches across and strikes
    const yc = mover && mover.dataset.color;
    const yard = yc ? [0, 1, 2, 3].map(t => spot(yc, -1, t)).reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]) : null;
    const src = this.toScreen(yard || (mover ? mover.pos : target.pos)), bx = src[0], by = src[1] + (yard ? 0 : -0.42);
    const top = yard
      ? [bx + (tgt[0] - bx) * 0.38, Math.max(1.7, Math.min(by, tgt[1]) - 2.6)]
      : [bx + (7.5 - bx) * 0.12, Math.max(2.4, by - 3.8)];   // where the head rears to: high above the pawns
    const root = this.cobraRoot = el('g', { 'pointer-events': 'none' }, this.topLayer);
    const hole = el('ellipse', { cx: bx, cy: by, rx: 0, ry: 0, fill: 'url(#cobraHole)' }, root);
    const shadow = el('ellipse', { cx: bx, cy: by + 0.1, rx: 0, ry: 0, fill: '#000', opacity: 0.25 }, root);
    const body = el('path', { fill: 'none', stroke: 'url(#cobraSkin)', 'stroke-width': 0.9, 'stroke-linecap': 'round' }, root);
    const belly = el('path', { fill: 'none', stroke: '#ecdda8', 'stroke-width': 0.3, 'stroke-linecap': 'round', opacity: 0.9 }, root);
    const bands = el('path', { fill: 'none', stroke: '#1d1406', 'stroke-width': 0.92, 'stroke-dasharray': '0.08 0.45', opacity: 0.45 }, root);
    const head = el('g', {}, root);
    const hood = el('g', {}, head);
    el('path', { d: 'M0 -0.2 C -0.95 -0.55, -1.05 0.55, -0.35 1.15 L0 1.25 L0.35 1.15 C 1.05 0.55, 0.95 -0.55, 0 -0.2 Z', fill: 'url(#cobraHood)', stroke: '#1d1406', 'stroke-width': 0.07 }, hood);
    el('path', { d: 'M-0.28 0.35 Q 0 0.15 0.28 0.35 Q 0.18 0.62 0 0.55 Q -0.18 0.62 -0.28 0.35 Z', fill: 'none', stroke: '#1d1406', 'stroke-width': 0.07 }, hood);   // spectacle mark
    for (const sx of [-1, 1]) el('path', { d: `M${0.12 * sx} 0.05 C ${0.55 * sx} 0.1, ${0.7 * sx} 0.55, ${0.3 * sx} 1.08`, fill: 'none', stroke: '#3a2a0e', 'stroke-width': 0.05, opacity: 0.7 }, hood);
    const face = el('g', { transform: 'translate(0 -0.12) scale(1.55)' }, head);
    el('path', { d: 'M-0.32 -0.05 C -0.36 -0.5, 0.36 -0.5, 0.32 -0.05 C 0.28 0.22, -0.28 0.22, -0.32 -0.05 Z', fill: '#7a6228', stroke: '#1d1406', 'stroke-width': 0.04 }, face);
    const eyes = [];
    for (const sx of [-1, 1]) {
      eyes.push(el('ellipse', { cx: 0.15 * sx, cy: -0.16, rx: 0.08, ry: 0.06, fill: '#f5a400' }, face));
      el('ellipse', { cx: 0.15 * sx, cy: -0.16, rx: 0.022, ry: 0.055, fill: '#111' }, face);
    }
    const mouth = el('g', {}, face);
    el('path', { d: 'M-0.2 0.06 Q 0 0.42 0.2 0.06 Z', fill: '#c0283c' }, mouth);
    el('path', { d: 'M-0.1 0.07 L -0.07 0.24 L -0.04 0.07 Z M0.1 0.07 L 0.07 0.24 L 0.04 0.07 Z', fill: '#fff' }, mouth);
    const tongue = el('path', { d: 'M0 0.12 L0 0.5 M0 0.5 L-0.07 0.6 M0 0.5 L0.07 0.6', stroke: '#e0304a', 'stroke-width': 0.035, fill: 'none', 'stroke-linecap': 'round' }, face);

    let hx = bx, hy = by, size = 0.4, hoodS = 0.1, ang = 0, open = 0, tng = 0, glow = 0;
    const draw = () => {
      // an S-shaped neck from the hole up to the head
      const mx = (bx + hx) / 2, my = (by + hy) / 2, sw = Math.min(1, Math.hypot(hx - bx, hy - by) / 3) * 0.8;
      const d = `M${bx} ${by} C ${bx - sw} ${by - 0.6}, ${mx + sw} ${my + 0.3}, ${mx} ${my} S ${hx - 0.3 * sw} ${hy + 0.9}, ${hx} ${hy}`;
      body.setAttribute('d', d); belly.setAttribute('d', d); bands.setAttribute('d', d);
      body.setAttribute('stroke-width', 0.55 + 0.45 * size / 1.9);
      head.setAttribute('transform', `translate(${hx} ${hy}) rotate(${ang}) scale(${size})`);
      hood.setAttribute('transform', `scale(${hoodS} 1)`);
      mouth.setAttribute('transform', `scale(1 ${0.2 + open})`);
      tongue.setAttribute('opacity', tng);
      for (const e of eyes) e.setAttribute('fill', glow > 0.5 ? '#ff3b1f' : '#f5a400');
    };
    draw();
    // the camera leans in on the pawn a little while the cobra is up
    const svgSt = this.stack.style, cam = !reduce;
    if (cam) svgSt.transformOrigin = `${((tgt[0] + 0.25) / 15.5) * 100}% ${((tgt[1] + 0.25) / 15.5) * 100}%`;
    const setCam = z => { if (cam) svgSt.transform = z ? `perspective(900px) rotateX(${10 * z}deg) scale(${1 + 0.22 * z})` : ''; };

    // 1. the ground in the middle of the yard opens and the cobra bursts out of it (0.12 s)
    const mc = mover ? (PAL[mover.dataset.color] || {}).main : null;
    this.burst(...this.fromScreen([bx, by]), mc || '#c3a356', 10);
    await this.frames(120 * T, k => { const e = ease(k); hole.setAttribute('rx', 0.32 * e); hole.setAttribute('ry', 0.13 * e); });
    onHiss && onHiss();
    // 2. it shoots up and grows big towards the player, hood spreading, swaying (0.45 s)
    await this.frames(450 * T, k => {
      const e = back(k);
      hx = bx + (top[0] - bx) * e + Math.sin(k * Math.PI * 2) * 0.35 * (1 - k);
      hy = by + (top[1] - by) * e;
      size = 0.4 + 1.5 * Math.min(1, e); hoodS = 0.1 + 0.9 * Math.min(1, k * 1.5);
      tng = (Math.sin(k * Math.PI * 6) + 1) / 2; ang = Math.sin(k * Math.PI * 2.5) * 9;
      shadow.setAttribute('rx', 0.5 * Math.min(1, e)); shadow.setAttribute('ry', 0.16 * Math.min(1, e));
      setCam(ease(k));
      draw();
    });
    // 3. it rears back and opens its mouth, eyes flashing (0.2 s)
    let toT = Math.atan2(tgt[1] - top[1], tgt[0] - top[0]) * 180 / Math.PI + 90; if (toT > 180) toT -= 360;   // the face (up in its drawing) turns to the pawn
    await this.frames(200 * T, k => { const e = ease(k); hy = top[1] - 0.4 * e; size = 1.9 + 0.2 * e; ang = toT * 0.3 * e; open = 0.9 * e; tng = 0; glow = e; draw(); });
    // 4. strike (0.12 s)
    const s0 = [hx, hy];
    await this.frames((yard ? 170 : 120) * T, k => { const e = k * k; hx = s0[0] + (tgt[0] - s0[0]) * e; hy = s0[1] + (tgt[1] - 0.35 - s0[1]) * e; ang = toT * (0.3 + 0.7 * e); size = 2.1 - 0.7 * e; draw(); });
    open = 0.15; glow = 0; draw();
    onBite && onBite();
    // 5. let go and sink back into the hole while the pawn walks home (0.45 s, not waited for)
    this.cobraGone = (async () => {
      await this.frames(110 * T, k => { size = 1.4 + 0.08 * Math.sin(k * Math.PI); draw(); });
      onRetreat && onRetreat();
      const s1 = [hx, hy];
      await this.frames(330 * T, k => {
        const e = k * k;
        hx = s1[0] + (bx - s1[0]) * e; hy = s1[1] + (by - s1[1]) * e;
        size = 1.4 - 1.1 * e; hoodS = 1 - 0.9 * e; ang = toT * (1 - e); open = 0.15 * (1 - k);
        shadow.setAttribute('rx', 0.5 * (1 - e)); setCam(1 - ease(k));
        draw();
      });
      setCam(0); svgSt.transformOrigin = '';
      await this.frames(90 * T, k => { hole.setAttribute('rx', 0.32 * (1 - k)); hole.setAttribute('ry', 0.13 * (1 - k)); });
      root.remove();
      if (this.cobraRoot === root) this.cobraRoot = null;
    })();
  }

  /** screen-layer point back to board units (the opposite of toScreen) */
  fromScreen([x, y]) {
    const a = -this.rotation * Math.PI / 2, c = Math.cos(a), si = Math.sin(a), dx = x - 7.5, dy = y - 7.5;
    return [7.5 + dx * c - dy * si, 7.5 + dx * si + dy * c];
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
    const pt = this.top.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(this.rot2.getScreenCTM().inverse());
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
