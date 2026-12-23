// Spreadsheets: Excel (.xlsx, .xlsm, .xlsb, .xls) and OpenDocument (.ods), read by SheetJS into the
// table that CSV files use (table.js). Loaded lazily by office.js, which has already run the zip
// guard on the bytes. One sheet is read at a time, when it is shown.
//
// Nothing is calculated or run: cells show the results saved in the file, formulas are only a
// tooltip, macros are left alone and links to other workbooks are not followed.
import { read } from 'xlsx';
import { newTable } from './table.js';

const READ_ROWS = 100000; // rows read from a sheet
const WEB = /^(https?:\/\/|mailto:)/i;
const OPTIONS = { type: 'array', dense: true, sheetRows: READ_ROWS, cellHTML: false, bookVBA: false, dateNF: 'yyyy-mm-dd' };

/** Old .xls files are sometimes web pages or text with that name, as banks and web shops export them. */
function asText(bytes) {
  if ((bytes[0] === 0xd0 && bytes[1] === 0xcf) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return null;
  const bom = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : '';
  if (bom) return new TextDecoder(bom).decode(bytes);
  if (bytes.subarray(0, 8192).includes(0)) return null; // a binary file, such as Excel 4's
  const named = /charset=["']?\s*([\w-]+)/i.exec(new TextDecoder('latin1').decode(bytes.subarray(0, 2048)))?.[1];
  for (const name of ['utf-8', named, 'windows-1252']) {
    try { if (name) return new TextDecoder(name, { fatal: true }).decode(bytes); } catch { /* not in that encoding */ }
  }
  return null;
}

/** Opens a workbook: { names, hidden, active, table(i) }. Rejects when SheetJS can't read it. */
export async function open(bytes) {
  const text = asText(bytes);
  // SheetJS would take what it doesn't know for text and show garbage: a binary file must be a zip
  // file, an OLE file (Excel 97-2003; never under 1.5 KB) or a bare stream of records (older)
  if (text === null && bytes[0] !== 0x50 && bytes[0] !== 0x09 && (bytes[0] !== 0xd0 || bytes.length < 1536)) throw new Error('not a spreadsheet');
  const load = (i) => (text === null ? read(bytes, { ...OPTIONS, sheets: i }) : read(text, { ...OPTIONS, type: 'string', sheets: i }));
  const first = load(0);
  const names = first.SheetNames;
  if (!names.length) throw new Error('no sheets');
  const hidden = names.map((_, i) => !!first.Workbook?.Sheets?.[i]?.Hidden);
  const tables = new Map();
  return {
    names, hidden,
    active: Math.max(0, hidden.indexOf(false)),
    table(i) {
      if (!tables.has(i)) tables.set(i, toTable(i === 0 ? first : load(i), names[i]));
      return tables.get(i);
    },
  };
}

function toTable(book, name) {
  const ws = book.Sheets[name];
  const chart = !ws || (ws['!type'] && ws['!type'] !== 'sheet');
  const data = chart ? [] : ws['!data'] || [];
  // trailing rows and columns with formatting but nothing in them are left out
  const rows = [];
  let cols = 0, last = -1;
  for (let r = 0; r < data.length; r++) {
    const row = [];
    for (let c = 0; c < (data[r]?.length || 0); c++) {
      const s = show(data[r][c]);
      row[c] = s;
      if (s !== '') { last = r; cols = Math.max(cols, c + 1); }
    }
    rows.push(row);
  }
  rows.length = last + 1;
  for (const row of rows) for (let c = 0; c < cols; c++) row[c] ??= '';
  for (const row of rows) row.length = cols;
  const at = (r, c) => data[r]?.[c];
  const full = /\d+$/.exec(ws?.['!fullref'] || '');
  return newTable(rows, {
    sheet: name, chart,
    // A first row of words in every column, over a row that isn't, has the names. Otherwise the first
    // rows may be a title, and the columns go by their letters.
    header: cols > 1 && rows.length > 1 && rows[0].every((s, c) => s && at(0, c).t === 's') && rows.slice(1, 20).some((row, r) => row.some((s, c) => s && at(r + 1, c).t !== 's')),
    raw: (r, c) => { const x = at(r, c); return x && (x.t === 'n' || x.t === 'd') ? +x.v : undefined; },
    isDate: (r, c) => { const x = at(r, c); return x?.t === 'd' || (x?.t === 'n' && /^\d{4}-\d\d-\d\d|\d[/.:]\d/.test(x.w || '')); },
    tip: (r, c) => { const f = at(r, c)?.f; return f ? `=${f}` : ''; },
    link: (r, c) => { const l = at(r, c)?.l?.Target; return l && WEB.test(l) ? l : ''; },
    merges: ws?.['!merges'],
    rtl: !!book.Workbook?.Views?.[0]?.RTL,
    unread: full ? Math.max(0, +full[0] - READ_ROWS) : 0,
  });
}

/** A cell as the spreadsheet shows it. */
function show(x) {
  if (!x || x.t === 'z' || x.v === undefined) return '';
  if (x.w !== undefined) return x.w.trim();
  return x.t === 'b' ? (x.v ? 'TRUE' : 'FALSE') : String(x.v);
}
