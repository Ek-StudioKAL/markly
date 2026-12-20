// Host abstraction: the real Tauri runtime, or a plain browser (used for previews/screenshots).
import { invoke, convertFileSrc } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { getCurrentWebview } from '@tauri-apps/api/webview';
import { open as openDialog } from '@tauri-apps/plugin-dialog';
import { openUrl, openPath, revealItemInDir } from '@tauri-apps/plugin-opener';
import { basename, dirname } from './path.js';
import { MD_EXT, OTHER_EXT, WORD_EXT, RTF_EXT, SHEET_EXT, SLIDES_EXT, NOTEBOOK_EXT, MAIL_EXT } from './filetypes.js';
import { decodeBytes } from './encoding.js';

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
  read: (path) => invoke('read_markdown', { path }),
  readBinary: (path, max) => invoke('read_bytes', { path, max }).then((b) => binaryDoc(path, new Uint8Array(b)),
    (e) => { if (e?.kind === 'too_large') return binaryDoc(path, null, e.size); throw e; }),
  watch: (path) => invoke('watch_file', { path }).catch(() => {}),
  onChange: (cb) => listenHere('file-changed', cb),
  onOpenFile: (cb) => listenHere('open-file', cb),
  /** A command chosen in the macOS menu bar (its id, see menu.rs). */
  onMenu: (cb) => listenHere('menu', cb),
  copyText: (text) => invoke('copy_text', { text }),
  listDir: (path) => invoke('list_dir', { path }),
  watchDir: (path) => invoke('watch_dir', { path }).catch(() => {}),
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
        { name: 'Files Markly opens', extensions: [...MD_EXT, ...OTHER_EXT, ...WORD_EXT, ...RTF_EXT, ...SHEET_EXT, ...SLIDES_EXT, ...NOTEBOOK_EXT, ...MAIL_EXT] },
        { name: 'Markdown', extensions: MD_EXT },
        { name: 'Text, code and data', extensions: OTHER_EXT },
        { name: 'Word documents', extensions: WORD_EXT },
        { name: 'Rich text', extensions: RTF_EXT },
        { name: 'Spreadsheets', extensions: SHEET_EXT },
        { name: 'Presentations', extensions: SLIDES_EXT },
        { name: 'Notebooks', extensions: NOTEBOOK_EXT },
        { name: 'E-mail messages', extensions: MAIL_EXT },
        { name: 'All files', extensions: ['*'] },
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
  read: async (path) => {
    const res = await fetch(path, { cache: 'no-store' });
    if (!res.ok) throw new Error(`Could not open ${path} (${res.status})`);
    // Same rules as the Rust side: NUL bytes near the start mean binary; UTF-8/UTF-16 BOMs decoded.
    const b = new Uint8Array(await res.arrayBuffer());
    const bom = (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff);
    const binary = !bom && b.subarray(0, 8192).includes(0);
    const { content, encoding } = binary ? { content: '', encoding: null } : decodeBytes(b);
    return { path, name: basename(path), dir: dirname(path), content, size: b.length, binary, encoding };
  },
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
