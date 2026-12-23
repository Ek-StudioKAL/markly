// Folder browser: a right-side panel listing the current folder. Loaded on first use (lazy chunk +
// files.css), so it costs nothing at start-up while closed.
// Path helpers come from the app via init() (importing path.js here would split it into a shared
// chunk and add a request at start-up).
let fileType, dirname;

const DEFAULT_W = 300, MIN_W = 200, MAX_W = 640;
// Explicit locale: some web views run with a POSIX locale whose collation is case-sensitive.
const coll = new Intl.Collator([navigator.language, 'en'].filter((l) => l && !/^(c|posix)$/i.test(l)), { numeric: true, sensitivity: 'base' });
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const winLike = (p) => /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\');
const samePath = (a, b) => !!a && !!b && (winLike(a) || winLike(b) ? a.toLowerCase() === b.toLowerCase() : a === b);
// The listing sends only names (paths would repeat the folder for every entry).
const join = (dir, name) => (/[\\/]$/.test(dir) ? dir : dir + (winLike(dir) ? '\\' : '/')) + name;

const ICONS = {
  dir: '<svg viewBox="0 0 24 24"><path d="M3.5 7.5V17a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2V9.5a2 2 0 0 0-2-2h-6.5l-2-2.5H5.5a2 2 0 0 0-2 2z"/></svg>',
  drive: '<svg viewBox="0 0 24 24"><rect x="3.5" y="7" width="17" height="10" rx="2"/><path d="M7 13.5h.01M10 13.5h.01"/></svg>',
  md: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M8.8 16.5v-4.2l1.6 1.9 1.6-1.9v4.2M14.6 12.3v4.2m-1.3-1.3 1.3 1.3 1.3-1.3"/></svg>',
  other: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18"/></svg>',
  // files Markly views itself (text, code, data): muted, one glyph per kind
  text: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M9 12.5h6M9 15.5h6M9 18h3.5"/></svg>',
  code: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M10.5 12.5 8.8 14.5l1.7 2M13.5 12.5l1.7 2-1.7 2"/></svg>',
  csv: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M8.5 12h7v6h-7zM8.5 15h7M12 12v6"/></svg>',
  json: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M10.5 12c-1.2 0-1 1.2-1 2s-.5 1-1 1c.5 0 1 .2 1 1s-.2 2 1 2M13.5 12c1.2 0 1 1.2 1 2s.5 1 1 1c-.5 0-1 .2-1 1s.2 2-1 2"/></svg>',
  sheet: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M8.5 12h7v6h-7zM8.5 15h7M12 12v6"/></svg>',
  docx: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M9 12h6M9 14.8h6M9 17.5h3.5"/></svg>',
  pptx: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M8.5 12h7v4.5h-7zM12 16.5v2M10 18.5h4"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="9" cy="10" r="1.6"/><path d="m4.5 17.5 5-4.5 3 2.5 3-3 4.5 4"/></svg>',
  media: '<svg viewBox="0 0 24 24"><rect x="4" y="5" width="16" height="14" rx="2"/><path d="m10.5 9 4.5 3-4.5 3z"/></svg>',
  notebook: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M9 12h6v2.5H9zM9 16.5h6"/></svg>',
  pdf: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M9 12h6M9 14.8h6M9 17.5h3"/></svg>',
  mail: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18M8.5 12h7v5h-7zM8.5 12l3.5 2.8 3.5-2.8"/></svg>',
  html: '<svg viewBox="0 0 24 24"><path d="M6 3.5h7.5L18 8v12.5H6z"/><path d="M13.5 3.5V8H18"/><circle cx="12" cy="15" r="3.2"/><path d="M8.8 15h6.4M12 11.8c1 1 1 5.4 0 6.4M12 11.8c-1 1-1 5.4 0 6.4"/></svg>',
};
const TICK = '<svg class="fb-tick" viewBox="0 0 24 24"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';
const CHEVRON = '<svg viewBox="0 0 24 24"><path d="m9.5 6.5 5.5 5.5-5.5 5.5"/></svg>';
const FOLDER_SVG = '<path d="M3.5 18V6.5A1.5 1.5 0 0 1 5 5h4.2l2 2.2H19a1.5 1.5 0 0 1 1.5 1.5V18a1.5 1.5 0 0 1-1.5 1.5H5A1.5 1.5 0 0 1 3.5 18z"/>';
const FILE_APP = () => (ctx.IS_MAC ? 'Show in Finder' : /^Win/.test(navigator.platform) ? 'Show in Explorer' : 'Show in file manager');
const APP_SVG = '<path d="M14 4.5h5.5V10M19.5 4.5 11 13M17 14v4a1.5 1.5 0 0 1-1.5 1.5H6A1.5 1.5 0 0 1 4.5 18V8.5A1.5 1.5 0 0 1 6 7h4"/>';
/** The program the system opens a file with, as { name, path }; null for folders, programs and scripts (never run
 *  from here), and when Markly itself is that program. Waits at most a moment, so the menu never lags. */
async function defaultApp(en) {
  if (en.dir || ctx.unsafe(en.path)) return null;
  const apps = await Promise.race([ctx.host.fileApps(en.path).catch(() => []), new Promise((r) => setTimeout(() => r(null), 400))]);
  if (apps === null) return { name: '' }; // too slow to name: the system still knows its program
  const first = apps[0];
  return first && /^Markly( Dev)?$/.test(first.name) ? null : first || (ctx.IS_MAC ? null : { name: '' });
}
/** The right-click menu of a file or folder in the list; `app` is the file's program (defaultApp). */
function entryMenu(en, app) {
  const back = (run) => () => { run(); listEl.focus({ preventScroll: true }); };
  const w = openable(en) && ctx.winItem(en.path), what = en.dir ? 'folder' : 'file';
  return [
    w ? [{ ...w, key: ctx.IS_MAC ? '⌘↵' : 'Ctrl+↵', run: back(w.run) }] : [],
    [
      ...(app ? [{ svg: APP_SVG, label: app.name ? `Open in ${app.name}` : 'Open in its program', run: back(() => (app.path ? ctx.host.openWith(en.path, app.path) : ctx.host.openPath(en.path)).catch(() => ctx.toast(`Couldn’t open ${en.name}`))) }] : []),
      // a drive has no folder around it to show it in
      ...(en.kind === 'drive' ? [] : [{ svg: FOLDER_SVG, label: FILE_APP(), run: back(() => ctx.host.showInFolder(en.path).catch(() => ctx.toast(`Couldn’t show this ${what}`))) }]),
      { icon: 'copy', label: `Copy ${what} path`, run: back(async () => { if (await ctx.copyText(en.path)) ctx.toast(`Copied ${what} path`, 1600); }) },
    ],
  ];
}
const openable = (en) => !en.dir && !!en.kind; // any file: one whose name says nothing is looked into (sniff.js)

let ctx, root, panel, listEl, pathEl, crumbsEl, upBtn, copyBtn, filterBtn, menuEl, statusEl, toggleBtn;
let listing = null;        // last listing shown: { path, parent, crumbs, truncated, all } (all: classified, sorted)
let failed = null;         // { path, kind, message } when the last navigation failed
let view = [];             // entries as displayed (sorted, filtered), with the first files of the folders open in place
// Folders open in place: path -> its classified files as { files, dirs, cut }, { error }, or null while it is read.
// One level only: a folder in a folder is not listed there, "See more…" goes in.
const open = new Map();
const FIRST = 6;           // files shown of a folder open in place
let sel = -1;
let seq = 0;
let isOpen = false;
let lastFollowed = null;
// File types shown (folders always are): [] every file, ['*'] the files Markly opens, otherwise
// type labels from fileType() ("Markdown", "JSON", "Python", …).
let types, width;
let refreshTimer, typeBuf = '', typeTimer;

function loadCss() {
  return new Promise((resolve) => {
    const l = document.createElement('link');
    l.rel = 'stylesheet'; l.href = 'files.css';
    l.onload = l.onerror = () => resolve();
    document.head.appendChild(l);
  });
}

export async function init(c) {
  ctx = c; root = document.documentElement;
  ({ fileType, dirname } = c);
  types = ctx.LS.get('files.types', null);
  if (!Array.isArray(types)) types = ctx.LS.get('files.mdOnly', false) ? ['Markdown'] : []; // 1.4 had a Markdown-only switch
  width = +ctx.LS.get('files.width', DEFAULT_W) || DEFAULT_W;   // preferred width; clamped when applied
  toggleBtn = document.getElementById('btn-files');
  await loadCss();
  panel = document.createElement('aside');
  panel.id = 'mk-files'; panel.hidden = true;
  panel.setAttribute('aria-label', 'Folder browser');
  panel.innerHTML = `
    <div class="fb-resize" title="Drag to resize (double-click to reset)"></div>
    <div class="fb-head">
      <div class="fb-row">
        <button class="icon-btn fb-up" title="Up one folder (Backspace)" aria-label="Up one folder"><svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg></button>
        <div class="fb-path" dir="auto"></div>
        <button class="icon-btn fb-copy" title="Copy folder path" aria-label="Copy folder path"><svg viewBox="0 0 24 24"><rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3"/></svg></button>
        <button class="icon-btn fb-filter" aria-label="Filter by file type" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24"><path d="M4 5.5h16l-6.2 7.2v5.6l-3.6 1.9v-7.5z"/></svg></button>
      </div>
      <nav class="fb-crumbs" aria-label="Folder path"></nav>
    </div>
    <div class="fb-menu" role="menu" aria-label="Show files" hidden></div>
    <div class="fb-list" role="tree" tabindex="0" aria-label="Folder contents"></div>
    <div class="fb-status"></div>`;
  document.getElementById('mk-layout').appendChild(panel);
  const q = (s) => panel.querySelector(s);
  listEl = q('.fb-list'); pathEl = q('.fb-path'); crumbsEl = q('.fb-crumbs');
  upBtn = q('.fb-up'); copyBtn = q('.fb-copy'); filterBtn = q('.fb-filter'); menuEl = q('.fb-menu'); statusEl = q('.fb-status');
  applyWidth();
  updateFilterBtn();

  upBtn.onclick = goUp;
  copyBtn.onclick = async () => {
    const p = listing && !failed ? listing.path : failed?.path;
    if (p && await ctx.copyText(p)) ctx.toast('Copied folder path', 1600);
  };
  filterBtn.onclick = () => (menuEl.hidden ? openMenu() : closeMenu(true));
  menuEl.addEventListener('click', onMenuClick);
  menuEl.addEventListener('keydown', onMenuKey);
  // Clicking anywhere else (or tabbing away) closes the menu.
  document.addEventListener('pointerdown', (e) => { if (!menuEl.hidden && !menuEl.contains(e.target) && !filterBtn.contains(e.target)) closeMenu(); }, true);
  menuEl.addEventListener('focusout', (e) => { if (e.relatedTarget && !menuEl.contains(e.relatedTarget) && e.relatedTarget !== filterBtn) closeMenu(); });
  crumbsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button.fb-crumb');
    if (b) navigate(b.dataset.path, { select: listing?.path });
  });
  listEl.addEventListener('click', (e) => {
    if (e.target.closest('.fb-showall')) { setTypes([]); return; }
    const it = e.target.closest('.fb-item'); if (!it) return;
    const i = +it.dataset.i; setSel(i);
    if (e.target.closest('.fb-exp')) { toggle(view[i]); return; }
    if (view[i].more) { enter(view[i]); return; }
    if (openable(view[i])) (ctx.modKey(e) ? ctx.newWindow(view[i].path) : openEntry(view[i]));
  });
  // Middle-click and the right-click menu (or the menu key) open a file in a new window.
  listEl.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); }); // no autoscroll
  listEl.addEventListener('auxclick', (e) => {
    const it = e.button === 1 && e.target.closest('.fb-item');
    if (it && openable(view[+it.dataset.i])) { setSel(+it.dataset.i); ctx.newWindow(view[+it.dataset.i].path); }
  });
  listEl.addEventListener('contextmenu', async (e) => {
    const it = e.target.closest('.fb-item');
    const kbd = !it && e.button === 0 && sel >= 0 && !e.clientX && !e.clientY; // the menu key: act on the selection
    const el = it || (kbd && listEl.children[sel]);
    const en = el && view[+el.dataset.i];
    if (!en) return;
    e.preventDefault(); e.stopPropagation();
    if (en.more || en.note) return;
    setSel(+el.dataset.i, kbd);
    const r = el.getBoundingClientRect(), x = kbd ? r.left + 24 : e.clientX, y = kbd ? r.bottom : e.clientY;
    const app = await defaultApp(en);
    if (view[+el.dataset.i] !== en || !el.isConnected) return; // the list changed meanwhile
    ctx.showCtxMenu(x, y, entryMenu(en, app));
  });
  listEl.addEventListener('dblclick', (e) => {
    const it = e.target.closest('.fb-item'); if (!it || e.target.closest('.fb-exp')) return;
    const en = view[+it.dataset.i];
    if (en.dir) enter(en);
  });
  listEl.addEventListener('keydown', onKey);
  panel.querySelector('.fb-resize').addEventListener('pointerdown', startResize);
  panel.querySelector('.fb-resize').addEventListener('dblclick', () => { width = DEFAULT_W; applyWidth(); ctx.LS.set('files.width', width); });
  addEventListener('resize', () => applyWidth());
  ctx.host.onDirChange((p) => {
    if (!isOpen || !listing || failed || waiting || !samePath(p, listing.path)) return;
    clearTimeout(refreshTimer);
    refreshTimer = setTimeout(() => refresh(), 250);
  });
}

function clampW(w) {
  const room = innerWidth >= 400 ? innerWidth * 0.6 : MAX_W; // the window may not be laid out yet at start-up
  return Math.round(Math.max(MIN_W, Math.min(+w || DEFAULT_W, MAX_W, room)));
}
function applyWidth() {
  const w = clampW(width);
  panel.style.width = w + 'px';
  root.style.setProperty('--files-w', w + 'px');
}
function startResize(e) {
  e.preventDefault();
  const handle = e.currentTarget;
  handle.setPointerCapture(e.pointerId);
  root.classList.add('fb-resizing');
  const move = (ev) => { width = clampW(innerWidth - ev.clientX); applyWidth(); };
  const up = () => {
    handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
    root.classList.remove('fb-resizing');
    ctx.LS.set('files.width', width);
  };
  handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
}

export function opened() { return isOpen; }

export async function show({ focus = false } = {}) {
  if (!isOpen) {
    isOpen = true; panel.hidden = false; applyWidth();
    root.classList.add('files-open');
    toggleBtn?.setAttribute('aria-pressed', 'true');
    ctx.LS.set('files.open', true);
    const cur = ctx.getCurrent();
    lastFollowed = cur?.path || null;
    if (cur && listing && !failed && samePath(listing.path, cur.dir)) { render({ select: cur.path }); watch(); reread(); }
    else await navigate(cur ? cur.dir : (listing?.path ?? ctx.LS.get('files.dir', null) ?? '~'), { select: cur?.path, fallback: true });
  }
  if (focus) listEl.focus({ preventScroll: true });
}

export function hide() {
  if (!isOpen) return;
  // Focus on the body counts too: WebKit doesn't focus a button on click, so after a click on one of
  // the panel's buttons nothing has focus, and the keys wouldn't scroll the document.
  const hadFocus = panel.contains(document.activeElement) || document.activeElement === document.body;
  closeMenu();
  isOpen = false; panel.hidden = true;
  root.classList.remove('files-open');
  toggleBtn?.setAttribute('aria-pressed', 'false');
  ctx.LS.set('files.open', false);
  ctx.host.watchDir(null);
  // Focus must not stay inside the hidden panel: its key handler (Esc, Backspace, arrows) would keep
  // acting on the invisible list.
  if (hadFocus) { document.activeElement.blur(); ctx.focusContent(); }
}

/** Shows the folder browser at `path` (a folder pasted or given to Go to); true if it listed. */
export async function browse(path) {
  await show();
  await navigate(path);
  if (failed) return false;
  listEl.focus({ preventScroll: true });
  return true;
}

/** Called after a document opens: show its folder and highlight it. */
export function follow(doc) {
  if (!isOpen || !doc || samePath(doc.path, lastFollowed)) return;
  lastFollowed = doc.path;
  // a file of a folder open in place is marked where it is
  if (listing && !failed && (samePath(listing.path, doc.dir) || view.some((en) => samePath(en.path, doc.path)))) markCurrent(doc.path);
  else navigate(doc.dir, { select: doc.path });
}

// A folder that takes long to list says so. On a Mac it is mostly macOS asking whether Markly may read Documents, Desktop,
// Downloads or another disk: the list waits for the answer, and the question can be behind the window.
const SLOW = 700;
let waiting = false;
const ASKS = () => (ctx.IS_MAC ? 'macOS may be asking whether Markly can read it. Look for its question, which can be behind this window, or allow Markly in System Settings → Privacy & Security → Files and Folders.' : '');
function renderWaiting(path) {
  waiting = true;
  renderHead(path, false);
  crumbsEl.innerHTML = '';
  view = []; sel = -1;
  listEl.innerHTML = `<div class="fb-empty fb-wait" role="status"><strong>Waiting for this folder…</strong><span>${esc(ASKS())}</span></div>`;
  statusEl.textContent = '';
}

async function navigate(path, { select, keep = false, fallback = false } = {}) {
  const my = ++seq;
  let res = null, err = null;
  const slow = keep ? 0 : setTimeout(() => { if (my === seq) renderWaiting(path); }, SLOW);
  try { res = await ctx.host.listDir(path); } catch (e) { err = e && e.kind ? e : { kind: 'other', message: String(e?.message || e) }; }
  clearTimeout(slow);
  if (my !== seq) return;
  waiting = false;
  if (err && fallback && path !== '~' && path !== '') return navigate('~', { select });
  if (err) {
    failed = { path, kind: err.kind, message: err.message };
    renderError();
    if (!menuEl.hidden) renderMenu();
    return;
  }
  const same = listing && samePath(listing.path, res.path);
  failed = null; listing = res;
  res.all = prepare(res); res.entries = null;
  if (res.path) ctx.LS.set('files.dir', res.path);
  if (!same) open.clear();
  watch();
  render({ select, keep: keep && same });
  reread();
  if (!menuEl.hidden) renderMenu();
}

// ---------------------------------------------------------------- folders open in place
const inPlace = () => listing.all.filter((en) => en.dir && open.has(en.path));
function watch() { if (isOpen && listing) ctx.host.watchDir(listing.path || null, inPlace().map((en) => en.path)); }

/** Reads the first files of folder `en` and shows them, unless it was closed meanwhile or nothing changed. */
async function read(en) {
  let got;
  const slow = setTimeout(() => {
    if (open.get(en.path) !== null) return;
    open.set(en.path, { error: 'Waiting for this folder…', hint: ASKS() });
    if (isOpen && !failed && !waiting) render({ keep: true });
  }, SLOW);
  try {
    const res = await ctx.host.listDir(en.path), all = prepare(res);
    const rank = (f) => (f.kind === 'md' ? 0 : f.kind === 'view' ? 1 : 2);
    got = { files: all.filter((f) => !f.dir).sort((a, b) => rank(a) - rank(b)), dirs: all.filter((f) => f.dir).length, cut: res.truncated };
  } catch (e) { got = { error: e?.kind === 'denied' ? 'No permission to open it' : 'Can’t be opened' }; }
  clearTimeout(slow);
  if (!open.has(en.path)) return;
  const was = open.get(en.path);
  open.set(en.path, got);
  if (isOpen && !failed && !waiting && JSON.stringify(was) !== JSON.stringify(got)) render({ keep: true });
}
function reread() { for (const en of inPlace()) read(en); }

function toggle(en) {
  if (open.delete(en.path)) { if (view[sel]?.up === en.path) sel = view.indexOf(en); render({ keep: true }); }
  else { open.set(en.path, null); render({ keep: true }); read(en); }
  watch();
}

/** The rows under folder `en`: its first files, Markdown on top, then a way into the folder when it has more. */
function rowsOf(en) {
  const got = open.get(en.path);
  if (!got) return [];
  const row = (o) => ({ key: '', sub: true, up: en.path, ...o });
  if (got.error) return [row({ note: true, name: got.error, hint: got.hint })];
  const files = got.files.filter(shows);
  const first = files.slice(0, files.length === FIRST + 1 ? FIRST + 1 : FIRST).map((f) => ({ ...f, sub: true, up: en.path }));
  const left = files.length - first.length, parts = [];
  if (left) parts.push(`${left.toLocaleString('en')}${got.cut ? '+' : ''} ${left === 1 ? 'file' : 'files'}`);
  if (got.dirs) parts.push(`${got.dirs.toLocaleString('en')} ${got.dirs === 1 ? 'folder' : 'folders'}`);
  if (parts.length) first.push(row({ more: true, path: en.path, name: 'See more…', rest: parts.join(', ') }));
  else if (!first.length) first.push(row({ note: true, name: got.files.length ? 'No matching files' : 'Empty' }));
  return first;
}

function refresh() { if (listing) navigate(listing.path, { keep: true }); }

/** Classifies and sorts a listing once; filtering and re-rendering reuse the result. */
function prepare(res) {
  const all = res.entries.map((en) => {
    const e = { name: en.name, path: en.path ?? join(res.path, en.name), dir: en.dir, key: en.name.toLowerCase() };
    if (en.dir) { e.kind = e.icon = res.path === '' ? 'drive' : 'dir'; return e; }
    const t = fileType(en.name);
    e.kind = !t ? 'other' : t.kind === 'md' ? 'md' : 'view';
    e.icon = t ? t.kind : 'other';
    e.type = t ? t.label : null;
    return e;
  });
  return all.sort((a, b) => (b.dir - a.dir) || coll.compare(a.key, b.key) || coll.compare(a.name, b.name));
}

const filtering = () => types.length > 0;
const shows = (en) => en.dir || !types.length || (types[0] === '*' ? en.kind !== 'other' : types.includes(en.type));

function renderHead(path, parentAvailable) {
  pathEl.textContent = path ? `‎${path}‎` : 'This PC'; // LRMs keep the path LTR inside the RTL ellipsis box
  pathEl.title = path || 'This PC';
  copyBtn.disabled = !path;
  upBtn.disabled = !parentAvailable;
}

function titleOf(en) {
  if (en.note) return en.hint || en.name;
  if (en.more) return `Open this folder: ${en.rest} more`;
  return en.kind === 'other' ? `${en.name} — another type: shown if it is text, or as a preview` : en.kind === 'view' ? `${en.name} — ${en.type}` : en.dir ? `${en.name} — double-click to open` : en.name;
}

function render({ select, keep = false } = {}) {
  const prevSel = keep && sel >= 0 ? view[sel]?.path : null;
  const prevTop = listEl.scrollTop;
  const cur = ctx.getCurrent()?.path;
  const all = listing.all;
  const top = filtering() ? all.filter(shows) : all;
  view = open.size ? top.flatMap((en) => (en.dir && open.has(en.path) ? [en, ...rowsOf(en)] : [en])) : top;
  listEl.classList.toggle('has-dirs', !!all[0]?.dir); // folders come first
  renderHead(listing.path, listing.parent != null);
  const cr = listing.crumbs || [];
  crumbsEl.innerHTML = cr.map((c, i) => (i === cr.length - 1
    ? `<span class="fb-crumb here" title="${esc(c.path || c.name)}">${esc(c.name)}</span>`
    : `<button class="fb-crumb" data-path="${esc(c.path)}" title="${esc(c.path || c.name)}">${esc(c.name)}</button>`)).join('<span class="fb-sep">›</span>');
  crumbsEl.scrollLeft = crumbsEl.scrollWidth;
  if (!view.length) {
    listEl.innerHTML = all.length
      ? `<div class="fb-empty">No ${types.length === 1 && types[0] !== '*' ? esc(types[0]) : 'matching'} files in this folder<button class="fb-showall">Show all files</button></div>`
      : '<div class="fb-empty">This folder is empty</div>';
  } else {
    listEl.innerHTML = view.map((en, i) => {
      const cls = `${en.more ? 'more' : en.note ? 'note' : en.kind}${en.sub ? ' sub' : ''}${cur && !en.more && samePath(en.path, cur) ? ' current' : ''}`;
      return `<div class="fb-item ${cls}" role="treeitem" aria-level="${en.sub ? 2 : 1}"${en.dir ? ` aria-expanded="${open.has(en.path)}"` : ''} id="fb-i${i}" data-i="${i}" aria-selected="false" title="${esc(titleOf(en))}">` +
        `${en.dir ? `<span class="fb-exp" title="${open.has(en.path) ? 'Hide its files' : 'Show its first files'}">${CHEVRON}</span>` : ''}${ICONS[en.icon] || ''}<span class="fb-name">${esc(en.name)}</span>${en.more ? `<span class="fb-n">${esc(en.rest)}</span>` : ''}</div>`;
    }).join('');
  }
  const counts = all.reduce((a, en) => { a[en.dir ? 0 : en.kind === 'md' ? 1 : en.kind === 'view' ? 3 : 2]++; return a; }, [0, 0, 0, 0]);
  const parts = [];
  if (counts[0]) parts.push(`${counts[0]} ${listing.path === '' ? (counts[0] === 1 ? 'drive' : 'drives') : (counts[0] === 1 ? 'folder' : 'folders')}`);
  if (filtering()) {
    const files = all.length - counts[0];
    if (files) parts.push(`${top.length - counts[0]} of ${files} ${files === 1 ? 'file' : 'files'} shown`);
  } else {
    if (counts[1]) parts.push(`${counts[1]} Markdown`);
    if (counts[3]) parts.push(`${counts[3]} viewable`);
    if (counts[2]) parts.push(`${counts[2]} other`);
  }
  statusEl.textContent = (parts.join(' · ') || 'Empty') + (listing.truncated ? ' · list cut off' : '');
  sel = -1; typeBuf = '';
  const want = select || prevSel || cur;
  const idx = want ? view.findIndex((en) => samePath(en.path, want)) : -1;
  if (keep) listEl.scrollTop = prevTop;
  else listEl.scrollTop = 0;
  if (idx >= 0) setSel(idx, !keep || !prevSel);
}

function renderError() {
  const { path, kind } = failed;
  renderHead(path, !!path && dirname(path) !== path);
  crumbsEl.innerHTML = '';
  view = []; sel = -1;
  const msg = kind === 'denied' ? 'Markly doesn’t have permission to open this folder.'
    : kind === 'notfound' ? 'This folder doesn’t exist anymore.'
      : 'This folder can’t be opened.';
  listEl.innerHTML = `<div class="fb-empty fb-error"><strong>${msg}</strong><span>${esc(failed.message || '')}</span></div>`;
  statusEl.textContent = '';
}

function markCurrent(path) {
  listEl.querySelectorAll('.fb-item.current').forEach((el) => el.classList.remove('current'));
  const idx = view.findIndex((en) => samePath(en.path, path));
  if (idx >= 0) { listEl.children[idx].classList.add('current'); setSel(idx, true); }
}

function setSel(i, scroll = true) {
  if (!view.length) return;
  i = Math.max(0, Math.min(view.length - 1, i));
  if (sel >= 0 && listEl.children[sel]) { listEl.children[sel].classList.remove('sel'); listEl.children[sel].setAttribute('aria-selected', 'false'); }
  sel = i;
  const el = listEl.children[i];
  el.classList.add('sel'); el.setAttribute('aria-selected', 'true');
  listEl.setAttribute('aria-activedescendant', el.id);
  if (scroll) el.scrollIntoView({ block: 'nearest' });
}

// ---------------------------------------------------------------- file type filter
// A menu under the filter button: every file, the files Markly opens, or any mix of the types
// found in this folder (with counts). The choice is remembered and carries over to other folders.
function updateFilterBtn() {
  const on = filtering();
  filterBtn.classList.toggle('on', on);
  filterBtn.title = !on ? 'Filter by file type' : types[0] === '*' ? 'Showing files Markly opens' : `Showing ${types.join(', ')}`;
}

function setTypes(next) {
  types = next;
  ctx.LS.set('files.types', types);
  updateFilterBtn();
  if (listing && !failed) render({ keep: true });
  if (!menuEl.hidden) renderMenu();
}

function renderMenu() {
  const all = listing && !failed ? listing.all : [];
  const byType = new Map();   // label -> { n, icon }, in list order
  let files = 0, opens = 0;
  for (const en of all) {
    if (en.dir) continue;
    files++;
    if (!en.type) continue;
    opens++;
    const t = byType.get(en.type);
    if (t) t.n++; else byType.set(en.type, { n: 1, icon: en.icon });
  }
  for (const t of types) if (t !== '*' && !byType.has(t)) byType.set(t, { n: 0, icon: 'other' }); // chosen elsewhere, absent here
  const rows = [...byType].sort(([a], [b]) => (b === 'Markdown') - (a === 'Markdown') || coll.compare(a, b));
  const radio = (set, label, n, on) => `<button class="fb-mi" role="menuitemradio" aria-checked="${on}" data-set="${set}">${TICK}<span class="fb-ml">${label}</span><span class="fb-n">${n}</span></button>`;
  menuEl.innerHTML = radio('all', 'All files', files, !types.length) + radio('open', 'Files Markly opens', opens, types[0] === '*') +
    '<div class="fb-mh">Only these types</div>' +
    (rows.length
      ? rows.map(([label, t]) => `<button class="fb-mi fb-type${t.icon === 'md' ? ' md' : ''}${t.n ? '' : ' none'}" role="menuitemcheckbox" aria-checked="${types.includes(label)}" data-type="${esc(label)}"><span class="fb-box">${TICK}</span>${ICONS[t.icon]}<span class="fb-ml">${esc(label)}</span><span class="fb-n">${t.n}</span></button>`).join('')
      : '<div class="fb-mnone">No files Markly opens here</div>');
}

function openMenu() {
  renderMenu();
  menuEl.hidden = false;
  filterBtn.setAttribute('aria-expanded', 'true');
  (menuEl.querySelector('.fb-mi[aria-checked="true"]') || menuEl.querySelector('.fb-mi'))?.focus({ preventScroll: true });
}

function closeMenu(refocus = false) {
  if (menuEl.hidden) return;
  const hadFocus = menuEl.contains(document.activeElement);
  menuEl.hidden = true;
  filterBtn.setAttribute('aria-expanded', 'false');
  if (refocus || hadFocus) filterBtn.focus({ preventScroll: true });
}

function onMenuClick(e) {
  const b = e.target.closest('.fb-mi'); if (!b) return;
  if (b.dataset.set) { setTypes(b.dataset.set === 'open' ? ['*'] : []); closeMenu(true); return; }
  // Picking a type while every file (or every openable file) is shown starts a new selection.
  const t = b.dataset.type;
  const cur = types[0] === '*' ? [] : types;
  setTypes(cur.includes(t) ? cur.filter((x) => x !== t) : [...cur, t]);
  menuEl.querySelector(`.fb-mi[data-type="${CSS.escape(t)}"]`)?.focus({ preventScroll: true }); // the menu was redrawn
}

function onMenuKey(e) {
  const items = [...menuEl.querySelectorAll('.fb-mi')];
  const i = items.indexOf(document.activeElement);
  let handled = true;
  switch (e.key) {
    case 'ArrowDown': items[(i + 1) % items.length]?.focus(); break;
    case 'ArrowUp': items[(i - 1 + items.length) % items.length]?.focus(); break;
    case 'Home': items[0]?.focus(); break;
    case 'End': items[items.length - 1]?.focus(); break;
    case 'Escape': closeMenu(true); break;
    case 'Tab': closeMenu(); handled = false; break;
    default: handled = false;
  }
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}

// ---------------------------------------------------------------- navigation & keys
function enter(en) { navigate(en.path); }

function goUp() {
  if (failed) { const p = dirname(failed.path); if (p && p !== failed.path) navigate(p); return; }
  if (listing && listing.parent != null) navigate(listing.parent, { select: listing.path });
}

async function openEntry(en) {
  const refocus = panel.contains(document.activeElement);
  await ctx.openFile(en.path);
  if (refocus && isOpen) listEl.focus({ preventScroll: true });
}

function activate(i) {
  const en = view[i]; if (!en) return;
  if (en.dir || en.more) enter(en);
  else if (openable(en)) openEntry(en);
}

function onKey(e) {
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'Enter' && ctx.modKey(e) && openable(view[sel] || {})) { ctx.newWindow(view[sel].path); e.preventDefault(); e.stopPropagation(); }
    return;
  }
  const page = Math.max(1, Math.floor(listEl.clientHeight / 30) - 1);
  let handled = true;
  switch (e.key) {
    case 'ArrowDown': setSel(sel < 0 ? 0 : sel + 1); break;
    case 'ArrowUp': if (e.altKey) goUp(); else setSel(sel < 0 ? 0 : sel - 1); break;
    case 'Home': setSel(0); break;
    case 'End': setSel(view.length - 1); break;
    case 'PageDown': setSel(sel + page); break;
    case 'PageUp': setSel(sel - page); break;
    case 'Enter': activate(sel); break;
    // Right shows a folder's first files, and again goes into it; Left goes back the same way
    case 'ArrowRight': if (view[sel]?.dir && !open.has(view[sel].path)) toggle(view[sel]); else if (view[sel]?.dir || view[sel]?.more) enter(view[sel]); else handled = false; break;
    case 'ArrowLeft':
      if (!e.altKey && view[sel]?.sub) { setSel(view.findIndex((en) => en.dir && en.path === view[sel].up)); break; }
      if (!e.altKey && view[sel]?.dir && open.has(view[sel].path)) { toggle(view[sel]); break; }
      // falls through
    case 'Backspace': if (!e.altKey) goUp(); else handled = false; break;
    case 'Escape': ctx.focusContent(); break;
    default:
      if (e.key.length === 1 && !e.altKey && e.key !== ' ') {
        // type-ahead: jump to the next entry starting with the typed letters
        clearTimeout(typeTimer);
        typeBuf += e.key.toLowerCase();
        typeTimer = setTimeout(() => { typeBuf = ''; }, 700);
        const start = typeBuf.length === 1 ? sel + 1 : Math.max(sel, 0);
        for (let k = 0; k < view.length; k++) {
          const i = (start + k) % view.length;
          if (view[i].key.startsWith(typeBuf)) { setSel(i); break; }
        }
      } else handled = false;
  }
  if (handled) { e.preventDefault(); e.stopPropagation(); }
}
