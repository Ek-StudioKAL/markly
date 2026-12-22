// Claude skills (.skill): a zip holding a folder with SKILL.md and the files it uses (guides, scripts,
// templates, pictures). Loaded lazily by office.js, which has already run the zip guard; office.js then
// finishes and sanitizes the HTML like every other format, so nothing here is trusted.
//
// One scrolling page: the skill's name and description (SKILL.md's front matter) with its other properties,
// the list of files, then SKILL.md and every other file under a heading of its own path. Markdown goes
// through the app's renderer (its headings one level down, under the file's), code through highlight.js,
// other text as it is, pictures as data: URLs within a budget. Nothing runs and nothing is fetched. A link
// from one file to another in the skill becomes an in-page link to that file's heading.
import { load as yamlLoad } from 'js-yaml';
import { OfficeError } from './office.js';
import { fileType } from './filetypes.js';
import { esc, openZip, pictures, resolve, unescapePath, extOf, IMAGES, MB, WHY } from './xmlutil.js';

const MAX_SHOWN = 512 * 1024; // characters of one text file; the rest is counted
const MAX_TEXT = 8 * MB; // characters of all text files together; the rest are listed only
const JUNK = /(^|\/)(__MACOSX\/|\.DS_Store$|Thumbs\.db$|\._)/;
const WEB = /^(https?:|mailto:|tel:)/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const n = (k) => k.toLocaleString('en');
const size = (b) => (b < 1024 ? `${b} B` : b < MB ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / MB).toFixed(1)} MB`);

/** Text of a file, or null when it looks binary (a NUL byte, or not UTF-8). */
function text(bytes) {
  if (bytes.subarray(0, 8000).includes(0)) return null;
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); } catch { return null; }
}

/** Front matter at the top of SKILL.md: [data or null, body]. */
function frontMatter(src) {
  const m = /^---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(src);
  if (!m) return [null, src];
  let data = null;
  try { data = yamlLoad(m[1]); } catch { /* shown as written below */ }
  return [data && typeof data === 'object' && !Array.isArray(data) ? data : { 'front matter': m[1] }, src.slice(m[0].length)];
}

const value = (v) => (v == null ? '—' : Array.isArray(v) ? v.map((x) => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ') : typeof v === 'object' ? JSON.stringify(v) : String(v));

/** The skill in `bytes` as unsanitized HTML, with a note. */
export async function convert(bytes, ctx) {
  const zip = openZip(bytes);
  let names = zip.names().filter((p) => !p.endsWith('/') && !JUNK.test(p));
  // SKILL.md nearest the top; its folder is the skill's folder
  const skillMd = names.filter((p) => /(^|\/)SKILL\.md$/i.test(p)).sort((a, b) => a.split('/').length - b.split('/').length)[0];
  const root = skillMd ? skillMd.slice(0, skillMd.length - 8) : '';
  const shown = (p) => (root && p.startsWith(root) ? p.slice(root.length) : p);
  names = names.sort((a, b) => (a === skillMd ? -1 : b === skillMd ? 1 : shown(a).split('/').length - shown(b).split('/').length || shown(a).localeCompare(shown(b))));
  if (!names.length) throw new OfficeError(`Can't show this skill`, `${ctx.doc.name} is an empty package: it holds no files.`);
  const ids = new Map(names.map((p, i) => [p, `sk-f-${i + 1}`]));
  const pics = pictures(zip);
  const sources = [];
  let left = MAX_TEXT, cut = 0, listed = 0;

  /** In-page links for the files of the skill, pictures from the zip; nothing outside is fetched. */
  const local = (path, html) => {
    const dom = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
    for (const a of dom.querySelectorAll('a.heading-anchor')) a.remove();
    for (const a of dom.querySelectorAll('a[href]')) {
      const h = a.getAttribute('href').trim();
      if (WEB.test(h) || h.startsWith('#')) continue;
      const to = !SCHEME.test(h) && resolve(path, unescapePath(h.split(/[#?]/)[0]));
      const real = to && (zip.find(to) || zip.find(to.replace(/\/$/, '') + '/SKILL.md'));
      if (real && ids.has(real)) a.setAttribute('href', '#' + ids.get(real)); else a.removeAttribute('href');
    }
    return dom.body.innerHTML;
  };
  const markdown = async (path, src) => {
    const r = await ctx.renderMarkdown(src, {
      baseDir: '', // pictures are looked up in the zip, by the path the Markdown gives
      assetUrl: (p) => { const to = resolve(path, unescapePath(p.replace(/^\/+/, ''))); const got = pics.get(to); return got.src || 'about:blank'; },
    });
    const base = sources.length;
    sources.push(...r.sources);
    return local(path, r.html.replace(/data-(tex|mmd)="(\d+)"/g, (_, k, i) => `data-${k}="${+i + base}"`)
      .replace(/<(\/?)h([1-5])\b/g, (_, s, l) => `<${s}h${+l + 1}`)); // the file's heading is the h2
  };
  const code = async (src, lang, label) => {
    let body = src.replace(/\s+$/, ''), more = '';
    if (body.length > MAX_SHOWN) {
      const keep = body.slice(0, MAX_SHOWN).replace(/\n[^\n]*$/, '');
      more = `<p class="sk-cut">${n(body.slice(keep.length).split('\n').length - 1)} more lines hidden.</p>`;
      body = keep;
    }
    const hl = lang ? await ctx.highlightCode(body, lang) : esc(body);
    return `<div class="code-block${lang || /[\u2500-\u259F]/.test(body) ? '' : ' plain'}"><div class="code-head"><span class="code-lang">${esc(label)}</span><button class="code-copy" type="button" aria-label="Copy code">Copy</button></div><pre><code class="hljs">${hl}</code></pre></div>${more}`;
  };

  // ---------------------------------------------------------------- SKILL.md: the name and description
  let fm = null, body = '';
  const raw = skillMd && zip.read(skillMd), mdText = raw && text(raw);
  if (mdText != null) [fm, body] = frontMatter(mdText);
  const title = fm?.name != null ? value(fm.name) : (ctx.doc.name || '').replace(/\.skill$/i, '');
  const out = [`<h1>${esc(title)}</h1>`];
  if (fm?.description != null) out.push(`<p class="sk-desc">${esc(value(fm.description))}</p>`);
  const props = fm ? Object.entries(fm).filter(([k]) => k !== 'name' && k !== 'description') : [];
  if (props.length) out.push(`<table class="sk-props"><tbody>${props.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(value(v))}</td></tr>`).join('')}</tbody></table>`);
  const total = names.reduce((s, p) => s + zip.size(p), 0);
  out.push(`<p class="sk-meta">Claude skill · ${n(names.length)} file${names.length === 1 ? '' : 's'} · ${size(total)}</p>`);
  if (!skillMd) out.push(`<p class="sk-warn">This package has no SKILL.md, so Claude would not load it as a skill. Its files are shown below.</p>`);

  // ---------------------------------------------------------------- the list of files
  out.push('<h2>Files</h2><ul class="sk-files">');
  for (const p of names) {
    const parts = shown(p).split('/');
    out.push(`<li><a href="#${ids.get(p)}">${parts.length > 1 ? `<span class="sk-dir">${esc(parts.slice(0, -1).join('/'))}/</span>` : ''}${esc(parts[parts.length - 1])}</a> <span class="sk-size">${size(zip.size(p))}</span></li>`);
  }
  out.push('</ul>');

  // ---------------------------------------------------------------- every file
  for (const p of names) {
    const name = shown(p), ext = extOf(name), t = fileType(name);
    out.push(`<span id="${ids.get(p)}"></span><h2 class="sk-file">${esc(name)}</h2>`);
    if (IMAGES[ext]) {
      const r = pics.get(p);
      out.push(r.src ? `<p><img alt="${esc(name)}" src="${r.src}"></p>` : `<p class="sk-none">${WHY[r.why]}</p>`);
      continue;
    }
    if (zip.size(p) > left) { listed++; out.push(`<p class="sk-none">Not shown: ${size(zip.size(p))}, over what Markly shows of one skill. Open the skill's folder to see it.</p>`); continue; }
    const src = p === skillMd ? (mdText != null ? body : null) : text(zip.read(p) || new Uint8Array());
    if (src == null) { out.push(`<p class="sk-none">Binary file, ${size(zip.size(p))}: not shown.</p>`); continue; }
    left -= src.length;
    if (!src.trim()) { out.push('<p class="sk-none">Empty file.</p>'); continue; }
    if (t?.kind === 'md') {
      if (src.length > MAX_SHOWN) cut++;
      out.push(`<div class="sk-md">${await markdown(p, src.length > MAX_SHOWN ? src.slice(0, MAX_SHOWN) : src)}</div>`);
    } else {
      const lang = t?.lang || (t?.kind === 'json' ? 'json' : null);
      if (src.length > MAX_SHOWN) cut++;
      out.push(await code(src, lang, t?.label || (ext && ext !== name.toLowerCase() ? ext.toUpperCase() : 'Text')));
    }
  }
  const note = ['Claude skill: scripts are shown, never run', cut && `${cut} long file${cut === 1 ? '' : 's'} cut short`, listed && `${listed} file${listed === 1 ? '' : 's'} listed only`, pics.omitted && `${pics.omitted} picture${pics.omitted === 1 ? '' : 's'} left out`].filter(Boolean).join(' · ');
  return { html: out.join('\n'), note, extra: { sources } };
}
