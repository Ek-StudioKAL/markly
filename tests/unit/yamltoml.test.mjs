import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parseYaml } from '../../src/yamltree.js';
import { parseToml } from '../../src/tomltree.js';
import { pathOf, indexPath, nodeAt } from '../../src/jsontree.js';
import { layout, initialState, valueText, itemName, inRow, search } from '../../src/graph.js';
import { graphKind, fileType } from '../../src/filetypes.js';
import { format } from '../../src/format.js';

const ok = (r) => { assert.ok(!r.error, r.error); return r; };
const yaml = (s, o) => ok(parseYaml(s, o)), toml = (s, o) => ok(parseToml(s, o));
const at = (root, ...p) => p.reduce((n, k) => n.kids.find((c) => c.key === k), root);
/** The tree as plain values, scalars as type:text. */
const plain = (n) => (n.kind === 'scalar' ? `${n.type}:${n.text}` : n.kind === 'array' ? n.kids.map(plain) : Object.fromEntries(n.kids.map((k) => [k.key, plain(k)])));
const sample = (f) => fs.readFileSync(new URL(`../files/${f}`, import.meta.url), 'utf8');

test('which files have a graph', () => {
  const kinds = Object.fromEntries(['a.json', 'a.jsonc', 'a.yaml', 'a.YML', 'Cargo.toml', 'a.ini', 'a.md', 'a.jsonl'].map((f) => [f, graphKind(fileType(f))]));
  assert.deepEqual(kinds, { 'a.json': 'json', 'a.jsonc': 'json', 'a.yaml': 'yaml', 'a.YML': 'yaml', 'Cargo.toml': 'toml', 'a.ini': null, 'a.md': null, 'a.jsonl': null });
});

// ---------------------------------------------------------------- YAML
test('yaml: types of plain and quoted values', () => {
  const { root } = yaml('a: 1\nb: "1"\nc: 1.50\nd: 0x1F\ne: true\nf: "true"\ng: ~\nh:\ni: yes\nj: .inf\nk: 2026-12-24\nl: \'\'\nm: 1_000\nn: True\no: !!str 12\np: !!int "3"\n');
  assert.deepEqual(plain(root), { a: 'number:1', b: 'string:1', c: 'number:1.50', d: 'number:0x1F', e: 'boolean:true', f: 'string:true', g: 'null:null', h: 'null:null', i: 'string:yes', j: 'number:.inf', k: 'string:2026-12-24', l: 'string:', m: 'string:1_000', n: 'boolean:true', o: 'string:12', p: 'number:3' });
});
test('yaml: order of keys, duplicate keys, keys that are not text', () => {
  const { root } = yaml('b: 1\n2: x\na: 3\nb: 4\n? [x, y]\n: 5\n"q k": 6\n~: 7\n');
  assert.deepEqual(root.kids.map((k) => k.key), ['b', '2', 'a', 'b', '[x, y]', 'q k', 'null']);
  assert.equal(pathOf(root.kids[5]), '["q k"]');
});
test('yaml: lines, also with CRLF, a byte order mark and empty values', () => {
  const { root } = yaml('\ufeffa: 1\r\nb:\r\n  - x\r\n  -\r\n  - y: 1\r\nc:\r\nd: |\r\n  t\r\n');
  assert.deepEqual(root.kids.map((k) => k.line), [1, 2, 6, 7]);
  assert.deepEqual([at(root, 'b').kids[0].line, at(root, 'b').kids[2].line], [3, 5]);
  assert.equal(at(root, 'd').text, 't\n');
});
test('yaml: an alias points to its anchor and is not expanded', () => {
  const { root } = yaml('base: &b { x: 1 }\nport: &p 80\nuse:\n  <<: *b\n  port: *p\nlist: [*b, *p]\nnone: *gone\n');
  const merge = at(root, 'use', '<<');
  assert.deepEqual([merge.type, merge.text, merge.target === at(root, 'base')], ['alias', '*b', true]);
  assert.equal(plain(at(root, 'use', 'port')), 'number:80');
  assert.deepEqual([at(root, 'none').text, at(root, 'none').target], ['*gone', undefined]);
});
test('yaml: aliases of aliases (a "billion laughs" file) stay small', () => {
  let s = 'a0: &a0 [x, x]\n'; for (let i = 1; i < 30; i++) s += `a${i}: &a${i} [${Array(9).fill(`*a${i - 1}`)}]\n`;
  assert.ok(yaml(s).values < 400);
});
test('yaml: tags of the file\'s own are shown', () => {
  const { root } = yaml('a: !Ref Bucket\nb: !If [x, y, z]\nc: !Empty\n');
  assert.equal(at(root, 'a').text, '!Ref Bucket');
  assert.equal(valueText(at(root, 'b')), '!If [3]');
  assert.equal(inRow(at(root, 'b')), false);
  assert.equal(at(root, 'c').text, '!Empty');
});
test('yaml: several documents are a list, named by kind and name; empty ones are left out', () => {
  const { root, boxes } = yaml(sample('graph-docs.yaml'));
  assert.deepEqual([root.kind, root.kids.length, root.kids.map(itemName)], ['array', 2, ['Service web', 'Deployment web']]);
  assert.equal(pathOf(at(root.kids[1], 'spec', 'replicas')), '[1].spec.replicas');
  assert.equal(boxes, 10);
  assert.equal(yaml('---\na: 1\n...\n').root.kind, 'object');
});
test('yaml: a list, or a single value, as the whole file', () => {
  assert.deepEqual(plain(yaml('- a\n- 2\n').root), ['string:a', 'number:2']);
  assert.deepEqual([yaml('just text\n').boxes, yaml('just text\n').root.text], [1, 'just text']);
});
test('yaml: errors say what and where', () => {
  assert.deepEqual([parseYaml('a: 1\n b: 2\n').error, parseYaml('a: 1\n b: 2\n').line], ['Bad indentation of a mapping entry on line 2', 2]);
  for (const s of ['', '# only a comment\n', '---\n']) assert.equal(parseYaml(s).error, 'The file is empty.', JSON.stringify(s));
  assert.ok(parseYaml('['.repeat(5000)).tooBig);
  assert.ok(parseYaml('- 1\n'.repeat(50), { maxValues: 20 }).tooBig);
});
test('yaml: a value is found again in the formatted text', async () => {
  for (const f of ['graph.yaml', 'graph-docs.yaml', 'messy.yaml']) {
    const src = sample(f), { root } = yaml(src), done = yaml((await format(src, 'yaml')).text).root;
    const walk = (n) => { const m = nodeAt(done, indexPath(n)); assert.equal(m.key, n.key); assert.equal(m.text, n.text); n.kids?.forEach(walk); };
    walk(root);
  }
});

// ---------------------------------------------------------------- TOML
test('toml: values', () => {
  const { root } = toml(`a = 1_000\nb = -1.5e3\nc = 0xDEAD_beef\nd = true\ne = 1979-05-27T07:32:00Z\nf = 1979-05-27 07:32:00.5-07:00\ng = 07:32\nh = inf\ni = 'C:\\x'\nj = "t\\t\\u05d0\\U0001F600\\x41"\nk = []\nl = {}\nm = "#no" # yes`);
  assert.deepEqual(plain(root), { a: 'number:1_000', b: 'number:-1.5e3', c: 'number:0xDEAD_beef', d: 'boolean:true', e: 'date:1979-05-27T07:32:00Z', f: 'date:1979-05-27 07:32:00.5-07:00', g: 'date:07:32', h: 'number:inf', i: 'string:C:\\x', j: 'string:t\tא😀A', k: [], l: {}, m: 'string:#no' });
});
test('toml: long strings', () => {
  const { root } = toml('a = """\none\r\ntwo \\\n   three"""\nb = \'\'\'\nraw \\n \'\' x\'\'\'\'\nc = """"q""""\n');
  assert.deepEqual(plain(root), { a: 'string:one\ntwo three', b: "string:raw \\n '' x'", c: 'string:"q"' });
});
test('toml: tables, dotted keys and lists of tables', () => {
  const { root } = toml('top = 1\nx.y.z = 1\nx.y.w = 2\n[a.b.c]\nk = 1\n[a]\nk = 2\n[[l]]\nn = 1\n[l.sub]\nm = 1\n[[l]]\nn = 2\n["q k".\'r\']\n1 = "one"\n');
  assert.deepEqual(plain(root), { top: 'number:1', x: { y: { z: 'number:1', w: 'number:2' } }, a: { b: { c: { k: 'number:1' } }, k: 'number:2' }, l: [{ n: 'number:1', sub: { m: 'number:1' } }, { n: 'number:2' }], 'q k': { r: { 1: 'string:one' } } });
  const ids = []; const walk = (n) => { ids.push(n.id); n.kids?.forEach(walk); }; walk(root);
  assert.deepEqual(ids, ids.map((_, i) => i)); // numbered as shown, though [a] came after [a.b.c]
});
test('toml: lines', () => {
  const { root } = toml('# c\r\na = 1\r\n\r\n[t]\r\nlist = [\r\n  1, # one\r\n  2,\r\n]\r\n[t.u]\r\nx = { y = 1,\r\n  z = 2 }\r\n');
  assert.deepEqual([at(root, 'a').line, at(root, 't').line, at(root, 't', 'list').line, at(root, 't', 'u').line, at(root, 't', 'u', 'x', 'z').line], [2, 4, 5, 9, 11]);
  assert.deepEqual(at(root, 't', 'list').kids.map((k) => k.line), [6, 7]);
});
test('toml: errors say what and where', () => {
  const rows = [
    ['a = 1\na = 2', 'a is defined twice on line 2'], ['[t]\n[t]', 't is defined twice on line 2'], ['a = 1\n[a.b]', 'a already has a value on line 2'],
    ['a = {x = 1}\n[a.y]', 'a already has a value on line 2'], ['a = [1]\n[[a]]', 'a is defined twice on line 2'], ['[a.b]\nx = 1\n[a]\nb.y = 2', 'b is defined twice on line 4'],
    ['a = yes', 'yes is not a value (text needs quotes) on line 1'], ['a = 01', '01 is not a value (text needs quotes) on line 1'], ['a = 1 b = 2', 'Expected the end of the line, found "b" on line 1'],
    ['a =\nb = 1', 'Expected a value, found the end of the line on line 1'], ['a', 'Expected "=" after a, found the end of the file on line 1'], ['a = "x\ny"', 'Unterminated string on line 1'],
    ['a = "\\q"', 'Unknown escape "\\q" on line 1'], ['a = [1 2]', 'Expected "," or "]", found "2" on line 1'], ['a = [1,\n', 'Expected a value, found the end of the file on line 2'], ['[a', 'Expected "]", found the end of the file on line 1'], ['= 1', 'Expected a key, found "=" on line 1'],
  ];
  for (const [s, want] of rows) assert.equal(parseToml(s).error, want, JSON.stringify(s));
  assert.equal(parseToml('# nothing\n').error, 'The file is empty.');
  assert.ok(parseToml(`a = ${'['.repeat(5000)}`).tooBig);
  assert.ok(parseToml(`a = [${'1,'.repeat(50)}]`, { maxValues: 20 }).tooBig);
});
test('toml: names like those of built-in objects are only names', () => {
  assert.deepEqual(toml('[constructor]\n__proto__ = 1\n').root.kids[0].kids[0].key, '__proto__');
});
test('toml: large files are read in good time', () => {
  let s = ''; for (let i = 0; i < 20000; i++) s += `[[package]]\nname = "p${i}"\nversion = "1.0.${i}"\ndeps = ["a", "b"]\n\n`;
  const t = performance.now(); assert.equal(toml(s).root.kids[0].kids.length, 20000); assert.ok(performance.now() - t < 3000);
});

// ---------------------------------------------------------------- in the graph
test('the samples are laid out, and found in', () => {
  for (const r of [yaml(sample('graph.yaml')), yaml(sample('graph-docs.yaml')), toml(sample('graph.toml')), toml(sample('config.toml'))]) {
    const l = layout(r.root, initialState(r), 'file');
    assert.ok(l.boxes.length > 2);
    assert.equal(new Set(l.boxes.map((b) => b.id)).size, l.boxes.length);
  }
  assert.deepEqual(search(yaml(sample('graph.yaml')).root, 'גיבוי').map(pathOf), ['services.db.volumes[1].name']);
  assert.deepEqual(search(toml(sample('graph.toml')).root, 'worker').map(pathOf), ['bin[1].name', 'bin[1].path']);
});
