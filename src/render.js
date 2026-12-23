// Markdown -> sanitized HTML pipeline (CommonMark + GFM + extras).
import MarkdownIt from 'markdown-it';
import footnote from 'markdown-it-footnote';
import anchor from 'markdown-it-anchor';
import { full as emoji } from 'markdown-it-emoji';
import frontMatter from 'markdown-it-front-matter';
import taskLists from 'markdown-it-task-lists';
import alerts from 'markdown-it-github-alerts';
import mark from 'markdown-it-mark';
import { mathPlugin, mathBlockHtml, sources, ensureKatexCss } from './math.js';
import { ALIASES as HL_NAMES, DEPS as HL_DEPS, LOADERS as HL_LOADERS } from './gen/hljs-langs.js';
import DOMPurify from 'dompurify';
import { isLocalRef, resolvePath } from './path.js';

// highlight.js core, each grammar and the YAML parser are loaded on demand: a document only pays
// for the languages its code blocks actually use (plain prose loads none of them).
let hljs = null;
let yamlLoad = null;
const hlLoaded = new Set();

const ALIAS = { sh: 'bash', zsh: 'bash', shell: 'bash', console: 'bash', ps: 'powershell', ps1: 'powershell', pwsh: 'powershell',
  bat: 'dos', cmd: 'dos', batch: 'dos', yml: 'yaml', js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', py: 'python', rb: 'ruby', rs: 'rust', cs: 'csharp', 'c#': 'csharp', 'c++': 'cpp',
  html: 'xml', xhtml: 'xml', svg: 'xml', vue: 'xml', md: 'markdown', docker: 'dockerfile', kt: 'kotlin', toml: 'ini', jsonc: 'json', json5: 'json', proto: 'protobuf' };

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// --- Bare URLs in code and plain text: spans that open with Ctrl+click (app.js), not links ---
// Works on escaped HTML: `&amp;` belongs to the URL; any other entity, a quote or a tag ends it.
const BARE_URL = /\bhttps?:\/\/(?:[^\s<>"'`&]|&amp;)+/gi;
const CLOSERS = { ')': '(', ']': '[', '}': '{' };
function trimUrl(u) {
  for (;;) {
    const c = u[u.length - 1];
    if (u.endsWith('&amp;')) u = u.slice(0, -5);
    else if ('.,:;!?*'.includes(c)) u = u.slice(0, -1);
    else if (CLOSERS[c] && u.split(c).length > u.split(CLOSERS[c]).length) u = u.slice(0, -1); // unbalanced
    else return u;
  }
}
/** Wraps the http(s) URLs in `html` in `.bare-url` spans. `html` is escaped text or highlight.js
 *  output: a URL can't cross a tag, and the tags themselves hold none. */
export function linkifyUrls(html) {
  if (!html.includes('://')) return html;
  return html.replace(BARE_URL, (u) => {
    const url = trimUrl(u);
    if (url.length <= url.indexOf('://') + 3) return u;
    return `<span class="bare-url" data-url="${url}">${url}</span>${u.slice(url.length)}`;
  });
}

// --- Right-to-left text (Hebrew, Arabic, …) in code blocks and plain text files ---
// Each line takes the direction of its first letter, as a paragraph with dir="auto" does. A line with
// no letters (blank, numbers, symbols, emoji) follows its block, which takes the direction most of its
// lines have (on a tie, that of the first line with letters).
const RTL_CHARS = /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFE\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const FIRST_STRONG = /[\p{L}\u200E\u200F]/u; // letters, plus the LRM and RLM marks
/** 'rtl' or 'ltr' by the first letter of `s`, or '' when it has none. */
export const textDir = (s) => { const m = FIRST_STRONG.exec(s); return m ? (RTL_CHARS.test(m[0]) ? 'rtl' : 'ltr') : ''; };
/** The direction of `text` as a block and of each of its lines (`text.split('\n')`), or null when
 *  it has no right-to-left letters at all (then all of it is left-to-right). */
export function textDirs(text) {
  if (!RTL_CHARS.test(text)) return null;
  const own = text.split('\n').map(textDir);
  let n = 0;
  for (const d of own) n += d === 'rtl' ? 1 : d === 'ltr' ? -1 : 0;
  const block = n > 0 || (n === 0 && own.find(Boolean) === 'rtl') ? 'rtl' : 'ltr';
  return { block, lines: own.map((d) => d || block) };
}
/** Splits highlighted HTML into lines, closing and reopening the spans that cross a line break. */
export function splitLines(html) {
  const out = [];
  const stack = [];
  let cur = '';
  const re = /(<span[^>]*>)|(<\/span>)|(\n)|([^<\n]+|<[^>]*>)/g;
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
/** A code block shown as plain text (no highlighting): its direction and its HTML. A line that runs
 *  the other way from the block is a `.code-line` box, aligned to its own start (style.css). */
function plainCode(code) {
  const d = textDirs(code);
  if (!d) return { dir: 'ltr', html: linkifyUrls(esc(code)) };
  const html = code.split('\n').map((line, i) => {
    const h = linkifyUrls(esc(line)); // a URL never spans lines
    return d.lines[i] === d.block ? h : `<span class="code-line" dir="${d.lines[i]}">${h}</span>`;
  }).join('\n');
  return { dir: d.block, html };
}

function slugify(s) {
  return String(s).trim().toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const md = MarkdownIt({ html: true, linkify: true, typographer: false, breaks: false });
md.use(frontMatter, () => {})
  .use(footnote)
  .use(taskLists, { label: true })
  .use(emoji)
  .use(mark)
  .use(alerts)
  .use(mathPlugin)
  .use(anchor, {
    slugify,
    level: [1, 2, 3, 4, 5, 6],
    permalink: anchor.permalink.linkInsideHeader({ symbol: '#', placement: 'before', class: 'heading-anchor', ariaHidden: true }),
  });

// --- Source lines: each block says which lines of the file it was rendered from (1-based, both ends
// included), so "Copy reference" (ref.js) can point to them. A code block also says on which line its
// code starts (data-code-line). The lines count from the very top of the file, front matter included.
md.core.ruler.push('source_lines', (state) => {
  for (const t of state.tokens) {
    if (t.map && t.block && t.nesting >= 0 && t.type !== 'inline') {
      t.attrSet('data-line', String(t.map[0] + 1));
      t.attrSet('data-line-end', String(t.map[1]));
    }
  }
});
const lineAttrs = (t) => (t.map ? ` data-line="${t.map[0] + 1}" data-line-end="${t.map[1]}"` : '');
// Callouts are rendered by their plugin, which leaves out a block's attributes.
const alertOpen = md.renderer.rules.alert_open;
md.renderer.rules.alert_open = (tokens, idx, opts, env, self) =>
  alertOpen(tokens, idx, opts, env, self).replace('<div', `<div${lineAttrs(tokens[idx])}`);

// --- Front matter: collapsible "properties" panel ---
function fmValue(v) {
  if (v === null || v === undefined) return '<span class="fm-null">—</span>';
  if (Array.isArray(v)) return v.map((x) => `<span class="fm-chip">${esc(typeof x === 'object' ? JSON.stringify(x) : x)}</span>`).join(' ');
  if (v instanceof Date) return esc(v.toISOString().replace(/T00:00:00\.000Z$/, '').replace('.000Z', 'Z'));
  if (typeof v === 'object') return `<code>${esc(JSON.stringify(v))}</code>`;
  return esc(v);
}
md.renderer.rules.front_matter = (tokens, idx) => {
  const raw = tokens[idx].meta || '';
  let body;
  try {
    const data = yamlLoad(raw);
    if (data && typeof data === 'object' && !Array.isArray(data)) {
      const rows = Object.entries(data).map(([k, v]) => `<tr><th>${esc(k)}</th><td>${fmValue(v)}</td></tr>`).join('');
      body = `<table class="fm-table">${rows}</table>`;
    }
  } catch { /* fall through to raw */ }
  if (!body) body = `<pre class="fm-raw"><code>${esc(raw)}</code></pre>`;
  return `<details class="front-matter"${lineAttrs(tokens[idx])}><summary>Properties</summary>${body}</details>\n`;
};

// --- Tables: wrapped for horizontal scrolling. The outer box has no style of its own; with the
// "Wide tables" page width it spans the room a table may take, so the table can centre in it. ---
md.renderer.rules.table_open = (tokens, idx) => `<div class="table-bleed"><div class="table-wrap"><table${lineAttrs(tokens[idx])}>\n`;
md.renderer.rules.table_close = () => '</table></div></div>\n';

const BOX = /[\u2500-\u259F]/; // drawn with lines and blocks (a tree, a diagram): wrapping would break it
// --- Code fences: highlight.js, copy button, mermaid placeholder, ```math ---
// Highlighted code is always left-to-right, even in a right-to-left list item or quote. A block shown
// as plain text (no language, `text`, or one without a grammar) runs the way its lines do, and the
// whole block follows, its header included.
md.renderer.rules.fence = (tokens, idx) => {
  const t = tokens[idx];
  const info = t.info ? md.utils.unescapeAll(t.info).trim() : '';
  const lang = (info.split(/\s+/)[0] || '').toLowerCase();
  const code = t.content;
  if (lang === 'mermaid') {
    // Source kept in a side table: DOMPurify drops attributes containing "-->".
    return `<div class="mermaid-block"${lineAttrs(t)} data-mmd="${sources.push(code) - 1}"><div class="mermaid-status">Rendering diagram…</div></div>\n`;
  }
  if (lang === 'math' || lang === 'katex') return mathBlockHtml(code, lineAttrs(t));
  const l = ALIAS[lang] || lang;
  let html, dir = 'ltr';
  const prose = (!lang || HL_NAMES[l] === 'plaintext') && !BOX.test(code); // plain text wraps unless told not to (style.css)
  if (l && HL_NAMES[l] !== 'plaintext' && hljs && hljs.getLanguage(l)) {
    try { html = hljs.highlight(code, { language: l, ignoreIllegals: true }).value; } catch { html = esc(code); }
    html = linkifyUrls(html);
  } else ({ html, dir } = plainCode(code));
  const label = lang || 'text';
  return `<div class="code-block${prose ? ' plain' : ''}" dir="${dir}"${lineAttrs(t)}><div class="code-head"><span class="code-lang">${esc(label)}</span>` +
    `<button class="code-copy" type="button" aria-label="Copy code">Copy</button></div>` +
    `<pre><code class="hljs${l ? ' language-' + esc(l) : ''}"${t.map ? ` data-code-line="${t.map[0] + 2}"` : ''}>${html}</code></pre></div>\n`;
};
md.renderer.rules.code_block = (tokens, idx, opts, env, self) => {
  const { dir, html } = plainCode(tokens[idx].content);
  const at = tokens[idx].map ? ` data-code-line="${tokens[idx].map[0] + 1}"` : '';
  return `<pre${self.renderAttrs(tokens[idx])} dir="${dir}"><code${at}>${html}</code></pre>\n`;
};
md.renderer.rules.code_inline = (tokens, idx, opts, env, self) =>
  `<code${self.renderAttrs(tokens[idx])}>${linkifyUrls(esc(tokens[idx].content))}</code>`;

// --- Sanitizing (documents may come from anywhere; the webview has IPC access) ---
let ctx = { baseDir: '', assetUrl: (p) => p };
const LOCAL_SRC_TAGS = new Set(['IMG', 'VIDEO', 'AUDIO', 'SOURCE']);
DOMPurify.addHook('uponSanitizeAttribute', (node, data) => {
  const v = data.attrValue;
  if (!v) return;
  if (data.attrName === 'src' && LOCAL_SRC_TAGS.has(node.nodeName) && isLocalRef(v) && !/^data:/i.test(v)) {
    const local = resolvePath(ctx.baseDir, v.split('#')[0]);
    data.attrValue = ctx.assetUrl(local);
    if (node.nodeName === 'IMG') node.setAttribute('data-local-src', local);
  } else if (data.attrName === 'srcset' && LOCAL_SRC_TAGS.has(node.nodeName)) {
    data.attrValue = v.split(',').map((part) => {
      const [u, ...rest] = part.trim().split(/\s+/);
      return [isLocalRef(u) ? ctx.assetUrl(resolvePath(ctx.baseDir, u)) : u, ...rest].join(' ');
    }).join(', ');
  } else if (data.attrName === 'href' && /^[a-zA-Z]:[\\/]/.test(v)) {
    data.attrValue = 'file:///' + v.replace(/\\/g, '/'); // keep absolute Windows paths clickable
  }
});
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.nodeName === 'A') node.removeAttribute('target');
  if (node.nodeName === 'IMG') { node.setAttribute('loading', 'lazy'); node.setAttribute('decoding', 'async'); }
});

const PURIFY = {
  ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto|tel|file|asset):|[^a-z]|[a-z+.-]+(?:[^a-z+.\-:]|$))/i,
  FORBID_TAGS: ['style', 'form', 'textarea', 'select'],
  ADD_ATTR: ['align'],
};

/** Sanitizes HTML made from an Office document (office.js): only web, mail and phone links and in-page anchors survive. */
// The strict link pattern would also drop every attribute whose value isn't a word (merged cells, list numbering), so those are named.
export const sanitizeDoc = (html) => DOMPurify.sanitize(html, { ...PURIFY, ALLOWED_URI_REGEXP: /^(?:https?:|mailto:|tel:|#)/i, ADD_URI_SAFE_ATTR: ['colspan', 'rowspan', 'start', 'type'] });

const fenceLang = (t) => ((t.info ? md.utils.unescapeAll(t.info).trim() : '').split(/\s+/)[0] || '').toLowerCase();

function addLang(need, lang) {
  const name = HL_NAMES[ALIAS[lang] || lang];
  if (name) { need.add(name); for (const d of HL_DEPS[name] || []) need.add(d); }
}

/** Loads highlight.js grammars (plus the grammars they embed) and js-yaml as the tokens require. */
async function ensureDeps(tokens, extra = []) {
  const need = new Set();
  let yaml = false;
  for (const l of extra) addLang(need, l);
  for (const t of tokens) {
    if (t.type === 'front_matter') yaml = true;
    else if (t.type === 'fence') addLang(need, fenceLang(t));
  }
  const jobs = [];
  if (yaml && !yamlLoad) jobs.push(import('js-yaml').then((m) => { yamlLoad = m.load; }));
  const missing = [...need].filter((n) => !hlLoaded.has(n));
  if (missing.length) {
    jobs.push((async () => {
      const [core, ...mods] = await Promise.all([hljs ? null : import('highlight.js/lib/core'), ...missing.map((n) => HL_LOADERS[n]())]);
      hljs ??= core.default || core;
      missing.forEach((n, i) => { hljs.registerLanguage(n, mods[i].default || mods[i]); hlLoaded.add(n); });
      // Re-assert alias ownership exactly as when all grammars are registered up front.
      for (const [alias, owner] of Object.entries(HL_NAMES)) if (alias !== owner && hlLoaded.has(owner)) hljs.registerAliases(alias, { languageName: owner });
    })());
  }
  if (jobs.length) await Promise.all(jobs);
}

/** Renders Markdown to sanitized HTML. `sources` holds raw math/diagram sources (see attachSources). */
export async function renderMarkdown(src, { baseDir = '', assetUrl = (p) => p } = {}) {
  if (src.charCodeAt(0) === 0xfeff) src = src.slice(1);
  const env = {};
  const tokens = md.parse(src, env);
  await ensureDeps(tokens);
  ctx = { baseDir, assetUrl };
  sources.length = 0;
  const html = DOMPurify.sanitize(md.renderer.render(tokens, md.options, env), PURIFY);
  return { html, sources: sources.splice(0) };
}

/** Highlights a whole file (text/code views); loads the grammar first. Returns HTML. */
export async function highlightCode(code, lang) {
  await ensureDeps([], [lang]);
  const l = ALIAS[lang] || lang;
  if (!hljs || !hljs.getLanguage(l)) return esc(code);
  try { return hljs.highlight(code, { language: l, ignoreIllegals: true }).value; } catch { return esc(code); }
}

// --- HTML file preview: a whole document, sanitized like Markdown, shown in a sandboxed frame ---
const PREVIEW = {
  WHOLE_DOCUMENT: true,
  ALLOWED_URI_REGEXP: PURIFY.ALLOWED_URI_REGEXP,
  ADD_TAGS: ['style'],
  FORBID_TAGS: ['script', 'iframe', 'frame', 'frameset', 'object', 'embed', 'applet', 'base', 'meta', 'link', 'form', 'portal', 'noscript', 'template'],
  FORBID_ATTR: ['srcdoc', 'action', 'formaction', 'ping', 'http-equiv'],
  ADD_ATTR: ['align'],
};
let previewing = false;
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (!previewing) return;
  // Links can't navigate anywhere from the preview; the address stays visible as a tooltip.
  if (node.hasAttribute('href') && node.nodeName !== 'USE') { node.setAttribute('title', node.getAttribute('href')); node.removeAttribute('href'); }
  if (node.hasAttribute('xlink:href') && !/^#/.test(node.getAttribute('xlink:href'))) node.removeAttribute('xlink:href');
});
/** Sanitizes an HTML file for the preview frame; local images resolve from the file's folder. */
export function sanitizePreview(src, { baseDir = '', assetUrl = (p) => p } = {}) {
  ctx = { baseDir, assetUrl };
  previewing = true;
  try { return DOMPurify.sanitize(src, PREVIEW); } finally { previewing = false; }
}

/** Attaches raw math/diagram sources to the placeholders of freshly inserted HTML. */
export function attachSources(root, list) {
  root.querySelectorAll('[data-tex]').forEach((el) => { el._src = list[+el.dataset.tex]; });
  root.querySelectorAll('[data-mmd]').forEach((el) => { el._src = list[+el.dataset.mmd]; });
}

// --- Mermaid: loaded lazily only when a document contains diagrams ---
let mermaidP = null;
const MERMAID_LIGHT = {
  darkMode: false, fontSize: '14px',
  primaryColor: '#e7f5f2', primaryBorderColor: '#8ccfc2', primaryTextColor: '#1c2129',
  secondaryColor: '#ebf4fa', secondaryBorderColor: '#a7cbe3', tertiaryBorderColor: '#d5d9e0',
  lineColor: '#8a929d', textColor: '#1c2129', clusterBorder: '#d5d9e0',
  actorBkg: '#e7f5f2', actorBorder: '#8ccfc2', actorTextColor: '#1c2129', actorLineColor: '#b8bec7', signalColor: '#5d6673', signalTextColor: '#1c2129',
  noteBkgColor: '#fff8db', noteBorderColor: '#ead27a', noteTextColor: '#3d3200', labelBoxBkgColor: '#e7f5f2', labelBoxBorderColor: '#8ccfc2',
};
const MERMAID_DARK = {
  darkMode: true, fontSize: '14px', background: '#171a1f',
  primaryColor: '#12352f', primaryBorderColor: '#2f9585', primaryTextColor: '#e6e8eb',
  secondaryColor: '#152c3b', secondaryBorderColor: '#3a7ca3', tertiaryColor: '#1d2127', tertiaryBorderColor: '#3a414b',
  lineColor: '#7d8590', textColor: '#dfe3e8', mainBkg: '#12352f', nodeBorder: '#2f9585', edgeLabelBackground: '#171a1f', clusterBkg: '#1d2127', clusterBorder: '#3a414b',
  actorBkg: '#12352f', actorBorder: '#2f9585', actorTextColor: '#e6e8eb', actorLineColor: '#4a515c', signalColor: '#9aa3ae', signalTextColor: '#dfe3e8',
  noteBkgColor: '#3a3320', noteBorderColor: '#7a6a30', noteTextColor: '#f0e6c0', labelBoxBkgColor: '#12352f', labelBoxBorderColor: '#2f9585', labelTextColor: '#e6e8eb', loopTextColor: '#dfe3e8',
};
let mermaidSeq = 0;
export async function renderMermaid(root, dark) {
  const blocks = root.querySelectorAll('.mermaid-block');
  if (!blocks.length) return;
  mermaidP ??= import('mermaid').then((m) => m.default);
  // Mermaid renders $$…$$ labels with KaTeX, which needs its stylesheet.
  const needsCss = [...blocks].some((b) => b._src && b._src.includes('$$'));
  const [mermaid] = await Promise.all([mermaidP, needsCss ? ensureKatexCss() : null]);
  // the page's own light colours, which differ on macOS
  const [bg, surface] = ['--bg', '--surface'].map((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim());
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    theme: 'base',
    fontFamily: 'InterVariable, "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif',
    themeVariables: dark ? MERMAID_DARK : { ...MERMAID_LIGHT, background: surface, edgeLabelBackground: surface, tertiaryColor: bg, clusterBkg: bg },
  });
  for (const b of blocks) {
    const id = `mmd-${++mermaidSeq}`;
    try {
      const { svg } = await mermaid.render(id, b._src);
      b.innerHTML = svg;
      b.classList.remove('mermaid-error');
    } catch (e) {
      document.getElementById(id)?.remove();
      document.getElementById('d' + id)?.remove();
      b.classList.add('mermaid-error');
      b.innerHTML = `<div class="mermaid-status">Diagram error: ${esc(e?.message || e)}</div><pre><code>${esc(b._src)}</code></pre>`;
    }
  }
}

export { renderMath } from './math.js';
