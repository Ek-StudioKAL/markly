// YAML in the graph view: the same tree of values as jsontree.js, built from the events of js-yaml's
// parser, so key order, duplicate keys, numbers as written and the line of each value survive.
// - Several documents in one file (`---`) are a list; a Kubernetes one is called by its kind and name.
// - An alias (`*base`, also after `<<:`) isn't expanded: it is a value that points to its anchor
//   (`target`), as in the file. An alias of a plain value shows that value.
// - A tag of the file's own (`!Ref`, `!Sub`) stays in front of its value.
import { parseEvents, getScalarValue, EVENT_ID as E, SCALAR_STYLE } from 'js-yaml';
import { LIMITS, lineFinder, finish } from './jsontree.js';

// what a plain word means in YAML 1.2 (so yes, no, on and off are words)
const NULL = /^(?:~|null|Null|NULL)?$/, BOOL = /^(?:true|True|TRUE|false|False|FALSE)$/;
const NUM = /^(?:[-+]?(?:\.\d+|\d+(?:\.\d*)?)(?:[eE][-+]?\d+)?|0o[0-7]+|0x[\da-fA-F]+|[-+]?\.(?:inf|Inf|INF)|\.(?:nan|NaN|NAN))$/;
function typed(text) {
  if (NULL.test(text)) return ['null', 'null'];
  if (BOOL.test(text)) return ['boolean', text.toLowerCase()];
  return [NUM.test(text) ? 'number' : 'string', text];
}
const ownTag = (tag) => (tag && tag !== '!' && !tag.startsWith('!!') && !tag.startsWith('!<tag:yaml.org') ? tag : '');
/** A key that is itself a list or an object, as text: [a, b]. */
function keyOf(n) {
  if (n.kind === 'scalar') return n.type === 'null' && !n.written ? '' : n.text;
  const s = n.kids.slice(0, 20).map((k) => (n.kind === 'object' ? `${k.key}: ` : '') + keyOf(k)).join(', ');
  return n.kind === 'object' ? `{${s}}` : `[${s}]`;
}
const textIn = (n, key) => n?.kids?.find((k) => k.key === key && k.type === 'string')?.text;

export function parseYaml(src, { maxValues = LIMITS.values, maxDepth = LIMITS.depth } = {}) {
  try {
    const lineAt = lineFinder(src), anchors = new Map(), docs = [], stack = [];
    let line = 1, count = 0;
    const cut = (a, b) => (a < 0 ? '' : src.slice(a, b));
    const make = (kind, at) => {
      if (++count > maxValues) throw Object.assign(new Error(`More than ${maxValues.toLocaleString('en')} values`), { tooBig: true });
      if (at >= 0) line = lineAt(at); // an empty value has no place: it is where the one before it is
      return { id: 0, kind, key: null, idx: 0, type: '', text: '', line, kids: kind === 'scalar' ? null : [], parent: null };
    };
    const add = (n) => {
      const top = stack[stack.length - 1];
      if (!top) { docs.push(n); return; }
      const p = top.n;
      if (p.kind === 'object') {
        if (!top.key) { top.key = n; return; }
        n.key = keyOf(top.key); n.line = top.key.line; // an entry is "at" its key
        top.key = null;
      } else n.key = p.kids.length;
      n.idx = p.kids.length; n.parent = p; p.kids.push(n);
    };
    for (const e of parseEvents(src, { maxDepth })) {
      if (e.type === E.DOCUMENT) { anchors.clear(); stack.length = 0; continue; }
      if (e.type === E.POP) { stack.pop(); continue; }
      if (e.type === E.ALIAS) {
        const name = cut(e.anchorStart, e.anchorEnd), to = anchors.get(name), n = make('scalar', e.anchorStart);
        if (to?.kind === 'scalar') { n.type = to.type; n.text = to.text; } else { n.type = 'alias'; n.text = `*${name}`; if (to) n.target = to; }
        add(n);
        continue;
      }
      const tag = cut(e.tagStart, e.tagEnd);
      let n;
      if (e.type === E.SCALAR) {
        n = make('scalar', e.valueStart);
        const text = getScalarValue(src, e), own = ownTag(tag);
        const plain = e.style === SCALAR_STYLE.PLAIN;
        n.written = text !== '' || !plain;
        [n.type, n.text] = own ? ['string', `${own} ${text}`.trimEnd()] : (tag ? /^!!(?:null|bool|int|float)$/.test(tag) : plain) ? typed(text) : ['string', text];
        add(n);
      } else {
        n = make(e.type === E.MAPPING ? 'object' : 'array', e.start);
        if (ownTag(tag)) n.tag = tag;
        add(n);
        stack.push({ n, key: null });
      }
      if (e.anchorStart >= 0) anchors.set(cut(e.anchorStart, e.anchorEnd), n);
    }
    const full = docs.filter((n) => n.type !== 'null' || n.written); // `---` with nothing after it
    if (!full.length) return { error: 'The file is empty.' };
    if (full.length === 1) return finish(full[0]);
    const root = { id: 0, kind: 'array', key: null, idx: 0, type: '', text: '', line: full[0].line, kids: full, parent: null };
    full.forEach((n, i) => {
      n.key = n.idx = i; n.parent = root;
      const kind = textIn(n, 'kind'), name = textIn(n.kids?.find((k) => k.key === 'metadata'), 'name');
      if (kind && name) n.name = `${kind} ${name}`;
    });
    return finish(root);
  } catch (e) {
    const why = String(e?.reason || e?.message || e).split('\n')[0], at = e?.mark ? e.mark.line + 1 : undefined;
    return { error: why[0].toUpperCase() + why.slice(1) + (at ? ` on line ${at}` : ''), line: at, tooBig: !!e?.tooBig || /maxDepth/.test(why) };
  }
}
