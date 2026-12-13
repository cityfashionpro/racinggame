// Optional Mapillary layer (openly licensed street imagery, CC BY-SA 4.0).
// Needs a free Mapillary client access token that the player pastes into the
// settings; it is kept only in this browser (localStorage), never in the repo.
//  - map features: street lights, poles, traffic lights and billboards that
//    Mapillary detected in its photos, placed at their real positions
//  - a small corner photo of the nearest real street-level picture, to compare
const API = 'https://graph.mapillary.com';
const KEY = 'rg-mly-token';

export function getToken() { return localStorage.getItem(KEY) || ''; }
export function setToken(t) {
  t = (t || '').trim();
  if (t) localStorage.setItem(KEY, t); else localStorage.removeItem(KEY);
}

function kindOf(value) {
  if (/street-light/.test(value)) return 'lamp';
  if (/traffic-light/.test(value)) return 'signal';
  if (/utility-pole|support--pole|transformer/.test(value)) return 'pole';
  if (/billboard|advertisement/.test(value)) return 'billboard';
  return null;
}

export class Mapillary {
  constructor(onStatus = () => {}) {
    this.onStatus = onStatus;
    this.done = new Set();
    this.lastPhotoAt = 0;
    this.lastPhotoPos = null;
    this.failed = false;
  }
  get enabled() { return !!getToken() && !this.failed; }

  // Returns pseudo-nodes {id, lat, lon, tags:{mly: kind}} for World.addData.
  async featuresForTile(s, w, n, e, key) {
    if (!this.enabled || this.done.has(key)) return [];
    this.done.add(key);
    const url = `${API}/map_features?access_token=${encodeURIComponent(getToken())}` +
      `&fields=id,object_value,geometry&bbox=${w},${s},${e},${n}&limit=2000`;
    try {
      const res = await fetch(url);
      if (res.status === 401 || res.status === 403) { this.failed = true; this.onStatus('Mapillary টোকেন কাজ করছে না, সেটিংসে দেখে নাও'); return []; }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const out = [];
      for (const f of json.data || []) {
        const kind = kindOf(f.object_value || '');
        const c = f.geometry && f.geometry.coordinates;
        if (!kind || !c) continue;
        out.push({ id: 'm' + f.id, lat: c[1], lon: c[0], tags: { mly: kind } });
      }
      return out;
    } catch (err) {
      console.warn('Mapillary features failed', err);
      this.done.delete(key);
      return [];
    }
  }

  // Updates the corner photo with the nearest Mapillary image, at most every 4 s.
  async updatePhoto(lat, lon, imgEl, capEl, now) {
    if (!this.enabled || now - this.lastPhotoAt < 4000) return;
    if (this.lastPhotoPos && Math.hypot(lat - this.lastPhotoPos[0], lon - this.lastPhotoPos[1]) < 0.0002) return;
    this.lastPhotoAt = now;
    this.lastPhotoPos = [lat, lon];
    const d = 0.0006;
    const url = `${API}/images?access_token=${encodeURIComponent(getToken())}` +
      `&fields=id,thumb_256_url,captured_at,creator&bbox=${lon - d},${lat - d},${lon + d},${lat + d}&limit=10`;
    try {
      const res = await fetch(url);
      if (!res.ok) return;
      const json = await res.json();
      let best = null, bd = Infinity;
      for (const im of json.data || []) {
        if (!im.thumb_256_url) continue;
        const dd = im.captured_at ? -im.captured_at : 0; // prefer the newest photo
        if (dd < bd) { bd = dd; best = im; }
      }
      if (!best) return;
      const u = new URL(best.thumb_256_url);
      if (u.protocol !== 'https:') return;
      imgEl.src = u.href;
      const who = best.creator && best.creator.username ? best.creator.username : 'Mapillary';
      const when = best.captured_at ? new Date(best.captured_at).getFullYear() : '';
      capEl.textContent = `আসল ছবি: ${who}${when ? ', ' + when : ''} · Mapillary CC BY-SA`;
    } catch { /* ignore */ }
  }
}
