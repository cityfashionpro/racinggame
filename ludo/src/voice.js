// Voice chat for online rooms, over PeerJS media calls (WebRTC audio).
// Star layout: every player calls the host. The host hears each player
// through an <audio> element and sends each player a mix of everyone else
// (host microphone + the other players), made with Web Audio.
// Everyone sends a stream from the start (silent until the mic is turned on),
// so the microphone permission is asked only when a player taps the mic.
import { audioCtx } from './audio.js?v=21';

const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false };

function playEl(stream, vol) {
  const el = new Audio();
  el.autoplay = true; el.playsInline = true; el.srcObject = stream; el.volume = vol;
  el.setAttribute('playsinline', '');
  el.play().catch(() => {});
  return el;
}

class Base {
  constructor(onState) {
    this.onState = onState || (() => {});
    this.mic = null; this.micOn = false; this.speaker = true; this.vol = 1;
    this.els = new Set();
    const a = audioCtx();
    this.a = a;
    this.micGain = a.createGain(); this.micGain.gain.value = 0;
  }
  // returns true when the mic is now on
  async setMic(on) {
    if (on && !this.mic) {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) throw new Error('nomic');
      this.mic = await navigator.mediaDevices.getUserMedia(MIC);
      this.a.createMediaStreamSource(this.mic).connect(this.micGain);
    }
    this.micOn = !!on && !!this.mic;
    this.micGain.gain.setTargetAtTime(this.micOn ? 1 : 0, this.a.currentTime, 0.02);
    if (this.mic) this.mic.getAudioTracks().forEach(t => { t.enabled = this.micOn; });
    this.onState();
    return this.micOn;
  }
  setSpeaker(on) { this.speaker = on; this.els.forEach(el => { el.muted = !on; }); this.onState(); }
  setVolume(v) { this.vol = v; this.els.forEach(el => { el.volume = v; }); }
  addEl(stream) { const el = playEl(stream, this.vol); el.muted = !this.speaker; this.els.add(el); return el; }
  dropEl(el) { if (!el) return; try { el.pause(); el.srcObject = null; } catch {} this.els.delete(el); }
  // browsers block sound until a tap; call this from a tap handler
  resume() { this.els.forEach(el => el.play().catch(() => {})); }
  stopMic() { if (this.mic) this.mic.getTracks().forEach(t => t.stop()); this.mic = null; this.micOn = false; }
}

export class VoiceHost extends Base {
  constructor(peer, onState) {
    super(onState);
    this.peer = peer; this.clients = new Map(); // pid -> { call, dest, src, el, stream }
    this.onCall = call => this.answer(call);
    peer.on('call', this.onCall);
  }
  answer(call) {
    const pid = String((call.metadata && call.metadata.pid) || call.peer).slice(0, 24);
    const old = this.clients.get(pid); if (old) this.drop(pid, old);
    const dest = this.a.createMediaStreamDestination();
    this.micGain.connect(dest);
    for (const c of this.clients.values()) if (c.src) c.src.connect(dest);
    const c = { call, dest, src: null, el: null };
    this.clients.set(pid, c);
    call.answer(dest.stream);
    call.on('stream', rs => {
      if (c.el) return;
      c.el = this.addEl(rs); // also makes Chrome pass the remote audio to Web Audio
      const g = this.a.createGain();
      this.a.createMediaStreamSource(rs).connect(g);
      c.src = g;
      for (const [p, o] of this.clients) if (p !== pid) g.connect(o.dest);
      this.onState();
    });
    const end = () => { if (this.clients.get(pid) === c) this.drop(pid, c); };
    call.on('close', end); call.on('error', end);
  }
  drop(pid, c) {
    try { c.call.close(); } catch {}
    try { c.src && c.src.disconnect(); } catch {}
    this.dropEl(c.el);
    this.clients.delete(pid);
    this.onState();
  }
  connected() { return [...this.clients.values()].filter(c => c.el).length; }
  destroy() {
    try { this.peer.off('call', this.onCall); } catch {}
    for (const [p, c] of this.clients) this.drop(p, c);
    this.stopMic();
  }
}

export class VoiceClient extends Base {
  constructor(peer, hostId, pid, onState) {
    super(onState);
    this.peer = peer; this.hostId = hostId; this.pid = pid; this.dead = false; this.call = null; this.el = null;
    this.dest = this.a.createMediaStreamDestination();
    this.micGain.connect(this.dest);
    this.dial();
  }
  dial() {
    if (this.dead) return;
    let call;
    try { call = this.peer.call(this.hostId, this.dest.stream, { metadata: { pid: this.pid } }); } catch { call = null; }
    if (!call) { this.retry(); return; }
    this.call = call;
    call.on('stream', rs => { if (this.call !== call) return; this.dropEl(this.el); this.el = this.addEl(rs); this.onState(); });
    const end = () => { if (this.call !== call) return; this.call = null; this.dropEl(this.el); this.el = null; this.onState(); this.retry(); };
    call.on('close', end); call.on('error', end);
  }
  retry() { if (!this.dead) { clearTimeout(this.rt); this.rt = setTimeout(() => this.dial(), 4000); } }
  connected() { return this.el ? 1 : 0; }
  destroy() { this.dead = true; clearTimeout(this.rt); try { this.call && this.call.close(); } catch {} this.dropEl(this.el); this.stopMic(); }
}
