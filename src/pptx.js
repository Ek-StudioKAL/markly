// Presentations: PowerPoint (.pptx .pptm .ppsx .potx) and OpenDocument (.odp) as a readable outline of
// the deck, not a rendering of its slides. Loaded lazily by office.js, which has already run the zip
// guard. Only fflate (unzip) and DOMParser are used.
//
// Each slide becomes a section: its number, its title (an h2, so Contents lists the slides), its
// subtitle, the text of its shapes in reading order, tables, pictures, and its speaker notes in a
// closed <details>. The HTML is not trusted: text and attributes are escaped here, and office.js runs
// the sanitizer over it again. Nothing is fetched (external relationships are never read) and nothing
// runs. One slide that can't be read gives a short line; the others still show.
import { unzipSync } from 'fflate';
import { ZipError } from './zipguard.js';

const MB = 1024 * 1024;
const IMAGES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };
const EACH = 6 * MB, ALL = 24 * MB, SHOWN = 16 * MB; // one picture, all pictures read, all pictures put on the page
const MAX_ROWS = 40;
const td = new TextDecoder();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- xml helpers (childNodes and localName only)
const nodes = (el) => { const l = el?.childNodes, o = []; for (let i = 0; i < (l?.length || 0); i++) o.push(l[i]); return o; }; // a NodeList is not always iterable
const kids = (el, name) => nodes(el).filter((c) => c.nodeType === 1 && (!name || c.localName === name));
const kid = (el, name) => nodes(el).find((c) => c.nodeType === 1 && c.localName === name) || null;
const down = (el, ...names) => names.reduce((e, n) => e && kid(e, n), el);
const desc = (el, name, out = []) => { for (const c of kids(el)) { if (c.localName === name) out.push(c); desc(c, name, out); } return out; };
const attr = (el, n) => el?.getAttribute(n) ?? null;
const rid = (el, n = 'id') => { // an attribute of the relationships namespace (r:id, r:embed)
  for (let i = 0; i < (el?.attributes?.length || 0); i++) { const a = el.attributes.item(i); if (a.localName === n && /relationships/.test(a.namespaceURI || '')) return a.value; }
  return null;
};
const words = (el, name = 't') => desc(el, name).map((t) => t.textContent).join('');

const resolve = (from, to) => {
  if (to[0] === '/') return to.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const s of to.split('/')) { if (s === '..') out.pop(); else if (s !== '.') out.push(s); }
  return out.join('/');
};

function unpack(bytes) {
  let pictures = 0;
  return unzipSync(bytes, {
    filter: (f) => {
      const n = f.name, ext = n.slice(n.lastIndexOf('.') + 1).toLowerCase();
      if (ext === 'xml' || ext === 'rels') return f.originalSize <= 16 * MB && (/^ppt\/(?!embeddings\/)/.test(n) || n === 'content.xml'); // never the video, the embedded files, the thumbnail
      return !!IMAGES[ext] && /^(ppt\/|Pictures\/)/.test(n) && f.originalSize <= EACH && (pictures += f.originalSize) <= ALL;
    },
  });
}

/** What the converters share: the parts, parsed parts, and what is left of the picture budget. */
function context(parts) {
  const parsed = new Map(), data = new Map();
  const c = {
    parts, left: SHOWN,
    xml(name) {
      if (!parsed.has(name)) {
        let root = null;
        try { const d = new DOMParser().parseFromString(td.decode(parts[name]), 'application/xml'); if (!d.getElementsByTagName('parsererror').length) root = d.documentElement; } catch { /* a slide that can't be parsed */ }
        parsed.set(name, root);
      }
      return parsed.get(name);
    },
    rels(part) {
      const i = part.lastIndexOf('/'), m = {};
      const file = `${part.slice(0, i + 1)}_rels/${part.slice(i + 1)}.rels`;
      if (parts[file]) for (const r of kids(c.xml(file), 'Relationship')) {
        const ext = attr(r, 'TargetMode') === 'External', t = attr(r, 'Target') || '';
        m[attr(r, 'Id')] = { type: attr(r, 'Type') || '', ext, to: ext ? t : resolve(part, t) };
      }
      return m;
    },
    /** A picture as a figure, or why it isn't shown. */
    image(name, alt) {
      const ext = (name || '').slice(name.lastIndexOf('.') + 1).toLowerCase(), bytes = parts[name];
      if (!IMAGES[ext]) return '<p class="vw-missing">[image not shown]</p>'; // emf, wmf, tiff, …
      if (!bytes || c.left < bytes.length) return '<p class="vw-missing">[image omitted]</p>';
      if (!data.has(name)) {
        let s = '';
        for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
        data.set(name, `data:${IMAGES[ext]};base64,${btoa(s)}`);
      }
      c.left -= bytes.length;
      return `<figure class="slide-img"><img alt="${esc(alt || '')}" src="${data.get(name)}"></figure>`;
    },
  };
  return c;
}

// ---------------------------------------------------------------- blocks: paragraphs and nested lists
// An item is { html, plain, lvl, list: 'ul' | 'ol' | null, start, type }.
function blocks(items) {
  let out = '', stack = [];
  const close = () => { out += `</li></${stack.pop().tag}>`; };
  const closeAll = (to = 0) => { while (stack.length > to) close(); };
  for (const it of items) {
    if (!it.list) { closeAll(); out += `<p>${it.html}</p>`; continue; }
    while (stack.length && stack[stack.length - 1].lvl > it.lvl) close();
    const top = stack[stack.length - 1];
    if (top && top.lvl === it.lvl && top.tag === it.list) out += `</li><li>${it.html}`;
    else {
      if (top && top.lvl === it.lvl) close();
      stack.push({ lvl: it.lvl, tag: it.list });
      out += `<${it.list}${it.start > 1 ? ` start="${it.start}"` : ''}${it.type ? ` type="${it.type}"` : ''}><li>${it.html}`;
    }
  }
  closeAll();
  return out;
}

/** Runs with the same look are joined (a run is cut wherever the spell checker was), so find can match across them. */
function joinRuns(segs) {
  const out = [];
  for (const s of segs) {
    const last = out[out.length - 1];
    if (last && !s.br && !last.br && last.key === s.key) last.text += s.text; else out.push({ ...s });
  }
  return out.map((s) => {
    if (s.br) return '<br>';
    let h = esc(s.text);
    if (s.fmt.includes('s')) h = `<s>${h}</s>`;
    if (s.fmt.includes('u')) h = `<u>${h}</u>`;
    if (s.fmt.includes('i')) h = `<em>${h}</em>`;
    if (s.fmt.includes('b')) h = `<strong>${h}</strong>`;
    return s.href ? `<a href="${esc(s.href)}">${h}</a>` : h;
  }).join('');
}
const seg = (text, fmt = '', href = '') => ({ text, fmt, href, key: fmt + '|' + href });
const WEB = /^(https?:|mailto:)/i;

// ---------------------------------------------------------------- PowerPoint
const BULLET = /^(buNone|buChar|buBlip|buAutoNum)$/;
const NUM_TYPES = { alphaLcPeriod: 'a', alphaLcParenR: 'a', alphaUcPeriod: 'A', alphaUcParenR: 'A', romanLcPeriod: 'i', romanUcPeriod: 'I' };

/** Where a link of a:hlinkClick goes: a web or mail address, a slide of this deck, or nothing. */
function linkOf(h, rl, deck, n) {
  if (!h) return '';
  const id = rid(h), r = id && rl[id], action = attr(h, 'action') || '';
  if (r?.ext) return WEB.test(r.to.trim()) ? r.to.trim() : '';
  if (/hlinksldjump/.test(action) && r && deck.num.has(r.to)) return `#slide-${deck.num.get(r.to)}`;
  const jump = /jump=(\w+)/.exec(action)?.[1];
  const to = { nextslide: n + 1, previousslide: n - 1, firstslide: 1, lastslide: deck.count }[jump];
  return to >= 1 && to <= deck.count ? `#slide-${to}` : '';
}

/** The paragraphs of a text body. `chain` holds the shape and the layout and master placeholders it inherits from. */
function paragraphs(body, ctx, chain = [], style = 'other') {
  const items = [];
  for (const p of kids(body, 'p')) {
    const pr = kid(p, 'pPr'), lvl = Math.min(8, +attr(pr, 'lvl') || 0), segs = [];
    for (const c of kids(p)) {
      if (c.localName === 'br') { segs.push({ br: true }); continue; }
      if (c.localName !== 'r' && c.localName !== 'fld') continue;
      const rp = kid(c, 'rPr'), u = attr(rp, 'u'), st = attr(rp, 'strike');
      const fmt = (attr(rp, 'b') === '1' ? 'b' : '') + (attr(rp, 'i') === '1' ? 'i' : '') + (u && u !== 'none' ? 'u' : '') + (st && st !== 'noStrike' ? 's' : '');
      segs.push(seg(kid(c, 't')?.textContent ?? '', fmt, linkOf(kid(rp, 'hlinkClick'), ctx.rl, ctx.deck, ctx.n)));
    }
    const plain = segs.map((s) => s.text || ' ').join('').trim();
    if (!plain) continue;
    if (attr(pr, 'rtl') === '1') ctx.rtl++; else ctx.ltr++;
    // bullets: the paragraph, then the shape, its layout, its master, then the master's text styles
    const lv = `lvl${lvl + 1}pPr`;
    const levels = [pr, ...chain.map((el) => down(el, 'txBody', 'lstStyle', lv)), down(ctx.master, 'txStyles', style + 'Style', lv)];
    const b = levels.map((l) => kids(l).find((k) => BULLET.test(k.localName))).find(Boolean);
    const list = !b || b.localName === 'buNone' ? null : b.localName === 'buAutoNum' ? 'ol' : 'ul';
    const size = Math.max(0, ...kids(p).map((c) => +attr(kid(c, 'rPr'), 'sz') || 0));
    items.push({ html: joinRuns(segs), plain, lvl, list, size, start: list === 'ol' ? +attr(b, 'startAt') || 1 : 0, type: list === 'ol' ? NUM_TYPES[attr(b, 'type')] : '' });
  }
  return items;
}

function tableOf(tbl, ctx) {
  const header = attr(kid(tbl, 'tblPr'), 'firstRow') === '1';
  let any = false;
  const rows = kids(tbl, 'tr').map((tr, r) => `<tr>${kids(tr, 'tc').map((tc) => {
    if (attr(tc, 'hMerge') === '1' || attr(tc, 'vMerge') === '1') return ''; // covered by a merged cell
    const html = paragraphs(kid(tc, 'txBody'), ctx).map((i) => i.html).join('<br>');
    if (html) any = true;
    const tag = header && r === 0 ? 'th' : 'td', cs = +attr(tc, 'gridSpan') || 1, rs = +attr(tc, 'rowSpan') || 1;
    return `<${tag}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${html}</${tag}>`;
  }).join('')}</tr>`);
  return any ? `<table>${rows.join('')}</table>` : '';
}

/** A chart's title, and its categories and values from the saved cache when they make a small table. */
function chartOf(root) {
  const chart = kid(root, 'chart');
  const title = words(down(chart, 'title', 'tx'));
  const sers = desc(down(chart, 'plotArea'), 'ser');
  const cache = (el) => {
    const a = [];
    for (const pt of desc(el, 'pt')) a[+attr(pt, 'idx') || 0] = kid(pt, 'v')?.textContent ?? '';
    return Array.from(a, (v) => v ?? '');
  };
  const cats = sers[0] && kid(sers[0], 'cat'), vals = sers.map((s) => kid(s, 'val'));
  const simple = sers.length && sers.length <= 8 && cats && desc(cats, 'lvl').length <= 1 && vals.every(Boolean);
  const label = `[chart]${title ? ' ' + esc(title) : ''}`;
  if (!simple) return `<p class="slide-aside">${label}</p>`;
  const names = sers.map((s, i) => words(kid(s, 'tx'), 'v') || `Series ${i + 1}`), c = cache(cats), v = vals.map(cache);
  if (!c.length || c.length > MAX_ROWS) return `<p class="slide-aside">${label}</p>`;
  const head = `<tr><th></th>${names.map((n) => `<th>${esc(n)}</th>`).join('')}</tr>`;
  const body = c.map((x, i) => `<tr><th>${esc(x)}</th>${v.map((s) => `<td>${esc(s[i] ?? '')}</td>`).join('')}</tr>`).join('');
  return `<figure class="slide-chart">${title ? `<figcaption>${esc(title)}</figcaption>` : ''}<table><thead>${head}</thead><tbody>${body}</tbody></table></figure>`;
}

/** SmartArt: the text of its nodes, nested as the diagram has them. */
function diagramOf(root) {
  const nodes = new Map();
  for (const pt of desc(root, 'pt')) {
    const ty = attr(pt, 'type');
    if (ty && ty !== 'node') continue;
    const text = kids(kid(pt, 't'), 'p').map((p) => words(p)).join(' ').trim();
    nodes.set(attr(pt, 'modelId'), { text, kids: [] });
  }
  const child = new Set();
  const links = desc(root, 'cxn').filter((x) => !attr(x, 'type') || attr(x, 'type') === 'parOf').sort((a, b) => (+attr(a, 'srcOrd') || 0) - (+attr(b, 'srcOrd') || 0));
  for (const x of links) {
    const p = nodes.get(attr(x, 'srcId')), c = nodes.get(attr(x, 'destId'));
    if (p && c && p !== c) { p.kids.push(c); child.add(c); }
  }
  const items = [], seen = new Set();
  const add = (n, lvl) => {
    if (seen.has(n) || items.length > 300) return;
    seen.add(n);
    if (n.text) items.push({ html: esc(n.text), lvl, list: 'ul' });
    for (const k of n.kids) add(k, n.text ? lvl + 1 : lvl);
  };
  for (const n of nodes.values()) if (!child.has(n)) add(n, 0);
  return items.length ? blocks(items) : '';
}

/** Placeholder `ph` of a slide shape, as found in a layout or master. */
function placeholder(tree, ph, byType) {
  const idx = attr(ph, 'idx'), type = attr(ph, 'type') || 'obj';
  const norm = (t) => (t === 'ctrTitle' ? 'title' : /^(subTitle|obj)$/.test(t) ? 'body' : t);
  for (const sp of kids(tree, 'sp')) {
    const p = down(sp, 'nvSpPr', 'nvPr', 'ph');
    if (!p) continue;
    if (byType ? norm(attr(p, 'type') || 'obj') === norm(type) : idx != null ? attr(p, 'idx') === idx : (attr(p, 'type') || 'obj') === type) return sp;
  }
  return null;
}

/** Many programs write a slide's title as a plain text box. One short line in the upper half, in larger
 *  type than all other text of the slide, is taken for it. */
function findTitle(s, height) {
  const texts = s.items.filter((i) => i.size !== undefined), top = Math.max(...texts.map((i) => i.size));
  const big = texts.filter((i) => i.size === top);
  if (top > 0 && big.length === 1 && big[0].line && big[0].y != null && big[0].y < height / 2) { s.title = big[0].line; s.items.splice(s.items.indexOf(big[0]), 1); }
}

function pptxSlides(parts) {
  if (!parts['ppt/presentation.xml']) return null;
  const c = context(parts), pres = c.xml('ppt/presentation.xml');
  const prels = c.rels('ppt/presentation.xml');
  let order = kids(down(pres, 'sldIdLst'), 'sldId').map((s) => prels[rid(s)]?.to).filter(Boolean);
  if (!order.length) order = Object.keys(parts).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.replace(/\D/g, '')) - parseInt(b.replace(/\D/g, '')));
  const deck = { count: order.length, num: new Map(order.map((n, i) => [n, i + 1])) };
  const tol = (+attr(kid(pres, 'sldSz'), 'cy') || 6858000) / 30;
  const slides = order.map((name, i) => {
    const s = { n: i + 1, items: [], asides: new Set(), notes: '', tol };
    try {
      const root = parts[name] && c.xml(name);
      if (!root) throw new Error('unreadable');
      s.hidden = attr(root, 'show') === '0';
      const rl = c.rels(name), rel = (suffix) => Object.values(rl).find((r) => !r.ext && r.type.endsWith(suffix))?.to;
      const lay = rel('/slideLayout'), layRoot = lay && parts[lay] ? c.xml(lay) : null;
      const mas = layRoot && Object.values(c.rels(lay)).find((r) => !r.ext && r.type.endsWith('/slideMaster'))?.to;
      const masRoot = mas && parts[mas] ? c.xml(mas) : null;
      const tree = (r) => down(r, 'cSld', 'spTree');
      const ctx = { rl, deck, n: s.n, rtl: 0, ltr: 0, master: masRoot };
      const walk = (box, at) => {
        for (const e of kids(box)) {
          const t = e.localName;
          if (t === 'AlternateContent') { const ch = kid(e, 'Choice') || kid(e, 'Fallback'); if (ch) walk(ch, at); }
          else if (t === 'grpSp') {
            const x = down(e, 'grpSpPr', 'xfrm'), off = kid(x, 'off'), ext = kid(x, 'ext'), co = kid(x, 'chOff'), ce = kid(x, 'chExt');
            if (!x) { walk(e, at); continue; }
            const sx = +attr(ce, 'cx') ? attr(ext, 'cx') / attr(ce, 'cx') : 1, sy = +attr(ce, 'cy') ? attr(ext, 'cy') / attr(ce, 'cy') : 1;
            walk(e, (px, py) => at(+attr(off, 'x') + (px - attr(co, 'x')) * sx, +attr(off, 'y') + (py - attr(co, 'y')) * sy));
          } else if (t === 'sp') shape(e, at);
          else if (t === 'pic') picture(e, at);
          else if (t === 'graphicFrame') frame(e, at);
        }
      };
      const put = (at, off, html) => { if (html) { const [x, y] = off ? at(+attr(off, 'x'), +attr(off, 'y')) : [null, null]; s.items.push({ x, y, html }); } };
      const shape = (e, at) => {
        const ph = down(e, 'nvSpPr', 'nvPr', 'ph'), type = attr(ph, 'type') || '';
        if (/^(dt|ftr|sldNum|hdr)$/.test(type) || !kid(e, 'txBody')) return;
        const lp = ph && layRoot && placeholder(tree(layRoot), ph, false), mp = ph && masRoot && placeholder(tree(masRoot), ph, true);
        const chain = [e, lp, mp].filter(Boolean);
        const items = paragraphs(kid(e, 'txBody'), ctx, chain, /^(title|ctrTitle)$/.test(type) ? 'title' : ph ? 'body' : 'other');
        if (!items.length) return;
        if (/^(title|ctrTitle)$/.test(type) && !s.title) { s.title = items.map((i) => i.plain).join(' '); return; }
        if (type === 'subTitle' && !s.sub) { s.sub = items.map((i) => i.html).join('<br>'); return; }
        const off = chain.map((x) => down(x, 'spPr', 'xfrm', 'off')).find(Boolean);
        put(at, off, blocks(items));
        const it = s.items[s.items.length - 1];
        it.size = Math.max(...items.map((i) => i.size));
        if (items.length === 1 && !items[0].list && items[0].plain.length <= 120) it.line = items[0].plain;
      };
      const picture = (e, at) => {
        const nv = down(e, 'nvPicPr'), media = kids(down(nv, 'nvPr')).find((m) => /^(videoFile|audioFile|wavAudioFile|quickTimeFile)$/.test(m.localName));
        if (media) { s.asides.add(media.localName === 'videoFile' || media.localName === 'quickTimeFile' ? '[video]' : '[audio]'); return; }
        const r = rl[rid(down(e, 'blipFill', 'blip'), 'embed')];
        put(at, down(e, 'spPr', 'xfrm', 'off'), r && !r.ext ? c.image(r.to, attr(kid(nv, 'cNvPr'), 'descr')) : '<p class="vw-missing">[image not shown]</p>');
      };
      const frame = (e, at) => {
        const gd = down(e, 'graphic', 'graphicData'), uri = attr(gd, 'uri') || '', off = down(e, 'xfrm', 'off');
        if (/table$/.test(uri)) put(at, off, tableOf(kid(gd, 'tbl'), ctx));
        else if (/chart$/.test(uri)) {
          const r = rl[rid(kid(gd, 'chart'))], root = r && parts[r.to] && c.xml(r.to);
          put(at, off, root ? chartOf(root) : '<p class="slide-aside">[chart]</p>');
        } else if (/diagram$/.test(uri)) {
          const r = rl[rid(kid(gd, 'relIds'), 'dm')], root = r && parts[r.to] && c.xml(r.to);
          put(at, off, (root && diagramOf(root)) || '<p class="slide-aside">[diagram]</p>');
        } else if (desc(gd, 'oleObj').length) s.asides.add('[embedded object]');
      };
      walk(tree(root), (x, y) => [x, y]);
      if (!s.title) findTitle(s, tol * 30);
      s.rtl = ctx.rtl > ctx.ltr;
      const nr = rel('/notesSlide'), nroot = nr && parts[nr] && c.xml(nr);
      if (nroot) {
        const nctx = { ...ctx, rl: c.rels(nr), master: null, rtl: 0, ltr: 0 };
        s.notes = blocks(kids(tree(nroot), 'sp').filter((sp) => attr(down(sp, 'nvSpPr', 'nvPr', 'ph'), 'type') === 'body').flatMap((sp) => paragraphs(kid(sp, 'txBody'), nctx)));
      }
    } catch { s.broken = true; }
    return s;
  });
  return slides;
}

// ---------------------------------------------------------------- OpenDocument presentations
const CM = { cm: 1, mm: 0.1, in: 2.54, pt: 0.03528, pc: 0.4233 };
const length = (v) => { const m = /^(-?[\d.]+)\s*([a-z]*)/.exec(v || ''); return m ? +m[1] * (CM[m[2]] ?? 1) : null; };

function odpSlides(parts) {
  const c = context(parts), root = c.xml('content.xml');
  const pages = kids(down(root, 'body', 'presentation'), 'page');
  const styles = new Map();
  for (const st of [...desc(down(root, 'automatic-styles'), 'style'), ...desc(down(root, 'automatic-styles'), 'list-style')]) styles.set(attr(st, 'style:name'), st);
  const look = (name) => {
    const tp = down(styles.get(name), 'text-properties');
    const u = attr(tp, 'style:text-underline-style'), s = attr(tp, 'style:text-line-through-style');
    return (attr(tp, 'fo:font-weight') === 'bold' ? 'b' : '') + (attr(tp, 'fo:font-style') === 'italic' ? 'i' : '') + (u && u !== 'none' ? 'u' : '') + (s && s !== 'none' ? 's' : '');
  };
  const inline = (el, fmt, href, out) => {
    for (const n of nodes(el)) {
      if (n.nodeType === 3 || n.nodeType === 4) out.push(seg(n.nodeValue, fmt, href));
      else if (n.nodeType !== 1) continue;
      else if (n.localName === 'span') inline(n, fmt + look(attr(n, 'text:style-name')), href, out);
      else if (n.localName === 'a') { const h = (attr(n, 'xlink:href') || '').trim(); inline(n, fmt, WEB.test(h) ? h : href, out); }
      else if (n.localName === 'line-break') out.push({ br: true });
      else if (n.localName === 's') out.push(seg(' '.repeat(+attr(n, 'text:c') || 1), fmt, href));
      else if (n.localName === 'tab') out.push(seg(' ', fmt, href));
    }
    return out;
  };
  const text = (box, lvl = 0, list = null, items = []) => {
    for (const e of kids(box)) {
      if (e.localName === 'p' || e.localName === 'h') {
        const segs = inline(e, '', '', []), plain = segs.map((x) => x.text || ' ').join('').trim();
        if (plain) items.push({ html: joinRuns(segs), plain, lvl, list });
      } else if (e.localName === 'list') {
        const name = attr(e, 'text:style-name'), kind = name ? (kid(styles.get(name), 'list-level-style-number') ? 'ol' : 'ul') : list || 'ul';
        for (const li of kids(e, 'list-item')) text(li, lvl + (list ? 1 : 0), kind, items);
      }
    }
    return items;
  };
  const tableOf = (tb) => {
    let any = false;
    const rows = desc(tb, 'table-row').map((tr) => {
      const head = tr.parentNode.localName === 'table-header-rows';
      return `<tr>${kids(tr, 'table-cell').map((tc) => {
        const html = text(tc).map((i) => i.html).join('<br>'), cs = +attr(tc, 'table:number-columns-spanned') || 1, rs = +attr(tc, 'table:number-rows-spanned') || 1;
        if (html) any = true;
        return `<${head ? 'th' : 'td'}${cs > 1 ? ` colspan="${cs}"` : ''}${rs > 1 ? ` rowspan="${rs}"` : ''}>${html}</${head ? 'th' : 'td'}>`;
      }).join('')}</tr>`;
    });
    return any ? `<table>${rows.join('')}</table>` : '';
  };
  return pages.map((pg, i) => {
    const s = { n: i + 1, items: [], asides: new Set(), notes: '', tol: 0.8 };
    try {
      const st = styles.get(attr(pg, 'draw:style-name'));
      s.hidden = attr(pg, 'presentation:visibility') === 'hidden' || attr(down(st, 'drawing-page-properties'), 'presentation:visibility') === 'hidden';
      let rtl = 0, ltr = 0;
      const walk = (box, dx, dy) => {
        for (const e of kids(box)) {
          const t = e.localName;
          if (t === 'g') { walk(e, dx + (length(attr(e, 'svg:x')) || 0), dy + (length(attr(e, 'svg:y')) || 0)); continue; }
          if (!/^(frame|custom-shape|rect|ellipse|polygon)$/.test(t)) continue;
          const cls = attr(e, 'presentation:class') || '';
          if (/^(footer|date-time|page-number|header)$/.test(cls)) continue;
          const x = length(attr(e, 'svg:x')), y = length(attr(e, 'svg:y')), pos = (html) => { if (html) s.items.push({ x: x == null ? null : x + dx, y: y == null ? null : y + dy, html }); };
          const box1 = kid(e, 'text-box') || (t === 'frame' ? null : e);
          const items = box1 ? text(box1) : [];
          for (const it of items) { if (/[\u0590-\u08FF]/.test(it.plain)) rtl++; else ltr++; } // an .odp has no direction of its own to read
          if (items.length && cls === 'title' && !s.title) s.title = items.map((i) => i.plain).join(' ');
          else if (items.length && cls === 'subtitle' && !s.sub) s.sub = items.map((i) => i.html).join('<br>');
          else if (items.length) pos(blocks(items));
          const img = kid(e, 'image');
          if (img) {
            const alt = kid(e, 'desc')?.textContent || kid(e, 'title')?.textContent || '';
            pos(c.image(resolve('content.xml', (attr(img, 'xlink:href') || '').replace(/^\.\//, '')), alt));
          }
          const tb = kid(e, 'table');
          if (tb) pos(tableOf(tb));
          if (kid(e, 'object') || kid(e, 'object-ole')) s.asides.add(kid(e, 'object') && /chart/i.test(attr(kid(e, 'object'), 'xlink:href') || '') ? '[chart]' : '[embedded object]');
          if (kid(e, 'plugin')) s.asides.add('[video]');
        }
      };
      walk(pg, 0, 0);
      s.rtl = rtl > ltr;
      const notes = kid(pg, 'notes');
      if (notes) s.notes = blocks(kids(notes, 'frame').filter((f) => attr(f, 'presentation:class') === 'notes').flatMap((f) => text(kid(f, 'text-box'))));
    } catch { s.broken = true; }
    return s;
  });
}

// ---------------------------------------------------------------- the page
/** Shapes in reading order: top to bottom, then left to right (right to left in a right-to-left slide). */
function inOrder(s) {
  let key = [0, 0]; // shapes without a position stay where they are, after the one before
  const keyed = s.items.map((it, i) => { if (it.y != null) key = [Math.round(it.y / s.tol), s.rtl ? -it.x : it.x]; return { it, k: key, i }; });
  return keyed.sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i).map((x) => x.it.html).join('');
}

function slideHtml(s) {
  const head = (s.title || s.hidden) ? `<div class="slide-head">${s.title ? `<p class="slide-n">${s.n}</p>` : ''}${s.hidden ? '<p class="slide-tag">Hidden</p>' : ''}</div>` : '';
  const h2 = `<h2${s.title ? '' : ' class="untitled"'}>${s.title ? esc(s.title) : `Slide ${s.n}`}</h2>`;
  if (s.broken) return `<section class="slide" id="slide-${s.n}">${head}${h2}<p class="vw-missing">This slide could not be read.</p></section>`;
  const aside = s.asides.size ? `<p class="slide-aside">${[...s.asides].join(' · ')}</p>` : '';
  const notes = s.notes ? `<details class="slide-notes"><summary>Notes</summary><div>${s.notes}</div></details>` : '';
  return `<section class="slide" id="slide-${s.n}">${head}${h2}${s.sub ? `<p class="slide-sub">${s.sub}</p>` : ''}${inOrder(s)}${aside}${notes}</section>`;
}

/** The deck as unsanitized HTML. Rejects when the file is not a presentation. */
export async function convert(bytes) {
  const parts = unpack(bytes);
  const slides = parts['ppt/presentation.xml'] ? pptxSlides(parts) : parts['content.xml'] ? odpSlides(parts) : null;
  if (!slides) throw new ZipError('notzip');
  if (!slides.length) return '<p class="vw-none">This file has no slides.</p>';
  return slides.map(slideHtml).join('');
}
