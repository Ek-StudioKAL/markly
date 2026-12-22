// Views for files that aren't Markdown: plain text, highlighted code with line numbers, CSV/TSV
// tables, pretty-printed JSON and HTML (source or a sandboxed preview). Loaded on first use (lazy
// chunk + viewer.css); the formatters (format.js, Prettier plugins) load only for the types that use
// them. Helpers from the start-up bundle come in through init(ctx) so this chunk shares no code with it.

import * as T from './table.js';

let ctx = null;
let view = null;            // state of the file on screen
// Graph view of a JSON file (graph.js, loaded when chosen). The helpers it needs from the app:
const gctx = { status: () => ctx.status(), copy: (t, done) => ctx.copy(t, done), find: () => ctx.find(), open: (url) => ctx.open(url), toSource: () => toSource() };

/** Files larger than this are shown as plain text: no highlighting, formatting or table. */
const MAX_RICH = 5 * 1024 * 1024;
const MAX_LINE_NUMBERS = 50000;
/** Colouring takes about a second a megabyte: longer text goes without. */
const MAX_COLOR = 1.5 * 1024 * 1024;
/** A line longer than this (minified code, data on one line) makes the web view lay it out for minutes: plain text then. */
const MAX_LINE = 20000;
const longLine = (t) => { for (let i = 0, j; i < t.length; i = j + 1) { j = t.indexOf('\n', i); if (j < 0) j = t.length; if (j - i > MAX_LINE) return true; } return false; };

export async function init(c) {
  ctx = c;
  if (!document.querySelector('link[href="viewer.css"]')) {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'viewer.css';
    const loaded = new Promise((r) => { l.onload = l.onerror = r; });
    document.head.appendChild(l);
    await loaded;
  }
  document.getElementById('mk-content').addEventListener('input', (e) => { if (e.target.matches('.vw-filter')) filterSoon(e.target); });
  document.getElementById('mk-content').addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || !e.target.matches('.vw-filter')) return;
    e.stopPropagation();
    if (e.target.value) { e.target.value = ''; filterSoon(e.target); } else ctx.focusContent();
  });
}

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pref = (k, d) => { const v = ctx.LS.get('view.' + k); return v == null ? d : v === '1'; };
const setPref = (k, v) => ctx.LS.set('view.' + k, v ? '1' : '0');
export const ICONS = {
  text: '<path d="M4 4h12M4 8h12M4 12h12M4 16h7"/>',
  code: '<path d="M7 5 2.5 10 7 15M13 5l4.5 5L13 15"/>',
  csv: '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8.5h14M3 12.5h14M8 4v12"/>',
  json: '<path d="M7 3.5C5 3.5 5.5 6 5.5 7.5S4 10 3 10c1 0 2.5.5 2.5 2.5S5 16.5 7 16.5M13 3.5c2 0 1.5 2.5 1.5 4S16 10 17 10c-1 0-2.5.5-2.5 2.5s.5 4-1.5 4"/>',
  html: '<circle cx="10" cy="10" r="7"/><path d="M3 10h14M10 3c2.2 2 2.2 12 0 14M10 3c-2.2 2-2.2 12 0 14"/>',
  binary: '<path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3M8 10v4M12 10v4"/>',
  sheet: '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="M3 8.5h14M3 12.5h14M8 4v12"/>',
  pptx: '<rect x="3" y="4" width="14" height="9" rx="1.5"/><path d="M10 13v3M7 16.5h6"/>',
  image: '<rect x="3" y="4" width="14" height="12" rx="1.5"/><circle cx="7.2" cy="8.2" r="1.3"/><path d="m3.5 14.5 4-3.6 2.6 2.1 2.4-2.4 4 3.6"/>',
  media: '<rect x="3" y="4" width="14" height="12" rx="1.5"/><path d="m8.5 7.5 4 2.5-4 2.5z"/>',
  docx: '<path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3M7.5 9h5M7.5 11.5h5M7.5 14h3"/>',
  notebook: '<path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3M7.5 9h5v2.5h-5zM7.5 14h5"/>',
  mail: '<path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3M7 9.5h6v4.5H7zM7 9.5l3 2.4 3-2.4"/>',
  pdf: '<path d="M5 3h7l3 3v11H5z"/><path d="M12 3v3h3M7.5 9.5h5M7.5 12h5M7.5 14.5h2.5"/>',
};
export const icon = (kind) => `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[kind] || ICONS.text}</svg>`;

// ---------------------------------------------------------------- lines
/** Splits highlighted HTML into lines, closing and reopening the spans that cross a line break. */
function splitLines(html) {
  const out = [];
  const stack = [];
  let cur = '';
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+)/g;
  let m;
  while ((m = re.exec(html))) {
    if (m[1]) { stack.push(m[1]); cur += m[1]; }
    else if (m[2]) { stack.pop(); cur += m[2]; }
    else if (m[3]) { out.push(cur + '</span>'.repeat(stack.length)); cur = stack.join(''); }
    else cur += m[4];
  }
  out.push(cur);
  if (out.length > 1 && out[out.length - 1].replace(/<[^>]+>/g, '') === '') out.pop(); // the final newline
  return out;
}
function linesHtml(html, { numbers, wrap, prose, plain, dirs }) {
  if (plain) {
    // very large files: one text block (no per-line elements), so they still open quickly
    return { html: `<div class="vw-lines ${wrap ? 'wrap' : ''} ${prose ? 'prose' : 'mono'}"><code class="hljs">${html}</code></div>` };
  }
  const lines = splitLines(html);
  numbers = numbers && lines.length <= MAX_LINE_NUMBERS;
  const cls = ['vw-lines', numbers ? 'nums' : '', wrap ? 'wrap' : '', prose ? 'prose' : 'mono'].filter(Boolean).join(' ');
  const w = String(lines.length).length;
  // A right-to-left line keeps the line numbers on the left and lines up on the right of its row.
  const body = lines.map((l, i) => `<div class="vl">${numbers ? `<span class="vn" data-n="${i + 1}"></span>` : ''}<span class="vc"${dirs?.lines[i] === 'rtl' ? ' dir="rtl"' : ''}>${l}</span></div>`).join('');
  return { html: `<div class="${cls}" style="--vw-digits:${w}ch"><code class="hljs">${body}</code></div>` };
}

function countLines(t) {
  let n = 1;
  for (let i = t.indexOf('\n'); i !== -1; i = t.indexOf('\n', i + 1)) n++;
  return t.endsWith('\n') ? n - 1 : n;
}

// ---------------------------------------------------------------- CSV
export function sniff(text) {
  // The separator most of the first lines have; then the one found most often. One odd line (a title,
  // a note, the break inside a quoted cell) doesn't decide.
  const lines = text.slice(0, 8192).split('\n').filter((l) => l.trim()).slice(0, 5);
  let best = ',', top = 0;
  for (const c of [',', ';', '\t', '|']) {
    let score = 0;
    for (const l of lines) {
      let k = 0, q = false;
      for (const ch of l) { if (ch === '"') q = !q; else if (ch === c && !q) k++; }
      if (k) score += 1000 + Math.min(k, 99);
    }
    if (score > top) { top = score; best = c; }
  }
  return best;
}
/** Parses CSV/TSV into rows of fields. `rows.lines[i]` is the file line (1-based) row i starts on,
 *  for "Copy reference" (a quoted field can span lines). */
export function parseCsv(text, sep) {
  const rows = [];
  rows.lines = [];
  let row = [], f = '', q = false, i = 0, line = 1, start = 1;
  const s = text.replace(/^\ufeff/, '');
  while (i < s.length) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
      if (c === '\n' || (c === '\r' && s[i + 1] !== '\n')) line++;
      f += c; i++; continue;
    }
    if (c === '"' && f === '') { q = true; i++; continue; }
    if (c === sep) { row.push(f); f = ''; i++; continue; }
    if (c === '\r' || c === '\n') {
      row.push(f); f = ''; rows.push(row); rows.lines.push(start); row = [];
      if (c === '\r' && s[i + 1] === '\n') i++;
      i++; start = ++line; continue;
    }
    f += c; i++;
  }
  if (f !== '' || row.length) { row.push(f); rows.push(row); rows.lines.push(start); }
  return rows;
}
// ---------------------------------------------------------------- HTML preview
function previewHtml(v) {
  const clean = ctx.sanitizePreview(v.doc.content, { baseDir: v.doc.dir, assetUrl: ctx.assetUrl });
  // The frame runs nothing (sandbox without allow-scripts) and its own CSP forbids every load
  // except inline styles and local images; links have been removed by the sanitizer.
  const csp = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob: asset: http://asset.localhost https://asset.localhost; style-src 'unsafe-inline'; font-src data:; form-action 'none'">`;
  const doc = /<head[^>]*>/i.test(clean) ? clean.replace(/<head([^>]*)>/i, `<head$1>${csp}`) : `${csp}${clean}`;
  return `<div class="vw-frame-wrap"><iframe class="vw-frame" sandbox="" referrerpolicy="no-referrer" title="Preview of ${esc(v.doc.name)}" srcdoc="${esc("<!doctype html>" + doc)}"></iframe></div>`;
}

// ---------------------------------------------------------------- rendering
const TOGS = {
  lines: ['Line numbers', '<path d="M10 6h10M10 12h10M10 18h10M4 5l1.2-.8V8M4 11.2c.3-1 2.3-1 2.3.2 0 .9-2.3 1.6-2.3 2.6h2.4M4 16.4h2.2l-1.2 1.4c1.6 0 1.6 2.2 0 2.2-.6 0-1-.2-1.2-.5"/>'],
  wrap: ['Wrap long lines', '<path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 15.5 12.5 18l2.5 2.5M4 18h5"/>'],
  textMono: ['Fixed-width font', '<path d="M6 7.5V5h12v2.5M12 5v14M9.5 19h5"/>'],
};
TOGS.textLines = TOGS.lines; TOGS.mdWrap = TOGS.wrap;
const ACTS = {
  filter: ['Filter rows', '<path d="M4 5.5h16l-6.2 7.2v5.6l-3.6 1.7v-7.3z"/>'],
  columns: ['Columns', '<rect x="3.5" y="5" width="17" height="14" rx="2"/><path d="M9.2 5v14M14.8 5v14"/>'],
};
TOGS.picFit = ['Fit the window', '<path d="M4 9V5.5A1.5 1.5 0 0 1 5.5 4H9M15 4h3.5A1.5 1.5 0 0 1 20 5.5V9M20 15v3.5a1.5 1.5 0 0 1-1.5 1.5H15M9 20H5.5A1.5 1.5 0 0 1 4 18.5V15"/>'];
TOGS.pdfFit = ['Fit the width', '<path d="M4 8v8M20 8v8M7.5 12h9M10 9.5 7.5 12l2.5 2.5M14 9.5l2.5 2.5-2.5 2.5"/>'];
TOGS.pdfDark = ['Dark pages', '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'];
TOGS.picDark = ['Dark background', '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>'];
const act = (name, on) => `<button type="button" class="icon-btn" data-act="${name}"${on === undefined ? ' aria-haspopup="true"' : ` aria-pressed="${on}"`} title="${ACTS[name][0]}" aria-label="${ACTS[name][0]}"><svg viewBox="0 0 24 24">${ACTS[name][1]}</svg></button>`;
const tog = (name, on) => `<button type="button" class="icon-btn" data-tog="${name}" aria-pressed="${on}" title="${TOGS[name][0]}" aria-label="${TOGS[name][0]}"><svg viewBox="0 0 24 24">${TOGS[name][1]}</svg></button>`;
// Markdown shown as written (`source`) is prose: wrapped unless turned off.
const wrapKey = (v) => (v.doc.source ? 'mdWrap' : 'wrap');
const wraps = (v) => pref(wrapKey(v), !!v.doc.source);

async function body(v) {
  const { doc, type } = v;
  const big = doc.content.length > MAX_RICH;
  v.formatted = null; v.note = '';
  if (big) v.note = `Large file (${ctx.fmtSize(doc.size ?? doc.content.length)}): shown as plain text.`;
  let graphNote = '';
  if (type.ext === 'svg' && !big && !doc.partial && !pref('svgCode', false)) {
    const m = await import('./picture.js');
    // from the text, so an earlier version shows as it was; scripts in an SVG don't run in an <img>, and it can't load anything
    const url = URL.createObjectURL(new Blob([doc.content], { type: 'image/svg+xml' }));
    v.mode = 'picture';
    v.pic = new m.Picture(url, { ctx, svg: m.svgSize(doc.content), dark: pref('picDark', false), failed: () => { if (view === v) { v.broken = true; redraw(v); } } });
    if (!v.broken) return { html: v.pic.html() };
    v.pic.destroy(); v.pic = null;
  }
  if (type.kind === 'json' && !big && v.graph) {
    // a file that can't be drawn (it doesn't parse, or it is too big) is shown as text, and says why
    v.gm = await import('./graph.js');
    const r = await v.gm.open(doc.content, { strict: ['json', 'geojson', 'webmanifest'].includes(type.ext), ctx: gctx, name: doc.name });
    if (r.g) { v.g = r.g; v.mode = 'graph'; return { html: r.g.html() }; }
    const why = r.error.replace(/^JSON Parse error:\s*/, '').replace(/,\s*(?:\.\.\.)?".*$/, '').replace(/\s+is not valid JSON$/, ''); // as format.js says it
    graphNote = `No graph: ${why}${/[.)]$/.test(why) ? '' : '.'}`;
  }
  if (type.kind === 'csv' && !big && !pref('csvRaw', false)) {
    v.table ||= T.keepChoices(T.newTable(parseCsv(doc.content, type.sep || sniff(doc.content))), v.before);
    v.mode = 'table';
    return { html: T.tableHtml(v.table, ctx.linkifyUrls) };
  }
  if (type.kind === 'html' && !big && pref('htmlPreview', false)) { v.mode = 'preview'; return { html: previewHtml(v) }; }
  v.mode = 'source';
  let text = doc.content;
  if (type.fmt && !big && !doc.partial && pref('formatted', true)) {
    const m = await (ctx.formatP ||= import('./format.js'));
    const r = await m.format(text, type.fmt, { ext: type.ext });
    if (r.text != null) { text = r.text; v.formatted = r.text; }
    else if (r.error) v.note = r.error;
  }
  if (graphNote) v.note = graphNote;
  if (v.broken) v.note = 'This SVG can’t be drawn, so its code is shown';
  const dense = !big && longLine(text);
  if (dense && !v.note) v.note = 'Very long lines: shown as plain text.';
  const lang = big || dense || text.length > MAX_COLOR ? null : type.lang;
  const html = ctx.linkifyUrls(lang ? await ctx.highlightCode(text, lang) : esc(text));
  const prose = type.kind === 'text' && !type.mono && !pref('textMono', false);
  return linesHtml(html, {
    dirs: (type.kind === 'text' || doc.source) && !big ? ctx.textDirs(text) : null, // Hebrew or Arabic lines run right to left
    plain: big || dense || countLines(text) > MAX_LINE_NUMBERS,
    numbers: type.kind === 'text' ? pref('textLines', false) : pref('lines', true),
    wrap: type.kind === 'text' || wraps(v),
    prose,
  });
}

/** Part of a large file is shown: Beginning, End, or All (when it isn't too large to read whole). */
const partSeg = (doc) => ctx.seg('part', [['start', 'Beginning'], ['end', 'End'], ...(doc.size <= ctx.WHOLE ? [['all', 'All']] : [])], doc.tail ? 'end' : 'start');
/** Where the shown part of a large file stops: how much more there is, and the ways to it. */
function partEdge(doc) {
  const shown = new Blob([doc.content]).size, rest = ctx.fmtSize(Math.max(0, doc.size - shown));
  const b = (val, label) => `<button type="button" class="card-btn" data-seg="part" data-val="${val}">${label}</button>`;
  return `<div class="vw-part" role="note"><span>${doc.tail ? `${rest} before this is not shown.` : `${rest} more is not shown.`}</span>${doc.tail ? b('start', 'Show the beginning') : b('end', 'Show the end')}${doc.size <= ctx.WHOLE ? b('all', 'Show all') : `<span class="vw-part-why">Files over ${ctx.fmtSize(ctx.WHOLE)} open whole in their program.</span>`}</div>`;
}
/** The toolbar's parts for the file on screen: its views, the tools of its type, and a note. */
export function tools() {
  const t = { view: '', type: '', note: view?.note || '', tabs: '' };
  if (!view || view.mode === 'binary') return t;
  if (view.doc.partial) {
    t.note = [`The ${view.doc.tail ? 'last' : 'first'} ${ctx.fmtSize(new Blob([view.doc.content]).size)} of ${ctx.fmtSize(view.doc.size)}`, view.note].filter(Boolean).join(' · ');
    t.view += partSeg(view.doc);
  }
  if (view.book?.names.length > 1) {
    t.tabs = view.book.names.map((n, i) => `<button type="button" data-act="sheet" data-val="${i}" dir="auto"${view.book.hidden[i] ? ' class="hid" title="Hidden in the workbook"' : ''} aria-pressed="${i === view.book.active}">${esc(n)}</button>`).join('');
  }
  const { type, doc, mode } = view, seg = ctx.seg;
  if (type.ext === 'svg' && !doc.partial && doc.content.length <= MAX_RICH) t.view += seg('svg', [['picture', 'Picture'], ['code', 'Code']], mode === 'picture' ? 'picture' : 'code');
  if (mode === 'pdf') { if (view.pic.ready) t.type = tog('pdfFit', view.pic.k == null) + tog('pdfDark', view.pic.dark); return t; }
  if (mode === 'picture') { if (view.pic.toggle) t.type = tog('picFit', view.pic.k == null) + tog('picDark', view.pic.dark); return t; }
  if (view.nb || type.kind === 'notebook') t.view += seg('nb', [['book', 'Notebook'], ['source', 'Source']], mode === 'source' ? 'source' : 'book');
  if (doc.content.length <= MAX_RICH) {
    if (type.kind === 'csv') t.view += seg('csv', [['table', 'Table'], ['raw', 'Raw']], mode === 'table' ? 'table' : 'raw');
    if (type.kind === 'html') t.view += seg('html', [['source', 'Source'], ['preview', 'Preview']], mode);
    if (type.kind === 'json') {
      const fmtOk = doc.content.length <= MAX_RICH; // the size the formatter takes
      t.view += seg('fmt', [...(fmtOk ? [['formatted', 'Formatted']] : []), ['original', 'Original'], ['graph', 'Graph']], mode === 'graph' ? 'graph' : fmtOk && pref('formatted', true) ? 'formatted' : 'original');
    } else if (type.fmt && mode === 'source' && doc.content.length <= 1024 * 1024) t.view += seg('fmt', [['formatted', 'Formatted'], ['original', 'Original']], pref('formatted', true) ? 'formatted' : 'original');
  }
  if (mode === 'table' && view.table.rows.length) t.type = act('filter', view.table.filtering) + act('columns');
  if (mode === 'graph') t.type = view.g.tools();
  else if (mode === 'source') {
    if (type.kind === 'text') t.type = tog('textLines', pref('textLines', false)) + (type.mono ? '' : tog('textMono', pref('textMono', false)));
    else t.type = tog('lines', pref('lines', true)) + tog(wrapKey(view), wraps(view));
  }
  return t;
}
/** What the status bar counts: the text on screen, or the rows and columns of a table. */
export function info() {
  if (!view || view.mode === 'binary') return null;
  if (view.mode === 'picture' || view.mode === 'pdf') return { counts: view.pic.counts() };
  if (view.mode === 'graph') { const s = view.g.status(); return { counts: [`${s.nodes.toLocaleString()} node${s.nodes === 1 ? '' : 's'}`, ...(s.path ? [`<bdi>${esc(s.path)}</bdi>`] : [])] }; }
  if (view.slides != null) { // a deck counts its slides first
    const t = view.doc.content, w = t.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’"״׳]*/gu)?.length || 0, n = (k, one) => `${k.toLocaleString()} ${one}${k === 1 ? '' : 's'}`;
    return { counts: [n(view.slides, 'slide'), n(w, 'word'), n(t.length, 'character')] };
  }
  return view.mode === 'table' ? T.info(view.table) : { text: view.formatted ?? view.doc.content, flowing: view.mode === 'doc' }; // no lines of its own
}

/** Renders `doc` (a file read by the host) as `type` (from filetypes.js). Resolves to HTML. */
export async function render(doc, type) {
  view?.g?.destroy(); view?.pic?.destroy();
  if (doc.card) return showCard(doc, type);
  if (type.kind === 'image' || type.kind === 'media') {
    const m = await import('./picture.js');
    const url = `${ctx.assetUrl(doc.path)}?v=${doc.modified || 0}`; // a changed file is fetched anew
    const o = { ctx, video: type.video, dark: pref('picDark', false), failed: () => failed(doc), decode: () => ctx.host.decodePicture(doc.path) };
    view = { doc, type, mode: 'picture', pic: type.kind === 'image' ? new m.Picture(url, o) : new m.Media(url, o) };
    return pictureHtml(view);
  }
  if (type.kind === 'pdf') { // drawn page by page by pdf.js (pdfview.js, lazy), which takes over the bytes
    const m = await import('./pdfview.js');
    doc.content = ''; // its text, once read (for Copy)
    const v = { doc, type, mode: 'pdf' };
    v.pic = new m.PdfView(doc.bytes, { ctx, doc, dark: pref('pdfDark', false), failed: (e) => failed(doc, e), note: (t) => { if (view === v) { v.note = t; ctx.changed(); } } });
    doc.bytes = null;
    view = v;
    return `<div class="vw" data-kind="pdf" data-picture><div class="vw-body">${v.pic.html()}</div></div>`;
  }
  if (type.kind === 'notebook' && doc.bytes && pref('nbSource', false)) { // the notebook's own JSON, as any code file
    doc.content = new TextDecoder().decode(doc.bytes);
    const v = { doc, type: { kind: 'code', lang: 'json', ext: 'json', label: type.label }, nb: type, extra: null };
    const b = await body(v);
    view = v;
    return `<div class="vw" data-kind="code"><div class="vw-body">${b.html}</div></div>`;
  }
  if (['docx', 'pptx', 'sheet', 'notebook', 'mail'].includes(type.kind)) {
    // converted by office.js (lazy); Word documents become ordinary HTML, so Contents, find, zoom and marks work
    const r = await (await import('./office.js')).render(doc, type, ctx);
    if (type.kind !== 'notebook') doc.bytes = null; // the file is not needed again; a change on disk reads it anew (a notebook keeps it for its Source view)
    if (r.error) {
      doc.card = { kind: 'error', label: type.label, ...r.error };
      return showCard(doc, type);
    }
    if (r.book) {
      const old = view?.doc.path === doc.path ? view.book : null; // read again after a change: same sheet, sorting and filters
      r.book.old = old; r.book.seen = new Set();
      const again = old ? r.book.names.indexOf(old.names[old.active]) : -1;
      if (again >= 0) r.book.active = again;
      view = { doc, type, mode: 'table', book: r.book, note: r.note, formatted: null };
      return `<div class="vw" data-kind="sheet"><div class="vw-body">${showSheet(r.book.active)}</div></div>`;
    }
    doc.content = r.text; // "Copy content" copies the text of the document
    const v = { doc, type, mode: 'doc', note: r.note, formatted: null, extra: r.extra };
    view = v;
    if (type.kind === 'pptx') v.slides = r.html.split('<section class="slide"').length - 1;
    return `<div class="vw" data-kind="${type.kind}"><div class="vw-body">${r.html}</div></div>`;
  }
  // the graph is chosen for the file on screen only: another file opens as Formatted or Original
  // a file read again (it changed on disk, or another view of it) keeps its sorting and filters
  const before = view?.doc.path === doc.path ? view.table || view.before : null;
  const v = { doc, type, before, broken: view?.doc === doc && view.broken, table: view?.doc === doc ? view.table : null, graph: view?.doc.path === doc.path && !!view.graph };
  const b = await body(v);
  view = v;
  const edge = doc.partial ? partEdge(doc) : '';
  return `<div class="vw" data-kind="${type.kind}"${v.mode === 'graph' ? ' data-graph' : v.mode === 'picture' ? ' data-picture' : ''}>${doc.tail ? edge : ''}<div class="vw-body">${b.html}</div>${doc.tail ? '' : edge}</div>`;
}

const pictureHtml = (v) => `<div class="vw" data-kind="${v.type.kind}" data-picture><div class="vw-body">${v.pic.html()}</div></div>`;
let cardMod = null;
async function showCard(doc, type) {
  cardMod ||= await import('./card.js');
  view = { doc, type, mode: 'binary', formatted: null };
  return `<div class="vw vw-binary">${cardMod.html(doc, ctx, icon(type.ext || type.kind !== 'text' ? type.kind : 'binary'))}</div>`;
}
/** The web view can't draw (or play) this picture or sound after all: a card takes its place. */
async function failed(doc, err) {
  if (view?.doc !== doc) return;
  const { type } = view;
  const { sniffBytes } = await import('./sniff.js');
  const found = sniffBytes(Uint8Array.from(doc.head || []), doc.name);
  doc.card = { kind: 'error', found: { ...found, label: found.unknown ? type.label : found.label, unknown: false }, picture: true,
    message: type.kind === 'pdf' ? (err?.name === 'InvalidPDFException' ? 'This PDF is damaged, or isn’t really a PDF.'
      : err instanceof TypeError || err?.name === 'UnknownErrorException' ? `Markly can’t show this PDF. It may need a newer version of ${ctx.IS_MAC ? 'macOS' : 'the system’s web view'} (${err.message}).` : `Markly can’t show this PDF here (${err?.message || err}).`)
      : `Markly can’t ${type.kind === 'image' ? 'show this picture' : 'play this file'} here. It may be damaged, or of a kind this system’s web view doesn’t support.` };
  const html = await showCard(doc, type), c = document.getElementById('mk-content');
  c.innerHTML = html; shown(c); ctx.changed();
}

/** Renders the file on screen again and puts it on the page. */
async function redraw(v) {
  const html = await render(v.doc, v.type);
  if (view?.doc !== v.doc) return;
  const c = document.getElementById('mk-content');
  c.innerHTML = html; shown(c); ctx.changed();
}

/** Takes up sheet `i` of the workbook on screen and returns its HTML. */
function showSheet(i) {
  const { book, doc } = view;
  const t = book.table(i);
  if (!book.seen.has(i)) {
    const was = book.old?.names.indexOf(book.names[i]) ?? -1;
    if (was >= 0 && book.old.seen.has(was)) T.keepChoices(t, book.old.table(was));
    book.seen.add(i);
  }
  book.active = i; view.table = t;
  doc.content = T.toTsv(t); // "Copy content" copies the sheet, ready to paste in a spreadsheet
  return t.chart ? `<p class="vw-none">“${esc(book.names[i])}” is a chart, which Markly doesn't show.</p>` : !t.rows.length ? `<p class="vw-none">“${esc(book.names[i])}” is empty.</p>` : T.tableHtml(t, ctx.linkifyUrls);
}

/** The formatted text, when the Formatted view is on screen (for "Copy formatted"). */
export const formattedText = () => (view && view.mode === 'source' ? view.formatted : null);
/** A second way to copy what is on screen: { label, done, text }, or null. */
export function copyExtra() {
  if (view?.mode === 'table') return { label: 'Copy as Markdown table', done: 'Copied as a Markdown table', text: T.toMarkdown(view.table) };
  const text = formattedText();
  return text && { label: 'Copy formatted', done: 'Copied formatted text', text };
}

// ---------------------------------------------------------------- the table's tools
let filterTimer = 0;
function filterSoon(input) {
  const t = view.table;
  t.filters[input.dataset.col] = input.value;
  clearTimeout(filterTimer);
  filterTimer = setTimeout(() => { if (view?.table === t) redrawRows(); }, 120);
}
/** Only the rows: the filter being typed in keeps its focus. */
function redrawRows() {
  const el = document.querySelector('#mk-content .vw-body');
  if (!el) return;
  T.arrange(view.table);
  el.querySelector('tbody').innerHTML = T.bodyHtml(view.table, ctx.linkifyUrls);
  el.querySelector('.vw-more').textContent = T.moreHtml(view.table);
  ctx.changed();
}
function redrawTable() {
  document.querySelector('#mk-content .vw-body').innerHTML = T.tableHtml(view.table, ctx.linkifyUrls);
  ctx.changed();
}

let pop = null;
function closeColumns() { pop?.remove(); pop = null; removeEventListener('pointerdown', popOutside, true); removeEventListener('keydown', popEsc, true); }
const popOutside = (e) => { if (!pop?.contains(e.target)) closeColumns(); };
const popEsc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeColumns(); document.querySelector('#mk-tools [data-act="columns"]')?.focus(); } };
/** The list of columns, under its button (or the More button, when it is in there). */
function showColumns(button) {
  if (pop) { closeColumns(); return; }
  const t = view.table;
  const at = (button.offsetWidth ? button : document.getElementById('btn-more')).getBoundingClientRect();
  pop = document.createElement('div');
  pop.className = 'menu vw-columns'; pop.setAttribute('role', 'dialog'); pop.setAttribute('aria-label', 'Columns');
  const draw = () => {
    pop.innerHTML = `<label class="vw-col"><input type="checkbox" data-header${t.header ? ' checked' : ''}><span>First row has the names</span></label><div class="menu-sep"></div>
      <div class="vw-cols">${T.columns(t).map((c) => `<label class="vw-col"><input type="checkbox" data-col="${c.col}"${c.on ? ' checked' : ''}><span dir="auto">${esc(c.name)}</span></label>`).join('')}</div>
      <div class="menu-sep"></div><button type="button" class="menu-clear" data-all${t.hidden.size ? '' : ' disabled'}>Show all columns</button>`;
  };
  draw();
  pop.addEventListener('change', (e) => {
    const { col, header } = e.target.dataset;
    if (header !== undefined) { t.header = e.target.checked; draw(); pop.querySelector('[data-header]').focus(); }
    else {
      if (e.target.checked) t.hidden.delete(+col); else t.hidden.add(+col);
      pop.querySelector('[data-all]').disabled = !t.hidden.size;
    }
    redrawTable();
  });
  pop.addEventListener('click', (e) => { if (e.target.matches('[data-all]')) { t.hidden.clear(); draw(); redrawTable(); } });
  document.body.append(pop);
  pop.style.top = `${at.bottom + 4}px`;
  pop.style.left = `${Math.max(8, Math.min(at.left, innerWidth - pop.offsetWidth - 8))}px`;
  addEventListener('pointerdown', popOutside, true); addEventListener('keydown', popEsc, true);
  pop.querySelector('input').focus({ preventScroll: true });
}

/** Handles clicks on the view's own controls (in the toolbar or a table); returns true when it re-rendered. */
export async function click(e, contentEl) {
  if (!view) return false;
  const b = e.target.closest('[data-seg], [data-tog], [data-act], [data-card], .vw-sort');
  if (!b) return false;
  if (b.dataset.card) { cardMod.click(b); return true; }
  if (b.dataset.tog?.startsWith('pic')) { view.pic.toggle(b.dataset.tog); if (b.dataset.tog === 'picDark') setPref('picDark', view.pic.dark); return true; }
  if (b.dataset.tog?.startsWith('pdf')) { view.pic.toggle(b.dataset.tog); if (b.dataset.tog === 'pdfDark') setPref('pdfDark', view.pic.dark); return true; }
  const v = view;
  if (b.dataset.tog?.startsWith('gr')) { v.g?.action(b.dataset.tog); return true; } // Collapse all, Expand all, Fit
  if (b.classList.contains('vw-sort')) {
    const col = +b.dataset.col;
    const s = v.table.sort;
    v.table.sort = !s || s.col !== col ? { col, dir: 1 } : s.dir > 0 ? { col, dir: -1 } : null;
    redrawTable();
    if (e.detail === 0) contentEl.querySelector(`.vw-sort[data-col="${col}"]`)?.focus({ preventScroll: true }); // keyboard: keep focus
    return true;
  }
  if (b.dataset.act === 'filter') {
    v.table.filtering = !v.table.filtering;
    if (!v.table.filtering) v.table.filters = {};
    redrawTable();
    if (v.table.filtering) contentEl.querySelector('.vw-filter')?.focus();
    return true;
  }
  if (b.dataset.act === 'columns') { showColumns(b); return true; }
  if (b.dataset.act === 'sheet') {
    contentEl.querySelector('.vw-body').innerHTML = showSheet(+b.dataset.val);
    contentEl.parentElement.scrollTop = 0;
    ctx.changed();
    const tab = document.querySelector('#mk-tabs [aria-pressed="true"]');
    tab?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    if (!e.detail) tab?.focus({ preventScroll: true });
    return true;
  }
  if (b.dataset.seg === 'part') { ctx.reopen({ load: b.dataset.val === 'all' ? 'whole' : b.dataset.val }); return true; }
  if (b.dataset.seg) {
    const val = b.dataset.val;
    if (b.dataset.seg === 'csv') setPref('csvRaw', val === 'raw');
    if (b.dataset.seg === 'svg') setPref('svgCode', val === 'code');
    if (b.dataset.seg === 'html') setPref('htmlPreview', val === 'preview');
    if (b.dataset.seg === 'nb') setPref('nbSource', val === 'source');
    if (b.dataset.seg === 'fmt') { v.graph = val === 'graph'; if (!v.graph) setPref('formatted', val === 'formatted'); }
  } else if (b.dataset.tog) setPref(b.dataset.tog, b.getAttribute('aria-pressed') !== 'true');
  else return false;
  const html = await render(v.doc, v.nb || v.type);
  if (view !== null && view.doc !== v.doc) return false; // another file opened meanwhile
  contentEl.innerHTML = html;
  shown(contentEl);
  ctx.changed();
  return true;
}

export function clear() { closeColumns(); view?.g?.destroy(); view?.pic?.destroy(); view = null; }

// ---------------------------------------------------------------- graph hooks (see app.js)
/** The page was filled with what render() returned: the graph needs the elements to draw in. */
export function shown(el) {
  view?.g?.mount(el.querySelector('.gr'));
  view?.pic?.mount(el.querySelector('.pic, .med, .pdf'));
  if (view?.mode === 'binary') cardMod?.mount(el);
  if (view?.extra) { // a notebook's math and diagrams, drawn now that their places are on the page
    ctx.attachSources(el, view.extra.sources);
    ctx.renderMath(el).then(() => ctx.renderDiagrams(el)).then(() => ctx.changed()).catch((e) => console.error(e));
  }
}
const live = () => (view?.mode === 'graph' && view.g.el?.isConnected ? view.g : null);
/** Zoom keys and buttons: true when the graph took them (dir 0 resets to 100%). */
export function zoom(dir) {
  if ((view?.mode === 'picture' || view?.mode === 'pdf') && view.pic.set) { view.pic.zoom(dir); return true; }
  const g = live(); if (g) g.zoomStep(dir);
  return !!g;
}
/** Find: the number of matches in the graph, or null when it isn't shown (the page's text is searched then). */
export const find = (q) => (view?.mode === 'pdf' && view.pic.ready ? view.pic.find(q) : live()?.find(q)) ?? null; // a PDF answers from its text
/** What the zoom box shows when the view zooms itself (a picture), or null. */
export const zoomText = () => ((view?.mode === 'picture' || view?.mode === 'pdf') && view.pic.zoomText?.()) || null;
/** Before printing: a PDF draws all its pages first (false: it can't, it is too long); null for other views. */
export const print = async () => (view?.mode === 'pdf' ? view.pic.print() : null);
export const findGo = (i) => (view?.mode === 'pdf' ? view.pic.findGo(i) : live()?.goto(i));
/** The right-click menu items for what is under the pointer in the graph, or null. */
export const menu = (t) => (t.closest?.('.gr') && live()?.menu(t)) || null;
/** Shows the selected value's line in the text: Formatted or Original, as the reader has them. */
async function toSource() {
  const v = view, g = v?.g, n = g?.selected;
  if (!n) return;
  const at = v.gm.indexPath(n);
  v.graph = false;
  const html = await render(v.doc, v.type);
  if (view.doc !== v.doc) return;
  const c = document.getElementById('mk-content');
  c.innerHTML = html;
  shown(c);
  ctx.changed();
  // the formatted text has other lines than the file: find the same value in it
  const text = view.formatted ?? v.doc.content;
  const line = text === v.doc.content ? n.line : v.gm.nodeAt(v.gm.parseTree(text).root, at)?.line;
  const row = line && c.querySelectorAll('.vl')[line - 1];
  if (!row) return;
  const sc = c.closest('#mk-scroller');
  sc.scrollTop += row.getBoundingClientRect().top - sc.getBoundingClientRect().top - sc.clientHeight / 3;
  row.classList.add('ref-flash');
  row.addEventListener('animationend', () => row.classList.remove('ref-flash'), { once: true });
}
