// What the document converters share: small helpers over DOMParser's XML trees, a zip reader that inflates
// one entry at a time, runs of text with their look, and pictures as data: URLs within a budget.
import { inflateSync } from 'fflate';
import { inspectZip, dataOf } from './zipguard.js';

export const MB = 1024 * 1024;
export const IMAGES = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp' };
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ---------------------------------------------------------------- xml helpers (childNodes and localName only)
export const nodes = (el) => { const l = el?.childNodes, o = []; for (let i = 0; i < (l?.length || 0); i++) o.push(l[i]); return o; }; // a NodeList is not always iterable
export const kids = (el, name) => nodes(el).filter((c) => c.nodeType === 1 && (!name || c.localName === name));
export const kid = (el, name) => nodes(el).find((c) => c.nodeType === 1 && c.localName === name) || null;
export const down = (el, ...names) => names.reduce((e, n) => e && kid(e, n), el);
export const desc = (el, name, out = []) => { for (const c of kids(el)) { if (c.localName === name) out.push(c); desc(c, name, out); } return out; };
export const attr = (el, n) => el?.getAttribute?.(n) ?? null;

/** An id made from any name: letters, digits and dashes only (the rest as _ and the character code), so it can't break out of an attribute. */
export const safeId = (s) => s.replace(/[^A-Za-z0-9-]/g, (c) => '_' + c.charCodeAt(0).toString(16));

/** Text of a part, as UTF-8 or UTF-16 (by its byte order mark); a BOM is dropped. */
export function decode(bytes) {
  const b = bytes;
  if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
  if (b[0] === 0xfe && b[1] === 0xff) return new TextDecoder('utf-16be').decode(b.subarray(2));
  return new TextDecoder().decode(b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b);
}

/** The root element of an XML text, or null when it is not well-formed. */
export function parseXml(text, type = 'application/xml') {
  try {
    const d = new DOMParser().parseFromString(text, type);
    return d.getElementsByTagName('parsererror').length ? null : d.documentElement;
  } catch { return null; }
}

/** Resolves `to` (a path inside a zip, relative to the part `from`) to a name in the zip. */
export function resolve(from, to) {
  if (to[0] === '/') return to.slice(1);
  const out = from.split('/').slice(0, -1);
  for (const s of to.split('/')) { if (s === '..') out.pop(); else if (s !== '.' && s !== '') out.push(s); }
  return out.join('/');
}
/** A percent-encoded path, decoded (left as it is when the encoding is broken). */
export const unescapePath = (s) => { try { return decodeURIComponent(s); } catch { return s; } };

/** The entries of a zip by name, read one at a time: only what is asked for is ever inflated. */
export function openZip(bytes) {
  const entries = new Map(inspectZip(bytes).map((e) => [e.name, e]));
  const lower = new Map([...entries.keys()].map((n) => [n.toLowerCase(), n]));
  return {
    has: (n) => entries.has(n),
    /** The name an entry has in the file for `n`, which may differ in case; null when there is none. */
    find: (n) => (entries.has(n) ? n : lower.get(n.toLowerCase()) ?? null),
    size: (n) => entries.get(n)?.usize ?? 0,
    names: () => [...entries.keys()],
    read(n) {
      const e = entries.get(n), d = e && dataOf(bytes, e);
      return d ? (e.method ? inflateSync(d, { out: new Uint8Array(e.usize) }) : d) : null;
    },
  };
}

// ---------------------------------------------------------------- runs of text
/** A run: its text, its look (letters of `fmt`: bold, italic, underline, strike, ^ raised, _ lowered) and its link. */
export const run = (text, fmt = '', href = '') => ({ text, fmt, href, key: fmt + '|' + href });
/** Runs as HTML; also { br } for a line break and { raw } for HTML of our own. Runs with the same look are
 *  joined (an editor cuts one wherever the spell checker was), so find can match across them. */
export function joinRuns(list) {
  const out = [];
  for (const s of list) {
    const last = out[out.length - 1];
    if (last && s.key !== undefined && last.key === s.key) last.text += s.text; else out.push({ ...s });
  }
  return out.map((s) => {
    if (s.br) return '<br>';
    if (s.raw !== undefined) return s.raw;
    let h = esc(s.text);
    for (const [c, tag] of [['_', 'sub'], ['^', 'sup'], ['s', 's'], ['u', 'u'], ['i', 'em'], ['b', 'strong']]) if (s.fmt.includes(c)) h = `<${tag}>${h}</${tag}>`;
    return s.href ? `<a href="${esc(s.href)}">${h}</a>` : h;
  }).join('');
}

// ---------------------------------------------------------------- pictures
/** `data:` URL for the bytes of a picture of type `mime`. */
export function dataUrl(bytes, mime) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return `data:${mime};base64,${btoa(s)}`;
}
/** The type of a picture from its first bytes (for pictures that hold their data in the document itself). */
export function sniffImage(b) {
  if (b[0] === 0x89 && b[1] === 0x50) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b[0] === 0x47 && b[1] === 0x49) return 'image/gif';
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) return 'image/webp';
  if (b[0] === 0x42 && b[1] === 0x4d) return 'image/bmp';
  return null;
}
export const extOf = (n) => n.slice(n.lastIndexOf('.') + 1).toLowerCase();

/** Pictures put on a page, within a budget (`each` one picture, `total` all of them). `get(name)` reads one
 *  from the zip, `bytes(b, mime)` takes one the document holds itself; both give { src } or { why }. */
export function pictures(zip, { each = 3 * MB, total = 12 * MB } = {}) {
  let left = total;
  const cache = new Map(); // a picture used many times is read once
  const take = (size, src) => {
    if (size > each || size > left) { p.omitted++; return { why: 'omitted' }; }
    left -= size;
    const u = src();
    return u ? { src: u } : { why: 'missing' };
  };
  const p = {
    omitted: 0,
    /** For the toolbar: how many were left out, or ''. */
    note: () => (p.omitted ? `${p.omitted.toLocaleString()} picture${p.omitted > 1 ? 's' : ''} not shown (too many or too large)` : ''),
    get(name) {
      const real = name && zip?.find(name);
      if (!real) return { why: 'missing' };
      const mime = IMAGES[extOf(real)];
      if (!mime) return { why: 'type' };
      return take(zip.size(real), () => {
        if (!cache.has(real)) { const b = zip.read(real); cache.set(real, b ? dataUrl(b, mime) : ''); }
        return cache.get(real);
      });
    },
    bytes(b, mime) { return mime ? take(b.length, () => dataUrl(b, mime)) : { why: 'type' }; }, // `mime` from sniffImage
  };
  return p;
}
export const WHY = { type: '[image not shown]', missing: '[image not shown]', omitted: '[image omitted]' };
