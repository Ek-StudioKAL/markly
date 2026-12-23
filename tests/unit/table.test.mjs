import test from 'node:test';
import assert from 'node:assert/strict';
import { newTable, arrange, parseFilter, letters, info, tableHtml, toMarkdown, toTsv, keepChoices, columns } from '../../src/table.js';

const same = (x) => x;
const make = (more) => newTable([['City', 'People', 'Share'], ['Haifa', '290,306', '12%'], ['Eilat', '53,151', '3%'], ['תל אביב', '467,875', ''], ['Paris|FR', '', '50%']], more);
const shown = (t, c = 0) => arrange(t).shown.map((i) => t.rows[i][c]);
const hits = (q, cells) => { const f = parseFilter(q); return cells.filter((s) => f(s, /^[\d.,]+$/.test(s) ? parseFloat(s.replace(/,/g, '')) : null)); };

test('column letters', () => {
  assert.deepEqual([0, 25, 26, 51, 52, 701, 702].map(letters), ['A', 'Z', 'AA', 'AZ', 'BA', 'ZZ', 'AAA']);
});

test('filters: words, exact, not, empty', () => {
  const c = ['Apple', 'pineapple', 'Pear', ''];
  assert.deepEqual(hits('apple', c), ['Apple', 'pineapple']);
  assert.deepEqual(hits('=apple', c), ['Apple']);
  assert.deepEqual(hits('!apple', c), ['Pear', '']);
  assert.deepEqual(hits('!=apple', c), ['pineapple', 'Pear', '']);
  assert.deepEqual(hits('=', c), ['']);
  assert.deepEqual(hits('!=', c), ['Apple', 'pineapple', 'Pear']);
  for (const q of ['', '  ', '>', '<=', '!']) assert.equal(parseFilter(q), null, JSON.stringify(q));
});

test('filters: numbers', () => {
  const c = ['5', '10', '1,200', 'ten', ''];
  assert.deepEqual(hits('>5', c), ['10', '1,200']);
  assert.deepEqual(hits('>= 10', c), ['10', '1,200']);
  assert.deepEqual(hits('<10', c), ['5']);
  assert.deepEqual(hits('5..10', c), ['5', '10']);
  assert.deepEqual(hits('=1200', c), ['1,200']);
  assert.deepEqual(hits('>2024-01-05', ['2024-01-04', '2024-02-01']), ['2024-02-01']);
});

test('sorting: numbers as numbers, empty cells last either way, filters and sorting together', () => {
  assert.deepEqual(shown(make({ sort: { col: 1, dir: 1 } })), ['Eilat', 'Haifa', 'תל אביב', 'Paris|FR']);
  assert.deepEqual(shown(make({ sort: { col: 1, dir: -1 } })), ['תל אביב', 'Haifa', 'Eilat', 'Paris|FR']);
  assert.deepEqual(shown(make({ sort: { col: 1, dir: -1 }, filters: { 1: '>60000' } })), ['תל אביב', 'Haifa']);
  assert.deepEqual(shown(make({ filters: { 0: 'אביב' } })), ['תל אביב']);
});

test('sorting a column with both: numbers, then words, then empty', () => {
  const t = newTable([['x'], ['n/a'], ['10'], [''], ['9'], ['b']], { sort: { col: 0, dir: 1 } });
  assert.deepEqual(shown(t), ['9', '10', 'b', 'n/a', '']);
});

test('status: rows, columns, and the sum of a sorted column of numbers', () => {
  assert.deepEqual(info(arrange(make({ filters: { 2: '!=' } }))), { rows: 3, of: 4, cols: 3 });
  assert.equal(info(arrange(make({ sort: { col: 1, dir: 1 } }))).sum, `People: sum ${(811332).toLocaleString()}, average ${(270444).toLocaleString()}`);
  assert.equal(info(arrange(make({ sort: { col: 0, dir: 1 } }))).sum, undefined);
  assert.equal(info(arrange(make({ header: false }))).rows, 5);
});

test('html: cells are escaped, hidden columns left out, the header is a choice', () => {
  const t = newTable([['<b>', 'x"y'], ['<img src=x onerror=1>', '2']]);
  const h = tableHtml(t, same);
  assert.ok(!/<img|<b>/.test(h) && h.includes('&lt;img') && h.includes('x&quot;y'));
  t.hidden.add(0);
  assert.ok(!tableHtml(t, same).includes('&lt;img'));
  t.hidden.clear(); t.header = false;
  assert.match(tableHtml(t, same), /data-col="0"[^>]*>A</);
  assert.deepEqual(columns(t).map((c) => c.name), ['A', 'B']);
  assert.match(tableHtml(newTable([['a']], { filters: { 0: 'zz' } }), same), /No rows match/);
});

test('html: merged cells, only as in the file', () => {
  const t = newTable([['a', '', 'c'], ['d', 'e', 'f']], { header: false, sheet: 'S', merges: [{ s: { r: 0, c: 0 }, e: { r: 0, c: 1 } }] });
  assert.match(tableHtml(t, same), /colspan="2"/);
  assert.equal((tableHtml(t, same).match(/<td dir/g) || []).length, 5);
  t.sort = { col: 0, dir: 1 };
  assert.ok(!/colspan/.test(tableHtml(t, same)));
});

test('copying: a Markdown table of what is shown, tab-separated text of all', () => {
  const t = arrange(make({ filters: { 0: 'a' } })); t.hidden.add(2);
  assert.equal(toMarkdown(t), '| City | People |\n| --- | ---: |\n| Haifa | 290,306 |\n| Eilat | 53,151 |\n| Paris\\|FR |  |\n');
  assert.equal(toTsv({ rows: [['a', 'b\tc'], ['say "hi"', 'x\ny']] }), 'a\t"b\tc"\n"say ""hi"""\t"x\ny"\n');
});

test('a file read again keeps its sorting and filters', () => {
  const a = make({ sort: { col: 1, dir: 1 }, filtering: true, filters: { 0: 'a' } });
  const b = keepChoices(make(), a);
  assert.deepEqual([b.sort, b.filters, b.filtering], [a.sort, a.filters, true]);
});

test('a long table is marked, so its row numbers cost no layer each', () => {
  const rows = (n) => Array.from({ length: n }, (_, i) => [String(i)]);
  assert.doesNotMatch(tableHtml(newTable(rows(1000)), same), /vw-long/);
  assert.match(tableHtml(newTable(rows(1001)), same), /class="vw-table vw-long"/);
});
