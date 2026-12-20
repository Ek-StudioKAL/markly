// OpenDocument text: .odt, .ott (a template) and .fodt (the same in one flat XML file) as a simplified
// read-only document. Loaded lazily by office.js, which has already run the zip guard. Only fflate
// (through xmlutil.js) and DOMParser are used.
//
// Kept: headings, paragraphs, bold, italic, underline, strike, super- and subscript (looked up through the
// automatic and the named styles, with their parents), nested lists with their numbering, tables with
// merged cells, links (web, mail and to bookmarks and headings of the document), footnotes and endnotes,
// pictures (as data: URLs), line breaks, tabs and spaces. Not shown: layout, page breaks, headers and
// footers, comments, tracked deletions, drawings, formulas and other embedded objects, linked pictures.
// Right-to-left is left to office.js, which sets directions from the text itself.
// The HTML is not trusted: text and attributes are escaped here, and office.js runs the sanitizer again.
import { ZipError } from './zipguard.js';
import { esc, nodes, kids, kid, down, attr, parseXml, decode, openZip, pictures, WHY, sniffImage, safeId } from './xmlutil.js';

const WEB = /^(https?:|mailto:|tel:)/i;
const MAX_DEPTH = 60; // nesting of lists, tables and text boxes
const MAX_CELLS = 200000; // table cells in one document, however many a file claims to repeat
const MAX_NOTES = 5000;
const QUOTE = /^(Quotations?|Quote|Block_20_Quote)$/;
const NUMBER = { 1: '', a: 'a', A: 'A', i: 'i', I: 'I' }; // style:num-format -> the `type` of an <ol>
const INDEX = /(-index|^table-of-content|^bibliography|^index-body|^index-title|^section)$/; // containers whose paragraphs are shown
const roman = (n) => { let s = ''; for (const [v, r] of [[10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']]) while (n >= v) { s += r; n -= v; } return s; };
/** An id for a bookmark: letters, digits and dashes only, whatever the name was (prefixed, so it can't clash with the page). */
const anchor = (name) => 'odt-bm-' + safeId(name);

/** What a document holds: its body, its styles, and the zip (when it is one) that has its pictures. */
function load(bytes) {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const zip = openZip(bytes), mime = zip.read('mimetype');
    if (!zip.has('content.xml') || (mime && !/^application\/vnd\.oasis\.opendocument\.text/.test(decode(mime).trim()))) throw new ZipError('notzip');
    const man = zip.read('META-INF/manifest.xml'), mroot = man && parseXml(decode(man));
    // a password-protected file is a normal zip whose parts are encrypted; the manifest says which
    if (mroot && kids(mroot, 'file-entry').some((f) => attr(f, 'manifest:full-path') === 'content.xml' && kid(f, 'encryption-data'))) throw new ZipError('encrypted');
    const content = parseXml(decode(zip.read('content.xml')));
    if (!content) throw new ZipError('damaged');
    const st = zip.read('styles.xml');
    return { content, styles: st ? parseXml(decode(st)) : null, zip };
  }
  const content = parseXml(decode(bytes)); // a flat file: everything in one XML document
  if (!content || content.localName !== 'document') throw new ZipError('notzip'); // anything else that is not a zip
  return { content, styles: null, zip: null };
}

/** The document as unsanitized HTML, with the note for the reader. Rejects when the file is not a text document. */
export async function convert(bytes) {
  const { content, styles: stylesRoot, zip } = load(bytes);
  const body = down(content, 'body', 'text');
  if (!body) throw new ZipError('notzip');

  // ---------------------------------------------------------------- styles
  const styles = new Map(), lists = new Map();
  for (const root of [stylesRoot, content]) {
    for (const holder of [down(root, 'styles'), down(root, 'automatic-styles')]) {
      for (const s of kids(holder)) {
        const name = attr(s, 'style:name');
        if (!name) continue;
        if (s.localName === 'style') styles.set(`${attr(s, 'style:family')}:${name}`, s);
        else if (s.localName === 'list-style') lists.set(name, s);
      }
    }
  }
  const looks = new Map();
  /** { b, i, u, s, pos, hidden, quote, list } of a style, with what it inherits; only what is set. */
  const look = (family, name) => {
    const key = `${family}:${name}`;
    if (!name) return {};
    if (looks.has(key)) return looks.get(key);
    looks.set(key, {}); // a style that is its own ancestor ends here
    const st = styles.get(key);
    let r = {};
    if (st) {
      const parent = attr(st, 'style:parent-style-name');
      if (parent) r = { ...look(family, parent) };
      const tp = down(st, 'text-properties'), g = (n) => attr(tp, n);
      const w = ['fo:font-weight', 'style:font-weight-complex', 'style:font-weight-asian'].map(g).filter(Boolean);
      if (w.length) r.b = w.some((v) => v === 'bold' || +v >= 600);
      const it = ['fo:font-style', 'style:font-style-complex', 'style:font-style-asian'].map(g).filter(Boolean);
      if (it.length) r.i = it.some((v) => v === 'italic' || v === 'oblique');
      if (g('style:text-underline-style')) r.u = g('style:text-underline-style') !== 'none';
      if (g('style:text-line-through-style')) r.s = g('style:text-line-through-style') !== 'none';
      const pos = g('style:text-position');
      if (pos) r.pos = /^super/.test(pos) ? 'p' : /^sub/.test(pos) ? 'd' : parseFloat(pos) > 0 ? 'p' : parseFloat(pos) < 0 ? 'd' : '';
      if (g('text:display')) r.hidden = g('text:display') === 'none';
      if (attr(st, 'style:list-style-name')) r.list = attr(st, 'style:list-style-name');
    }
    if (QUOTE.test(name)) r.quote = true;
    looks.set(key, r);
    return r;
  };
  const fmt = (s) => (s.b ? 'b' : '') + (s.i ? 'i' : '') + (s.u ? 'u' : '') + (s.s ? 's' : '') + (s.pos === 'p' ? '^' : s.pos === 'd' ? '_' : '');

  // ---------------------------------------------------------------- links: what a link to `#name` can reach
  const byTag = (tag) => { const l = body.getElementsByTagName(tag), o = []; for (let i = 0; i < l.length; i++) o.push(l[i]); return o; };
  const marks = new Set(['text:bookmark', 'text:bookmark-start', 'text:reference-mark', 'text:reference-mark-start'].flatMap(byTag).map((e) => attr(e, 'text:name')).filter(Boolean));
  const headings = new Map(); // text of a heading -> the first heading that has it, for links like "#Introduction|outline"
  for (const h of byTag('text:h')) { const t = h.textContent.trim(); if (t && !headings.has(t)) headings.set(t, h); }
  const wanted = new Set(); // bookmarks and headings some link goes to: only these get an anchor
  const safe = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
  const headingIds = new Map();
  const target = (href) => { // the id a link in the document goes to, or ''
    const name = href.slice(1), bar = /\|(outline|text|table|frame|region|graphic|ole|drawing)$/.exec(name);
    for (const n of [name, safe(name)]) {
      if (bar) {
        const h = bar[1] === 'outline' && headings.get(n.slice(0, -bar[0].length).trim());
        if (h) { wanted.add(h); if (!headingIds.has(h)) headingIds.set(h, `odt-hd-${headingIds.size + 1}`); return headingIds.get(h); }
      } else if (marks.has(n)) { wanted.add(n); return anchor(n); }
    }
    return '';
  };
  for (const a of byTag('text:a')) { const h = (attr(a, 'xlink:href') || '').trim(); if (h[0] === '#') target(h); } // before the text is read, so the anchors come with it

  // ---------------------------------------------------------------- the state of one conversion
  const pics = pictures(zip);
  const c = { depth: 0, cells: 0, counts: new Map(), foot: [], end: [] };

  // ---------------------------------------------------------------- inline text
  const seg = (text, st) => ({ text, key: fmt(st) + '|' + (st.href || ''), fmt: fmt(st), href: st.href || '' });
  const raw = (html, vis = true) => ({ raw: html, vis });

  function picture(img, alt) {
    let r;
    const bin = kid(img, 'binary-data'), href = (attr(img, 'xlink:href') || '').trim();
    if (bin) {
      try { const b = Uint8Array.from(atob(bin.textContent.replace(/\s+/g, '')), (ch) => ch.charCodeAt(0)); r = pics.bytes(b, sniffImage(b)); } catch { r = { why: 'missing' }; }
    } else r = /^[a-z][a-z0-9+.-]*:/i.test(href) ? { why: 'missing' } : pics.get(href.replace(/^\.\//, '')); // a linked picture is never fetched
    return r.src ? `<img alt="${esc(alt)}" src="${r.src}">` : `<span class="vw-missing">${WHY[r.why]}</span>`;
  }

  /** What a frame holds: a picture goes in the line, a text box after the paragraph that has it. */
  function frame(f) {
    const img = kid(f, 'image'), tb = kid(f, 'text-box');
    let inline = '', block = '';
    if (img) inline = picture(img, kid(f, 'desc')?.textContent || kid(f, 'title')?.textContent || '');
    else if (tb) block = blocks(tb);
    else if (kid(f, 'object') || kid(f, 'object-ole')) inline = '<span class="vw-missing">[object not shown]</span>';
    return { inline, block };
  }

  function inline(el, st, out, extra) {
    for (const n of nodes(el)) {
      if (n.nodeType === 3 || n.nodeType === 4) { if (!st.hidden) out.push(seg(n.nodeValue, st)); continue; }
      if (n.nodeType !== 1 || attr(n, 'text:display') === 'none') continue;
      switch (n.localName) {
        case 'span': inline(n, { ...st, ...look('text', attr(n, 'text:style-name')) }, out, extra); break;
        case 'a': {
          const h = (attr(n, 'xlink:href') || '').trim();
          const id = h[0] === '#' && target(h), href = id ? '#' + id : WEB.test(h) ? h : '';
          inline(n, { ...st, href: href || st.href }, out, extra);
          break;
        }
        case 's': { const k = Math.min(+attr(n, 'text:c') || 1, 500); out.push(seg(' ' + '\u00a0'.repeat(k - 1), st)); break; }
        case 'tab': out.push(seg('\u2003', st)); break;
        case 'line-break': out.push({ br: true }); break;
        case 'bookmark': case 'bookmark-start': case 'reference-mark': case 'reference-mark-start': {
          const name = attr(n, 'text:name');
          if (wanted.has(name)) out.push(raw(`<span id="${anchor(name)}"></span>`, false));
          break;
        }
        case 'note': {
          const end = attr(n, 'text:note-class') === 'endnote', list = end ? c.end : c.foot;
          if (list.length >= MAX_NOTES) break;
          const num = list.length + 1, id = `odt-${end ? 'en' : 'fn'}-${num}`;
          list.push({ id, html: blocks(kid(n, 'note-body')) });
          out.push(raw(`<sup><a href="#${id}" id="${id}-ref">${end ? roman(num) : num}</a></sup>`));
          break;
        }
        case 'frame': { const f = frame(n); if (f.inline) out.push(raw(f.inline)); extra.push(f.block); break; }
        case 'custom-shape': case 'g': extra.push(blocks(n)); break; // the text of a drawing, after the paragraph
        case 'ruby': inline(kid(n, 'ruby-base'), st, out, extra); break;
        case 'annotation': case 'annotation-end': case 'tracked-changes': break; // comments are not part of the text
        default: inline(n, st, out, extra);
      }
    }
    return out;
  }

  /** Runs with the same look are joined (an editor cuts a run wherever the spell checker was), so find can match across them. */
  function join(segs) {
    const runs = [];
    for (const s of segs) {
      const last = runs[runs.length - 1];
      if (last && s.key !== undefined && last.key === s.key) last.text += s.text; else runs.push({ ...s });
    }
    return runs.map((s) => {
      if (s.br) return '<br>';
      if (s.raw !== undefined) return s.raw;
      let h = esc(s.text);
      if (s.fmt.includes('_')) h = `<sub>${h}</sub>`;
      if (s.fmt.includes('^')) h = `<sup>${h}</sup>`;
      if (s.fmt.includes('s')) h = `<s>${h}</s>`;
      if (s.fmt.includes('u')) h = `<u>${h}</u>`;
      if (s.fmt.includes('i')) h = `<em>${h}</em>`;
      if (s.fmt.includes('b')) h = `<strong>${h}</strong>`;
      return s.href ? `<a href="${esc(s.href)}">${h}</a>` : h;
    }).join('');
  }

  /** { tag, inner, extra, quote } of a paragraph or heading: `inner` is empty for a paragraph with nothing in it. */
  function para(e) {
    const heading = e.localName === 'h', pst = heading ? {} : look('paragraph', attr(e, 'text:style-name'));
    const segs = [], extra = [];
    inline(e, pst, segs, extra);
    const shown = !pst.hidden && segs.some((s) => (s.text && s.text.trim()) || s.vis);
    const level = Math.min(6, Math.max(1, +attr(e, 'text:outline-level') || 1));
    let inner = shown ? join(segs) : '';
    if (heading && inner && wanted.has(e)) inner = `<span id="${headingIds.get(e)}"></span>` + inner;
    return { tag: heading ? `h${level}` : 'p', inner, extra: extra.join(''), quote: !!pst.quote };
  }
  const paraHtml = (p) => (p.inner ? (p.quote ? `<blockquote><p>${p.inner}</p></blockquote>` : `<${p.tag}>${p.inner}</${p.tag}>`) : '') + p.extra;

  // ---------------------------------------------------------------- blocks
  /** The content of a list item or a table cell: a lone paragraph is left bare. */
  function item(box, level, sname) {
    const ps = kids(box).filter((k) => k.localName === 'p' || k.localName === 'h');
    let out = '';
    for (const e of kids(box)) {
      if (e.localName === 'p' && ps.length === 1) { const p = para(e); out += p.inner + p.extra; }
      else out += block(e, level, sname);
    }
    return out;
  }

  /** One block-level element as HTML. */
  function block(e, level = 1, sname = null) {
    switch (e.localName) {
      case 'p': case 'h': return paraHtml(para(e));
      case 'list': return list(e, level, sname);
      case 'table': return table(e);
      case 'frame': { const f = frame(e); return (f.inline ? `<p>${f.inline}</p>` : '') + f.block; }
      case 'custom-shape': case 'g': return blocks(e);
      default: return INDEX.test(e.localName) ? blocks(e) : '';
    }
  }
  function blocks(box) {
    if (!box || c.depth > MAX_DEPTH) return '';
    c.depth++;
    let out = '';
    for (const e of kids(box)) out += block(e);
    c.depth--;
    return out;
  }

  function list(e, level, inherited) {
    if (c.depth > MAX_DEPTH) return '';
    c.depth++;
    const items = kids(e).filter((k) => k.localName === 'list-item' || k.localName === 'list-header');
    // the list style: the list's own, the one of the list it is in, or the one its first paragraph's style names
    const firstP = items.map((i) => kid(i, 'p')).find(Boolean);
    const sname = attr(e, 'text:style-name') || inherited || (firstP && look('paragraph', attr(firstP, 'text:style-name')).list) || null;
    const lv = kids(lists.get(sname)).find((k) => attr(k, 'text:level') === String(level));
    const numbered = lv?.localName === 'list-level-style-number' && attr(lv, 'style:num-format') !== '';
    const tag = numbered ? 'ol' : 'ul', type = numbered ? NUMBER[attr(lv, 'style:num-format')] || '' : '';
    const continued = level === 1 && (attr(e, 'text:continue-numbering') === 'true' || attr(e, 'text:continue-list'));
    const first = +attr(items[0], 'text:start-value');
    let n = first || (continued ? (c.counts.get(sname) || 0) + 1 : +attr(lv, 'text:start-value') || 1);
    let out = '', cur = '', from = n;
    const flush = () => { if (cur) out += `<${tag}${numbered && from > 1 ? ` start="${from}"` : ''}${type ? ` type="${type}"` : ''}>${cur}</${tag}>`; cur = ''; };
    for (const it of items) {
      if (kid(it, 'h')) { flush(); out += item(it, level + 1, sname); from = n; continue; } // a numbered heading is a heading, not a list item
      const sv = +attr(it, 'text:start-value');
      if (sv && cur) n = sv;
      if (!cur) from = sv || n;
      cur += `<li${sv && cur && numbered ? ` value="${sv}"` : ''}>${item(it, level + 1, sname)}</li>`;
      if (it.localName === 'list-item') n++;
    }
    flush();
    if (level === 1) c.counts.set(sname, n - 1);
    c.depth--;
    return out;
  }

  function table(t) {
    if (c.depth > MAX_DEPTH) return '';
    c.depth++;
    let cols = 0;
    const count = (box) => { for (const k of kids(box)) { if (k.localName === 'table-column') cols += Math.min(+attr(k, 'table:number-columns-repeated') || 1, 1000); else if (/^table-(header-)?columns$|^table-column-group$/.test(k.localName)) count(k); } };
    count(t);
    const rowsOf = (box, head) => {
      let out = '';
      for (const k of kids(box)) {
        if (k.localName === 'table-row') out += row(k, head);
        else if (/^table-(header-rows|row-group|rows)$/.test(k.localName)) out += rowsOf(k, head || k.localName === 'table-header-rows');
      }
      return out;
    };
    const row = (r, head) => {
      let html = '', col = 0;
      for (const cell of kids(r)) {
        const covered = cell.localName === 'covered-table-cell';
        if (!covered && cell.localName !== 'table-cell') continue;
        const rep = Math.min(+attr(cell, 'table:number-columns-repeated') || 1, cols ? cols - col : 64); // never wider than the table
        if (rep < 1 || c.cells > MAX_CELLS) break;
        if (!covered) {
          const inner = item(cell, 1, null), tg = head ? 'th' : 'td', cs = +attr(cell, 'table:number-columns-spanned') || 1, rs = +attr(cell, 'table:number-rows-spanned') || 1;
          for (let i = 0; i < rep; i++) html += `<${tg}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${inner}</${tg}>`;
          c.cells += rep;
        }
        col += rep; // a covered cell takes its place in the row, though nothing is written for it
      }
      return html ? `<tr>${html}</tr>` : ''; // (a row repeated many times is shown once)
    };
    const html = rowsOf(t, false);
    c.depth--;
    return html ? `<table>${html}</table>` : '';
  }

  let html = blocks(body);
  const bare = (h) => (h.startsWith('<p>') && h.indexOf('</p>') === h.length - 4 ? h.slice(3, -4) : h); // one paragraph, without its tag
  const noteList = (list, tag, type) => (list.length
    ? `<${tag}${type ? ` type="${type}"` : ''} class="vw-notes">${list.map((n) => `<li id="${n.id}">${bare(n.html)} <a href="#${n.id}-ref">\u2191</a></li>`).join('')}</${tag}>`
    : '');
  if (c.foot.length || c.end.length) html += `<hr>${noteList(c.foot, 'ol', '')}${noteList(c.end, 'ol', 'i')}`;
  const left = pics.omitted;
  return { html: html || '<p class="vw-none">This document is empty.</p>', note: left ? `Simplified view: no layout, headers or footers · ${left} picture${left > 1 ? 's' : ''} not shown (too large)` : '' };
}
