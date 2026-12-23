import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { write, utils } from 'xlsx';
import { open } from '../../src/sheet.js';
import { arrange, info } from '../../src/table.js';

const file = (n) => new Uint8Array(fs.readFileSync(new URL(`../files/${n}`, import.meta.url)));
const book = (sheets, more = {}, type = 'xlsx') => new Uint8Array(write({ SheetNames: Object.keys(sheets), Sheets: sheets, ...more }, { type: 'buffer', bookType: type }));

test('xlsx: sheets, formats as Excel shows them, formula, merge', async () => {
  const b = await open(file('book.xlsx'));
  assert.deepEqual([b.names, b.hidden, b.active], [['Sales', 'ערים', 'Notes'], [false, false, true], 0]);
  const t = b.table(0);
  assert.deepEqual(t.rows[2], ['North', '1,200.50', '12.5%', '2026-01-01']);
  assert.equal(t.tip(4, 1), '=SUM(B3:B4)');
  assert.equal(t.merges.length, 1);
  assert.equal(b.table(1).rows[1][0], 'חיפה');
});

test('links: only web and mail addresses', async () => {
  const t = (await open(file('book.xlsx'))).table(0);
  assert.equal(t.link(2, 0), 'https://example.com/north');
  assert.equal(t.link(3, 0), '');
});

test('older Excel, OpenDocument, and a web page with an .xls name', async () => {
  assert.deepEqual((await open(file('old.xls'))).table(0).rows[2], ['North', '1,200.50', '12.5%', '2026-01-01']);
  assert.equal((await open(file('open.ods'))).table(0).rows[2][0], 'North');
  assert.deepEqual((await open(file('web.xls'))).table(0).rows, [['תאריך', 'סכום'], ['2026-12-01', '1,250.00']]);
});

test('sorting uses the values behind the text; dates are not summed', async () => {
  const t = (await open(file('book.xlsx'))).table(0);
  t.sort = { col: 1, dir: 1 }; // 950 before 1,200.50, and numbers before the heading
  assert.deepEqual(arrange(t).shown.map((i) => t.rows[i][0]), ['South', 'North', 'Total', 'Region', 'Sales 2026']);
  t.filters = { 3: '!=' , 0: '!Region' }; t.sort = { col: 3, dir: 1 };
  assert.equal(info(arrange(t)).sum, undefined);
});

test('the first visible sheet opens; empty and formatted-only cells at the end are dropped', async () => {
  const a = utils.aoa_to_sheet([['x']]), c = utils.aoa_to_sheet([['a', 'b'], ['c', '']]);
  c['!ref'] = 'A1:F40';
  const b = await open(book({ a, c, e: utils.aoa_to_sheet([]) }, { Workbook: { Sheets: [{ Hidden: 1 }, { Hidden: 0 }, { Hidden: 0 }] } }));
  assert.equal(b.active, 1);
  assert.deepEqual(b.table(1).rows, [['a', 'b'], ['c', '']]);
  assert.deepEqual(b.table(2).rows, []);
});

test('a right-to-left workbook', async () => {
  const b = await open(book({ a: utils.aoa_to_sheet([['א']]) }, { Workbook: { Views: [{ RTL: true }] } }));
  assert.equal(b.table(0).rtl, true);
});

test('rows past the reading limit are counted, not read', async () => {
  const rows = Array.from({ length: 100050 }, (_, i) => [i]);
  const t = (await open(book({ a: utils.aoa_to_sheet(rows) }))).table(0);
  assert.deepEqual([t.rows.length, t.unread], [100000, 50]);
});

test('a file that is not a spreadsheet is refused', async () => {
  const ole = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];
  await assert.rejects(open(new Uint8Array([...ole, 0, 1, 2])));
  await assert.rejects(open(new Uint8Array([...ole, ...new Array(4000).fill(0)])));
  await assert.rejects(open(file('old.xls').slice(0, 2000)));
  await assert.rejects(open(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 13])));
  await assert.rejects(open(file('password.docx')), /password|encrypt/i);
});

test('a first row of names is the header; a title is not', async () => {
  const b = await open(file('book.xlsx'));
  assert.deepEqual([b.table(0).header, b.table(1).header, b.table(2).header], [false, true, false]);
});
