// The graph view of a JSON, YAML or TOML file (lazy chunk with graph.css, loaded when Graph is chosen).
// The value tree (jsontree.js, yamltree.js, tomltree.js) becomes boxes: every object and array is one box, its entries are rows,
// and a row that holds another object or array has an edge to that box. The layout (below, no DOM)
// puts the boxes left to right; the view draws only those in the window as plain HTML, with one SVG
// layer for the edges, and pans and zooms with a CSS transform. The first half is pure and tested.
import { parseTree, pathOf, indexPath, nodeAt } from './jsontree.js';

export { parseTree, pathOf, indexPath, nodeAt };

/** Sizes in px at 100%. Text is fixed-width, so a box's width follows from the characters in it. */
export const GEO = { HEAD: 34, ROW: 24, PAD: 12, GAPX: 64, GAPY: 18, CW: 7.2, PAGE: 50, KEYMAX: 22, VALMAX: 36, MINW: 132 };
const { HEAD, ROW, PAD, GAPX, GAPY, CW, PAGE } = GEO;
const SLACK = 2; // older WebKit draws text a fraction of a pixel wider than CW a letter, which would cut it with “…”
/** Above this many boxes the graph opens with everything deeper than the third level folded. */
export const AUTO_FOLD = 600;
export const MAX_BOXES = 20000;
const PORT = 15;      // how far down a box its edge arrives: the middle of the header's band
const HUES = 6;       // colours for the branches of the first box (graph.css)
const DOM_MAX = 1200; // boxes in the DOM at most, however far out the view is
const LOD_K = 0.32;   // below this scale boxes are drawn as plain blocks

// ---------------------------------------------------------------- text of a row
const WIDE_RE = '[\\u1100-\\u115f\\u2e80-\\ua4cf\\uac00-\\ud7a3\\uf900-\\ufaff\\ufe30-\\ufe6f\\uff00-\\uff60\\uffe0-\\uffe6]';
const WIDE = new RegExp(WIDE_RE, 'g'), HAS_WIDE = new RegExp(WIDE_RE);
const clip = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
/** How many characters wide `s` is drawn: emoji and CJK take two. */
export const cells = (s) => { s = s.slice(0, 120); return HAS_WIDE.test(s) ? s.length + (s.match(WIDE)?.length || 0) : s.length; };
export const keyText = (n) => clip(String(n.key ?? ''), 200);
// Quotes only where the text could be taken for another type, or for nothing.
const LOOKS = /^$|^\s|\s$|^[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?$|^(?:true|false|null)$/i;
const HEX = /^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i, URL_RE = /^https?:\/\/\S+$/i;
export function valueText(n) {
  if (n.kind === 'scalar') {
    if (n.type !== 'string') return clip(n.text, 80);
    const s = clip(n.text.replace(/\s*\n\s*/g, ' ↵ '), 200);
    return LOOKS.test(n.text) ? `"${s}"` : s;
  }
  if (!n.kids.length) return n.kind === 'object' ? '{}' : '[]';
  return itemName(n) || `${n.tag ? `${n.tag} ` : ''}${n.kind === 'object' ? `{${n.kids.length}}` : `[${n.kids.length}]`}`;
}
const NAMES = ['name', 'title', 'label', 'displayName', 'id', 'key', 'slug', 'code'];
/** What an object in a list is called: its name or title, else its first short text. '' when it has none. */
export function itemName(n) {
  if (n.name !== undefined) return n.name;
  const ok = (k) => k.kind === 'scalar' && k.type === 'string' && k.text.trim() && k.text.length <= 40 && !/[\r\n]/.test(k.text);
  if (n.kind !== 'object' || n.parent?.kind !== 'array') return (n.name = '');
  const kid = NAMES.map((name) => n.kids.find((k) => k.key === name && ok(k))).find(Boolean) ||
    n.kids.slice(0, 12).find((k) => ok(k) && !LOOKS.test(k.text) && !HEX.test(k.text) && !URL_RE.test(k.text));
  return (n.name = kid ? kid.text : '');
}
const CHIP = 12, CHIP_GAP = 4; // px around a chip's text, and between chips
const chipsWidth = (n) => n.kids.reduce((w, k) => w + cells(valueText(k)) * CW + CHIP + CHIP_GAP, -CHIP_GAP);
/** A short list of plain values is shown in its row, as chips, and has no box of its own. */
export function inRow(n) {
  return (n.inRow ??= n.kind === 'array' && !n.tag && !!n.parent && n.kids.length > 0 && n.kids.length <= 12 && n.kids.every((k) => k.kind === 'scalar') && chipsWidth(n) <= GEO.VALMAX * CW);
}
const marked = (n) => n.type === 'boolean' || (n.type === 'string' && HEX.test(n.text)); // has a dot or a swatch before it
const valueCells = (n) => (inRow(n) ? chipsWidth(n) / CW : cells(valueText(n)) + (marked(n) ? 2.6 : 0));
const hasBox = (n) => n.kind !== 'scalar' && n.kids.length > 0 && !inRow(n);
/** The value whose row shows `n`: itself, or the list it is a chip of. */
const rowOf = (n) => (n.parent && inRow(n.parent) ? n.parent : n);
/** The words at the top of a box. */
function boxTitle(n, file) {
  if (!n.parent) return file || 'Root';
  if (n.parent.kind !== 'array') return keyText(n);
  return itemName(n) || `${typeof n.parent.key === 'string' ? `${clip(n.parent.key, 30)} ` : ''}[${n.key}]`;
}
const count = (n) => (n.kind === 'scalar' ? 'Value' : `${n.kids.length.toLocaleString('en')} ${n.kids.length === 1 ? (n.kind === 'object' ? 'key' : 'item') : (n.kind === 'object' ? 'keys' : 'items')}`);

// ---------------------------------------------------------------- state and layout
/** Which boxes start folded: all below the third level when the file has many boxes. */
export function initialState(model) {
  const st = { collapsed: new Set(), shown: new Map() };
  if (model.boxes > AUTO_FOLD) foldBelow(model.root, st.collapsed, 3, 0);
  return st;
}
function foldBelow(n, set, depth, d) {
  if (!hasBox(n)) return;
  if (d >= depth) set.add(n.id);
  for (const k of n.kids) foldBelow(k, set, depth, d + 1);
}
/** Folds every box but the first one's rows (`collapsed`), or opens all (null). */
export function collapseAll(root) { const s = new Set(); foldBelow(root, s, 1, 0); return s; }

/**
 * Lays the boxes out left to right. `st` = { collapsed: Set of value ids, shown: Map of id -> rows
 * shown }. Resolves to { boxes (parents before children), byId, width, height }. A box is placed in
 * the middle of the band of its children, bands never overlap, so neither do boxes.
 */
export function layout(root, st = {}, file = '') {
  const collapsed = st.collapsed || new Set(), shown = st.shown || new Map();
  const boxes = [], byId = new Map();
  let branch = 0;
  function make(n, parent, row, depth) {
    const rows = n.kind === 'scalar' ? [n] : n.kids.slice(0, shown.get(n.id) ?? PAGE);
    const b = { n, id: n.id, depth, parent, row, rows, more: n.kind === 'scalar' ? 0 : n.kids.length - rows.length, rowBox: [], kids: [], x: 0, y: 0, w: 0, h: 0, band: 0, K: 0, hue: -1 };
    // each branch of the first box has its colour; the items of a list are alike, and share one
    if (parent) b.hue = parent.parent ? parent.hue : root.kind === 'array' ? 0 : branch++ % HUES;
    boxes.push(b); byId.set(n.id, b);
    let kc = 0, vc = 0, chev = false;
    rows.forEach((r, i) => {
      kc = Math.max(kc, n.kind === 'scalar' ? 5 : cells(keyText(r)));
      vc = Math.max(vc, valueCells(r));
      let cb = null;
      if (hasBox(r)) { chev = true; if (!collapsed.has(r.id)) { cb = make(r, b, i, depth + 1); b.kids.push(cb); } }
      b.rowBox.push(cb);
    });
    b.K = Math.min(GEO.KEYMAX, kc) * CW + SLACK;
    b.w = Math.ceil(Math.max(GEO.MINW, 2 * PAD + b.K + 14 + Math.min(GEO.VALMAX, vc) * CW + SLACK + (chev ? 8 : 0), 2 * PAD + Math.min(30, cells(boxTitle(n, file))) * 7.4 + 12 + cells(count(n)) * 6.2));
    b.h = HEAD + (rows.length + (b.more ? 1 : 0)) * ROW + 8;
    b.band = Math.max(b.h + GAPY, b.kids.reduce((s, k) => s + k.band, 0));
    return b;
  }
  const top = make(root, null, -1, 0);
  let width = 0;
  (function place(b, x, t) {
    b.x = x; b.y = Math.round(t + (b.band - b.h) / 2);
    width = Math.max(width, x + b.w);
    const sum = b.kids.reduce((s, k) => s + k.band, 0);
    let y = t + (b.band - sum) / 2;
    for (const k of b.kids) { place(k, x + b.w + GAPX, y); y += k.band; }
  })(top, 0, 0);
  return { boxes, byId, width, height: top.band - GAPY };
}
/** The edge from the row of `b` in its parent to `b`, as an SVG path. */
export function edgePath(b) {
  const p = b.parent, x1 = p.x + p.w, y1 = p.y + HEAD + b.row * ROW + ROW / 2, x2 = b.x, y2 = b.y + PORT, m = (x2 - x1) / 2;
  return `M${x1} ${y1}C${x1 + m} ${y1} ${x2 - m} ${y2} ${x2} ${y2}`;
}

/** The values whose key or text contains `q` (case ignored), in file order. */
export function search(root, q, cap = 5000) {
  const needle = q.toLocaleLowerCase(), out = [], stack = [root];
  if (!needle) return out;
  while (stack.length && out.length < cap) {
    const n = stack.pop();
    if ((typeof n.key === 'string' && n.key.toLocaleLowerCase().includes(needle)) || (n.kind === 'scalar' && n.text.toLocaleLowerCase().includes(needle))) out.push(n);
    if (n.kids) for (let i = n.kids.length - 1; i >= 0; i--) stack.push(n.kids[i]);
  }
  return out;
}

// ---------------------------------------------------------------- opening
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let cssP = null;
function loadCss() {
  return (cssP ||= new Promise((res) => {
    if (document.querySelector('link[href="graph.css"]')) return res();
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'graph.css'; l.onload = l.onerror = () => res();
    document.head.appendChild(l);
  }));
}
/** Parses `text`; resolves to { g } (a Graph) or { error, tooBig }. `kind` is json, yaml or toml, `ctx` the viewer's context. */
export async function open(text, { kind = 'json', strict, ctx, name }) {
  const parse = kind === 'yaml' ? (await import('./yamltree.js')).parseYaml : kind === 'toml' ? (await import('./tomltree.js')).parseToml : parseTree;
  const model = parse(text, { strict });
  if (model.error) return { error: model.error, tooBig: model.tooBig };
  if (model.boxes > MAX_BOXES) return { error: `${model.boxes.toLocaleString('en')} boxes is more than the graph can draw (${MAX_BOXES.toLocaleString('en')})`, tooBig: true };
  await loadCss();
  const g = new Graph(model, ctx, name);
  g.parse = parse; // for the same file laid out in another way (toSource in viewer.js)
  return { g };
}

const ICON = {
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3"/>',
  plus: '<path d="M7 12h10M12 7v10"/>', minus: '<path d="M7 12h10"/>',
};
const svg = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICON[name]}</svg>`;
export const ACTIONS = {
  grCollapse: ['Collapse all', '<path d="m7 4.5 5 4.5 5-4.5M7 19.5l5-4.5 5 4.5"/>'],
  grExpand: ['Expand all', '<path d="m7 9 5-4.5L17 9M7 15l5 4.5 5-4.5"/>'],
  grFit: ['Fit to window', '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>'],
};

/** A value in a row: text in the colour of its type; a colour has a swatch, true and false a dot. */
function valueHtml(n, val) {
  let cls = n.kind === 'scalar' ? n.type : itemName(n) ? 'name' : 'box', mark = '';
  if (n.type === 'string' && HEX.test(n.text)) mark = `<i class="gs" style="background:${n.text}"></i>`; // the pattern lets only hex digits through
  else if (n.type === 'string' && URL_RE.test(n.text)) cls += ' is-url';
  else if (n.type === 'boolean') mark = `<i class="gb${n.text === 'true' ? ' on' : ''}"></i>`;
  return `<span class="gv t-${cls}" dir="auto">${mark}${esc(val)}</span>`;
}

// ---------------------------------------------------------------- the view
const K_MIN = 0.05, K_MAX = 3;
class Graph {
  constructor(model, ctx, name) {
    this.model = model; this.ctx = ctx; this.name = name;
    this.st = initialState(model);
    this.sel = null; this.hits = new Set(); this.hitList = []; this.hitIdx = -1;
    this.view = { x: 0, y: 0, k: 1 };
    this.ver = 0; this.els = new Map(); this.win = null; this.dead = false;
    this.lay = layout(model.root, this.st, name);
  }
  html() { return '<div class="gr" role="tree" aria-label="Graph of the file" tabindex="0"></div>'; }
  /** The buttons for the toolbar (Collapse all, Expand all, Fit). */
  tools() {
    return Object.entries(ACTIONS).map(([k, [label, d]]) => `<button type="button" class="icon-btn" data-tog="${k}" title="${label}" aria-label="${label}"><svg viewBox="0 0 24 24">${d}</svg></button>`).join('');
  }
  get nodes() { return this.model.boxes; }
  get selected() { return this.sel; }
  status() { return { nodes: this.model.boxes, path: this.sel ? pathOf(this.sel) : '' }; }

  // ---------------------------------------------------------- mounting
  mount(el) {
    this.el = el;
    this.scroller = el.closest('#mk-scroller') || el.parentElement;
    el.innerHTML = '<div class="gr-dots"></div><div class="gr-layer"><svg class="gr-edges" width="1" height="1" aria-hidden="true">' + Array.from({ length: HUES }, (_, i) => `<path class="gr-e h${i}"/>`).join('') + '<path class="gr-e hot"/></svg></div>';
    [this.dots, this.layer] = el.children;
    // WebKitGTK often draws without the GPU, where the soft shadows of the boxes take most of each frame
    el.classList.toggle('flat', /^Linux/.test(navigator.platform));
    this.paths = [...this.layer.querySelectorAll('path')]; this.pathHot = this.paths.pop();
    this.size();
    this.zoomLabel = document.getElementById('btn-zoom-reset');
    this.bind();
    this.ro = new ResizeObserver(() => { this.size(); this.render(); });
    this.ro.observe(el);
    this.home();
    this.apply();
    // the app puts the focus on the page after opening a file; the graph takes it
    requestAnimationFrame(() => { const a = document.activeElement; if (!this.dead && (a === this.scroller || a === document.body)) el.focus({ preventScroll: true }); });
  }
  size() { const r = this.el.getBoundingClientRect(); this.vw = r.width; this.vh = r.height; }
  destroy() {
    this.dead = true;
    this.ro?.disconnect();
    this.scroller?.removeEventListener('keydown', this.onKey);
    this.showZoom(true);
  }
  bind() {
    const el = this.el;
    let drag = null, moved = false;
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 || e.target.closest('button')) return;
      drag = { x: e.clientX, y: e.clientY, vx: this.view.x, vy: this.view.y }; moved = false;
      el.focus({ preventScroll: true });
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      if (!moved) { moved = true; el.setPointerCapture(e.pointerId); el.classList.add('panning'); }
      this.view.x = drag.vx + dx; this.view.y = drag.vy + dy; this.apply();
    });
    const end = (e) => {
      if (!drag) return;
      drag = null; el.classList.remove('panning');
      if (moved && el.hasPointerCapture?.(e.pointerId)) el.releasePointerCapture(e.pointerId);
      if (moved) setTimeout(() => { moved = false; });
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    el.addEventListener('click', (e) => { if (!moved) this.onClick(e); });
    el.addEventListener('dblclick', (e) => { const n = this.valueAt(e.target); if (n) { this.select(n); this.ctx.toSource(); } });
    // A plain wheel or two-finger scroll pans; Ctrl+wheel (a pinch in Chromium and WebView2) zooms.
    el.addEventListener('wheel', (e) => {
      e.preventDefault(); e.stopPropagation();
      const u = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.vh : 1;
      if (e.ctrlKey) { const r = el.getBoundingClientRect(); this.zoomAt(Math.exp(-Math.max(-120, Math.min(120, e.deltaY * u)) * 0.0025), e.clientX - r.left, e.clientY - r.top); }
      else { this.view.x -= e.deltaX * u; this.view.y -= e.deltaY * u; this.apply(); }
    }, { passive: false });
    // The pinch of WebKit (WKWebView, Safari)
    let k0 = 1;
    el.addEventListener('gesturestart', (e) => { e.preventDefault(); k0 = this.view.k; });
    el.addEventListener('gesturechange', (e) => { e.preventDefault(); const r = el.getBoundingClientRect(); this.zoomAt(k0 * e.scale / this.view.k, e.clientX - r.left, e.clientY - r.top); });
    el.addEventListener('gestureend', (e) => e.preventDefault());
    // keys come to the page when the focus is on it, so they are taken from it, not from the graph
    this.onKey = (e) => this.key(e);
    this.scroller.addEventListener('keydown', this.onKey);
  }

  // ---------------------------------------------------------- view
  /** Where the first box starts: all of it when it stays readable, else a little smaller, with the first box in the middle. */
  home() {
    const { width, height, boxes } = this.lay, m = 28;
    const fit = Math.min((this.vw - 2 * m) / width, (this.vh - 2 * m) / height);
    if (fit >= 1) this.view = { k: 1, x: m, y: Math.round((this.vh - height) / 2) };
    else if (fit >= 0.6) { this.fit(); return; }
    else this.view = { k: 0.8, x: m, y: Math.round(this.vh / 2 - (boxes[0].y + boxes[0].h / 2) * 0.8) };
  }
  fit() {
    const { width, height } = this.lay, m = 28;
    const k = Math.max(K_MIN, Math.min(1, (this.vw - 2 * m) / width, (this.vh - 2 * m) / height));
    this.view = { k, x: Math.round((this.vw - width * k) / 2), y: Math.round((this.vh - height * k) / 2) };
    this.apply();
  }
  zoomAt(f, cx, cy) {
    const v = this.view, k = Math.max(K_MIN, Math.min(K_MAX, v.k * f));
    if (k === v.k) return;
    v.x = cx - (cx - v.x) * (k / v.k); v.y = cy - (cy - v.y) * (k / v.k); v.k = k;
    this.apply();
  }
  /** Ctrl+= and Ctrl+-: a step around the middle of the window; 0 goes back to 100%. */
  zoomStep(dir) { this.zoomAt(dir === 0 ? 1 / this.view.k : dir > 0 ? 1.25 : 0.8, this.vw / 2, this.vh / 2); }
  apply() {
    const { x, y, k } = this.view;
    this.layer.style.transform = `translate(${k === 1 ? Math.round(x) : x}px, ${k === 1 ? Math.round(y) : y}px) scale(${k})`;
    // the dots of the canvas move and grow with it; further out, every second or fourth one stays
    const g = 24 * k * (k < 0.25 ? 4 : k < 0.55 ? 2 : 1);
    const d = this.dots.style;
    if (g !== this.dotStep) { this.dotStep = g; d.backgroundSize = `${g}px ${g}px`; d.inset = `${-g}px`; } // a step larger than the window on each side
    d.transform = `translate(${x % g}px, ${y % g}px)`;
    this.showZoom();
    const w = this.win;
    if (!w || -x / k < w.x0 || -y / k < w.y0 || (this.vw - x) / k > w.x1 || (this.vh - y) / k > w.y1 || this.lodNow() !== w.lod) this.render();
  }
  lodNow() { return this.view.k < LOD_K; }
  showZoom(off) {
    const z = this.zoomLabel; if (!z) return;
    z.textContent = Math.round((off ? parseFloat(document.documentElement.style.getPropertyValue('--zoom')) || 1 : this.view.k) * 100) + '%';
  }
  /** Moves the view just enough to show the rectangle (layout units). */
  reveal(x, y, w, h) {
    const v = this.view, m = 28, k = v.k;
    const fix = (pos, size, room) => (size > room - 2 * m || pos < m ? m - pos : pos + size > room - m ? room - m - pos - size : 0);
    const dx = fix(x * k + v.x, w * k, this.vw), dy = fix(y * k + v.y, h * k, this.vh);
    if (dx || dy) { v.x += dx; v.y += dy; this.apply(); }
  }
  /** The rectangle of a value on screen: its box, or its row in the box above. */
  rectOf(n) {
    const b = this.lay.byId.get(n.id);
    if (b) return [b.x, b.y, b.w, b.h];
    n = rowOf(n);
    const p = n.parent && this.lay.byId.get(n.parent.id);
    return p ? [p.x, p.y + HEAD + n.idx * ROW, p.w, ROW] : null;
  }

  // ---------------------------------------------------------- drawing
  /** Draws what is in the window around the view. */
  render(all) {
    const { x, y, k } = this.view, lod = this.lodNow();
    const mx = Math.max(240, this.vw / k * 0.6), my = Math.max(240, this.vh / k * 0.6);
    const w = this.win = { x0: -x / k - mx, y0: -y / k - my, x1: (this.vw - x) / k + mx, y1: (this.vh - y) / k + my, lod };
    if (all) { this.ver++; }
    let vis = this.lay.boxes.filter((b) => b.x < w.x1 && b.x + b.w > w.x0 && b.y < w.y1 && b.y + b.h > w.y0);
    if (vis.length > DOM_MAX) vis = vis.sort((a, b) => a.depth - b.depth || a.y - b.y).slice(0, DOM_MAX);
    const sb = this.sel && this.lay.byId.get(this.sel.id);
    if (sb && !vis.includes(sb)) vis.push(sb);
    const keep = new Set();
    let add = '';
    for (const b of vis) {
      keep.add(b.id);
      const old = this.els.get(b.id);
      if (old && old.ver === this.ver && old.lod === lod) continue;
      if (old) { old.el.remove(); this.els.delete(b.id); }
      add += this.boxHtml(b, lod);
    }
    for (const [id, o] of this.els) if (!keep.has(id)) { o.el.remove(); this.els.delete(id); }
    if (add) {
      this.layer.insertAdjacentHTML('beforeend', add);
      for (const el of this.layer.querySelectorAll(':scope > .gn:not([data-ok])')) {
        el.dataset.ok = '1';
        this.els.set(+el.dataset.id, { el, ver: this.ver, lod });
      }
    }
    const d = this.paths.map(() => '');
    for (const b of this.lay.boxes) {
      const p = b.parent;
      if (p && p.x + p.w < w.x1 && b.x > w.x0 && Math.max(p.y, b.y) < w.y1 && Math.min(p.y + p.h, b.y + b.h) > w.y0) d[b.hue] += edgePath(b);
    }
    this.paths.forEach((e, i) => e.setAttribute('d', d[i]));
    this.hot();
    this.mark();
  }
  boxHtml(b, lod) {
    const n = b.n, style = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;--k:${b.K}px`;
    const hue = b.hue < 0 ? 'root' : `h${b.hue}`;
    if (lod) return `<div class="gn lod ${hue}" data-id="${n.id}" style="${style}"></div>`;
    const cur = this.hitList[this.hitIdx], state = (r) => `${this.hits.has(r.id) ? ' is-hit' : ''}${cur === r ? ' is-cur' : ''}`;
    let rows = '';
    b.rows.forEach((r, i) => {
      const box = hasBox(r), list = inRow(r);
      // a match in a list marks its row too
      const cls = `gr-row${box && b.rowBox[i] && b.rowBox[i].hue >= 0 ? ` h${b.rowBox[i].hue}` : ''}${list && r.kids.some((k) => this.hits.has(k.id)) ? ` is-hit${r.kids.includes(cur) ? ' is-cur' : ''}` : state(r)}`;
      const key = n.kind === 'scalar' ? 'value' : keyText(r), val = valueText(r);
      const full = cells(key) > GEO.KEYMAX || (!list && cells(val) > GEO.VALMAX) ? ` title="${esc(clip(key + ': ' + (r.kind === 'scalar' ? r.text : val), 400))}"` : '';
      rows += `<div class="${cls}" data-i="${i}"${full}><span class="gk${n.kind === 'array' ? ' idx' : ''}" dir="auto">${esc(key)}</span>` +
        (list ? `<span class="gv t-list" dir="auto">${r.kids.map((k, j) => `<span class="ch t-${k.type}${state(k)}" data-j="${j}">${esc(valueText(k))}</span>`).join('')}</span>` : valueHtml(r, val)) +
        (box ? `<button type="button" class="gc" tabindex="-1" data-i="${i}" aria-label="${b.rowBox[i] ? 'Collapse' : 'Expand'}" title="${b.rowBox[i] ? 'Collapse' : 'Expand'}">${svg(b.rowBox[i] ? 'minus' : 'plus')}</button>` : '') + '</div>';
    });
    const label = boxTitle(n, this.name);
    return `<div class="gn ${hue}" id="gn-${n.id}" role="treeitem" aria-level="${b.depth + 1}" aria-selected="false" aria-label="${esc(clip(label, 60))}, ${esc(count(n))}"${b.rows.some(hasBox) ? ` aria-expanded="${b.rowBox.some(Boolean)}"` : ''} data-id="${n.id}" style="${style}">` +
      `<div class="gn-h"><span class="gn-k" dir="auto">${esc(label)}</span><span class="gn-t">${esc(count(n))}</span><button type="button" class="gn-copy" tabindex="-1" title="Copy path" aria-label="Copy path">${svg('copy')}</button></div>` +
      rows + (b.more ? `<button type="button" class="gn-more" tabindex="-1">+${b.more.toLocaleString('en')} more</button>` : '') + '</div>';
  }
  /** The selection and the edges leading to it. */
  mark() {
    for (const el of this.layer.querySelectorAll('.is-sel')) { el.classList.remove('is-sel'); if (el.matches('.gn')) el.setAttribute('aria-selected', 'false'); }
    const n = this.sel;
    if (n) {
      const r = rowOf(n), own = this.els.get(n.id), at = r.parent && this.els.get(r.parent.id);
      if (own) { own.el.classList.add('is-sel'); own.el.setAttribute('aria-selected', 'true'); }
      const row = at?.el.querySelector(`.gr-row[data-i="${r.idx}"]`);
      row?.classList.add('is-sel');
      if (r !== n) row?.querySelector(`.ch[data-j="${n.idx}"]`)?.classList.add('is-sel');
      if (!own && at) at.el.setAttribute('aria-selected', 'true');
      this.el.setAttribute('aria-activedescendant', `gn-${own ? n.id : r.parent?.id ?? n.id}`);
    } else this.el.removeAttribute('aria-activedescendant');
  }
  hot() {
    let d = '';
    for (let n = this.sel; n; n = n.parent) { const b = this.lay.byId.get(n.id); if (b?.parent) d += edgePath(b); }
    this.pathHot.setAttribute('d', d);
  }

  // ---------------------------------------------------------- state changes
  /** Lays out again after boxes were folded, opened or paged, keeping `anchor` (a value id) where it was. */
  relayout(anchor) {
    const was = anchor != null && this.lay.byId.get(anchor);
    const old = was && [was.x, was.y];
    this.lay = layout(this.model.root, this.st, this.name);
    const now = anchor != null && this.lay.byId.get(anchor);
    if (old && now) { this.view.x += (old[0] - now.x) * this.view.k; this.view.y += (old[1] - now.y) * this.view.k; }
    this.render(true);
    this.apply();
    this.ctx.status();
  }
  toggle(n, open) {
    if (!hasBox(n) || !n.parent) return;
    const was = this.st.collapsed.has(n.id);
    open = open ?? was;
    if (open === !was) return;
    if (open) this.st.collapsed.delete(n.id); else this.st.collapsed.add(n.id);
    this.relayout(n.parent.id);
  }
  action(name) {
    if (name === 'grFit') this.fit();
    else if (name === 'grCollapse') { this.st.collapsed = collapseAll(this.model.root); this.relayout(this.model.root.id); this.home(); this.apply(); }
    else if (name === 'grExpand') { this.st.collapsed = new Set(); this.relayout(this.model.root.id); this.fit(); }
  }
  select(n, { show } = {}) {
    this.sel = n;
    if (n && show) this.show(n);
    this.hot(); this.mark();
    this.ctx.status();
  }
  /** Opens whatever hides `n`: folded boxes above it, rows beyond the first page. */
  show(n) {
    let changed = false;
    for (let a = n.parent; a?.parent; a = a.parent) if (this.st.collapsed.delete(a.id)) changed = true;
    for (let a = n; a.parent; a = a.parent) {
      const p = a.parent, s = this.st.shown.get(p.id) ?? PAGE;
      if (a.idx >= s) { this.st.shown.set(p.id, Math.ceil((a.idx + 1) / PAGE) * PAGE); changed = true; }
    }
    if (changed) this.relayout(n.id);
    const r = this.rectOf(n);
    if (r) this.reveal(...r);
  }
  /** The row or box under a click, as a value. */
  valueAt(t) {
    const box = t.closest?.('.gn'); if (!box) return null;
    const b = this.lay.byId.get(+box.dataset.id); if (!b) return null;
    const row = t.closest('.gr-row'), chip = t.closest('.ch');
    if (!row) return b.n;
    const r = b.rows[+row.dataset.i];
    return chip ? r.kids[+chip.dataset.j] : r;
  }
  onClick(e) {
    const t = e.target;
    const gc = t.closest('.gc'), box = t.closest('.gn');
    if (gc) { const b = this.lay.byId.get(+box.dataset.id), r = b.rows[+gc.dataset.i]; this.toggle(r); this.select(r); return; }
    if (t.closest('.gn-copy')) { const n = this.valueAt(t); this.ctx.copy(pathOf(n), 'Copied the path'); this.select(n); return; }
    if (t.closest('.gn-more')) { const b = this.lay.byId.get(+box.dataset.id); this.st.shown.set(b.id, (this.st.shown.get(b.id) ?? PAGE) + PAGE); this.relayout(b.id); return; }
    this.select(this.valueAt(t));
    this.el.focus({ preventScroll: true });
  }

  // ---------------------------------------------------------- keys
  key(e) {
    if (e.target.closest?.('input, textarea') || e.altKey) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key;
    let n = this.sel, done = true;
    const go = (m) => { if (m) this.select(m, { show: true }); };
    if (mod && !e.shiftKey && (k === 'c' || k === 'C') && n && !getSelection()?.toString()) this.ctx.copy(pathOf(n), 'Copied the path');
    else if (mod) return;
    else if (k === 'ArrowDown') go(n ? n.parent?.kids[n.idx + 1] : this.model.root);
    else if (k === 'ArrowUp') go(n ? n.parent?.kids[n.idx - 1] : this.model.root);
    else if (k === 'ArrowLeft') go(n?.parent);
    else if (k === 'ArrowRight') { if (!n) go(this.model.root); else if (hasBox(n)) { if (n.parent && this.st.collapsed.has(n.id)) this.toggle(n, true); go(n.kids[0]); } else if (inRow(n)) go(n.kids[0]); }
    else if (k === 'Home') go(n?.parent?.kids[0]);
    else if (k === 'End') { const p = n?.parent; if (p) go(p.kids[Math.min(p.kids.length, this.st.shown.get(p.id) ?? PAGE) - 1]); }
    else if (k === ' ') { if (n) this.toggle(n); }
    else if (k === 'Enter') { if (n) this.ctx.toSource(); }
    else if (k === '+' || k === '=') this.zoomStep(1);
    else if (k === '-' || k === '_') this.zoomStep(-1);
    else if (k === '0') this.fit();
    else if (k === '/') this.ctx.find();
    else done = false;
    if (done) { e.preventDefault(); e.stopPropagation(); }
  }

  // ---------------------------------------------------------- find
  find(q) {
    this.hitList = q ? search(this.model.root, q) : [];
    this.hits = new Set(this.hitList.map((n) => n.id)); this.hitIdx = -1;
    if (this.lay) this.render(true);
    return this.hitList.length;
  }
  goto(i) {
    this.hitIdx = i;
    const n = this.hitList[i];
    this.show(n);
    this.render(true);
    this.select(n);
  }

  // ---------------------------------------------------------- menu
  menu(target) {
    const n = this.valueAt(target);
    if (!n) return null;
    this.select(n);
    const items = [{ icon: 'copy', label: 'Copy path', sub: pathOf(n), run: () => this.ctx.copy(pathOf(n), 'Copied the path') }];
    if (n.kind === 'scalar') items.push({ icon: 'copy', label: 'Copy value', run: () => this.ctx.copy(n.text, 'Copied the value') });
    if (n.type === 'string' && URL_RE.test(n.text)) items.push({ icon: 'open', label: 'Open link in browser', sub: n.text, run: () => this.ctx.open(n.text) });
    if (n.target) items.push({ icon: 'ref', label: 'Go to what it stands for', sub: n.text, run: () => this.select(n.target, { show: true }) });
    if (hasBox(n) && n.parent) {
      const open = !this.st.collapsed.has(n.id);
      items.push({ svg: ICON[open ? 'minus' : 'plus'], label: open ? 'Collapse' : 'Expand', run: () => this.toggle(n) });
    }
    items.push({ icon: 'ref', label: 'Show in the text', key: 'Enter', run: () => this.ctx.toSource() });
    return items;
  }
}
