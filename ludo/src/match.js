// Auto match: strangers find each other without a server of our own.
// Each mode has a few well-known "door" ids on the PeerJS signalling server.
// A room that wants players holds one door. A searcher knocks on every door
// of its mode and joins the room that is closest to full.

export const DOORS = 6;
export const doorId = (prefix, mode, n) => `${prefix}mm-${mode}-${n}`;
const NET_ERR = new Set(['network', 'server-error', 'socket-error', 'socket-closed']);

/** Knock on doors 0..below-1. Resolves {code, free, n}, null, or {error:'net'}. */
export function probe(Peer, opts, prefix, mode, { below = DOORS, waitMs = 3500 } = {}) {
  return new Promise(resolve => {
    let peer;
    try { peer = new Peer(opts); } catch { resolve({ error: 'net' }); return; }
    const found = [];
    let done = false, answered = 0;
    const finish = (extra = null) => {
      if (done) return;
      done = true;
      clearTimeout(hard);
      setTimeout(() => { try { peer.destroy(); } catch {} }, 200);
      if (extra) { resolve(extra); return; }
      found.sort((a, b) => a.free - b.free || a.n - b.n);
      resolve(found[0] || null);
    };
    const count = () => { answered++; if (answered >= below) finish(); };
    const hard = setTimeout(() => finish(found.length ? null : { error: 'net' }), waitMs + 6000);
    peer.on('open', () => {
      for (let n = 0; n < below; n++) {
        const c = peer.connect(doorId(prefix, mode, n), { reliable: true, serialization: 'json' });
        let got = false;
        c.on('open', () => { try { c.send({ t: 'knock' }); } catch {} });
        c.on('data', m => {
          if (got) return;
          got = true;
          if (m && m.t === 'door' && m.mode === mode && typeof m.code === 'string' && /^[A-Z0-9]{5}$/.test(m.code) && (m.free | 0) > 0) {
            found.push({ n, code: m.code, free: m.free | 0 });
          }
          try { c.close(); } catch {}
          count();
        });
        c.on('error', () => {});
      }
      if (below === 0) finish();
      setTimeout(() => finish(), waitMs);
    });
    peer.on('error', e => {
      if (e && e.type === 'peer-unavailable') count();
      else if (e && NET_ERR.has(e.type)) finish({ error: 'net' });
    });
  });
}

/** Holds the lowest free door of a mode and answers knocks with info(). */
export class Door {
  constructor(Peer, opts, prefix, mode, info) {
    Object.assign(this, { Peer, opts, prefix, mode, info, n: 0, dead: false, peer: null });
    this.open();
  }
  open() {
    if (this.dead) return;
    if (this.n >= DOORS) { this.n = 0; this.retryT = setTimeout(() => this.open(), 5000); return; }
    let p;
    try { p = this.peer = new this.Peer(doorId(this.prefix, this.mode, this.n), this.opts); } catch { return; }
    p.on('connection', c => {
      c.on('data', m => {
        if (!m || m.t !== 'knock') return;
        const i = this.info() || {};
        try { c.send({ t: 'door', mode: this.mode, code: i.code || '', free: i.free | 0 }); } catch {}
        setTimeout(() => { try { c.close(); } catch {} }, 1500);
      });
      c.on('error', () => {});
    });
    p.on('error', e => {
      if (this.dead || this.peer !== p) return;
      if (e && e.type === 'unavailable-id') { try { p.destroy(); } catch {} this.n++; this.open(); }
    });
    p.on('disconnected', () => { if (!this.dead && this.peer === p) setTimeout(() => { try { p.reconnect(); } catch {} }, 1500); });
  }
  destroy() { this.dead = true; clearTimeout(this.retryT); try { this.peer && this.peer.destroy(); } catch {} }
}
