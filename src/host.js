// Host abstraction: the real Tauri runtime, or a plain browser (used for previews/screenshots).
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openUrl, openPath, revealItemInDir } from '@tauri-apps/plugin-opener';
import { basename, dirname } from './path.js';
import { MD_EXT, OTHER_EXT, IMAGE_EXT, MEDIA_EXT, WORD_EXT, RTF_EXT, ODT_EXT, EPUB_EXT, SKILL_EXT, SHEET_EXT, SLIDES_EXT, NOTEBOOK_EXT, PDF_EXT, MAIL_EXT } from './filetypes.js';
import { decodeBytes, isBinary } from './encoding.js';

export const isTauri = typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;

// Only events sent to this window (each window has its own file and folder).
const listenHere = (event, cb) => listen(event, (e) => cb(e.payload), { target: { kind: 'WebviewWindow', label: getCurrentWindow().label } });

// A file that isn't text (Word, Excel, …): { path, name, dir, content: '', size, bytes }, or the same
// without `bytes` and with `tooLarge` when it is over the limit (the viewer says so).
const binaryDoc = (path, bytes, size) => ({ path, name: basename(path), dir: dirname(path), content: '', size: size ?? bytes.length, bytes, tooLarge: !bytes });

const tauriHost = {
  kind: 'tauri',
  // { path, skipped }: the file to show, and how many files were left out (too many opened at once)
  initialFile: () => invoke('initial_file'),
  /** The file this window shows now (null: the welcome screen), so it isn't opened in a second one. */
  setCurrent: (path) => invoke('set_current', { path }).catch(() => {}),
  /** Opens a file (null: the welcome screen) in a new window, or shows the window that has it. */
  openWindow: (path = null) => invoke('open_window', { path }),
  /** A window opened next to another one. */
  isExtraWindow: () => getCurrentWindow().label !== 'main',
  /** `how`: { max, start, probe, force }, see ReadHow in main.rs. A large file or one that isn't text
   *  comes without `content`, with `tooLarge` or `binary`, and its first bytes in `head`. */
  read: (path, how = null) => invoke('read_markdown', { path, how }),
  /** [{ name, path }]: the programs that open a file, the default one first. */
  fileApps: (path) => invoke('file_apps', { path }),
  openWith: (path, app) => invoke('open_with', { path, app }),
  /** The system's picture of a file, as a Blob, or null. */
  thumbnail: (path, size) => invoke('thumbnail', { path, size }).then((b) => (b.byteLength ? new Blob([b], { type: 'image/png' }) : null)),
  /** A picture the web view can't draw, decoded by the system (HEIC on an older macOS), or null. */
  decodePicture: (path) => invoke('decode_picture', { path }).then((b) => (b.byteLength ? new Blob([b]) : null)),
  /** An old Word document (.doc) as HTML, or null where the system can't convert it. */
  oldWord: (path) => invoke('old_word', { path }),
  readBinary: (path, max) => invoke('read_bytes', { path, max }).then((b) => binaryDoc(path, new Uint8Array(b)),
    (e) => { if (e?.kind === 'too_large') return binaryDoc(path, null, e.size); throw e; }),
  watch: (path) => invoke('watch_file', { path }).catch(() => {}),
  onChange: (cb) => listenHere('file-changed', cb),
  onOpenFile: (cb) => listenHere('open-file', cb),
  /** A command chosen in the macOS menu bar (its id, see menu.rs). */
  onMenu: (cb) => listenHere('menu', cb),
  copyText: (text) => invoke('copy_text', { text }),
  listDir: (path) => invoke('list_dir', { path }),
  watchDir: (path, also = []) => invoke('watch_dir', { path, also }).catch(() => {}),
  onDirChange: (cb) => listenHere('dir-changed', cb),
  gitInfo: (path) => invoke('git_info', { path }),
  gitLog: (root, rel) => invoke('git_log', { root, rel }),
  gitDiff: (root, { rev = null, base = null, paths }) => invoke('git_diff', { root, rev, base, paths }),
  gitFile: (root, rev, rel) => invoke('git_file', { root, rev, rel }),
  assetUrl: (p) => convertFileSrc(p),
  readImage: (path) => invoke('read_image', { path }),
  pickFile: async () => {
    const r = await openDialog({
      multiple: false, directory: false, title: 'Open a file',
      filters: [
        { name: 'All files', extensions: ['*'] },
        { name: 'Markdown', extensions: MD_EXT },
        { name: 'Text, code and data', extensions: OTHER_EXT },
        { name: 'Word documents', extensions: WORD_EXT },
        { name: 'Rich text', extensions: RTF_EXT },
        { name: 'OpenDocument text', extensions: ODT_EXT },
        { name: 'Books', extensions: EPUB_EXT },
        { name: 'Claude skills', extensions: SKILL_EXT },
        { name: 'Spreadsheets', extensions: SHEET_EXT },
        { name: 'Presentations', extensions: SLIDES_EXT },
        { name: 'Pictures', extensions: IMAGE_EXT },
        { name: 'Sound and video', extensions: MEDIA_EXT },
        { name: 'PDF documents', extensions: PDF_EXT },
        { name: 'Notebooks', extensions: NOTEBOOK_EXT },
        { name: 'E-mail messages', extensions: MAIL_EXT },
      ],
    });
    return Array.isArray(r) ? r[0] : r;
  },
  openExternal: (url) => openUrl(url),
  openPath: (p) => openPath(p),
  /** Selects a file or folder in Finder, Explorer or the file manager; never opens or runs it. */
  showInFolder: (p) => revealItemInDir(p),
  setTitle: (t) => getCurrentWindow().setTitle(t),
  setTheme: (t) => getCurrentWindow().setTheme(t).catch(() => {}),
  show: () => invoke('reveal'),
  isFullscreen: () => getCurrentWindow().isFullscreen(),
  /** macOS: about to enter (true) or leave (false) full screen. */
  onFullScreen: (cb) => listenHere('full-screen', cb),
  close: () => getCurrentWindow().close(),
  onDrop: (cb) => getCurrentWebview().onDragDropEvent((e) => cb(e.payload)),
};

const devGit = !isTauri && typeof location !== 'undefined' && new URLSearchParams(location.search).has('git');
async function gitFetch(op, args) {
  const res = await fetch(`/?__git=${op}`, { method: 'POST', body: JSON.stringify(args), cache: 'no-store' });
  const body = await res.json().catch(() => ({ kind: 'git', message: `HTTP ${res.status}` }));
  if (!res.ok) throw body;
  return body;
}

const browserHost = {
  kind: 'browser',
  initialFile: async () => ({ path: new URLSearchParams(location.search).get('file'), skipped: 0 }),
  setCurrent: async () => {},
  openWindow: async (path = null) => { window.open(path ? `?file=${encodeURIComponent(path)}` : location.pathname, '_blank', 'noopener'); },
  isExtraWindow: () => false,
  read: async (path, { max = Infinity, start, end, probe, force } = {}) => {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not open ${path} (${res.status})`);
    // Same rules as read_doc on the Rust side (the whole file is fetched here all the same).
    let b = new Uint8Array(await res.arrayBuffer());
    const over = b.length > max, tooLarge = over && !start, binary = isBinary(b);
    const doc = { path, name: basename(path), dir: dirname(path), content: '', size: b.length, binary, encoding: null, modified: Date.parse(res.headers.get('last-modified')) || 0 };
    if (probe || tooLarge || (binary && !force)) return { ...doc, tooLarge, head: [...b.subarray(0, 4096)] };
    if (over && end) { b = b.subarray(b.length - start); const nl = b.indexOf(10); if (nl >= 0 && nl < b.length / 2) b = b.subarray(nl + 1); doc.partial = true; doc.tail = true; }
    else if (over) { b = b.subarray(0, start); const nl = b.lastIndexOf(10); if (nl > b.length / 2) b = b.subarray(0, nl + 1); doc.partial = true; }
    if (binary) return { ...doc, content: String.fromCharCode(...b.subarray(0, 65536)).replace(/[^\t\n\r\x20-\x7e]/g, '·') };
    return { ...doc, ...decodeBytes(b) };
  },
  // What the system would say, for the UI checks (window.__system)
  fileApps: async () => window.__system?.apps || [],
  openWith: async (path, app) => { window.__system?.opened.push([path, app]); },
  thumbnail: async () => { const u = window.__system?.picture; return u ? (await fetch(u)).blob() : null; },
  decodePicture: async () => { const u = window.__system?.decoded; return u ? (await fetch(u)).blob() : null; },
  oldWord: async () => window.__system?.word ?? null,
  readBinary: async (path, max) => {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not open ${path} (${res.status})`);
    const b = new Uint8Array(await res.arrayBuffer());
    return binaryDoc(path, b.length > max ? null : b, b.length);
  },
  watch: async () => {},
  onChange: async () => {},
  onOpenFile: async () => {},
  onMenu: async () => {},
  copyText: async () => { throw new Error('unsupported'); },
  // Dev/test servers (tools/dev-list.mjs) answer "<folder>/?__list" with the same JSON as list_dir.
  listDir: async (path) => {
    const dir = !path || path === '~' ? '' : path.replace(/\/+$/, '');
    const res = await fetch(`${dir}/?__list=1`, { cache: 'no-store' });
    const body = await res.json().catch(() => ({ kind: 'other', message: `HTTP ${res.status}` }));
    if (!res.ok) throw body;
    return body;
  },
  watchDir: async () => {},
  onDirChange: async () => {},
  // File history: only when the page was opened with ?git=1 by a dev/test server that answers
  // "/?__git=<op>" (tools/dev-list.mjs); plain previews and benchmarks make no extra request.
  gitInfo: async (path) => (devGit ? gitFetch('info', { path }) : null),
  gitLog: (root, rel) => gitFetch('log', { root, rel }),
  gitDiff: (root, { rev = null, base = null, paths }) => gitFetch('diff', { root, rev, base, paths }),
  gitFile: (root, rev, rel) => gitFetch('file', { root, rev, rel }),
  assetUrl: (p) => p,
  readImage: async () => { throw new Error('unsupported'); },
  pickFile: async () => null,
  openExternal: async (url) => { window.open(url, '_blank', 'noopener'); },
  openPath: async (p) => { window.open(p, '_blank', 'noopener'); },
  showInFolder: async () => { throw new Error('unsupported'); },
  setTitle: async (t) => { document.title = t; },
  setTheme: async () => {},
  show: async () => {},
  close: async () => window.close(),
  onDrop: async () => {},
};

export const host = isTauri ? tauriHost : browserHost;
