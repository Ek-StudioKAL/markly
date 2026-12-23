// Pictures, sound and video, shown by the web view itself. A picture fits the window until it is
// zoomed; then it scrolls, and can be dragged. Loaded on first use (viewer.js).
const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8, 16];
const ROOM = 24; // around the picture

/** The size an SVG has or was drawn for: one with only a viewBox has no size of its own. */
export function svgSize(src) {
  const tag = /<(?:\w+:)?svg\b(?:[^>"']|"[^"]*"|'[^']*')*>/.exec(src)?.[0] || '';
  const get = (n) => new RegExp(`\\s${n}\\s*=\\s*["']\\s*([^"']*)`).exec(tag)?.[1].trim();
  const UNIT = { '': 1, px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96 };
  const len = (v) => { const m = /^([\d.]+(?:e[+-]?\d+)?)\s*([a-z%]*)$/i.exec(v || ''); const n = m && m[1] * UNIT[m[2].toLowerCase()]; return n > 0 ? n : 0; };
  const w = len(get('width')), h = len(get('height')), box = (get('viewBox') || '').split(/[\s,]+/).map(Number);
  const bw = box[2] > 0 ? box[2] : 0, bh = box[3] > 0 ? box[3] : 0;
  if (w && h) return { w, h };
  if (bw && bh) return w ? { w, h: (w * bh) / bw } : h ? { w: (h * bw) / bh, h } : { w: bw, h: bh };
  return null;
}

export class Picture {
  constructor(src, { svg = null, dark = false, ctx, failed, decode }) {
    Object.assign(this, { src, ctx, failed, decode, dark, vector: !!svg, size: svg, k: null }); // k null: fits the window
  }
  html() { return `<div class="pic${this.dark ? ' dark' : ''}"><img alt="" draggable="false"></div>`; }
  mount(el) {
    this.el = el; this.img = el.querySelector('img'); this.box = el.closest('#mk-scroller');
    this.img.onload = () => { this.size ||= { w: this.img.naturalWidth, h: this.img.naturalHeight }; this.ready = true; this.draw(); this.ctx.status(); };
    this.img.onerror = () => this.again();
    this.img.src = this.src;
    this.seen = new ResizeObserver(() => this.k == null && this.draw());
    this.seen.observe(this.box);
    el.addEventListener('pointerdown', (e) => {
      if (e.button || e.pointerType === 'touch' || (this.box.scrollHeight <= this.box.clientHeight && this.box.scrollWidth <= this.box.clientWidth)) return;
      e.preventDefault(); this.box.focus({ preventScroll: true });
      const from = { x: e.clientX + this.box.scrollLeft, y: e.clientY + this.box.scrollTop };
      const move = (m) => { this.box.scrollLeft = from.x - m.clientX; this.box.scrollTop = from.y - m.clientY; };
      const up = () => { el.classList.remove('drag'); el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
      el.setPointerCapture(e.pointerId); el.classList.add('drag');
      el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
    });
    el.addEventListener('dblclick', () => this.set(this.k == null ? 1 : null));
  }
  /** The web view can't draw it: once, the system is asked to decode it (HEIC on an older macOS). */
  async again() {
    const { decode } = this;
    this.decode = null;
    const b = await decode?.().catch(() => null);
    if (this.gone) return;
    if (!b) { this.failed(); return; }
    this.img.src = this.src = URL.createObjectURL(b);
  }
  /** The scale that fits the window: never larger than life, except for small drawings. */
  fit() {
    const k = Math.min((this.box.clientWidth - 2 * ROOM) / this.size.w, (this.box.clientHeight - 2 * ROOM) / this.size.h);
    return Math.max(0.01, this.vector ? Math.min(k, Math.max(1, 320 / Math.max(this.size.w, this.size.h))) : Math.min(k, 1));
  }
  get scale() { return this.k ?? this.fit(); }
  draw() {
    if (!this.ready || !this.el.isConnected) return;
    const k = this.scale;
    this.img.style.width = `${Math.max(1, this.size.w * k)}px`; this.img.style.height = `${Math.max(1, this.size.h * k)}px`;
    this.img.classList.toggle('near', !this.vector && k >= 3); // pixels, not a blur
  }
  set(k) {
    if (!this.ready) return;
    const b = this.box, v = b.getBoundingClientRect();
    // the point of the picture in the middle of the window stays there (the middle of what is inside the
    // scroll bars, which may come or go with the new size)
    const mid = () => [v.left + b.clientLeft + b.clientWidth / 2, v.top + b.clientTop + b.clientHeight / 2];
    const r0 = this.img.getBoundingClientRect(), [x0, y0] = mid(), mx = (x0 - r0.left) / r0.width, my = (y0 - r0.top) / r0.height;
    this.k = k; this.draw();
    const r1 = this.img.getBoundingClientRect(), [x1, y1] = mid();
    b.scrollLeft += r1.left + mx * r1.width - x1; b.scrollTop += r1.top + my * r1.height - y1;
    this.ctx.changed();
  }
  /** For the zoom box in the toolbar. */
  zoomText() { return this.ready ? `${Math.round(this.scale * 100)}%` : ''; }
  zoom(dir) { // the zoom buttons and keys; 0 is actual size
    const k = this.scale;
    this.set(!dir ? 1 : dir > 0 ? STEPS.find((s) => s > k * 1.01) ?? STEPS[STEPS.length - 1] : STEPS.filter((s) => s < k * 0.99).pop() ?? STEPS[0]);
  }
  toggle(name) {
    if (name === 'picFit') this.set(this.k == null ? 1 : null);
    else { this.dark = !this.dark; this.el.classList.toggle('dark', this.dark); this.ctx.changed(); }
  }
  counts() {
    if (!this.ready) return [];
    const n = (x) => Math.round(x).toLocaleString();
    return [`${n(this.size.w)} × ${n(this.size.h)}${this.vector ? '' : ' pixels'}`];
  }
  destroy() { this.gone = true; this.seen?.disconnect(); if (this.src.startsWith('blob:')) URL.revokeObjectURL(this.src); }
}

const clock = (s) => { const t = Math.round(s), h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60; return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(t % 60).padStart(2, '0')}`; };
/** A video or a sound file, with the web view's own player. Nothing plays by itself. */
export class Media {
  constructor(src, { video, ctx, failed }) { Object.assign(this, { src, video, ctx, failed }); }
  html() { return `<div class="med${this.video ? '' : ' sound'}">${this.video ? '<video controls preload="metadata" playsinline></video>' : '<audio controls preload="metadata"></audio>'}</div>`; }
  mount(el) {
    this.el = el; const p = this.p = el.firstElementChild;
    p.onloadedmetadata = () => this.ctx.status();
    p.onerror = () => this.failed();
    p.src = this.src;
  }
  counts() {
    const p = this.p;
    if (!p || !Number.isFinite(p.duration)) return [];
    return [clock(p.duration), ...(p.videoWidth ? [`${p.videoWidth.toLocaleString()} × ${p.videoHeight.toLocaleString()} pixels`] : [])];
  }
  zoom() { return false; }
  destroy() { if (this.p) { this.p.onerror = null; this.p.pause(); this.p.removeAttribute('src'); this.p.load(); } }
}
