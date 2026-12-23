// E-mail messages (.eml): our own reader, loaded lazily by office.js. `convert(bytes, ctx) -> { html, note }`;
// office.js then finishes and sanitizes the HTML like every other format, so nothing here is trusted.
//
// The message is read as a string of bytes (one character per byte) and cut into its MIME parts; each part is
// then decoded by its own transfer encoding (base64, quoted-printable) and charset (TextDecoder, so Windows-1255
// and ISO-8859-8 Hebrew work; a missing or wrong label falls back to the guess encoding.js makes for files).
// Header values may hold RFC 2047 encoded words, and parameters RFC 2231 pieces: both are handled.
//
// Shown: Subject, From, To, Cc, Date; the HTML part (else the text part) of multipart/alternative; every part of
// mixed and related; pictures the HTML points at with cid:; a nested message/rfc822 under the main one.
// Never fetched: remote pictures, video and sound (a tracking pixel tells the sender the message was opened) -
// they are counted and the note says so. Attachments are listed with name, type and size; they are not opened.
import { decodeBytes } from './encoding.js';
import { ZipError } from './zipguard.js';
import { esc } from './xmlutil.js';

const MAX_DEPTH = 8; // nested multiparts and messages
const MAX_LISTED = 1000; // attachments named in the list
const MAX_CID = 8 * 1024 * 1024; // bytes of one inline picture
const MAX_CIDS = 24 * 1024 * 1024; // and of all on the page, one shown twice counted twice

// ---------------------------------------------------------------- bytes, charsets, encoded words
const bin = (b) => { let s = ''; for (let i = 0; i < b.length; i += 8192) s += String.fromCharCode.apply(null, b.subarray(i, i + 8192)); return s; };
const raw = (s) => { const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i); return b; };
const hexes = (s) => s.replace(/%([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
const unb64 = (s) => { let t = s.replace(/[^A-Za-z0-9+/]/g, ''); if (t.length % 4 === 1) t = t.slice(0, -1); try { return atob(t); } catch { return ''; } };
/** A string of bytes in `cs` as text. A label the browser doesn't know, or none, is guessed as for files. */
export function text(s, cs) {
  cs = (cs || '').trim().toLowerCase();
  try { if (cs && !/^(us-ascii|ascii|ansi_x3\.4-1968|x-unknown)$/.test(cs)) return new TextDecoder(cs).decode(raw(s)); } catch { /* unknown label */ }
  return decodeBytes(raw(s)).content;
}
/** A header value (a string of bytes) as text: raw 8-bit UTF-8 and RFC 2047 encoded words, adjacent ones joined. */
export function dec(s) {
  if (/[\x80-\xff]/.test(s)) { try { s = new TextDecoder('utf-8', { fatal: true }).decode(raw(s)); } catch { /* stays as it is */ } }
  return s.replace(/(?:=\?[^?\s]+\?[bq]\?[^?\s]*\?=\s*)+/gi, (run) => {
    let out = '', cs = null, bytes = '';
    const flush = () => { if (bytes) out += text(bytes, cs); bytes = ''; };
    for (const w of run.match(/=\?[^?\s]+\?[bq]\?[^?\s]*\?=/gi)) {
      const m = /^=\?([^?*]+)[^?]*\?([bq])\?(.*)\?=$/i.exec(w);
      if (m[1] !== cs) { flush(); cs = m[1]; }
      bytes += m[2].toLowerCase() === 'b' ? unb64(m[3]) : m[3].replace(/_/g, ' ').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
    }
    flush();
    return out + run.match(/\s*$/)[0];
  });
}

// ---------------------------------------------------------------- headers and parameters
function headers(s) {
  const h = {};
  for (const l of s.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = l.indexOf(':');
    if (i > 0) (h[l.slice(0, i).trim().toLowerCase()] ??= []).push(l.slice(i + 1).trim());
  }
  return h;
}
/** "text/html; charset=x; name*0*=utf-8''a%20b" -> { v: 'text/html', p: { charset, name } } (RFC 2231 pieces joined). */
function param(s = '') {
  const i = s.indexOf(';'), v = (i < 0 ? s : s.slice(0, i)).trim(), p = {}, pieces = {};
  const re = /;\s*([^=;\s]+)\s*=\s*("(?:[^"\\]|\\.)*"|[^;]*)/g;
  let m;
  while (i >= 0 && (m = re.exec(s.slice(i)))) {
    let val = m[2].trim();
    if (val[0] === '"') val = val.slice(1, -1).replace(/\\(.)/g, '$1');
    const k = m[1].toLowerCase(), n = /^([^*]+)(?:\*(\d+))?(\*)?$/.exec(k);
    if (!n || (!n[2] && !n[3])) p[k] ??= dec(val);
    else (pieces[n[1]] ??= []).push([+(n[2] || 0), val, !!n[3]]);
  }
  for (const k in pieces) {
    let cs = 'utf-8', bytes = '';
    pieces[k].sort((a, b) => a[0] - b[0]).forEach(([, val, enc], j) => {
      if (enc && j === 0) { const q = /^([^']*)'[^']*'(.*)$/.exec(val); if (q) { cs = q[1] || cs; val = q[2]; } }
      bytes += enc ? hexes(val) : val;
    });
    p[k] ??= text(bytes, cs);
  }
  return { v, p };
}
/** "A <a@x>, b@y (B)" -> [{ name, addr }]. */
export function addrs(s = '') {
  const items = [];
  let cur = '', q = false, angle = false, par = 0;
  for (const c of s) {
    if (c === '"' && !par) q = !q;
    else if (!q && c === '(') par++;
    else if (!q && c === ')' && par) par--;
    else if (!q && !par && c === '<') angle = true;
    else if (!q && !par && c === '>') angle = false;
    if ((c === ',' || c === ';') && !q && !angle && !par) { items.push(cur); cur = ''; } else cur += c;
  }
  items.push(cur);
  return items.map((it) => it.trim()).filter(Boolean).map((it) => {
    let name = '', addr = it, i, j; // (looked for by hand: a pattern would take minutes on a hostile header)
    if ((i = it.lastIndexOf('<')) >= 0 && (j = it.indexOf('>', i)) > 0) { name = it.slice(0, i); addr = it.slice(i + 1, j); }
    else if ((i = it.indexOf('(')) >= 0 && (j = it.indexOf(')', i)) > 0) { addr = it.slice(0, i); name = it.slice(i + 1, j); }
    name = dec(name.trim().replace(/^"(.*)"$/, '$1').replace(/\\(.)/g, '$1')).trim();
    addr = dec(addr.trim());
    return { name: name === addr ? '' : name, addr };
  });
}

// ---------------------------------------------------------------- the MIME tree
function part(s) {
  const m = /\r?\n\r?\n/.exec(s);
  const h = headers(m ? s.slice(0, m.index) : s), ct = param(h['content-type']?.[0] || 'text/plain');
  return { h, ct, type: ct.v.toLowerCase() || 'text/plain', dp: param(h['content-disposition']?.[0]), cte: (h['content-transfer-encoding']?.[0] || '').toLowerCase(), body: m ? s.slice(m.index + m[0].length) : '' };
}
/** The parts between the boundary lines of a multipart body. */
function split(body, b) {
  const d = '--' + b, out = [];
  const isLine = (i) => (i === 0 || body[i - 1] === '\n') && /^(--|[ \t]*(\r?\n|$))/.test(body.slice(i + d.length, i + d.length + 6));
  let at = -1, from = 0;
  for (;;) {
    let i = body.indexOf(d, from);
    while (i >= 0 && !isLine(i)) i = body.indexOf(d, i + 1);
    if (i < 0) { if (at >= 0) out.push(body.slice(at)); return out; } // no closing line: the rest is the last part
    if (at >= 0) { let e = i; if (body[e - 1] === '\n') e--; if (body[e - 1] === '\r') e--; out.push(body.slice(at, Math.max(at, e))); }
    if (body.startsWith('--', i + d.length)) return out;
    const eol = body.indexOf('\n', i);
    if (eol < 0) return out;
    at = from = eol + 1;
  }
}
/** The decoded body of a part, as a string of bytes. */
function bytesOf(p) {
  if (p.cte === 'base64') return unb64(p.body);
  if (p.cte === 'quoted-printable') return p.body.replace(/=[ \t]*\r?\n/g, '').replace(/=([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
  return p.body;
}
function sizeOf(p) {
  if (p.cte !== 'base64') return bytesOf(p).length;
  const t = p.body.replace(/[^A-Za-z0-9+/=]/g, '');
  return Math.max(0, (t.length * 3 >> 2) - (t.endsWith('==') ? 2 : t.endsWith('=') ? 1 : 0));
}

/** { blocks, att }: the bodies to show, in order ({ html } | { text, flowed } | { msg }), and the other parts. */
function walk(p, depth) {
  const r = { blocks: [], att: [] };
  if (p.type.startsWith('multipart/') && p.ct.p.boundary && depth < MAX_DEPTH) {
    const kids = split(p.body, p.ct.p.boundary).map((s) => walk(part(s), depth + 1));
    r.att = kids.flatMap((k) => k.att);
    if (p.type === 'multipart/alternative') { // the richest version: the last that has HTML, else the last with anything
      const pick = [...kids].reverse().find((k) => k.blocks.some((b) => b.html != null)) || [...kids].reverse().find((k) => k.blocks.length);
      r.blocks = pick ? pick.blocks : [];
    } else r.blocks = kids.flatMap((k) => k.blocks);
  } else if (/^message\/(rfc822|global)$/.test(p.type) && depth < MAX_DEPTH) {
    r.blocks.push({ msg: message(bytesOf(p), depth + 1) });
  } else {
    const name = p.dp.p.filename || p.ct.p.name || '';
    if ((p.type === 'text/plain' || p.type === 'text/html') && !name && p.dp.v.toLowerCase() !== 'attachment') {
      const t = text(bytesOf(p), p.ct.p.charset);
      r.blocks.push(p.type === 'text/html' ? { html: t } : { text: t, flowed: /^flowed$/i.test(p.ct.p.format || '') });
    } else if (!p.type.startsWith('multipart/')) {
      r.att.push({ name, type: p.type, size: sizeOf(p), cid: (p.h['content-id']?.[0] || '').replace(/^\s*<|>\s*$/g, '').toLowerCase(), p });
    }
  }
  return r;
}
function message(s, depth) {
  const p = part(s.replace(/^From \S+[^\n]*\n/, '')); // an mbox "From " line
  return { h: p.h, ...walk(p, depth) };
}
/** Reads a message. Throws ZipError('notzip') for a file that has no mail headers. */
export function parseMail(bytes) {
  const m = message(bin(bytes), 0);
  if (!['from', 'to', 'subject', 'date', 'message-id', 'mime-version', 'received'].some((k) => m.h[k])) throw new ZipError('notzip');
  return m;
}

// ---------------------------------------------------------------- showing it
const IMAGE = /^image\/(png|jpe?g|gif|webp|bmp|svg\+xml)$/;
// What would be fetched. Each piece stops at the next < or >, so a page of unclosed tags takes no longer than any other.
const REMOTE = /<(?:img|image|video|audio|source)\b[^<>]*?\s(?:src|srcset|href|poster)\s*=["'\s]*(?:https?:)?\/\/|\sbackground\s*=["'\s]*(?:https?:)?\/\/|url\(["'\s]*(?:https?:)?\/\//gi;

const who = (list) => list.map((a) => `<span class="mail-who">${a.name ? `${esc(a.name)} <span class="mail-addr">&lt;${esc(a.addr)}&gt;</span>` : esc(a.addr)}</span>`).join(', ');
function when(s) {
  const d = new Date(s);
  return isNaN(d) ? esc(s) : esc(d.toLocaleString(undefined, { dateStyle: 'full', timeStyle: 'short' }));
}
/** Plain text as paragraphs; lines that start with ">" become quotes. */
function plain(t, flowed, link) {
  t = t.replace(/\r\n?/g, '\n').trimEnd();
  if (flowed) t = t.replace(/([^\n>-]) \n(?=[^\n>])/g, '$1 ');
  return t.split(/\n{2,}/).map((para) => {
    const lines = para.split('\n'), quoted = lines.every((l) => l[0] === '>');
    const body = (quoted ? lines.map((l) => l.replace(/^(?:> ?)+/, '')) : lines).map((l) => link(esc(l))).join('<br>');
    return quoted ? `<blockquote><p>${body}</p></blockquote>` : `<p>${body}</p>`;
  }).join('');
}

/** { html, remote } for a parsed message: `remote` counts the remote pictures left out. */
export function build(msg, { fmtSize = String, linkifyUrls = (x) => x, tame = (x) => x } = {}) {
  let remote = 0, room = MAX_CIDS;
  const one = (m, depth) => {
    const h = m.h, used = new Set();
    const cids = new Map(m.att.filter((a) => a.cid).map((a) => [a.cid, a]));
    const list = (k) => addrs(h[k]?.join(', ')); // cut at the commas first, then decoded: "Doe, John" may be one encoded name
    let o = `<section class="mail${depth ? ' mail-nested' : ''}">`;
    if (h.subject) o += `<p class="mail-subject">${esc(dec(h.subject[0]))}</p>`;
    o += '<dl class="mail-hdr">';
    for (const [label, key] of [['From', 'from'], ['To', 'to'], ['Cc', 'cc'], ['Bcc', 'bcc']]) { const l = list(key); if (l.length) o += `<dt>${label}</dt><dd>${who(l)}</dd>`; }
    if (h.date) o += `<dt>Date</dt><dd>${when(dec(h.date[0]))}</dd>`;
    o += '</dl>';
    let body = '', n = 0;
    for (const b of m.blocks) {
      if (b.msg) body += one(b.msg, depth + 1);
      else if (b.html != null) {
        n += (b.html.match(REMOTE) || []).length;
        body += `<div class="mail-body">${tame(b.html.replace(/\bsrc\s*=\s*(["']?)cid:([^"'\s>]+)\1/gi, (all, _, id) => {
          let k = id.toLowerCase();
          try { k = decodeURIComponent(k); } catch { /* as written */ }
          const a = cids.get(k);
          if (!a || !IMAGE.test(a.type) || a.size > MAX_CID || a.size > room) return all;
          used.add(a); room -= a.size;
          return `src="data:${a.type};base64,${a.p.cte === 'base64' ? a.p.body.replace(/[^A-Za-z0-9+/=]/g, '') : btoa(bytesOf(a.p))}"`;
        }), true)}</div>`;
      } else body += `<div class="mail-body">${plain(b.text, b.flowed, linkifyUrls)}</div>`;
    }
    remote += n;
    if (n) o += `<div class="mail-note">${n.toLocaleString()} remote picture${n === 1 ? ' was' : 's were'} not loaded, so the sender can't tell that you opened this message.</div>`;
    o += body;
    const att = m.att.filter((a) => !used.has(a));
    if (att.length) {
      // not a list: office.js gives a list item the direction of its text, and a Hebrew file name would turn its row around
      o += `<div class="mail-att"><div class="mail-label">Attachments (${att.length.toLocaleString()})</div>${att.slice(0, MAX_LISTED).map((a) =>
        `<div class="mail-att-row"><bdi class="mail-att-name">${esc(a.name || 'Unnamed')}</bdi><span class="mail-att-meta">${esc(a.type)} · ${esc(fmtSize(a.size))}</span></div>`).join('')}`;
      if (att.length > MAX_LISTED) o += `<div class="mail-att-meta">and ${(att.length - MAX_LISTED).toLocaleString()} more</div>`;
      o += '</div>';
    }
    return o + '</section>';
  };
  const html = one(msg, 0);
  return { html, remote };
}

/** The message as unsanitized HTML, and the note for the toolbar. */
export async function convert(bytes, ctx) {
  const { html, remote } = build(parseMail(bytes), ctx);
  return { html, note: remote ? `${remote.toLocaleString()} remote picture${remote === 1 ? '' : 's'} not loaded` : '' };
}
