// TOML in the graph view: the same tree of values as jsontree.js. A small parser of our own, because
// the libraries give back plain objects: without the line of each value, numbers as written, or dates
// apart from text. It reads TOML 1.0, and from 1.1 line breaks in { … }, \e and \xHH, times without seconds.
import { LIMITS, lineFinder, finish } from './jsontree.js';

const BARE = /[\p{L}\p{N}_-]+/uy;
const DATE = /(?:\d{4}-\d\d-\d\d(?:[Tt ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:[Zz]|[+-]\d\d:\d\d)?)?|\d\d:\d\d(?::\d\d(?:\.\d+)?)?)(?=[\s,\]}#]|$)/y;
const WORD = /[^\s,\]}#]+/y;
const NUM = /^(?:[+-]?(?:0|[1-9](?:_?\d)*)(?:\.\d(?:_?\d)*)?(?:[eE][+-]?\d(?:_?\d)*)?|0x[\da-fA-F](?:_?[\da-fA-F])*|0o[0-7](?:_?[0-7])*|0b[01](?:_?[01])*|[+-]?(?:inf|nan))$/;
const ESC = { b: '\b', t: '\t', n: '\n', f: '\f', r: '\r', e: '\x1b', '"': '"', '\\': '\\' };
const HEXES = { x: 2, u: 4, U: 8 };

export function parseToml(s, { maxValues = LIMITS.values, maxDepth = LIMITS.depth } = {}) {
  const lineAt = lineFinder(s);
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0, count = 0;
  const fail = (what, at = i) => { const line = lineAt(Math.min(at, s.length)); throw Object.assign(new Error(`${what} on line ${line}`), { line }); };
  const take = (re) => { re.lastIndex = i; const m = re.exec(s); if (m) i += m[0].length; return m && m[0]; };
  const found = () => (i >= s.length ? 'the end of the file' : /[\r\n]/.test(s[i]) ? 'the end of the line' : `"${String.fromCodePoint(s.codePointAt(i))}"`);

  // about each object and list: its entries by name, how it came to be, and how deep it is
  const info = new Map();
  function make(kind, key, parent, at, how = '') {
    const depth = parent ? info.get(parent).depth + 1 : 0;
    if (depth > maxDepth) throw Object.assign(new Error(`Nested more than ${maxDepth} levels deep`), { tooBig: true });
    if (++count > maxValues) throw Object.assign(new Error(`More than ${maxValues.toLocaleString('en')} values`), { tooBig: true });
    const n = { id: 0, kind, key, idx: parent ? parent.kids.length : 0, type: '', text: '', line: lineAt(at), kids: kind === 'scalar' ? null : [], parent };
    if (n.kids) info.set(n, { names: new Map(), how, depth });
    if (parent) { parent.kids.push(n); if (parent.kind === 'object') info.get(parent).names.set(key, n); }
    return n;
  }

  // ---------------------------------------------------------- blanks
  const ws = () => { while (s[i] === ' ' || s[i] === '\t') i++; };
  const comment = () => { if (s[i] === '#') { const j = s.indexOf('\n', i); i = j < 0 ? s.length : j; } };
  const blank = () => { for (;;) { ws(); comment(); if (s[i] === '\n') i++; else if (s[i] === '\r' && s[i + 1] === '\n') i += 2; else return; } };
  const endOfLine = () => { ws(); comment(); if (i < s.length && s[i] !== '\n' && !(s[i] === '\r' && s[i + 1] === '\n')) fail(`Expected the end of the line, found ${found()}`); };

  // ---------------------------------------------------------- strings
  function string(multi) {
    const q = s[i], from = i, long = multi && s.startsWith(q.repeat(3), i);
    i += long ? 3 : 1;
    if (long) { if (s[i] === '\r' && s[i + 1] === '\n') i += 2; else if (s[i] === '\n') i++; }
    let out = '';
    for (;;) {
      if (i >= s.length || (!long && (s[i] === '\n' || s[i] === '\r'))) fail('Unterminated string', from);
      const c = s[i];
      if (c === q) {
        if (!long) { i++; return out; }
        if (s.startsWith(q.repeat(3), i)) { let n = 3; while (n < 5 && s[i + n] === q) n++; i += n; return out + q.repeat(n - 3); } // up to two quotes may touch the end
        out += c; i++;
      } else if (c === '\\' && q === '"') {
        const x = s[i + 1];
        if (HEXES[x]) {
          const hex = s.slice(i + 2, i + 2 + HEXES[x]), code = parseInt(hex, 16);
          if (hex.length < HEXES[x] || !/^[\da-fA-F]+$/.test(hex) || code > 0x10ffff) fail(`Unknown escape "\\${x}${hex.trim()}"`);
          out += String.fromCodePoint(code); i += 2 + hex.length;
        } else if (ESC[x] !== undefined) { out += ESC[x]; i += 2; } else if (long && /^\\[ \t]*\r?\n/.test(s.slice(i, i + 200))) { i++; while (i < s.length && /\s/.test(s[i])) i++; } else fail(`Unknown escape "\\${x ?? ''}"`);
      } else if (c === '\r' && s[i + 1] === '\n') { out += '\n'; i += 2; } else {
        let j = i + 1;
        while (j < s.length && s[j] !== q && s[j] !== '\\' && s[j] !== '\n' && s[j] !== '\r') j++;
        out += s.slice(i, j); i = j;
      }
    }
  }

  // ---------------------------------------------------------- keys and values
  /** A key, in its parts: a."b c".d */
  function keys() {
    const parts = [];
    for (;;) {
      ws();
      const at = i, name = s[i] === '"' || s[i] === "'" ? string(false) : take(BARE);
      if (name == null) fail(`Expected a key, found ${found()}`);
      parts.push({ name, at });
      ws();
      if (s[i] !== '.') return parts;
      i++;
    }
  }
  const dotted = (parts) => parts.map((p) => p.name).join('.');
  /** key = value, into the table `t` */
  function entry(t) {
    const parts = keys(), last = parts.pop();
    if (s[i] !== '=') fail(`Expected "=" after ${last.name}, found ${found()}`);
    i++; ws();
    for (const p of parts) {
      const had = info.get(t).names.get(p.name);
      if (had && info.get(had)?.how !== 'dotted') fail(`${p.name} is defined twice`, p.at);
      t = had || make('object', p.name, t, p.at, 'dotted');
    }
    if (info.get(t).names.has(last.name)) fail(`${dotted([...parts, last])} is defined twice`, last.at);
    value(last.name, t, last.at);
  }
  function value(key, parent, at) {
    const c = s[i];
    if (c === '[') {
      const n = make('array', key, parent, at);
      for (i++, blank(); s[i] !== ']'; blank()) {
        value(n.kids.length, n, i);
        blank();
        if (s[i] === ',') i++; else if (s[i] !== ']') fail(`Expected "," or "]", found ${found()}`);
      }
      i++;
      return;
    }
    if (c === '{') {
      const n = make('object', key, parent, at);
      for (i++, blank(); s[i] !== '}'; blank()) {
        entry(n);
        blank();
        if (s[i] === ',') i++; else if (s[i] !== '}') fail(`Expected "," or "}", found ${found()}`);
      }
      i++;
      return;
    }
    const from = i;
    let type, text;
    if (c === '"' || c === "'") { type = 'string'; text = string(true); } else if ((text = take(DATE))) type = 'date';
    else {
      text = take(WORD);
      if (!text) fail(`Expected a value, found ${found()}`);
      type = text === 'true' || text === 'false' ? 'boolean' : NUM.test(text) ? 'number' : fail(`${text.length > 40 ? `${text.slice(0, 39)}…` : text} is not a value (text needs quotes)`, from);
    }
    const n = make('scalar', key, parent, at);
    n.type = type; n.text = text;
  }
  /** [a.b] and [[a.b]]: the table the lines below it go into */
  function header(root) {
    const list = s[i + 1] === '[', from = i;
    i += list ? 2 : 1;
    const parts = keys(), last = parts.pop(), name = dotted([...parts, last]);
    if (!s.startsWith(list ? ']]' : ']', i)) fail(`Expected "${list ? ']]' : ']'}", found ${found()}`);
    i += list ? 2 : 1;
    let t = root;
    for (const p of parts) {
      const had = info.get(t).names.get(p.name), how = info.get(had)?.how;
      if (had && !how) fail(`${p.name} already has a value`, p.at);
      t = !had ? make('object', p.name, t, from, 'implied') : how === 'list' ? had.kids[had.kids.length - 1] : had;
    }
    const had = info.get(t).names.get(last.name), how = info.get(had)?.how;
    if (list) {
      if (had && how !== 'list') fail(`${name} is defined twice`, from);
      const l = had || make('array', last.name, t, from, 'list');
      return make('object', l.kids.length, l, from, 'table');
    }
    if (had && how !== 'implied') fail(`${name} is defined twice`, from);
    if (had) { info.get(had).how = 'table'; had.line = lineAt(from); }
    return had || make('object', last.name, t, from, 'table');
  }

  try {
    const root = make('object', null, null, 0, 'table');
    let table = root;
    for (blank(); i < s.length; blank()) {
      if (s[i] === '[') table = header(root); else entry(table);
      endOfLine();
    }
    return root.kids.length ? finish(root) : { error: 'The file is empty.' };
  } catch (e) {
    return { error: String(e?.message || e).split('\n')[0], line: e.line, tooBig: !!e.tooBig };
  }
}
