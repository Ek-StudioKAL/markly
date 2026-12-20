// Jupyter notebooks (.ipynb): our own reader, loaded lazily by office.js. `convert(bytes, ctx) -> { html, extra }`;
// office.js then finishes and sanitizes the HTML like every other format, so nothing here is trusted.
//
// A notebook is JSON (nbformat 4; nbformat 3 is turned into the same shape). Markdown cells go through the
// app's own Markdown renderer (headings, tables, math; `extra.sources` carries the math for viewer.js to draw
// once the page is in place), code cells through highlight.js in the notebook's language. Of each output the
// richest safe version is shown, in Jupyter's own order: HTML, Markdown, SVG, PNG, JPEG, GIF, plain text.
// Pictures become <img> with a data: address, so an SVG can't run anything. JavaScript and widgets are never
// run: a bundle that needs them shows its plain text. Remote pictures are not fetched (office.js sees to it).
import { ZipError } from './zipguard.js';

const MAX_LINES = 400, MAX_CHARS = 60000; // of one text output; the rest is counted, not shown
const MAX_HTML = 1024 * 1024; // an HTML output larger than this is not shown
const MAX_IMG = 12 * 1024 * 1024; // characters of one base64 picture
const IMG = ['image/png', 'image/jpeg', 'image/gif'];

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const join = (s) => (Array.isArray(s) ? s.join('') : s == null ? '' : String(s)); // a field is a string or its lines
// Colour codes and other escape sequences; a progress bar redraws its line with \r, so only the last version stays.
const ANSI = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b[@-Z\\-_]/g;
export const tidy = (s) => join(s).replace(ANSI, '').replace(/\r\n/g, '\n').split('\n').map((l) => (l.includes('\r') ? l.split('\r').filter(Boolean).pop() ?? '' : l)).join('\n');
const n = (k) => k.toLocaleString('en');

/** A text output as a block, cut at MAX_LINES / MAX_CHARS with a count of what is hidden. */
export function textBlock(t, cls = 'nb-text') {
  t = t.replace(/\n+$/, '');
  const lines = t.split('\n');
  if (lines.length <= MAX_LINES && t.length <= MAX_CHARS) return `<pre class="${cls}">${esc(t)}</pre>`;
  let keep = lines.slice(0, MAX_LINES).join('\n');
  if (keep.length > MAX_CHARS) keep = keep.slice(0, MAX_CHARS);
  const rest = lines.length - keep.split('\n').length;
  const what = rest > 0 ? `${n(rest)} more line${rest === 1 ? '' : 's'}` : `${n(t.length - keep.length)} more characters`;
  return `<pre class="${cls}">${esc(keep)}</pre><div class="nb-cut">${what} hidden. Source shows the whole file.</div>`;
}

const b64 = (v) => { const s = join(v).replace(/\s+/g, ''); return s.length <= MAX_IMG && /^[A-Za-z0-9+/]+={0,2}$/.test(s) ? s : null; };
const utf8b64 = (s) => { const b = new TextEncoder().encode(s); let t = ''; for (let i = 0; i < b.length; i += 8192) t += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return btoa(t); };
const img = (src) => `<img class="nb-img" alt="Output picture" src="${src}">`;

// nbformat 3 names: the output types, and the mime types that are bare keys
const V3 = { text: 'text/plain', html: 'text/html', png: 'image/png', jpeg: 'image/jpeg', svg: 'image/svg+xml', latex: 'text/latex', javascript: 'application/javascript', json: 'application/json' };
function v4(o) {
  if (o.output_type === 'pyout' || (o.output_type === 'display_data' && !o.data)) {
    const data = {};
    for (const k in V3) if (o[k] != null) data[V3[k]] = o[k];
    return { output_type: o.output_type === 'pyout' ? 'execute_result' : 'display_data', data, execution_count: o.prompt_number };
  }
  return o.output_type === 'pyerr' ? { ...o, output_type: 'error' } : o.output_type === 'stream' && !o.name ? { ...o, name: o.stream } : o;
}

/** The notebook as HTML. `ctx` brings renderMarkdown(src) -> { html, sources } and highlightCode(code, lang) -> html. */
export async function build(nb, ctx) {
  const v3 = !Array.isArray(nb.cells);
  const cells = v3 ? nb.worksheets.flatMap((w) => w.cells || []) : nb.cells;
  const meta = nb.metadata || {};
  const lang = String(meta.language_info?.name || meta.kernelspec?.language || meta.language || 'python').toLowerCase();
  const sources = [];
  // markdown of a cell: its math and diagrams are numbered across the whole notebook
  const markdown = async (src, attachments) => {
    if (attachments) { // ![](attachment:name.png): the cell carries the picture
      src = src.replace(/attachment:([^)\s"'<>]+)/g, (all, name) => {
        let k = name;
        try { k = decodeURIComponent(name); } catch { /* as written */ }
        const a = attachments[k] || attachments[name], mime = a && IMG.find((m) => a[m]), d = mime && b64(a[mime]);
        return d ? `data:${mime};base64,${d}` : all;
      });
    }
    const r = await ctx.renderMarkdown(src);
    const base = sources.length;
    sources.push(...r.sources);
    return r.html.replace(/data-(tex|mmd)="(\d+)"/g, (_, k, i) => `data-${k}="${+i + base}"`).replace(/<a class="heading-anchor"[^>]*>#<\/a>\s*/g, '');
  };

  /** One output; `label` is the Out [n] of an execute_result. */
  const output = async (o) => {
    if (o.output_type === 'error') {
      const tb = tidy(Array.isArray(o.traceback) ? o.traceback.join('\n') : o.traceback), head = `${tidy(o.ename)}: ${tidy(o.evalue)}`;
      return textBlock(tb.trim() ? tb : head, 'nb-text nb-err');
    }
    if (o.output_type === 'stream') return textBlock(tidy(o.text), `nb-text${o.name === 'stderr' ? ' nb-err' : ''}`);
    const d = o.data || {};
    let html = d['text/html'] != null ? join(d['text/html']) : null;
    if (html != null && (/<script/i.test(html) || html.length > MAX_HTML)) html = null; // scripts are not run; what is too big is not shown
    if (html != null) return `<div class="nb-html">${ctx.tame ? ctx.tame(html) : html}</div>`;
    if (d['text/markdown'] != null) return `<div class="nb-md">${await markdown(join(d['text/markdown']))}</div>`;
    if (d['image/svg+xml'] != null && join(d['image/svg+xml']).length <= MAX_IMG) return img(`data:image/svg+xml;base64,${utf8b64(join(d['image/svg+xml']))}`);
    for (const m of IMG) { const x = d[m] != null && b64(d[m]); if (x) return img(`data:${m};base64,${x}`); }
    if (d['text/plain'] != null) return textBlock(tidy(d['text/plain']));
    const kinds = Object.keys(d).join(', ');
    return kinds ? `<div class="nb-none">Output not shown (${esc(kinds)})</div>` : '';
  };

  const out = [];
  for (const c of cells) {
    const src = join(c.source ?? c.input);
    if (c.cell_type === 'markdown' || c.cell_type === 'heading') {
      if (src.trim()) out.push(`<div class="nb-cell nb-md">${await markdown(c.cell_type === 'heading' ? `${'#'.repeat(c.level || 1)} ${src}` : src, c.attachments)}</div>`);
    } else if (c.cell_type === 'code') {
      let outs = (c.outputs || []).map(v4);
      outs = outs.reduce((a, o) => { // consecutive stream pieces of one kind are one output, as in Jupyter
        const last = a[a.length - 1];
        if (o.output_type === 'stream' && last?.output_type === 'stream' && last.name === o.name) last.text = join(last.text) + join(o.text); else a.push({ ...o });
        return a;
      }, []);
      if (!src.trim() && !outs.length) continue; // the empty cell at the end of most notebooks
      const count = c.execution_count ?? c.prompt_number;
      const code = src.replace(/\s+$/, '');
      let h = `<div class="nb-cell"><div class="code-block"><div class="code-head"><span class="code-lang">In [${count ?? ' '}]</span><button class="code-copy" type="button" aria-label="Copy code">Copy</button></div><pre><code class="hljs">${code ? await ctx.highlightCode(code, c.language || lang) : ''}</code></pre></div>`;
      for (const o of outs) {
        const body = await output(o);
        if (body) h += `<div class="nb-out">${o.output_type === 'execute_result' && o.execution_count != null ? `<span class="nb-label">Out [${o.execution_count}]</span>` : ''}${body}</div>`;
      }
      out.push(h + '</div>');
    } else if (src.trim()) out.push(`<div class="nb-cell">${textBlock(src, 'nb-text nb-raw')}</div>`);
  }
  return { html: out.join('\n'), extra: { sources } };
}

/** The notebook in `bytes` as unsanitized HTML. Rejects (ZipError) when it is not a notebook. */
export async function convert(bytes, ctx) {
  let nb;
  try { nb = JSON.parse(new TextDecoder().decode(bytes)); } catch { throw new ZipError('notzip'); }
  if (!nb || typeof nb !== 'object' || (!Array.isArray(nb.cells) && !Array.isArray(nb.worksheets))) throw new ZipError('notzip');
  return build(nb, ctx);
}
