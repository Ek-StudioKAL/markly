// PDF documents, drawn by pdf.js (Mozilla, Apache-2.0) page by page as they come into view: a picture of each page,
// its text laid over it (to select, copy and find), its links, and its outline in Contents. Loaded on first use
// (viewer.js); pdf.js reads the file in a worker of its own.
// Safety: pdf.js runs no script of the document (its scripting sandbox isn't shipped), forms aren't filled in, XFA is
// off, links open only through Markly's own opener (web and mail addresses) or move within the document, and the image
// decoders are the ones without WebAssembly, so the security policy needs no 'wasm-unsafe-eval'.
import { getDocument, GlobalWorkerOptions, TextLayer, AnnotationMode, PasswordResponses, Util } from 'pdfjs-dist/legacy/build/pdf.mjs';

const BASE = new URL('pdfjs/', document.baseURI).href; // copied there by build.mjs
GlobalWorkerOptions.workerSrc = `${BASE}pdf.worker.min.js`; // a module; named .js so every server sends it as a script
const PX = 96 / 72; // a PDF point is 1/72 inch: at 100% a page is as large as on paper
const STEPS = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
const ROOM = 24; // around the pages
const KEEP = 12; // pages kept drawn; the others are drawn again when they come back into view
const MAX_PIXELS = 16e6; // per page: sharper than the screen only while it stays within this
const TOTAL_PIXELS = 64e6; // all drawn pages together (4 bytes each: about 256 MB); far pages go first, near ones draw less sharp
const PRINT_PIXELS = 96e6; // all pages together while printing (about 150 dpi for 50 letter pages)
const MAX_MATCHES = 5000;
const FIT_PAGES = 20; // the pages measured before the first is shown
const MAX_MARKS = 2000; // outline entries shown in Contents
export const MAX_PRINT = 50; // pages Markly draws all at once to print; a longer PDF is printed from a PDF reader
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const WEB = /^(https?:|mailto:)/i;
// What the toolbar says when a PDF can't be shown in full, in this order.
const WARN = {
  cmap: 'Chinese, Japanese or Korean text may be missing: Markly couldn’t load this PDF’s character maps',
  glyphs: 'Some text can’t be read as letters, so find and copy may miss it',
  scan: 'No text in this PDF (a scan?): nothing to select or find',
};
const UNREADABLE = /[\uE000-\uF8FF\uFFFD\u0000-\u0008\u000E-\u001F]/gu; // private-use, replacement and control characters
const READABLE = /[\p{L}\p{N}]/gu;

/** The files pdf.js asks for, fetched from the app's own folder: fonts the PDF names without carrying them, and the
 *  character maps of Chinese, Japanese and Korean encodings. A map that can't be loaded is told to the reader. */
const files = (view) => class {
  constructor(urls) { this.urls = urls; }
  async fetch({ kind, filename }) {
    const base = this.urls[kind];
    try {
      if (!base) throw new Error(`No ${kind}`);
      const r = await fetch(base + filename);
      if (!r.ok) throw new Error(`Unable to load ${base + filename}`);
      return new Uint8Array(await r.arrayBuffer());
    } catch (e) {
      if (kind === 'cMapUrl') view.warn('cmap');
      throw e;
    }
  }
};

export class PdfView {
  /** `bytes` are handed to pdf.js (which takes them over); `doc.content` becomes the text, for Copy and the counts. */
  constructor(bytes, { ctx, doc, dark = false, failed, note }) {
    Object.assign(this, { bytes, ctx, doc, dark, failed, note, k: null, cur: 0 });
    this.warned = new Set(); // keys of WARN that apply
    this.near = new Set(); // pages in or near the window
    this.drawn = new Map(); // page index → the scale it is drawn at
    this.px = new Map(); // page index → pixels of its canvas
    this.jobs = new Map(); // page index → { s, p }: drawing under way
    this.layers = []; // page index → its TextLayer (for find)
    this.text = null; // per page { t, at }: its text, and where each of its text pieces starts
    this.matches = [];
  }
  html() { return `<div class="pdf${this.dark ? ' dark' : ''}"><div class="pdf-pages"></div></div>`; }

  mount(el) {
    if (!el || this.el) return;
    this.el = el; this.box = el.closest('#mk-scroller'); this.list = el.querySelector('.pdf-pages');
    this.open().catch((e) => { if (!this.gone) this.failed?.(e); });
  }
  async open() {
    this.task = getDocument({
      data: this.bytes, useWasm: false, wasmUrl: `${BASE}wasm/`, standardFontDataUrl: `${BASE}standard_fonts/`, enableXfa: false,
      cMapUrl: `${BASE}cmaps/`, cMapPacked: true,
      useWorkerFetch: false, BinaryDataFactory: files(this), // fonts and character maps are asked of the page, so a missing map is seen
    });
    this.bytes = null;
    this.task.onPassword = (answer, why) => this.askPassword(answer, why);
    const pdf = await this.task.promise;
    if (this.gone) return;
    this.pdf = pdf;
    const first = (await pdf.getPage(1)).getViewport({ scale: 1 });
    this.size = Array.from({ length: pdf.numPages }, () => ({ w: first.width, h: first.height })); // each corrected when its page is read
    // the first pages are measured now, so that a wide one among them fits the window too
    const early = await Promise.all(this.size.slice(1, FIT_PAGES).map((_, i) => pdf.getPage(i + 2).then((pg) => pg.getViewport({ scale: 1 }))));
    early.forEach((v, i) => { this.size[i + 1] = { w: v.width, h: v.height }; });
    this.fitW = Math.max(...this.size.slice(0, FIT_PAGES).map((x) => x.w));
    if (this.gone) return;
    this.list.innerHTML = this.size.map((_, i) => `<div class="pdf-page" data-n="${i}" aria-label="Page ${i + 1}"><div class="pdf-marks"></div></div>`).join('');
    this.els = [...this.list.children];
    this.layout();
    this.seen = new IntersectionObserver((es) => {
      for (const e of es) { const i = +e.target.dataset.n; if (e.isIntersecting) this.near.add(i); else this.near.delete(i); }
      this.refresh();
    }, { root: this.box, rootMargin: '60% 0px' });
    this.els.forEach((e) => this.seen.observe(e));
    this.layout(); // again: the pages may have brought a scrollbar, which takes some of the width
    let w = this.box.clientWidth;
    this.sized = new ResizeObserver(() => { if (this.k == null && this.box.clientWidth !== w) { w = this.box.clientWidth; this.set(null, false); } });
    this.sized.observe(this.box);
    let raf = 0;
    this.onScroll = () => { if (!raf) raf = requestAnimationFrame(() => { raf = 0; const c = this.pageAt(); if (c !== this.cur) { this.cur = c; this.ctx.status(); } }); };
    this.box.addEventListener('scroll', this.onScroll, { passive: true });
    this.el.addEventListener('click', (e) => this.click(e));
    this.ready = true;
    this.ctx.status(); this.ctx.changed();
    this.outline().catch((e) => console.warn('PDF outline', e));
    this.readText().catch((e) => console.warn('PDF text', e));
  }

  /** The password field, in place of the pages (pdf.js asks again when it was wrong). */
  askPassword(answer, why) {
    if (this.gone) return;
    const wrong = why === PasswordResponses.INCORRECT_PASSWORD;
    this.list.innerHTML = `<form class="pdf-pass"><p class="pdf-pass-title">This PDF is protected with a password</p>
      <p class="pdf-pass-note${wrong ? ' wrong' : ''}" role="${wrong ? 'alert' : 'note'}">${wrong ? 'That password isn’t right. Try again.' : 'Type its password to open it here.'}</p>
      <div class="pdf-pass-row"><input type="password" autocomplete="off" spellcheck="false" aria-label="Password" placeholder="Password"><button type="submit" class="primary-btn">Open</button></div></form>`;
    const f = this.list.querySelector('form'), input = f.querySelector('input');
    f.addEventListener('submit', (e) => { e.preventDefault(); if (input.value) { f.querySelector('button').disabled = true; answer(input.value); } });
    input.focus();
  }

  get scale() { return this.k ?? this.fit(); }
  /** Fits the widest of the first pages to the width of the window (a wider page further on scrolls sideways; the scale stays). */
  fit() {
    const w = this.fitW;
    return Math.max(0.1, Math.min(4, (this.box.clientWidth - 2 * ROOM) / (w * PX)));
  }
  /** Sizes every page for the current scale; the pictures follow when drawn again. */
  layout() {
    const s = this.scale * PX;
    this.els.forEach((e, i) => this.place(e, this.size[i], s));
  }
  place(e, { w, h }, s) {
    e.style.width = `${w * s}px`; e.style.height = `${h * s}px`; e.style.aspectRatio = `${w} / ${h}`; // the ratio keeps it on paper
    e.style.setProperty('--scale-factor', s); e.style.setProperty('--total-scale-factor', s); e.style.setProperty('--user-unit', 1);
  }
  /** The page at the middle of the window (index), by a binary search of their places. */
  pageAt() {
    if (!this.els?.length) return 0;
    const b = this.box.getBoundingClientRect(), y = b.top + this.box.clientHeight / 2;
    let lo = 0, hi = this.els.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.els[m].getBoundingClientRect().top <= y) lo = m; else hi = m - 1; }
    return lo;
  }
  /** Zooms to `k` (null: fit the width), keeping the point in the middle of the window there. */
  set(k, changed = true) {
    if (!this.ready) return;
    const b = this.box, v = b.getBoundingClientRect();
    const mid = () => [v.left + b.clientLeft + b.clientWidth / 2, v.top + b.clientTop + b.clientHeight / 2];
    const i = this.pageAt(), r0 = this.els[i].getBoundingClientRect(), [x0, y0] = mid();
    const fx = (x0 - r0.left) / r0.width, fy = (y0 - r0.top) / r0.height;
    this.k = k; this.layout();
    const r1 = this.els[i].getBoundingClientRect(), [x1, y1] = mid();
    b.scrollLeft += r1.left + fx * r1.width - x1; b.scrollTop += r1.top + fy * r1.height - y1;
    this.refresh();
    if (changed) this.ctx.changed();
  }
  zoom(dir) { // the zoom buttons and keys; 0 is actual size
    const k = this.scale;
    this.set(!dir ? 1 : dir > 0 ? STEPS.find((s) => s > k * 1.01) ?? STEPS[STEPS.length - 1] : STEPS.filter((s) => s < k * 0.99).pop() ?? STEPS[0]);
  }
  zoomText() { return this.ready ? `${Math.round(this.scale * 100)}%` : ''; }
  toggle(name) {
    if (name === 'pdfFit') this.set(this.k == null ? 1 : null);
    else { this.dark = !this.dark; this.el.classList.toggle('dark', this.dark); this.ctx.changed(); }
  }

  /** Draws the pages in and near the window at the current scale, and lets go of far ones. */
  refresh() {
    const s = this.scale * PX;
    for (const i of this.near) if (this.drawn.get(i) !== s) this.draw(i).catch((e) => console.warn(`PDF page ${i + 1}`, e));
    this.evict();
  }
  /** Lets go of the drawn pages farthest from the window, beyond the ones kept. */
  evict() {
    if (this.keep) return; // printing: every page stays until the print is done
    let total = this.pixels();
    if (this.drawn.size <= KEEP && total <= TOTAL_PIXELS) return;
    const far = [...this.drawn.keys()].filter((i) => !this.near.has(i)).sort((a, b) => Math.abs(b - this.cur) - Math.abs(a - this.cur));
    for (const i of far) {
      if (this.drawn.size <= KEEP && total <= TOTAL_PIXELS) break;
      const e = this.els[i];
      for (const c of e.querySelectorAll('canvas')) { c.width = c.height = 0; c.remove(); }
      e.querySelector('.textLayer')?.remove();
      total -= this.px.get(i) || 0;
      this.layers[i] = null; this.drawn.delete(i); this.px.delete(i);
    }
  }
  /** Pixels of all drawn canvases. */
  pixels() { let t = 0; for (const v of this.px.values()) t += v; return t; }
  /** The most pixels one page may have now: its share of the total, so the pages near the window fit together. */
  share() {
    if (this.keep) return Math.min(MAX_PIXELS, PRINT_PIXELS / Math.max(1, this.els.length));
    return Math.min(MAX_PIXELS, TOTAL_PIXELS / Math.max(4, this.near.size));
  }
  /** Draws page `i` at the current scale (resolves when it is on the page). */
  draw(i) {
    const s = this.scale * PX, job = this.jobs.get(i);
    if (job?.s === s) return job.p;
    job?.task?.cancel();
    const j = { s };
    j.p = (async () => {
      const page = await this.pdf.getPage(i + 1);
      if (this.gone || this.jobs.get(i) !== j) return;
      const one = page.getViewport({ scale: 1 }), e = this.els[i];
      if (one.width !== this.size[i].w || one.height !== this.size[i].h) { this.size[i] = { w: one.width, h: one.height }; this.place(e, this.size[i], this.scale * PX); }
      if (!e.dataset.links) { e.dataset.links = '1'; this.links(page, one, e).catch((err) => console.warn('PDF links', err)); }
      const vp = page.getViewport({ scale: s });
      const r = Math.max(0.25, Math.min(window.devicePixelRatio || 1, Math.sqrt(this.share() / (vp.width * vp.height))));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.floor(vp.width * r)); c.height = Math.max(1, Math.floor(vp.height * r));
      j.task = page.render({ canvasContext: c.getContext('2d', { alpha: false }), canvas: c, viewport: vp, transform: r !== 1 ? [r, 0, 0, r, 0, 0] : null, annotationMode: AnnotationMode.ENABLE });
      try { await j.task.promise; } catch (err) { if (err?.name === 'RenderingCancelledException') return; throw err; }
      if (this.gone || this.jobs.get(i) !== j) return;
      const old = e.querySelector('canvas');
      if (old) { old.replaceWith(c); old.width = old.height = 0; } else e.prepend(c);
      const t = document.createElement('div'); t.className = 'textLayer';
      const tl = new TextLayer({ textContentSource: page.streamTextContent({ includeMarkedContent: true }), container: t, viewport: vp });
      await tl.render();
      if (this.gone || this.jobs.get(i) !== j) return;
      const end = document.createElement('div'); end.className = 'endOfContent'; t.append(end);
      const oldT = e.querySelector('.textLayer');
      if (oldT) oldT.replaceWith(t); else c.after(t);
      this.layers[i] = tl; this.drawn.set(i, s); this.px.set(i, c.width * c.height);
      this.evict();
      if (this.hit?.i === i) this.showHit();
    })().finally(() => { if (this.jobs.get(i) === j) this.jobs.delete(i); });
    this.jobs.set(i, j);
    return j.p;
  }
  /** The page's links, as places on it (in % of the page, so they need no redrawing when zoomed). */
  async links(page, one, e) {
    const all = await page.getAnnotations({ intent: 'display' });
    const html = all.filter((a) => a.subtype === 'Link').map((a) => {
      const [x1, y1, x2, y2] = Util.normalizeRect([...one.convertToViewportPoint(a.rect[0], a.rect[1]), ...one.convertToViewportPoint(a.rect[2], a.rect[3])]);
      const box = `left:${(x1 / one.width) * 100}%;top:${(y1 / one.height) * 100}%;width:${((x2 - x1) / one.width) * 100}%;height:${((y2 - y1) / one.height) * 100}%`;
      const url = a.url || '';
      if (url) return WEB.test(url) ? `<a class="pdf-link" href="${esc(url)}" title="${esc(url)}" style="${box}"></a>` : '';
      if (a.dest) return `<span class="pdf-link" role="link" data-dest="${esc(JSON.stringify(a.dest))}" style="${box}"></span>`;
      if (/^(NextPage|PrevPage|FirstPage|LastPage)$/.test(a.action || '')) return `<span class="pdf-link" role="link" data-act="${a.action}" style="${box}"></span>`;
      return '';
    }).join('');
    if (html && !this.gone) e.insertAdjacentHTML('beforeend', `<div class="pdf-links">${html}</div>`);
  }
  click(e) {
    const l = e.target.closest('.pdf-link[data-dest], .pdf-link[data-act]');
    if (!l) return;
    e.preventDefault(); e.stopPropagation();
    if (l.dataset.dest) { this.goto(JSON.parse(l.dataset.dest)).catch(() => {}); return; }
    const n = this.els.length, c = this.cur;
    this.toPage({ NextPage: c + 1, PrevPage: c - 1, FirstPage: 0, LastPage: n - 1 }[l.dataset.act], 0);
  }
  /** Where a destination of the document is: [page index, points from the top of the page]. */
  async where(dest) {
    if (typeof dest === 'string') dest = await this.pdf.getDestination(dest);
    if (!Array.isArray(dest)) return null;
    const ref = dest[0];
    const i = ref && typeof ref === 'object' ? await this.pdf.getPageIndex(ref) : Number.isInteger(ref) ? ref : -1;
    if (!(i >= 0 && i < this.els.length)) return null;
    const how = dest[1]?.name, top = how === 'XYZ' ? dest[3] : how === 'FitH' || how === 'FitBH' ? dest[2] : how === 'FitR' ? dest[5] : null;
    if (typeof top !== 'number') return [i, 0];
    const one = (await this.pdf.getPage(i + 1)).getViewport({ scale: 1 });
    return [i, Math.max(0, Math.min(one.height, one.convertToViewportPoint(0, top)[1]))];
  }
  async goto(dest) { const p = await this.where(dest); if (p) this.toPage(...p); }
  /** Scrolls page `i` into view, `y` points below its top. */
  toPage(i, y = 0) {
    if (!(i >= 0 && i < this.els.length)) return;
    const b = this.box.getBoundingClientRect();
    this.box.scrollTop += this.els[i].getBoundingClientRect().top - b.top + y * this.scale * PX - (y ? 12 : ROOM / 2);
  }

  /** The outline becomes headings, hidden on their pages, so Contents lists them and goes to them. */
  async outline() {
    const items = await this.pdf.getOutline();
    if (!items?.length || this.gone) return;
    const flat = [];
    const walk = (list, lvl) => { for (const it of list) { if (flat.length >= MAX_MARKS) return; if (it.dest) flat.push({ title: it.title, dest: it.dest, lvl }); if (it.items?.length) walk(it.items, lvl + 1); } };
    walk(items, 1);
    const at = await Promise.all(flat.map((f) => this.where(f.dest).catch(() => null)));
    if (this.gone) return;
    flat.forEach((f, n) => {
      if (!at[n] || !f.title?.trim()) return;
      const [i, y] = at[n], h = Math.min(f.lvl, 4);
      this.els[i].querySelector('.pdf-marks').insertAdjacentHTML('beforeend',
        `<h${h} id="pdf-${n + 1}" class="pdf-mark" dir="auto" style="top:calc(var(--total-scale-factor) * ${y}px)">${esc(f.title.trim())}</h${h}>`);
    });
    this.ctx.contents?.();
  }

  /** Every page's text, read in the background: for find, the counts and Copy. */
  /** Says in the toolbar that part of the PDF can't be shown (a key of WARN). */
  warn(key) {
    if (this.gone || this.warned.has(key)) return;
    this.warned.add(key);
    this.note?.(Object.keys(WARN).filter((k) => this.warned.has(k)).map((k) => WARN[k]).join(' · '));
  }
  async readText() {
    const out = [];
    for (let i = 0; i < this.els.length; i++) {
      const page = await this.pdf.getPage(i + 1);
      const tc = await page.getTextContent();
      if (this.gone) return;
      let t = ''; const at = [];
      for (const it of tc.items) { if (it.str === undefined) continue; at.push(t.length); t += it.str + (it.hasEOL ? '\n' : ''); }
      out.push({ t, at });
      if (!this.drawn.has(i)) page.cleanup();
    }
    this.text = out;
    this.doc.content = out.map((p) => p.t.trim()).join('\n\n');
    this.words = this.doc.content.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’"״׳]*/gu)?.length || 0;
    const bad = this.doc.content.match(UNREADABLE)?.length || 0, good = this.doc.content.match(READABLE)?.length || 0;
    if (bad >= 8 && bad > good / 4) this.warn('glyphs');
    else if (!this.doc.content.trim() && !this.warned.has('cmap')) this.warn('scan');
    this.ctx.status(); this.ctx.changed(); // find runs again, now with the text
  }
  /** Find: the number of matches (0 until the text is read; find runs again then). */
  find(q) {
    this.hit = null;
    this.matches = [];
    if (!q || !this.text) return 0;
    const needle = q.toLocaleLowerCase();
    for (let i = 0; i < this.text.length && this.matches.length < MAX_MATCHES; i++) {
      const p = this.text[i], low = (p.low ??= p.t.toLocaleLowerCase());
      for (let j = low.indexOf(needle); j !== -1 && this.matches.length < MAX_MATCHES; j = low.indexOf(needle, j + needle.length)) this.matches.push({ i, s: j, e: j + needle.length });
    }
    // from the page on screen onwards, as the find bar does in other documents
    const from = this.matches.findIndex((m) => m.i >= this.cur);
    if (from > 0) this.matches = [...this.matches.slice(from), ...this.matches.slice(0, from)];
    return this.matches.length;
  }
  /** Shows match `n`: its page is drawn, then the words are marked on it. */
  async findGo(n) {
    const m = this.matches[n];
    if (!m) return;
    this.hit = m;
    if (!this.drawn.has(m.i) || !this.layers[m.i]) { this.toPage(m.i); await this.draw(m.i); }
    if (this.hit === m) this.showHit(true);
  }
  showHit(scroll = false) {
    const m = this.hit, tl = this.layers[m.i], p = this.text?.[m.i];
    if (!tl || !p || typeof Highlight === 'undefined') return;
    const ranges = [], divs = tl.textDivs, strs = tl.textContentItemsStr;
    for (let j = 0; j < strs.length; j++) {
      const a = p.at[j], b = a + strs[j].length;
      if (b <= m.s || a >= m.e) continue;
      const node = divs[j]?.firstChild;
      if (!node || node.nodeType !== 3) continue;
      const r = new Range();
      r.setStart(node, Math.max(0, m.s - a)); r.setEnd(node, Math.min(node.length, m.e - a));
      ranges.push(r);
    }
    if (!ranges.length) return;
    CSS.highlights.set('mk-find-current', new Highlight(...ranges));
    if (!scroll) return;
    const rect = ranges[0].getBoundingClientRect(), b = this.box.getBoundingClientRect();
    if (rect.top < b.top + 60 || rect.bottom > b.bottom - 40) this.box.scrollTop += rect.top - b.top - b.height / 3;
    if (rect.left < b.left || rect.right > b.right) this.box.scrollLeft += rect.left - b.left - b.width / 3;
  }

  /** Draws every page so that all of them print (false: too many; a PDF reader prints those). */
  async print() {
    if (!this.ready || this.els.length > MAX_PRINT) return false;
    this.keep = this.els.length;
    for (const i of [...this.drawn.keys()]) this.drawn.set(i, -1); // drawn again at the print share, so all pages fit
    await Promise.all(this.els.map((_, i) => { this.jobs.get(i)?.task?.cancel(); this.jobs.delete(i); return this.draw(i).catch(() => {}); }));
    addEventListener('afterprint', () => { this.keep = 0; for (const i of [...this.drawn.keys()]) this.drawn.set(i, -1); this.refresh(); }, { once: true });
    return true;
  }
  counts() {
    if (!this.ready) return [];
    const n = this.els.length, out = [n > 1 ? `Page ${(this.cur + 1).toLocaleString()} of ${n.toLocaleString()}` : '1 page'];
    if (this.words != null) out.push(`${this.words.toLocaleString()} word${this.words === 1 ? '' : 's'}`);
    return out;
  }
  destroy() {
    this.gone = true;
    this.seen?.disconnect(); this.sized?.disconnect();
    this.box?.removeEventListener('scroll', this.onScroll);
    for (const j of this.jobs.values()) j.task?.cancel();
    this.el?.querySelectorAll('canvas').forEach((c) => { c.width = c.height = 0; });
    this.task?.destroy();
  }
}
