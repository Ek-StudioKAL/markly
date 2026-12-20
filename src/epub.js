// Books: .epub as one scrolling document: the title and author, then every chapter in reading order.
// Loaded lazily by office.js, which has already run the zip guard. Only fflate (through xmlutil.js) and
// DOMParser are used.
//
// META-INF/container.xml names the package file (OPF); its spine gives the chapters. Each chapter's body
// is rebuilt here tag by tag from a list of safe ones: the book's styles, scripts, forms, frames, audio and
// video are never carried over, and nothing is fetched (a picture or link that points outside the book is
// not loaded). Pictures come out of the zip as data: URLs, up to a total (the rest say so, and so does the
// note). A link to another chapter or to a place in one becomes an in-page anchor; one that leads nowhere
// loses its link. A book with DRM (an encrypted chapter) is refused; obfuscated fonts are no DRM.
import { ZipError } from './zipguard.js';
import { OfficeError } from './office.js';
import { esc, nodes, kids, kid, desc, attr, parseXml, decode, resolve, unescapePath, safeId, openZip, pictures, WHY } from './xmlutil.js';

const FONT_KEY = /idpf\.org\/2008\/embedding|ns\.adobe\.com\/pdf\/enc#RC/; // algorithms that only hide a font
const MAX_DEPTH = 200;
const SKIP = /^(script|style|head|title|meta|link|noscript|template|object|iframe|embed|audio|video|canvas|form|input|button|select|textarea|map|applet|datalist|col|colgroup)$/;
// tags kept as they are, or renamed; every other tag is dropped and its content kept
const KEEP = Object.fromEntries(('p div h1 h2 h3 h4 h5 h6 ul ol li dl dt dd blockquote pre code em i strong b u s del ins sub sup small br hr table thead tbody tfoot tr td th caption ' +
  'a figure figcaption span cite q abbr mark kbd samp var aside ruby rt rp details summary').split(' ').map((t) => [t, t]));
Object.assign(KEEP, { strike: 's', tt: 'code' });
const BEFORE = /^(table|thead|tbody|tfoot|tr|ul|ol|dl)$/; // an anchor can't sit inside these, so it goes before them
const WEB = /^(https?:|mailto:|tel:)/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const num = (v, max = 1000) => (/^\d{1,4}$/.test(v || '') && +v >= 1 && +v <= max ? v : '');

/** The book as unsanitized HTML, with the note for the reader. Rejects when the file is not a book. */
export async function convert(bytes) {
  const zip = openZip(bytes);
  const read = (name) => { const n = zip.find(name); return n && zip.read(n); };

  // ---------------------------------------------------------------- container, package, spine
  const cont = read('META-INF/container.xml'), croot = cont && parseXml(decode(cont));
  const roots = croot ? desc(croot, 'rootfile') : [];
  const rf = roots.find((r) => /opf|oebps-package/.test(attr(r, 'media-type') || '')) || roots[0];
  const opfPath = rf && zip.find(unescapePath(attr(rf, 'full-path') || ''));
  if (!opfPath) throw new ZipError('notzip');
  const opf = parseXml(decode(zip.read(opfPath)));
  if (!opf || opf.localName !== 'package') throw new ZipError('damaged');
  const manifest = new Map();
  for (const it of desc(kid(opf, 'manifest'), 'item')) manifest.set(attr(it, 'id'), { path: resolve(opfPath, unescapePath((attr(it, 'href') || '').split('#')[0])), type: attr(it, 'media-type') || '' });
  const spine = kids(kid(opf, 'spine'), 'itemref').map((r) => manifest.get(attr(r, 'idref'))).filter(Boolean)
    .filter((m) => /^(application\/xhtml\+xml|text\/html|image\/)/.test(m.type));
  const index = new Map(spine.map((m, i) => [m.path, i])); // chapter file -> its number, for links between chapters

  // DRM: encrypted chapters. A hidden font is not that.
  const enc = read('META-INF/encryption.xml'), eroot = enc && parseXml(decode(enc));
  const locked = new Set(eroot ? desc(eroot, 'EncryptedData').filter((d) => !FONT_KEY.test(attr(kid(d, 'EncryptionMethod'), 'Algorithm') || ''))
    .map((d) => unescapePath(attr(desc(d, 'CipherReference')[0], 'URI') || '')) : []);
  if (spine.some((m) => locked.has(m.path))) throw new OfficeError(`Can't show this book`, 'This book is protected with DRM (copy protection), so Markly can\u2019t open it. Books without DRM open normally.');

  const meta = kid(opf, 'metadata');
  const title = kid(meta, 'title')?.textContent.trim(), authors = kids(meta, 'creator').map((a) => a.textContent.trim()).filter(Boolean);

  // ---------------------------------------------------------------- chapters
  const pics = pictures(zip);
  const have = new Set(); // ids written to the page
  const head = (title ? `<h1>${esc(title)}</h1>` : '') + (authors.length ? `<p class="epub-author">${esc(authors.join(', '))}</p>` : '');
  const out = [head];
  let ticked = Date.now();

  const image = (path, src, alt) => {
    if (!src || SCHEME.test(src.trim())) return `<span class="vw-missing">${WHY.missing}</span>`; // never fetched
    const to = resolve(path, unescapePath(src.split(/[#?]/)[0])), r = locked.has(to) ? { why: 'missing' } : pics.get(to); // an encrypted picture is only noise
    return r.src ? `<img alt="${esc(alt || '')}" src="${r.src}">` : `<span class="vw-missing">${WHY[r.why]}</span>`;
  };

  /** The safe HTML of one chapter's body. */
  function chapter(root, path, n) {
    const o = [];
    const idSpan = (el) => {
      const id = attr(el, 'id') || (el.localName === 'a' && attr(el, 'name'));
      if (!id) return '';
      const v = `ep${n}-${safeId(id)}`;
      have.add(v);
      return `<span id="${v}"></span>`;
    };
    const href = (h) => {
      h = (h || '').trim();
      if (WEB.test(h)) return h;
      if (!h || SCHEME.test(h)) return '';
      const [file, ...frag] = h.split('#'), j = file ? index.get(resolve(path, unescapePath(file))) : n;
      return j === undefined ? '' : frag.length && frag.join('#') ? `#ep${j}-${safeId(unescapePath(frag.join('#')))}` : `#ep${j}`;
    };
    const walk = (el, depth) => {
      for (const c of nodes(el)) {
        if (c.nodeType === 3 || c.nodeType === 4) { o.push(esc(c.nodeValue)); continue; }
        if (c.nodeType !== 1) continue;
        const tag = c.localName.toLowerCase();
        if (SKIP.test(tag) || c.hasAttribute?.('hidden') || /display\s*:\s*none/i.test(attr(c, 'style') || '') || /pagebreak/.test((attr(c, 'epub:type') || '') + (attr(c, 'role') || ''))) continue;
        if (tag === 'svg') { // a cover page is often a lone <image> in an <svg>
          const im = desc(c, 'image')[0];
          if (im) o.push(idSpan(c), image(path, attr(im, 'xlink:href') || attr(im, 'href'), attr(c, 'aria-label')));
          continue;
        }
        if (tag === 'math') { o.push(esc(c.textContent)); continue; } // a formula as its text
        if (tag === 'img') { o.push(idSpan(c), image(path, attr(c, 'src'), attr(c, 'alt'))); continue; }
        let t = KEEP[tag] || '', a = '';
        if (tag === 'a') { const h = href(attr(c, 'href')); if (h) a = ` href="${esc(h)}"`; else t = ''; }
        else if (tag === 'td' || tag === 'th') a = (num(attr(c, 'colspan')) ? ` colspan="${num(attr(c, 'colspan'))}"` : '') + (num(attr(c, 'rowspan')) ? ` rowspan="${num(attr(c, 'rowspan'))}"` : '');
        else if (tag === 'ol') a = (num(attr(c, 'start'), 9999) ? ` start="${num(attr(c, 'start'), 9999)}"` : '') + (/^[1aAiI]$/.test(attr(c, 'type') || '') ? ` type="${attr(c, 'type')}"` : '');
        const id = idSpan(c);
        if (BEFORE.test(tag)) o.push(id);
        if (t) o.push(`<${t}${a}>`);
        if (!BEFORE.test(tag)) o.push(id);
        if (tag !== 'br' && tag !== 'hr') {
          if (depth > MAX_DEPTH) o.push(esc(c.textContent)); else walk(c, depth + 1);
          if (t) o.push(`</${t}>`);
        }
      }
    };
    walk(root, 0);
    return o.join('');
  }

  for (let n = 0; n < spine.length; n++) {
    const { path, type } = spine[n];
    let html = '';
    try {
      if (type.startsWith('image/')) html = `<figure>${image(path, path.split('/').pop(), '')}</figure>`; // a picture on its own page
      else {
        const b = read(path);
        if (!b) throw new Error('missing');
        const text = decode(b);
        let root = parseXml(text, 'application/xhtml+xml'); // a real XML parse first: `<div/>` means an empty div there, and an open one in HTML
        if (!root) root = new DOMParser().parseFromString(text, 'text/html').documentElement;
        const body = kids(root).find((k) => k.localName.toLowerCase() === 'body') || root;
        html = chapter(body, path, n);
      }
    } catch { html = '<p class="vw-missing">This chapter could not be read.</p>'; }
    out.push(html.replace(/<span id="[^"]*"><\/span>/g, '').trim() ? `<section class="epub-ch" id="ep${n}">${html}</section>` : `<span id="ep${n}"></span>${html}`);
    if (Date.now() - ticked > 150) { await new Promise((r) => setTimeout(r)); ticked = Date.now(); } // let the page breathe on a long book
  }

  // Links: kept when their target was written; then only the anchors that a kept link goes to stay.
  const used = new Set();
  let html = out.join('').replace(/<a href="#(ep[^"]*)">/g, (m, id) => (have.has(id) || /^ep\d+$/.test(id) ? (used.add(id), m) : '<a>'));
  html = html.replace(/<span id="(ep\d+-[^"]*)"><\/span>/g, (m, id) => (used.has(id) ? m : ''));
  const left = pics.omitted;
  return {
    html: spine.length ? html : `${head}<p class="vw-none">This book has no chapters to show.</p>`,
    note: `Simplified view: text and pictures only${left ? ` · ${left} picture${left > 1 ? 's' : ''} not shown (too many or too large)` : ''}`,
  };
}
