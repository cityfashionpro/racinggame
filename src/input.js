// Keyboard (PC) and on-screen touch controls (mobile), plus optional tilt steering.
export class Input {
  constructor() {
    this.keys = new Set();
    this.touch = { left: false, right: false, gas: false, brake: false };
    this.tilt = null;
    this.useTilt = false;
    this.tiltInvert = localStorage.getItem('rg-tilt-invert') === '1';
    this.onAction = () => {};
    window.addEventListener('keydown', (e) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
      if (!e.repeat) {
        const k = e.key.toLowerCase();
        if (k === 'c') this.onAction('camera');
        if (k === 'r') this.onAction('reset');
        if (k === 'm') this.onAction('map');
        if (k === 'p' || k === 'escape') this.onAction('pause');
      }
      this.keys.add(e.key.toLowerCase());
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.key.toLowerCase()));
    window.addEventListener('blur', () => { this.keys.clear(); for (const k in this.touch) this.touch[k] = false; });
  }

  bindButton(el, name) {
    const active = new Set();
    const set = () => { this.touch[name] = active.size > 0; el.classList.toggle('on', active.size > 0); };
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); active.add(e.pointerId); el.setPointerCapture?.(e.pointerId); set(); });
    const up = (e) => { active.delete(e.pointerId); set(); };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  async enableTilt() {
    try {
      if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
        const r = await DeviceOrientationEvent.requestPermission();
        if (r !== 'granted') return false;
      }
      window.addEventListener('deviceorientation', (e) => {
        // landscape: steering is the beta/gamma axis depending on orientation
        const angle = (screen.orientation && screen.orientation.angle) || window.orientation || 0;
        let v = 0;
        if (angle === 90) v = -(e.beta || 0);
        else if (angle === -90 || angle === 270) v = e.beta || 0;
        else v = -(e.gamma || 0);
        this.tilt = Math.max(-1, Math.min(1, v / 25));
      });
      this.useTilt = true;
      return true;
    } catch { return false; }
  }

  read() {
    const k = this.keys, t = this.touch;
    const left = k.has('arrowleft') || k.has('a') || t.left;
    const right = k.has('arrowright') || k.has('d') || t.right;
    const gas = k.has('arrowup') || k.has('w') || t.gas;
    const brake = k.has('arrowdown') || k.has('s') || t.brake;
    let steer = (left ? 1 : 0) - (right ? 1 : 0);
    const touch = t.left || t.right || t.gas || t.brake;
    if (this.useTilt && this.tilt !== null && !left && !right) steer = (this.tiltInvert ? 1 : -1) * this.tilt;
    return { steer, throttle: gas ? 1 : 0, brake: brake ? 1 : 0, handbrake: k.has(' '), touch };
  }
}
