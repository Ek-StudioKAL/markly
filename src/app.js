import './compat.js';
import { host } from './host.js';
import { renderMarkdown, renderMermaid, renderMath, attachSources, highlightCode, sanitizePreview, sanitizeDoc, linkifyUrls, textDirs, textDir, splitLines } from './render.js';
import { resolvePath, splitHash, basename, dirname, isAbsolute } from './path.js';
import { fileType, isMarkdownPath, isViewable } from './filetypes.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;
const content = $('mk-content');
const scroller = $('mk-scroller');
const welcome = $('mk-welcome');
const tocList = $('toc-list');
const ctxMenu = $('ctx-menu');

const LS = {
  get: (k, d) => { try { const v = localStorage.getItem('markly.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set: (k, v) => { try { localStorage.setItem('markly.' + k, JSON.stringify(v)); } catch { /* ignore */ } },
  del: (k) => { try { localStorage.removeItem('markly.' + k); } catch { /* ignore */ } },
};
/** A file's key for what Markly remembers about it (Windows paths ignore case and slash style). */
const fileKey = (p) => (/^([a-z]:|\\\\)/i.test(p) ? p.replace(/\//g, '\\').toLowerCase() : p);

// Links to these are never launched from a document (they could run code).
// Windows, then macOS (bundles, Terminal scripts, installers), then Linux (launchers, scripts, packages).
const UNSAFE_EXT = new RegExp('\\.(' + [
  'exe|com|bat|cmd|msi|msix|msp|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|scr|pif|cpl|msc|jar|lnk|reg|url|appx|appref-ms|application|gadget|inf|scf|sys|dll|ocx|iso|img|vhd|vhdx',
  'app|command|tool|terminal|workflow|action|pkg|mpkg|dmg|scpt|scptd|applescript|webloc|inetloc|fileloc|dylib|kext|prefpane|saver',
  'sh|bash|zsh|csh|ksh|fish|desktop|appimage|run|deb|rpm|flatpakref|snap|so|bin|elf|py|pl|rb',
].join('|') + ')$', 'i');

// macOS shows ⌘ where Windows and Linux show Ctrl (the shortcuts accept either key everywhere).
const IS_MAC = /^Mac/.test(navigator.platform || '') || /Mac OS X/.test(navigator.userAgent);
const THEME_KEY = IS_MAC ? '⇧⌘L' : 'Ctrl+Shift+L';
const COPY_PATH_KEY = IS_MAC ? '⇧⌘C' : 'Ctrl+Shift+C';
const COPY_REF_KEY = IS_MAC ? '⌥⌘C' : 'Ctrl+Alt+C';
const FILES_KEY = IS_MAC ? '⇧⌘E' : 'Ctrl+Shift+E';
const HISTORY_KEY = IS_MAC ? '⇧⌘H' : 'Ctrl+Shift+H';
if (IS_MAC) {
  document.querySelectorAll('[title*="Ctrl+"]').forEach((el) => { el.title = el.title.replace(/Ctrl\+/g, '⌘'); });
  document.querySelectorAll('kbd').forEach((el) => { if (el.textContent === 'Ctrl') el.textContent = '⌘'; });
}

$('btn-files').title = `Folder browser (${FILES_KEY})`;
$('btn-history').title = `File history (${HISTORY_KEY})`;
if (IS_MAC) { $('btn-back').title = 'Back (⌘[)'; $('btn-fwd').title = 'Forward (⌘])'; }

let current = null;               // { path, name, dir }
const back = [], fwd = [];
let shown = false;

// ---------------------------------------------------------------- utilities
let toastTimer;
function toast(msg, ms = 3200) {
  const t = $('mk-toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
function revealWindow() {
  if (shown) return;
  shown = true;
  requestAnimationFrame(() => requestAnimationFrame(() => host.show().catch(() => {})));
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---------------------------------------------------------------- theme
// The shortcut goes round the first three; the menu has them all. (The softer pages are in style.css and theme-init.js.)
const THEMES = ['system', 'light', 'dark'], SOFT = ['sage', 'mist', 'paper'];
const mq = matchMedia('(prefers-color-scheme: dark)');
const savedTheme = () => { const t = localStorage.getItem('markly.theme'); return [...THEMES, ...SOFT].includes(t) ? t : 'system'; };
let themePref = savedTheme();
const title = (s) => s[0].toUpperCase() + s.slice(1);
function isDark() { return themePref === 'dark' || (themePref === 'system' && mq.matches); }
function applyTheme(rerender = true) {
  const before = root.dataset.theme;
  root.dataset.theme = isDark() ? 'dark' : SOFT.includes(themePref) ? themePref : 'light';
  root.dataset.pref = themePref;
  $('btn-theme').title = `Theme: ${title(themePref)} (${THEME_KEY})`;
  if (rerender && before !== root.dataset.theme) refreshMermaid();
}
/** The window's own frame follows: null leaves it to the system. */
const frameTheme = () => host.setTheme(themePref === 'system' ? null : isDark() ? 'dark' : 'light');
function setTheme(t) {
  themePref = t;
  localStorage.setItem('markly.theme', t);
  frameTheme(); applyTheme();
}
const cycleTheme = () => setTheme(THEMES[(THEMES.indexOf(themePref) + 1) % THEMES.length]); // from a softer page: System
function themeMenu() { // each sample is painted by its own theme
  $('theme-menu').innerHTML = `<div class="menu-head">Theme</div><div class="themes">${[...THEMES, ...SOFT].map((t) => `<button data-set="${t}" aria-pressed="${t === themePref}"><i${t === 'system' ? '' : ` data-theme="${t}"`}>Aa</i>${title(t)}</button>`).join('')}</div>`;
}
mq.addEventListener('change', () => { if (themePref === 'system') applyTheme(); });

function refreshMermaid() {
  const blocks = content.querySelectorAll('.mermaid-block');
  if (!blocks.length) return;
  renderMermaid(content, isDark());
}

// ---------------------------------------------------------------- zoom
const ZOOMS = [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3];
let zoom = parseFloat(localStorage.getItem('markly.zoom') || '1') || 1;
function setZoom(z, save = true) {
  zoom = Math.min(3, Math.max(0.5, z));
  root.style.setProperty('--zoom', zoom);
  if (save) localStorage.setItem('markly.zoom', String(zoom));
  $('btn-zoom-reset').textContent = Math.round(zoom * 100) + '%';
}
function stepZoom(dir) {
  if (viewerMod?.zoom(dir)) return; // the graph zooms itself
  const i = ZOOMS.findIndex((z) => z >= zoom - 0.001);
  const idx = dir > 0 ? (ZOOMS[i] > zoom + 0.001 ? i : i + 1) : i - 1;
  setZoom(ZOOMS[Math.min(ZOOMS.length - 1, Math.max(0, idx))]);
}

// ---------------------------------------------------------------- page width
// Normal keeps the readable text column, Wide tables lets tables grow past it, Wide page widens the
// column itself (style.css). Wide tables needs the scroll area's width, which CSS can't see there,
// so only that mode tracks it (a change restyles the whole page).
const WIDTH_NAMES = { normal: 'Normal', tables: 'Wide tables', page: 'Wide page' };
const WIDTHS = Object.keys(WIDTH_NAMES);
const WIDTH_KEY = IS_MAC ? '⇧⌘X' : 'Ctrl+Shift+X';
let widthPref = WIDTHS.includes(localStorage.getItem('markly.width')) ? localStorage.getItem('markly.width') : 'normal';
const setScrollerWidth = (w) => root.style.setProperty('--scroller-w', `${Math.round(w)}px`);
const scrollerWatch = new ResizeObserver(([e]) => setScrollerWidth(e.contentRect.width));
function applyPageWidth() {
  if (widthPref === 'normal') delete root.dataset.width; else root.dataset.width = widthPref;
  if (widthPref === 'tables') { setScrollerWidth(scroller.clientWidth); scrollerWatch.observe(scroller); }
  else { scrollerWatch.disconnect(); root.style.removeProperty('--scroller-w'); }
  $('btn-width').title = `Page width: ${WIDTH_NAMES[widthPref]} (${WIDTH_KEY})`;
}
function cycleWidth() {
  widthPref = WIDTHS[(WIDTHS.indexOf(widthPref) + 1) % WIDTHS.length];
  localStorage.setItem('markly.width', widthPref);
  applyPageWidth();
  toast(`Page width: ${WIDTH_NAMES[widthPref]}`, 1600);
}

// ---------------------------------------------------------------- TOC
function toggleToc(force) {
  const hidden = force === undefined ? !root.classList.contains('toc-hidden') : !force;
  root.classList.toggle('toc-hidden', hidden);
  localStorage.setItem('markly.toc', hidden ? '0' : '1');
}
// Its width: dragged by its edge, remembered (theme-init.js applies it at start-up). Never over half the window (style.css).
const TOC_W = 264, tocEdge = $('toc-resize');
function setTocWidth(w) { root.style.setProperty('--toc-w', `${Math.round(Math.max(180, Math.min(+w || TOC_W, 560, innerWidth / 2)))}px`); }
tocEdge.addEventListener('pointerdown', (e) => {
  if (e.button) return;
  e.preventDefault();
  tocEdge.setPointerCapture(e.pointerId);
  const from = $('mk-toc').getBoundingClientRect(), grip = e.clientX - from.right;
  let moved = false;
  const move = (ev) => { moved = true; root.classList.add('toc-resizing'); setTocWidth(ev.clientX - grip - from.left); };
  const up = () => {
    tocEdge.removeEventListener('pointermove', move); tocEdge.removeEventListener('pointerup', up); tocEdge.removeEventListener('pointercancel', up);
    root.classList.remove('toc-resizing');
    if (moved) LS.set('tocWidth', parseInt(root.style.getPropertyValue('--toc-w'), 10));
  };
  tocEdge.addEventListener('pointermove', move); tocEdge.addEventListener('pointerup', up); tocEdge.addEventListener('pointercancel', up);
});
tocEdge.addEventListener('dblclick', () => { LS.del('tocWidth'); root.style.removeProperty('--toc-w'); });
let headings = [];
function buildToc() {
  headings = [...content.querySelectorAll('h1[id],h2[id],h3[id],h4[id]')].filter((h) => !h.closest('.footnotes, .front-matter'));
  root.classList.toggle('toc-empty', headings.length < 2);
  if (!headings.length) { tocList.innerHTML = ''; return; }
  const minLevel = Math.min(...headings.map((h) => +h.tagName[1]));
  tocList.innerHTML = headings.map((h) => {
    const text = [...h.childNodes].filter((n) => !(n.classList && n.classList.contains('heading-anchor'))).map((n) => n.textContent).join('').trim();
    return `<a href="#${esc(encodeURIComponent(h.id))}" data-id="${esc(h.id)}" class="toc-l${+h.tagName[1] - minLevel + 1}" dir="auto">${esc(text)}</a>`;
  }).join('');
}
let activeId = null;
function updateActiveToc() {
  if (!headings.length) return;
  const top = scroller.getBoundingClientRect().top + 90;
  let active = headings[0];
  for (const h of headings) { if (h.getBoundingClientRect().top <= top) active = h; else break; }
  if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 4) active = headings[headings.length - 1];
  if (active.id === activeId) return;
  activeId = active.id;
  tocList.querySelectorAll('a.active').forEach((a) => a.classList.remove('active'));
  const link = tocList.querySelector(`a[data-id="${CSS.escape(active.id)}"]`);
  if (link) {
    link.classList.add('active');
    const r = link.getBoundingClientRect(), pr = $('mk-toc').getBoundingClientRect();
    if (r.top < pr.top + 40 || r.bottom > pr.bottom - 10) link.scrollIntoView({ block: 'nearest' });
  }
}
let scrollRaf = 0;
scroller.addEventListener('scroll', () => {
  if (scrollRaf) return;
  scrollRaf = requestAnimationFrame(() => { scrollRaf = 0; updateActiveToc(); holdPlace(); });
}, { passive: true });
// When the text gets wider or narrower (a panel opens, closes or is resized, or the window is), the block being read
// stays at the top. The block is noted as the reader scrolls, before the text is laid out again.
const HELD = 'p,li,h1,h2,h3,h4,h5,h6,pre,tr,dt,dd,summary,.vl,.mermaid-block,.math-block';
let held = null, heldWidth = 0, heldTop = -1;
function holdPlace() {
  if (scroller.clientWidth !== heldWidth && heldWidth) return; // laid out anew: the place noted before still counts
  if (held?.el.isConnected && Math.abs(scroller.scrollTop - heldTop) < 1) return; // moved by the code below, not by the reader: noting it again would drift
  heldTop = -1;
  held = null;
  if (scroller.scrollTop < 1 || !current) return;
  const box = scroller.getBoundingClientRect(), c = content.getBoundingClientRect(), x = (Math.max(box.left, c.left) + Math.min(box.right, c.right)) / 2;
  for (let y = box.top + 2; y < Math.min(box.bottom, box.top + 200); y += 14) {
    const el = document.elementFromPoint(x, y)?.closest(HELD);
    if (!el || !content.contains(el)) continue;
    const r = el.getBoundingClientRect();
    // how much of the block is above the top (a share of it, as its height changes), or its distance below
    held = r.top < box.top ? { el, share: (box.top - r.top) / r.height } : { el, gap: r.top - box.top };
    return;
  }
}
new ResizeObserver(() => {
  const w = scroller.clientWidth;
  if (!w || w === heldWidth) return;
  const first = !heldWidth;
  heldWidth = w;
  if (first) return;
  if (held?.el.isConnected) {
    const r = held.el.getBoundingClientRect(), top = scroller.getBoundingClientRect().top;
    scroller.scrollTop += held.share === undefined ? r.top - top - held.gap : r.top - top + held.share * r.height;
    heldTop = scroller.scrollTop;
  }
  updateActiveToc();
}).observe(scroller);
tocList.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-id]');
  if (!a) return;
  e.preventDefault();
  scrollToId(a.dataset.id);
});

function scrollToId(id, smooth = true) {
  if (!id) return false;
  let el = document.getElementById(id);
  if (!el || !content.contains(el)) el = content.querySelector(`[id="${CSS.escape(id)}"], a[name="${CSS.escape(id)}"]`);
  if (!el) return false;
  el.closest('details')?.setAttribute('open', '');
  el.scrollIntoView({ block: 'start', behavior: smooth ? 'smooth' : 'auto' });
  return true;
}

// ⌘ on macOS (Ctrl+click is a right click there), Ctrl elsewhere: open in a new window.
const modKey = (e) => (IS_MAC ? e.metaKey : e.ctrlKey);
const winItem = (path) => ({ icon: 'open', label: 'Open in new window', run: () => newWindow(path) });
// ---------------------------------------------------------------- recent files
function getRecent() { return LS.get('recent', []); }
function addRecent(path) {
  const list = getRecent().filter((p) => p.toLowerCase() !== path.toLowerCase());
  list.unshift(path);
  LS.set('recent', list.slice(0, 12));
}
function removeRecent(path) { LS.set('recent', getRecent().filter((p) => p !== path)); }
function recentHtml(list) {
  return list.map((p) => `<button class="recent-item" data-path="${esc(p)}"><span class="ri-name">${esc(basename(p))}</span><span class="ri-dir">${esc(dirname(p))}</span></button>`).join('');
}
function renderRecentMenu() {
  const list = getRecent();
  $('recent-menu').innerHTML = list.length
    ? `<div class="menu-head">Recent files</div>${recentHtml(list)}<button class="menu-clear" id="recent-clear">Clear list</button>`
    : '<div class="menu-empty">No recent files yet</div>';
}
function renderWelcomeRecent() {
  const list = getRecent().slice(0, 6);
  $('welcome-recent').innerHTML = list.length ? `<div class="wr-head">Recent</div>${recentHtml(list)}` : '';
}
document.addEventListener('click', (e) => {
  const item = e.target.closest('.recent-item');
  if (item) { closeMenus(); (modKey(e) ? newWindow : openFile)(item.dataset.path); return; }
  if (e.target.closest('#recent-clear')) { LS.set('recent', []); renderRecentMenu(); renderWelcomeRecent(); return; }
  if (!e.target.closest('.menu-wrap')) closeMenus();
});
function closeMenus() {
  hideCtxMenu();
  $('recent-menu').hidden = true;
  $('theme-menu').hidden = true;
  $('btn-theme').setAttribute('aria-expanded', 'false');
  copyMenu.hidden = true;
  copyBtn.setAttribute('aria-expanded', 'false');
  $('btn-more').setAttribute('aria-expanded', 'false');
}

// ---------------------------------------------------------------- copy path / content
const copyBtn = $('btn-copy');
const copyMenu = $('copy-menu');
$('copy-path-key').textContent = COPY_PATH_KEY;
$('copy-ref-key').textContent = COPY_REF_KEY;
let copyMenuRange = null; // the selection when the menu opened (clicking the menu may clear it)
function countLines(text) {
  if (!text) return 0;
  let n = 1;
  for (let i = text.indexOf('\n'); i !== -1; i = text.indexOf('\n', i + 1)) n++;
  return text.endsWith('\n') ? n - 1 : n;
}
function toggleCopyMenu() {
  const open = copyMenu.hidden && !!current;
  closeMenus();
  if (!open) return;
  const lines = countLines(current.content);
  $('copy-path-sub').textContent = current.path;
  copyMenuRange = selectionRange();
  $('copy-ref-sub').textContent = copyMenuRange ? 'The selected text, with its lines' : 'The top of the window, with its lines';
  refs().then((m) => { const r = !copyMenu.hidden && m.reference({ range: copyMenuRange }); if (r) $('copy-ref-sub').textContent = r.label; });
  const what = current.view ? `${current.view.label} file` : 'Markdown source';
  $('copy-content-sub').textContent = `${what} · ${lines.toLocaleString()} ${lines === 1 ? 'line' : 'lines'}`;
  const extra = current.view && viewerMod?.copyExtra();
  $('copy-formatted').hidden = !extra;
  if (extra) { $('copy-formatted').querySelector('.ci-label').textContent = extra.label; $('copy-formatted-sub').textContent = `As shown · ${plural(countLines(extra.text), 'line')}`; }
  copyMenu.hidden = false;
  copyBtn.setAttribute('aria-expanded', 'true');
}
async function writeClipboard(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch {
    // Fallbacks for web views that refuse the async clipboard API: native (macOS), then the old way.
    try { await host.copyText(text); return true; } catch { /* not on this system */ }
    const prev = document.activeElement;
    const ta = document.createElement('textarea');
    ta.value = text; ta.readOnly = true;
    ta.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;';
    document.body.appendChild(ta); ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* unsupported */ }
    ta.remove();
    if (prev && prev.focus) prev.focus({ preventScroll: true });
    return ok;
  }
}
let copyDoneTimer;
// kind 'path': the file's full path as the OS reports it (native separators);
// kind 'content': the Markdown source as read from disk (kept current by auto-reload).
async function copyFromDoc(kind) {
  closeMenus();
  if (!current) return;
  const text = kind === 'path' ? current.path : kind === 'formatted' ? viewerMod?.copyExtra()?.text : current.content;
  if (text == null) return;
  const ok = await writeClipboard(text);
  if (!ok) { toast("Couldn't copy to the clipboard"); return; }
  copyBtn.classList.add('done');
  clearTimeout(copyDoneTimer);
  copyDoneTimer = setTimeout(() => copyBtn.classList.remove('done'), 1400);
  toast(kind === 'path' ? 'Copied path' : kind === 'formatted' ? viewerMod.copyExtra().done : current.view ? 'Copied file content' : 'Copied Markdown source', 1600);
}
copyBtn.onclick = (e) => { e.stopPropagation(); toggleCopyMenu(); };
$('copy-path').onclick = () => copyFromDoc('path');
$('copy-content').onclick = () => copyFromDoc('content');
$('copy-formatted').onclick = () => copyFromDoc('formatted');
$('copy-ref').onclick = () => copyReference({ range: copyMenuRange });

// ---------------------------------------------------------------- copy reference (lazy)
// The file, the lines and a quote of the selection or a spot, to point an agent at it (ref.js).
// It is loaded ahead (a little after a document is shown, or when a menu opens), so the copy happens
// right in the click or key press: WebKit only lets a page write to the clipboard then.
let refP = null, refMod = null;
const zoomReset = () => viewerMod?.zoom(0) || setZoom(1);

function refs() {
  refP ||= import('./ref.js').then((m) => {
    m.init({
      content, scroller, toast, getCurrent: () => current, getGit: () => gitInfo, formattedText: () => viewerMod?.formattedText() ?? null,
      openFile, closeFind, focusContent: () => scroller.focus({ preventScroll: true }), resolvePath, isAbsolute, dirname,
      listDir: (p) => host.listDir(p), showFolder: (p) => loadFiles().then((f) => f.browse(p)),
    });
    refMod = m;
    return m;
  });
  return refP;
}
/** The selection in the document, or null. */
function selectionRange() {
  const sel = getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return null;
  const r = sel.getRangeAt(0);
  return content.contains(r.commonAncestorContainer) ? r.cloneRange() : null;
}
/** Copies the reference to `range`, else to the spot at `el` (x, y), else to the top of the window. */
async function copyReference(opts = {}) {
  closeMenus();
  if (!current) return;
  const ref = (refMod || (await refs())).reference(opts);
  if (!ref) { toast('There is nothing to reference here', 1600); return; }
  if (!(await writeClipboard(ref.text))) { toast("Couldn't copy to the clipboard"); return; }
  toast(`Copied reference · ${ref.label}`, 2200);
}

// ---------------------------------------------------------------- text, code & data files (lazy)
let viewerP = null, viewerMod = null;
function loadViewer() {
  viewerP ||= import('./viewer.js').then(async (m) => {
    await m.init({
      LS, highlightCode, splitLines, sanitizePreview, sanitizeDoc, linkifyUrls, renderMarkdown, attachSources, renderMath, renderDiagrams: (el) => renderMermaid(el, isDark()), textDirs, assetUrl: host.assetUrl, seg, fmtSize, focusContent: () => scroller.focus({ preventScroll: true }),
      host, toast, IS_MAC, unsafe: (path) => UNSAFE_EXT.test(path), revealLabel: IS_MAC ? 'Show in Finder' : /^Win/.test(navigator.platform) ? 'Show in Explorer' : 'Show in file manager',
      reopen: (how) => openFile(current.path, { how: { ...current.how, ...how }, history: false }), // the same file, opened another way
      WHOLE, // the largest text file read whole
      copy: copyText, status: () => showStatus(), find: () => openFind(), open: openExternal, // for the graph
      contents: () => { buildToc(); updateActiveToc(); }, // a PDF's outline, read after it is shown
      changed: () => { wrapButtons(); showTools(); if (findState.open && findState.query) runFind(findState.query, false); marksMod?.refresh(); },
    });
    viewerMod = m;
    return m;
  });
  return viewerP;
}

// ---------------------------------------------------------------- folder browser (lazy)
let filesP = null;
function loadFiles() {
  filesP ||= import('./files.js').then(async (m) => {
    await m.init({
      host, LS, toast, fileType, dirname, IS_MAC, modKey, newWindow, winItem, showCtxMenu,
      unsafe: (path) => UNSAFE_EXT.test(path),
      openFile: (p) => openFile(p),
      getCurrent: () => current,
      copyText: writeClipboard,
      focusContent: () => scroller.focus({ preventScroll: true }),
    });
    return m;
  });
  return filesP;
}
async function toggleFiles(force, opts = {}) {
  const want = force ?? !root.classList.contains('files-open');
  if (!want) { if (filesP) (await filesP).hide(); return; }
  (await loadFiles()).show(opts);
}
$('btn-files').onclick = () => toggleFiles();

// ---------------------------------------------------------------- file history (lazy)
// Whether the open file is tracked by git is checked after the document is on screen (a quick
// look for a .git folder, then one `git ls-files` off the UI thread); the History button only
// appears for tracked files. The history view itself is loaded on first use.
const historyBtn = $('btn-history');
let gitInfo = null, gitSeq = 0;
let historyP = null;
function loadHistory() {
  historyP ||= import('./history.js').then(async (m) => {
    await m.init({
      host, LS, toast, IS_MAC,
      getCurrent: () => current,
      copyText: writeClipboard,
      focusContent: () => scroller.focus({ preventScroll: true }),
      showRevision: (content, rev) => current && openFile(current.path, { revision: { ...rev, content }, history: false }),
      returnToCurrent: () => current && openFile(current.path, { history: false, top: 0 }),
    });
    m.setFile(gitInfo);
    return m;
  });
  return historyP;
}
function checkGit(path) {
  const seq = ++gitSeq;
  setTimeout(async () => {
    let info = null;
    try { info = await host.gitInfo(path); } catch { /* not a repository */ }
    if (seq !== gitSeq) return;
    gitInfo = info;
    historyBtn.hidden = !info;
    fitTools();
    if (historyP) historyP.then((m) => m.setFile(info));
  }, 0);
}
async function toggleHistory(force) {
  if (!gitInfo) { if (force !== false && current) toast('History is available for files tracked in a Git repository'); return; }
  const m = await loadHistory();
  const want = force ?? !m.opened();
  if (want) m.show(); else m.hide();
}
historyBtn.onclick = () => toggleHistory();

// ---------------------------------------------------------------- pins & highlights (lazy)
// Loaded on first use, or when opening a file that has pins or highlights.
const PIN_KEY = IS_MAC ? '⌘F2' : 'Ctrl+F2';
let marksP = null, marksMod = null;
function loadMarks() {
  marksP ||= import('./marks.js').then(async (m) => {
    await m.init({
      LS, toast, fileKey, hasHighlights, root, content, scroller, list: $('mk-marks'),
      keys: { pin: PIN_KEY, next: 'F2' },
      focusContent: () => scroller.focus({ preventScroll: true }),
    });
    marksMod = m;
    return m;
  });
  return marksP;
}
/** The marks module, showing the open file's pins and highlights. */
async function marks() {
  const had = !!marksMod;
  const m = await loadMarks();
  if (!had) m.docShown(current);
  return m;
}
function showMarks(doc) {
  if (doc?.source) doc = null; // pins and highlights are places in the rendered document
  if (marksMod) marksMod.docShown(doc);
  else if (doc && !doc.revision && LS.get('marks.' + fileKey(doc.path), null)) marks();
}

// ---------------------------------------------------------------- reading position
// Where each file was last read: the heading at the top of the window and how far past it, so
// opening the file again continues there, even after edits above it. Kept for the latest files.
const READ_MAX = 300;
let readTimer = 0;
function readSpot() {
  const top = scroller.getBoundingClientRect().top;
  let h = null;
  for (const x of headings) { if (x.getBoundingClientRect().top <= top + 4) h = x; else break; }
  return h ? { top: scroller.scrollTop, h: h.id, d: Math.round(top - h.getBoundingClientRect().top) } : { top: scroller.scrollTop };
}
function saveReading() {
  clearTimeout(readTimer); readTimer = 0;
  if (!current || current.revision || current.source) return;
  const all = LS.get('read', {}), k = fileKey(current.path);
  delete all[k];
  if (scroller.scrollTop > 40) all[k] = { ...readSpot(), t: Date.now() };
  const keys = Object.keys(all);
  if (keys.length > READ_MAX) keys.sort((a, b) => all[b].t - all[a].t).slice(READ_MAX).forEach((x) => delete all[x]);
  LS.set('read', all);
}
function goToSpot(s) {
  const h = s.h && headings.find((x) => x.id === s.h);
  if (h) scroller.scrollTop += h.getBoundingClientRect().top - scroller.getBoundingClientRect().top + s.d;
  else scroller.scrollTop = s.top;
}
scroller.addEventListener('scroll', () => { clearTimeout(readTimer); readTimer = setTimeout(saveReading, 400); }, { passive: true });
addEventListener('pagehide', saveReading);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveReading(); });

// ---------------------------------------------------------------- loading & rendering
function showWelcome() {
  saveReading();
  current = null;
  host.setCurrent(null);
  marksMod?.docShown(null);
  copyBtn.disabled = true;
  closeMenus();
  updateNav();
  content.innerHTML = '';
  welcome.hidden = false;
  root.classList.add('no-doc');
  $('doc-title').querySelector('.doc-name').textContent = 'Markly';
  $('doc-dir').textContent = '';
  host.setTitle('Markly');
  renderWelcomeRecent();
  revealWindow();
}

// Files from this size on are opened only after asking; their beginning is this long.
const MB = 1024 * 1024, ASK = 10 * MB, START = 2 * MB, WHOLE = 64 * MB;

/**
 * Reads a file and settles its type (`doc.type`): from its name or, when that says nothing or turns out
 * wrong, from what is in it. A file that can't be shown, or is large and wasn't asked for, comes with
 * `doc.card` instead (card.js). `how`: { as: an extension to go by, load: 'whole' | 'start' | 'end', force: as text }
 */
async function readFile(path, how) {
  const named = how.force ? null : fileType(how.as ? `x.${how.as}` : path);
  const ask = named?.ask ?? named?.max ?? ASK;
  let doc;
  if (named?.max) {
    doc = await host.readBinary(path, how.load === 'whole' ? named.max : Math.min(ask, named.max));
    doc.type = named;
    if (doc.tooLarge && doc.size <= named.max) doc.card = { kind: 'large', label: named.label, whole: true, picture: true }; // larger still: office.js says so
    return doc;
  }
  if (named?.kind === 'image') {
    doc = await host.read(path, { probe: true });
    doc.type = named; doc.encoding = null;
    if (doc.size > ask && !how.load) doc.card = { kind: 'large', label: named.label, whole: true, picture: true };
    return doc;
  }
  doc = await host.read(path, { max: how.load === 'whole' ? WHOLE : ASK, ...((how.load === 'start' || how.load === 'end') && { start: START, end: how.load === 'end' }), force: !!how.force });
  doc.type = named || { kind: 'text', label: 'Text', ext: '', mono: !!how.force };
  if (how.force || (named && !doc.binary && !doc.tooLarge)) return doc;
  // The name is no help: look inside.
  const { sniffBytes, sniffText } = await import('./sniff.js');
  const head = doc.head && Uint8Array.from(doc.head);
  const found = doc.binary ? sniffBytes(head, doc.name) : null;
  const ext = found ? found.ext : named ? null : sniffText(head ? new TextDecoder().decode(head) : doc.content);
  const type = ext && fileType(`x.${ext}`);
  if (type && (type.max || type.kind === 'image') && !how.as) return readFile(path, { ...how, as: ext });
  if (type) doc.type = type;
  if (doc.binary) doc.card = { kind: 'binary', found, text: found.unknown };
  else if (doc.tooLarge) doc.card = { kind: 'large', label: doc.type.label, whole: doc.size <= WHOLE, start: true, max: WHOLE };
  return doc;
}

let loadSeq = 0;
async function openFile(path, opts = {}) {
  const { hash = '', keepScroll = false, history = true, silent = false } = opts;
  const seq = ++loadSeq;
  // How the file on screen was opened (its beginning only, as another type, …) holds when it is read again.
  const how = opts.how || (!opts.revision && current?.path === path ? current.how : null) || {};
  let doc;
  try {
    // A revision (file history) is the given content shown under the same file.
    doc = opts.revision && current ? { ...current, content: opts.revision.content, revision: opts.revision, size: undefined, binary: false } : await readFile(path, how);
  } catch (err) {
    if (silent) throw err;
    if (seq !== loadSeq) return false;
    toast(String(err?.message || err));
    if (!keepScroll) removeRecent(path);
    if (!current) showWelcome();
    return false;
  }
  if (seq !== loadSeq) return false;
  const t0 = performance.now();
  // Anything that isn't Markdown (or isn't text at all) goes to the lazily loaded viewer.
  const type = doc.type;
  doc.how = how;
  if (doc.revision && /^(image|pdf)$/.test(type.kind)) doc.card = { kind: 'error', title: "Can't show this version", message: 'Markly shows pictures and PDFs as they are now, not earlier versions of them.', label: type.label };
  doc.md = type.kind === 'md' && !doc.card && !doc.partial && doc.content.length <= 5 * MB; // longer ones are shown as written
  doc.source = !doc.md ? false : doc.path === sourcePath; // Markdown as written
  doc.view = doc.md && !doc.source ? null : type.kind === 'md' ? { ...type, kind: 'code', lang: 'markdown' } : type;
  // Rendering may first fetch the highlight.js grammars / YAML parser the document needs.
  const rendered = doc.view
    ? { html: await (await loadViewer()).render(doc, doc.view) }
    : await renderMarkdown(doc.content, { baseDir: doc.dir, assetUrl: host.assetUrl });
  if (seq !== loadSeq) return false; // a newer open/reload superseded this one
  if (!doc.view && viewerMod) viewerMod.clear();
  if (!doc.source) sourcePath = '';

  const wasRevision = !!current?.revision;
  if (history && current && current.path !== doc.path) { back.push({ path: current.path, top: scroller.scrollTop }); fwd.length = 0; }
  const prevTop = scroller.scrollTop;
  const samePath = current && current.path === doc.path;
  if (!samePath) saveReading(); // the file being left, while it is still on screen
  current = doc;
  if (!samePath) host.setCurrent(doc.path);
  copyBtn.disabled = !!doc.card;

  delete document.body.dataset.ready;
  content.innerHTML = rendered.html;
  if (!doc.view) { attachSources(content, rendered.sources); postProcess(); } else viewerMod.shown(content);
  wrapButtons();
  welcome.hidden = true;
  root.classList.remove('no-doc');
  $('doc-title').querySelector('.doc-name').textContent = doc.name;
  $('doc-dir').textContent = doc.dir;
  $('doc-title').title = doc.path;
  host.setTitle(`${doc.name} — Markly`);
  if (!doc.revision) addRecent(doc.path);
  if (filesP) filesP.then((m) => m.follow(doc));
  if (!samePath) { host.watch(doc.path); historyBtn.hidden = true; gitInfo = null; checkGit(doc.path); }
  else if (!doc.revision && historyP) historyP.then((m) => m.refresh());
  if (historyP && (doc.revision || wasRevision)) historyP.then((m) => m.docShown(doc));

  // All DOM writes (TOC included) happen before the first layout read, so the browser lays the
  // new document out once instead of twice.
  buildToc();
  showMarks(doc);
  showTools();
  updateNav();
  // A file opened anew continues where it was last read (not when a link or Back/Forward opens it).
  const spot = !keepScroll && !hash && opts.top === undefined && opts.resume !== false && !samePath && !doc.revision && LS.get('read', {})[fileKey(doc.path)];
  let spotTop = -1;
  if (keepScroll || (samePath && !hash && opts.reload)) scroller.scrollTop = prevTop;
  else if (hash && scrollToId(hash, false)) { /* at the anchor */ }
  else if (opts.line) goToLine(opts.line);
  else if (spot) { goToSpot(spot); spotTop = scroller.scrollTop; toast('Continuing where you left off · Home goes to the top', 2600); }
  else if (doc.tail && opts.top === undefined) scroller.scrollTop = scroller.scrollHeight; // the end of a file: at its last line
  else scroller.scrollTop = opts.top || 0;
  updateActiveToc();
  if (findState.open && findState.query) runFind(findState.query, false);
  revealWindow();
  scroller.focus({ preventScroll: true });
  Promise.all(doc.view ? [] : [renderMath(content), renderMermaid(content, isDark())])
    .catch((e) => console.error(e))
    .finally(() => {
      if (seq !== loadSeq) return;
      if (keepScroll) scroller.scrollTop = prevTop;
      else if (opts.line) goToLine(opts.line);
      else if (spot && scroller.scrollTop === spotTop) goToSpot(spot); // math and diagrams moved it
      marksMod?.refresh();
      updateActiveToc(); holdPlace();
      document.body.dataset.ready = '1';
    });
  if (!refP) setTimeout(refs, 1500); // Copy reference, ready for its shortcut
  window.__marklyRenderMs = performance.now() - t0;
  return true;
}

// Right-to-left text. A block of text takes the direction of its own first letter (dir="auto"). A list,
// list item, quote or callout takes that of the first letter of all the text in it: with dir="auto"
// it would skip the paragraphs inside it (they have a dir of their own), so a Hebrew list with blank
// lines between its items, or a Hebrew quote of several paragraphs, kept its numbers or its bar on
// the left. Code, math and diagrams don't count, nor does a callout's title ("Note"), which follows
// its callout. One with no letters at all follows the block it is in.
const TEXT_BLOCKS = 'p:not(.markdown-alert-title),h1,h2,h3,h4,h5,h6,td,th,table,dt,summary,figcaption';
const CONTAINERS = 'li,ul,ol,dd,blockquote,.markdown-alert';
const NOT_TEXT = 'pre,.code-block,[data-tex],.katex,.mermaid-block,svg,.markdown-alert-title';
function firstLetterDir(root) {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 3 ? NodeFilter.FILTER_ACCEPT : n.matches(NOT_TEXT) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_SKIP),
  });
  for (let n; (n = walk.nextNode());) { const d = textDir(n.data); if (d) return d; }
  return '';
}

function postProcess() {
  content.querySelectorAll(CONTAINERS).forEach((el) => {
    const d = !el.hasAttribute('dir') && firstLetterDir(el);
    if (d) el.setAttribute('dir', d);
  });
  content.querySelectorAll(TEXT_BLOCKS).forEach((el) => { if (!el.hasAttribute('dir')) el.setAttribute('dir', 'auto'); });
  // The tooltip always shows where a link really goes (its text can say anything), after the
  // author's own title when there is one.
  content.querySelectorAll('a[href]').forEach((a) => {
    const h = a.getAttribute('href');
    if (EXTERNAL.test(h)) a.classList.add('external');
    if (!h.startsWith('#')) a.title = a.title && a.title !== h ? `${a.title}\n${h}` : h;
  });
  content.querySelectorAll('img').forEach((img) => {
    img.addEventListener('error', async () => {
      const local = img.dataset.localSrc;
      if (local && !img.dataset.fallback) {
        img.dataset.fallback = '1';
        try { img.src = await host.readImage(local); return; } catch { /* fall through */ }
      }
      img.classList.add('img-broken');
    });
  });
}

async function pickAndOpen() {
  try { const p = await host.pickFile(); if (p) openFile(p); } catch (e) { toast(String(e?.message || e)); }
}

const newWindow = (path) => host.openWindow(path).catch((e) => toast(String(e?.message || e)));

function goBack() {
  const prev = back.pop(); if (!prev || !current) return;
  fwd.push({ path: current.path, top: scroller.scrollTop });
  openFile(prev.path, { history: false, top: prev.top });
}
function goForward() {
  const next = fwd.pop(); if (!next || !current) return;
  back.push({ path: current.path, top: scroller.scrollTop });
  openFile(next.path, { history: false, top: next.top });
}

// ---------------------------------------------------------------- links & copy
/** Opens a web, mail or phone link with the system's default app (browser, mail client, …). */
const openExternal = (url) => host.openExternal(url).catch((err) => toast(String(err?.message || err)));
const EXTERNAL = /^(https?:|mailto:|tel:)/i;
/** The web, mail or phone address of the document link or bare URL at `el`, or null. */
function externalUrl(el) {
  const a = el.closest('#mk-content a[href]');
  if (a) return EXTERNAL.test(a.getAttribute('href')) ? a.getAttribute('href') : null;
  return el.closest('#mk-content .bare-url')?.dataset.url || null;
}
/** The viewable file a document link points to (without its #heading), or null. */
function fileLink(el) {
  const h = current && el.closest('#mk-content a[href]')?.getAttribute('href');
  const p = h && !EXTERNAL.test(h) && splitHash(h)[0];
  const t = p && resolvePath(current.dir, p);
  return t && isViewable(t) ? t : null;
}
// Long lines in code blocks: wrapped or scrolled sideways. Code follows "Wrap long lines" of code files; plain text
// (.plain, render.js) has a choice of its own, and wraps until told not to. One choice for all blocks of a kind.
const WRAP_KEYS = { code: ['view.wrap', false], plain: ['view.wrapPlain', true] };
const wrapKind = (block) => (block.classList.contains('plain') ? 'plain' : 'code');
const wrapped = (kind) => { const [key, or] = WRAP_KEYS[kind], v = LS.get(key); return v == null ? or : v === '1'; };
function wrapButtons() {
  const on = { code: wrapped('code'), plain: wrapped('plain') };
  let boxed = false;
  for (const k of ['code', 'plain']) content.classList.toggle(`wrap-${k}`, on[k]);
  for (const head of content.querySelectorAll('.code-head')) {
    let b = head.querySelector('.code-wrap');
    if (!b) {
      b = document.createElement('button');
      b.type = 'button'; b.className = 'code-wrap'; b.title = 'Wrap long lines'; b.setAttribute('aria-label', 'Wrap long lines');
      b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h16M4 12h13a3 3 0 0 1 0 6h-4M15 15.5 12.5 18l2.5 2.5M4 18h5"/></svg>';
      head.querySelector('.code-copy')?.before(b);
    }
    const kind = wrapKind(head.parentElement), code = head.parentElement.querySelector('pre code');
    b.setAttribute('aria-pressed', on[kind]);
    if (on[kind] && code && !code.dataset.lines) { // a box for each line, the first time it wraps; the text stays the same
      code.dataset.lines = '1';
      const end = code.textContent.endsWith('\n') ? '\n' : '';
      code.innerHTML = splitLines(code.innerHTML).map((l) => (!l || l.startsWith('<span class="code-line"') ? l : `<span class="cl">${l}</span>`)).join('\n') + end;
      boxed = true;
    }
  }
  return boxed;
}
content.addEventListener('click', async (e) => {
  if (viewerMod && e.target.closest('.vw-sort, [data-card], .vw-part [data-seg]')) { viewerMod.click(e, content); return; }
  const wrap = e.target.closest('.code-wrap');
  if (wrap) {
    const kind = wrapKind(wrap.closest('.code-block')), top = wrap.getBoundingClientRect().top;
    LS.set(WRAP_KEYS[kind][0], wrapped(kind) ? '0' : '1');
    if (wrapButtons()) { marksMod?.refresh(); if (findState.open && findState.query) runFind(findState.query, false); } // their text was replaced
    scroller.scrollTop += wrap.getBoundingClientRect().top - top; // the block stays under the pointer
    updateActiveToc();
    return;
  }
  const copy = e.target.closest('.code-copy');
  if (copy) {
    const code = copy.closest('.code-block')?.querySelector('code');
    if (!code) return;
    try { await navigator.clipboard.writeText(code.textContent); }
    catch {
      const r = document.createRange(); r.selectNodeContents(code);
      const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.execCommand('copy'); s.removeAllRanges();
    }
    copy.textContent = 'Copied'; copy.classList.add('done');
    setTimeout(() => { copy.textContent = 'Copy'; copy.classList.remove('done'); }, 1400);
    return;
  }
  const a = e.target.closest('a[href]');
  if (!a) {
    // URLs in code and plain text open with Ctrl+click (⌘ on macOS): a plain click still selects text.
    const u = e.target.closest('.bare-url');
    if (u && (e.ctrlKey || e.metaKey)) openExternal(u.dataset.url);
    return;
  }
  e.preventDefault();
  const href = a.getAttribute('href');
  if (href.startsWith('#')) { scrollToId(decodeURIComponent(href.slice(1))); return; }
  if (EXTERNAL.test(href)) { openExternal(href); return; }
  if (!current) return;
  const [p, hash] = splitHash(href);
  const target = p ? resolvePath(current.dir, p) : current.path;
  if (!p) { scrollToId(hash); return; }
  if (isViewable(target)) { if (modKey(e)) newWindow(target); else openFile(target, { hash, resume: false }); } // a new window has no #heading
  else if (UNSAFE_EXT.test(target)) toast(`Blocked: Markly won't launch programs or scripts from documents (${basename(target)})`, 4500);
  else host.openPath(target).catch((err) => toast(`Could not open ${basename(target)}: ${err}`));
});
// Middle-click opens web links and bare URLs in the browser, links to viewable files in a new window.
content.addEventListener('mousedown', (e) => { if (e.button === 1 && e.target.closest('a[href], .bare-url')) e.preventDefault(); }); // no autoscroll
document.addEventListener('auxclick', (e) => {
  const ri = e.button === 1 && e.target.closest('.recent-item');
  if (ri) { closeMenus(); newWindow(ri.dataset.path); return; }
  if (!e.target.closest('a, .bare-url')) return;
  e.preventDefault();
  let url = e.button === 1 && externalUrl(e.target);
  if (url) openExternal(url);
  else if (e.button === 1 && (url = fileLink(e.target))) newWindow(url);
});
// Holding Ctrl (⌘) shows bare URLs as links; the hint is added on first hover, not to every span.
const modHeld = (e) => root.classList.toggle('mod-held', e.ctrlKey || e.metaKey);
document.addEventListener('keydown', modHeld);
document.addEventListener('keyup', modHeld);
window.addEventListener('blur', () => root.classList.remove('mod-held'));
content.addEventListener('mouseover', (e) => {
  const u = !e.target.closest('a[href]') && e.target.closest('.bare-url');
  if (!u) return;
  modHeld(e);
  u.title ||= `${IS_MAC ? '⌘-click' : 'Ctrl+click'} to open in your browser`;
});

// ---------------------------------------------------------------- right-click menu
// Selected text: copy it, search the web for it (or open it, when it is a web address), highlight
// it. A web link or a URL in code: open it or copy its address. Anywhere in the file: pin the spot.
const SEARCH_URL = 'https://www.google.com/search?q=';
const CTX_ICONS = {
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2.2"/><path d="M15.5 8.5V6.2A2.2 2.2 0 0 0 13.3 4H6.2A2.2 2.2 0 0 0 4 6.2v7.1a2.2 2.2 0 0 0 2.2 2.2h2.3"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  open: '<path d="M14 4h6v6M20 4l-9 9"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  pin: '<path d="M9.5 3.5h5l-.8 5.6 3.3 3.4H7l3.3-3.4z"/><path d="M12 12.5V20"/>',
  highlight: '<path d="m14.5 5 4.5 4.5-7.5 7.5H7v-4.5z"/><path d="M4 20.5h16"/>',
  ref: '<path d="M12 20.5s-6-5.4-6-10.5a6 6 0 0 1 12 0c0 5.1-6 10.5-6 10.5z"/><circle cx="12" cy="10" r="2.2"/>',
};
const shorten = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
/** The web address a selection consists of (adding https:// to "www." names), or null. */
function selectionUrl(text) {
  if (!/^(https?:\/\/|www\.)\S+$/i.test(text)) return null;
  const url = /^www\./i.test(text) ? 'https://' + text : text;
  return url.replace(/[.,;:!?]+$/, '');
}
async function copyText(text, done) {
  toast((await writeClipboard(text)) ? done : "Couldn't copy to the clipboard", 1600);
}
let ctxRun = [], ctxBack = null; // what the items do, and what had the focus before the menu
/** Hides the menu. The focus it held goes back to where it was, so the keys work there again. */
function hideCtxMenu() {
  const back = ctxMenu.contains(document.activeElement) && ctxBack;
  ctxMenu.hidden = true;
  ctxBack = null;
  if (back?.isConnected) back.focus({ preventScroll: true });
}
function showCtxMenu(x, y, groups) {
  closeMenus();
  ctxBack = document.activeElement;
  ctxRun = [];
  ctxMenu.innerHTML = groups.filter((g) => g.length).map((g) => g.map((it) => {
    ctxRun.push(it.run);
    return `<button class="copy-item" role="menuitem" data-i="${ctxRun.length - 1}"><svg viewBox="0 0 24 24">${it.svg || CTX_ICONS[it.icon]}</svg>` +
      `<span class="ci-text"><span class="ci-label">${esc(it.label)}</span>${it.sub ? `<span class="ci-sub">${esc(it.sub)}</span>` : ''}</span>` +
      `${it.key ? `<span class="ci-key">${it.key}</span>` : ''}</button>`;
  }).join('')).join('<div class="menu-sep" role="separator"></div>');
  ctxMenu.hidden = false;
  const r = ctxMenu.getBoundingClientRect();
  ctxMenu.style.left = `${Math.max(4, Math.min(x, innerWidth - r.width - 4))}px`;
  ctxMenu.style.top = `${Math.max(4, y + r.height > innerHeight - 4 ? y - r.height : y)}px`;
  ctxMenu.querySelector('button').focus({ preventScroll: true });
}
ctxMenu.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-i]');
  if (!b) return;
  e.stopPropagation();
  const run = ctxRun[+b.dataset.i];
  closeMenus();
  run();
});
document.addEventListener('contextmenu', (e) => {
  if (e.target.closest('input')) return;
  e.preventDefault();
  if (e.target.closest('#ctx-menu')) return;
  const gm = viewerMod?.menu(e.target); // a box in the graph
  if (gm) { showCtxMenu(e.clientX, e.clientY, [gm]); return; }
  const ri = e.target.closest('.recent-item');
  const fl = fileLink(e.target);
  const sel = getSelection()?.toString().trim() || '';
  const link = externalUrl(e.target);
  const selUrl = selectionUrl(sel);
  // Pins and highlights belong to the file itself, not to an earlier version from its history, nor to its source.
  const inFile = current && !current.revision && !current.source && e.target.closest('#mk-content');
  const at = (inFile && marksMod?.menuState(e.clientX, e.clientY)) || {};
  const groups = [[], [], []];
  // Copy reference: also in an earlier version from the file history.
  const canRef = current && e.target.closest('#mk-content');
  const selRange = canRef && sel ? selectionRange() : null;
  if (canRef) refs();
  if (sel) {
    groups[0].push({ icon: 'copy', label: 'Copy', run: () => copyText(sel, 'Copied') });
    if (selRange) groups[0].push({ icon: 'ref', label: 'Copy reference', key: COPY_REF_KEY, run: () => copyReference({ range: selRange }) });
    if (selUrl) groups[0].push({ icon: 'open', label: 'Open in browser', sub: selUrl, run: () => openExternal(selUrl) });
    else groups[0].push({ icon: 'search', label: `Search Google for “${shorten(sel.replace(/\s+/g, ' '), 30)}”`, run: () => openExternal(SEARCH_URL + encodeURIComponent(sel.slice(0, 2000))) });
    if (at.selHighlight) groups[0].push({ icon: 'highlight', label: 'Remove highlight', run: () => marksMod.removeHighlight(at.selHighlight) });
    else if (inFile && hasHighlights && getSelection().rangeCount && at.canHighlight !== false) {
      const range = getSelection().getRangeAt(0).cloneRange(); // clicking the menu may clear the selection
      groups[0].push({ icon: 'highlight', label: 'Highlight', run: () => marks().then((m) => m.highlightSelection(range)) });
    }
  }
  if (link && link !== selUrl) {
    groups[1].push({ icon: 'open', label: /^https?:/i.test(link) ? 'Open link in browser' : 'Open link', sub: link, run: () => openExternal(link) });
    groups[1].push({ icon: 'link', label: /^mailto:/i.test(link) ? 'Copy email address' : 'Copy link address', run: () => copyText(link.replace(/^mailto:/i, ''), 'Copied') });
  }
  if (ri || fl) groups[1].push(winItem(ri ? ri.dataset.path : fl));
  if (canRef && !sel) {
    const target = e.target, x = e.clientX, y = e.clientY;
    groups[2].push({ icon: 'ref', label: 'Copy reference', key: COPY_REF_KEY, run: () => copyReference({ el: target, x, y }) });
  }
  if (inFile) {
    const target = e.target, y = e.clientY;
    groups[2].push({ icon: 'pin', label: target.closest('.pinned') ? 'Unpin' : 'Pin this spot', key: PIN_KEY, run: () => marks().then((m) => m.togglePin(target, y)) });
    if (!sel && at.atHighlight) groups[2].push({ icon: 'highlight', label: 'Remove highlight', run: () => marksMod.removeHighlight(at.atHighlight) });
  }
  if (groups.some((g) => g.length)) showCtxMenu(e.clientX, e.clientY, groups);
  else closeMenus();
});
window.addEventListener('blur', hideCtxMenu);
window.addEventListener('resize', hideCtxMenu);
scroller.addEventListener('scroll', hideCtxMenu, { passive: true });

// ---------------------------------------------------------------- find (Ctrl+F)
const findState = { open: false, query: '', ranges: [], idx: -1 };
const hasHighlights = typeof CSS !== 'undefined' && 'highlights' in CSS;
function openFind() {
  refMod?.closeGoTo();
  const bar = $('mk-findbar');
  bar.hidden = false; findState.open = true;
  const sel = getSelection()?.toString().trim();
  const input = $('find-input');
  if (sel && sel.length < 100 && !sel.includes('\n')) input.value = sel;
  input.focus(); input.select();
  if (input.value) runFind(input.value, true);
}
function closeFind() {
  $('mk-findbar').hidden = true; findState.open = false;
  if (hasHighlights) { CSS.highlights.delete('mk-find'); CSS.highlights.delete('mk-find-current'); }
  findState.ranges = []; findState.idx = -1; findState.graph = null;
  viewerMod?.find('');
  scroller.focus({ preventScroll: true });
}
function runFind(q, jump) {
  findState.query = q; findState.ranges = []; findState.idx = -1;
  findState.graph = q ? viewerMod?.find(q) ?? null : (viewerMod?.find(''), null); // the graph answers from its own data
  if (findState.graph !== null) { $('find-count').textContent = ''; if (findState.graph) gotoMatch(0, jump); else $('find-count').textContent = 'No results'; return; }
  if (hasHighlights) { CSS.highlights.delete('mk-find'); CSS.highlights.delete('mk-find-current'); }
  if (!q) { $('find-count').textContent = ''; return; }
  const needle = q.toLocaleLowerCase();
  const walker = document.createTreeWalker(content, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.parentElement.closest('.katex-mathml, .heading-anchor, svg style') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  let n;
  while ((n = walker.nextNode())) {
    const text = n.nodeValue.toLocaleLowerCase();
    let i = text.indexOf(needle);
    while (i !== -1) {
      const r = new Range(); r.setStart(n, i); r.setEnd(n, i + q.length);
      findState.ranges.push(r);
      if (findState.ranges.length > 5000) break;
      i = text.indexOf(needle, i + needle.length);
    }
  }
  if (hasHighlights && findState.ranges.length) CSS.highlights.set('mk-find', new Highlight(...findState.ranges));
  if (findState.ranges.length) {
    // start at first match below the current viewport top
    const top = scroller.getBoundingClientRect().top;
    const first = findState.ranges.findIndex((r) => r.getBoundingClientRect().bottom >= top);
    gotoMatch(first < 0 ? 0 : first, jump);
  } else $('find-count').textContent = 'No results';
}
function gotoMatch(i, scroll = true) {
  const n = findState.graph ?? findState.ranges.length; if (!n) return;
  findState.idx = (i + n) % n;
  if (findState.graph) { $('find-count').textContent = `${findState.idx + 1} / ${n}`; if (scroll) viewerMod.findGo(findState.idx); return; }
  const r = findState.ranges[findState.idx];
  if (hasHighlights) CSS.highlights.set('mk-find-current', new Highlight(r));
  $('find-count').textContent = `${findState.idx + 1} / ${n}`;
  if (scroll) {
    r.startContainer.parentElement.closest('details')?.setAttribute('open', '');
    const rect = r.getBoundingClientRect(), sr = scroller.getBoundingClientRect();
    if (rect.top < sr.top + 60 || rect.bottom > sr.bottom - 40) scroller.scrollBy({ top: rect.top - sr.top - sr.height / 3 });
  }
}
let findTimer;
$('find-input').addEventListener('input', (e) => { clearTimeout(findTimer); findTimer = setTimeout(() => runFind(e.target.value, true), 120); });
$('find-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { e.preventDefault(); if (findState.query !== e.target.value) runFind(e.target.value, true); else gotoMatch(findState.idx + (e.shiftKey ? -1 : 1)); }
  if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
$('find-next').onclick = () => gotoMatch(findState.idx + 1);
$('find-prev').onclick = () => gotoMatch(findState.idx - 1);
$('find-close').onclick = closeFind;

// ---------------------------------------------------------------- toolbar & status bar
// The toolbar has the same order for every file: contents, its views, a note; then the tools of its
// type, width and zoom, and find, copy, history and print. The viewer gives the parts in between.
const seg = (name, opts, cur) => `<span class="seg" role="group">${opts.map(([val, label]) =>
  `<button type="button" data-seg="${name}" data-val="${val}" aria-pressed="${val === cur}">${label}</button>`).join('')}</span>`;
const tools = $('mk-tools');
let sourcePath = ''; // the Markdown file shown as written, until another file is opened
function showTools() {
  const t = (current.view && viewerMod?.tools()) || { view: '', type: '', note: '' };
  if (current.md) t.view = seg('md', [['document', 'Document'], ['source', 'Source']], current.source ? 'source' : 'document');
  $('tool-view').innerHTML = t.view;
  $('tool-type').innerHTML = t.type;
  $('mk-tabs').innerHTML = t.tabs || '';
  $('tool-note').textContent = $('tool-note').title = t.note;
  showStatus();
  fitTools();
}
const updateNav = () => { $('btn-back').disabled = !current || !back.length; $('btn-fwd').disabled = !current || !fwd.length; };
const onTool = async (e) => {
  const b = e.target.closest('[data-seg], [data-tog], [data-act]');
  if (!b) return;
  const { seg: s, val, tog } = b.dataset;
  if (b.dataset.act) { viewerMod.click(e, content); return; }
  if (s === 'md') await showSource(val === 'source');
  else await viewerMod.click(e, content);
  // keyboard: keep the focus on the button, which was made anew
  if (!e.detail) tools.querySelector(s ? `[data-seg="${s}"][data-val="${val}"]` : `[data-tog="${tog}"]`)?.focus({ preventScroll: true });
};
tools.addEventListener('click', onTool);
$('mk-tabs').addEventListener('click', onTool);
/** Shows the Markdown file as written or rendered, at the line it was on. */
function showSource(on) {
  if (!current || !!current.source === on) return;
  const line = topLine(), rev = current.revision;
  saveReading();
  sourcePath = on ? current.path : '';
  return openFile(current.path, { history: false, line, revision: rev && { ...rev, content: current.content } });
}
/** The file's line at the top of the window; 0 at the very top. */
function topLine() {
  if (scroller.scrollTop < 8) return 0;
  const y = scroller.getBoundingClientRect().top + 8;
  if (current.source) return [...content.querySelectorAll('.vl')].findIndex((el) => el.getBoundingClientRect().bottom > y) + 1;
  let hit = null;
  for (const el of content.querySelectorAll('[data-line]')) {
    if (el.getBoundingClientRect().bottom <= y) continue;
    if (hit && !hit.contains(el)) break;
    hit = el; // the innermost one
  }
  return hit ? +hit.dataset.line : 0;
}
function goToLine(n) {
  let el = null;
  if (current.source) el = content.querySelectorAll('.vl')[n - 1];
  else for (const x of content.querySelectorAll('[data-line]')) { if (+x.dataset.line <= n) el = x; else break; }
  if (el) scroller.scrollTop += el.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
}

// What has no room goes into the More menu, in this order.
const TUCK = [$('btn-print'), $('btn-width'), tools.querySelector('.zoom'), $('tool-type'), historyBtn];
const more = $('btn-more');
function fitTools() {
  TUCK.forEach((el) => el.classList.remove('tucked'));
  more.hidden = true;
  // a note (what went wrong, what isn't shown) matters more than the tools that can move
  const note = $('tool-note');
  const over = () => tools.scrollWidth > tools.clientWidth || note.clientWidth < Math.min(note.scrollWidth, 260);
  if (!over()) return;
  more.hidden = false;
  for (const el of TUCK) { if (!over()) break; el.classList.add('tucked'); }
}
new ResizeObserver(fitTools).observe(tools);
more.onclick = (e) => {
  e.stopPropagation();
  if (more.getAttribute('aria-expanded') === 'true') { closeMenus(); return; }
  const groups = TUCK.filter((el) => el.matches('.tucked:not([hidden])')).reverse().map((el) => (el.matches('button') ? [el] : [...el.querySelectorAll('button')]).map((b) => {
    const [, label, key] = b.title.match(/^(.*?)(?: \(([^()]*(?:\(\))?[^()]*)\))?$/);
    const svg = [...b.querySelectorAll('svg')].find((x) => getComputedStyle(x).display !== 'none');
    return { svg: svg?.innerHTML || CTX_ICONS.search, label, key: b.getAttribute('aria-pressed') === 'true' ? '✓' : key, run: () => b.click() };
  }));
  const r = more.getBoundingClientRect();
  showCtxMenu(r.right - 220, r.bottom + 4, groups);
  more.setAttribute('aria-expanded', 'true');
};

// The status bar counts what is on screen: lines and characters (a line break is one character),
// words of prose, or a table's rows and columns. With text selected, it counts that.
const plural = (n, w) => `${n.toLocaleString()} ${w}${n === 1 ? '' : 's'}`;
const charCount = (t) => t.length - (t.match(/[\uD800-\uDBFF]|\r(?=\n)/g)?.length || 0);
function fmtSize(n) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
let counts = [], countsSelection = false;
const putCounts = (list) => { $('st-count').innerHTML = list.map((x) => `<span>${x}</span>`).join(''); };
function showStatus() {
  const { view, size, encoding, binary, card } = current;
  const i = view ? viewerMod.info() : { text: current.content };
  counts = i?.counts || (!i ? [] : i.text === undefined ? [i.rows < i.of ? `${i.rows.toLocaleString()} of ${plural(i.of, 'row')}` : plural(i.rows, 'row'), plural(i.cols, 'column'), ...(i.sum ? [i.sum] : [])] : [plural(countLines(i.text), 'line'), plural(charCount(i.text), 'character')]);
  if (i?.flowing) counts.shift();
  if (i?.text && (!view || current.source || view.kind === 'text' || i.flowing) && i.text.length < 2e6) counts.splice(-1, 0, plural(i.text.match(/[\p{L}\p{N}][\p{L}\p{M}\p{N}'’"״׳]*/gu)?.length || 0, 'word'));
  countsSelection = false;
  putCounts(counts);
  $('st-size').textContent = size == null ? '' : fmtSize(size);
  $('st-enc').textContent = binary || card || view?.max || view?.kind === 'image' ? '' : !encoding ? 'UTF-8' : encoding.startsWith('UTF') ? encoding : `${encoding} (detected)`;
  $('st-type').textContent = card?.found?.label || card?.label || view?.label || 'Markdown';
  $('btn-zoom-reset').textContent = (view && viewerMod?.zoomText()) || Math.round(zoom * 100) + '%';
}
let selTimer = 0;
document.addEventListener('selectionchange', () => {
  clearTimeout(selTimer);
  selTimer = setTimeout(() => {
    const text = current && selectionRange() ? getSelection().toString() : '';
    if (!text && !countsSelection) return;
    countsSelection = !!text;
    putCounts(text ? [`${plural(countLines(text), 'line')}, ${plural(charCount(text), 'character')} selected`] : counts);
  }, 60);
});

$('btn-back').onclick = goBack;
$('btn-fwd').onclick = goForward;
$('btn-open').onclick = pickAndOpen;
$('welcome-open').onclick = pickAndOpen;
$('welcome-path').onclick = () => refs().then((m) => m.openGoTo());
// A full path pasted outside a field opens (ref.js decides; the test here only spares loading it)
document.addEventListener('paste', (e) => {
  const t = e.clipboardData?.getData('text/plain') || '';
  if (!e.target.closest?.('input, textarea, [contenteditable]') && /^\s*["'`<]?(?:[\/~\\$]|[a-z]:[\\/]|file:)/i.test(t)) refs().then((m) => m.pasteOpen(t));
});
$('btn-toc').onclick = () => toggleToc();
$('btn-find').onclick = () => (findState.open ? closeFind() : openFind());
$('btn-zoom-in').onclick = () => stepZoom(1);
$('btn-zoom-out').onclick = () => stepZoom(-1);
$('btn-zoom-reset').onclick = () => zoomReset();
async function printDoc() {
  if ((await viewerMod?.print?.()) === false) { toast(`Markly prints PDFs of up to 50 pages. Print this one from a PDF reader.`, 4500); return; }
  window.print();
}
$('btn-print').onclick = printDoc;
$('btn-theme').onclick = (e) => {
  e.stopPropagation();
  const m = $('theme-menu'), open = m.hidden;
  closeMenus();
  if (open) { themeMenu(); m.hidden = false; e.currentTarget.setAttribute('aria-expanded', 'true'); }
};
$('theme-menu').onclick = (e) => { // stays open, to try them
  const t = e.target.closest('[data-set]')?.dataset.set;
  if (!t) return;
  setTheme(t);
  for (const b of $('theme-menu').querySelectorAll('[data-set]')) b.setAttribute('aria-pressed', b.dataset.set === t);
};
$('btn-width').onclick = cycleWidth;
$('btn-recent').onclick = (e) => {
  e.stopPropagation();
  const m = $('recent-menu'); const open = m.hidden;
  closeMenus();
  if (open) { renderRecentMenu(); m.hidden = false; }
};

// ---------------------------------------------------------------- macOS title bar
// The toolbar is the title bar there (windows.rs): all of it but its buttons and menus drags the window.
if (IS_MAC && host.kind === 'tauri') {
  const bar = $('mk-bar');
  root.classList.add('mac-bar');
  bar.dataset.tauriDragRegion = 'deep';
  bar.querySelectorAll('.menu-wrap').forEach((m) => { m.dataset.tauriDragRegion = 'false'; });
  const fullScreen = (on) => root.classList.toggle('full-screen', on);
  host.isFullscreen().then(fullScreen).catch(() => {});
  host.onFullScreen(fullScreen);
  // A click that brings the window to the front does nothing else, except in the bar.
  let away = !document.hasFocus(), backAt = -1e3, waking = false;
  addEventListener('blur', () => setTimeout(() => { away = !document.hasFocus(); }));
  addEventListener('focus', () => { if (away) backAt = performance.now(); away = false; });
  addEventListener('mousedown', (e) => {
    const inBar = bar.contains(e.target);
    waking = !inBar && (!document.hasFocus() || performance.now() - backAt < 100);
    if (inBar && !e.target.closest('button, .menu-wrap')) closeMenus(); // no click follows a drag
  }, true);
  for (const type of ['click', 'auxclick']) addEventListener(type, (e) => { if (waking && e.detail) { e.preventDefault(); e.stopImmediatePropagation(); } }, true);
}

// ---------------------------------------------------------------- keyboard
const reload = () => { if (current) openFile(current.path, { history: false, reload: true }); };
const findStep = (d) => { if (!findState.open) openFind(); else gotoMatch(findState.idx + d); };
const onPins = (run) => { if (current && !current.revision && !current.source) marks().then(run); };
// The macOS menu bar (ids in menu.rs). Its shortcuts are the ones handled below: a key comes here
// first, and only one that isn't handled goes on to the menu.
const MENU = {
  open: pickAndOpen, 'go-to': () => refs().then((m) => m.openGoTo()), reload, print: printDoc,
  'copy-path': () => copyFromDoc('path'), 'copy-reference': () => copyReference({ range: selectionRange() }),
  find: openFind, 'find-next': () => findStep(1), 'find-previous': () => findStep(-1),
  contents: () => toggleToc(), 'folder-browser': () => toggleFiles(undefined, { focus: true }), history: () => toggleHistory(),
  'zoom-in': () => stepZoom(1), 'zoom-out': () => stepZoom(-1), 'zoom-reset': zoomReset, 'page-width': cycleWidth, theme: cycleTheme,
  back: goBack, forward: goForward, pin: () => onPins((m) => m.togglePin(null)), 'next-pin': () => onPins((m) => m.step(1)), 'previous-pin': () => onPins((m) => m.step(-1)),
};
if (IS_MAC) host.onMenu((id) => MENU[id]?.()).catch(() => { /* browser */ });
document.addEventListener('keydown', (e) => {
  const mod = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  let handled = true;
  if (mod && !e.shiftKey && k === 'o') pickAndOpen();
  else if (mod && !e.shiftKey && !e.altKey && k === 'n') newWindow();
  else if (mod && e.shiftKey && !e.altKey && k === 'c') copyFromDoc('path');
  // by key position, as Option changes the character on macOS; not while typing (AltGr is Ctrl+Alt)
  else if (mod && e.altKey && !e.shiftKey && e.code === 'KeyC' && !e.target.closest?.('input, textarea, [contenteditable]')) copyReference({ range: selectionRange() });
  else if (mod && e.shiftKey && !e.altKey && k === 'e') toggleFiles(undefined, { focus: true });
  else if (mod && e.shiftKey && !e.altKey && k === 'h') toggleHistory();
  else if (mod && k === 'f') openFind();
  // Go to a line or a reference (Ctrl+G; Control-G on macOS, where ⌘G finds the next match)
  else if (e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && k === 'g') refs().then((m) => m.openGoTo());
  else if (mod && k === 'p') printDoc();
  else if (mod && (k === '=' || k === '+' || e.code === 'NumpadAdd')) stepZoom(1);
  else if (mod && (k === '-' || k === '_' || e.code === 'NumpadSubtract')) stepZoom(-1);
  else if (mod && (k === '0' || e.code === 'Numpad0')) zoomReset();
  else if (mod && (k === '\\' || (e.shiftKey && k === 'o'))) toggleToc();
  else if (mod && e.shiftKey && k === 'l') cycleTheme();
  else if (mod && e.shiftKey && !e.altKey && k === 'x') cycleWidth();
  else if (mod && k === 'w') host.close();
  else if (mod && k === 'r' || e.key === 'F5') reload();
  else if (e.key === 'F3') findStep(e.shiftKey ? -1 : 1);
  else if (e.key === 'F2') onPins((m) => (mod ? m.togglePin(null) : m.step(e.shiftKey ? -1 : 1)));
  else if (e.altKey && e.key === 'ArrowLeft') goBack();
  else if (e.altKey && e.key === 'ArrowRight') goForward();
  else if (IS_MAC && e.metaKey && e.key === '[') goBack();
  else if (IS_MAC && e.metaKey && e.key === ']') goForward();
  else if (e.key === 'BrowserBack') goBack();
  else if (e.key === 'BrowserForward') goForward();
  else if (e.key === 'Escape') { if (!ctxMenu.hidden) closeMenus(); else if (refMod?.goToOpen()) refMod.closeGoTo(true); else if (findState.open) closeFind(); else if (current?.revision && $('copy-menu').hidden && $('recent-menu').hidden && $('theme-menu').hidden) openFile(current.path, { history: false }); else closeMenus(); }
  else handled = false;
  if (handled) e.preventDefault();
});
document.addEventListener('mouseup', (e) => { if (e.button === 3) goBack(); if (e.button === 4) goForward(); });
document.addEventListener('wheel', (e) => {
  if (!e.ctrlKey) return;
  e.preventDefault();
  stepZoom(e.deltaY < 0 ? 1 : -1);
}, { passive: false });

// ---------------------------------------------------------------- drag & drop, live reload
const drop = $('mk-drop');
host.onDrop((p) => {
  if (p.type === 'enter' || p.type === 'over') drop.hidden = false;
  else if (p.type === 'leave') drop.hidden = true;
  else if (p.type === 'drop') {
    drop.hidden = true;
    const paths = p.paths || [];
    const target = paths.find(isMarkdownPath) || paths[0];
    if (target) openFile(target);
    // the rest each get a window, 8 files in all
    const rest = paths.filter((x) => x !== target), more = rest.slice(0, 7);
    more.forEach(newWindow);
    const left = rest.length - more.length;
    if (left) toast(`${left} more ${left === 1 ? 'file was' : 'files were'} not opened (too many at once)`, 5000);
  }
});

let reloadTimer;
host.onChange((path) => {
  if (!current || path !== current.path) return;
  if (current.revision) { if (historyP) historyP.then((m) => m.refresh()); return; } // keep showing the old version
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(async () => {
    try { await openFile(current.path, { keepScroll: true, history: false, silent: true }); }
    catch { setTimeout(() => openFile(current.path, { keepScroll: true, history: false, silent: true }).catch(() => {}), 400); }
  }, 120);
});

// ---------------------------------------------------------------- boot
applyTheme(false);
setZoom(zoom);
applyPageWidth();
if (themePref !== 'system') frameTheme();
(async () => {
  // macOS: files opened while the app is running (Finder / "Open With") arrive as events.
  // Listen before asking for the start-up file so a request arriving in between is not lost.
  // (Windows and Linux open each file in its own window via the command line.)
  const open = async ({ path, skipped }) => {
    const ok = await openFile(path);
    if (!ok) { if (current) host.setCurrent(current.path); else showWelcome(); }
    if (skipped) toast(`${skipped} more ${skipped === 1 ? 'file was' : 'files were'} not opened (too many at once)`, 5000);
  };
  if (IS_MAC) { try { await host.onOpenFile((req) => { if (req?.path) open(req); }); } catch { /* browser */ } }
  let initial = null;
  try { initial = await host.initialFile(); } catch { /* none */ }
  if (initial?.path) await open(initial);
  else showWelcome();
  // Re-open the folder browser if it was open last time (loaded only then). Not in a window opened
  // next to another one: the first has it already.
  if (LS.get('files.open', false) && !host.isExtraWindow()) toggleFiles(true);
})();
// Another window changed a shared value: take it over without writing it back (no echo).
// A null key means the storage was cleared; a null value, that the key was removed.
addEventListener('storage', (e) => {
  if (e.storageArea !== localStorage) return;
  const k = e.key, is = (n) => !k || k === 'markly.' + n, get = (n) => localStorage.getItem('markly.' + n);
  if (is('theme')) {
    themePref = savedTheme();
    frameTheme(); applyTheme();
  }
  const spot = is('zoom') || is('width') ? readSpot() : null; // keep the reader's place
  if (is('zoom')) setZoom(parseFloat(get('zoom') || '1') || 1, false);
  if (is('width')) { widthPref = WIDTHS.includes(get('width')) ? get('width') : 'normal'; applyPageWidth(); }
  if (spot) goToSpot(spot);
  if (is('tocWidth')) { if (get('tocWidth')) root.style.setProperty('--toc-w', `${+get('tocWidth')}px`); else root.style.removeProperty('--toc-w'); }
  if (is('toc')) root.classList.toggle('toc-hidden', get('toc') === '0');
  if (is('recent')) { if (!welcome.hidden) renderWelcomeRecent(); if (!$('recent-menu').hidden) renderRecentMenu(); }
  if (current && (!k || k === 'markly.marks.' + fileKey(current.path))) showMarks(current);
});
window.__marklyOpen = openFile;
