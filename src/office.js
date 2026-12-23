// Office documents (Word, spreadsheets, PowerPoint, RTF, OpenDocument text and EPUB books) and the two readers
// built the same way, Jupyter notebooks and e-mail messages: what every format shares. Loaded
// lazily by viewer.js when such a file is opened; each format's converter loads on top of it.
//
//   bytes (read by the host, at most `type.max`) -> zip guard (zipguard.js) -> converter (docx.js, odt.js, epub.js, …)
//   -> HTML -> `finish`: right-to-left directions, contents ids, safe links and images, tables,
//   then the sanitizer -> { html, text, note }.
// A spreadsheet is not HTML: its module opens it as a book of tables (sheet.js) -> { book, note }.
//
// A new format adds a line to FORMATS and a converter module with `convert(bytes, ctx) -> html` (or
// `{ html, note, extra }`: a note for the toolbar, and what the viewer needs once the page is shown). Anything
// that can't be shown rejects with an OfficeError (title and message for the reader, never a stack
// trace or a piece of the document).
import { guardZip, isZip, ZipError } from './zipguard.js';

const MB = 1024 * 1024;
const FORMATS = {
  docx: { noun: 'Word document', load: () => import('./docx.js'), note: 'Simplified view: no layout, headers, footers or comments' },
  doc: { noun: 'Word document', load: () => import('./olddoc.js'), oldFormats: true, note: 'Simplified view: text, lists and tables only' },
  rtf: { noun: 'rich text document', load: () => import('./rtf.js'), oldFormats: true, note: 'Simplified view: text, lists, tables and pictures only' },
  odt: { noun: 'OpenDocument text document', load: () => import('./odt.js'), oldFormats: true, note: 'Simplified view: no layout, headers or footers' }, // oldFormats: .fodt is one XML file, not a zip
  skill: { noun: 'skill', load: () => import('./skill.js'), note: 'Claude skill: scripts are shown, never run' },
  epub: { noun: 'book', load: () => import('./epub.js'), note: 'Simplified view: text and pictures only' },
  pptx: { noun: 'presentation', load: () => import('./pptx.js'), note: 'Text outline, not the slides’ layout', short: 'text outline' },
  sheet: { noun: 'spreadsheet', load: () => import('./sheet.js'), oldFormats: true, note: '' },
  notebook: { noun: 'notebook', load: () => import('./notebook.js'), oldFormats: true, note: 'Outputs are shown as saved: nothing runs' },
  mail: { noun: 'e-mail message', load: () => import('./mail.js'), oldFormats: true, note: 'Simplified view: attachments are listed, not opened' },
};
const WORKING_AFTER = 400; // ms before "Opening…" shows
const GIVE_UP_AFTER = 60000; // ms

export class OfficeError extends Error {
  constructor(title, message) { super(message); this.name = 'OfficeError'; this.title = title; }
}

const fmt = (n) => (n < MB ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB`);

/** The words for a file that can't be opened: { title, message }. */
function describe(err, doc, noun, ext) {
  const name = doc.name, slides = noun === 'presentation';
  let code = err instanceof ZipError ? err.code : /password|encrypt/i.test(err?.message) ? 'encrypted' : 'damaged';
  if (code === 'ole' && /^(OpenDocument|book|skill)/.test(noun)) code = 'notzip'; // an old Word file is no OpenDocument or book: not "an older Word document" to save again
  const m = {
    ole: `${name} is not a modern ${ext} file. It may be protected with a password, or it may be an older ${slides ? 'PowerPoint presentation (.ppt)' : 'Word document (.doc)'}. Open it in ${slides ? 'PowerPoint and save it as .pptx' : 'Word and save it as .docx'} to view it here.`,
    notzip: `${name} is not a valid ${noun}. It may have been renamed from another kind of file, or it may be damaged.`,
    encrypted: `${name} is protected with a password, so Markly can't open it.`,
    damaged: `${name} is damaged or incomplete, so Markly can't read it.`,
    unsupported: `${name} uses a compression Markly doesn't support.`,
    toomany: `${name} holds more parts than Markly will open (the limit is 5,000). This can mean the file is damaged or was made to cause harm.`,
    toobig: `${name} would expand to more than Markly will open (200 MB). This can mean the file is damaged or was made to cause harm.`,
    slow: `${name} took too long to open, so Markly gave up. It may be damaged or very complex.`,
  }[code];
  const what = { spreadsheet: 'spreadsheet', presentation: 'presentation', book: 'book', skill: 'skill', notebook: 'notebook', 'e-mail message': 'message' }[noun] || 'document';
  return { title: `Can't show this ${what}`, message: m ?? `${name} is damaged or incomplete, so Markly can't read it.` };
}

// ---------------------------------------------------------------- right-to-left text
// A block takes the direction of its first letter, as a paragraph with dir="auto" does, except that
// one with no letters (a number, a symbol) follows the block it is in, and a whole document follows
// the direction most of its blocks have.
const RTL_CHARS = /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFE\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
const FIRST_STRONG = /[\p{L}\u200E\u200F]/u;
const dirOf = (s) => { const m = FIRST_STRONG.exec(s); return m ? (RTL_CHARS.test(m[0]) ? 'rtl' : 'ltr') : ''; };
const DIR_BLOCKS = 'ul,ol,li,blockquote,table,caption,figcaption,p,h1,h2,h3,h4,h5,h6,td,th,dt,dd';

function setDirections(root) {
  let n = 0;
  for (const el of root.querySelectorAll('p,h1,h2,h3,h4,h5,h6,li,td,th')) {
    const d = dirOf(el.textContent);
    if (d) n += d === 'rtl' ? 1 : -1;
  }
  const main = n > 0 ? 'rtl' : 'ltr';
  for (const el of root.querySelectorAll(DIR_BLOCKS)) { // parents come first
    el.setAttribute('dir', dirOf(el.textContent) || el.parentElement?.closest('[dir]')?.getAttribute('dir') || main);
  }
  return main;
}

// ---------------------------------------------------------------- plain text, for Copy content
const BLOCK = /^(P|H[1-6]|SECTION|DETAILS|SUMMARY|UL|OL|LI|TABLE|THEAD|TBODY|TFOOT|TR|DIV|BLOCKQUOTE|DL|DT|DD|FIGURE|FIGCAPTION|CAPTION|HR|BR)$/;
function plainText(root) {
  const lines = [];
  const walk = (el) => {
    let buf = '';
    const flush = () => { const t = buf.replace(/\s+/g, ' ').trim(); if (t) lines.push(t); buf = ''; };
    for (const c of el.childNodes) {
      if (c.nodeType === 3) buf += c.data;
      else if (c.nodeType !== 1) continue;
      else if (c.tagName === 'TR') { flush(); lines.push([...c.cells].map((x) => x.textContent.replace(/\s+/g, ' ').trim()).join('\t')); }
      else if (BLOCK.test(c.tagName)) { flush(); walk(c); }
      else buf += c.textContent;
    }
    flush();
  };
  walk(root);
  return lines.join('\n');
}

// ---------------------------------------------------------------- the common finishing steps
const IMG_OK = /^data:image\/(png|jpe?g|gif|bmp|webp|svg\+xml);base64,/i;
const LINK_OK = /^(https?:|mailto:|tel:|#)/i;

/** Untrusted HTML (a mail's body, a notebook's output) as a balanced piece of its own, so that a stray </div>
 *  can't reach the markup around it (a forged header block), without the names it could borrow from the app. */
function tame(html, dropImages = false) {
  const root = new DOMParser().parseFromString(`<body>${html}`, 'text/html').body;
  if (dropImages) for (const i of root.querySelectorAll('img')) if (!IMG_OK.test(i.getAttribute('src') || '')) i.remove(); // a tracking pixel leaves no trace
  for (const el of root.querySelectorAll('[class],[id],[name],[for],[slot],[is]')) for (const a of ['class', 'id', 'name', 'for', 'slot', 'is']) el.removeAttribute(a);
  return root.innerHTML;
}

// What survives of an inline style: looks only, nothing that moves, covers or loads (position, float, margins,
// url(), z-index …), and no colours: a mail written for white paper stays readable in the dark theme.
const STYLE_OK = /^(text-align|vertical-align|font-weight|font-style|text-decoration|white-space)$/;
const GONE = ['bgcolor', 'color', 'background', 'srcset', 'poster', 'face', 'border', 'cellpadding', 'cellspacing', 'ping'];
/** The last look at a sanitized document: attributes and elements the sanitizer lets through that could load something or take over the page. */
function scrub(root) {
  for (const el of root.querySelectorAll('image,use,feImage,foreignObject,link,meta,base,select,textarea,option,fieldset,datalist,output,button:not(.code-copy),input:not(.task-list-item-checkbox)')) el.remove();
  for (const el of root.querySelectorAll('*')) {
    for (const a of GONE) el.removeAttribute(a);
    if (/^(TABLE|TR|TD|TH|COL|COLGROUP|THEAD|TBODY|TFOOT)$/.test(el.tagName)) { el.removeAttribute('width'); el.removeAttribute('height'); }
    const st = el.getAttribute('style');
    if (st == null) continue;
    const keep = st.split(';').map((d) => d.split(':')).filter(([k, v]) => v && STYLE_OK.test(k.trim().toLowerCase()) && /^[\w\s.,%-]+$/.test(v)).map(([k, v]) => `${k.trim()}:${v.trim()}`).join(';');
    if (keep) el.setAttribute('style', keep); else el.removeAttribute('style');
  }
}

/** Makes mammoth's (or any converter's) HTML fit for the page; `sanitize` is the Markdown pipeline's. */
function finish(html, sanitize) {
  // An inert document: nothing in it loads or runs while it is changed.
  const dom = new DOMParser().parseFromString(`<body>${html}`, 'text/html');
  const root = dom.body;
  for (const img of root.querySelectorAll('img')) {
    if (IMG_OK.test(img.getAttribute('src') || '')) continue;
    const s = dom.createElement('span'); // an image that isn't embedded (or can't be drawn by a browser) is never fetched
    s.className = 'vw-missing'; s.textContent = '[image not shown]';
    img.replaceWith(s);
  }
  for (const a of root.querySelectorAll('a[href]')) {
    const h = a.getAttribute('href');
    if (!LINK_OK.test(h)) { a.removeAttribute('href'); continue; }
    if (h[0] !== '#') { a.classList.add('external'); a.title = h; }
  }
  [...root.querySelectorAll('h1,h2,h3,h4')].forEach((h, i) => { h.id = `mk-h-${i + 1}`; }); // the Contents panel lists these
  for (const t of [...root.querySelectorAll('table')]) {
    if (t.parentElement.closest('table, .table-wrap')) continue; // (the Markdown renderer's tables come wrapped)
    const bleed = dom.createElement('div'), wrap = dom.createElement('div');
    bleed.className = 'table-bleed'; wrap.className = 'table-wrap';
    t.replaceWith(bleed); bleed.append(wrap); wrap.append(t);
  }
  // The sanitizer drops `dir`, so the directions go on afterwards: values of ours, on a safe document.
  const safe = new DOMParser().parseFromString(`<body>${sanitize(root.innerHTML)}`, 'text/html').body;
  scrub(safe);
  const main = setDirections(safe);
  const text = plainText(safe);
  return { html: `<div class="vw-doc" dir="${main}">${safe.innerHTML}</div>`, text };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Converts `doc` (read by host.readBinary) as `type`. Resolves to { html, text, note } or
 *  { error: { title, message } }. `ctx` is the viewer's: it carries the sanitizer. */
export async function render(doc, type, ctx) {
  const f = FORMATS[{ odt: 'odt', ott: 'odt', fodt: 'odt' }[type.ext] || (FORMATS[type.ext] ? type.ext : type.kind)]; // these share the 'docx' kind: Contents, find, zoom and marks work the same
  ctx = { ...ctx, tame };
  const fail = (err) => ({ error: err instanceof OfficeError ? { title: err.title, message: err.message } : describe(err, doc, f.noun, '.' + type.ext) });
  if (doc.tooLarge) {
    return { error: { title: 'Too large to show', message: `${doc.name} is ${fmt(doc.size)}. Markly opens ${f.noun}s up to ${fmt(type.max)}.` } };
  }
  const bytes = doc.bytes;
  if (!bytes) return { error: { title: `Can't show this version`, message: `Markly shows ${f.noun}s as they are now, not earlier versions of them.` } };
  let busy = null;
  const timer = setTimeout(() => {
    busy = document.createElement('div');
    busy.className = 'vw-opening'; busy.setAttribute('role', 'status'); busy.textContent = `Opening ${doc.name}…`;
    document.body.append(busy);
  }, bytes.length > 2 * MB ? 0 : WORKING_AFTER);
  try {
    await sleep(bytes.length > 2 * MB ? 40 : 0); // let a big file's "Opening…" paint first
    if (!f.oldFormats || isZip(bytes)) guardZip(bytes); // .xls is not a zip file
    const mod = await f.load();
    const give = sleep(GIVE_UP_AFTER).then(() => { throw new ZipError('slow'); });
    const macro = /^(docm|xlsm|pptm)$/.test(type.ext);
    if (mod.open) return { book: await Promise.race([mod.open(bytes), give]), note: macro ? 'Macro-enabled file: macros never run' : f.note };
    let out = await Promise.race([mod.convert(bytes, { ...ctx, doc }), give]); // HTML, or { html, note, extra }
    if (typeof out === 'string') out = { html: out };
    const r = finish(out.html, ctx.sanitizeDoc);
    return { ...r, extra: out.extra, note: macro ? `Macro-enabled file: macros never run · ${f.short || 'simplified view'}` : out.note?.startsWith(f.note) ? out.note : [out.note, f.note].filter(Boolean).join(' · ') }; // a converter's note may be the whole note, or something to add
  } catch (err) {
    return fail(err);
  } finally {
    clearTimeout(timer);
    busy?.remove();
  }
}
