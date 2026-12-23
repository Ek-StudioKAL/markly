// Writes the small spreadsheet samples in tests/files, with SheetJS:
//   book.xlsx  three sheets: numbers with formats and a formula, Hebrew (right to left), a hidden one
//   old.xls, open.ods  the first sheet in the older Excel format and in OpenDocument
//   web.xls    a web page with an .xls name, as banks export them
//   node tools/make-sheet-samples.mjs
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { write, utils } from 'xlsx';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/files');
const save = (name, data) => fs.writeFileSync(path.join(OUT, name), data);

const sales = utils.aoa_to_sheet([['Sales 2026'], ['Region', 'Revenue', 'Share', 'Closed'], ['North', 1200.5, 0.125, 46023], ['South', 950, 0.4, 46054], ['Total', 2150.5, 0.525]]);
for (const r of [3, 4, 5]) { sales[`B${r}`].z = '#,##0.00'; sales[`C${r}`].z = '0.0%'; }
for (const r of [3, 4]) sales[`D${r}`].z = 'm/d/yy';
sales.B5.f = 'SUM(B3:B4)';
sales['!merges'] = [utils.decode_range('A1:D1')];
sales.A3.l = { Target: 'https://example.com/north' };
sales.A4.l = { Target: 'javascript:alert(1)' };
const hebrew = utils.aoa_to_sheet([['עיר', 'תושבים'], ['חיפה', 290306], ['אילת', 53151], ['<b>x</b>', 7]]);
const notes = utils.aoa_to_sheet([['kept out of sight']]);

const book = { SheetNames: ['Sales', 'ערים', 'Notes'], Sheets: { Sales: sales, 'ערים': hebrew, Notes: notes }, Workbook: { Sheets: [{ Hidden: 0 }, { Hidden: 0 }, { Hidden: 1 }] } };
save('book.xlsx', write(book, { type: 'buffer', bookType: 'xlsx', compression: true }));
const one = { SheetNames: ['Sales'], Sheets: { Sales: sales } };
save('old.xls', write(one, { type: 'buffer', bookType: 'biff8' }));
save('open.ods', write(one, { type: 'buffer', bookType: 'ods' }));
save('web.xls', '<html><head><meta charset="utf-8"></head><body><table><tr><th>תאריך</th><th>סכום</th></tr><tr><td>2026-12-01</td><td>1,250.00</td></tr></table></body></html>');
