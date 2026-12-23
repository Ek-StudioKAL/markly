import test from 'node:test';
import assert from 'node:assert/strict';
import { parseTree, pathOf, indexPath, nodeAt, summary } from '../../src/jsontree.js';
import { layout, initialState, collapseAll, search, edgePath, cells, valueText, itemName, inRow, GEO, AUTO_FOLD } from '../../src/graph.js';

const tree = (s, o) => { const r = parseTree(s, o); assert.ok(!r.error, r.error); return r; };
const keys = (n) => n.kids.map((k) => k.key);

// ---------------------------------------------------------------- the tree
test('keeps the order of keys, also those that look like numbers', () => {
  const { root } = tree('{"b":1,"2":2,"a":3,"1":4}');
  assert.deepEqual(keys(root), ['b', '2', 'a', '1']); // JSON.parse would put "1" and "2" first
});

test('keeps duplicate keys', () => {
  const { root } = tree('{"a":1,"a":2,"a":{"x":3}}');
  assert.equal(root.kids.length, 3);
  assert.deepEqual(root.kids.map((k) => k.text || k.kind), ['1', '2', 'object']);
});

test('keeps numbers as written, big ones too', () => {
  const { root } = tree('[12345678901234567890, 1.10, -0, 1e400, 0x1F, .5, +1, Infinity, NaN]');
  assert.deepEqual(root.kids.map((k) => k.text), ['12345678901234567890', '1.10', '-0', '1e400', '0x1F', '.5', '+1', 'Infinity', 'NaN']);
  assert.ok(root.kids.every((k) => k.type === 'number'));
});

test('types of values and decoded strings', () => {
  const { root } = tree('{"s":"a\\u05d0\\n\\"q\\"","t":true,"f":false,"n":null,"e":{},"l":[]}');
  const [s, t, f, n, e, l] = root.kids;
  assert.equal(s.type, 'string'); assert.equal(s.text, 'aא\n"q"');
  assert.deepEqual([t.type, f.type, n.type], ['boolean', 'boolean', 'null']);
  assert.deepEqual([e.kind, e.kids.length, l.kind, l.kids.length], ['object', 0, 'array', 0]);
  assert.equal(summary(e), '{0}'); assert.equal(summary(s), '"a\u05d0\\n\\"q\\""');
});

test('comments, single quotes, bare keys and trailing commas (JSONC, JSON5)', () => {
  const { root } = tree(`// head
  {
    /* c */ unquoted: 'single', // tail
    "list": [1, 2, /* x */ 3,],
  }`);
  assert.deepEqual(keys(root), ['unquoted', 'list']);
  assert.equal(root.kids[0].text, 'single');
  assert.equal(root.kids[1].kids.length, 3);
});

test('lines: an entry is at its key, an item at its value', () => {
  const { root } = tree('{\n  "a": 1,\n  "b":\n    {\n      "c": [\n        10,\n        20\n      ]\n    }\n}');
  const b = root.kids[1], c = b.kids[0];
  assert.equal(root.line, 1);
  assert.equal(root.kids[0].line, 2);
  assert.equal(b.line, 3);
  assert.equal(c.line, 5);
  assert.deepEqual(c.kids.map((k) => k.line), [6, 7]);
});

test('counts values and boxes (empty containers are rows, not boxes)', () => {
  const r = tree('{"a":{"b":[1,2,{"c":1}]},"e":{},"f":[]}');
  assert.equal(r.values, 9);
  assert.equal(r.boxes, 4); // root, a, the array and the object in it
  assert.equal(tree('42').boxes, 1);
});

test('a root that is a plain value, and BOM', () => {
  const r = tree('\ufeff"hi"');
  assert.equal(r.root.kind, 'scalar'); assert.equal(r.root.text, 'hi');
});

test('errors say what and where', () => {
  for (const [src, re] of [
    ['', /empty/],
    ['{"a":}', /on line 1/],
    ['{"a" 1}', /Expected ":".* line 1/],
    ['[1 2]', /Expected "," or "\]" on line 1/],
    ['{"a":1}}', /after the end on line 1/],
    ['{\n"a": [1,\n2', /end of file/],
    ['{"a": "x\ny"}', /Unterminated string on line 1/],
    ['{a b}', /line 1/],
    ['[foo]', /Unexpected "foo" on line 1/],
  ]) {
    const r = parseTree(src);
    assert.ok(r.error, src);
    assert.match(r.error, re, src);
  }
  assert.equal(parseTree('{\n\n  "a": nope\n}').line, 3);
});

test('strict JSON refuses what JSONC allows', () => {
  assert.ok(parseTree('{"a":1,}', { strict: true }).error);
  assert.ok(!parseTree('{"a":1,}').error);
  assert.ok(parseTree('{"a":1} // c', { strict: true }).error);
});

test('limits: too many values, too deep', () => {
  const big = parseTree('[' + '1,'.repeat(50) + '1]', { maxValues: 10 });
  assert.ok(big.tooBig); assert.match(big.error, /More than 10 values/);
  const deep = parseTree('['.repeat(30) + ']'.repeat(30), { maxDepth: 20 });
  assert.ok(deep.tooBig); assert.match(deep.error, /20 levels/);
  assert.ok(!parseTree('['.repeat(300) + ']'.repeat(300)).error);
});

test('paths', () => {
  const { root } = tree('{"list":[{"x":1},{"tags":["a"],"my key":1,"ש":2,"1a":3}],"$ok":0}');
  const l = root.kids[0], second = l.kids[1];
  assert.equal(pathOf(root), '$');
  assert.equal(pathOf(l), 'list');
  assert.equal(pathOf(second), 'list[1]');
  assert.equal(pathOf(second.kids[0]), 'list[1].tags');
  assert.equal(pathOf(second.kids[0].kids[0]), 'list[1].tags[0]');
  assert.equal(pathOf(second.kids[1]), 'list[1]["my key"]');
  assert.equal(pathOf(second.kids[2]), 'list[1]["ש"]');
  assert.equal(pathOf(second.kids[3]), 'list[1]["1a"]');
  assert.equal(pathOf(root.kids[1]), '$ok');
  assert.equal(pathOf(tree('[[1]]').root.kids[0].kids[0]), '[0][0]');
});

test('the same value is found in another tree of the same shape', () => {
  const a = tree('{"a":[1,{"b":2}]}').root, b = tree('{\n  "a": [\n    1,\n    {\n      "b": 2\n    }\n  ]\n}\n').root;
  const n = a.kids[0].kids[1].kids[0];
  assert.equal(nodeAt(b, indexPath(n)).line, 5);
  assert.equal(nodeAt(b, [9, 9]), null);
});

// ---------------------------------------------------------------- the layout
const overlaps = (a, b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
function assertNoOverlap(boxes) {
  const sorted = [...boxes].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length; i++) for (let j = i + 1; j < sorted.length && sorted[j].x < sorted[i].x + sorted[i].w; j++) assert.ok(!overlaps(sorted[i], sorted[j]), `boxes ${sorted[i].id} and ${sorted[j].id} overlap`);
}
function gen(seed, depth) { // a repeatable random document
  let s = seed; const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const val = (d) => {
    const r = rnd();
    if (d > depth || r < 0.35) return r < 0.1 ? null : r < 0.2 ? 'text ' + Math.floor(rnd() * 99) : Math.floor(rnd() * 1e6);
    const n = 1 + Math.floor(rnd() * 6);
    if (r < 0.65) return Array.from({ length: n }, () => val(d + 1));
    return Object.fromEntries(Array.from({ length: n }, (_, i) => ['key' + i + 'x'.repeat(Math.floor(rnd() * 30)), val(d + 1)]));
  };
  return JSON.stringify(val(0) ?? {});
}

test('boxes do not overlap, and a child is right of its parent, in row order', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const { root } = tree(gen(seed, 6));
    const { boxes, byId } = layout(root, {});
    assertNoOverlap(boxes);
    for (const b of boxes) {
      if (!b.parent) continue;
      assert.ok(b.x >= b.parent.x + b.parent.w + GEO.GAPX - 1e-9);
      const sibs = b.parent.kids, i = sibs.indexOf(b);
      if (i > 0) assert.ok(b.y > sibs[i - 1].y, 'children keep the order of the rows');
      assert.equal(byId.get(b.id), b);
      assert.match(edgePath(b), /^M[\d.]+ [\d.]+C/);
    }
  }
});

test('a parent sits in the middle of its children', () => {
  const { root } = tree('{"a":{"x":[1,2]},"b":{"y":[1,2]},"c":{"z":[1]}}');
  const { boxes } = layout(root, {});
  const r = boxes[0], kids = r.kids;
  assert.equal(kids.length, 3);
  const mid = (kids[0].y + kids[2].y + kids[2].h) / 2;
  assert.ok(Math.abs(r.y + r.h / 2 - mid) <= 40);
});

test('collapsing a box leaves its row and takes its subtree away', () => {
  const { root } = tree('{"a":{"b":{"c":{"d":1}}},"z":1}');
  const all = layout(root, {});
  assert.equal(all.boxes.length, 4);
  const a = root.kids[0];
  const some = layout(root, { collapsed: new Set([a.id]) });
  assert.equal(some.boxes.length, 1);
  assert.equal(some.boxes[0].rows.length, 2);
  assert.equal(some.boxes[0].rowBox[0], null);
  assert.ok(some.height < all.height || some.width < all.width);
  assert.equal(layout(root, { collapsed: collapseAll(root) }).boxes.length, 1); // only the first box is left
});

test('collapseAll keeps the first level of boxes', () => {
  const { root } = tree('{"a":{"b":{"c":1}},"d":{"e":[1]}}');
  const l = layout(root, { collapsed: collapseAll(root) });
  assert.equal(l.boxes.length, 1);
  assert.equal(l.boxes[0].rowBox.filter(Boolean).length, 0);
});

test('long arrays are paged: 50 rows and a "more" line', () => {
  const { root } = tree('[' + Array.from({ length: 170 }, (_, i) => i).join(',') + ']');
  const l = layout(root, {});
  const b = l.boxes[0];
  assert.equal(b.rows.length, GEO.PAGE); assert.equal(b.more, 120);
  assert.equal(b.h, GEO.HEAD + (GEO.PAGE + 1) * GEO.ROW + 8);
  const more = layout(root, { shown: new Map([[root.id, 100]]) }).boxes[0];
  assert.equal(more.rows.length, 100); assert.equal(more.more, 70);
  assert.equal(layout(root, { shown: new Map([[root.id, 500]]) }).boxes[0].more, 0);
});

test('rows past the first page leave no boxes in the layout', () => {
  const { root } = tree('[' + Array.from({ length: 60 }, () => '{"k":{"a":1}}').join(',') + ']');
  const l = layout(root, {});
  assert.equal(l.boxes.length, 1 + 50 * 2);
  assert.equal(layout(root, { shown: new Map([[root.id, 100]]) }).boxes.length, 1 + 60 * 2);
});

test('opens folded below the third level only when there are many boxes', () => {
  const small = tree('{"a":{"b":{"c":{"d":{"e":1}}}}}');
  assert.equal(initialState(small).collapsed.size, 0);
  const many = '{"a":{"b":{"c":{"d":{"e":1}}}},"list":[' + Array.from({ length: AUTO_FOLD }, () => '{"x":{"y":1}}').join(',') + ']}';
  const m = tree(many), st = initialState(m);
  assert.ok(m.boxes > AUTO_FOLD && st.collapsed.size > 0);
  const l = layout(m.root, st);
  assert.ok(l.boxes.every((b) => b.depth <= 2), 'boxes below the third level start folded (their rows show)');
  assert.ok(l.boxes.some((b) => b.depth === 2));
  assertNoOverlap(l.boxes);
});

test('layout of a large tree is quick and keeps its order', () => {
  const doc = '[' + Array.from({ length: 4000 }, (_, i) => `{"id":${i},"name":"n${i}","tags":["a","b"],"geo":{"lat":1.5,"lng":2}}`).join(',') + ']';
  const m = tree(doc);
  assert.ok(m.boxes > 8000);
  const t = performance.now();
  const l = layout(m.root, { collapsed: new Set(), shown: new Map([[m.root.id, 1e9]]) });
  assert.ok(performance.now() - t < 500, 'a layout of 12,000 boxes takes under half a second');
  assertNoOverlap(l.boxes);
});

test('a plain value as the root is one box with one row', () => {
  const l = layout(tree('"hello"').root, {});
  assert.equal(l.boxes.length, 1); assert.equal(l.boxes[0].rows.length, 1);
});

// ---------------------------------------------------------------- text and search
test('widths: wide characters take two cells', () => {
  assert.equal(cells('abc'), 3); assert.equal(cells('שלום'), 4); assert.equal(cells('日本'), 4); assert.equal(cells('x'.repeat(500)), 120);
});
test('texts of rows', () => {
  const { root } = tree('{"s":"line\\nbreak","l":["a","b"],"o":{"x":1},"n":1.50,"t":true,"e":[]}');
  assert.deepEqual(root.kids.map(valueText), ['line ↵ break', '[2]', '{1}', '1.50', 'true', '[]']);
  assert.equal(valueText(tree('"' + 'x'.repeat(500) + '"').root).length, 200);
});
test('quotes only where a text could be taken for something else', () => {
  const shown = (s) => valueText(tree(JSON.stringify(s)).root);
  for (const s of ['42', '-1.5', '1e3', 'true', 'null', '', ' x']) assert.equal(shown(s), `"${s}"`);
  for (const s of ['3.2.0', '6-9', '2026-12-02', 'card', 'שלום']) assert.equal(shown(s), s);
});
test('short lists of plain values stay in their row; others have a box', () => {
  const { root } = tree(JSON.stringify({ a: ['x', 'y'], b: [1, 2, 3], c: [], d: Array.from({ length: 13 }, (_, i) => i), e: ['x'.repeat(60)], f: [{ g: 1 }] }));
  assert.deepEqual(root.kids.filter(inRow).map((n) => n.key), ['a', 'b']);
  assert.equal(inRow(tree('[1,2]').root), false, 'the first box is always a box');
  assert.deepEqual(layout(root, {}).boxes.slice(1).map((b) => b.n.key), ['d', 'e', 'f', 0]);
});
test('the items of a list are called by their name, title or first short text', () => {
  const names = (s) => tree(s).root.kids.map(itemName);
  assert.deepEqual(names('[{"sku":"A1","title":"Board"},{"zone":"Israel","price":3},{"url":"https://a.b","c":"#fff","n":"7"},{"x":1},5]'), ['Board', 'Israel', '', '', '']);
  assert.equal(itemName(tree('{"a":{"name":"x"}}').root.kids[0]), '', 'a member has its key');
});
test('each branch of the first box has a colour, and its boxes share it', () => {
  const { root } = tree('{"a":{"x":{"y":1}},"n":1,"b":{"z":{"q":1}}}');
  assert.deepEqual(layout(root, {}).boxes.map((b) => [b.n.key, b.hue]), [[null, -1], ['a', 0], ['x', 0], ['b', 1], ['z', 1]]);
});
test('search finds keys and values, ignores case and index keys, keeps file order', () => {
  const { root } = tree('{"Name":"x","list":[{"name":"Anna"},{"other":"NAME here"},"nothing"],"n1":5}');
  assert.deepEqual(search(root, 'name').map(pathOf), ['Name', 'list[0].name', 'list[1].other']);
  assert.deepEqual(search(root, 'anna').map(pathOf), ['list[0].name']);
  assert.deepEqual(search(root, '1').map(pathOf), ['n1']); // the index [1] is not text
  assert.deepEqual(search(root, ''), []);
  assert.equal(search(tree('[' + '"a",'.repeat(100) + '"a"]').root, 'a', 10).length, 10);
  assert.deepEqual(search(tree('{"שם":"דנה"}').root, 'דנ').map(pathOf), ['["שם"]']);
});
