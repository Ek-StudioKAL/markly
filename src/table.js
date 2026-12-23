// The table of CSV files and spreadsheets: sorting, filters, hidden columns, and what is copied from
// it. Part of the viewer chunk. A table is
//   { rows, header, sort, filtering, filters, hidden }   rows: arrays of text, the header row included
// and, from a spreadsheet (sheet.js):
//   { sheet, raw(row, col), tip(row, col), link(row, col), merges, rtl }
// `rows.lines[i]` is the line of the file that row i starts on.
const MAX_ROWS = 10000; // drawn at once; sorting and filters see all rows
const LONG = 1000; // rows of a table whose numbers no longer stay at the side (viewer.css)
const MAX_COLS = 200;

const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NUM = /^\s*[-+]?(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?(?:[eE][-+]?\d+)?\s*%?\s*$/;
const isNum = (s) => s.trim() !== '' && NUM.test(s);
const toNum = (s) => parseFloat(s.replace(/[,%\s]/g, ''));

export const newTable = (rows, more = {}) => ({ rows, header: true, sort: null, filtering: false, filters: {}, hidden: new Set(), ...more });
/** The choices made on `from` (an earlier reading of the same file), on `to`. */
export function keepChoices(to, from) {
  if (from) for (const k of ['header', 'sort', 'filtering', 'filters', 'hidden']) to[k] = from[k];
  return to;
}

/** A, B, … Z, AA, as spreadsheets name columns. */
export function letters(c) {
  let s = '';
  for (let n = c + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}
const colCount = (t) => (t.cols ??= t.rows.reduce((n, r) => Math.max(n, r.length), 0));
export const colName = (t, c) => (t.header && t.rows[0]?.[c]?.trim()) || letters(c);
const cell = (t, i, c) => t.rows[i][c] ?? '';
/** The number in a cell, or null. A spreadsheet knows the value behind what it shows (12.5%, a date). */
function number(t, i, c) {
  if (t.raw) return t.raw(i, c) ?? null;
  const s = cell(t, i, c);
  return isNum(s) ? toNum(s) : null;
}

// ---------------------------------------------------------------- filters
/**
 * What a filter's text means, as a test of (text, number), or null when it is empty:
 *   word       has the word               !word       doesn't have it
 *   =word      is exactly that (= alone: is empty)    !=word    isn't that (!= alone: isn't empty)
 *   >5 >=5 <5 <=5      10..20 (both included)
 */
export function parseFilter(text) {
  const q = text.trim();
  if (!q) return null;
  const low = (s) => s.trim().toLocaleLowerCase();
  const range = /^(-?[\d.,]+%?)\s*\.\.\s*(-?[\d.,]+%?)$/.exec(q);
  if (range && isNum(range[1]) && isNum(range[2])) {
    const a = toNum(range[1]), b = toNum(range[2]);
    return (s, n) => n !== null && n >= a && n <= b;
  }
  const [, op, arg] = /^(>=|<=|!=|>|<|=|!)?([^]*)$/.exec(q);
  const want = low(arg);
  if (op === '=' || op === '!=') {
    const num = isNum(arg) ? toNum(arg) : null;
    const same = (s, n) => low(s) === want || (num !== null && n === num);
    return op === '=' ? same : (s, n) => !same(s, n);
  }
  if (op === '!') return want ? (s) => !low(s).includes(want) : null;
  if (op) {
    if (!want) return null; // still typing
    const num = isNum(arg) ? toNum(arg) : null;
    const ok = { '>': (d) => d > 0, '>=': (d) => d >= 0, '<': (d) => d < 0, '<=': (d) => d <= 0 }[op];
    const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    return num !== null ? (s, n) => n !== null && ok(n - num) : (s) => s.trim() !== '' && ok(coll.compare(s.trim(), arg.trim()));
  }
  return (s) => low(s).includes(want);
}

// ---------------------------------------------------------------- the rows to show
/** Works out which rows are shown, in order (`t.shown`, as indexes into `t.rows`). */
export function arrange(t) {
  const tests = Object.entries(t.filters).map(([c, text]) => [+c, parseFilter(text)]).filter(([, f]) => f);
  t.filtered = tests.length > 0;
  let list = [];
  for (let i = t.header ? 1 : 0; i < t.rows.length; i++) {
    if (tests.every(([c, f]) => f(cell(t, i, c), number(t, i, c)))) list.push(i);
  }
  if (t.sort) {
    const { col, dir } = t.sort;
    const nums = new Map(list.map((i) => [i, number(t, i, col)]));
    const coll = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
    list.sort((a, b) => {
      const x = cell(t, a, col), y = cell(t, b, col);
      // empty cells sort last either way
      if (!x.trim() !== !y.trim()) return x.trim() ? -1 : 1;
      // numbers before words, as spreadsheets do
      const m = nums.get(a), n = nums.get(b);
      const d = m !== null && n !== null ? m - n : m !== null ? -1 : n !== null ? 1 : coll.compare(x, y);
      return (d || a - b) * (d ? dir : 1);
    });
  }
  t.shown = list;
  return t;
}
/** Whether column `c` holds numbers, as far as the first rows tell: its heading goes to their side. */
function numeric(t, c) {
  const filled = t.shown.slice(0, 50).filter((i) => cell(t, i, c).trim());
  return filled.length > 0 && filled.every((i) => number(t, i, c) !== null);
}
const shownCols = (t) => Array.from({ length: Math.min(colCount(t), MAX_COLS) }, (_, c) => c).filter((c) => !t.hidden.has(c));

/** The status bar's numbers; `sum` is that of the sorted column, when it holds numbers. */
export function info(t) {
  const r = { rows: t.shown.length, of: t.rows.length - (t.header && t.rows.length ? 1 : 0), cols: colCount(t) };
  if (t.sort) {
    const nums = t.shown.map((i) => number(t, i, t.sort.col)).filter((n) => n !== null);
    const filled = t.shown.reduce((n, i) => n + (cell(t, i, t.sort.col).trim() ? 1 : 0), 0);
    // sums of dates mean nothing
    if (nums.length && nums.length === filled && !(t.isDate && t.isDate(t.shown[0], t.sort.col))) {
      const fmt = (n) => n.toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(+n.toFixed(2)) ? 0 : 2, maximumFractionDigits: 2 });
      const sum = nums.reduce((a, b) => a + b, 0);
      const pct = !t.raw && /%\s*$/.test(cell(t, t.shown[0], t.sort.col)) ? '%' : '';
      r.sum = `${esc(colName(t, t.sort.col))}: sum ${fmt(sum)}${pct}, average ${fmt(sum / nums.length)}${pct}`;
    }
  }
  return r;
}

// ---------------------------------------------------------------- HTML
const attrs = (o) => Object.entries(o).map(([k, v]) => (v ? ` ${k}="${v}"` : '')).join('');

export function bodyHtml(t, linkify) {
  const cols = shownCols(t), rows = t.shown.slice(0, MAX_ROWS);
  if (!rows.length) return `<tr><td class="vw-none" colspan="${cols.length + 1}">${t.filtered ? 'No rows match' : 'No rows'}</td></tr>`;
  // merged cells only where the rows and columns stand as in the file
  const spans = new Map(), covered = new Set();
  if (t.merges && !t.sort && !t.filtered && !t.hidden.size) {
    const first = t.header ? 1 : 0, last = rows[rows.length - 1];
    for (const { s, e } of t.merges) {
      if (s.r < first || s.r > last || s.c >= cols.length) continue;
      const r2 = Math.min(e.r, last), c2 = Math.min(e.c, cols.length - 1);
      spans.set(`${s.r},${s.c}`, { rowspan: r2 - s.r + 1, colspan: c2 - s.c + 1 });
      for (let r = s.r; r <= r2; r++) for (let c = s.c; c <= c2; c++) if (r !== s.r || c !== s.c) covered.add(`${r},${c}`);
    }
  }
  return rows.map((i) => {
    // a spreadsheet's rows keep their numbers; a list's records count from 1
    const n = t.sheet || !t.header ? i + 1 : i, line = t.sheet ? i + 1 : t.rows.lines?.[i];
    const tds = cols.map((c) => {
      const key = `${i},${c}`;
      if (covered.size && covered.has(key)) return '';
      const x = cell(t, i, c), link = t.link?.(i, c), tip = t.tip?.(i, c);
      const text = link ? `<a href="${esc(link)}" class="external" title="${esc(link)}">${esc(x)}</a>` : linkify(esc(x));
      return `<td dir="auto"${attrs({ class: number(t, i, c) !== null && 'num', title: tip && esc(tip), ...spans.get(key) })}>${text}</td>`;
    }).join('');
    return `<tr${line ? ` data-line="${line}"` : ''}><td class="vw-rn">${n}</td>${tds}</tr>`;
  }).join('');
}

/** What isn't shown, under the table. */
export function moreHtml(t) {
  const out = [], n = (x) => x.toLocaleString();
  if (t.shown.length > MAX_ROWS) out.push(`Showing the first ${n(MAX_ROWS)} of ${n(t.shown.length)} rows; filters and sorting look at all of them.`);
  if (t.unread) out.push(`The sheet has ${n(t.unread)} more rows, which aren't read.`);
  if (colCount(t) > MAX_COLS) out.push(`Showing the first ${MAX_COLS} of ${n(colCount(t))} columns.`);
  return out.join(' ');
}

export function tableHtml(t, linkify) {
  arrange(t);
  const cols = shownCols(t);
  const th = cols.map((c) => {
    const s = t.sort?.col === c ? (t.sort.dir > 0 ? 'ascending' : 'descending') : 'none';
    return `<th dir="auto"${numeric(t, c) ? ' class="num"' : ''} aria-sort="${s}"><button type="button" class="vw-sort" data-col="${c}" title="Sort by this column">${esc(colName(t, c))}<span class="vw-arrow"></span></button></th>`;
  }).join('');
  const filters = t.filtering ? `<tr class="vw-filters"><th class="vw-rn"></th>${cols.map((c) =>
    `<th><input class="vw-filter" data-col="${c}" dir="auto" type="text" spellcheck="false" autocomplete="off" placeholder="Filter" aria-label="Filter ${esc(colName(t, c))}" title="word, !word, =exact, &gt;5, &lt;=5, 10..20" value="${esc(t.filters[c] || '')}"></th>`).join('')}</tr>` : '';
  const line = t.header && (t.sheet ? 1 : t.rows.lines?.[0]);
  return `<div class="table-wrap vw-table-wrap"><table class="vw-table${t.sheet ? ' vw-sheet' : ''}${t.rows.length > LONG ? ' vw-long' : ''}"${t.rtl ? ' dir="rtl"' : ''}><thead><tr${line ? ` data-line="${line}"` : ''}><th class="vw-rn" aria-label="Row"></th>${th}</tr>${filters}</thead>` +
    `<tbody>${bodyHtml(t, linkify)}</tbody></table></div><p class="vw-more">${moreHtml(t)}</p>`;
}

/** The columns to choose from: { col, name, on }. */
export const columns = (t) => Array.from({ length: Math.min(colCount(t), MAX_COLS) }, (_, col) => ({ col, name: colName(t, col), on: !t.hidden.has(col) }));

// ---------------------------------------------------------------- copying
/** The rows and columns shown, as a Markdown table. */
export function toMarkdown(t) {
  const cols = shownCols(t);
  const clean = (s) => s.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\s*\r?\n\s*/g, '<br>').trim();
  const row = (cells) => `| ${cells.join(' | ')} |`;
  const right = cols.map((c) => t.shown.some((i) => number(t, i, c) !== null) && t.shown.every((i) => number(t, i, c) !== null || !cell(t, i, c).trim()));
  return [row(cols.map((c) => clean(colName(t, c)))), row(right.map((r) => (r ? '---:' : '---'))), ...t.shown.map((i) => row(cols.map((c) => clean(cell(t, i, c)))))].join('\n') + '\n';
}
/** All of it as tab-separated text, which spreadsheets take when pasted. */
export const toTsv = (t) => t.rows.map((r) => r.map((x) => (/["\t\r\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x)).join('\t')).join('\n') + '\n';
