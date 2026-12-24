// The value tree behind the graph view: JSON, JSONC and JSON5 text in, a tree of values out. It is
// built from the tolerant tokenizer in format.js, not JSON.parse, so key order, duplicate keys, big
// numbers and the line of each value survive. The nodes know nothing of JSON: yamltree.js and
// tomltree.js fill in the same shape.
//   { id, kind: 'object' | 'array' | 'scalar', key, idx, type, text, line, kids, parent }
// `key` is the member name (a string) or the index in an array (a number), null for the root; `type`
// and `text` are for scalars (text is the decoded string, or the number as written).
import { tokenizeJson, checkStrictJson } from './format.js';

export const LIMITS = { values: 300000, depth: 400 };

/** The line (from 1) of a place in `src`, for a parser that knows offsets only. */
export function lineFinder(src) {
  const starts = [0];
  for (let i = src.indexOf('\n'); i >= 0; i = src.indexOf('\n', i + 1)) starts.push(i + 1);
  return (at) => {
    let lo = 0, hi = starts.length;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (starts[mid] <= at) lo = mid; else hi = mid; }
    return lo + 1;
  };
}
/** Numbers the values of a finished tree in the order they are shown, and counts them. */
export function finish(root) {
  let id = 0, boxes = 0;
  const walk = (n) => { n.id = id++; if (n.kids?.length) boxes++; n.kids?.forEach(walk); };
  walk(root);
  return { root, values: id, boxes: root.kind === 'scalar' ? 1 : boxes };
}

const ESC = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', 0: '\0' };
function decode(raw) {
  if (raw[0] === '"') { try { return JSON.parse(raw); } catch { /* JSON5 escapes: below */ } }
  return raw.slice(1, -1).replace(/\\(u[\da-fA-F]{4}|x[\da-fA-F]{2}|\r?\n|[\s\S])/g, (m, c) =>
    (c[0] === 'u' || (c[0] === 'x' && c.length === 3)) ? String.fromCharCode(parseInt(c.slice(1), 16)) : c[0] === '\n' || c[0] === '\r' ? '' : ESC[c] ?? c);
}
const NUMBER = /^[+-]?(?:\d|\.\d|Infinity$|NaN$)/;

/**
 * Parses `src`. Resolves to { root, values, boxes } or { error, line?, tooBig? }.
 * `values` counts every value; `boxes` the ones the graph draws as a box of their own (objects
 * and arrays that aren't empty, and a root that is a plain value).
 */
export function parseTree(src, { strict = false, maxValues = LIMITS.values, maxDepth = LIMITS.depth } = {}) {
  try {
    if (strict) checkStrictJson(src);
    const toks = tokenizeJson(src).filter((t) => t.t !== 'c');
    if (!toks.length) return { error: 'The file is empty.' };
    let pos = 0, id = 0, boxes = 0;
    const bad = (t, what) => { throw Object.assign(new Error(t ? `${what ?? `Unexpected "${t.v ?? t.t}"`} on line ${t.line}` : 'Unexpected end of file'), { line: t?.line }); };
    function value(key, idx, parent, depth) {
      if (depth > maxDepth) throw Object.assign(new Error(`Nested more than ${maxDepth} levels deep`), { tooBig: true });
      if (id >= maxValues) throw Object.assign(new Error(`More than ${maxValues.toLocaleString('en')} values`), { tooBig: true });
      const tk = toks[pos++];
      if (!tk) bad(null);
      const n = { id: id++, kind: 'scalar', key, idx, type: '', text: '', line: tk.line, kids: null, parent };
      if (tk.t === 'v') {
        const r = tk.v;
        if (r[0] === '"' || r[0] === "'") { n.type = 'string'; n.text = decode(r); }
        else if (r === 'true' || r === 'false') { n.type = 'boolean'; n.text = r; }
        else if (r === 'null') { n.type = 'null'; n.text = r; }
        else if (NUMBER.test(r)) { n.type = 'number'; n.text = r; }
        else bad(tk);
        return n;
      }
      if (tk.t !== '{' && tk.t !== '[') bad(tk);
      const obj = tk.t === '{', close = obj ? '}' : ']';
      n.kind = obj ? 'object' : 'array'; n.kids = [];
      for (;;) {
        if (toks[pos]?.t === close) { pos++; break; }
        let k = n.kids.length, kline = 0;
        if (obj) {
          const kt = toks[pos++];
          if (!kt || kt.t !== 'v') bad(kt, 'Expected a key');
          if (toks[pos++]?.t !== ':') bad(toks[pos - 1] ?? kt, `Expected ":" after ${kt.v}`);
          k = kt.v[0] === '"' || kt.v[0] === "'" ? decode(kt.v) : kt.v;
          kline = kt.line;
        }
        const kid = value(k, n.kids.length, n, depth + 1);
        if (kline) kid.line = kline; // an entry is "at" its key
        n.kids.push(kid);
        const nx = toks[pos];
        if (nx?.t === ',') { pos++; continue; }
        if (nx?.t === close) continue;
        bad(nx, `Expected "," or "${close}"`);
      }
      if (n.kids.length) boxes++;
      return n;
    }
    const root = value(null, 0, null, 0);
    if (pos < toks.length) bad(toks[pos], `Unexpected content after the end`);
    if (root.kind === 'scalar') boxes = 1;
    return { root, values: id, boxes };
  } catch (e) {
    return { error: String(e?.message || e).split('\n')[0], line: e.line, tooBig: !!e.tooBig };
  }
}

const IDENT = /^[A-Za-z_$][\w$]*$/;
/** The path of `n` from the root, like list[1].tags (`$` for the root itself). */
export function pathOf(n) {
  const parts = [];
  for (; n.parent; n = n.parent) parts.push(n.parent.kind === 'array' ? `[${n.key}]` : IDENT.test(n.key) ? `.${n.key}` : `[${JSON.stringify(n.key)}]`);
  const s = parts.reverse().join('');
  return s ? (s[0] === '.' ? s.slice(1) : s) : '$';
}
/** Where `n` is in the tree as a list of positions; `nodeAt` follows it in another tree of the same shape. */
export function indexPath(n) { const p = []; for (; n.parent; n = n.parent) p.push(n.idx); return p.reverse(); }
export function nodeAt(root, p) { let n = root; for (const i of p) { n = n?.kids?.[i]; } return n || null; }
/** `n` as a one-line summary: the value, or the size of an object or array. */
export function summary(n) {
  if (n.kind === 'scalar') return n.type === 'string' ? JSON.stringify(n.text) : n.text;
  return n.kind === 'object' ? `{${n.kids.length}}` : `[${n.kids.length}]`;
}
