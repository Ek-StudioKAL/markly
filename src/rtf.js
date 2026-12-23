// Rich Text (.rtf): our own converter, loaded lazily by office.js. `convert(bytes) -> html`, which office.js
// then finishes and sanitizes like every other format (so nothing here has to be trusted).
//
// It is a real tokenizer: control words, control symbols, hex escapes and \binN data, with a stack of
// groups that holds the character formatting of each. It runs in one pass over the bytes with no
// recursion (a file of a million nested groups costs a million small stack entries, not the call
// stack), and every step is constant time, so the whole is linear in the size of the file.
//
// Kept: paragraphs, bold, italic, underline, strike, super/subscript, headings, lists, tables (with
// merged cells), links, footnotes, and PNG/JPEG pictures. Not shown: colours, fonts, sizes, headers,
// footers, hidden text, deleted revisions, drawings, OLE objects, anything unknown that is marked `\*`.
// Right-to-left is left to office.js, which sets directions from the text itself.
import { isZip, ZipError } from './zipguard.js';
import { dataUrl } from './xmlutil.js';

const MAX_DEPTH = 300; // groups deeper than this share their parent's state (no copy, no growth)
const MAX_NOTES = 5000; // footnotes kept; a file with more is odd, and each costs output
const IMG_BUDGET = 12 * 1024 * 1024; // bytes of pictures shown in one document

// ---------------------------------------------------------------- code pages
const CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';
const CP850 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u00ad±‗¾¶§÷¸°¨·¹³²■\u00a0';
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ' + String.fromCharCode(...Array.from({ length: 96 }, (_, i) => 160 + i)); // written out: some versions of Node decode it as Latin-1
const MULTI = { 932: 'shift_jis', 936: 'gbk', 949: 'euc-kr', 950: 'big5', 65001: 'utf-8' }; // bytes that go in pairs
// \fcharset of a font -> the code page of its \'xx bytes (1 means the document's own; for 0 see cpOf)
const CHARSET = { 77: 10000, 128: 932, 129: 949, 130: 949, 134: 936, 136: 950, 161: 1253, 162: 1254, 163: 1258, 177: 1255, 178: 1256, 186: 1257, 204: 1251, 222: 874, 238: 1250, 254: 437, 255: 437 };

const tables = new Map();
/** The 128 characters for the bytes 128..255 of a single-byte code page; null for the multi-byte ones. */
function single(cp) {
  if (cp === 437) return CP437;
  if (cp === 850) return CP850;
  if (cp === 1252) return CP1252;
  if (MULTI[cp]) return null;
  let t = tables.get(cp);
  if (!t) {
    const label = (cp >= 1250 && cp <= 1258) || cp === 874 ? 'windows-' + cp : cp === 10000 ? 'macintosh' : cp === 10007 ? 'x-mac-cyrillic' : cp === 866 ? 'ibm866' : cp === 20866 ? 'koi8-r' : cp > 28590 && cp < 28606 ? 'iso-8859-' + (cp - 28590) : 'windows-1252';
    try { t = new TextDecoder(label).decode(Uint8Array.from({ length: 128 }, (_, i) => i + 128)); } catch { t = CP1252; }
    tables.set(cp, t);
  }
  return t;
}
const decoders = new Map();
const multi = (cp) => { let d = decoders.get(cp); if (!d) decoders.set(cp, d = new TextDecoder(MULTI[cp])); return d; };
const ASCII = new TextDecoder(); // used for runs of plain ASCII, and of UTF-8 in a file that has it

// ---------------------------------------------------------------- vocabulary
// Groups that are never shown: their whole content is skipped.
const SKIP = new Set(('colortbl info header headerl headerr headerf footer footerl footerr footerf upr shp shpinst shptxt nonshppict leveltext levelnumbers nonesttables private tc tcn xe txe ' +
  'ftnsep ftnsepc aftnsep aftnsepc ftncn aftncn mmath mmathPr pgptbl filetbl').split(' ')); // (the ones marked \* are skipped as unknown)
// Destinations marked \* that we do read.
const STARRED = new Set(['fldinst', 'shppict', 'listtable', 'listoverridetable', 'nesttableprops', 'pntext', 'listtext']);
const SYMBOLS = { emdash: '\u2014', endash: '\u2013', emspace: '\u2003', enspace: '\u2002', qmspace: '\u2005', bullet: '\u2022', lquote: '\u2018', rquote: '\u2019', ldblquote: '\u201C', rdblquote: '\u201D', zwj: '\u200D', zwnj: '\u200C', ltrmark: '\u200E', rtlmark: '\u200F', tab: '\u2003' };
const STYLE_WORDS = new Set(['f', 'af', 'rtlch', 'ltrch', 'loch', 'hich', 'dbch', 'uc', 'u']); // read inside \stylesheet besides the style's own words
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
// The five characters that matter in HTML, and the control characters that have no place in a document.
const esc = (s) => s.replace(/[&<>"\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, (c) => ESC[c] || '');
/** Replaces a surrogate that has no partner (an \u escape cut in two) with U+FFFD. */
function wellFormed(s) {
  let o = '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c >= 0xD800 && c < 0xDC00 && (s.charCodeAt(i + 1) & 0xFC00) === 0xDC00) { o += s[i] + s[++i]; }
    else o += c >= 0xD800 && c < 0xE000 ? '\uFFFD' : s[i];
  }
  return o;
}
const hex = (x) => (x >= 48 && x <= 57 ? x - 48 : (x | 32) >= 97 && (x | 32) <= 102 ? (x | 32) - 87 : -1);
const safeLink = (inst) => {
  if (/\\l\s/i.test(inst)) return ''; // a place in the document, not an address
  const m = /^\s*HYPERLINK\s+(?:\\\w\s+)*(?:"([^"]*)"|(\S+))/i.exec(inst);
  const u = m ? (m[1] ?? m[2]).trim() : '';
  return /^(https?:|mailto:)/i.test(u) ? u : ''; // finish() checks again
};

// ---------------------------------------------------------------- the converter
/** The document as unsanitized HTML. */
export function convertRtf(bytes) {
  const n = bytes.length;
  // ---- document-wide
  let docCp = 1252, deff = 0;
  const fonts = {}; // number -> { cs, cp }
  const sLevel = {}; // style number -> heading level
  const byId = {}, lsList = {}; // \listid -> { lv: [{ nfc, st }] }; \ls -> \listid
  const notes = [];
  let imgUsed = 0;
  // ---- the groups
  const fresh = () => ({ b: false, i: false, u: false, s: false, sp: 0, hide: false, del: false, f: null, af: null, cm: 0, fs: 24, uc: 1, dest: '', skip: false, first: true, nest: false, link: '', field: null, pict: null, col: null, sid: null, so: -1, fi: -1, lt: '', ovid: null, cl: null, clv: null });
  let st = fresh();
  const stack = [], owns = [];
  let ucSkip = 0; // characters still to skip after \uN
  // ---- characters waiting to be decoded (multi-byte code pages)
  const pend = []; let pendCp = 0;
  // ---- paragraphs and what they go into
  const newSink = () => ({ items: [], lists: [], cnt: {}, has: false, nb: false });
  const root = newSink();
  let cur = { parts: [], has: false, n: 0, nb: false, fs: 0, marker: '', img: false };
  let run = null;
  const P = { ls: 0, il: 0, itap: 0, out: -1, sid: 0 }; // paragraph properties last on, which last until \pard
  let fn = null; // the footnote being read
  let tdepth = 0; const tbl = [];
  let pdef = { m: [], hdr: false }, pm = 0; // the row definition being read
  let sawHeading = false;

  /** bytes[a..b) as text. A file has hundreds of thousands of short pieces, and the decoder costs far more to call than they do to read. */
  function chars(a, b) {
    if (b - a > 24) return ASCII.decode(bytes.subarray(a, b));
    let s = '';
    for (let j = a; j < b; j++) { if (bytes[j] > 127) return ASCII.decode(bytes.subarray(a, b)); s += String.fromCharCode(bytes[j]); }
    return s;
  }

  // ---- text
  function closeRun() {
    if (!run) return;
    const r = run; run = null;
    let h = esc(/[\uD800-\uDFFF]/.test(r.t) ? wellFormed(r.t) : r.t);
    if (r.sp) h = `<${r.sp === 1 ? 'sup' : 'sub'}>${h}</${r.sp === 1 ? 'sup' : 'sub'}>`;
    if (r.s) h = `<s>${h}</s>`;
    if (r.u && !r.l) h = `<u>${h}</u>`; // a link is already underlined
    if (r.i) h = `<em>${h}</em>`;
    if (r.b) h = `<strong>${h}</strong>`;
    if (r.l) h = `<a href="${esc(r.l)}">${h}</a>`;
    cur.parts.push(h);
  }
  function addText(s) {
    if (run && run.b === st.b && run.i === st.i && run.u === st.u && run.s === st.s && run.sp === st.sp && run.l === st.link) { run.t += s; }
    else { closeRun(); run = { t: s, b: st.b, i: st.i, u: st.u, s: st.s, sp: st.sp, l: st.link }; }
    if (/\S/.test(s)) { cur.has = true; if (!st.b) cur.nb = true; if (st.fs > cur.fs) cur.fs = st.fs; }
    cur.n += s.length;
  }
  function addRaw(h) { closeRun(); cur.parts.push(h); }
  function put(s) {
    if (st.skip) return;
    switch (st.dest) {
      case 'fonttbl': case 'lists': case 'pict': return;
      case 'fldinst': if (st.field) st.field.inst += s; return;
      case 'marker': case 'stylesheet': if (st.col) st.col.s += s; return;
    }
    if (!st.hide && !st.del) addText(s);
  }
  function flushPend() {
    if (!pend.length) return;
    const s = multi(pendCp).decode(Uint8Array.from(pend));
    pend.length = 0;
    put(s);
  }
  function cpOf() {
    const f = fonts[st.cm ? st.af : st.f] || fonts[deff];
    if (!f) return docCp;
    // 0 is Western, also in a document that says it is East Asian, Thai or from a Mac; a Hebrew, Arabic or Cyrillic one keeps its own page
    return f.cp || CHARSET[f.cs] || (f.cs === 0 && (MULTI[docCp] || docCp === 874 || docCp === 10000) ? 1252 : docCp);
  }
  function byteIn(b) { // a byte above 127, from \'xx or written as it is (or the second byte of a pair, which can be below 128)
    if (b < 128 && !pend.length) { put(String.fromCharCode(b)); return; }
    const cp = cpOf(), t = single(cp);
    if (t) { if (pend.length) flushPend(); put(b < 128 ? String.fromCharCode(b) : t[b - 128]); return; }
    if (pend.length && pendCp !== cp) flushPend();
    pendCp = cp; pend.push(b);
  }
  function hexIn(a, b) { // the digits of a picture
    const p = st.pict;
    if (!p) return;
    for (let j = a; j < b; j++) {
      const v = hex(bytes[j]);
      if (v < 0) continue;
      if (p.hi < 0) { p.hi = v; continue; }
      pushByte(p, (p.hi << 4) | v); p.hi = -1;
    }
  }
  function pushByte(p, v) {
    if (p.n >= IMG_BUDGET - imgUsed) { p.over = true; return; }
    if (!p.buf) p.buf = new Uint8Array(1 << 14);
    else if (p.n === p.buf.length) { const g = new Uint8Array(p.n * 2); g.set(p.buf); p.buf = g; }
    p.buf[p.n++] = v;
  }
  function run8(a, b) { // bytes[a..b) of text
    if (ucSkip) { const k = Math.min(ucSkip, b - a); a += k; ucSkip -= k; }
    if (a >= b || st.skip) return;
    if (st.dest === 'pict') { hexIn(a, b); return; }
    if (utf8) { put(chars(a, b)); return; }
    let s = a;
    for (let j = a; j < b; j++) {
      if (bytes[j] < 128) continue;
      if (j > s) { if (pend.length) flushPend(); put(chars(s, j)); }
      byteIn(bytes[j]); s = j + 1;
    }
    if (b > s) { if (pend.length) flushPend(); put(chars(s, b)); }
  }

  // ---- blocks
  function closeLists(sk) { while (sk.lists.length) sk.items.push(`</li></${sk.lists.pop()}>`); }
  function listItem(sk, tag, lvl, html, start) {
    const L = sk.lists;
    while (L.length > lvl + 1 || (L.length === lvl + 1 && L[lvl] !== tag)) sk.items.push(`</li></${L.pop()}>`);
    if (L.length === lvl + 1) sk.items.push('</li><li>');
    else while (L.length < lvl + 1) {
      const last = L.length === lvl, t = last ? tag : 'ul';
      sk.items.push(`<${t}${t === 'ol' && start > 1 ? ` start="${start}"` : ''}><li>`); L.push(t);
    }
    sk.items.push(html);
  }
  function listOf(c) { // { tag, start } of a list paragraph, or null
    if (!P.ls && !c.marker) return null;
    const L = byId[lsList[P.ls]], lv = L && L.lv[P.il];
    const tag = lv && lv.nfc != null ? (lv.nfc === 23 || lv.nfc === 255 ? 'ul' : 'ol') : /^[\s\u00a0]*[\d\w\u0590-\u05ff]+[.)]/.test(c.marker) ? 'ol' : 'ul';
    return { tag, st: lv ? lv.st : 1 };
  }
  function flushPara() {
    closeRun();
    const c = cur; cur = { parts: [], has: false, n: 0, nb: false, fs: 0, marker: '', img: false };
    if (!c.has && !c.img) return;
    let sk;
    if (fn) sk = fn.sink; else { setDepth(P.itap); sk = tdepth ? tbl[tdepth].sink : root; }
    sk.has = true; if (c.nb) sk.nb = true;
    const html = c.parts.join(''), l = listOf(c);
    if (l) {
      const key = `${P.ls}:${P.il}:${l.tag}`, k = sk.cnt[key] || 0; // how many items this list has had at this level
      for (const o in sk.cnt) if (o.startsWith(P.ls + ':') && +o.split(':')[1] > P.il) delete sk.cnt[o];
      sk.cnt[key] = k + 1;
      listItem(sk, l.tag, P.il, html, P.ls ? l.st + k : 1);
      return;
    }
    closeLists(sk);
    const lvl = P.out >= 0 ? (P.out < 6 ? P.out + 1 : 0) : sLevel[P.sid] || 0;
    if (lvl) sawHeading = true;
    sk.items.push({ h: html, lvl, fs: c.fs, nb: c.nb, n: c.n });
  }
  function renderSink(sk, heuristic) {
    closeLists(sk);
    let base = 0, size = 1;
    if (heuristic && !sawHeading) { // no styles name a heading: a short bold line in a larger size is one
      const hist = {};
      for (const it of sk.items) if (typeof it !== 'string') hist[it.fs] = (hist[it.fs] || 0) + it.n;
      for (const k in hist) if (hist[k] > (hist[base] || 0)) base = +k;
      size = base;
    }
    return sk.items.map((it) => {
      if (typeof it === 'string') return it;
      let lvl = it.lvl;
      if (!lvl && size > 1 && !it.nb && it.n <= 150 && it.fs >= size * 1.25) lvl = it.fs >= size * 2 ? 1 : it.fs >= size * 1.5 ? 2 : 3;
      return lvl ? `<h${lvl}>${it.nb ? it.h : it.h.replace(/<\/?strong>/g, '')}</h${lvl}>` : `<p>${it.h}</p>`; // a heading is bold already
    }).join('');
  }

  // ---- tables
  function setDepth(d) {
    while (tdepth > d) closeTable(tdepth--);
    while (tdepth < d) tbl[++tdepth] = { rows: [], cells: [], sink: newSink() };
  }
  function closeTable(d) {
    const t = tbl[d];
    if (t.sink.has) t.cells.push({ html: renderSink(t.sink), has: true, nb: t.sink.nb }); // a cell the file ended in
    if (t.cells.length) t.rows.push({ cells: t.cells, def: null });
    const parent = d === 1 ? root : tbl[d - 1].sink;
    closeLists(parent);
    if (t.rows.some((r) => r.cells.some((c) => c.has))) { parent.items.push(tableHtml(t.rows)); parent.has = true; } // a grid with nothing in it is left out
    tbl.length = d;
  }
  function tableHtml(rows) {
    const head = rows[0].hdr || (rows.length > 1 && rows[0].cells.every((c) => !c.nb) && rows[0].cells.some((c) => c.has));
    const line = (r, tag) => {
      let o = '<tr>';
      for (let i = 0; i < r.cells.length; i++) {
        let h = r.cells[i].html, span = 1;
        if (r.def && r.def.m[i] === 1) while (i + 1 < r.cells.length && r.def.m[i + 1] === 2) { h += r.cells[++i].html; span++; }
        o += `<${tag}${span > 1 ? ` colspan="${span}"` : ''}>${h}</${tag}>`;
      }
      return o + '</tr>';
    };
    return `<table>${head ? `<thead>${line(rows[0], 'th')}</thead>` : ''}<tbody>${rows.slice(head ? 1 : 0).map((r) => line(r, 'td')).join('')}</tbody></table>`;
  }
  function cellEnd(d) {
    if (fn) return;
    P.itap = d; flushPara(); setDepth(d);
    const t = tbl[d];
    t.cells.push({ html: renderSink(t.sink), has: t.sink.has, nb: t.sink.nb });
    t.sink = newSink();
  }
  function rowEnd(d) {
    if (fn) return;
    P.itap = d; flushPara(); setDepth(d);
    const t = tbl[d];
    if (t.cells.length) { t.rows.push({ cells: t.cells, def: d === 1 ? pdef : null, hdr: d === 1 && pdef.hdr }); t.cells = []; }
  }

  // ---- footnotes
  function beginNote() {
    closeRun();
    fn = { sink: newSink(), saved: cur, P: { ...P } };
    cur = { parts: [], has: false, n: 0, nb: false, fs: 0, marker: '', img: false };
  }
  function endNote() {
    flushPara();
    const k = notes.length + 1, html = renderSink(fn.sink).replace(/^<p>\s+/, '<p>');
    notes.push(`<li id="footnote-${k}">${(html.endsWith('</p>') ? html.slice(0, -4) : html + '<p>') + ` <a href="#footnote-ref-${k}">\u2191</a></p>`}</li>`);
    cur = fn.saved; Object.assign(P, fn.P); fn = null;
    addRaw(`<sup><a href="#footnote-${k}" id="footnote-ref-${k}">[${k}]</a></sup>`);
  }

  // ---- groups
  function push() {
    if (pend.length) flushPend();
    ucSkip = 0;
    const parent = st;
    stack.push(st); owns.push(null);
    if (st.skip || stack.length > MAX_DEPTH) return; // shares the parent's state: nothing to copy
    st = { ...st, first: true, col: null, sid: null, so: -1 };
    if (parent.dest === 'stylesheet') { st.col = { s: '' }; owns[owns.length - 1] = 'style'; }
  }
  function pop() {
    if (pend.length) flushPend();
    ucSkip = 0;
    const o = owns.pop(), gone = st;
    st = stack.pop();
    if (o === 'style') {
      const name = gone.col.s.replace(/;[\s\S]*$/, '').trim().toLowerCase();
      const m = /^(?:heading|כותרת)\s*([1-9])/.exec(name);
      const lvl = m ? +m[1] : name === 'title' ? 1 : gone.so >= 0 && gone.so < 6 ? gone.so + 1 : 0;
      if (gone.sid != null && lvl) sLevel[gone.sid] = lvl;
    } else if (o === 'fldinst') {
      if (gone.field) gone.field.link = safeLink(gone.field.inst);
    } else if (o === 'pict') {
      endPict(gone.pict);
    } else if (o === 'footnote') {
      endNote();
    } else if (o === 'marker') {
      cur.marker += gone.col.s;
    }
  }
  function endPict(p) {
    const d = p.buf && p.buf.subarray(0, p.n), tail = (a) => d.subarray(Math.max(0, d.length - 16)).join(',').indexOf(a) >= 0;
    let ok = '';
    if (d && !p.over && d.length > 16) {
      if (p.fmt === 'png' && d[0] === 0x89 && d[1] === 0x50 && tail('73,69,78,68')) ok = 'png'; // ends with IEND
      else if (p.fmt === 'jpeg' && d[0] === 0xFF && d[1] === 0xD8 && tail('255,217')) ok = 'jpeg'; // ends with FF D9
    }
    if (ok && imgUsed + d.length <= IMG_BUDGET) { imgUsed += d.length; addRaw(`<img src="${dataUrl(d, 'image/' + ok)}" alt="">`); cur.img = true; }
    else if (p.fmt) { addRaw('<img alt="">'); cur.img = true; } // finish() turns an image that can't be shown into "[image not shown]"
  }

  // ---- words
  const own = (o) => { owns[owns.length - 1] = o; };
  function dest(w, star) { // true when `w` opened a destination
    switch (w) {
      case 'fonttbl': st.dest = 'fonttbl'; return true;
      case 'stylesheet': st.dest = 'stylesheet'; return true;
      case 'listtable': case 'listoverridetable': st.dest = 'lists'; st.lt = w; return true;
      case 'field': st.field = { inst: '', link: '' }; return true;
      case 'fldinst': st.dest = 'fldinst'; own('fldinst'); return true;
      case 'fldrslt': st.link = st.field ? st.field.link : ''; return true;
      case 'pict': st.pict = { fmt: '', buf: null, n: 0, hi: -1, over: false }; st.dest = 'pict'; own('pict'); return true;
      case 'footnote': if (fn) return true; if (notes.length >= MAX_NOTES) { st.skip = true; return true; } beginNote(); own('footnote'); return true;
      case 'pntext': case 'listtext': st.dest = 'marker'; st.col = { s: '' }; own('marker'); return true;
      case 'nesttableprops': st.nest = true; return true;
      case 'shppict': case 'object': case 'result': return true;
    }
    return false;
  }
  function word(w, v, star) {
    if (st.skip) return;
    if (pend.length) flushPend();
    if (st.first || star) {
      if (star && !STARRED.has(w)) { st.skip = true; return; }
      if (SKIP.has(w)) { st.skip = true; return; }
      if (dest(w, star)) return;
    }
    switch (st.dest) {
      case 'fonttbl':
        if (w === 'f') { st.fi = v; fonts[v] = fonts[v] || { cs: 1, cp: 0 }; }
        else if (fonts[st.fi] && w === 'fcharset') fonts[st.fi].cs = v;
        else if (fonts[st.fi] && w === 'cpg') fonts[st.fi].cp = v;
        return;
      case 'lists':
        switch (w) {
          case 'list': st.cl = { lv: [] }; break;
          case 'listlevel': st.clv = { nfc: null, st: 1 }; if (st.cl) st.cl.lv.push(st.clv); break;
          case 'levelnfc': if (st.clv) st.clv.nfc = v; break;
          case 'levelstartat': if (st.clv) st.clv.st = v; break;
          case 'listid': if (st.lt === 'listtable') { if (st.cl) byId[v] = st.cl; } else st.ovid = v; break;
          case 'ls': if (v != null) lsList[v] = st.ovid; break;
        }
        return;
      case 'stylesheet':
        if (w === 's') st.sid = v; else if (w === 'outlinelevel') st.so = v;
        if (!STYLE_WORDS.has(w)) return;
        break;
      case 'pict':
        switch (w) {
          case 'pngblip': st.pict.fmt = 'png'; break;
          case 'jpegblip': st.pict.fmt = 'jpeg'; break;
          case 'emfblip': case 'wmetafile': case 'macpict': case 'pmmetafile': case 'dibitmap': case 'wbitmap': case 'jpegblip8': st.pict.fmt = st.pict.fmt || 'other'; break;
        }
        return;
    }
    switch (w) {
      case 'b': st.b = v !== 0; return;
      case 'i': st.i = v !== 0; return;
      case 'strike': case 'striked': st.s = v !== 0; return;
      case 'ulnone': st.u = false; return;
      case 'super': st.sp = v === 0 ? 0 : 1; return;
      case 'sub': st.sp = v === 0 ? 0 : 2; return;
      case 'nosupersub': st.sp = 0; return;
      case 'up': case 'dn': st.sp = v === 0 ? 0 : w === 'up' ? 1 : 2; return; // moved by half points, as LibreOffice writes them
      case 'plain': st.b = st.i = st.u = st.s = st.hide = false; st.sp = 0; st.fs = 24; st.f = st.af = null; st.cm = 0; return; // back to the default font too
      case 'v': case 'webhidden': st.hide = v !== 0; return;
      case 'deleted': st.del = v !== 0; return;
      case 'fs': st.fs = v == null ? 24 : v; return;
      case 'f': st.f = v; st.cm = 0; return; // the font named last is the one in use, also after \dbch
      case 'af': st.af = v; return;
      case 'rtlch': case 'dbch': st.cm = 1; return;
      case 'ltrch': case 'loch': case 'hich': st.cm = 0; return;
      case 'uc': st.uc = v == null ? 1 : v; return;
      case 'u': { const c = (v + 65536) & 0xFFFF; put(String.fromCharCode(c)); ucSkip = st.uc; return; }
      case 'deff': deff = v; return;
      case 'ansicpg': docCp = v; return;
      case 'mac': docCp = 10000; return;
      case 'pc': docCp = 437; return;
      case 'pca': docCp = 850; return;
      case 'par': case 'sect': case 'page': flushPara(); return;
      case 'line': closeRun(); if (!st.hide && !st.del) cur.parts.push('<br>'); return;
      case 'pard': P.ls = 0; P.il = 0; P.itap = 0; P.out = -1; P.sid = 0; return;
      case 's': P.sid = v; return;
      case 'ls': P.ls = v; return;
      case 'ilvl': P.il = Math.min(v, 8); return;
      case 'outlinelevel': P.out = v; return;
      case 'intbl': if (!P.itap) P.itap = 1; return;
      case 'itap': P.itap = Math.min(v, 5); return;
      case 'cell': cellEnd(1); return;
      case 'row': rowEnd(1); return;
      case 'nestcell': cellEnd(Math.max(2, Math.min(P.itap, 5))); return;
      case 'nestrow': rowEnd(Math.max(2, Math.min(P.itap, 5))); return;
      case 'trowd': if (!st.nest) { pdef = { m: [], hdr: false }; pm = 0; } return;
      case 'cellx': if (!st.nest) { pdef.m.push(pm); pm = 0; } return;
      case 'clmgf': pm = 1; return;
      case 'clmrg': pm = 2; return;
      case 'trhdr': if (!st.nest) pdef.hdr = true; return;
      case 'chftn': return;
      default:
        if (SYMBOLS[w]) put(SYMBOLS[w]);
        else if (w.charCodeAt(0) === 117 && w.charCodeAt(1) === 108 && w !== 'ulc' && w !== 'ulnone') st.u = v !== 0; // \ul and its variants
    }
  }

  // Some programs write UTF-8 as it is, whatever code page they name. Other bytes above 127 are almost never valid UTF-8.
  let utf8 = bytes.some((b) => b > 127);
  if (utf8) try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { utf8 = false; }

  // ---- the tokenizer
  let i = 0, star = false;
  while (i < n) {
    const c = bytes[i];
    if (c === 92) { // backslash
      if (++i >= n) break;
      const d = bytes[i], low = d | 32;
      if (low >= 97 && low <= 122) { // a control word
        let j = i + 1;
        while (j < n && j - i < 32 && ((bytes[j] | 32) >= 97 && (bytes[j] | 32) <= 122)) j++;
        const w = chars(i, j);
        let v = null, k = j;
        if (bytes[k] === 45) k++;
        if (bytes[k] >= 48 && bytes[k] <= 57) {
          v = 0;
          for (let q = 0; k < n && bytes[k] >= 48 && bytes[k] <= 57; k++, q++) if (q < 9) v = v * 10 + bytes[k] - 48;
          if (bytes[j] === 45) v = -v;
        } else k = j;
        if (bytes[k] === 32) k++; // the space that ends a control word is not text
        if (w === 'bin') { // raw data follows
          const len = v > 0 ? v : 0;
          if (!st.skip && st.dest === 'pict' && st.pict) for (let q = k; q < Math.min(n, k + len); q++) pushByte(st.pict, bytes[q]);
          i = Math.min(n, k + len); star = false; st.first = false;
          continue;
        }
        word(w, v, star);
        star = false; st.first = false;
        i = k;
        continue;
      }
      i++;
      if (d === 42) { star = true; continue; } // \*
      if (d === 39) { // \'xx
        const a = hex(bytes[i]), b = hex(bytes[i + 1]);
        if (a >= 0 && b >= 0) {
          i += 2;
          if (ucSkip) ucSkip--;
          else if (!st.skip && st.dest !== 'pict') byteIn((a << 4) | b);
        }
      } else if (d === 92 || d === 123 || d === 125) { if (ucSkip) ucSkip--; else if (!st.skip) { if (pend.length) flushPend(); put(String.fromCharCode(d)); } }
      else if (d === 126) { if (!st.skip) { if (pend.length) flushPend(); put('\u00a0'); } }
      else if (d === 95) { if (!st.skip) { if (pend.length) flushPend(); put('\u2011'); } }
      else if (d === 10 || d === 13) { if (!st.skip) flushPara(); }
      star = false; st.first = false;
    } else if (c === 123) { star = false; push(); i++; }
    else if (c === 125) {
      star = false;
      if (!stack.length) break; // the closing brace of the document
      pop(); i++;
      if (!stack.length) break;
    } else if (c === 10 || c === 13) i++;
    else {
      let j = i + 1;
      while (j < n) { const x = bytes[j]; if (x === 92 || x === 123 || x === 125 || x === 10 || x === 13) break; j++; }
      run8(i, j); star = false; st.first = false; i = j;
    }
  }
  while (stack.length) pop(); // a file cut short
  if (fn) endNote();
  flushPara(); setDepth(0);
  let html = renderSink(root, true);
  if (notes.length) html += `<ol>${notes.join('')}</ol>`;
  return html;
}

// ---------------------------------------------------------------- what the file really is
/** Plain text (some programs save that under the name .rtf) as paragraphs. Not encoding.js: that is in the start-up bundle, and sharing it would make it a separate file. */
function plain(bytes) {
  const le = bytes[0] === 0xff && bytes[1] === 0xfe, be = bytes[0] === 0xfe && bytes[1] === 0xff;
  let text;
  try { text = new TextDecoder(le ? 'utf-16le' : be ? 'utf-16be' : 'utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('windows-1252').decode(bytes); }
  text = text.replace(/\r\n?/g, '\n');
  return text.split(/\n[ \t]*\n+/).filter((b) => b.trim()).map((b) => `<p>${esc(b.trim()).replace(/\n/g, '<br>')}</p>`).join('');
}

/** The document as unsanitized HTML. Rejects for a file that is neither Rich Text, nor text, nor a Word document. */
export async function convert(bytes) {
  if (isZip(bytes)) return (await import('./docx.js')).convert(bytes); // a .docx saved with the name .rtf
  let s = 0;
  while (s < 16 && (bytes[s] <= 32 || bytes[s] === 0xEF || bytes[s] === 0xBB || bytes[s] === 0xBF)) s++; // blanks and a UTF-8 mark
  if (bytes[s] === 123 && bytes[s + 1] === 92 && (bytes[s + 2] | 32) === 114 && (bytes[s + 3] | 32) === 116 && (bytes[s + 4] | 32) === 102) return convertRtf(s ? bytes.subarray(s) : bytes);
  if (bytes.subarray(0, 8192).includes(0)) throw new ZipError('notzip');
  return plain(bytes);
}
