// Headless interaction checks for the frontend (browser host mode).
// BROWSER=chromium (default) uses the Chrome or Chromium in CHROME; BROWSER=webkit uses Playwright's
// WebKit (`npx playwright-core install webkit`), the engine of the macOS and Linux apps.
import { chromium, webkit } from 'playwright-core';
import { fileURLToPath } from 'node:url';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { deflateSync } from 'node:zlib';
import { zipSync, unzipSync } from 'fflate';
import { createDevServer } from './serve.mjs';
import { oldWebkit } from './old-webkit.mjs';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const s = createDevServer(ROOT).listen(0);
const BROWSER = (process.env.BROWSER || 'chromium').toLowerCase();
if (!['chromium', 'webkit'].includes(BROWSER)) throw new Error(`BROWSER must be chromium or webkit, not ${BROWSER}`);
const WEBKIT = BROWSER === 'webkit';
const b = WEBKIT
  ? await webkit.launch({ headless: true })
  : await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox'] });
const origin = `http://localhost:${s.address().port}`;
const ctx = await b.newContext({ viewport: { width: 1200, height: 800 } });
await ctx.grantPermissions(WEBKIT ? ['clipboard-read'] : ['clipboard-read', 'clipboard-write'], { origin });
if (process.env.OLD) await oldWebkit(ctx, { highlights: true }); // OLD=1: every check on an imitation of macOS 13's engine
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(e.message));
const base = `${origin}/dist-web/index.html`;
const clip = () => p.evaluate(() => navigator.clipboard.readText());
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Loads a page in place of the current one, so the tab never has a page to go back to, like the app
// (a single page). WebKit on Windows goes Back on Backspace when no text field has focus.
const load = async (url) => {
  const loaded = p.waitForEvent('load');
  await p.evaluate((u) => { setTimeout(() => location.replace(u)); }, url);
  await loaded;
};
// Opens a file the way the app does and waits until it is shown. (Returning the app's promise from
// page.evaluate fails now and then in Chromium with "Resulting promise was garbage collected".)
const openDoc = async (file, opts = {}) => {
  await p.evaluate(([f, o]) => { const done = () => { window.__openDone = true; }; window.__openDone = false; window.__marklyOpen(f, o).then(done, done); }, [file, opts]);
  await p.waitForFunction(() => window.__openDone);
};
// Each result is printed as it comes, so a run that stops early still shows how far it got.
const results = [];
const report = (line) => { results.push(line); console.log(line); };
const check = (name, ok, extra = '') => report(`${ok ? 'PASS' : 'FAIL'} ${name} ${extra}`);
// A check that can't run in this browser, with the reason.
const skip = (name, why) => report(`SKIP ${name} (${BROWSER}: ${why})`);

// welcome screen
await load(base);
await p.waitForSelector('#mk-welcome:not([hidden])');
// Playwright's WebKit reports Safari's macOS user agent on every OS, so there the app shows the macOS
// shortcut labels (⌘ where Windows and Linux show Ctrl), as in the Mac app.
const MAC = await p.evaluate(() => /^Mac/.test(navigator.platform) || /Mac OS X/.test(navigator.userAgent));
console.log(`# ${BROWSER} ${b.version()}, ${MAC ? 'macOS' : 'Windows and Linux'} shortcut labels`);
const REF_KEYS = MAC ? 'Meta+Alt+KeyC' : 'Control+Alt+KeyC'; // Copy reference
const CLICK_KEY = MAC ? 'Meta' : 'Control'; // Ctrl+click is a right-click on macOS
check('welcome screen when no file', true);
check('copy disabled without a file', await p.$eval('#btn-copy', (e) => e.disabled && getComputedStyle(e).pointerEvents === 'none'));
await p.click('#btn-files');
await p.waitForFunction(() => document.querySelector('#mk-files .fb-path')?.textContent.replace(/\u200E/g, '') === '/' && document.querySelectorAll('#mk-files .fb-item').length > 3, null, { timeout: 5000 });
check('folder browser works without a document (starts at home)', true);
await p.click('#btn-files');

await load(base + '?file=/samples/showcase.md');
await p.waitForSelector('body[data-ready="1"]');
check('title', (await p.title()) === 'showcase.md — Markly', await p.title());
check('toc entries', (await p.$$eval('#toc-list a', (a) => a.length)) >= 10);
check('tables wrapped', (await p.$$eval('.table-wrap', (a) => a.length)) === 2);
check('wide table scrolls', await p.$$eval('.table-wrap', (a) => a[1].scrollWidth > a[1].clientWidth));
check('task checkboxes', (await p.$$eval('.task-list-item-checkbox', (a) => a.length)) === 5);
check('alerts', (await p.$$eval('.markdown-alert', (a) => a.length)) === 5);
check('footnotes', (await p.$$eval('.footnotes li', (a) => a.length)) === 1);
check('katex rendered', (await p.$$eval('.katex', (a) => a.length)) >= 3);
check('mermaid svgs', (await p.$$eval('.mermaid-block svg', (a) => a.length)) === 2);
check('hljs tokens', (await p.$$eval('.hljs-keyword', (a) => a.length)) > 5);
check('emoji', (await p.$eval('#mk-content', (c) => c.textContent.includes('🚀'))));
check('mark', (await p.$$eval('mark', (a) => a.length)) >= 1);
check('front matter table', (await p.$$eval('.fm-table tr', (a) => a.length)) === 5);
check('hebrew rtl', await p.$eval('#mk-content', (c) => [...c.querySelectorAll('p')].some((x) => /[\u0590-\u05FF]/.test(x.textContent) && getComputedStyle(x).direction === 'rtl')));
check('image resolved', await p.$eval('img', (i) => i.naturalWidth > 0 && i.getAttribute('src') === '/samples/images/banner.svg'));

// find
await p.keyboard.down('Control'); await p.keyboard.press('f'); await p.keyboard.up('Control');
await p.type('#find-input', 'markly');
await new Promise((r) => setTimeout(r, 300));
const cnt = await p.$eval('#find-count', (e) => e.textContent);
check('find count', /\d+ \/ \d+/.test(cnt), cnt);
await p.keyboard.press('Enter');
const cnt2 = await p.$eval('#find-count', (e) => e.textContent);
check('find next', cnt2 !== cnt, cnt2);
await p.keyboard.press('Escape');
check('find closes', await p.$eval('#mk-findbar', (e) => e.hidden));

// zoom
await p.keyboard.down('Control'); await p.keyboard.press('Equal'); await p.keyboard.up('Control');
check('zoom in', (await p.$eval('#btn-zoom-reset', (e) => e.textContent)) === '110%');
await p.keyboard.down('Control'); await p.keyboard.press('Digit0'); await p.keyboard.up('Control');
check('zoom reset', (await p.$eval('#btn-zoom-reset', (e) => e.textContent)) === '100%');

// toc toggle
await p.keyboard.down('Control'); await p.keyboard.press('Backslash'); await p.keyboard.up('Control');
check('toc toggle hides', await p.$eval('#mk-toc', (e) => getComputedStyle(e).display === 'none'));
await p.click('#btn-toc');
check('toc toggle shows', await p.$eval('#mk-toc', (e) => getComputedStyle(e).display !== 'none'));

// themes: the menu has them all, the shortcut goes round the first three
const themeNow = () => p.$eval('html', (h) => [h.dataset.pref, h.dataset.theme].join('/'));
await p.click('#btn-theme');
const themeNames = await p.$$eval('#theme-menu [data-set]', (l) => l.map((b) => b.textContent.replace('Aa', '')).join());
await p.click('#theme-menu [data-set="sage"]');
const sage = [await themeNow(), await p.evaluate(() => getComputedStyle(document.body).backgroundColor), await p.evaluate(() => localStorage.getItem('markly.theme')), await p.$eval('#theme-menu [aria-pressed="true"]', (b) => b.dataset.set)].join(' ');
check('theme menu: the defaults and the softer pages; a click takes one and keeps the menu open', themeNames === 'System,Light,Dark,Sage,Mist,Paper' && sage === 'sage/sage rgb(237, 244, 241) sage sage', `${themeNames} | ${sage}`);
await p.keyboard.press('Escape');
check('theme menu: Esc closes it', await p.$eval('#theme-menu', (m) => m.hidden));
const themeRound = [];
for (let i = 0; i < 3; i++) { await p.keyboard.press('Control+Shift+L'); themeRound.push(await themeNow()); }
check('theme shortcut: System, Light, Dark', /^system\/(light|dark) light\/light dark\/dark$/.test(themeRound.join(' ')), themeRound.join(' '));

// page width: Normal -> Wide tables -> Wide page -> Normal
const widthState = () => p.evaluate(() => {
  const c = document.getElementById('mk-content'), r = (el) => { const b = el.getBoundingClientRect(); return [b.left, b.width]; };
  return { attr: document.documentElement.dataset.width || 'normal', saved: localStorage.getItem('markly.width'), col: r(c.querySelector(':scope > p')),
    tables: [...c.querySelectorAll(':scope > .table-bleed > .table-wrap')].map(r), scrolls: !!(document.getElementById('mk-scroller').scrollWidth > document.getElementById('mk-scroller').clientWidth) };
});
const near = (a, b) => Math.abs(a - b) < 1;
const pw0 = await widthState();
await p.click('#btn-width'); const pw1 = await widthState();
await p.click('#btn-width'); const pw2 = await widthState();
await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('KeyX'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
const pw3 = await widthState();
check('page width cycles Normal, Wide tables, Wide page (button and Ctrl+Shift+X), and is saved', [pw0, pw1, pw2, pw3].map((s) => s.attr).join() === 'normal,tables,page,normal' && pw2.saved === 'page' && pw3.saved === 'normal', [pw0, pw1, pw2, pw3].map((s) => s.attr).join());
check('wide tables: the text and a table that fits keep the column', near(pw1.col[0], pw0.col[0]) && near(pw1.col[1], pw0.col[1]) && near(pw1.tables[0][0], pw0.col[0]) && near(pw1.tables[0][1], pw0.col[1]));
check('wide tables: a wide table grows past the column, centred on it', pw1.tables[1][1] > pw0.col[1] + 50 && near(pw1.tables[1][0] + pw1.tables[1][1] / 2, pw0.col[0] + pw0.col[1] / 2) && !pw1.scrolls, JSON.stringify([pw0.col, pw1.tables[1]]));
check('wide page widens the text column; Normal restores it', pw2.col[1] > pw0.col[1] + 50 && near(pw3.col[0], pw0.col[0]) && near(pw3.col[1], pw0.col[1]) && near(pw3.tables[1][1], pw0.col[1]));

// TOC click scrolls
await p.click('#toc-list a[data-id="math"]');
await new Promise((r) => setTimeout(r, 900));
check('toc click scrolls', await p.$eval('#mk-scroller', (e) => e.scrollTop > 500));

// relative md link navigation + back
await p.evaluate(() => document.getElementById('mk-scroller').scrollTo(0, 0));
await p.click('a[href="other.md#welcome-back"]');
await p.waitForFunction(() => document.title.startsWith('other.md'));
check('relative md link opens', true, await p.title());
await p.keyboard.down('Alt'); await p.keyboard.press('ArrowLeft'); await p.keyboard.up('Alt');
await p.waitForFunction(() => document.title.startsWith('showcase.md'));
check('alt+left goes back', true);

// copy path / content
check('copy enabled with a file', await p.$eval('#btn-copy', (e) => !e.disabled));
check('copy button next to find', await p.$eval('#btn-find', (e) => e.nextElementSibling?.querySelector('#btn-copy') !== null));
await p.click('#btn-copy');
check('copy menu opens', await p.$eval('#copy-menu', (e) => !e.hidden && [...e.querySelectorAll('.copy-item')].filter((i) => i.offsetParent).length === 3));
check('copy menu shows path', (await p.$eval('#copy-path-sub', (e) => e.textContent)) === '/samples/showcase.md');
await p.click('#copy-path');
await sleep(100);
check('copy path', (await clip()) === '/samples/showcase.md', JSON.stringify(await clip()));
check('copy menu closes', await p.$eval('#copy-menu', (e) => e.hidden));
check('copy confirmation', await p.evaluate(() => document.getElementById('btn-copy').classList.contains('done') && document.getElementById('mk-toast').textContent === 'Copied path'));
await p.evaluate(() => navigator.clipboard.writeText('-'));
await p.click('#btn-copy');
await p.click('#copy-content');
await sleep(100);
const raw = fs.readFileSync(path.join(ROOT, 'samples/showcase.md'), 'utf8');
const got = await clip();
check('copy content is the raw markdown', got === raw, `${got.length}/${raw.length} chars`);
await p.evaluate(() => navigator.clipboard.writeText('-'));
await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('KeyC'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
await sleep(100);
check('ctrl+shift+c copies path', (await clip()) === '/samples/showcase.md');
await p.click('#btn-copy');
await p.keyboard.press('Escape');
check('escape closes copy menu', await p.$eval('#copy-menu', (e) => e.hidden));
await p.click('#btn-copy');
await p.click('#btn-recent');
check('recent closes copy menu', await p.$eval('#copy-menu', (e) => e.hidden));
await p.click('#btn-recent');

// recent menu
await p.click('#btn-recent');
check('recent menu lists files', (await p.$$eval('#recent-menu .recent-item', (a) => a.length)) >= 2);

// folder browser
await p.keyboard.press('Escape');
await openDoc('/samples/showcase.md');
await p.waitForFunction(() => document.title.startsWith('showcase.md'));
const TMP = path.join(ROOT, 'tests/_fb_tmp');
// A folder that can't be listed: chmod elsewhere; on Windows (where chmod can't) an ACL entry
// denying the current user "list folder".
const lockDir = (d, on) => {
  if (process.platform !== 'win32') { fs.chmodSync(d, on ? 0o000 : 0o755); return; }
  execFileSync('icacls', on ? [d, '/deny', `${process.env.USERNAME}:(RD)`] : [d, '/remove:d', process.env.USERNAME], { stdio: 'ignore' });
};
try { lockDir(path.join(TMP, 'locked'), false); } catch { /* not there */ }
fs.rmSync(TMP, { recursive: true, force: true });
fs.mkdirSync(path.join(TMP, 'empty'), { recursive: true });
fs.mkdirSync(path.join(TMP, 'locked'));
fs.writeFileSync(path.join(TMP, 'a.md'), '# A\n');
for (const n of ['B.md', 'a10.md', 'a2.md']) fs.writeFileSync(path.join(TMP, n), '# x\n');
fs.writeFileSync(path.join(TMP, '.hidden.md'), '# hidden\n');
fs.writeFileSync(path.join(TMP, 'notes.txt.bak'), 'x');
fs.writeFileSync(path.join(TMP, '.env.local'), 'KEY=1\n');
fs.writeFileSync(path.join(TMP, 'data.json'), '{}\n');
lockDir(path.join(TMP, 'locked'), true);
const fb = {
  names: () => p.$$eval('#mk-files .fb-item', (a) => a.map((x) => x.querySelector('.fb-name').textContent)),
  path: () => p.$eval('#mk-files .fb-path', (e) => e.textContent.replace(/\u200E/g, '')),
  waitPath: (want) => p.waitForFunction((w) => document.querySelector('#mk-files .fb-path')?.textContent.replace(/\u200E/g, '') === w, want, { timeout: 5000 }),
  sel: () => p.$eval('#mk-files .fb-item.sel .fb-name', (e) => e.textContent).catch(() => null),
};
check('title bar: getting around; toolbar: the file', await p.evaluate(() => {
  const ids = (s) => [...document.querySelectorAll(s + ' .icon-btn')].map((b) => b.id).join(' ');
  return ids('#mk-bar') === 'btn-back btn-fwd btn-open btn-recent btn-theme btn-files' && ids('#mk-tools') === 'btn-toc btn-width btn-zoom-out btn-zoom-in btn-find btn-copy btn-history btn-print btn-more';
}));
check('folder browser not loaded at startup', await p.evaluate(() => !document.getElementById('mk-files') && !document.querySelector('link[href="files.css"]') && !performance.getEntriesByType('resource').some((r) => /\/files[-.]/.test(r.name))));
await p.click('#btn-files');
await p.waitForSelector('#mk-files .fb-item.current');
check('panel opens on the right', await p.evaluate(() => { const f = document.getElementById('mk-files').getBoundingClientRect(); return f.width >= 200 && Math.abs(f.right - innerWidth) < 2; }));
check('panel shows current folder', (await fb.path()) === '/samples', await fb.path());
check('breadcrumbs', JSON.stringify(await p.$$eval('#mk-files .fb-crumb', (a) => a.map((x) => x.textContent))) === '["/","samples"]');
check('folders first', JSON.stringify(await fb.names()) === '["images","other.md","showcase.md"]', JSON.stringify(await fb.names()));
check('current file highlighted', (await p.$eval('#mk-files .fb-item.current .fb-name', (e) => e.textContent)) === 'showcase.md');
check('markdown files accent', await p.$eval('#mk-files .fb-item.md:not(.current) .fb-name', (e) => { const t = document.createElement('span'); t.style.color = 'var(--accent)'; document.body.appendChild(t); const accent = getComputedStyle(t).color; t.remove(); return getComputedStyle(e).color === accent; }));
await p.click('#mk-files .fb-item.dir');
check('single click on folder only selects', (await fb.path()) === '/samples' && (await fb.sel()) === 'images');
fs.writeFileSync(path.join(ROOT, 'samples/images/tmp-photo.xyz'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0]));
await p.click('#mk-files .fb-item.dir', { clickCount: 2 });
await fb.waitPath('/samples/images');
check('viewable files (svg) openable, muted with a type icon', await p.$eval('#mk-files .fb-item.view', (e) => e.textContent === 'banner.svg' && getComputedStyle(e).opacity === '1' && getComputedStyle(e).cursor === 'pointer' && !!e.querySelector('svg circle, svg path')));
check('double click enters folder', true);
check('other files dimmed', await p.$eval('#mk-files .fb-item.other', (e) => +getComputedStyle(e).opacity < 0.7));
await p.click('#mk-files .fb-item.other');
await p.waitForSelector('.vw-card', { timeout: 5000 }).catch(() => {});
check('other files open too: a picture under another name is recognized, and a damaged one gets a card', (await p.title()).startsWith('tmp-photo.xyz') && /PNG picture/.test(await p.$eval('.card-meta', (e) => e.textContent)), await p.$eval('#mk-content', (e) => e.textContent));
fs.rmSync(path.join(ROOT, 'samples/images/tmp-photo.xyz'));
await p.click('#mk-files .fb-up');
await fb.waitPath('/samples');
check('up button returns and selects folder', (await fb.sel()) === 'images');
await p.click('#mk-files .fb-item.md:not(.current)');
await p.waitForFunction(() => document.title.startsWith('other.md'));
check('single click opens markdown in same window', (await p.$eval('#mk-files .fb-item.current .fb-name', (e) => e.textContent)) === 'other.md');
await p.click('#mk-files button.fb-crumb[data-path="/"]');
await fb.waitPath('/');
check('breadcrumb navigates', (await fb.names()).includes('samples'));
check('hidden files not listed', !(await fb.names()).some((n) => n.startsWith('.')));
await openDoc('/tests/_fb_tmp/a.md');
await fb.waitPath('/tests/_fb_tmp');
check('follows the current file', (await p.$eval('#mk-files .fb-item.current .fb-name', (e) => e.textContent)) === 'a.md');
check('hidden markdown not listed', !(await fb.names()).includes('.hidden.md'));
check('dotenv files listed', (await fb.names()).includes('.env.local'));
await p.click('#mk-files .fb-filter');
await p.waitForSelector('#mk-files .fb-menu:not([hidden])');
{
  const rows = await p.$$eval('#mk-files .fb-menu .fb-mi', (a) => a.map((x) => `${x.querySelector('.fb-ml').textContent}:${x.querySelector('.fb-n').textContent}`));
  check('filter menu lists the types in the folder', JSON.stringify(rows) === '["All files:7","Files Markly opens:6","Markdown:4","Environment:1","JSON:1"]', JSON.stringify(rows));
}
await p.click('#mk-files .fb-mi[data-type="Markdown"]');
check('markdown-only filter, natural case-insensitive sort', JSON.stringify(await fb.names()) === '["empty","locked","a.md","a2.md","a10.md","B.md"]' && await p.$eval('#mk-files .fb-filter', (e) => e.classList.contains('on')), JSON.stringify(await fb.names()));
await p.click('#mk-files .fb-mi[data-type="JSON"]');
check('several types at once', JSON.stringify(await fb.names()) === '["empty","locked","a.md","a2.md","a10.md","B.md","data.json"]', JSON.stringify(await fb.names()));
await p.keyboard.press('Escape');
check('esc closes the filter menu', await p.$eval('#mk-files .fb-menu', (e) => e.hidden));
await p.click('#mk-files .fb-filter');
await p.click('#mk-files .fb-mi[data-set="all"]');
check('filter off shows other files', (await fb.names()).includes('notes.txt.bak') && !(await p.$eval('#mk-files .fb-filter', (e) => e.classList.contains('on'))));
// keyboard: Home -> "empty", Enter enters, Backspace goes up, type-ahead, Enter opens
await p.focus('#mk-files .fb-list');
await p.keyboard.press('Home');
check('keyboard home', (await fb.sel()) === 'empty');
await p.keyboard.press('Enter');
await fb.waitPath('/tests/_fb_tmp/empty');
check('empty folder state', (await p.$eval('#mk-files .fb-empty', (e) => e.textContent)) === 'This folder is empty');
await p.keyboard.press('Backspace');
await fb.waitPath('/tests/_fb_tmp');
check('keyboard backspace goes up', (await fb.sel()) === 'empty');
await p.keyboard.press('ArrowDown');
check('keyboard arrow down', (await fb.sel()) === 'locked');
await p.keyboard.press('ArrowRight'); await p.waitForSelector('#mk-files .fb-item.note');
check('folder in place: one without permission says so', /No permission/.test(await p.$eval('#mk-files .fb-item.note', (e) => e.textContent)) && (await fb.sel()) === 'locked');
await p.keyboard.press('ArrowRight');
await p.waitForSelector('#mk-files .fb-error');
check('permission denied state', (await p.$eval('#mk-files .fb-error strong', (e) => e.textContent)).includes('permission'));
await p.click('#mk-files .fb-up');
await fb.waitPath('/tests/_fb_tmp');
await p.focus('#mk-files .fb-list');
await p.keyboard.press('Home');
await p.keyboard.type('a');
check('type-ahead', (await fb.sel()) === 'a.md');
await openDoc('/samples/showcase.md');
await fb.waitPath('/samples');
await p.focus('#mk-files .fb-list');
await p.keyboard.type('o');
await p.keyboard.press('Enter');
await p.waitForFunction(() => document.title.startsWith('other.md'));
check('keyboard enter opens markdown, focus stays', await p.evaluate(() => document.activeElement?.classList.contains('fb-list')));
await p.click('#mk-files .fb-copy');
await sleep(100);
check('copy folder path', (await clip()) === '/samples');
// a folder's first files, in place
{
  const dir = path.join(TMP, 'folder'), put = (n) => fs.writeFileSync(path.join(dir, n), '# x\n');
  fs.mkdirSync(path.join(dir, 'deeper'), { recursive: true });
  for (const n of ['a.json', 'b.zzz', 'c.txt', 'd.txt', 'e.txt', 'y.md', 'z.md', 'f.txt', 'g.txt']) put(n);
  await openDoc('/tests/_fb_tmp/a.md'); await fb.waitPath('/tests/_fb_tmp');
  await p.click('#mk-files .fb-up'); await fb.waitPath('/tests'); await p.dblclick('#mk-files .fb-item.dir:has(.fb-name:text-is("_fb_tmp"))'); await fb.waitPath('/tests/_fb_tmp');
  const row = '#mk-files .fb-item.dir:has(.fb-name:text-is("folder"))', subs = () => p.$$eval('#mk-files .fb-item.sub', (a) => a.map((e) => e.textContent).join('|'));
  const all = (await fb.names()).length;
  await p.click(`${row} .fb-exp`); await p.waitForSelector('#mk-files .fb-item.more');
  check('folder in place: its first files, Markdown on top, then See more', (await subs()) === 'y.md|z.md|a.json|c.txt|d.txt|e.txt|See more…3 files, 1 folder' && (await fb.path()) === '/tests/_fb_tmp', await subs());
  check('folder in place: Markdown in the accent colour, one level only', await p.evaluate(() => { const s = [...document.querySelectorAll('#mk-files .fb-item.sub')]; return s[0].classList.contains('md') && !s.some((e) => e.querySelector('.fb-exp')); }));
  await p.click('#mk-files .fb-item.sub.md'); await p.waitForFunction(() => document.title.startsWith('y.md')); await sleep(100);
  check('folder in place: a file opens and is marked there, the list stays', (await fb.path()) === '/tests/_fb_tmp' && (await p.$eval('#mk-files .fb-item.current', (e) => e.classList.contains('sub') && e.textContent)) === 'y.md');
  await p.focus('#mk-files .fb-list'); await p.keyboard.press('ArrowLeft');
  check('folder in place: Left goes to its folder', (await fb.sel()) === 'folder');
  await p.keyboard.press('ArrowLeft');
  check('folder in place: Left again closes it', (await fb.names()).length === all && (await fb.sel()) === 'folder' && await p.$eval(row, (e) => e.getAttribute('aria-expanded')) === 'false');
  await p.keyboard.press('ArrowRight'); await p.waitForSelector('#mk-files .fb-item.more');
  await p.click('#mk-files .fb-filter'); await p.click('#mk-files .fb-mi[data-type="Markdown"]'); await p.keyboard.press('Escape');
  check('folder in place: follows the file filter', (await subs()) === 'y.md|z.md|See more…1 folder', await subs());
  await p.click('#mk-files .fb-filter'); await p.click('#mk-files .fb-mi[data-set="all"]');
  await p.click('#mk-files .fb-item.dir:has(.fb-name:text-is("empty")) .fb-exp'); await p.waitForSelector('#mk-files .fb-item.note');
  check('folder in place: several can be open, an empty one says so', (await subs()).startsWith('Empty|y.md'), await subs());
  await p.click('#mk-files .fb-item.more'); await fb.waitPath('/tests/_fb_tmp/folder');
  // a folder that is slow to list: macOS asking for permission
  await p.route('**/tests/_fb_tmp/folder/deeper/?__list=1', async (r) => { await sleep(1500); await r.continue(); });
  await fb.waitPath('/tests/_fb_tmp/folder'); await p.dblclick('#mk-files .fb-item.dir');
  check('slow folder: says it is waiting', await p.waitForSelector('#mk-files .fb-wait', { timeout: 1300 }).then(() => true, () => false) && (await fb.path()).endsWith('/deeper'));
  await p.waitForFunction(() => document.querySelector('#mk-files .fb-empty')?.textContent === 'This folder is empty', null, { timeout: 5000 });
  await p.click('#mk-files .fb-up'); await fb.waitPath('/tests/_fb_tmp/folder');
  await p.click('#mk-files .fb-item.dir .fb-exp');
  check('slow folder: so does one opened in place', await p.waitForFunction(() => /Waiting/.test(document.querySelector('#mk-files .fb-item.note')?.textContent), null, { timeout: 1300 }).then(() => true, () => false));
  await p.waitForFunction(() => document.querySelector('#mk-files .fb-item.note')?.textContent === 'Empty', null, { timeout: 5000 });
  await p.click('#mk-files .fb-item.dir .fb-exp');
  await p.unroute('**/tests/_fb_tmp/folder/deeper/?__list=1');
  check('folder in place: See more goes into the folder', (await fb.names())[0] === 'deeper' && (await fb.names()).length === 10);
  await openDoc('/samples/other.md'); await fb.waitPath('/samples');
  fs.rmSync(dir, { recursive: true });
}
// the contents sidebar: resized by its edge, remembered, reset by a double-click
{
  const w = () => p.$eval('#mk-toc', (e) => e.getBoundingClientRect().width);
  await load(base + '?file=/samples/showcase.md');
  const a = await w(), edge = await p.$eval('#toc-resize', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 200 }; });
  await p.mouse.move(edge.x, edge.y); await p.mouse.down(); await p.mouse.move(edge.x + 70, edge.y, { steps: 5 }); await p.mouse.up();
  check('contents: the sidebar is resized by its edge', Math.abs((await w()) - a - 70) <= 2, `${a} -> ${await w()}`);
  await load(base + '?file=/samples/showcase.md');
  check('contents: its width is remembered', Math.abs((await w()) - a - 70) <= 2, String(await w()));
  // the place being read stays, and the contents follow (without the engine's own scroll anchoring, which WebKit lacks)
  await p.addStyleTag({ content: '#mk-scroller, #mk-scroller * { overflow-anchor: none !important; }' });
  const at = () => p.evaluate(() => Math.round(window.__at.getBoundingClientRect().top - document.getElementById('mk-scroller').getBoundingClientRect().top));
  await p.evaluate(() => { const h = [...document.querySelectorAll('#mk-content h2')]; window.__at = h[Math.floor(h.length / 2)]; window.__at.scrollIntoView(); document.getElementById('mk-scroller').scrollTop += 2; }); await sleep(150);
  const y0 = await at();
  await p.mouse.move(edge.x + 70, edge.y); await p.mouse.down(); await p.mouse.move(edge.x + 250, edge.y, { steps: 8 }); await sleep(100); const y1 = await at(); await p.mouse.move(edge.x + 70, edge.y, { steps: 8 }); await p.mouse.up(); await sleep(150);
  check('contents: resizing keeps the block being read at the top', Math.abs(y1 - y0) < 4 && Math.abs((await at()) - y0) < 4, `${y0} ${y1} ${await at()}`);
  await p.click('#btn-files'); await sleep(200); const y2 = await at(); await p.click('#btn-files'); await sleep(200);
  check('contents: so does opening or closing a panel', Math.abs(y2 - y0) < 4 && Math.abs((await at()) - y0) < 4, `${y0} ${y2} ${await at()}`);
  await p.mouse.move(edge.x + 70, edge.y); await p.mouse.down(); await p.mouse.move(5, edge.y, { steps: 5 }); await p.mouse.up();
  check('contents: it keeps a least width', (await w()) === 180, String(await w()));
  await p.mouse.dblclick(180, edge.y);
  check('contents: a double-click on the edge resets it', (await w()) === a && await p.evaluate(() => localStorage.getItem('markly.tocWidth') === null), String(await w()));
  await load(base + '?file=/samples/other.md'); await p.waitForSelector('#mk-files .fb-item.current');
}
// resize + remembered state
const w0 = await p.$eval('#mk-files', (e) => e.getBoundingClientRect().width);
const hb = await p.$eval('#mk-files .fb-resize', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + 200 }; });
await p.mouse.move(hb.x, hb.y); await p.mouse.down(); await p.mouse.move(hb.x - 80, hb.y, { steps: 5 }); await p.mouse.up();
const w1 = await p.$eval('#mk-files', (e) => e.getBoundingClientRect().width);
check('panel resizable', Math.abs(w1 - w0 - 80) <= 2, `${w0} -> ${w1}`);
await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('KeyE'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
check('ctrl+shift+e closes panel', await p.$eval('#mk-files', (e) => e.hidden));
check('closing the panel moves focus out of it', await p.evaluate(() => !document.getElementById('mk-files').contains(document.activeElement) && document.activeElement.id === 'mk-scroller'));
{
  const before = await p.$eval('#mk-files .fb-path', (e) => e.textContent);
  await p.keyboard.press('Backspace'); await p.keyboard.press('ArrowDown'); await sleep(200);
  await p.keyboard.press('Control'); await p.keyboard.press('KeyF'); // find opens…
  await p.keyboard.down('Control'); await p.keyboard.press('KeyF'); await p.keyboard.up('Control'); await sleep(100);
  await p.keyboard.press('Escape'); await sleep(100);                 // …and Esc closes it
  check('keys no longer reach the hidden folder list', (await p.$eval('#mk-files .fb-path', (e) => e.textContent)) === before && await p.$eval('#mk-findbar', (e) => e.hidden));
}
await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('KeyE'); await p.keyboard.up('Shift'); await p.keyboard.up('Control');
await p.waitForSelector('#mk-files:not([hidden]) .fb-item.current');
check('ctrl+shift+e opens panel', true);
await load(base + '?file=/samples/showcase.md');
await p.waitForSelector('#mk-files:not([hidden]) .fb-item.current', { timeout: 5000 });
const w2 = await p.$eval('#mk-files', (e) => e.getBoundingClientRect().width);
check('open state and width remembered', Math.abs(w2 - w1) <= 1, `${w2}`);
await p.click('#btn-files');
check('toolbar button closes panel', await p.$eval('#mk-files', (e) => e.hidden));
lockDir(path.join(TMP, 'locked'), false);
fs.rmSync(TMP, { recursive: true, force: true });

// ---------------------------------------------------------------- file history (git fixture)
{
  const FX = path.join(ROOT, 'tests/_git_fixture');
  execFileSync('bash', [path.join(ROOT, 'tools/make-git-fixture.sh'), FX, '--dirty']);
  fs.writeFileSync(path.join(FX, 'untracked.md'), '# Not committed\n');
  const FILE = '/tests/_git_fixture/docs/Guides ü/User guide.md';
  const hk = async () => { await p.keyboard.down('Control'); await p.keyboard.down('Shift'); await p.keyboard.press('KeyH'); await p.keyboard.up('Shift'); await p.keyboard.up('Control'); };
  const settled = () => p.waitForFunction(() => { const d = document.querySelector('.hs-diff'); return d && !d.classList.contains('busy') && d.querySelector('.hs-stat, .hs-empty, .df-note'); }, null, { timeout: 8000 });
  const pickRow = async (i, mods = []) => { for (const m of mods) await p.keyboard.down(m); await p.click(`.hs-item[data-i="${i}"]`); for (const m of mods) await p.keyboard.up(m); await sleep(150); await settled(); };

  await load(base + '?file=' + encodeURIComponent('/tests/_git_fixture/untracked.md') + '&git=1');
  await p.waitForSelector('body[data-ready="1"]'); await sleep(300);
  check('history button hidden for untracked file', await p.$eval('#btn-history', (e) => e.hidden));
  await hk(); await sleep(150);
  check('history shortcut explains when not tracked', /Git repository/.test(await p.$eval('#mk-toast', (e) => e.textContent)));

  await load(base + '?file=' + encodeURIComponent(FILE) + '&git=1');
  await p.waitForSelector('body[data-ready="1"]');
  await p.waitForSelector('#btn-history:not([hidden])', { timeout: 5000 });
  check('history button shown for tracked file', true);
  check('history button title', await p.$eval('#btn-history', (e) => e.title) === `File history (${MAC ? '⇧⌘H' : 'Ctrl+Shift+H'})`);
  check('history code not loaded until used', await p.evaluate(() => !performance.getEntriesByType('resource').some((r) => /history/.test(r.name)) && !document.querySelector('link[href="history.css"]')));
  await hk();
  await p.waitForSelector('#mk-history:not([hidden]) .hs-item.sel'); await settled();
  check('ctrl+shift+h opens history', true);
  const rows = await p.$$eval('.hs-item', (els) => els.map((e) => e.querySelector('.hs-subj').textContent));
  check('commits listed newest first, with uncommitted entry', JSON.stringify(rows) === JSON.stringify(['Uncommitted changes', 'Add a shortcuts table', 'Clarify wording', 'Move the guide into docs/', 'Expand install steps, add Open files', 'Add the guide']), JSON.stringify(rows));
  check('history follows the rename', /Renamed from guide\.md/.test(await p.$eval('.hs-item[data-i="3"]', (e) => e.textContent)));
  const meta = await p.$eval('.hs-item[data-i="2"]', (e) => ({ hash: e.querySelector('.hs-hash').textContent, author: e.querySelector('.hs-author').textContent, rel: e.querySelector('.hs-date').textContent, abs: e.querySelector('.hs-abs').textContent }));
  const expAbs = await p.evaluate(() => new Date(Date.parse('2026-10-05T14:22:00+03:00')).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }));
  check('commit row: short hash, author, relative + local date', /^[0-9a-f]{7,}$/.test(meta.hash) && meta.author === 'Dana Levi' && /ago|week|month|day/.test(meta.rel) && meta.abs === expAbs, JSON.stringify(meta));
  check('uncommitted changes selected first', await p.$eval('.hs-item.sel', (e) => e.classList.contains('hs-wt')) && /Unstaged/i.test(await p.$eval('.hs-item.sel', (e) => e.textContent)));
  check('uncommitted diff with word highlight', await p.$$eval('.df-add .wd', (w) => w.some((x) => x.textContent.includes('and private'))));

  await pickRow(2);
  const u = await p.evaluate(() => ({
    del: document.querySelectorAll('tr.df-del').length, add: document.querySelectorAll('tr.df-add').length,
    hunk: document.querySelector('.df-hunk')?.textContent.trim(), stat: document.querySelector('.hs-stat')?.textContent,
    nums: [...document.querySelectorAll('tr.df-del .df-ln')].map((t) => t.dataset.n).join(','),
    words: [...document.querySelectorAll('tr.df-add .wd')].map((w) => w.textContent),
    title: document.querySelector('.hs-dtitle').textContent,
  }));
  check('commit diff: unified rows, hunk header, line numbers', u.del === 3 && u.add === 3 && u.hunk.startsWith('@@ -1,12 +1,12 @@') && u.nums.startsWith('3,,8,,12,') && u.title === 'Clarify wording', JSON.stringify(u));
  check('commit diff: +/- stats and word-level highlights', /\+3.*−3/.test(u.stat) && u.words.includes('start') && u.words.includes('onto'), JSON.stringify(u.words));
  await p.click('.hs-mode[data-split="1"]');
  const sp = await p.evaluate(() => ({ split: !!document.querySelector('table.df-split'), pairs: [...document.querySelectorAll('tr.df-pair')].filter((r) => r.querySelector('td.df-del') && r.querySelector('td.df-add')).length }));
  check('split view pairs removed and added lines', sp.split && sp.pairs === 3, JSON.stringify(sp));
  check('split preference remembered', await p.evaluate(() => localStorage.getItem('markly.history.split')) === 'true');
  await p.click('.hs-mode[data-split="0"]');
  check('back to unified view', await p.$$eval('table.df-split', (t) => t.length) === 0);

  await pickRow(3);
  check('rename commit shown as rename', /File renamed/.test(await p.$eval('.hs-stat', (e) => e.textContent)) && /Renamed without changes/.test(await p.$eval('.hs-diff', (e) => e.textContent)));
  await pickRow(5);
  check('first commit shows the file as added', /\+7.*File added/.test(await p.$eval('.hs-stat', (e) => e.textContent)), await p.$eval('.hs-stat', (e) => e.textContent));
  await pickRow(1, [CLICK_KEY]);
  const cmpTitle = await p.$eval('.hs-dtitle', (e) => e.textContent);
  const cmpAdds = await p.$$eval('tr.df-add', (r) => r.length);
  const cmpDels = await p.$$eval('tr.df-del', (r) => r.length);
  const cmpStat = await p.$eval('.hs-stat', (e) => e.textContent);
  check('ctrl+click compares two commits', cmpTitle === 'Comparing two commits' && await p.$$eval('.hs-item.cmp', (e) => e.length) === 1, cmpTitle);
  check('comparison across the rename diffs the two versions', cmpAdds === 15 && cmpDels === 2 && !/File added/.test(cmpStat) && cmpStat.includes('docs/Guides ü/User guide.md'), `${cmpAdds} ${cmpDels} ${cmpStat}`);
  await p.click('[data-act="uncompare"]'); await settled();
  check('leave comparison', await p.$$eval('.hs-item.cmp', (e) => e.length) === 0);

  await p.click('.hs-item[data-i="2"] .hs-hash'); await sleep(150);
  const full = await clip();
  check('copy commit hash', /^[0-9a-f]{40}$/.test(full) && full.startsWith(meta.hash), full);

  // keyboard: up/down moves, Enter shows the file at that commit
  await p.focus('.hs-list');
  await p.keyboard.press('Home'); await p.keyboard.press('ArrowDown'); await sleep(200); await settled();
  check('Home / arrow keys move the selection', await p.$eval('.hs-item.sel', (e) => e.dataset.i) === '1');
  await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown'); await p.keyboard.press('ArrowDown');
  await sleep(200); await settled();
  await p.keyboard.press('Enter');
  await p.waitForSelector('#mk-revbar', { timeout: 5000 }); await sleep(200);
  const rv = await p.evaluate(() => ({ hidden: document.getElementById('mk-history').hidden, text: document.getElementById('mk-content').textContent, bar: document.getElementById('mk-revbar').textContent }));
  check('view file at commit (rendered, read-only banner)', rv.hidden && rv.text.includes('or drop it on the window') && !rv.text.includes('Shortcuts') && /Expand install steps/.test(rv.bar) && /Read-only/i.test(rv.bar), rv.bar.replace(/\s+/g, ' '));
  await p.click('#mk-revbar [data-act="history"]');
  await p.waitForSelector('#mk-history:not([hidden])');
  check('back to history keeps the selection', await p.$eval('.hs-item.sel', (e) => e.dataset.i) === '4');
  await p.keyboard.press('Escape');
  check('esc closes history', await p.$eval('#mk-history', (e) => e.hidden) && !!(await p.$('#mk-revbar')));
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.getElementById('mk-revbar'), null, { timeout: 5000 }).catch(() => {}); await sleep(100);
  check('esc returns to the current version', !(await p.$('#mk-revbar')) && (await p.$eval('#mk-content', (e) => e.textContent)).includes('and private'));
  await p.click('#btn-history'); await p.waitForSelector('#mk-history:not([hidden]) .hs-item.sel'); await settled();
  await pickRow(2); await p.click('[data-act="view"]'); await p.waitForSelector('#mk-revbar'); await sleep(300);
  const revShort = await p.$eval('#mk-revbar .hs-hash', (e) => e.textContent);
  await p.keyboard.press(REF_KEYS); await sleep(250);
  const refRev = (await clip()).split('\n')[0];
  check('copy reference: an earlier version names its commit', refRev.startsWith('`docs/Guides ü/User guide.md:') && refRev.includes(`as of commit ${revShort}`), refRev);
  await p.click('#mk-revbar [data-act="current"]');
  await p.waitForFunction(() => !document.getElementById('mk-revbar'), null, { timeout: 5000 }).catch(() => {}); await sleep(100);
  check('return to current version button', !(await p.$('#mk-revbar')) && (await p.$eval('#mk-content', (e) => e.textContent)).includes('Shortcuts'));
  await p.keyboard.press(REF_KEYS); await sleep(250);
  const refCur = (await clip()).split('\n')[0];
  check('copy reference: path relative to the Git repository, in backticks as it has spaces', /^`docs\/Guides ü\/User guide\.md:\d+(-\d+)?`/.test(refCur) && !refCur.includes('as of commit'), refCur);
  await p.click('#btn-history'); await p.waitForSelector('#mk-history:not([hidden])');
  await p.click('#btn-history');
  check('toolbar button closes history', await p.$eval('#mk-history', (e) => e.hidden));
  fs.rmSync(FX, { recursive: true, force: true });
}

// ---------------------------------------------------------------- 1.8.2: toolbar & status bar
{
  const F = '/tests/files/';
  const status = () => p.$$eval('#mk-status > *, #st-count > *', (a) => a.filter((e) => !e.children.length).map((e) => e.textContent));
  const ready = () => p.waitForSelector('body[data-ready="1"]');
  const fits = () => p.$eval('#mk-tools', (e) => e.scrollWidth <= e.clientWidth);
  await load(base); await p.waitForSelector('#mk-welcome:not([hidden])');
  check('start screen: no toolbar or status bar', await p.evaluate(() => ['mk-tools', 'mk-status'].every((id) => !document.getElementById(id).offsetHeight)));
  const TXT = path.join(ROOT, 'tests/files/count.txt'), MDF = path.join(ROOT, 'tests/files/count.md');
  fs.writeFileSync(TXT, 'Hello there 😀\r\nשלום עולם\r\n\r\nend');
  fs.writeFileSync(MDF, '# Title\n\n' + Array.from({ length: 80 }, (_, i) => `## Part ${i + 1}\n\nSome text in part ${i + 1}.\n`).join('\n'));
  await openDoc(F + 'count.txt'); await ready();
  check('status: lines, words, characters (an emoji and a line break are one each)', JSON.stringify(await status()) === JSON.stringify(['4 lines', '5 words', '28 characters', `${fs.statSync(TXT).size} B`, 'UTF-8', 'Text']), (await status()).join(' | '));
  await p.evaluate(() => { const r = document.createRange(), n = document.createTreeWalker(document.querySelector('.vw-body'), NodeFilter.SHOW_TEXT).nextNode(); r.setStart(n, 0); r.setEnd(n, 5); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.waitForFunction(() => /selected/.test(document.getElementById('st-count').textContent), null, { timeout: 2000 }).catch(() => {});
  check('status: counts the selected text', (await status())[0] === '1 line, 5 characters selected', (await status())[0]);
  await p.evaluate(() => getSelection().removeAllRanges());
  await p.waitForFunction(() => !/selected/.test(document.getElementById('st-count').textContent), null, { timeout: 2000 }).catch(() => {});
  check('status: back to the file without a selection', (await status())[0] === '4 lines');
  await openDoc(F + 'data.csv'); await ready();
  check('status: rows and columns of a table', (await status()).slice(0, 2).join() === '5 rows,4 columns', (await status()).join(' | '));
  await openDoc(F + 'blob.bin');
  check('binary file: no counts, no views', (await status()).filter((x) => /line|character/.test(x)).length === 0 && !(await p.$('#mk-tools .seg')));

  // Markdown: the document and its source, at the same place
  await openDoc(F + 'count.md'); await ready();
  check('markdown: Document and Source', (await p.$$eval('#tool-view button', (a) => a.map((b) => b.textContent + b.ariaPressed)).then((a) => a.join())) === 'Documenttrue,Sourcefalse');
  await p.$eval('#mk-content [data-line="203"]', (e) => { const s = document.getElementById('mk-scroller'); s.scrollTop += e.getBoundingClientRect().top - s.getBoundingClientRect().top; });
  const topOf = (sel) => p.evaluate((q) => document.querySelector(q).getBoundingClientRect().top - document.getElementById('mk-scroller').getBoundingClientRect().top, sel);
  await p.click('[data-seg="md"][data-val="source"]'); await p.waitForSelector('.vw-lines'); await ready();
  const at = await topOf('.vl:nth-child(203)');
  check('markdown source: as written, wrapped, at the same line', Math.abs(at) < 2 && await p.evaluate(() => document.querySelectorAll('.vl')[0].textContent === '# Title' && !!document.querySelector('.vw-lines.wrap.nums')), `${at}px`);
  check('markdown source: no contents, no pins', await p.evaluate(() => getComputedStyle(document.getElementById('btn-toc')).pointerEvents === 'none'));
  await p.click('[data-seg="md"][data-val="document"]'); await p.waitForFunction(() => !document.querySelector('.vw')); await ready();
  check('markdown: back to the document at the same place', Math.abs(await topOf('#mk-content [data-line="203"]')) < 2);
  await p.click('[data-seg="md"][data-val="source"]'); await p.waitForSelector('.vw-lines'); await ready();
  await openDoc('/samples/showcase.md'); await ready();
  check('another Markdown file opens as a document', !(await p.$('.vw')));

  // back and forward
  check('back is available, forward is not', await p.evaluate(() => !document.getElementById('btn-back').disabled && document.getElementById('btn-fwd').disabled));
  await p.click('#btn-back'); await p.waitForFunction(() => document.title.startsWith('count.md')); await ready();
  check('back button', !(await p.$eval('#btn-fwd', (e) => e.disabled)));
  await p.click('#btn-fwd'); await p.waitForFunction(() => document.title.startsWith('showcase.md')); await ready();
  check('forward button', await p.$eval('#btn-fwd', (e) => e.disabled));

  // narrow: what has no room is in the More menu
  await openDoc(F + 'data.json'); await ready();
  check('wide: everything fits, no More button', await fits() && await p.$eval('#btn-more', (e) => e.hidden));
  await p.setViewportSize({ width: 420, height: 800 });
  await p.waitForSelector('#btn-more:not([hidden])');
  check('narrow: the toolbar fits', await fits());
  check('narrow: contents, views, find and copy stay', await p.evaluate(() => ['btn-toc', 'tool-view', 'btn-find', 'btn-copy'].every((id) => document.getElementById(id).offsetWidth > 0)));
  await p.click('#btn-more');
  const items = await p.$$eval('#ctx-menu .ci-label', (a) => a.map((e) => e.textContent));
  check('More menu lists the rest', items.join() === 'Line numbers,Wrap long lines,Zoom out,Reset zoom,Zoom in,Page width: Normal,Print / Save as PDF', items.join(', ')); // the Graph button takes the room of the type tools
  await p.click('#ctx-menu button:has-text("Zoom in")');
  check('More menu: a tool works from there', (await p.$eval('#btn-zoom-reset', (e) => e.textContent)) === '110%' && await p.$eval('#ctx-menu', (e) => e.hidden));
  await p.click('#btn-more'); await p.click('#ctx-menu button:has-text("Reset zoom")');
  await openDoc(F + 'broken.json'); await ready(); await p.setViewportSize({ width: 660, height: 800 });
  await p.waitForFunction(() => document.getElementById('tool-note').clientWidth >= 260, null, { timeout: 2000 }).catch(() => {});
  check('a note comes before the tools that can move', await p.$eval('#tool-note', (e) => e.clientWidth >= 260) && await fits());
  await p.setViewportSize({ width: 1200, height: 800 });
  await p.waitForSelector('#btn-more', { state: 'hidden' });
  check('wide again: the tools are back', await p.evaluate(() => !document.querySelector('.tucked')));
  fs.rmSync(TXT); fs.rmSync(MDF);
  await load(base + '?file=/samples/showcase.md'); await ready(); // a fresh page, with nothing loaded on demand
}

// ---------------------------------------------------------------- 1.4: text, code & data files
{
  const F = '/tests/files/';
  const open = async (f) => { await openDoc(F + f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 8000 }); await sleep(150); };
  const st = () => p.evaluate(() => ({
    title: document.title, bar: ['mk-tools', 'mk-status'].map((id) => document.getElementById(id).innerText).join(' ').replace(/\s+/g, ' ').trim(),
    text: document.querySelector('.vw-body')?.innerText || '', lines: document.querySelectorAll('.vw-lines .vl').length,
    nums: !!document.querySelector('.vw-lines.nums'), hl: document.querySelectorAll('.vw-body .hljs-keyword, .vw-body .hljs-string, .vw-body .hljs-attr').length,
  }));
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('view.')) localStorage.removeItem(k); });
  const bundleBefore = await p.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /viewer|format|standalone|babel/.test(n)).length);
  check('viewer not loaded for Markdown', bundleBefore === 0, String(bundleBefore));

  await open('notes.txt'); let v = await st();
  check('txt: readable text view (wrapped, prose font, no numbers)', v.title === 'notes.txt — Markly' && /Text/.test(v.bar) && !v.nums && await p.$eval('.vw-lines', (e) => e.classList.contains('prose') && getComputedStyle(e.querySelector('code')).whiteSpace === 'pre-wrap'), v.bar);
  await p.click('[data-tog="textLines"]'); await p.waitForSelector('.vw-lines.nums');
  check('txt: line numbers toggle', (await st()).lines === 6);
  await p.click('[data-tog="textLines"]'); await p.waitForSelector('.vw-lines:not(.nums)');
  await open('README'); check('extensionless README opens as text', /Text/.test((await st()).bar));
  check('copy menu labels the file type', await (async () => { await p.click('#btn-copy'); const t = await p.$eval('#copy-content-sub', (e) => e.textContent); await p.keyboard.press('Escape'); return t.startsWith('Text file'); })());

  await open('sample.py'); v = await st();
  check('py: highlighted code with line numbers', v.nums && v.hl > 3 && v.lines === 22 && /Python/.test(v.bar), `${v.lines} lines, ${v.hl} tokens`);
  check('py: blank lines are not copied as characters', !v.text.includes('\u200b'));
  check('py: line numbers are not part of the text', !/^1/.test(v.text) && v.text.startsWith('"""Tiny'));
  await p.click('[data-tog="wrap"]'); await p.waitForSelector('.vw-lines.wrap');
  check('code: wrap toggle', true);
  await p.click('[data-tog="wrap"]'); await p.waitForSelector('.vw-lines:not(.wrap)');

  await open('data.json'); v = await st();
  check('json: pretty-printed by default, key order and number text kept', v.bar.includes('Formatted') && v.text.indexOf('"zeta"') < v.text.indexOf('"alpha"') && v.text.includes('12345678901234567890') && v.text.includes('"price": 1.50') && v.lines === 25, `${v.lines}`);
  await p.click('#btn-copy'); await p.waitForSelector('#copy-formatted:not([hidden])');
  await p.click('#copy-formatted'); await sleep(150);
  const fmtClip = await clip();
  check('copy formatted copies the formatted text', fmtClip.replace(/\r\n/g, '\n').startsWith('{\n  "name": "markly"')); // (Windows' clipboard uses CRLF)
  await p.click('#btn-copy'); await p.click('#copy-content'); await sleep(150);
  check('copy content copies the file as on disk', (await clip()) === fs.readFileSync(path.join(ROOT, 'tests/files/data.json'), 'utf8'));
  await p.click('[data-seg="fmt"][data-val="original"]'); await p.waitForSelector('[data-seg="fmt"][data-val="original"][aria-pressed="true"]');
  v = await st();
  check('formatted/original toggle shows the file as written', v.lines === 1 && v.text.startsWith('{"name":"markly"'));
  await p.click('#btn-copy'); check('copy formatted hidden in the original view', await p.$eval('#copy-formatted', (e) => e.hidden && !e.offsetParent)); await p.keyboard.press('Escape');
  await open('min.js'); check('original view is remembered', (await st()).lines === 2);
  await p.click('[data-seg="fmt"][data-val="formatted"]'); await p.waitForSelector('[data-seg="fmt"][data-val="formatted"][aria-pressed="true"]');
  check('js: formatted with Prettier', (await st()).text.includes('function f(x) {\n  if (x) {'));
  await open('app.ts'); check('ts: formatted (babel-ts)', (await st()).text.includes('interface User {\n  id: number;'));
  await open('style.css'); check('css: formatted', (await st()).text.startsWith('.a {\n  color: red;'));
  await open('messy.yaml'); check('yaml: formatted', (await st()).text.includes('features: [text, code, csv]'));
  await open('icon.svg'); await p.waitForFunction(() => /×/.test(document.getElementById('st-count').textContent));
  check('svg: shown as a picture, with a switch to its code', await p.evaluate(() => { const i = document.querySelector('.pic img'); return i.naturalWidth > 0 && i.offsetWidth > 100 && [...document.querySelectorAll('[data-seg="svg"]')].map((b) => b.textContent).join() === 'Picture,Code'; }));
  await p.click('[data-seg="svg"][data-val="code"]'); await p.waitForSelector('.vw-lines');
  check('svg: formatted as XML', (await st()).text.includes('\n  <g id="x">\n    <rect'));
  await open('config.toml'); v = await st(); check('toml: shown as written (no formatter), highlighted', !v.bar.includes('Formatted') && v.hl >= 1 && /TOML/.test(v.bar), v.bar);
  await open('broken.json'); v = await st();
  check('parse error: original with a subtle note', /couldn't format it/.test(v.bar) && v.text.startsWith('{"ok": true,'), v.bar);
  await open('bad.xml'); check('xml parse error note', /line 1/.test((await st()).bar));
  await open('settings.jsonc'); check('jsonc: comments kept, trailing commas tolerated', (await st()).text.includes('"editor.tabSize": 2, // two'));
  await open('Dockerfile'); check('Dockerfile highlighted', (await st()).hl >= 1);

  // CSV
  await open('data.csv');
  const col = (i) => p.$$eval('.vw-table tbody tr', (rows, i) => rows.map((r) => r.children[i].textContent), i);
  check('csv: table with header', (await p.$$eval('.vw-table thead th', (a) => a.length)) === 5 && (await col(1)).includes('Paris, Île-de-France'));
  check('csv: reuses the Markdown table style', await p.$eval('.vw-table', (t) => !!t.closest('.table-wrap')));
  await p.click('.vw-sort[data-col="2"]'); await sleep(100);
  check('csv: sort numbers ascending', JSON.stringify(await col(3)) === JSON.stringify(['53,151', '290,306', '467,875', '2,102,650', '3,850,809']), (await col(3)).join('|'));
  await p.click('.vw-sort[data-col="2"]'); await sleep(100);
  check('csv: sort descending', (await col(3))[0] === '3,850,809');
  await p.click('.vw-sort[data-col="2"]'); await sleep(100);
  check('csv: third click restores file order', (await col(1))[0] === 'Tel Aviv');
  await p.click('.vw-sort[data-col="0"]'); await sleep(100);
  check('csv: sort text', (await col(1))[0] === 'Berlin' && await p.$eval('th[aria-sort="ascending"]', (e) => !!e));
  await p.click('[data-seg="csv"][data-val="raw"]'); await p.waitForSelector('.vw-lines');
  check('csv: raw toggle', (await st()).text.startsWith('City,Country'));
  await p.click('[data-seg="csv"][data-val="table"]'); await p.waitForSelector('.vw-table');
  // filters, columns, copying
  await open('data.csv'); await p.waitForSelector('.vw-table');
  const count = () => p.$eval('#st-count', (e) => e.textContent);
  const rowsAre = (n) => p.waitForFunction((n) => document.querySelectorAll('.vw-table tbody tr').length === n, n, { timeout: 4000 }).then(() => true, () => false);
  await p.click('#mk-tools [data-act="filter"]');
  check('csv filter: the button shows a row of filters and goes to the first', await p.evaluate(() => document.activeElement.matches('.vw-filter[data-col="0"]')) && (await p.$$eval('.vw-filter', (a) => a.length)) === 4);
  await p.fill('.vw-filter[data-col="1"]', 'isr');
  check('csv filter: a word, with the count in the status bar', await rowsAre(3) && /^3 of 5 rows/.test(await count()), await count());
  check('csv filter: the typing keeps its place', await p.evaluate(() => document.activeElement.matches('.vw-filter[data-col="1"]')));
  await p.fill('.vw-filter[data-col="2"]', '>100000');
  check('csv filter: two columns together, numbers as numbers', await rowsAre(2));
  await p.click('.vw-sort[data-col="2"]');
  await p.waitForSelector('th[aria-sort]:not([aria-sort="none"])');
  check('csv filter: sorting keeps the filters, and sums the column', (await p.$$eval('.vw-table tbody tr', (a) => a.length)) === 2 && /sum 758,181/.test(await count()), await count());
  await p.fill('.vw-filter[data-col="0"]', 'zzz');
  check('csv filter: nothing found is said', await p.waitForFunction(() => /No rows match/.test(document.querySelector('.vw-table tbody').textContent), null, { timeout: 4000 }).then(() => true, () => false));
  await p.click('#mk-tools [data-act="filter"]');
  check('csv filter: the button clears them', await rowsAre(5) && !(await p.$('.vw-filter')));
  await p.click('#mk-tools [data-act="columns"]'); await p.waitForSelector('.vw-columns');
  await p.click('.vw-columns input[data-col="1"]');
  check('csv columns: one is hidden, the list stays open', (await p.$$eval('.vw-sort', (a) => a.map((e) => e.textContent))).join('|') === 'City|Population|Area km²' && !!(await p.$('.vw-columns')));
  await p.click('.vw-columns [data-header]');
  check('csv columns: without a header row, letters name the columns', (await p.$$eval('.vw-sort', (a) => a.map((e) => e.textContent))).join('|') === 'A|C|D' && await rowsAre(6));
  await p.click('.vw-columns [data-header]'); await p.click('.vw-columns [data-all]'); await p.keyboard.press('Escape');
  check('csv columns: all back, and Escape closes the list', !(await p.$('.vw-columns')) && (await p.$$eval('.vw-sort', (a) => a.length)) === 4);
  await p.click('#btn-copy');
  check('csv: can be copied as a Markdown table', (await p.$eval('#copy-formatted .ci-label', (e) => e.textContent)) === 'Copy as Markdown table' && await p.$eval('#copy-formatted', (e) => !e.hidden));
  await p.keyboard.press('Escape');
  check('csv: number headings are on the side of their numbers', (await p.$$eval('.vw-table thead th.num', (a) => a.map((e) => e.textContent))).join('|') === 'Population|Area km²');
  fs.writeFileSync(path.join(ROOT, 'tests/files/_long.csv'), ['n', ...Array.from({ length: 30 }, (_, i) => `column ${i}`)].join() + '\n' + Array.from({ length: 200 }, (_, r) => Array.from({ length: 31 }, (_, c) => `${r}x${c}`).join()).join('\n'));
  await open('_long.csv'); await p.waitForSelector('.vw-table');
  const stuck = await p.evaluate(async () => {
    const s = document.querySelector('#mk-scroller'); s.scrollTo(600, 1500);
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const at = s.getBoundingClientRect(), head = document.querySelector('.vw-table thead').getBoundingClientRect();
    const rn = [...document.querySelectorAll('.vw-table tbody .vw-rn')].find((e) => e.getBoundingClientRect().top > at.top + 100).getBoundingClientRect();
    return { top: Math.round(head.top - at.top), left: Math.round(rn.left - at.left), x: s.scrollLeft, y: s.scrollTop };
  });
  check('csv: scrolled both ways, the headings stay at the top and the row numbers at the side', stuck.x > 500 && stuck.y > 1000 && stuck.top === 0 && stuck.left === 0, JSON.stringify(stuck));
  fs.rmSync(path.join(ROOT, 'tests/files/_long.csv'));
  await open('scores.tsv'); check('tsv: tab separated', (await col(2)).join() === 'carol,alice,bob');

  // more text types, Hebrew cells, other separators
  await open('hebrew.csv'); await p.waitForSelector('.vw-table');
  check('csv: Hebrew cells run right to left, numbers left to right', await p.$$eval('.vw-table tbody tr:first-child td', (a) => getComputedStyle(a[1]).direction === 'rtl' && getComputedStyle(a[3]).direction === 'ltr'));
  check('csv: the line between columns is on the same side for Hebrew and other cells', await p.$$eval('.vw-table tbody td:not(:last-child)', (a) => a.every((e) => { const c = getComputedStyle(e); return c.borderRightWidth === '1px' && c.borderLeftWidth === '0px'; })));
  check('csv: a quoted Hebrew cell with a comma stays one cell', (await col(2))[1] === 'חיפה, ישראל', (await col(2)).join('|'));
  await open('pipes.psv'); await p.waitForSelector('.vw-table');
  check('psv: pipe separated table', (await col(2)).join() === 'alpha,beta');
  await open('captions.srt'); await p.waitForSelector('.vw-lines');
  check('srt: shown as subtitles text', /Subtitles/.test((await st()).bar));
  await open('events.jsonl'); v = await st(); check('jsonl: labelled and highlighted', /JSON Lines/.test(v.bar) && v.hl >= 1, v.bar);
  await open('paper.tex'); v = await st(); check('tex: LaTeX highlighted', /LaTeX/.test(v.bar) && v.hl >= 1, v.bar);
  await open('main.tf'); v = await st(); check('tf: Terraform shown as numbered text', /Terraform/.test(v.bar) && v.text.includes('aws_s3_bucket'), v.bar);

  // find inside a code view, not in the toolbar
  await open('sample.py');
  await p.keyboard.down('Control'); await p.keyboard.press('f'); await p.keyboard.up('Control');
  await p.$eval('#find-input', (e) => { e.value = ''; }); await p.type('#find-input', 'line'); await sleep(350);
  check('find skips the line numbers', (await p.$eval('#find-count', (e) => e.textContent)) === 'No results');
  await p.$eval('#find-input', (e) => { e.value = ''; }); await p.type('#find-input', 'items'); await sleep(350);
  check('find works in code', (await p.$eval('#find-count', (e) => e.textContent)) === '1 / 2');
  await p.keyboard.press('Escape');

  // HTML: source and sandboxed preview
  const external = [];
  // (CSP-blocked loads still show up as 'request' events; a response means one actually went out)
  const onReq = (r) => { if (!r.url().startsWith('http://localhost') && !r.url().startsWith('data:')) external.push(r.url()); };
  p.on('response', onReq);
  await open('page.html'); v = await st();
  check('html: source view (formatted) by default', v.bar.includes('Source') && v.text.includes('<h1>Hello from HTML</h1>') && !(await p.$('iframe')));
  await p.click('[data-seg="html"][data-val="preview"]'); await p.waitForSelector('iframe.vw-frame'); await sleep(800);
  const fr = await p.$eval('iframe.vw-frame', (f) => ({ sandbox: f.getAttribute('sandbox'), src: f.getAttribute('srcdoc') }));
  check('html preview: sandboxed frame without scripts', fr.sandbox === '' && !/<script|onerror|onclick|javascript:|<iframe|<form|<base|<link|http-equiv="refresh"/i.test(fr.src.replace(/http-equiv="Content-Security-Policy"/, '')), fr.src.length);
  check('html preview: styles and content kept', fr.src.includes('.box{border') && fr.src.includes('<h1>Hello from HTML</h1>'));
  check('html preview: links neutralized', !/href=/.test(fr.src));
  check('html preview: CSP blocks network loads', fr.src.includes("default-src 'none'"));
  check('html preview: nothing ran', !(await p.evaluate(() => window.__pwned)) && !(await p.$eval('iframe.vw-frame', (f) => { try { return !!f.contentWindow.document; } catch { return false; } })));
  check('html preview: no request left the machine', external.length === 0, external.join(' '));
  p.off('response', onReq);
  await p.click('[data-seg="html"][data-val="source"]'); await p.waitForSelector('.vw-lines');

  // binary, encodings, big files
  await open('blob.bin');
  check('binary file: friendly message', await p.$eval('.vw-binary', (e) => /blob\.bin/.test(e.textContent) && /doesn’t know this type/.test(e.textContent)));
  await open('utf16.txt'); check('UTF-16 (BOM) decoded', (await st()).text.trim() === 'Hi UTF-16');
  await open('bom.txt'); check('UTF-8 BOM stripped', (await st()).text.startsWith('BOM text'));
  v = await st(); check('plain UTF-8 and UTF-16 show no "detected" note', !/detected/.test(v.bar), v.bar);
  await open('win1255.txt'); v = await st();
  check('Windows-1255 text: Hebrew shown, encoding named in the status bar', v.text.startsWith('שלום עולם') && /Windows-1255 \(detected\)/.test(v.bar), v.bar);
  await open('win1255.csv'); await p.waitForSelector('.vw-table');
  check('Windows-1255 CSV: Hebrew cells in the table', (await p.$$eval('.vw-table tbody td', (a) => a.map((x) => x.textContent))).includes('תל אביב'));
  await open('win1252.txt'); v = await st();
  check('Windows-1252 text: accents shown, encoding named', v.text.includes('Café crème') && /Windows-1252 \(detected\)/.test(v.bar), v.bar);
  await open('utf8-stray.txt'); v = await st();
  check('UTF-8 with a stray bad byte stays UTF-8', v.text.startsWith('שלום עולם') && !/detected/.test(v.bar), v.bar);
  const big = path.join(ROOT, 'tests/files/.big.log');
  fs.writeFileSync(big, 'line of a big log file with some words in it\n'.repeat(130000));
  const bigJson = path.join(ROOT, 'tests/files/.big.json');
  fs.writeFileSync(bigJson, JSON.stringify(Array.from({ length: 60000 }, (_, i) => ({ i, name: 'item ' + i }))));
  const t0 = Date.now(); await open('.big.log'); const bigMs = Date.now() - t0; v = await st();
  check('file over 5 MB: plain text, no highlighting', /Large file/.test(v.bar) && v.hl === 0, `${(fs.statSync(big).size / 1e6).toFixed(1)} MB in ${bigMs} ms`);
  await open('.big.json'); v = await st();
  check('JSON over 1 MB on one line: laid out, without colours', v.text.startsWith('[\n  {\n    "i": 0,\n    "name": "item 0"\n  },') && v.hl === 0 && /Formatted/.test(v.bar), v.text.slice(0, 60));
  fs.rmSync(big); fs.rmSync(bigJson);

  // any file: known by its contents, asked about when large, with a card for what can't be shown
  {
    const made = [], put = (name, data) => { made.push(name); fs.writeFileSync(path.join(ROOT, 'tests/files', name), data); };
    const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; };
    const part = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]), n = Buffer.alloc(4), e = Buffer.alloc(4); n.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([n, b, e]); };
    const png = (w, h) => { const i = Buffer.alloc(13); i.writeUInt32BE(w, 0); i.writeUInt32BE(h, 4); i[8] = 8; i[9] = 2; return Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), part('IHDR', i), part('IDAT', deflateSync(Buffer.alloc(h * (w * 3 + 1), 90))), part('IEND', Buffer.alloc(0))]); };
    const counts = () => p.$eval('#st-count', (e) => e.textContent), type = () => p.$eval('#st-type', (e) => e.textContent);
    const card = () => p.$eval('.vw-card', (e) => e.innerText), say = () => p.$eval('.card-say', (e) => e.textContent);
    const pic = async () => { await p.waitForFunction(() => /×/.test(document.getElementById('st-count').textContent), null, { timeout: 5000 }); };
    const zoomBox = () => p.$eval('#btn-zoom-reset', (e) => e.textContent);
    const system = (o) => p.evaluate((x) => { window.__system = x && { opened: [], ...x }; }, o);

    put('plain-script', '#!/usr/bin/env python3\nprint("hi")\n'); await open('plain-script'); v = await st();
    check('no extension: a Python script is highlighted', await type() === 'Python' && v.hl > 0 && v.nums);
    put('settings', '{"b": 1, "a": [1, 2]}'); await open('settings'); check('no extension: JSON is formatted', await type() === 'JSON' && (await st()).text.startsWith('{\n  "b": 1'));
    put('notes-md', '# Plan\n\n- one\n- two **bold**\n'); await openDoc(F + 'notes-md'); await p.waitForSelector('body[data-ready="1"]');
    check('no extension: Markdown is rendered, with its source a click away', await p.evaluate(() => !document.querySelector('.vw') && document.querySelector('#mk-content h1')?.id === 'plan' && !!document.querySelector('[data-seg="md"]')));
    put('letter.qqq', 'Dear Dana,\nthis is text.\n'); await open('letter.qqq'); check('unknown extension: text is shown as text', (await st()).text.startsWith('Dear Dana') && await type() === 'Text');
    put('utf16-bare.txt', Buffer.from('Plain words, no mark\r\n', 'utf16le')); await open('utf16-bare.txt'); v = await st();
    check('UTF-16 without a mark is read', v.text.startsWith('Plain words') && /UTF-16 LE/.test(v.bar), v.bar);
    fs.copyFileSync(path.join(ROOT, 'tests/files/word.docx'), path.join(ROOT, 'tests/files/renamed.txt')); made.push('renamed.txt');
    await open('renamed.txt'); check('a Word document under another name opens as one', !!(await p.$('.vw-doc')) && await type() === 'Word');

    // pictures
    put('photo.png', png(3000, 1500)); await open('photo.png'); await pic();
    let box = await p.evaluate(() => { const i = document.querySelector('.pic img').getBoundingClientRect(), s = document.getElementById('mk-scroller'); return { w: i.width, h: i.height, sw: s.clientWidth, sh: s.clientHeight, over: s.scrollHeight > s.clientHeight || s.scrollWidth > s.clientWidth }; });
    check('picture: fits the window, with its size in the status bar', box.w <= box.sw && box.h <= box.sh && !box.over && Math.abs(box.w / box.h - 2) < 0.01 && /3,000 × 1,500 pixels/.test(await counts()) && /^\d+%$/.test(await zoomBox()) && await zoomBox() !== '100%', JSON.stringify(box) + (await counts()));
    check('picture: no text tools, no encoding', await p.evaluate(() => !document.querySelector('#mk-tools .seg') && document.getElementById('st-enc').textContent === ''));
    await p.click('[data-tog="picFit"]'); check('picture: actual size, and the zoom box says so', await p.$eval('.pic img', (i) => i.getBoundingClientRect().width) === 3000 && await zoomBox() === '100%');
    check('picture: the middle stays in the middle', await p.evaluate(() => { const s = document.getElementById('mk-scroller'), i = document.querySelector('.pic img').getBoundingClientRect(), v = s.getBoundingClientRect(); return Math.abs(i.left + i.width / 2 - v.left - s.clientWidth / 2) < 3 && Math.abs(i.top + i.height / 2 - v.top - s.clientHeight / 2) < 3; }));
    const at0 = await p.$eval('#mk-scroller', (e) => e.scrollLeft);
    await p.mouse.move(500, 400); await p.mouse.down(); await p.mouse.move(400, 380, { steps: 3 }); await p.mouse.up();
    check('picture: can be dragged', Math.abs(await p.$eval('#mk-scroller', (e) => e.scrollLeft) - at0 - 100) < 2);
    await p.keyboard.press('Control+='); check('picture: the zoom keys zoom it, not the text', await zoomBox() === '150%' && await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--zoom') === '1'), await zoomBox());
    await p.click('[data-tog="picFit"]'); await p.click('[data-tog="picDark"]'); check('picture: dark background', !!(await p.$('.pic.dark'))); await p.click('[data-tog="picDark"]');
    put('photo-without-a-name', png(40, 20)); await open('photo-without-a-name'); await pic(); check('no extension: a picture is shown, small ones at their own size', /40 × 20 pixels/.test(await counts()) && await zoomBox() === '100%', await zoomBox());
    put('viewbox.svg', '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 12" onload="window.__pwned=1"><script>window.__pwned=1</script><rect width="24" height="12"/></svg>');
    await open('viewbox.svg'); // Code was chosen above, and is remembered
    check('svg: the choice of code is remembered', !!(await p.$('.vw-lines'))); await p.click('[data-seg="svg"][data-val="picture"]'); await pic();
    check('svg without a size: drawn in its proportions, and its script never runs', await p.$eval('.pic img', (i) => Math.abs(i.offsetWidth / i.offsetHeight - 2) < 0.02) && !(await p.evaluate(() => window.__pwned)), await counts());
    put('broken.svg', '<svg xmlns="http://www.w3.org/2000/svg"><g>'); await open('broken.svg'); await p.waitForSelector('.vw-lines', { timeout: 5000 }).catch(() => {});
    check('svg that can’t be drawn: its code, with the reason', (await st()).text.includes('<g>') && /can’t be drawn/.test((await st()).bar), (await st()).bar);
    await p.click('[data-seg="svg"][data-val="picture"]'); // as the next files expect

    // video and sound: never played here, a button that opens the file in the system's own player
    await system({ apps: [] });
    for (const [name, head, what] of [['clip.mp4', '\0\0\0\x20ftypisom', 'Video'], ['clip.webm', '\x1aE\xdf\xa3\x01\0\0webm', 'Video'], ['song.mp3', 'ID3\x04\0', 'Audio'], ['beep.wav', 'RIFF\0\0\0\0WAVEfmt ', 'Audio']]) {
      put(name, Buffer.concat([Buffer.from(head, 'latin1'), Buffer.alloc(3000)])); await open(name); await p.waitForSelector('[data-card="app"]', { timeout: 3000 }).catch(() => {});
      await p.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); }; });
      if (!MAC) await p.click('[data-card="app"]', { timeout: 3000 }).catch(() => {}); // macOS names the programs instead: none here, one below
      check(`${name}: a card with a button that opens it in the default app, and no player`, new RegExp(`${what} · `).test(await card()) && /doesn’t play/.test(await say()) && !(await p.$('#mk-content video, #mk-content audio')) && (MAC ? /You have no program for it/.test(await say()) && !(await p.$('[data-card="app"]')) : (/Open in the default app/.test(await card()) && (await p.evaluate(() => window.__opened.join())).endsWith(name))), await card());
    }
    await system({ apps: [{ name: 'IINA', path: '/Applications/IINA.app' }] }); await openDoc('/samples/other.md'); await open('clip.mp4'); await p.waitForSelector('[data-card="app"]'); await p.click('[data-card="app"]');
    check('video: opens in the program the system names', /Open in IINA/.test(await card()) && (await p.evaluate(() => window.__system.opened.join())).endsWith('clip.mp4,/Applications/IINA.app'), await card());
    await system(null);

    // large files
    const line = 'a line of a very large log\n'; put('huge.log', line.repeat(Math.ceil(12 * 1048576 / line.length)) + 'the last line of the log\n');
    const t1 = Date.now(); await open('huge.log');
    check('large file: asks first, and names it', /huge\.log/.test(await card()) && /Log · 12\.0 MB/.test(await card()) && /waits for your word/.test(await say()) && !(await p.$('.vw-lines')), `${Date.now() - t1} ms`);
    check('large file: nothing to copy yet', await p.$eval('#btn-copy', (e) => e.disabled));
    await p.click('[data-card="start"]'); await p.waitForSelector('.vw-lines'); v = await st();
    check('large file: its beginning, cut at a whole line, and the bar says so', /The first 2\.0 MB of 12\.0 MB/.test(v.bar) && await p.$eval('.vw-lines', (e) => e.textContent.endsWith('a very large log') || e.textContent.endsWith('a very large log\n')), v.bar);
    await openDoc(F + 'huge.log', { keepScroll: true, history: false, silent: true }); check('large file: still the beginning when it is read again', !!(await p.$('.vw-lines')) && /The first/.test((await st()).bar));
    const partSeg = () => p.$$eval('#mk-tools [data-seg="part"]', (a) => a.map((x) => x.textContent + (x.getAttribute('aria-pressed') === 'true' ? '*' : '')).join());
    const edge = () => p.$eval('.vw-part', (e) => ({ text: e.textContent, before: !!e.nextElementSibling?.classList.contains('vw-body') }));
    check('large file: the toolbar offers its beginning, its end or all of it', (await partSeg()) === 'Beginning*,End,All', await partSeg());
    check('large file: where the text stops, how much more there is and the ways to it', /10\.0 MB more is not shown\.Show the endShow all/.test((await edge()).text) && !(await edge()).before, JSON.stringify(await edge()));
    await openDoc('/samples/other.md'); await open('huge.log'); check('large file: asks again when it is opened anew', !!(await p.$('.vw-card')));
    check('large file: the card offers the end too', /Show the end/.test(await card()), await card());
    await p.click('[data-card="end"]'); await p.waitForSelector('.vw-lines'); await sleep(300); v = await st();
    const atEnd = await p.$eval('#mk-scroller', (s) => s.scrollTop + s.clientHeight >= s.scrollHeight - 4);
    check('large file: its end, from a whole line, shown at its last line', /The last 2\.0 MB of 12\.0 MB/.test(v.bar) && await p.$eval('.vw-lines', (e) => /the last line of the log\n?$/.test(e.textContent) && e.textContent.startsWith('a line')) && atEnd && (await partSeg()) === 'Beginning,End*,All', `${v.bar} ${atEnd} ${await partSeg()}`);
    check('large file: the end says what comes before it, above the text', /10\.0 MB before this is not shown\.Show the beginningShow all/.test((await edge()).text) && (await edge()).before, JSON.stringify(await edge()));
    await p.click('.vw-part [data-val="start"]'); await p.waitForFunction(() => /The first/.test(document.getElementById('tool-note').textContent), null, { timeout: 10000 }).catch(() => {});
    check('large file: back to the beginning from the edge', /The first 2\.0 MB/.test((await st()).bar), (await st()).bar);
    await p.click('#mk-tools [data-seg="part"][data-val="all"]'); await p.waitForSelector('.vw-lines', { timeout: 20000 }); await p.waitForFunction(() => !document.querySelector('.vw-part'), null, { timeout: 20000 }).catch(() => {});
    check('large file: All reads the whole file, with no edge left', !(await p.$('.vw-part')) && await p.$eval('.vw-lines', (e) => e.textContent.length) > 12e6);
    await openDoc('/samples/other.md'); await open('huge.log');
    await p.click('[data-card="whole"]'); await p.waitForSelector('.vw-lines', { timeout: 20000 });
    check('large file: opened whole when told to', (await st()).bar.includes('Large file (12.0 MB)') && await p.$eval('.vw-lines', (e) => e.textContent.length) > 12e6);

    // what Markly can't show
    await system({ apps: [{ name: 'Photoshop', path: '/Applications/Photoshop.app' }, { name: 'Affinity', path: '/Applications/Affinity.app' }], picture: '/samples/images/banner.svg' });
    put('poster.psd', Buffer.concat([Buffer.from('8BPS\0\x01'), Buffer.alloc(500)])); await open('poster.psd'); await p.waitForSelector('.card-also:not([hidden])'); await p.waitForSelector('.card-pic.real img', { timeout: 5000 }).catch(() => {});
    check('Photoshop file: what it is, the system’s picture of it, and the programs for it', /Photoshop document/.test(await card()) && /Open in Photoshop/.test(await card()) && /Or in Affinity/.test(await card()) && !!(await p.$('.card-pic.real img')), await card());
    check('a card with programs doesn’t say there are none', !/no program|It opens in/.test(await say()), await say());
    await p.click('[data-card="app"][data-app*="Affinity"]');
    check('a program is opened on a click only, with that file', JSON.stringify(await p.evaluate(() => window.__system.opened)) === JSON.stringify([[F + 'poster.psd', '/Applications/Affinity.app']]));
    // a picture the web view can't draw (HEIC on an older macOS): decoded by the system, or the card
    await system({ decoded: '/tests/files/decoded.png' }); put('decoded.png', png(30, 20)); put('photo.heic', Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypheic'), Buffer.alloc(300)]));
    await openDoc('/samples/other.md'); await p.evaluate((f) => window.__marklyOpen(f), F + 'photo.heic');
    check('picture the web view can’t draw: decoded by the system', await p.waitForFunction(() => document.querySelector('.pic img')?.naturalWidth > 0, null, { timeout: 8000 }).then(() => true, () => false) && await p.$eval('.pic img', (i) => i.src.startsWith('blob:')));
    await system(null); await openDoc('/samples/other.md'); await open('photo.heic'); await p.waitForSelector('.vw-binary', { timeout: 8000 }).catch(() => {});
    check('picture neither can draw: the card', /can’t show this picture/.test(await say()), await card());
    await system({ apps: [] }); await openDoc('/samples/other.md'); await open('poster.psd'); await sleep(100);
    check('a card without programs says what opens it', /It opens in /.test(await say()) && !/undefined/.test(await say()), await say());
    put('tool', Buffer.concat([Buffer.from([0xcf, 0xfa, 0xed, 0xfe]), Buffer.alloc(300)])); await open('tool'); await sleep(50);
    check('a program is never offered to be opened', /Mac program/.test(await card()) && !(await p.$('[data-card="app"]')) && /never runs/.test(await say()));
    put('setup.msi', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(300)])); await open('setup.msi'); await sleep(50); check('nor an installer', !(await p.$('[data-card="app"]')));
    await system(null);
    await open('blob.bin'); await p.click('[data-card="text"]'); await p.waitForSelector('.vw-lines'); check('unknown data can be looked at as text', (await st()).text.length > 0);

    // .doc: the system's converter, or another format under the old name
    put('old.doc', Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), Buffer.alloc(600)])); await open('old.doc');
    check('old Word file: says what to do where the system can’t convert it', /only on a Mac/.test(await card()), await card());
    await system({ word: '<html><body><h1>Old letter</h1><p>שלום</p><img src="file:///etc/x.png"><script>window.__pwned=1</script></body></html>' }); await openDoc('/samples/other.md'); await open('old.doc');
    check('old Word file: converted by the system, cleaned like any document', /Old letter/.test(await p.$eval('.vw-doc', (e) => e.textContent)) && await p.$eval('.vw-doc p', (e) => e.dir) === 'rtl' && !(await p.$('.vw-doc img, .vw-doc script')) && !(await p.evaluate(() => window.__pwned)));
    await system(null);
    fs.copyFileSync(path.join(ROOT, 'tests/files/word.rtf'), path.join(ROOT, 'tests/files/really-rtf.doc')); made.push('really-rtf.doc');
    await openDoc('/samples/other.md'); await open('really-rtf.doc'); check('a .doc that is RTF inside is read', !!(await p.$('.vw-doc')));
    await openDoc('/samples/other.md');
    check('the zoom box shows the text’s zoom again', await zoomBox() === '100%');
    for (const n of made) fs.rmSync(path.join(ROOT, 'tests/files', n));
  }

  // links from Markdown open viewable files in Markly; folder browser
  fs.writeFileSync(path.join(ROOT, 'tests/files/links.md'), '# Links\n\n[the data](data.json) and [script](sample.py)\n');
  await openDoc(F + 'links.md'); await p.waitForSelector('body[data-ready="1"]');
  await p.click('#mk-content a[href="sample.py"]'); await p.waitForFunction(() => document.title.startsWith('sample.py'), null, { timeout: 5000 }).catch(() => {});
  check('link to a code file opens it in Markly', (await p.title()) === 'sample.py — Markly');
  await p.keyboard.down('Alt'); await p.keyboard.press('ArrowLeft'); await p.keyboard.up('Alt');
  await p.waitForFunction(() => document.title.startsWith('links.md'), null, { timeout: 5000 }).catch(() => {});
  check('back returns to the Markdown file (rendered)', (await p.title()) === 'links.md — Markly' && !(await p.$('.vw')));
  fs.rmSync(path.join(ROOT, 'tests/files/links.md'));

  // web links open in the default browser: links on click, URLs in code and plain text on Ctrl+click
  await p.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); }; });
  const opened = () => p.evaluate(() => window.__opened.splice(0));
  const ctrlClick = async (sel) => { await p.keyboard.down(CLICK_KEY); await p.click(sel); await p.keyboard.up(CLICK_KEY); await sleep(50); };
  fs.writeFileSync(path.join(ROOT, 'tests/files/weblinks.md'), '# Web\n\n[site](https://example.com/a?b=1&c=2) and https://example.org/auto.\n\n' +
    'Inline `https://example.net/inline` code.\n\n```bash\ncurl "https://api.example.com/v1/items?x=1&y=2"\n```\n\n[`https://example.com/in-link`](https://example.com/target)\n\n' +
    '[titled](https://example.com/t "Docs") and [a file](data.json)\n');
  await openDoc(F + 'weblinks.md'); await p.waitForSelector('body[data-ready="1"]'); await sleep(150);
  await p.click('#mk-content a[href^="https://example.com/a"]'); await p.click('#mk-content a[href^="https://example.org"]'); await sleep(50);
  check('markdown: web links open in the browser on click', JSON.stringify(await opened()) === JSON.stringify(['https://example.com/a?b=1&c=2', 'https://example.org/auto']));
  check('markdown: URLs in code are marked, trailing quote/punctuation left out', JSON.stringify(await p.$$eval('#mk-content .bare-url', (a) => a.map((e) => e.dataset.url))) ===
    JSON.stringify(['https://example.net/inline', 'https://api.example.com/v1/items?x=1&y=2', 'https://example.com/in-link']));
  await p.click('#mk-content pre .bare-url'); await sleep(50);
  check('code URL: plain click does not open it', (await opened()).length === 0);
  await ctrlClick('#mk-content pre .bare-url');
  check('code URL: Ctrl+click opens it', (await opened())[0] === 'https://api.example.com/v1/items?x=1&y=2');
  await p.click('#mk-content a .bare-url'); await sleep(50);
  check('code inside a link follows the link', (await opened())[0] === 'https://example.com/target');
  check('link tooltips show the address, after the link\'s own title', JSON.stringify(await p.$$eval('#mk-content a[href^="https://example.com/a"], #mk-content a[href="https://example.com/t"], #mk-content a[href="data.json"]', (a) => a.map((e) => e.title))) ===
    JSON.stringify(['https://example.com/a?b=1&c=2', 'Docs\nhttps://example.com/t', 'data.json']));
  await p.click('#mk-content a[href^="https://example.org"]', { button: 'middle' }); await p.click('#mk-content pre .bare-url', { button: 'middle' }); await sleep(50);
  check('middle-click opens links and code URLs', JSON.stringify(await opened()) === JSON.stringify(['https://example.org/auto', 'https://api.example.com/v1/items?x=1&y=2']));
  check('copy code keeps the URL text', await p.$eval('#mk-content pre code', (e) => e.textContent.includes('curl "https://api.example.com/v1/items?x=1&y=2"')));

  // right-click menu: selected text (copy, search or open) and links (open, copy address)
  const rightClick = (sel, select) => p.evaluate(([sel, select]) => {
    const el = document.querySelector(sel);
    if (select) { const r = document.createRange(); r.selectNodeContents(el); getSelection().removeAllRanges(); getSelection().addRange(r); }
    else getSelection().removeAllRanges();
    const b = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 4, clientY: b.top + 4 }));
    const m = document.getElementById('ctx-menu');
    return m.hidden ? null : [...m.querySelectorAll('.ci-label')].map((e) => e.textContent);
  }, [sel, select]);
  const pick = async (i) => { await p.click(`#ctx-menu button[data-i="${i}"]`); await sleep(100); };
  check('right-click selected text: copy, copy reference, search, highlight, pin', JSON.stringify(await rightClick('#mk-content h1', true)) === JSON.stringify(['Copy', 'Copy reference', 'Search Google for “Web”', 'Highlight', 'Pin this spot']));
  await pick(2);
  check('search opens Google with the selection (without the heading\'s #)', (await opened())[0] === 'https://www.google.com/search?q=Web' && await p.$eval('#ctx-menu', (e) => e.hidden));
  await rightClick('#mk-content h1', true); await pick(0);
  check('copy from the right-click menu', (await clip()) === 'Web');
  check('right-click a selected URL: open instead of search', JSON.stringify(await rightClick('#mk-content p code .bare-url', true)) === JSON.stringify(['Copy', 'Copy reference', 'Open in browser', 'Highlight', 'Pin this spot']));
  await pick(2);
  check('open selected URL', (await opened())[0] === 'https://example.net/inline');
  check('right-click a link: open and copy address', JSON.stringify(await rightClick('#mk-content a[href^="https://example.com/a"]', false)) === JSON.stringify(['Open link in browser', 'Copy link address', 'Copy reference', 'Pin this spot']));
  await pick(1);
  check('copy link address', (await clip()) === 'https://example.com/a?b=1&c=2');
  check('right-click plain text without a selection: copy reference and pin', JSON.stringify(await rightClick('#mk-content h1', false)) === JSON.stringify(['Copy reference', 'Pin this spot']));
  await p.keyboard.press('Escape');
  await rightClick('#mk-content pre .bare-url', false); await p.keyboard.press('Escape');
  check('Esc closes the right-click menu', await p.$eval('#ctx-menu', (e) => e.hidden));
  await p.focus('#mk-scroller'); await rightClick('#mk-content h1', false); await p.keyboard.press('Escape');
  check('the page has the focus again after the right-click menu, so keys scroll it', await p.evaluate(() => document.activeElement.id === 'mk-scroller'));
  fs.rmSync(path.join(ROOT, 'tests/files/weblinks.md'));

  fs.writeFileSync(path.join(ROOT, 'tests/files/urls.txt'), 'Docs: https://example.com/docs, and (https://example.com/x).\nNo link: ftp://example.com\n');
  await open('urls.txt');
  check('txt: URLs marked', JSON.stringify(await p.$$eval('.vw-body .bare-url', (a) => a.map((e) => e.dataset.url))) === JSON.stringify(['https://example.com/docs', 'https://example.com/x']));
  check('txt: text unchanged', (await st()).text.startsWith('Docs: https://example.com/docs, and (https://example.com/x).'));
  await p.hover('.vw-body .bare-url');
  check('txt: URL hint on hover', (await p.$eval('.vw-body .bare-url', (e) => e.title)).includes('click to open'));
  await ctrlClick('.vw-body .bare-url');
  check('txt: Ctrl+click opens the URL', (await opened())[0] === 'https://example.com/docs');
  fs.rmSync(path.join(ROOT, 'tests/files/urls.txt'));
  await open('page.html'); await ctrlClick('.vw-body .bare-url');
  check('html source: URLs in attributes open on Ctrl+click', (await opened())[0] === 'https://example.com');
}

// ---------------------------------------------------------------- JSON graph view
{
  const F = '/tests/files/';
  const TMPJ = [];
  const writeTmp = (name, text) => { fs.writeFileSync(path.join(ROOT, 'tests/files', name), text); TMPJ.push(name); };
  const open = async (f) => { await openDoc(F + f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 8000 }); };
  const gn = () => p.$$eval('.gn', (a) => a.length);
  const waitGn = (n) => p.waitForFunction((n) => document.querySelectorAll('.gn').length === n, n, { timeout: 5000 });
  const status = () => p.$eval('#st-count', (e) => e.innerText.replace(/\s+/g, ' ').trim());
  const zoomText = () => p.$eval('#btn-zoom-reset', (e) => e.textContent);
  const toGraph = async () => { await p.click('[data-seg="fmt"][data-val="graph"]'); await p.waitForSelector('.gr .gn'); };
  const rowPos = (key, within) => p.evaluate(([key, within]) => {
    for (const r of document.querySelectorAll('.gr-row')) {
      if (r.querySelector('.gk').textContent === key && (!within || r.closest('.gn').textContent.includes(within))) { const b = r.querySelector('.gk').getBoundingClientRect(); return { x: b.x + 4, y: b.y + b.height / 2 }; }
    }
    return null;
  }, [key, within]);
  const clickRow = async (key, within) => { const q = await rowPos(key, within); await p.mouse.click(q.x, q.y); };
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('view.')) localStorage.removeItem(k); });

  // the chunk is not loaded before Graph is chosen
  await open('data.json');
  const loaded = () => p.evaluate(() => performance.getEntriesByType('resource').map((r) => r.name).filter((n) => /\/graph[-.]/.test(n)).length);
  check('graph: not loaded when a JSON file is opened', (await loaded()) === 0);
  check('graph: JSON toolbar offers Formatted, Original and Graph, Formatted on', await p.$$eval('[data-seg="fmt"]', (a) => a.map((b) => b.dataset.val + b.getAttribute('aria-pressed')).join()) === 'formattedtrue,originalfalse,graphfalse');
  check('graph: no graph tools in the text view', !(await p.$('[data-tog="grFit"]')));

  await open('graph.json'); await toGraph();
  check('graph: chunk and style loaded on use', (await loaded()) >= 2);
  const room = await p.$$eval('.gn:not(.lod) .gk', (a) => Math.min(...a.map((e) => { const r = document.createRange(); r.selectNodeContents(e); return e.getBoundingClientRect().width - r.getBoundingClientRect().width; })));
  check('graph: the longest key has room to spare, for engines that draw text a little wider', room >= 1.5, String(room));
  check('graph: a box for every object and list, short lists of values in their row', await gn() === 9 && (await p.$$eval('.t-list', (a) => a.map((e) => [...e.children].map((c) => c.textContent).join()).join('|'))) === 'json,graph,viewer|אחד,שניים,three', String(await gn()));
  const edges = () => p.$$eval('.gr-e:not(.hot)', (a) => a.map((e) => (e.getAttribute('d')?.match(/M/g) || []).length));
  check('graph: an edge for every box but the first, in the colour of its branch', (await edges()).join() === '5,2,1,0,0,0', (await edges()).join());
  check('graph: the first box has the name of the file, the items of a list their title', (await p.$$eval('.gn-k', (a) => a.map((e) => e.textContent))).slice(0, 5).join() === 'graph.json,list,First,Second,owner', (await p.$$eval('.gn-k', (a) => a.map((e) => e.textContent))).join());
  check('graph: true and false have a dot, filled or not', (await p.$$eval('.gb', (a) => a.map((e) => e.className).join())) === 'gb on,gb');
  check('graph: status bar counts the nodes', (await status()) === '11 nodes', await status());
  check('graph: Graph is pressed, with its tools and without line numbers or wrap', await p.evaluate(() => document.querySelector('[data-val="graph"]').getAttribute('aria-pressed') === 'true' && ['grCollapse', 'grExpand', 'grFit'].every((t) => document.querySelector(`[data-tog="${t}"]`)?.title) && !document.querySelector('[data-tog="lines"], [data-tog="wrap"]')));
  check('graph: the tree and its items for assistive technology', await p.evaluate(() => document.querySelector('.gr').getAttribute('role') === 'tree' && [...document.querySelectorAll('.gn')].every((e) => e.getAttribute('role') === 'treeitem' && e.getAttribute('aria-level'))));
  check('graph: the page does not scroll', await p.$eval('#mk-scroller', (e) => getComputedStyle(e).overflow === 'hidden'));

  // select, path in the status bar, copy path
  await clickRow('title', 'Second');
  check('graph: click selects, the status bar shows the path', (await status()).endsWith('list[1].title'), await status());
  await clickRow('owner', 'Second');
  check('graph: a row with an object selects that object', (await status()).endsWith('list[1].owner'));
  let q = await rowPos('email'); await p.mouse.click(q.x, q.y, { button: 'right' });
  await p.waitForSelector('#ctx-menu:not([hidden])');
  const items = await p.$$eval('#ctx-menu .ci-label', (a) => a.map((e) => e.textContent));
  check('graph: right-click menu: copy path, copy value, show in text', items.join() === 'Copy path,Copy value,Show in the text', items.join());
  await p.click('#ctx-menu .copy-item >> text=Copy path');
  check('graph: Copy path copies the path', (await clip()) === 'list[1].owner.email', await clip());
  q = await rowPos('email'); await p.mouse.click(q.x, q.y, { button: 'right' });
  await p.click('#ctx-menu .copy-item >> text=Copy value');
  check('graph: Copy value copies the value', (await clip()) === 'dana@example.com');
  { const was = await status(); await p.keyboard.press('ArrowUp'); check('graph: the arrow keys work again after the right-click menu', (await status()) !== was && await p.evaluate(() => document.activeElement.matches('.gr')), `${was} -> ${await status()}`); }
  await p.hover('.gn.is-sel, .gn');
  await p.evaluate(() => document.querySelector('.gn:nth-of-type(1) .gn-copy').click());
  check('graph: the button on a box copies its path', (await clip()) === '$' , await clip());

  // collapse and expand
  const before = await gn();
  q = await p.evaluate(() => { const b = [...document.querySelectorAll('.gr-row')].find((r) => r.querySelector('.gk').textContent === 'list').querySelector('.gc').getBoundingClientRect(); return { x: b.x + 9, y: b.y + 9 }; });
  await p.mouse.click(q.x, q.y); await waitGn(before - 5);
  check('graph: the button on a row folds the box it leads to, with its subtree', true, `${before} -> ${await gn()}`);
  check('graph: a folded row says Expand', await p.$$eval('.gc', (a) => a.some((b) => b.getAttribute('aria-label') === 'Expand')));
  await p.$eval('.gc[aria-label="Expand"]', (b) => b.click()); await waitGn(before);
  await p.click('[data-tog="grCollapse"]'); await waitGn(1);
  check('graph: Collapse all leaves the first box', true);
  await p.click('[data-tog="grExpand"]'); await waitGn(before);
  check('graph: Expand all shows everything', true);

  // find
  await p.keyboard.down('Control'); await p.keyboard.press('f'); await p.keyboard.up('Control');
  await p.$eval('#find-input', (e) => { e.value = ''; }); await p.type('#find-input', 'dana');
  await p.waitForFunction(() => /^\d+ \/ \d+$/.test(document.getElementById('find-count').textContent));
  check('graph: Ctrl+F finds in the data (keys and values)', (await p.$eval('#find-count', (e) => e.textContent)) === '1 / 4', await p.$eval('#find-count', (e) => e.textContent));
  check('graph: the current match is marked, the others too', await p.$$eval('.gr-row.is-cur', (a) => a.length) === 1 && await p.$$eval('.gr-row.is-hit', (a) => a.length) >= 3);
  const p1 = await status();
  await p.keyboard.press('Enter');
  check('graph: Enter goes to the next match, the status bar follows', (await p.$eval('#find-count', (e) => e.textContent)) === '2 / 4' && (await status()) !== p1, await status());
  await p.keyboard.press('Shift+Enter'); await p.keyboard.press('Shift+Enter');
  check('graph: Shift+Enter goes back, around the end', (await p.$eval('#find-count', (e) => e.textContent)) === '4 / 4');
  await p.keyboard.press('Escape');
  check('graph: closing find clears the marks', await p.$$eval('.gr-row.is-hit, .gr-row.is-cur', (a) => a.length) === 0);
  // a match inside folded boxes opens them
  await p.click('[data-tog="grCollapse"]'); await waitGn(1);
  await p.keyboard.down('Control'); await p.keyboard.press('f'); await p.keyboard.up('Control');
  await p.$eval('#find-input', (e) => { e.value = ''; }); await p.type('#find-input', 'viewer');
  await p.waitForFunction(() => document.getElementById('find-count').textContent === '1 / 1');
  await p.waitForSelector('.gr-row.is-cur');
  check('graph: a match in a folded box opens the boxes above it and shows it', (await status()).endsWith('list[1].tags[2]') && await gn() >= 4, await status());
  await p.$eval('#find-input', (e) => { e.value = ''; }); await p.type('#find-input', 'zzzz');
  await p.waitForFunction(() => document.getElementById('find-count').textContent === 'No results');
  check('graph: no results are said', true);
  await p.keyboard.press('Escape');
  await p.click('[data-tog="grExpand"]'); await waitGn(before);

  // keys: tree navigation, then to the text
  await p.evaluate(() => document.querySelector('.gr').focus());
  await clickRow('title', 'Second');
  const key = async (k) => { await p.keyboard.press(k); await sleep(30); return status(); };
  check('graph: Up goes to the row above', (await key('ArrowUp')).endsWith('list[1].id'));
  check('graph: Left goes to the parent', (await key('ArrowLeft')).endsWith('list[1]') && !(await status()).endsWith('list[1].id'));
  check('graph: Down goes to the next row of the box', (await key('ArrowDown')).endsWith('list[2]'));
  check('graph: Right goes into the box', (await key('ArrowRight')).endsWith('list[2].id'));
  check('graph: End goes to the last row', (await key('End')).endsWith('list[2].tags'));
  check('graph: Space folds an object, Right opens it again', await (async () => { const n = await gn(); await key('ArrowLeft'); await key('ArrowUp'); await p.keyboard.press('Space'); await sleep(50); const less = (await gn()) < n; await p.keyboard.press('ArrowRight'); await sleep(50); return less && (await gn()) === n; })());
  await p.keyboard.press('Enter');
  await p.waitForSelector('.vw-lines .vl');
  check('graph: Enter shows the line in the text (Formatted), flashing it', await p.waitForFunction(() => document.querySelector('.vl.ref-flash'), null, { timeout: 3000 }).then(() => true, () => false));
  const sel = await p.$eval('.vl.ref-flash', (e) => e.textContent.trim());
  check('graph: ... the line of that value', sel.startsWith('"tags"') || sel.startsWith('"id"') || sel.startsWith('{'), sel);
  check('graph: leaving the graph leaves Formatted on, and the zoom label is the app\'s', await p.$eval('[data-val="formatted"]', (e) => e.getAttribute('aria-pressed') === 'true') && (await zoomText()) === '100%');
  // Original: its own lines
  await p.click('[data-seg="fmt"][data-val="original"]'); await p.waitForSelector('.vw-lines .vl');
  await toGraph(); await clickRow('title', 'Third');
  await p.keyboard.press('Enter'); await p.waitForSelector('.vl.ref-flash');
  const orig = await p.$eval('.vl.ref-flash', (e) => e.textContent.trim());
  check('graph: in Original the line is the file\'s own', orig.startsWith('{ "id": 3'), orig);
  await p.click('[data-seg="fmt"][data-val="formatted"]'); await p.waitForSelector('.vw-lines .vl');
  // double click does the same
  await toGraph(); q = await rowPos('zoom'); await p.mouse.dblclick(q.x, q.y);
  await p.waitForSelector('.vl.ref-flash');
  check('graph: double click goes to the line', (await p.$eval('.vl.ref-flash', (e) => e.textContent.trim())).startsWith('"zoom"'));

  // zoom: keys, buttons and wheel go to the graph, not to the page
  await toGraph();
  const appZoom = () => p.evaluate(() => document.documentElement.style.getPropertyValue('--zoom') || '1');
  const z0 = await appZoom(), l0 = await zoomText();
  await p.keyboard.down('Control'); await p.keyboard.press('Equal'); await p.keyboard.up('Control');
  const l1 = await zoomText();
  check('graph: Ctrl+= zooms the graph, not the page', parseInt(l1) > parseInt(l0) && (await appZoom()) === z0, `${l0} -> ${l1}`);
  await p.click('#btn-zoom-out'); await p.click('#btn-zoom-out');
  check('graph: the zoom buttons too', parseInt(await zoomText()) < parseInt(l0));
  await p.click('#btn-zoom-reset');
  check('graph: the percentage resets to 100%', (await zoomText()) === '100%');
  const tr = () => p.$eval('.gr-layer', (e) => e.style.transform);
  const box = await p.$eval('.gr', (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await p.mouse.move(box.x, box.y);
  let t0 = await tr();
  await p.mouse.wheel(0, 120);
  await p.waitForFunction((t) => document.querySelector('.gr-layer').style.transform !== t, t0);
  check('graph: the wheel pans', true);
  t0 = await tr(); const lz = await zoomText();
  await p.keyboard.down('Control'); await p.mouse.wheel(0, -200); await p.keyboard.up('Control');
  await p.waitForFunction((l) => document.getElementById('btn-zoom-reset').textContent !== l, lz);
  check('graph: Ctrl+wheel (the pinch of Chrome) zooms the graph', parseInt(await zoomText()) > parseInt(lz) && (await appZoom()) === z0, `${lz} -> ${await zoomText()}`);
  const lg = await zoomText();
  await p.evaluate(() => { const el = document.querySelector('.gr'); const ev = (t, s) => { const e = new Event(t, { cancelable: true, bubbles: true }); e.scale = s; e.clientX = 300; e.clientY = 300; el.dispatchEvent(e); return e.defaultPrevented; }; window.__pinch = [ev('gesturestart', 1), ev('gesturechange', 1.5)]; });
  check('graph: the pinch of WebKit (gesture events) zooms too', parseInt(await zoomText()) > parseInt(lg) && await p.evaluate(() => window.__pinch.every(Boolean)), `${lg} -> ${await zoomText()}`);
  await p.click('[data-tog="grFit"]');
  t0 = await tr(); const st0 = await status();
  await p.mouse.move(box.x - 300, box.y - 150); await p.mouse.down(); await p.mouse.move(box.x - 200, box.y - 100, { steps: 4 }); await p.mouse.up();
  check('graph: dragging pans, and does not select', (await tr()) !== t0 && (await status()) === st0);
  // a page that is not the graph zooms as before
  await p.click('[data-seg="fmt"][data-val="formatted"]'); await p.waitForSelector('.vw-lines .vl');
  await p.keyboard.down('Control'); await p.keyboard.press('Equal'); await p.keyboard.up('Control');
  check('graph: out of it, the zoom keys zoom the page again', (await zoomText()) === '110%' && (await appZoom()) !== z0);
  await p.keyboard.down('Control'); await p.keyboard.press('Digit0'); await p.keyboard.up('Control');

  // only the file on screen is a graph
  await toGraph();
  await open('data.json');
  check('graph: another file opens as Formatted', await p.$eval('[data-val="formatted"]', (e) => e.getAttribute('aria-pressed') === 'true') && !(await p.$('.gr')));
  await open('graph.json');
  check('graph: ... and coming back is not the graph either', !(await p.$('.gr')));
  await toGraph();

  // Hebrew
  check('graph: every key and value has dir=auto', await p.evaluate(() => [...document.querySelectorAll('.gk, .gv')].every((e) => e.getAttribute('dir') === 'auto')));
  check('graph: Hebrew keys and values run right to left, the others left to right', await p.evaluate(() => {
    const dir = (t) => { const e = [...document.querySelectorAll('.gk, .gv')].find((x) => x.textContent === t); return e && getComputedStyle(e).direction; };
    return dir('שם') === 'rtl' && dir('דנה כהן') === 'rtl' && dir('name') === 'ltr' && dir('Dana דנה 42') === 'ltr';
  }));
  await p.click('.ch >> text=viewer');
  check('graph: a chip is a value of its own', (await status()).endsWith('list[1].tags[2]') && await p.$eval('.ch.is-sel', (e) => e.textContent) === 'viewer', await status());
  await clickRow('שם');
  check('graph: a Hebrew key in the path', (await status()).endsWith('["עברית"]["שם"]'), await status());

  // dark theme
  const lum = (c) => { const m = c.match(/\d+/g).map(Number); return (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255; };
  const theme = async (t) => { await p.click('#btn-theme'); await p.click(`#theme-menu [data-set="${t}"]`); await p.click('#btn-theme'); };
  await theme('light');
  const light = await p.$eval('.gn', (e) => getComputedStyle(e).backgroundColor);
  await theme('dark');
  const dark = await p.$eval('.gn', (e) => getComputedStyle(e).backgroundColor);
  const text = await p.$eval('.gv.t-string', (e) => getComputedStyle(e).color);
  check('graph: dark theme: dark boxes with light text', lum(dark) < 0.2 && lum(text) > 0.5 && light !== dark, `${light} / ${dark} / ${text}`);
  await p.evaluate(() => { localStorage.removeItem('markly.theme'); });

  // paging
  writeTmp('_graph_long.json', JSON.stringify({ items: Array.from({ length: 170 }, (_, i) => i) }));
  await open('_graph_long.json'); await toGraph();
  await p.click('[data-tog="grExpand"]');
  check('graph: a long array shows 50 items and the rest as "+120 more"', await p.$$eval('.gn .gr-row', (a) => a.length) === 1 + 50 && (await p.$eval('.gn-more', (e) => e.textContent)) === '+120 more');
  await p.click('.gn-more');
  await p.waitForFunction(() => document.querySelectorAll('.gr-row').length === 1 + 100);
  check('graph: "more" shows the next 50', (await p.$eval('.gn-more', (e) => e.textContent)) === '+70 more');

  // does not parse, does not fit
  await open('broken.json'); await toGraph().catch(() => {});
  await p.waitForFunction(() => /No graph/.test(document.getElementById('tool-note').textContent), null, { timeout: 5000 });
  check('graph: a file that does not parse shows its text with the reason', await p.$$eval('.vw-lines .vl', (a) => a.length) > 1 && /No graph: Unexpected (token|comma)/.test(await p.$eval('#tool-note', (e) => e.textContent)), await p.$eval('#tool-note', (e) => e.textContent));
  check('graph: ... and Graph can still be chosen', await p.$eval('[data-val="graph"]', (e) => !e.disabled));
  await open('settings.jsonc'); await toGraph();
  check('graph: JSONC with comments and a trailing comma draws', (await gn()) === 2);

  // YAML and TOML
  const segs = () => p.$$eval('[data-seg="fmt"]', (a) => a.map((b) => b.dataset.val + (b.getAttribute('aria-pressed') === 'true' ? '*' : '')).join());
  const flashed = () => p.waitForSelector('.vl.ref-flash', { timeout: 3000 }).then((e) => e.evaluate((x) => x.textContent.trim()), () => '');
  const valueOf = (key, within) => p.evaluate(([key, within]) => { const r = [...document.querySelectorAll('.gr-row')].find((x) => x.querySelector('.gk').textContent === key && (!within || x.closest('.gn').querySelector('.gn-k').textContent === within)); return r && `${r.querySelector('.gv').className.replace('gv ', '')}:${r.querySelector('.gv').textContent}`; }, [key, within]);
  await open('graph.yaml');
  check('graph: YAML offers Formatted, Original and Graph', (await segs()) === 'formatted*,original,graph', await segs());
  await toGraph();
  check('graph: YAML: Graph is pressed, the first box has the name of the file', (await segs()) === 'formatted,original,graph*' && (await p.$eval('.gn.root .gn-k', (e) => e.textContent)) === 'graph.yaml');
  check('graph: YAML: values, a tag and an empty value', (await valueOf('retries')) === 't-number:3' && (await valueOf('POSTGRES_PASSWORD')) === 't-string:!secret db_password' && (await valueOf('owner')) === 't-null:null' && (await valueOf('max-file')) === 't-string:"3"', [await valueOf('retries'), await valueOf('POSTGRES_PASSWORD'), await valueOf('owner'), await valueOf('max-file')].join(' | '));
  check('graph: YAML: an alias is shown as in the file', (await valueOf('<<', 'web')) === 't-alias:*defaults', await valueOf('<<', 'web'));
  { const q = await rowPos('<<', 'nginx'); await p.mouse.click(q.x, q.y, { button: 'right' }); }
  await p.click('#ctx-menu button >> text=Go to what it stands for').catch(() => {});
  check('graph: YAML: ... and its menu goes to what it stands for', (await status()).endsWith(' defaults'), await status());
  await clickRow('image', 'postgres');
  check('graph: YAML: the path of a value', (await status()).endsWith('services.db.image'), await status());
  await p.keyboard.press('Enter');
  check('graph: YAML: Enter shows its line in the formatted text', (await flashed()) === 'image: postgres:16');
  await open('graph-docs.yaml'); await toGraph();
  check('graph: YAML: several documents are named by kind and name', (await p.$$eval('.gn-k', (a) => a.map((e) => e.textContent))).filter((t) => /web/.test(t)).join() === 'Service web,Deployment web', (await p.$$eval('.gn-k', (a) => a.map((e) => e.textContent))).join());

  await open('graph.toml');
  check('graph: TOML offers Original and Graph', (await segs()) === 'original*,graph', await segs());
  await toGraph();
  check('graph: TOML: numbers as written, dates and keys in quotes', (await valueOf('memory')) === 't-number:512_000_000' && (await valueOf('released')) === 't-date:2026-11-30' && (await valueOf('open files')) === 't-number:1024', [await valueOf('memory'), await valueOf('released'), await valueOf('open files')].join(' | '));
  check('graph: TOML: a list of tables is called by the names in it', (await p.$$eval('.gn-k', (a) => a.map((e) => e.textContent))).filter((t) => t === 'server' || t === 'worker').length === 2);
  await clickRow('path', 'worker');
  check('graph: TOML: the path of a value', (await status()).endsWith('bin[1].path'), await status());
  await p.keyboard.press('Enter');
  check('graph: TOML: Enter shows its line in the text', (await flashed()) === 'path = "src/worker.rs"');
  await toGraph(); await p.click('[data-seg="fmt"][data-val="original"]'); await p.waitForSelector('.vw-lines');
  await open('data.json');
  check('graph: TOML: back to Original there leaves other files as Formatted', (await segs()) === 'formatted*,original,graph', await segs());
  writeTmp('_graph_bad.yaml', 'a: 1\n b: 2\n'); writeTmp('_graph_bad.toml', 'a = 1\na = 2\n');
  for (const [f, why] of [['_graph_bad.yaml', 'No graph: Bad indentation of a mapping entry on line 2.'], ['_graph_bad.toml', 'No graph: a is defined twice on line 2.']]) {
    await open(f); await p.click('[data-val="graph"]');
    await p.waitForFunction(() => /No graph/.test(document.getElementById('tool-note').textContent), null, { timeout: 5000 }).catch(() => {});
    check(`graph: ${f.slice(11).toUpperCase()} that does not parse shows its text with the reason`, (await p.$eval('#tool-note', (e) => e.textContent)) === why && await p.$$eval('.vw-lines .vl', (a) => a.length) > 1, await p.$eval('#tool-note', (e) => e.textContent));
  }

  // a large file: 5,000+ boxes, few in the page
  const rows = Array.from({ length: 2000 }, (_, i) => ({ id: i, name: `item ${i}`, tags: ['alpha', 'beta', 'gamma'], geo: { lat: 32.0 + i / 1000, lng: 34.8 }, history: [{ at: '2026-01-01', by: 'ann' }, { at: '2026-02-01', by: 'bob' }] }));
  writeTmp('_graph_big.json', JSON.stringify({ rows }, null, 1));
  const size = fs.statSync(path.join(ROOT, 'tests/files/_graph_big.json')).size;
  await open('_graph_big.json');
  // the WebKit of the tests says it is a Mac, also on Linux, where the app says Linux
  if (process.platform === 'linux') await p.evaluate(() => Object.defineProperty(navigator, 'platform', { value: 'Linux x86_64', configurable: true }));
  const t1 = Date.now();
  await toGraph();
  const openMs = Date.now() - t1;
  const n0 = await gn();
  check('graph: a large file opens folded, with few boxes in the page', n0 < 150 && (await status()).startsWith('12,002 nodes'), `${(size / 1024).toFixed(0)} KB, ${n0} boxes in the page, ${await status()}, opened in ${openMs} ms`);
  report(`# graph: ${(size / 1024).toFixed(0)} KB file, graph shown in ${openMs} ms`);
  await p.click('[data-tog="grExpand"]');
  await p.keyboard.press('0'); // fit: everything is in view
  const nFit = await gn();
  check('graph: fitted whole, the page still holds no more than 1,200 boxes', nFit <= 1200 && nFit > 100, String(nFit));
  await p.evaluate(() => document.getElementById('btn-zoom-reset').click());
  await sleep(100);
  check('graph: at 100% only the boxes near the window are in the page', (await gn()) < 400, String(await gn()));
  // Pans down over 60 frames, then back, so that every run covers the same stretch.
  const panTime = () => p.evaluate(async () => {
    const el = document.querySelector('.gr');
    const go = async (deltaY) => {
      const f = [];
      for (let i = 0; i < 60; i++) { const t = performance.now(); el.dispatchEvent(new WheelEvent('wheel', { deltaX: 0, deltaY, bubbles: true, cancelable: true })); await new Promise((r) => requestAnimationFrame(r)); f.push(performance.now() - t); }
      return f;
    };
    const f = await go(120), boxes = document.querySelectorAll('.gn').length, ms = f.reduce((x, y) => x + y) / f.length;
    await go(-120); f.sort((x, y) => x - y);
    return { ms, boxes, mid: f[30], slow: f.slice(-3).map(Math.round) };
  });
  const panText = (r) => `${r.ms.toFixed(1)} (median ${r.mid.toFixed(1)}, slowest ${r.slow.join(' ')})`;
  const pan = await panTime();
  let why = '';
  const smooth = pan.mid < 34 && pan.slow[0] < 150; // a typical frame, and the few that draw new boxes (one or two may be the machine's)
  if (!smooth) { // what is slow: the same again, then without one part at a time
    why = `; again ${panText(await panTime())}`;
    for (const [part, css] of [['dots', '.gr-dots { display: none }'], ['shadows', '.gn { box-shadow: none !important }'], ['edges', '.gr-edges { display: none }']]) {
      const tag = await p.addStyleTag({ content: css });
      why += `; without ${part} ${panText(await panTime())}`;
      await tag.evaluate((e) => e.remove());
    }
  }
  report(`# graph: panning ${panText(pan)} ms per frame over 60 frames, ${pan.boxes} boxes in the page`);
  check('graph: panning over the large file keeps frames short', smooth, panText(pan) + why);
  const soft = await p.evaluate(() => ({ linux: /^Linux/.test(navigator.platform), blur: /(?:^|[^\d.])[1-9][\d.]*px(?=\s+0px(?:,|$))/.test(getComputedStyle(document.querySelector('.gn:not(.is-sel)')).boxShadow), css: getComputedStyle(document.querySelector('.gn:not(.is-sel)')).boxShadow }));
  check('graph: the boxes have a soft shadow, and on Linux an outline only', soft.blur === !soft.linux, JSON.stringify(soft));
  await p.evaluate(() => { delete navigator.platform; });
  await p.click('[data-tog="grCollapse"]'); await p.click('[data-seg="fmt"][data-val="original"]'); await p.waitForSelector('.vw-lines');
  for (const f of TMPJ) fs.rmSync(path.join(ROOT, 'tests/files', f), { force: true });
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.includes('view.')) localStorage.removeItem(k); });
}

// ---------------------------------------------------------------- open in a new window (links, folder browser, recent files)
// The browser host's openWindow calls window.open("?file=…"), which is stubbed here. The modifier is ⌘ on macOS, Ctrl elsewhere.
{
  const MOD = MAC ? 'Meta' : 'Control';
  const dir = path.join(ROOT, 'tests/files');
  fs.mkdirSync(path.join(dir, 'nw-dir'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'nw-a.md'), '# NW A\n\n[other](nw-b.md#sec) and [web](https://example.com/w) and [prog](setup.exe)\n\n```\ncurl https://example.org/code\n```\n');
  fs.writeFileSync(path.join(dir, 'nw-b.md'), '# NW B\n\n## Sec\n');
  await openDoc('/tests/files/nw-a.md'); await p.waitForSelector('body[data-ready="1"]'); await sleep(150);
  await p.evaluate(() => { window.__wins = []; window.open = (u, t) => { window.__wins.push(u); }; });
  const wins = () => p.evaluate(() => window.__wins.splice(0));
  const WIN_B = `?file=${encodeURIComponent('/tests/files/nw-b.md')}`;
  const title = () => p.title();
  const menu = async () => { await sleep(100); return p.$$eval('#ctx-menu:not([hidden]) .ci-label', (a) => a.map((e) => e.textContent)); };
  const mod = (sel, opts = {}) => p.click(sel, { modifiers: [MOD], ...opts });

  await mod('#mk-content a[href^="nw-b.md"]'); await sleep(100);
  check('new window: modifier-click on a link to a file opens it in a new window', JSON.stringify(await wins()) === JSON.stringify([WIN_B]));
  check('new window: the current document stays (and its #heading is not carried over)', (await title()) === 'nw-a.md — Markly');
  await p.click('#mk-content a[href^="nw-b.md"]', { button: 'middle' }); await sleep(100);
  check('new window: middle-click on a link to a file opens a new window', JSON.stringify(await wins()) === JSON.stringify([WIN_B]) && (await title()) === 'nw-a.md — Markly');
  await p.click('#mk-content a[href^="nw-b.md"]', { button: 'right' });
  check('new window: right-click on a link to a file offers "Open in new window"', (await menu()).includes('Open in new window'));
  await p.click('#ctx-menu button:has-text("Open in new window")'); await sleep(100);
  check('new window: the menu item opens it', JSON.stringify(await wins()) === JSON.stringify([WIN_B]) && await p.$eval('#ctx-menu', (e) => e.hidden));

  await mod('#mk-content a[href^="https://example.com/w"]'); await p.click('#mk-content a[href^="https://example.com/w"]', { button: 'middle' }); await sleep(100);
  check('new window: web links still open in the browser on modifier-click and middle-click', JSON.stringify(await wins()) === JSON.stringify(['https://example.com/w', 'https://example.com/w']));
  await p.click('#mk-content a[href^="https://example.com/w"]', { button: 'right' });
  check('new window: a web link has no "Open in new window"', !(await menu()).includes('Open in new window'));
  await p.keyboard.press('Escape');
  await mod('#mk-content pre .bare-url'); await p.click('#mk-content pre .bare-url', { button: 'middle' }); await sleep(100);
  check('new window: URLs in code still open in the browser', JSON.stringify(await wins()) === JSON.stringify(['https://example.org/code', 'https://example.org/code']));
  await mod('#mk-content a[href="setup.exe"]'); await p.click('#mk-content a[href="setup.exe"]', { button: 'middle' }); await sleep(100);
  check('new window: a blocked program link stays blocked (modifier-click, middle-click)', (await wins()).length === 0 && (await title()) === 'nw-a.md — Markly');
  await p.click('#mk-content a[href="setup.exe"]', { button: 'right' });
  check('new window: a blocked program link has no "Open in new window"', !(await menu()).includes('Open in new window'));
  await p.keyboard.press('Escape');

  // folder browser
  await p.click('#btn-files'); await p.waitForSelector('#mk-files .fb-item.current');
  const item = '#mk-files .fb-item:has(.fb-name:text-is("nw-b.md"))';
  await mod(item); await sleep(100);
  check('new window: modifier-click on a folder item opens it in a new window, here nothing changes', JSON.stringify(await wins()) === JSON.stringify([WIN_B]) && (await title()) === 'nw-a.md — Markly' && (await p.$eval('#mk-files .fb-item.current .fb-name', (e) => e.textContent)) === 'nw-a.md');
  await p.click(item, { button: 'middle' }); await sleep(100);
  check('new window: middle-click on a folder item', JSON.stringify(await wins()) === JSON.stringify([WIN_B]) && (await title()) === 'nw-a.md — Markly');
  await p.evaluate(() => { window.__system = { opened: [], apps: [{ name: 'Typora', path: '/Applications/Typora.app' }, { name: 'TextEdit', path: '/System/Applications/TextEdit.app' }] }; });
  await p.click(item, { button: 'right' }); await p.waitForSelector('#ctx-menu:not([hidden])');
  const SHOW = MAC ? 'Show in Finder' : process.platform === 'win32' ? 'Show in Explorer' : 'Show in file manager';
  check('folder menu: a file can open in a new window or in its program, be shown in its folder, and give its path', (await menu()).join() === `Open in new window,Open in Typora,${SHOW},Copy file path`, (await menu()).join());
  await p.click('#ctx-menu button:has-text("Open in Typora")'); await sleep(100);
  check('folder menu: Open in opens the file with the system\'s program', await p.evaluate(() => window.__system.opened.length === 1 && window.__system.opened[0][0].endsWith('nw-b.md') && window.__system.opened[0][1] === '/Applications/Typora.app'), JSON.stringify(await p.evaluate(() => window.__system.opened)));
  await p.evaluate(() => { window.__system = { opened: [], apps: [{ name: 'Markly', path: '/Applications/Markly.app' }] }; });
  await p.click(item, { button: 'right' }); await p.waitForSelector('#ctx-menu:not([hidden])');
  check('folder menu: no Open in when Markly is the file\'s program', (await menu()).join() === `Open in new window,${SHOW},Copy file path`, (await menu()).join());
  await p.evaluate(() => { window.__system = { opened: [], apps: [{ name: 'Typora', path: '/Applications/Typora.app' }] }; });
  await p.click(item, { button: 'right' }); await p.waitForSelector('#ctx-menu:not([hidden])');
  await p.click('#ctx-menu button'); await sleep(100);
  check('new window: the folder menu item opens it', JSON.stringify(await wins()) === JSON.stringify([WIN_B]) && (await p.evaluate(() => document.activeElement.classList.contains('fb-list'))));
  {
    await p.click('#mk-files .fb-item.dir', { button: 'right' }); await p.waitForSelector('#ctx-menu:not([hidden])');
    check('folder menu: a folder has the same, without a window or a program', (await menu()).join() === `${SHOW},Copy folder path`, (await menu()).join());
    await p.keyboard.press('Escape');
    check('folder menu: Esc gives the focus back to the list', await p.evaluate(() => document.activeElement.classList.contains('fb-list')));
    await p.click('#mk-files .fb-item.dir', { button: 'right' }); await p.waitForSelector('#ctx-menu:not([hidden])');
    await p.evaluate(() => { window.__copied = null; document.addEventListener('copy', () => { window.__copied = document.activeElement?.value ?? String(getSelection()); }, { once: true }); navigator.clipboard.writeText = async (t) => { window.__copied = t; }; });
    const want = await p.$eval('#mk-files .fb-item.dir', (e) => e.querySelector('.fb-name').textContent);
    await p.click('#ctx-menu .copy-item:has(.ci-label:text-is("Copy folder path"))');
    await p.waitForFunction(() => window.__copied);
    check('folder menu: copies the whole path, and the list keeps the focus', (await p.evaluate(() => window.__copied)).endsWith(`/${want}`) && (await p.evaluate(() => document.activeElement.classList.contains('fb-list'))), await p.evaluate(() => window.__copied));
  }
  // keyboard: select with type-ahead, then ⌘↵ / Ctrl+Enter, or the context-menu key
  await p.focus('#mk-files .fb-list'); await p.keyboard.type('nw-b');
  check('new window: type-ahead selects the file', (await fb.sel()) === 'nw-b.md');
  await p.keyboard.press(`${MOD}+Enter`); await sleep(100);
  check('new window: ⌘↵ / Ctrl+Enter in the folder list', JSON.stringify(await wins()) === JSON.stringify([WIN_B]) && (await title()) === 'nw-a.md — Markly');
  await p.evaluate(() => document.querySelector('#mk-files .fb-list').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 0, clientY: 0 })));
  await p.waitForSelector('#ctx-menu:not([hidden])');
  check('new window: the context-menu key offers it for the selected file', (await menu())[0] === 'Open in new window');
  await p.keyboard.press('Escape');
  await p.click('#mk-files .fb-item.md:has(.fb-name:text-is("nw-b.md"))');
  await p.waitForFunction(() => document.title.startsWith('nw-b.md'));
  check('new window: a plain click still opens in this window', (await wins()).length === 0);
  await p.click('#btn-files');

  // recent files: the menu and the welcome screen
  await p.click('#btn-recent');
  const first = await p.$eval('#recent-menu .recent-item', (e) => e.dataset.path);
  const WIN_R = `?file=${encodeURIComponent(first)}`;
  await mod('#recent-menu .recent-item'); await sleep(100);
  check('new window: modifier-click on a recent item', JSON.stringify(await wins()) === JSON.stringify([WIN_R]) && (await title()).startsWith('nw-b.md'));
  await p.click('#btn-recent'); await p.click('#recent-menu .recent-item', { button: 'middle' }); await sleep(100);
  check('new window: middle-click on a recent item', JSON.stringify(await wins()) === JSON.stringify([WIN_R]) && (await title()).startsWith('nw-b.md'));
  await p.click('#btn-recent'); await p.click('#recent-menu .recent-item', { button: 'right' });
  check('new window: right-click on a recent item', (await menu()).join() === 'Open in new window');
  await p.click('#ctx-menu button'); await sleep(100);
  check('new window: the recent menu item opens it', JSON.stringify(await wins()) === JSON.stringify([WIN_R]));
  await load(base); await p.waitForSelector('#welcome-recent .recent-item');
  await p.evaluate(() => { window.__wins = []; window.open = (u) => { window.__wins.push(u); }; });
  await mod('#welcome-recent .recent-item'); await sleep(100);
  check('new window: modifier-click on a recent item of the welcome screen, which stays', (await wins()).length === 1 && await p.$eval('#mk-welcome', (e) => !e.hidden));
  fs.rmSync(path.join(dir, 'nw-a.md')); fs.rmSync(path.join(dir, 'nw-b.md'));  fs.rmdirSync(path.join(dir, 'nw-dir'));
}

// ---------------------------------------------------------------- long lines in code blocks
{
  const long = 'word '.repeat(80).trim(), file = path.join(ROOT, 'tests/files/wrap.md');
  fs.writeFileSync(file, `# Wrap\n\n\`\`\`js\nconst a = "${long}";\n\`\`\`\n\n\`\`\`\n${long}\nshort\n\`\`\`\n\n\`\`\`text\n├── ${long}\n\`\`\`\n\n${'More.\n\n'.repeat(60)}\`\`\`py\nb = "${long}"\n\`\`\`\n`);
  await p.evaluate(() => { localStorage.removeItem('markly.view.wrap'); localStorage.removeItem('markly.view.wrapPlain'); });
  const blocks = () => p.$$eval('#mk-content .code-block', (a) => a.map((e) => { const pre = e.querySelector('pre'); return `${pre.scrollWidth > pre.clientWidth + 1 ? 'scrolls' : 'wraps'}:${e.querySelector('.code-wrap').getAttribute('aria-pressed')}`; }).join());
  await openDoc('/tests/files/wrap.md');
  check('code blocks: plain text wraps, code and drawn trees scroll, each with a button', (await blocks()) === 'scrolls:false,wraps:true,scrolls:false,scrolls:false', await blocks());
  const last = p.locator('#mk-content .code-block').last().locator('.code-wrap');
  await last.scrollIntoViewIfNeeded(); await sleep(100);
  const y0 = (await last.boundingBox()).y; await last.click(); await sleep(100); const y1 = (await last.boundingBox()).y;
  check('code blocks: the button wraps all code, and its block stays in place', (await blocks()) === 'wraps:true,wraps:true,wraps:true,wraps:true' && Math.abs(y1 - y0) < 2, `${await blocks()} ${y0} ${y1}`);
  const ind = await p.evaluate(() => [...document.querySelectorAll('#mk-content .code-block')].map((b) => { const r = document.createRange(); r.selectNodeContents(b.querySelector('.cl')); const rows = [...r.getClientRects()].filter((q) => q.width > 1), left = Math.min(...rows.slice(0, 1).map((q) => q.left)); const low = rows.filter((q) => q.top > rows[0].top + 5); return Math.round(Math.min(...low.map((q) => q.left)) - left); }));
  check('code blocks: what is left of a long line is set in', ind.length === 4 && ind.every((x) => x > 8 && x < 30), String(ind));
  check('code blocks: a selection copies the lines as written', await p.evaluate(() => { const c = document.querySelectorAll('#mk-content .code-block code')[1]; const s = getSelection(); s.selectAllChildren(c); const t = s.toString(); s.removeAllRanges(); return t.trimEnd() === c.textContent.trimEnd() && t.trimEnd().split('\n').length === 2; }));
  await p.locator('#mk-content .code-copy').first().click(); await sleep(100);
  check('code blocks: Copy keeps the lines as written', (await clip()).trimEnd() === `const a = "${long}";`);
  await openDoc('/samples/other.md'); await openDoc('/tests/files/wrap.md');
  check('code blocks: remembered, and shared with code files', (await blocks()).startsWith('wraps:true') && await p.evaluate(() => localStorage.getItem('markly.view.wrap') === '"1"'));
  await p.locator('#mk-content .code-wrap').nth(1).click(); await sleep(50);
  check('code blocks: plain text has its own choice', (await blocks()) === 'wraps:true,scrolls:false,wraps:true,wraps:true', await blocks());
  await p.evaluate(() => { localStorage.removeItem('markly.view.wrap'); localStorage.removeItem('markly.view.wrapPlain'); });
  await openDoc('/samples/other.md'); fs.rmSync(file);
}

// ---------------------------------------------------------------- right-to-left code blocks and text files
{
  await p.evaluate(() => localStorage.setItem('markly.view.wrapPlain', '"0"')); // long lines scroll here
  const HE = 'סיור אחד לכל שלבי המכירה.\nבמשרד המכירות: על מסך או טאבלט, במקום להסביר תוכנית.\n2026\n\nבאתר אפשר להתנסות בסיור בדירה לדוגמה, ללא הרשמה:\n' +
    'https://example.com/3d-tours/he?utm_source=linkedin&utm_medium=social&utm_campaign=he-launch-november-2026-with-a-long-campaign-name\n';
  const LONG_HE = 'שורה בעברית ארוכה מאוד שממשיכה וממשיכה הרבה מעבר לרוחב התיבה, כדי לבדוק שאפשר לגלול אליה עד הסוף ולקרוא את כולה בלי שום בעיה ובלי שחלק ממנה ייחתך.';
  fs.writeFileSync(path.join(ROOT, 'tests/files/rtl.md'), `# RTL\n\n\`\`\`\n${HE}\`\`\`\n\n\`\`\`text\nHello world, in English.\n${LONG_HE}\nSecond English line.\n\`\`\`\n\n` +
    '```\nJust English.\n```\n\nIndented:\n\n    שורה מוזחת בעברית.\n    עוד שורה.\n\n1. פריט ברשימה עם קוד:\n   ```python\n   print("שלום")\n   ```\n');
  await openDoc('/tests/files/rtl.md'); await p.waitForSelector('body[data-ready="1"]'); await sleep(150);
  const r = await p.evaluate(() => {
    const blocks = [...document.querySelectorAll('#mk-content .code-block')];
    const box = (el) => el.getBoundingClientRect();
    const info = (b) => ({ dir: b.getAttribute('dir'), css: getComputedStyle(b.querySelector('pre')).direction, lines: [...b.querySelectorAll('.code-line')].map((l) => l.getAttribute('dir')) });
    const [he, mixed, en, py] = blocks;
    // the first line of the Hebrew block ends at the right edge of the text area
    const pre = he.querySelector('pre'), cs = getComputedStyle(pre), t = pre.querySelector('code').firstChild;
    const rg = document.createRange(); rg.setStart(t, 0); rg.setEnd(t, t.data.indexOf('\n'));
    const firstRight = box(pre).right - parseFloat(cs.borderRightWidth) - parseFloat(cs.paddingRight) - box(rg).right;
    // the long URL (left-to-right) in the right-to-left block can be scrolled to its start
    pre.scrollLeft = -1e6;
    const urlStart = box(he.querySelector('.code-line')).left - box(pre).left;
    pre.scrollLeft = 0;
    // the long Hebrew line in the left-to-right block can be scrolled to its start (on the right)
    const mpre = mixed.querySelector('pre'); mpre.scrollLeft = 1e6;
    const heStart = box(mpre).right - box(mixed.querySelector('.code-line')).right;
    mpre.scrollLeft = 0;
    const head = he.querySelector('.code-head');
    return {
      he: info(he), mixed: info(mixed), en: info(en), py: info(py), firstRight, urlStart, heStart,
      scrolls: pre.scrollWidth > pre.clientWidth && mpre.scrollWidth > mpre.clientWidth,
      headMirrored: box(head.querySelector('.code-copy')).right < box(head.querySelector('.code-lang')).left,
      li: getComputedStyle(document.querySelector('#mk-content li')).direction,
      indented: [document.querySelector('#mk-content > pre')?.getAttribute('dir'), getComputedStyle(document.querySelector('#mk-content > pre')).direction].join(),
    };
  });
  check('rtl: a Hebrew text block runs right to left, header mirrored', r.he.dir === 'rtl' && r.he.css === 'rtl' && r.headMirrored, JSON.stringify(r.he));
  check('rtl: its lines end at the right edge', Math.abs(r.firstRight) < 2, String(r.firstRight));
  check('rtl: a line with no letters follows the block; only the URL line runs left to right', JSON.stringify(r.he.lines) === '["ltr"]');
  check('rtl: a long left-to-right line in it scrolls to its start', r.scrolls && r.urlStart >= 0, String(r.urlStart));
  check('rtl: a mostly English text block stays left to right, its Hebrew line right to left', r.mixed.dir === 'ltr' && JSON.stringify(r.mixed.lines) === '["rtl"]', JSON.stringify(r.mixed));
  check('rtl: a long right-to-left line in it scrolls to its start', r.heStart >= 0, String(r.heStart));
  check('rtl: an English text block is unchanged', r.en.dir === 'ltr' && r.en.css === 'ltr' && !r.en.lines.length);
  check('rtl: an indented Hebrew code block runs right to left', r.indented === 'rtl,rtl', r.indented);
  check('rtl: highlighted code in a Hebrew list item stays left to right', r.li === 'rtl' && r.py.dir === 'ltr' && r.py.css === 'ltr' && !r.py.lines.length, JSON.stringify([r.li, r.py]));
  await p.click('#mk-content .code-block .code-copy');
  await sleep(100);
  check('rtl: Copy copies the block exactly as written', (await clip()) === HE);
  await p.evaluate(() => localStorage.removeItem('markly.view.wrapPlain'));

  fs.writeFileSync(path.join(ROOT, 'tests/files/rtl.txt'), 'שלום עולם, זו שורה בעברית.\nThis line is in English.\n2026\nועוד שורה.\n');
  await openDoc('/tests/files/rtl.txt'); await p.waitForFunction(() => document.querySelector('#mk-content .vw .vc'), null, { timeout: 8000 }); await sleep(150);
  const tx = await p.evaluate(() => {
    const vc = [...document.querySelectorAll('.vw-lines .vc')];
    const rg = document.createRange(); rg.selectNodeContents(vc[0]);
    return { dirs: vc.map((e) => e.getAttribute('dir') || ''), gap: vc[0].getBoundingClientRect().right - rg.getBoundingClientRect().right, text: document.querySelector('.vw-body').innerText };
  });
  check('rtl: Hebrew lines of a text file run right to left, English lines left to right', JSON.stringify(tx.dirs) === '["rtl","","rtl","rtl"]' && tx.gap >= 0 && tx.gap < 4, JSON.stringify(tx.dirs) + ' ' + tx.gap);
  check('rtl: text file text unchanged', tx.text.startsWith('שלום עולם, זו שורה בעברית.\nThis line is in English.\n2026\n'));
  fs.rmSync(path.join(ROOT, 'tests/files/rtl.md')); fs.rmSync(path.join(ROOT, 'tests/files/rtl.txt'));

  // lists, quotes and callouts whose text is in paragraphs of their own
  fs.writeFileSync(path.join(ROOT, 'tests/files/rtl-lists.md'), '# Lists\n\n' +
    '1. פריט ראשון\n\n2. פריט שני\n\n   - תת פריט\n\n<!-- -->\n\n' +            // loose, with a loose nested list
    '- פריט צמוד\n- עוד פריט\n\n<!-- -->\n\n' +                              // tight
    '1. First item\n\n2. Second item\n\n<!-- -->\n\n' +                       // loose English
    '- ```\n  TEXT label must not count\n  ```\n\n  פריט שמתחיל בבלוק קוד\n\n<!-- -->\n\n' +
    '> פסקה ראשונה בציטוט.\n>\n> פסקה שנייה.\n>\n> 1. 2026\n>\n> 2. 2027\n\n' +
    '> [!NOTE]\n> הערה בעברית.\n\n> [!TIP]\n> An English tip.\n');
  await openDoc('/tests/files/rtl-lists.md'); await p.waitForSelector('body[data-ready="1"]'); await sleep(150);
  const ls = await p.evaluate(() => {
    const c = document.getElementById('mk-content'), dir = (el) => (el ? getComputedStyle(el).direction : 'none');
    const lists = [...c.querySelectorAll(':scope > ol, :scope > ul')];
    const [quote] = c.querySelectorAll(':scope > blockquote');
    const [note, tip] = c.querySelectorAll('.markdown-alert');
    const bar = (el) => (parseFloat(getComputedStyle(el).borderRightWidth) > 0 ? 'right' : parseFloat(getComputedStyle(el).borderLeftWidth) > 0 ? 'left' : 'none');
    return {
      loose: [dir(lists[0]), ...[...lists[0].children].map(dir), dir(lists[0].querySelector('ul')), dir(lists[0].querySelector('ul li'))].join(),
      tight: [dir(lists[1]), ...[...lists[1].children].map(dir)].join(),
      english: [dir(lists[2]), ...[...lists[2].children].map(dir)].join(),
      codeFirst: [dir(lists[3].querySelector('li')), lists[3].querySelector('.code-block').getAttribute('dir')].join(),
      quote: [dir(quote), bar(quote), dir(quote.querySelector('ol')), dir(quote.querySelector('ol li'))].join(),
      note: [dir(note), bar(note), dir(note.querySelector('.markdown-alert-title')), getComputedStyle(note).borderTopLeftRadius, getComputedStyle(note).borderTopRightRadius].join(),
      tip: [dir(tip), bar(tip), getComputedStyle(tip).borderTopLeftRadius, getComputedStyle(tip).borderTopRightRadius].join(),
    };
  });
  check('rtl: a Hebrew list with blank lines between items runs right to left, nested list too', ls.loose === 'rtl,rtl,rtl,rtl,rtl', ls.loose);
  check('rtl: a tight Hebrew list still runs right to left', ls.tight === 'rtl,rtl,rtl', ls.tight);
  check('rtl: an English list with blank lines stays left to right', ls.english === 'ltr,ltr,ltr', ls.english);
  check('rtl: a list item that starts with a code block takes its direction from its text', ls.codeFirst === 'rtl,ltr', ls.codeFirst);
  check('rtl: a Hebrew quote of several paragraphs has its bar on the right; a list of numbers in it follows it', ls.quote === 'rtl,right,rtl,rtl', ls.quote);
  check('rtl: a Hebrew callout is mirrored, title included', ls.note === 'rtl,right,rtl,10px,0px', ls.note);
  check('rtl: an English callout is unchanged', ls.tip === 'ltr,left,0px,10px', ls.tip);
  fs.rmSync(path.join(ROOT, 'tests/files/rtl-lists.md'));
}

// ---------------------------------------------------------------- copy reference
{
  const filler = Array.from({ length: 30 }, (_, i) => `Filler paragraph number ${i + 1} to make the page scroll.\n`).join('\n');
  const SRC = '---\ntitle: Reference test\n---\n\n# Guide\n\n## Install\n\nRun the setup file. It installs\nfor the current user only, so there is\nno admin prompt.\n\nSecond paragraph here.\n\n' +
    '- Tight item one\n- Tight item two\n\n1. A step with code:\n\n   ```js\n   const a = 1;\n   const b = 2;\n   ```\n\n| Name | Value |\n|------|-------|\n| alpha | 1 |\n| beta | 2 |\n\n' +
    `## Use\n\n${filler}\n### Deep section\n\nDeep paragraph.\n\n${filler}`;
  fs.writeFileSync(path.join(ROOT, 'tests/files/ref.md'), SRC);
  const LINES = SRC.split('\n'), L = (t) => LINES.findIndex((l) => l.includes(t)) + 1;
  const F = '/tests/files/ref.md';
  await openDoc(F); await p.waitForSelector('body[data-ready="1"]'); await sleep(200);
  const viaMenu = async (sel, pos) => {
    // scroll there first, clear of the message at the bottom, and let the scroll event pass: it closes the menu
    await p.locator(sel).first().evaluate((e) => new Promise((r) => { e.scrollIntoView({ block: 'center' }); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await p.click(sel, { button: 'right', ...(pos ? { position: pos } : {}) });
    const item = await p.$eval('#ctx-menu', (m) => [...m.querySelectorAll('button')].map((b) => b.textContent).find((t) => t.startsWith('Copy reference')) || '');
    await p.click('#ctx-menu button:has-text("Copy reference")'); await sleep(200);
    return { item, text: await clip() };
  };
  const select = (fn) => p.evaluate(fn);
  const r1 = await viaMenu('#mk-content p:has-text("Run the setup file")');
  check('copy reference: right-click menu item, with its shortcut', r1.item === `Copy reference${MAC ? '⌥⌘C' : 'Ctrl+Alt+C'}`, r1.item);
  check('copy reference: a paragraph gives its lines, section and text', r1.text === `${F}:${L('Run the setup')}-${L('no admin prompt')} (Guide › Install)\n> Run the setup file. It installs\n> for the current user only, so there is\n> no admin prompt.`, JSON.stringify(r1.text));
  check('copy reference: the line count includes front matter', L('Run the setup') === 9);
  await select(() => { const t = [...document.querySelectorAll('#mk-content p')].find((x) => x.textContent.startsWith('Run the setup')).firstChild; const i = t.data.indexOf('current'); const r = document.createRange(); r.setStart(t, i); r.setEnd(t, i + 7); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(200);
  check('copy reference: a word selected in a paragraph gives its own line (shortcut)', (await clip()) === `${F}:${L('for the current')} (Guide › Install)\n> current`, JSON.stringify(await clip()));
  await select(() => { const ps = [...document.querySelectorAll('#mk-content p')]; const a = ps.find((x) => x.textContent.startsWith('Run the setup')).firstChild, b = ps.find((x) => x.textContent.startsWith('Second paragraph')).firstChild; const r = document.createRange(); r.setStart(a, 4); r.setEnd(b, 6); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(200);
  const r3 = { text: await clip() };
  check('copy reference: a selection across paragraphs gives the lines from its start to its end', r3.text.startsWith(`${F}:${L('Run the setup')}-${L('Second paragraph')} (Guide › Install)\n> the setup file`) && r3.text.endsWith('> Second'), JSON.stringify(r3.text));
  await select(() => getSelection().removeAllRanges());
  const cb = await p.evaluate(() => { const code = document.querySelector('#mk-content li code[data-code-line]'); const t = code.firstChild; const w = document.createTreeWalker(code, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode()) && !n.data.includes('b')); const i = n.data.indexOf('b ='); const r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 1); const b = r.getBoundingClientRect(); const box = code.closest('.code-block').getBoundingClientRect(); return { x: b.left + b.width / 2 - box.left, y: b.top + b.height / 2 - box.top }; });
  const r4 = await viaMenu('#mk-content li .code-block', cb);
  check('copy reference: a code line in a list item, quoted without its indentation', r4.text === `${F}:${L('const b')} (Guide › Install)\n\`\`\`js\nconst b = 2;\n\`\`\``, JSON.stringify(r4.text));
  const r5 = await viaMenu('#mk-content table[data-line] tbody tr:nth-child(2) td');
  check('copy reference: a table row', r5.text === `${F}:${L('| beta')} (Guide › Install)\n> beta | 2`, JSON.stringify(r5.text));
  const r6 = await viaMenu('#mk-content li:has-text("Tight item two")');
  check('copy reference: a list item', r6.text === `${F}:${L('Tight item two')} (Guide › Install)\n> Tight item two`, JSON.stringify(r6.text));
  await p.evaluate(() => document.querySelector('#mk-content h3').scrollIntoView({ block: 'start' })); await sleep(150);
  await p.keyboard.press(REF_KEYS); await sleep(200);
  const top = `${F}:${L('### Deep section')} (Guide › Use)\n> Deep section`;
  check('copy reference: with nothing selected, the spot at the top of the window', (await clip()) === top, JSON.stringify(await clip()));
  check('copy reference: the message names what was copied', (await p.$eval('#mk-toast', (e) => e.textContent)) === `Copied reference · ${F}:${L('### Deep section')}`);
  await p.click('#btn-copy'); await sleep(250);
  const sub = await p.$eval('#copy-ref-sub', (e) => e.textContent);
  await p.evaluate(() => navigator.clipboard.writeText('-'));
  await p.click('#copy-ref'); await sleep(200);
  check('copy reference: in the Copy menu, which shows what it will copy', sub === `${F}:${L('### Deep section')}` && (await clip()) === top, sub);
  await p.evaluate(() => navigator.clipboard.writeText('-'));
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'x'); await p.keyboard.press(REF_KEYS); await sleep(200);
  check('copy reference: the shortcut does nothing while typing in a field', (await clip()) === '-');
  await p.keyboard.press('Escape');

  // text, code and data files: one row per line
  // these files are tracked in Markly's own repository, so in Git mode their path is relative to it
  const rel = (t) => t.replace(/^\/tests\//, 'tests/');
  const fileRef = async (f, sel) => { await openDoc('/tests/files/' + f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 8000 }); await sleep(150); return (await viaMenu(sel)).text; };
  const py = fs.readFileSync(path.join(ROOT, 'tests/files/sample.py'), 'utf8').split('\n');
  const pyRef = await fileRef('sample.py', '.vw-lines .vl:nth-child(5)');
  check('copy reference: a line of a code file', rel(pyRef) === `tests/files/sample.py:5\n\`\`\`python\n${py[4]}\n\`\`\``, JSON.stringify(pyRef));
  await select(() => { const rows = document.querySelectorAll('.vw-lines .vl'); const r = document.createRange(); const end = rows[7].querySelector('.vc'); r.setStart(rows[6].querySelector('.vc'), 0); r.setEnd(end, end.childNodes.length); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(200);
  check('copy reference: lines selected in a code file, quoted whole', rel(await clip()) === `tests/files/sample.py:7-8\n\`\`\`python\n${py.slice(6, 8).join('\n')}\n\`\`\``, JSON.stringify(await clip()));
  await select(() => getSelection().removeAllRanges());
  check('copy reference: the Formatted view refers to the file’s own lines (minified JSON is all line 1)', rel(await fileRef('data.json', '.vw-lines .vl:nth-child(4)')).startsWith('tests/files/data.json:1\n```json\n  "zeta": 1,'));
  check('copy reference: a CSV table row gives its line in the file', rel(await fileRef('data.csv', '.vw-table tbody tr:nth-child(2) td:nth-child(2)')) === 'tests/files/data.csv:3\n> Haifa | Israel | 290,306 | 63.7');

  // Go to (Ctrl+G): a line, or a reference pasted from an agent's answer
  const goTo = async (text, { paste = false } = {}) => {
    await p.keyboard.press('Control+KeyG'); await p.waitForSelector('#goto-input', { state: 'visible' });
    if (paste) await p.evaluate((t) => { const i = document.getElementById('goto-input'); i.value = ''; const dt = new DataTransfer(); dt.setData('text/plain', t); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); }, text);
    else await p.fill('#goto-input', text);
    const typed = await p.$eval('#goto-input', (i) => i.value);
    await p.keyboard.press('Enter'); await sleep(450);
    return { typed, ...(await p.evaluate(() => {
      const sc = document.getElementById('mk-scroller').getBoundingClientRect().top;
      const lit = [...document.querySelectorAll('.ref-flash')];
      const hl = typeof CSS !== 'undefined' && CSS.highlights?.get('mk-goto');
      return { title: document.title, open: !document.getElementById('mk-gotobar').hidden, lit: lit.map((e) => e.dataset.line || e.textContent.trim().slice(0, 30)),
        litTop: lit[0] ? lit[0].getBoundingClientRect().top - sc : null, hl: hl ? [...hl].map((r) => r.toString()) : null, toast: document.getElementById('mk-toast').textContent };
    })) };
  };
  await openDoc(F); await p.waitForSelector('body[data-ready="1"]'); await sleep(200);
  const g1 = await goTo(String(L('### Deep section')));
  check('go to: Ctrl+G and a line number scroll to it and light it up', g1.lit.join() === String(L('### Deep section')) && g1.litTop > 0 && g1.litTop < 250 && !g1.open, JSON.stringify(g1));
  const g2 = await goTo(r4.text, { paste: true });
  check('go to: a whole copied reference, pasted, keeps its first line', g2.typed === `${F}:${L('const b')} (Guide › Install)`, g2.typed);
  check('go to: a code line lights up just that line', g2.hl ? g2.hl.join() === 'const b = 2;' : g2.lit.length === 1, JSON.stringify(g2));
  const g3 = await goTo('@sample.py:7');
  check('go to: another file, relative to the open one (an @mention), at its line', g3.title === 'sample.py — Markly' && g3.lit.length === 1 && g3.lit[0].includes('name: str'), JSON.stringify(g3));
  await p.keyboard.press('Alt+ArrowLeft'); await p.waitForFunction(() => document.title.startsWith('ref.md'), null, { timeout: 5000 });
  check('go to: Alt+← goes back to where you were', true);
  const g4 = await goTo('https://github.com/MegrelY/markly/blob/main/tests/files/data.csv#L3');
  check('go to: a GitHub link opens the local file (from a folder above), at its line', g4.title === 'data.csv — Markly' && g4.lit.join() === '3', JSON.stringify(g4));
  const g5 = await goTo('nope/missing.md:4');
  check('go to: a file that isn’t there says so, and the box stays open', g5.toast === 'Couldn’t find nope/missing.md'.replace('’', "'") && g5.open, JSON.stringify(g5));
  await p.keyboard.press('Escape');
  check('go to: Esc closes the box', await p.$eval('#mk-gotobar', (e) => e.hidden));
  fs.rmSync(path.join(ROOT, 'tests/files/ref.md'));
}

// ---------------------------------------------------------------- pins, highlights, reading position
{
  const F = '/tests/files/';
  const file = path.join(ROOT, 'tests/files/marks.md');
  const filler = (w) => `${w} paragraph that makes the page long enough to scroll.\n\n`.repeat(30);
  const write = (intro, setup) => fs.writeFileSync(file, `# Notes\n\n${intro}## Setup\n\nInstall the tools first.\n\n${setup}\n\n${filler('Filler')}## Usage\n\nRun it with the default profile and watch the log.\n\n${filler('More')}`);
  write('', 'The server reads its settings from config.toml at startup.');
  const open = async (f) => {
    await openDoc(F + f);
    await p.waitForFunction((f) => document.title.startsWith(f) && document.body.dataset.ready === '1', f, { timeout: 8000 }); await sleep(200);
  };
  const rightClick = (sel, text) => p.evaluate(([sel, text]) => {
    const el = [...document.querySelectorAll(sel)].find((e) => !text || e.textContent.includes(text));
    getSelection().removeAllRanges();
    if (text) { const n = el.firstChild, i = n.nodeValue.indexOf(text); const r = new Range(); r.setStart(n, i); r.setEnd(n, i + text.length); getSelection().addRange(r); }
    const b = el.getBoundingClientRect();
    el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 4, clientY: b.top + 4 }));
    return [...document.querySelectorAll('#ctx-menu:not([hidden]) .ci-label')].map((e) => e.textContent);
  }, [sel, text]);
  const pick = async (label) => { await p.evaluate((l) => [...document.querySelectorAll('#ctx-menu button')].find((b) => b.querySelector('.ci-label').textContent === l).click(), label); await sleep(400); };
  const state = () => p.evaluate(() => ({
    pinned: [...document.querySelectorAll('#mk-content .pinned')].map((e) => e.textContent),
    hl: [...(CSS.highlights.get('mk-hl') || [])].map((r) => [r.toString(), r.startContainer.parentElement.closest('p')?.textContent.slice(0, 6)]),
    list: [...document.querySelectorAll('#mk-marks .toc-head, #mk-marks .mk-go')].map((e) => e.textContent).join(' | '),
  }));
  const pinTop = () => p.evaluate(() => document.querySelector('#mk-content .pinned').getBoundingClientRect().top - document.getElementById('mk-scroller').getBoundingClientRect().top);
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });
  await open('marks.md');
  check('pins & highlights code not loaded until used', await p.evaluate(() => !document.querySelector('link[href="marks.css"]') && !performance.getEntriesByType('resource').some((r) => /\/chunks\/marks-/.test(r.name))));
  check('right-click a paragraph: pin this spot', JSON.stringify(await rightClick('#mk-content p', 'The server')) === JSON.stringify(['Copy', 'Copy reference', 'Search Google for “The server”', 'Highlight', 'Pin this spot']));
  await p.evaluate(() => getSelection().removeAllRanges());
  check('right-click without a selection: copy reference and pin', JSON.stringify(await rightClick('#mk-content p:nth-of-type(2)')) === JSON.stringify(['Copy reference', 'Pin this spot']));
  await pick('Pin this spot');
  let s = await state();
  check('pin marks the paragraph and lists it in the sidebar', s.pinned[0] === 'The server reads its settings from config.toml at startup.' && s.list === 'Pinned | The server reads its settings from config.toml at startup.', s.list);
  await rightClick('#mk-content p', 'default profile'); await pick('Highlight');
  s = await state();
  check('highlight the selected text', JSON.stringify(s.hl) === JSON.stringify([['default profile', 'Run it']]) && s.list.endsWith('Highlights | “default profile”'), JSON.stringify(s.hl));
  const atHl = await p.evaluate(() => {
    const r = CSS.highlights.get('mk-hl').values().next().value;
    r.startContainer.parentElement.scrollIntoView({ block: 'center' }); // the point must be on screen
    const b = r.getBoundingClientRect();
    getSelection().removeAllRanges();
    r.startContainer.parentElement.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 3, clientY: b.top + b.height / 2 }));
    return [...document.querySelectorAll('#ctx-menu .ci-label')].map((e) => e.textContent);
  });
  check('right-click highlighted text: remove highlight', atHl.includes('Remove highlight'), atHl.join('|'));
  await p.keyboard.press('Escape');
  await p.$eval('#mk-scroller', (e) => { e.scrollTop = e.scrollHeight; }); await sleep(900);
  await p.keyboard.press('F2'); await sleep(900);
  check('F2 goes to the pin (wrapping around)', await p.evaluate((t) => t >= 0 && t < document.getElementById('mk-scroller').clientHeight / 2, await pinTop()), String(await pinTop()));

  // reading position: reopening continues at the same place relative to the heading on screen
  await p.$eval('#mk-scroller', (e) => { e.scrollTop += document.getElementById('usage').getBoundingClientRect().top - e.getBoundingClientRect().top + 40; }); await sleep(700);
  await open('README'); await open('marks.md');
  const usageAt = () => p.evaluate(() => Math.round(document.getElementById('mk-scroller').getBoundingClientRect().top - document.getElementById('usage').getBoundingClientRect().top));
  check('reopening continues where you left off', Math.abs((await usageAt()) - 40) <= 2 && /Continuing where you left off/.test(await p.$eval('#mk-toast', (e) => e.textContent)), String(await usageAt()));
  await openDoc(F + 'README', { resume: false }); await sleep(300);
  await openDoc(F + 'marks.md', { resume: false }); await sleep(400);
  check('a link to the file opens it at the top', (await p.$eval('#mk-scroller', (e) => e.scrollTop)) === 0);
  await p.$eval('#mk-scroller', (e) => { e.scrollTop += document.getElementById('usage').getBoundingClientRect().top - e.getBoundingClientRect().top + 40; }); await sleep(700);

  // edits: new text above, the pinned paragraph extended, the highlighted words also mentioned earlier
  write('A new intro. The default profile is described below.\n\n', 'The server reads its settings from config.toml at startup (and on SIGHUP).');
  await open('README'); await open('marks.md');
  s = await state();
  check('pin and highlight survive edits above and around them', s.pinned[0]?.endsWith('(and on SIGHUP).') && JSON.stringify(s.hl) === JSON.stringify([['default profile', 'Run it']]), JSON.stringify(s));
  check('the section stays where you left off after the edit', Math.abs((await usageAt()) - 40) <= 2, String(await usageAt()));

  // Ctrl+F2 pins the spot at the top of the window; the sidebar's x removes a pin
  await p.$eval('#mk-scroller', (e) => { e.scrollTop = 0; }); await sleep(200);
  await p.keyboard.down('Control'); await p.keyboard.press('F2'); await p.keyboard.up('Control'); await sleep(300);
  check('Ctrl+F2 pins the top of the window', (await state()).pinned.length === 2);
  await p.click('#mk-marks [data-x="p0"]'); await sleep(200);
  check('sidebar x unpins', (await state()).pinned.length === 1);
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });
  fs.rmSync(file);
}

// ---------------------------------------------------------------- Word documents (.docx)
{
  const F = '/tests/files/';
  const TMPD = path.join(ROOT, 'tests/_fb_tmp');
  fs.mkdirSync(TMPD, { recursive: true });
  // built now, never committed: 26 MB (over the 25 MB limit) and a zip bomb (240 MB of zeros in about 250 KB)
  fs.writeFileSync(path.join(TMPD, 'oversized.docx'), Buffer.alloc(26 * 1024 * 1024));
  const zeros = new Uint8Array(80 * 1024 * 1024);
  fs.writeFileSync(path.join(TMPD, 'bomb.docx'), zipSync({ a: zeros, b: zeros, c: zeros }, { level: 1 }));
  const open = async (f) => { await openDoc(f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 15000 }); await sleep(150); };
  const panel = () => p.evaluate(() => document.querySelector('.vw-binary')?.innerText.replace(/\s+/g, ' ') || '');
  const remote = []; const onReq = (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) remote.push(r.url()); };
  p.on('request', onReq);
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('docx: the converter is not loaded for Markdown', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/(docx|office)-/.test(r.name)))));

  await open(F + 'word.docx');
  check('docx: opens, labelled as a simplified view', (await p.title()) === 'word.docx — Markly' && /Simplified view/.test(await p.$eval('#tool-note', (e) => e.textContent)) && /^\d+ words\d+ characters$/.test(await p.$eval('#st-count', (e) => e.textContent)) && (await p.$eval('#st-type', (e) => e.textContent)) === 'Word', await p.$eval('#mk-status', (e) => e.innerText));
  check('docx: the converter loaded only now', await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/docx-/.test(r.name))));
  check('docx: headings, lists, formatting', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Quarterly report' && c.querySelectorAll('ul li').length === 3 && c.querySelector('ol').children.length === 2 && !!c.querySelector('p strong') && !!c.querySelector('p em') && !!c.querySelector('p u')));
  check('docx: table with the Markdown table style', await p.$eval('#mk-content', (c) => !!c.querySelector('.table-wrap table') && c.querySelectorAll('td').length === 4));
  check('docx: embedded image shows', await p.$eval('#mk-content img', (i) => i.naturalWidth > 0 && i.src.startsWith('data:image/png')));
  check('docx: Contents lists the headings', (await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent))).join('|') === 'Quarterly report|Highlights|Numbers|Links');
  const links = await p.$$eval('#mk-content a', (a) => a.map((x) => [x.textContent, x.getAttribute('href')]));
  const href = (t) => links.find((l) => l[0].startsWith(t))?.[1];
  check('docx: the javascript: link has no href', href('Click for a') === null && !(await p.$eval('#mk-content', (c) => /javascript:/i.test(c.innerHTML))), JSON.stringify(links));
  check('docx: file: and relative links have no href, web and in-page links stay', href('A local file') === null && href('Another doc') === null && href('Example') === 'https://example.com/report' && href('Back to') === '#top');
  check('docx: an in-page link scrolls to its target', await (async () => { await p.click('#mk-content a[href="#footnote-1"]'); await sleep(500); return await p.$eval('#footnote-1', (e) => e.getBoundingClientRect().top < innerHeight); })());
  check('docx: English paragraphs run left to right', await p.$eval('#mk-content p', (e) => getComputedStyle(e).direction === 'ltr'));
  await p.click('#btn-copy'); await sleep(200);
  check('docx: Copy content copies the text of the document', /^Word file · \d+ lines$/.test(await p.$eval('#copy-content-sub', (e) => e.textContent)));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'bullet'); await sleep(300);
  check('docx: find works in the document', (await p.$eval('#find-count', (e) => e.textContent)).endsWith('/ 3'), await p.$eval('#find-count', (e) => e.textContent));
  await p.keyboard.press('Escape');
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });
  await p.evaluate(() => document.querySelector('#mk-content h2').scrollIntoView({ block: 'start' })); await sleep(150);
  await p.keyboard.press('Control+F2'); await sleep(400);
  check('docx: a pin on a heading', (await p.$$eval('#mk-marks .mk-mark, #mk-marks [data-x]', (a) => a.length)) >= 1 && (await p.evaluate(() => Object.keys(localStorage).some((k) => k.includes('marks.') && k.includes('word.docx')))));
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });
  // Copy reference: no file lines, so the section and the quote
  await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#mk-content td p')); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(250);
  const ref = await clip();
  check('docx: Copy reference gives the file, section and quote, without lines', ref.startsWith(F + 'word.docx (Quarterly report') && ref.includes('Word document, no line numbers') && ref.includes('> North'), JSON.stringify(ref));
  await p.evaluate(() => getSelection().removeAllRanges());

  await open(F + 'hebrew.docx');
  const he = await p.evaluate(() => {
    const d = (s) => getComputedStyle(document.querySelector('#mk-content ' + s)).direction;
    const th = document.querySelectorAll('#mk-content th');
    return { h1: d('h1'), h2: d('h2'), li: d('li'), ol: d('ol'), table: d('table'), en: getComputedStyle([...document.querySelectorAll('#mk-content p')].find((x) => /^This paragraph/.test(x.textContent))).direction,
      colsFlipped: th[0].getBoundingClientRect().left > th[1].getBoundingClientRect().left, num: d('.vw-doc > p:last-child') };
  });
  check('docx Hebrew: headings, lists and the table run right to left; the English paragraph left to right', he.h1 === 'rtl' && he.h2 === 'rtl' && he.li === 'rtl' && he.ol === 'rtl' && he.table === 'rtl' && he.en === 'ltr' && he.colsFlipped, JSON.stringify(he));
  check('docx Hebrew: a number alone follows its document', he.num === 'rtl');

  await open(F + 'macro.docm');
  check('docx: a .docm says that its macros never run', /macros never run/.test(await p.$eval('#tool-note', (e) => e.textContent)));
  await open(F + 'damaged.docx');
  check('docx: a damaged file gets a clear message', /damaged or incomplete/.test(await panel()), await panel());
  await open(F + 'password.docx');
  check('docx: a password-protected file gets a clear message', /protected with a password/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.docx');
  check('docx: a file over 25 MB is refused with its size', /Too large to show.*26 MB.*up to 25 MB/.test(await panel()), await panel());
  const t0 = Date.now();
  // spreadsheets
  const tabs = () => p.$$eval('#mk-tabs button', (a) => a.map((b) => `${b.textContent}${b.getAttribute('aria-pressed') === 'true' ? '*' : ''}`).join('|'));
  const cells = (n) => p.$$eval(`.vw-table tbody tr:nth-child(${n}) td`, (a) => a.map((e) => e.textContent).join('|'));
  check('sheet: its reader is not loaded for other files', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/sheet-/.test(r.name)))));
  await open(F + 'book.xlsx');
  check('sheet: opens on the first sheet, with its sheets along the bottom', (await tabs()) === 'Sales*|ערים|Notes' && (await p.$eval('#st-type', (e) => e.textContent)) === 'Excel', await tabs());
  check('sheet: cells as Excel shows them', (await cells(3)) === '3|North|1,200.50|12.5%|2026-01-01', await cells(3));
  check('sheet: letters, a merged title, the formula as a tooltip', (await p.$$eval('.vw-sort', (a) => a.map((e) => e.textContent).join(''))) === 'ABCD' && (await p.$eval('.vw-table tbody td[colspan]', (e) => e.colSpan)) === 4 && (await p.$$eval('.vw-table td[title]', (a) => a.map((e) => e.title).join())) === '=SUM(B3:B4)');
  check('sheet: web links only', (await p.$$eval('.vw-table a', (a) => a.map((e) => e.getAttribute('href')).join())) === 'https://example.com/north');
  await p.click('#mk-tabs button:nth-child(2)'); await p.waitForFunction(() => /חיפה/.test(document.querySelector('.vw-table')?.textContent));
  check('sheet: another sheet; Hebrew runs right to left; text is never HTML', (await tabs()) === 'Sales|ערים*|Notes' && await p.$eval('.vw-table tbody tr:nth-child(2) td:nth-child(2)', (e) => getComputedStyle(e).direction === 'rtl') && !(await p.$('.vw-table td b')));
  await p.click('#mk-tools [data-act="filter"]'); await p.fill('.vw-filter[data-col="1"]', '>60000');
  check('sheet: filters work as in CSV', await p.waitForFunction(() => document.querySelectorAll('.vw-table tbody tr').length === 1, null, { timeout: 4000 }).then(() => true, () => false));
  await p.click('#mk-tabs button:nth-child(1)'); await p.click('#mk-tabs button:nth-child(2)');
  check('sheet: a sheet keeps its filter while others are looked at', (await p.$$eval('.vw-table tbody tr', (a) => a.length)) === 1);
  await open(F + 'old.xls'); check('sheet: .xls', (await cells(3)) === '3|North|1,200.50|12.5%|2026-01-01' && (await tabs()) === '', await cells(3));
  await open(F + 'open.ods'); check('sheet: .ods', (await cells(3)).startsWith('3|North|'));
  await open(F + 'web.xls'); check('sheet: a web page with an .xls name', /2026-12-01\|1,250\.00$/.test(await cells(2) || await cells(1)), `${await cells(1)} / ${await cells(2)}`);
  fs.copyFileSync(path.join(TMPD, 'bomb.docx'), path.join(TMPD, 'bomb.xlsx'));
  await open('/tests/_fb_tmp/bomb.xlsx'); check('sheet: a zip bomb is refused', /would expand/.test(await panel()), await panel());
  fs.rmSync(path.join(TMPD, 'bomb.xlsx'));

  await open('/tests/_fb_tmp/bomb.docx');
  check('docx: a zip bomb is refused quickly', /would expand to more than Markly will open/.test(await panel()) && Date.now() - t0 < 3000, `${Date.now() - t0} ms: ${await panel()}`);
  p.off('request', onReq);
  check('docx: nothing was fetched from outside', remote.length === 0, remote.join(' '));
  fs.rmSync(path.join(TMPD, 'oversized.docx')); fs.rmSync(path.join(TMPD, 'bomb.docx'));
}

// ---------------------------------------------------------------- presentations (.pptx, .odp)
{
  const F = '/tests/files/';
  const TMPD = path.join(ROOT, 'tests/_fb_tmp');
  fs.mkdirSync(TMPD, { recursive: true });
  // built now, never committed: 51 MB (over the 50 MB limit), a zip bomb, and a deck of 200 slides
  fs.writeFileSync(path.join(TMPD, 'oversized.pptx'), Buffer.alloc(51 * 1024 * 1024));
  const zeros = new Uint8Array(80 * 1024 * 1024);
  fs.writeFileSync(path.join(TMPD, 'bomb.pptx'), zipSync({ a: zeros, b: zeros, c: zeros }, { level: 1 }));
  {
    const X = '<?xml version="1.0" encoding="UTF-8"?>', NS = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"';
    const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships', te = (s) => new TextEncoder().encode(s);
    const files = {
      '[Content_Types].xml': te(`${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>`),
      'ppt/presentation.xml': te(`${X}<p:presentation ${NS}><p:sldIdLst>${Array.from({ length: 200 }, (_, i) => `<p:sldId id="${256 + i}" r:id="r${i}"/>`).join('')}</p:sldIdLst></p:presentation>`),
      'ppt/_rels/presentation.xml.rels': te(`${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${Array.from({ length: 200 }, (_, i) => `<Relationship Id="r${i}" Type="${R}/slide" Target="slides/slide${i + 1}.xml"/>`).join('')}</Relationships>`),
    };
    for (let i = 1; i <= 200; i++) {
      const para = (s) => `<a:p><a:r><a:t>${s}</a:t></a:r></a:p>`;
      files[`ppt/slides/slide${i}.xml`] = te(`${X}<p:sld ${NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="T"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>Slide title ${i}</a:t></a:r></a:p></p:txBody></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="B"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody>${Array.from({ length: 6 }, (_, k) => para(`Point ${k + 1} of slide ${i} with some words to read`)).join('')}</p:txBody></p:sp></p:spTree></p:cSld></p:sld>`);
    }
    fs.writeFileSync(path.join(TMPD, 'big.pptx'), zipSync(files, { level: 1 }));
  }
  const open = async (f) => { await openDoc(f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 15000 }); };
  const panel = () => p.evaluate(() => document.querySelector('.vw-binary')?.innerText.replace(/\s+/g, ' ') || '');
  const heads = () => p.$$eval('#mk-content h2', (a) => a.map((x) => x.textContent));
  const remote = []; const onReq = (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) remote.push(r.url()); };
  p.on('request', onReq);
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('pptx: the converter is not loaded for Markdown', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/pptx-/.test(r.name)))));

  await open(F + 'deck.pptx');
  check('pptx: opens, labelled as a text outline, with its slides counted', (await p.title()) === 'deck.pptx — Markly' && /^Text outline, not the slides’ layout$/.test(await p.$eval('#tool-note', (e) => e.textContent)) && /^5 slides\d+ words\d+ characters$/.test(await p.$eval('#st-count', (e) => e.textContent)) && (await p.$eval('#st-type', (e) => e.textContent)) === 'PowerPoint', await p.$eval('#mk-status', (e) => e.innerText));
  check('pptx: the converter loaded only now', await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/pptx-/.test(r.name))));
  check('pptx: slides in the order of the deck, not of the file names', (await heads()).join('|') === 'Quarterly review|Agenda|Roadmap|Pictures and groups|Slide 5', (await heads()).join('|'));
  check('pptx: Contents lists the slides, with a title for the one without', (await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent))).join('|') === 'Quarterly review|Agenda|Roadmap|Pictures and groups|Slide 5');
  check('pptx: a hidden slide is marked', (await p.$$eval('#mk-content .slide', (a) => a.map((s) => s.querySelector('.slide-tag')?.textContent || '').join('|'))) === '||Hidden||');
  check('pptx: the subtitle, bullets that nest, numbers and formatting', await p.$eval('#mk-content', (c) => {
    const s = c.querySelectorAll('.slide');
    return s[0].querySelector('.slide-sub')?.textContent === 'Results and plans for the year' && !!s[1].querySelector('ul > li > ul > li') && s[1].querySelector('ol').children.length === 2 && !!s[1].querySelector('strong') && !!s[1].querySelector('em') && !!s[1].querySelector('u') && !!s[1].querySelector('br');
  }));
  check('pptx: reading order and footers', await p.$eval('#mk-content', (c) => {
    const t = c.querySelectorAll('.slide')[1].innerText;
    return t.indexOf('Plain,') < t.indexOf('Example site') && t.indexOf('Example site') < t.indexOf('Source: internal') && !/Confidential footer/.test(c.innerText);
  }));
  check('pptx: a table with merged cells', await p.$eval('#mk-content .slide:nth-child(3)', (s) => !!s.querySelector('.table-wrap table td[rowspan="2"]') && !!s.querySelector('td[colspan="3"]') && s.querySelectorAll('th').length === 3));
  check('pptx: a picture shows, with its alternative text; an unsupported one is named', await p.$eval('#mk-content .slide:nth-child(4)', (s) => { const i = s.querySelector('img'); return i.naturalWidth > 0 && i.alt === 'A teal banner with a white stripe' && /\[image not shown\]/.test(s.innerText) && /\[video\]/.test(s.innerText); }));
  check('pptx: a chart as a small table, a diagram as a list', await p.$eval('#mk-content .slide:nth-child(5)', (s) => s.querySelectorAll('.slide-chart td').length === 6 && s.querySelectorAll('ul li').length === 3));
  const links = await p.$$eval('#mk-content a', (a) => a.map((x) => [x.textContent, x.getAttribute('href')]));
  const href = (t) => links.find((l) => l[0].startsWith(t))?.[1];
  check('pptx: the javascript: link is text without an href', href('Click for a') === undefined && /Click for a surprise/.test(await p.$eval('#mk-content', (c) => c.innerText)) && !(await p.$eval('#mk-content', (c) => /javascript:/i.test(c.innerHTML))), JSON.stringify(links));
  check('pptx: file: links have none; web, mail and slide links stay', href('A local file') === undefined && href('Example') === 'https://example.com/plan' && href('Write to') === 'mailto:team@example.com' && href('Go to the roadmap') === '#slide-3', JSON.stringify(links));
  check('pptx: a link to a slide scrolls to it', await (async () => { await p.click('#mk-content a[href="#slide-3"]'); await sleep(500); return await p.$eval('#slide-3', (e) => e.getBoundingClientRect().top < innerHeight / 2); })());
  check('pptx: text is text, not markup', !(await p.$('#mk-content script')) && /<script>alert\(1\)<\/script> is text/.test(await p.$eval('#mk-content', (c) => c.innerText)));
  check('pptx: notes are below their slides, closed', await p.$$eval('#mk-content details.slide-notes', (a) => a.length === 2 && a.every((d) => !d.open && d.querySelector('summary').textContent === 'Notes' && d.closest('.slide'))));
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'budget'); await sleep(300);
  check('pptx: find reaches into closed notes and opens them', (await p.$eval('#find-count', (e) => e.textContent)) === '1 / 1' && (await p.$eval('#mk-content details.slide-notes', (d) => d.open)), await p.$eval('#find-count', (e) => e.textContent));
  await p.keyboard.press('Escape');
  await p.click('#btn-copy'); await sleep(200);
  check('pptx: Copy content copies the text of the deck', /^PowerPoint file · \d+ lines$/.test(await p.$eval('#copy-content-sub', (e) => e.textContent)));
  await p.keyboard.press('Escape');
  await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#mk-content td')); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(250);
  const ref = await clip();
  check('pptx: Copy reference gives the file, the slide and the quote, without lines', ref.startsWith(F + 'deck.pptx (Roadmap') && ref.includes('Presentation, no line numbers'), JSON.stringify(ref));
  await p.evaluate(() => { getSelection().removeAllRanges(); for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });

  await open(F + 'deck-he.pptx');
  const he = await p.evaluate(() => {
    const d = (el) => getComputedStyle(el).direction, c = document.querySelector('#mk-content'), s = c.querySelectorAll('.slide');
    const cols = [...s[1].querySelectorAll('p')].filter((x) => /עמודה/.test(x.textContent));
    return { root: d(c.querySelector('.vw-doc')), h2: d(s[1].querySelector('h2')), li: d(s[1].querySelector('li')), ol: d(s[1].querySelector('ol')), en: d(s[2].querySelector('h2')),
      rightFirst: /ימנית/.test(cols[0].textContent) && cols[0].getBoundingClientRect().top <= cols[1].getBoundingClientRect().top, num: d(s[1].querySelector('.slide-n')), table: d(s[1].querySelector('table')),
      notes: /בעברית/.test(s[1].querySelector('.slide-notes').textContent), n: s.length };
  });
  check('pptx Hebrew: the deck, headings, lists and tables run right to left; an English slide left to right', he.root === 'rtl' && he.h2 === 'rtl' && he.li === 'rtl' && he.ol === 'rtl' && he.table === 'rtl' && he.en === 'ltr' && he.num === 'rtl' && he.n === 3, JSON.stringify(he));
  check('pptx Hebrew: the right-hand column is read first; notes are kept', he.rightFirst && he.notes, JSON.stringify(he));

  await open(F + 'small.odp');
  check('odp: opens as a presentation, with its slides, hidden page, notes, picture and table', (await p.$eval('#st-type', (e) => e.textContent)) === 'Presentation' && (await heads()).join('|') === 'Quarterly review|Agenda|Roadmap' && (await p.$eval('#mk-content', (c) => !!c.querySelector('.slide-tag') && c.querySelectorAll('details.slide-notes').length === 2 && c.querySelector('img').naturalWidth > 0 && !!c.querySelector('td[colspan="2"]') && !!c.querySelector('li li'))));
  check('odp: web links stay; the javascript: one is text', await p.$eval('#mk-content', (c) => [...c.querySelectorAll('a')].map((a) => a.getAttribute('href')).join() === 'https://example.com/plan' && /a hostile one/.test(c.innerText) && !/javascript:/.test(c.innerHTML)));
  await open(F + 'deck.pptm');
  check('pptx: a .pptm says that its macros never run', /macros never run · text outline/.test(await p.$eval('#tool-note', (e) => e.textContent)), await p.$eval('#tool-note', (e) => e.textContent));
  await open(F + 'deck.ppsx'); check('pptx: a .ppsx opens', (await heads()).join('|') === 'Quarterly review|Agenda');
  await open(F + 'damaged.pptx');
  check('pptx: a damaged file gets a clear message', /damaged or incomplete/.test(await panel()), await panel());
  await open(F + 'password.pptx');
  check('pptx: an old or protected file gets a clear message', /protected with a password.*older PowerPoint presentation \(\.ppt\).*save it as \.pptx/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.pptx');
  check('pptx: a file over 50 MB is refused with its size', /Too large to show.*51 MB.*up to 50 MB/.test(await panel()), await panel());
  let t0 = Date.now();
  await open('/tests/_fb_tmp/bomb.pptx');
  check('pptx: a zip bomb is refused quickly', /would expand to more than Markly will open/.test(await panel()) && Date.now() - t0 < 3000, `${Date.now() - t0} ms: ${await panel()}`);
  t0 = Date.now();
  await open('/tests/_fb_tmp/big.pptx');
  const bigMs = Date.now() - t0;
  check('pptx: 200 slides open in about a second', (await p.$$eval('#mk-content .slide', (a) => a.length)) === 200 && bigMs < 2500, `${bigMs} ms`);
  p.off('request', onReq);
  check('pptx: nothing was fetched from outside', remote.length === 0, remote.join(' '));
  for (const f of ['oversized', 'bomb', 'big']) fs.rmSync(path.join(TMPD, f + '.pptx'));
}

// ---------------------------------------------------------------- Rich text (.rtf)
{
  const F = '/tests/files/';
  const TMPD = path.join(ROOT, 'tests/_fb_tmp');
  fs.mkdirSync(TMPD, { recursive: true });
  fs.writeFileSync(path.join(TMPD, 'oversized.rtf'), Buffer.alloc(26 * 1024 * 1024, 32));
  fs.writeFileSync(path.join(TMPD, 'binary.rtf'), Buffer.from([0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x7b, 0x5c, 0x00, 0x10, 0x20, 0x30]));
  // hostile: a script link, markup as text, an attribute break-out through the address, a picture that is not one
  fs.writeFileSync(path.join(TMPD, 'hostile.rtf'), String.raw`{\rtf1\ansi {\field{\*\fldinst HYPERLINK "javascript:window.__pwned=1"}{\fldrslt js link}} <script>window.__pwned=1</script> <img src=x onerror="window.__pwned=1"> {\field{\*\fldinst HYPERLINK https://example.com/x\u34?onmouseover=\u34?window.__pwned=1}{\fldrslt break out}} {\pict\pngblip 89504e470d0a1a0a00000000000000000000000000000000}\par <a href="javascript:window.__pwned=1">markup link</a>\par}`);
  const open = async (f) => { await openDoc(f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 15000 }); await sleep(150); };
  const panel = () => p.evaluate(() => document.querySelector('.vw-binary')?.innerText.replace(/\s+/g, ' ') || '');
  const text = (sel) => p.$eval(sel, (e) => e.textContent);
  const remote = []; const onReq = (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) remote.push(r.url()); };
  p.on('request', onReq);
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('rtf: the converter is not loaded for Markdown', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/rtf-/.test(r.name)))));

  await open(F + 'word.rtf');
  check('rtf: opens, labelled as a simplified view', (await p.title()) === 'word.rtf — Markly' && /Simplified view/.test(await text('#tool-note')) && /^\d+ words\d+ characters$/.test(await text('#st-count')) && (await text('#st-type')) === 'Rich text', await p.$eval('#mk-status', (e) => e.innerText));
  check('rtf: the converter loaded only now', await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/rtf-/.test(r.name))));
  check('rtf: headings, lists, formatting', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Quarterly report' && c.querySelectorAll('ul li').length === 4 && c.querySelector('ol').children.length === 2 && !!c.querySelector('p strong') && !!c.querySelector('p em') && !!c.querySelector('p u') && !!c.querySelector('p s') && !!c.querySelector('sub') && !!c.querySelector('sup') && !c.querySelector('h1 strong')));
  check('rtf: a table with the Markdown table style, a header and a merged cell', await p.$eval('#mk-content', (c) => !!c.querySelector('.table-wrap table') && c.querySelectorAll('th').length === 3 && c.querySelectorAll('td').length === 5 && c.querySelector('td[colspan="2"]')?.textContent === 'South and east, merged'));
  check('rtf: the embedded picture shows; the drawing is "not shown"', await p.$eval('#mk-content', (c) => { const i = c.querySelector('img'); return c.querySelectorAll('img').length === 1 && i.naturalWidth === 24 && i.src.startsWith('data:image/png') && c.querySelector('.vw-missing')?.textContent === '[image not shown]'; }));
  check('rtf: Contents lists the headings', (await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent))).join('|') === 'Quarterly report|Highlights|Numbers|Links|Other things');
  const links = await p.$$eval('#mk-content a', (a) => a.map((x) => [x.textContent, x.getAttribute('href')]));
  const href = (t) => links.find((l) => l[0].startsWith(t))?.[1];
  check('rtf: web and mail links stay; script, file and in-page links are plain text', href('Example') === 'https://example.com/report' && href('Write to us') === 'mailto:team@example.com' && href('Click for a') === undefined && href('A local file') === undefined && href('Back to') === undefined && !(await p.$eval('#mk-content', (c) => /javascript:|passwd/i.test(c.innerHTML))), JSON.stringify(links));
  check('rtf: header, hidden text, document info and unknown groups are not shown', await p.$eval('#mk-content', (c) => !/Header text|hidden words|Test Author|Hidden title|removed words|This is skipped|Excel/.test(c.textContent) && /Visibletext, and kept words/.test(c.textContent)));
  check('rtf: the object shows its result', await p.$eval('#mk-content', (c) => /An object: The result of the object\./.test(c.textContent)));
  check('rtf: an in-page link scrolls to its footnote', await (async () => { await p.click('#mk-content a[href="#footnote-1"]'); await sleep(500); return await p.$eval('#footnote-1', (e) => e.getBoundingClientRect().top < innerHeight); })());
  check('rtf: English paragraphs run left to right', await p.$eval('#mk-content p', (e) => getComputedStyle(e).direction === 'ltr'));
  await p.click('#btn-copy'); await sleep(200);
  check('rtf: Copy content copies the text of the document', /^Rich text file · \d+ lines$/.test(await text('#copy-content-sub')), await text('#copy-content-sub'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'bullet'); await sleep(300);
  check('rtf: find works in the document', (await text('#find-count')).endsWith('/ 4'), await text('#find-count'));
  await p.keyboard.press('Escape');
  await p.evaluate(() => getSelection().removeAllRanges());
  await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#mk-content td p')); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(250);
  const ref = await clip();
  check('rtf: Copy reference gives the file, section and quote, without lines', ref.startsWith(F + 'word.rtf (Quarterly report › Numbers') && ref.includes('Rich text document, no line numbers') && ref.includes('> North'), JSON.stringify(ref));
  await p.evaluate(() => getSelection().removeAllRanges());
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });

  await open(F + 'hebrew.rtf');
  const he = await p.evaluate(() => {
    const d = (s) => getComputedStyle(document.querySelector('#mk-content ' + s)).direction;
    const ps = [...document.querySelectorAll('#mk-content p')], th = document.querySelectorAll('#mk-content th');
    return { h1: d('h1'), h2: d('h2'), li: d('li'), ol: d('ol'), table: d('table'), en: getComputedStyle(ps.find((x) => /^This paragraph/.test(x.textContent))).direction, num: getComputedStyle(ps.find((x) => x.textContent === '2024')).direction,
      colsFlipped: th[0].getBoundingClientRect().left > th[1].getBoundingClientRect().left, toc: [...document.querySelectorAll('#toc-list a')].map((a) => a.textContent).join('|') };
  });
  check('rtf Hebrew: headings, lists and the table run right to left; the English paragraph left to right', he.h1 === 'rtl' && he.h2 === 'rtl' && he.li === 'rtl' && he.ol === 'rtl' && he.table === 'rtl' && he.en === 'ltr' && he.colsFlipped, JSON.stringify(he));
  check('rtf Hebrew: a number alone follows its document; Contents lists the Hebrew headings', he.num === 'rtl' && he.toc === 'דוח רבעוני|עיקרי הדברים', JSON.stringify(he));
  check('rtf Hebrew: the letters came out right (code page 1255) and none was lost', await p.$eval('#mk-content', (c) => /^דוח רבעוני/.test(c.textContent) && /זהו משפט בעברית עם הדגשה וקישור לאתר\./.test(c.textContent) && !/\uFFFD/.test(c.textContent) && c.querySelector('a')?.getAttribute('href') === 'https://example.com/he'));

  await open(F + 'textedit.rtf');
  check('rtf: a file saved by TextEdit: headings, lists, a table, Hebrew', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Quarterly report' && c.querySelectorAll('h2').length === 2 && c.querySelectorAll('ul').length === 3 && c.querySelectorAll('ol li').length === 2 && c.querySelectorAll('td').length === 4 && !!c.querySelector('thead th') && getComputedStyle([...c.querySelectorAll('li')].find((x) => /הפריט/.test(x.textContent))).direction === 'rtl'));
  check('rtf: its Contents', (await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent))).join('|') === 'Quarterly report|Highlights|עברית');

  await open(F + 'plain.rtf');
  check('rtf: plain text with the name .rtf is shown as paragraphs, markup as text', await p.$eval('#mk-content', (c) => c.querySelectorAll('.vw-doc > p').length === 2 && /<b>no markup<\/b>/.test(c.textContent) && !c.querySelector('b')));
  await open(F + 'disguised.rtf');
  check('rtf: a Word document with the name .rtf is shown by the Word converter', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Quarterly report' && !!c.querySelector('table')));
  await open(F + 'damaged.rtf');
  check('rtf: a file that ends too early shows what was read', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Quarterly report' && /Footnote here/.test(c.textContent)));
  await open('/tests/_fb_tmp/binary.rtf');
  check('rtf: a file that is not text gets a clear message', /is not a valid rich text document/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.rtf');
  check('rtf: a file over 25 MB is refused with its size', /Too large to show.*26 MB.*up to 25 MB/.test(await panel()), await panel());
  await p.evaluate(() => { window.__pwned = 0; });
  await open('/tests/_fb_tmp/hostile.rtf');
  check('rtf: hostile links and markup do nothing', await p.evaluate(() => { const c = document.querySelector('#mk-content'); return JSON.stringify([!window.__pwned, !c.querySelector('script, [onerror], [onmouseover]'), !c.querySelector('[href^="javascript" i]'), c.textContent.includes('<script>window.__pwned=1</script>'), c.querySelectorAll('a').length === 1]); }) === '[true,true,true,true,true]', await p.$eval('#mk-content', (c) => c.innerHTML.slice(0, 600)));
  check('rtf: the break-out address stays inside its attribute', await p.$eval('#mk-content a', (a) => a.getAttribute('href') === 'https://example.com/x"onmouseover="window.__pwned=1' && a.attributes.length <= 3));
  check('rtf: a picture that is not one is not shown', await p.$eval('#mk-content', (c) => c.querySelector('img') === null && /\[image not shown\]/.test(c.textContent)));
  p.off('request', onReq);
  check('rtf: nothing was fetched from outside', remote.length === 0, remote.join(' '));
  fs.rmSync(path.join(TMPD, 'oversized.rtf')); fs.rmSync(path.join(TMPD, 'binary.rtf')); fs.rmSync(path.join(TMPD, 'hostile.rtf'));
}

// ---------------------------------------------------------------- Jupyter notebooks (.ipynb) and e-mail (.eml)
{
  const F = '/tests/files/';
  const TMPD = path.join(ROOT, 'tests/_fb_tmp');
  fs.mkdirSync(TMPD, { recursive: true });
  fs.writeFileSync(path.join(TMPD, 'oversized.ipynb'), Buffer.alloc(26 * 1024 * 1024, 32));
  fs.writeFileSync(path.join(TMPD, 'oversized.eml'), Buffer.alloc(26 * 1024 * 1024, 32));
  const open = async (f) => { await openDoc(f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 15000 }); await sleep(500); };
  const panel = () => p.evaluate(() => document.querySelector('.vw-binary')?.innerText.replace(/\s+/g, ' ') || '');
  const text = (sel) => p.$eval(sel, (e) => e.textContent);
  const remote = []; const onReq = (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) remote.push(r.url()); };
  p.on('request', onReq);
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('notebook and mail: the readers are not loaded for Markdown', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/(notebook|mail)-/.test(r.name)))));

  await open(F + 'analysis.ipynb');
  check('notebook: opens with its label, and the reader loaded only now', (await p.title()) === 'analysis.ipynb — Markly' && (await text('#st-type')) === 'Notebook' && await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/notebook-/.test(r.name))));
  check('notebook: headings in Contents, Markdown table, math drawn, attachment picture', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Sales analysis' && !!c.querySelector('.table-wrap table') && c.querySelectorAll('.table-wrap .table-wrap').length === 0 && !!c.querySelector('.katex') && c.querySelectorAll('.katex').length === 2 && [...c.querySelectorAll('img')][0].naturalWidth === 24) && (await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent))).join('|') === 'Sales analysis|Load the data');
  check('notebook: code cells are numbered and highlighted', await p.$eval('#mk-content', (c) => [...c.querySelectorAll('.code-lang')].map((e) => e.textContent).join() === 'In [1],In [2],In [3],In [4],In [5]' && !!c.querySelector('pre .hljs-keyword') && getComputedStyle(c.querySelector('pre code')).direction === 'ltr'));
  check('notebook: a pandas table looks like a table, its style block and border attribute are gone', await p.$eval('#mk-content .nb-html', (e) => e.querySelectorAll('th').length === 5 && e.querySelectorAll('td').length === 4 && !e.querySelector('style') && !e.querySelector('table').hasAttribute('border') && !/vertical-align: middle/.test(e.textContent) && !!e.closest('.table-wrap, .nb-out')));
  check('notebook: stream text has no colour codes; the picture outputs are pictures', await p.$eval('#mk-content', (c) => !/\u001b|\[32m/.test(c.textContent) && /green text and bold red/.test(c.textContent) && [...c.querySelectorAll('.nb-img')].length === 3 && [...c.querySelectorAll('.nb-img')].every((i) => i.naturalWidth > 0)));
  check('notebook: JavaScript, widgets and script outputs show their text instead; an unknown kind says so', await p.$eval('#mk-content', (c) => /IPython\.core\.display\.Javascript object/.test(c.textContent) && /IntSlider\(value=3\)/.test(c.textContent) && /needs scripts/.test(c.textContent) && /Output not shown \(application\/x-unknown\)/.test(c.textContent) && !c.querySelector('script')));
  check('notebook: the error shows its traceback; a long output is cut with a count', await p.$eval('#mk-content', (c) => /ZeroDivisionError: division by zero/.test(c.querySelector('.nb-err').textContent) && /800 more lines hidden/.test(c.querySelector('.nb-cut').textContent) && !/line 400\b/.test(c.textContent)));
  check('notebook: the SVG output is a picture whose script did not run', await p.evaluate(() => window.__pwned === undefined));
  check('notebook: the empty last cell is left out and the raw cell shown', await p.$eval('#mk-content', (c) => !/In \[ \]/.test(c.textContent) && /A raw cell, shown as it is\./.test(c.textContent)));
  // the original JSON
  check('notebook: the toolbar has Notebook and Source', (await p.$$eval('#mk-tools [data-seg="nb"]', (a) => a.map((x) => x.textContent + x.getAttribute('aria-pressed')))).join() === 'Notebooktrue,Sourcefalse');
  await p.click('[data-seg="nb"][data-val="source"]'); await sleep(600);
  check('notebook: Source shows the JSON with line numbers', await p.$eval('#mk-content', (c) => c.querySelector('.vw-lines.nums') && /"nbformat": 4/.test(c.textContent) && c.querySelectorAll('.vl').length > 100) && (await p.$$eval('#mk-tools [data-seg="nb"]', (a) => a.map((x) => x.getAttribute('aria-pressed')))).join() === 'false,true');
  await p.click('[data-seg="nb"][data-val="book"]'); await sleep(600);
  check('notebook: back to the notebook', await p.$eval('#mk-content', (c) => !!c.querySelector('.nb-cell') && c.querySelectorAll('.katex').length === 2));
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'regional'); await sleep(300);
  check('notebook: find works in the document', (await text('#find-count')).endsWith('/ 1'), await text('#find-count'));
  await p.keyboard.press('Escape');
  
  await open(F + 'old.ipynb');
  check('notebook: nbformat 3 (heading, input, pyout, pyerr)', await p.$eval('#mk-content', (c) => c.querySelector('h2')?.textContent === 'Old notebook' && /In \[1\]/.test(c.textContent) && /forty-two/.test(c.textContent) && /NameError: nope/.test(c.textContent) && /from stdout/.test(c.textContent)));
  await open(F + 'hebrew.ipynb');
  const nbHe = await p.evaluate(() => { const c = document.querySelector('#mk-content'); const d = (e) => getComputedStyle(e).direction; return { h1: d(c.querySelector('h1')), li: d(c.querySelector('li')), en: d([...c.querySelectorAll('p')].find((x) => /English paragraph/.test(x.textContent))), code: d(c.querySelector('pre code')), codeAlign: getComputedStyle(c.querySelector('.code-block')).textAlign, out: getComputedStyle(c.querySelector('.nb-text')).unicodeBidi, toc: [...document.querySelectorAll('#toc-list a')].map((a) => a.textContent).join('|') }; });
  check('notebook Hebrew: headings and lists run right to left, the English paragraph and the code left to right', nbHe.h1 === 'rtl' && nbHe.li === 'rtl' && nbHe.en === 'ltr' && nbHe.code === 'ltr' && nbHe.codeAlign === 'left' && nbHe.out === 'plaintext' && nbHe.toc === 'דוח מכירות|English heading', JSON.stringify(nbHe));
  await p.evaluate(() => { window.__pwned = 0; });
  await open(F + 'hostile.ipynb');
  check('notebook: hostile Markdown and HTML do nothing', await p.evaluate(() => { const c = document.querySelector('#mk-content'); return JSON.stringify([!window.__pwned, !c.querySelector('script, iframe, form, input, select, textarea, button:not(.code-copy, .code-wrap), [onerror], [onclick]'), !c.querySelector('[href^="javascript" i]'), !c.querySelector('[style*="fixed"], [style*="url"]'), !c.querySelector('[id=mk-content], .vw-opening'), c.textContent.includes('Visible output text'), !c.querySelector('svg image, svg use'), !/bgcolor|background=|width="900"/.test(c.innerHTML)]); }) === '[true,true,true,true,true,true,true,true]', await p.$eval('#mk-content', (c) => c.innerHTML.slice(0, 500)));
  check('notebook: a stray </div> in an output stays inside its output', await p.$eval('#mk-content', (c) => [...c.querySelectorAll('.nb-html p')].some((x) => x.textContent === 'escaped the wrapper') && c.querySelectorAll('.vw-doc').length === 1));
  check('notebook: nothing in the page covers the window', await p.evaluate(() => { const c = document.querySelector('#mk-content'); return [...c.querySelectorAll('*')].every((e) => !['fixed', 'absolute'].includes(getComputedStyle(e).position) || e.closest('.katex')); }));
  check('notebook: no remote picture was asked for', remote.length === 0, remote.join(' '));
  await open(F + 'damaged.ipynb');
  check('notebook: a damaged file gets a clear message', /Can't show this notebook.*is not a valid notebook/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.ipynb');
  check('notebook: a file over 25 MB is refused with its size', /Too large to show.*26 MB.*notebooks up to 25 MB/.test(await panel()), await panel());

  // ---- e-mail
  check('mail: the reader is not loaded before a message is opened', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/mail-/.test(r.name)))));
  await open(F + 'newsletter.eml');
  check('mail: opens with its label; the reader loaded only now', (await p.title()) === 'newsletter.eml — Markly' && (await text('#st-type')) === 'E-mail' && await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/mail-/.test(r.name))));
  const m = await p.$eval('#mk-content', (c) => ({ subject: c.querySelector('.mail-subject').textContent, hdr: [...c.querySelectorAll('.mail-hdr dt')].map((e) => e.textContent).join(), from: c.querySelector('.mail-hdr dd').textContent, cc: c.querySelectorAll('.mail-hdr dd')[2].textContent, note: c.querySelector('.mail-note')?.textContent, img: c.querySelector('.mail-body img'), imgs: c.querySelectorAll('img').length, att: [...c.querySelectorAll('.mail-att-row')].map((e) => e.textContent), plain: /Plain version/.test(c.textContent), h1: c.querySelector('.mail-body h1')?.textContent }));
  check('mail: subject, From, To, Cc and Date; encoded words decoded', m.subject === 'Spring newsletter — café and more' && m.hdr === 'From,To,Cc,Date' && m.from === 'Markly News <news@example.com>' && m.cc === 'Élègante Éve <eve@example.net>', JSON.stringify(m));
  check('mail: the HTML part is shown, not the text part; the cid picture is embedded', !m.plain && m.h1 === 'Spring newsletter' && m.imgs === 1 && await p.$eval('#mk-content .mail-body img', (i) => i.naturalWidth === 24 && i.src.startsWith('data:image/png')));
  check('mail: the note says remote pictures were not loaded, and none was', /3 remote pictures were not loaded/.test(m.note) && /3 remote pictures not loaded/.test(await text('#tool-note')) && remote.length === 0, remote.join(' '));
  check('mail: attachments are listed with name, type and size', m.att.length === 2 && /^résumé-with-a-very-long-name\.pdf.*application\/pdf · 2\.9 KB$/.test(m.att[0]) && /דוח\.zip.*150 B/.test(m.att[1]), JSON.stringify(m.att));
  check('mail: links: web and mail stay, javascript goes; nothing ran', await p.evaluate(() => { const c = document.querySelector('#mk-content'); const h = [...c.querySelectorAll('.mail-body a')].map((a) => a.getAttribute('href')); return !window.__pwned && JSON.stringify(h) === '["https://example.com/news",null,"mailto:team@example.com"]' && !c.querySelector('script, form, input, [onclick], [onload], link, style'); }));
  await open(F + 'plain.eml');
  check('mail: a plain message becomes paragraphs and a quote; flowed lines are joined', await p.$eval('#mk-content', (c) => c.querySelectorAll('.mail-body > p').length === 3 && !!c.querySelector('.mail-body blockquote') && /wrapped by the sender because it was too wide/.test(c.querySelector('.mail-body').textContent) && !c.querySelector('.mail-att') && !c.querySelector('.mail-note')));
  await open(F + 'hebrew-1255.eml');
  const he = await p.evaluate(() => { const c = document.querySelector('#mk-content'); const d = (e) => getComputedStyle(e).direction; return { subject: c.querySelector('.mail-subject').textContent, sd: d(c.querySelector('.mail-subject')), p: d(c.querySelector('.mail-body p')), from: c.querySelector('.mail-hdr dd').textContent, body: c.querySelector('.mail-body').textContent.replace(/\s+/g, ' '), bad: /\ufffd/.test(c.textContent) }; });
  check('mail Hebrew (windows-1255): subject, sender and body are readable and run right to left', he.subject === 'סיכום פגישה' && he.sd === 'rtl' && he.p === 'rtl' && /^דנה כהן/.test(he.from) && /זוהי הודעה בעברית בקידוד Windows-1255\./.test(he.body) && !he.bad, JSON.stringify(he));
  await open(F + 'hebrew-8-i.eml');
  check('mail Hebrew (iso-8859-8-i, HTML): subject and body; the English paragraph runs left to right', await p.evaluate(() => { const c = document.querySelector('#mk-content'); const ps = [...c.querySelectorAll('.mail-body p')]; return c.querySelector('.mail-subject').textContent === 'הצעה' && getComputedStyle(ps[0]).direction === 'rtl' && getComputedStyle(ps[1]).direction === 'ltr' && !!ps[0].querySelector('b') && !/\ufffd/.test(c.textContent); }));
  await open(F + 'forwarded.eml');
  check('mail: a forwarded message is shown under the main one, with its attachments', await p.$eval('#mk-content', (c) => { const n = c.querySelector('.mail-nested'); return !!n && /Please see the message below/.test(c.textContent) && n.querySelector('.mail-subject').textContent === 'Quarterly figures' && /figures\.csv/.test(n.querySelector('.mail-att').textContent) && c.querySelector('.mail').compareDocumentPosition(n) & 4; }));
  await open('/tests/files/hostile.eml');
  check('mail: hostile HTML does nothing and loads nothing', await p.evaluate(() => { const c = document.querySelector('#mk-content'); return JSON.stringify([!window.__pwned, !c.querySelector('script, form, input, button, iframe, [onclick]'), !c.querySelector('[href^="javascript" i]'), !c.querySelector('[style*="fixed"], [style*="url"], [background]'), c.querySelector('.mail-body').textContent.includes('After.'), !c.querySelector('.mail-body img'), /3 remote pictures/.test(c.querySelector('.mail-note').textContent)]); }) === '[true,true,true,true,true,true,true]', await p.$eval('#mk-content', (c) => c.innerHTML.slice(0, 600)));
  check('mail: a forged header block inside the body stays inside the body', await p.$eval('#mk-content', (c) => c.querySelectorAll('.mail-hdr').length === 1 && c.querySelectorAll('.mail').length === 1 && [...c.querySelectorAll('dl')].filter((d) => !d.classList.contains('mail-hdr')).every((d) => d.closest('.mail-body'))));
  check('mail: the subject is text, not markup', await p.$eval('#mk-content .mail-subject', (e) => e.textContent === 'Verify now <script>window.__pwned=1</script>' && !e.querySelector('*')));
  check('mail: nothing in the page covers the window', await p.evaluate(() => [...document.querySelectorAll('#mk-content *')].every((e) => !['fixed', 'absolute'].includes(getComputedStyle(e).position))));
  fs.writeFileSync(path.join(ROOT, 'tests/files/_video.eml'), 'From: a@b.c\nSubject: x\nContent-Type: text/html\n\n<p>hello</p><video src="https://tracker.example/v.mp4" autoplay></video><audio src="https://tracker.example/a.mp3" autoplay></audio>');
  await open(F + '_video.eml'); await sleep(200); fs.rmSync(path.join(ROOT, 'tests/files/_video.eml'));
  check('mail: a remote video or sound is not fetched either, and is counted', !(await p.$('#mk-content video, #mk-content audio')) && !remote.some((u) => /tracker/.test(u)) && /2 remote pictures/.test(await text('#tool-note')), remote.join(' '));
  await open(F + 'damaged.eml');
  check('mail: a file that is not a message gets a clear message', /Can't show this message.*is not a valid e-mail message/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.eml');
  check('mail: a file over 25 MB is refused with its size', /Too large to show.*26 MB.*e-mail messages up to 25 MB/.test(await panel()), await panel());
  p.off('request', onReq);
  check('notebook and mail: nothing was fetched from outside', remote.length === 0, remote.join(' '));
}

// ---------------------------------------------------------------- OpenDocument text (.odt) and books (.epub)
{
  const F = '/tests/files/';
  const TMPD = path.join(ROOT, 'tests/_fb_tmp');
  fs.mkdirSync(TMPD, { recursive: true });
  // built now, never committed (the folder is ignored): sparse files over the limits, a text file with a book's name, and a novel
  for (const [f, mb] of [['oversized.odt', 26], ['oversized.epub', 51]]) { fs.closeSync(fs.openSync(path.join(TMPD, f), 'w')); fs.truncateSync(path.join(TMPD, f), mb * 1024 * 1024); }
  fs.writeFileSync(path.join(TMPD, 'not.epub'), 'This is only text.\n'); fs.writeFileSync(path.join(TMPD, 'not.odt'), 'This is only text.\n');
  {
    const te = (x) => new TextEncoder().encode(x), pic = unzipSync(fs.readFileSync(path.join(ROOT, 'tests/files/sample.odt')))['Pictures/a.png'];
    const files = { mimetype: [te('application/epub+zip'), { level: 0 }], 'META-INF/container.xml': te('<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="c.opf" media-type="application/oebps-package+xml"/></rootfiles></container>') };
    const para = '<p>' + 'The quick brown fox jumps over the lazy dog. '.repeat(18) + '</p>', items = [], spine = [];
    for (let i = 0; i < 60; i++) { // 5 MB of text and 600 pictures, one of them of 1.2 MB in each chapter
      files[`t${i}.xhtml`] = te(`<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Part ${i}</h1>${para.repeat(100)}<p>${Array.from({ length: 10 }, (_, k) => `<img src="i/${i}-${k}.png" alt=""/>`).join('')}</p></body></html>`);
      for (let k = 0; k < 10; k++) { const big = new Uint8Array(k === 0 ? 1.2 * 1024 * 1024 : 2000); big.set(pic); files[`i/${i}-${k}.png`] = big; }
      items.push(`<item id="n${i}" href="t${i}.xhtml" media-type="application/xhtml+xml"/>`); spine.push(`<itemref idref="n${i}"/>`);
    }
    files['c.opf'] = te(`<package xmlns="http://www.idpf.org/2007/opf"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>A long novel</dc:title></metadata><manifest>${items.join('')}</manifest><spine>${spine.join('')}</spine></package>`);
    fs.writeFileSync(path.join(TMPD, 'novel.epub'), zipSync(files, { level: 1 }));
  }
  const open = async (f) => { await openDoc(f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 30000 }); await sleep(150); };
  const panel = () => p.evaluate(() => document.querySelector('.vw-binary')?.innerText.replace(/\s+/g, ' ') || '');
  const text = (sel) => p.$eval(sel, (e) => e.textContent);
  const toc = () => p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent).join('|'));
  const remote = []; const onReq = (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) remote.push(r.url()); };
  p.on('request', onReq);
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('odt: neither converter is loaded for Markdown', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/(odt|epub)-/.test(r.name)))));

  await open(F + 'sample.odt');
  check('odt: opens, labelled as a simplified view, with its words counted', (await p.title()) === 'sample.odt — Markly' && (await text('#tool-note')) === 'Simplified view: no layout, headers or footers' && /^\d+ words\d+ characters$/.test(await text('#st-count')) && (await text('#st-type')) === 'OpenDocument', await p.$eval('#mk-status', (e) => e.innerText));
  check('odt: the converter loaded only now', await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/odt-/.test(r.name))));
  check('odt: Contents lists the headings', (await toc()) === 'Quarterly report|Lists|Table|Links, notes and pictures', await toc());
  check('odt: formatting through styles with parents; a heading is not made bold again', await p.$eval('#mk-content', (c) => !!c.querySelector('p strong u') && !!c.querySelector('p em') && !!c.querySelector('p s') && !!c.querySelector('sup') && !!c.querySelector('sub') && !c.querySelector('h1 strong') && !!c.querySelector('blockquote') && /Spaces: .*after three, a.tab, a break\nand/s.test(c.innerText) && !c.querySelector('p br + br')));
  check('odt: nested lists, a start number and letters', await p.$eval('#mk-content', (c) => !!c.querySelector('ul ul ul li') && c.querySelector('ol[start="5"]')?.children.length === 2 && c.querySelector('ol[start="7"]') !== null && !!c.querySelector('ol[type="a"] li')));
  check('odt: a table with the Markdown table style, a header and merged cells', await p.$eval('#mk-content', (c) => !!c.querySelector('.table-wrap table') && c.querySelectorAll('th').length === 3 && !!c.querySelector('td[rowspan="2"]') && !!c.querySelector('td[colspan="3"]')));
  check('odt: a picture shows with its alternative text; a metafile and a linked picture are named', await p.$eval('#mk-content', (c) => { const i = c.querySelector('img'); return c.querySelectorAll('img').length === 1 && i.naturalWidth === 24 && i.alt === 'A teal banner' && c.querySelectorAll('.vw-missing').length === 2; }));
  check('odt: deletions, comments, hidden text, headers and footers are not shown', await p.$eval('#mk-content', (c) => !/DELETED|COMMENT TEXT|SECRET|HIDDEN TEXT/.test(c.textContent) && /<script>alert\(1\)<\/script> and a comment follows/.test(c.innerText)));
  const links = await p.$$eval('#mk-content a', (a) => a.map((x) => [x.textContent, x.getAttribute('href')]));
  const href = (t) => links.find((l) => l[0].startsWith(t))?.[1];
  check('odt: web and mail links stay; script, file and dead links are plain text', href('the plan') === 'https://example.com/plan' && href('write to us') === 'mailto:team@example.com' && href('a hostile') === undefined && href('a local file') === undefined && href('a dead one') === undefined && !(await p.$eval('#mk-content', (c) => /javascript:|passwd/i.test(c.innerHTML))), JSON.stringify(links));
  check('odt: links to a bookmark and to a heading are in-page anchors that were renumbered with the headings', href('back to the start') === '#odt-bm-intro' && href('the lists') === '#odt-hd-1' && (await p.$eval('#mk-content h2', (h) => /^mk-h-/.test(h.id))));
  check('odt: a link to the endnote scrolls to it, and back', await (async () => {
    await p.click('#mk-content a[href="#odt-en-1"]'); await sleep(500);
    const down = await p.$eval('#odt-en-1', (e) => e.getBoundingClientRect().top < innerHeight && e.getBoundingClientRect().top >= 0);
    await p.click('#mk-content a[href="#odt-en-1-ref"]'); await sleep(500);
    return down && (await p.$eval('#odt-en-1-ref', (e) => e.getBoundingClientRect().top < innerHeight && e.getBoundingClientRect().top >= 0));
  })());
  await p.click('#btn-copy'); await sleep(200);
  check('odt: Copy content copies the text of the document', /^OpenDocument file · \d+ lines$/.test(await text('#copy-content-sub')) || /file · \d+ lines$/.test(await text('#copy-content-sub')), await text('#copy-content-sub'));
  await p.keyboard.press('Escape');
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'bold'); await sleep(300);
  check('odt: find works in the document', /\/ [2-9]$/.test(await text('#find-count')), await text('#find-count'));
  await p.keyboard.press('Escape');
  await p.evaluate(() => getSelection().removeAllRanges());
  await p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('#mk-content td')); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await p.keyboard.press(REF_KEYS); await sleep(250);
  const ref = await clip();
  check('odt: Copy reference gives the file, section and quote, without lines', ref.startsWith(F + 'sample.odt (Quarterly report › Table') && ref.includes('OpenDocument text, no line numbers'), JSON.stringify(ref));
  await p.evaluate(() => getSelection().removeAllRanges());
  await p.evaluate(() => { for (const k of Object.keys(localStorage)) if (/^markly\.(marks\.|read$)/.test(k)) localStorage.removeItem(k); });

  await open(F + 'hebrew.odt');
  const heO = await p.evaluate(() => {
    const d = (s) => getComputedStyle(document.querySelector('#mk-content ' + s)).direction, ps = [...document.querySelectorAll('#mk-content p')], th = document.querySelectorAll('#mk-content td');
    return { root: d('.vw-doc'), h1: d('h1'), li: d('li'), ul: d('ul'), table: d('table'), en: getComputedStyle(ps.find((x) => /^An English/.test(x.textContent))).direction, he: getComputedStyle(ps[0]).direction,
      colsFlipped: th[0].getBoundingClientRect().left > th[1].getBoundingClientRect().left, toc: [...document.querySelectorAll('#toc-list a')].map((a) => a.textContent).join('|') };
  });
  check('odt Hebrew: headings, lists and the table run right to left; the English paragraph left to right', heO.root === 'rtl' && heO.h1 === 'rtl' && heO.li === 'rtl' && heO.ul === 'rtl' && heO.table === 'rtl' && heO.he === 'rtl' && heO.en === 'ltr' && heO.colsFlipped && heO.toc === 'סקירה רבעונית', JSON.stringify(heO));
  await open(F + 'template.ott'); check('odt: a .ott template opens', (await text('#st-type')) === 'OpenDocument' && /Quarterly report/.test(await text('#mk-content')));
  await open(F + 'flat.fodt'); check('odt: a flat .fodt opens, with its picture', await p.$eval('#mk-content', (c) => c.querySelector('h1')?.textContent === 'Flat heading' && c.querySelector('img')?.naturalWidth === 24));
  await open(F + 'damaged.odt'); check('odt: a damaged file gets a clear message', /damaged or incomplete/.test(await panel()), await panel());
  await open(F + 'password.odt'); check('odt: a password-protected file gets a clear message', /protected with a password, so Markly can't open it/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/not.odt'); check('odt: a text file with the name .odt says it is not a document', /is not a valid OpenDocument text document/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.odt'); check('odt: a file over 25 MB is refused with its size', /Too large to show.*26 MB.*opens OpenDocument text documents up to 25 MB/.test(await panel()), await panel());

  await open(F + 'book.epub');
  check('epub: opens, labelled, with its words counted', (await p.title()) === 'book.epub — Markly' && /^Simplified view: text and pictures only$/.test(await text('#tool-note')) && /^\d+ words\d+ characters$/.test(await text('#st-count')) && (await text('#st-type')) === 'EPUB', await p.$eval('#mk-status', (e) => e.innerText));
  check('epub: the converter loaded only now', await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/epub-/.test(r.name))));
  check('epub: title and author first, then the chapters in spine order, with their headings in Contents', (await toc()) === 'The Sample Book|Chapter one|Chapter two|A deeper heading' && (await p.$eval('#mk-content', (c) => c.querySelector('.epub-author')?.textContent === 'Ada Writer' && c.querySelectorAll('section.epub-ch').length === 3)), await toc());
  check('epub: pictures come from the book; outside ones are not loaded', await p.$eval('#mk-content', (c) => [...c.querySelectorAll('img')].length === 2 && [...c.querySelectorAll('img')].every((i) => i.naturalWidth === 24) && c.querySelectorAll('.vw-missing').length === 2));
  check('epub: the book\'s script, style and frame did nothing', (await p.title()) === 'book.epub — Markly' && await p.$eval('#mk-content', (c) => !c.querySelector('script, style, link, iframe, [onclick]') && getComputedStyle(c.querySelector('p')).display === 'block' && getComputedStyle(c.querySelector('p')).color !== 'rgb(255, 0, 0)'));
  const bl = await p.$$eval('#mk-content a', (a) => a.map((x) => [x.textContent, x.getAttribute('href')]));
  const bh = (t) => bl.find((l) => l[0].startsWith(t))?.[1];
  check('epub: links between chapters and to places are anchors; dead, unsafe ones have no link; web ones stay', bh('the next chapter') === '#ep2' && bh('a place in it') === '#ep2-deep' && bh('the end of this') === '#ep1-end' && bh('a missing place') == null && bh('the web') === 'https://example.com/a' && !bl.some((l) => /javascript/.test(l[1] || '')), JSON.stringify(bl));
  check('epub: a link to a place in another chapter scrolls there, though its heading was renumbered', await (async () => {
    await p.click('#mk-content a[href="#ep2-deep"]'); await sleep(600);
    return await p.$eval('#ep2-deep', (e) => e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().top < innerHeight / 2) && (await p.$eval('#ep2-deep', (e) => /^mk-h-/.test(e.parentElement.id)));
  })());
  check('epub: a link to a chapter scrolls to it', await (async () => {
    await p.click('#mk-content a[href="#ep1-ch1"]'); await sleep(600);
    return await p.$eval('#ep1-ch1', (e) => e.getBoundingClientRect().top >= 0 && e.getBoundingClientRect().top < innerHeight / 2);
  })());
  await p.keyboard.press('Control+f'); await p.type('#find-input', 'chapter'); await sleep(300);
  check('epub: find works across the chapters', /\/ [4-9]$/.test(await text('#find-count')), await text('#find-count'));
  await p.keyboard.press('Escape');
  await open(F + 'obfuscated-font.epub'); check('epub: a book with an obfuscated font is no DRM', (await toc()).startsWith('The Sample Book'));
  await open(F + 'hebrew.epub');
  const heE = await p.evaluate(() => {
    const d = (el) => getComputedStyle(el).direction, c = document.querySelector('#mk-content'), ps = [...c.querySelectorAll('p')];
    return { root: d(c.querySelector('.vw-doc')), title: d(c.querySelector('h1')), ch: d(c.querySelectorAll('h1')[1]), li: d(c.querySelector('li')), en: d(ps.find((x) => /^An English/.test(x.textContent))), author: d(c.querySelector('.epub-author')), toc: [...document.querySelectorAll('#toc-list a')].map((a) => a.textContent).join('|'), link: c.querySelector('p a')?.getAttribute('href') };
  });
  check('epub Hebrew: title, chapters and lists run right to left; the English paragraph left to right', heE.root === 'rtl' && heE.title === 'rtl' && heE.ch === 'rtl' && heE.li === 'rtl' && heE.author === 'rtl' && heE.en === 'ltr' && heE.toc === 'ספר לדוגמה|פרק ראשון|פרק שני' && heE.link === '#ep1', JSON.stringify(heE));
  await open(F + 'drm.epub'); check('epub: a DRM-protected book gets a clear message', /Can't show this book.*protected with DRM.*Markly can.t open it/.test(await panel()), await panel());
  await open(F + 'damaged.epub'); check('epub: a damaged file gets a clear message', /Can't show this book.*damaged or incomplete/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/not.epub'); check('epub: a text file with the name .epub says it is not a book', /is not a valid book/.test(await panel()) && !/Word/.test(await panel()), await panel());
  await open('/tests/_fb_tmp/oversized.epub'); check('epub: a file over 50 MB is refused with its size', /Too large to show.*51 MB.*opens books up to 50 MB/.test(await panel()), await panel());
  const t1 = Date.now();
  await open('/tests/_fb_tmp/novel.epub');
  const novelMs = Date.now() - t1;
  const nv = await p.evaluate(() => { const c = document.querySelector('#mk-content'); return { ch: c.querySelectorAll('section.epub-ch').length, img: c.querySelectorAll('img').length, om: (c.textContent.match(/\[image omitted\]/g) || []).length, note: document.querySelector('#tool-note').textContent, chars: c.textContent.length }; });
  check('epub: a novel of 5 MB with 600 pictures opens in a few seconds, pictures only up to a total, the note says how many were left out', nv.ch === 60 && nv.img + nv.om === 600 && nv.om > 0 && nv.img > 0 && new RegExp(`${nv.om} pictures not shown`).test(nv.note) && novelMs < 12000, `${novelMs} ms ${JSON.stringify(nv)}`);
  p.off('request', onReq);
  check('odt and epub: nothing was fetched from outside', remote.length === 0, remote.join(' '));
}

// ---------------------------------------------------------------- Claude skills (.skill, tools/make-skill-samples.mjs)
{
  const F = '/tests/files/';
  const open = async (f) => { await openDoc(f); await p.waitForFunction(() => document.querySelector('#mk-content .vw'), null, { timeout: 15000 }); await sleep(500); };
  const panel = () => p.evaluate(() => document.querySelector('.vw-binary')?.innerText.replace(/\s+/g, ' ') || '');
  const text = (sel) => p.$eval(sel, (e) => e.textContent);
  const remote = []; const onReq = (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith('data:')) remote.push(r.url()); };
  p.on('request', onReq);
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('skill: the reader is not loaded for Markdown', !(await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/skill-/.test(r.name)))));

  await open(F + 'report-writer.skill');
  check('skill: opens with its label and note, the reader loaded only now', (await p.title()) === 'report-writer.skill — Markly' && (await text('#st-type')) === 'Skill' && /scripts are shown, never run/.test(await text('#tool-note')) && await p.evaluate(() => performance.getEntriesByType('resource').some((r) => /chunks\/skill-/.test(r.name))), await text('#tool-note'));
  const head = await p.$eval('#mk-content', (c) => ({ h1: c.querySelector('h1')?.textContent, desc: c.querySelector('.sk-desc')?.textContent, props: [...c.querySelectorAll('.sk-props tr')].map((r) => r.innerText.replace(/\s+/g, ' ')).join('|'), meta: c.querySelector('.sk-meta')?.textContent }));
  check('skill: the name, description and other properties from SKILL.md', head.h1 === 'report-writer' && /^Writes monthly sales reports/.test(head.desc) && head.props === 'license MIT|allowed-tools Read, Write, Bash' && /^Claude skill · 7 files · \d+ KB$/.test(head.meta), JSON.stringify(head));
  const files = await p.$$eval('#mk-content .sk-files li a', (a) => a.map((x) => x.textContent));
  check('skill: the files are listed, SKILL.md first, without the Mac\'s leftovers', files.join('|') === 'SKILL.md|assets/font.bin|assets/logo.png|logs/long.txt|references/style.md|scripts/read_sales.py|templates/report.json', files.join('|'));
  const toc = await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent));
  check('skill: Contents has the files and the headings inside them', toc.slice(0, 6).join('|') === 'report-writer|Files|SKILL.md|Report writer|Steps|assets/font.bin' && toc.includes('Tone'), toc.join('|'));
  const body = await p.$eval('#mk-content', (c) => {
    const links = [...c.querySelectorAll('.sk-md a')].map((a) => `${a.textContent}=${a.getAttribute('href') || '-'}`);
    return { links, img: c.querySelector('.sk-md img')?.src.slice(0, 22), logo: [...c.querySelectorAll('img')].length, code: [...c.querySelectorAll('.code-lang')].map((e) => e.textContent).join(), py: !!c.querySelector('.code-block .hljs-keyword'), none: [...c.querySelectorAll('.sk-none, .sk-cut')].map((e) => e.textContent).join('|') };
  });
  check('skill: links to other files of the skill jump in the page; a web link stays; a missing file is no link', body.links.join(',') === 'the reader script=#sk-f-6,style guide=#sk-f-5,the website=https://example.com/,a missing file=-', body.links.join(','));
  check('skill: the picture comes from inside the skill', body.img === 'data:image/png;base64,' && body.logo === 2, JSON.stringify(body));
  check('skill: scripts and data as highlighted code; a binary file is named, a long one cut', body.code === 'Text,Python,JSON' && body.py && /Binary file, 300 B: not shown/.test(body.none) && /more lines hidden/.test(body.none), JSON.stringify(body));
  await p.$eval('#mk-scroller', (s) => { s.scrollTop = 0; }); await sleep(300);
  await p.click('#mk-content .sk-md a[href="#sk-f-5"]');
  await p.waitForFunction(() => { const t = document.getElementById('sk-f-5').nextElementSibling.getBoundingClientRect().top; return t >= 0 && t < innerHeight - 60; }, null, { timeout: 5000 }).catch(() => {});
  const went = await p.evaluate(() => { const h = document.getElementById('sk-f-5').nextElementSibling; const r = h.getBoundingClientRect(); return { text: h.textContent, top: Math.round(r.top), scrolled: document.getElementById('mk-scroller').scrollTop, h: innerHeight }; });
  check('skill: a link goes to its file', went.text === 'references/style.md' && went.scrolled > 0 && went.top >= 0 && went.top < went.h - 60, JSON.stringify(went));
  await p.keyboard.press(MAC ? 'Meta+f' : 'Control+f'); await p.type('#find-input', 'adjectives'); await sleep(500);
  check('skill: find works in the page', (await text('#find-count')).endsWith('/ 1'), await text('#find-count'));
  await p.keyboard.press('Escape');

  await open(F + 'loose.skill');
  check('skill: a package with no SKILL.md says so, and still shows its files', /no SKILL\.md/.test(await text('#mk-content .sk-warn')) && (await p.$$eval('#mk-content .sk-files li', (l) => l.length)) === 2);
  await open(F + 'hostile.skill');
  check('skill: hostile content does nothing', await p.evaluate(() => { const c = document.querySelector('#mk-content'); return !window.__pwned && !c.querySelector('script, iframe, [onerror], [onload], a[href^="javascript"]') && [...c.querySelectorAll('*')].every((e) => !['fixed', 'absolute'].includes(getComputedStyle(e).position) || e.closest('.code-block')); }));
  check('skill: the name is shown as text', /<img src=x/.test(await text('#mk-content h1')));
  await open(F + 'damaged.skill');
  check('skill: a damaged file gets a clear message', /Can't show this skill.*is damaged|Can't show this skill.*not a valid skill/.test(await panel()), await panel());
  check('skill: nothing was fetched from outside', remote.length === 0, remote.join(' '));
  p.off('request', onReq);
}

// ---------------------------------------------------------------- PDF (pdf.js, tools/make-pdf-samples.mjs)
{
  const F = '/tests/files/', TMPD = path.join(ROOT, 'tests/_fb_tmp'), MOD = MAC ? 'Meta' : 'Control';
  fs.mkdirSync(TMPD, { recursive: true });
  fs.copyFileSync(path.join(ROOT, 'tests/files/document.pdf'), path.join(TMPD, 'scan'));
  const text = (sel) => p.$eval(sel, (e) => e.textContent);
  const status = () => p.$eval('#mk-status', (e) => e.innerText.replace(/\s*\n\s*/g, ' | '));
  const loaded = (re) => p.evaluate((src) => performance.getEntriesByType('resource').some((r) => new RegExp(src).test(r.name)), re.source);
  const open = async (f, sel = '.pdf-page canvas') => { await openDoc(f); await p.waitForSelector(sel, { timeout: 30000 }); await sleep(300); };
  await load(base + '?file=/samples/showcase.md');
  await p.waitForSelector('body[data-ready="1"]');
  check('pdf: pdf.js is not loaded for Markdown', !(await loaded(/chunks\/pdfview-|pdfjs\/pdf\.worker/)));

  await open(F + 'document.pdf');
  await p.waitForFunction(() => /words/.test(document.getElementById('mk-status').innerText), null, { timeout: 15000 });
  check('pdf: opens, labelled, with its page and words counted', (await p.title()) === 'document.pdf — Markly' && (await text('#st-type')) === 'PDF' && /^Page 1 of 3 \| 62 words/.test(await status()), await status());
  check('pdf: pdf.js and its worker loaded only now', (await loaded(/chunks\/pdfview-/)) && (await loaded(/pdfjs\/pdf\.worker\.min\.js/)));
  const first = await p.$eval('.pdf-page canvas', (c) => {
    const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let ink = 0;
    for (let i = 0; i < d.length; i += 16) if (d[i] < 128) ink++;
    return { w: c.width, ink, text: c.closest('.pdf-page').querySelector('.textLayer')?.textContent || '' };
  });
  check('pdf: the first page is drawn, with its text laid over it', first.w > 300 && first.ink > 50 && /Quarterly report/.test(first.text), JSON.stringify({ ...first, text: first.text.slice(0, 40) }));
  check('pdf: only pages near the window are drawn', (await p.$$eval('.pdf-page', (ps) => ps.map((x) => !!x.querySelector('canvas')).join())) !== 'true,true,true');
  check('pdf: the outline is in Contents', (await p.$$eval('#toc-list a', (a) => a.map((x) => x.textContent).join('|'))) === 'Introduction|Results|Appendix');
  await p.click('#toc-list a:nth-child(2)'); await sleep(900);
  check('pdf: Contents goes to the page', /^Page 2 of 3/.test(await status()), await status());
  await p.$eval('#mk-scroller', (s) => { s.scrollTop = 0; }); await sleep(400);
  const links = await p.$$eval('.pdf-link', (l) => l.map((x) => x.tagName + ' ' + (x.getAttribute('href') || 'inside')));
  check('pdf: links: the web one through the app\'s opener, the other within the document', links.join(',') === 'A https://example.com/,SPAN inside', links.join(','));
  await p.click('.pdf-link[data-dest]'); await sleep(900);
  check('pdf: a link within the document goes to its page', /^Page 3 of 3/.test(await status()), await status());
  const dims = await p.$$eval('.pdf-page', (ps) => ps.map((x) => [parseFloat(x.style.width), parseFloat(x.style.height)]));
  check('pdf: the widest page fits the window, so nothing scrolls sideways', await p.$eval('#mk-scroller', (x) => x.scrollWidth <= x.clientWidth));
  check('pdf: a landscape page is wider than tall, at the scale of the others', dims[2][0] > dims[2][1] && Math.abs(dims[2][0] / 792 - dims[0][0] / 612) < 0.01, JSON.stringify(dims));

  await p.$eval('#mk-scroller', (s) => { s.scrollTop = 0; }); await sleep(400); // find starts from the page on screen
  await p.keyboard.press(MOD + '+f'); await p.fill('#find-input', 'needle'); await sleep(700);
  const hit = () => p.evaluate(() => [...(CSS.highlights.get('mk-find-current') || [])].map((r) => `${r.toString()}@${r.startContainer.parentElement.closest('.pdf-page').dataset.n}`).join());
  check('pdf: find counts the matches in every page, and marks the first', (await text('#find-count')) === '1 / 3' && (await hit()).startsWith('needle@'), `${await text('#find-count')} ${await hit()}`);
  await p.click('#find-next'); await sleep(700); await p.click('#find-next'); await sleep(900);
  check('pdf: the next match is drawn and marked on its page', (await text('#find-count')) === '3 / 3' && (await hit()) === 'needle@2', `${await text('#find-count')} ${await hit()}`);
  await p.click('#find-close');

  const w0 = await p.$eval('.pdf-page', (x) => parseFloat(x.style.width));
  await p.click('[data-tog="pdfFit"]'); await sleep(500);
  check('pdf: "Fit the width" off shows actual size', (await text('#btn-zoom-reset')) === '100%' && Math.abs((await p.$eval('.pdf-page', (x) => parseFloat(x.style.width))) - 816) < 1, await text('#btn-zoom-reset'));
  await p.click('#btn-zoom-in'); await sleep(600);
  const z = await p.evaluate(() => ({ t: document.getElementById('btn-zoom-reset').textContent, w: parseFloat(document.querySelector('.pdf-page').style.width), font: document.querySelector('.markdown-body').style.fontSize }));
  check('pdf: zoom in makes the pages larger, and redraws them', z.t === '110%' && Math.abs(z.w - 897.6) < 1, JSON.stringify(z));
  await p.click('[data-tog="pdfFit"]'); await sleep(500);
  check('pdf: "Fit the width" again', Math.abs((await p.$eval('.pdf-page', (x) => parseFloat(x.style.width))) - w0) < 1);
  await p.click('[data-tog="pdfDark"]'); await sleep(200);
  check('pdf: dark pages, remembered', await p.evaluate(() => document.querySelector('.pdf').classList.contains('dark') && getComputedStyle(document.querySelector('.pdf-page canvas')).filter.includes('invert') && Object.entries(localStorage).some(([k, v]) => /view\.pdfDark$/.test(k) && /1/.test(v))));
  await p.click('[data-tog="pdfDark"]');

  await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await p.click('#btn-print'); await p.waitForFunction(() => window.__printed === 1, null, { timeout: 15000 }).catch(() => {});
  check('pdf: Print draws every page first', await p.evaluate(() => window.__printed === 1 && [...document.querySelectorAll('.pdf-page')].every((x) => x.querySelector('canvas'))));
  await p.emulateMedia({ media: 'print' });
  const pr = await p.evaluate(() => { const pg = document.querySelector('.pdf-page'), r = pg.getBoundingClientRect(); return { ratio: r.height / r.width, bar: getComputedStyle(document.getElementById('mk-bar')).display, brk: getComputedStyle(pg).breakAfter }; });
  check('pdf: on paper a page keeps its shape, one per sheet', Math.abs(pr.ratio - 792 / 612) < 0.01 && pr.bar === 'none' && pr.brk === 'page', JSON.stringify(pr));
  await p.emulateMedia({ media: 'screen' });

  await open('/tests/_fb_tmp/scan');
  check('pdf: a PDF with no extension is known by its contents', (await text('#st-type')) === 'PDF' && (await p.$$eval('.pdf-page', (x) => x.length)) === 3);

  const note = () => p.$eval('#tool-note', (e) => e.textContent);
  check('pdf: a PDF shown in full has no warning', !/missing|can’t be read|No text/.test(await note()), await note());
  check('pdf: no character map is loaded for a PDF that needs none', !(await loaded(/pdfjs\/cmaps\//)));
  await open(F + 'cjk.pdf'); await p.waitForFunction(() => /words/.test(document.getElementById('mk-status').innerText), null, { timeout: 15000 }); await sleep(500);
  const jp = await p.evaluate(() => document.querySelector('.textLayer')?.textContent || '');
  check('pdf: Japanese in a font the file doesn\'t carry reads through its character map, with no warning', jp.includes('日本語の文') && (await loaded(/pdfjs\/cmaps\/UniJIS-UCS2-H\.bcmap/)) && !/missing/.test(await note()), `${jp} | ${await note()}`);
  await p.keyboard.press(MOD + '+f'); await p.fill('#find-input', '日本語'); await sleep(400);
  check('pdf: Japanese text can be found', (await text('#find-count')).endsWith('/ 1'), await text('#find-count'));
  await p.keyboard.press('Escape');
  await p.route('**/pdfjs/cmaps/**', (r) => r.abort());
  await openDoc('/samples/other.md'); await open(F + 'cjk.pdf'); await p.waitForFunction(() => /words/.test(document.getElementById('mk-status').innerText), null, { timeout: 15000 }); await sleep(500);
  check('pdf: when a character map can\'t be loaded, Chinese, Japanese or Korean text is said to be missing', /^Chinese, Japanese or Korean text may be missing/.test(await note()), await note());
  await p.unroute('**/pdfjs/cmaps/**');
  await open(F + 'scan.pdf'); await p.waitForFunction(() => /words/.test(document.getElementById('mk-status').innerText), null, { timeout: 15000 }); await sleep(500);
  check('pdf: a PDF with no text says so (a scan)', /^No text in this PDF/.test(await note()), await note());
  await open(F + 'glyphs.pdf'); await p.waitForFunction(() => /words/.test(document.getElementById('mk-status').innerText), null, { timeout: 15000 }); await sleep(500);
  check('pdf: text that can’t be read as letters is warned about', /^Some text can’t be read as letters/.test(await note()), await note());

  await open(F + 'long.pdf');
  for (let i = 1; i <= 10; i++) { await p.$eval('#mk-scroller', (s, k) => { s.scrollTop = (s.scrollHeight * k) / 10; }, i); await sleep(200); }
  await sleep(1000);
  const lng = await p.evaluate(() => ({ drawn: document.querySelectorAll('.pdf-page canvas').length, last: !!document.querySelectorAll('.pdf-page')[119].querySelector('canvas') }));
  check('pdf: a long PDF keeps only some pages drawn (12), and draws the one in view', lng.drawn <= 12 && lng.last && /^Page 120 of 120/.test(await status()), `${JSON.stringify(lng)} ${await status()}`);
  for (let i = 0; i < 14; i++) { await p.click('#btn-zoom-in'); await sleep(120); }
  await sleep(800);
  for (let i = 0; i < 12; i++) { await p.$eval('#mk-scroller', (s) => { s.scrollTop -= s.clientHeight * 1.5; }); await sleep(250); }
  await sleep(1500);
  const big = await p.evaluate(() => ({ zoom: document.getElementById('btn-zoom-reset').textContent, px: [...document.querySelectorAll('.pdf-page canvas')].reduce((t, c) => t + c.width * c.height, 0), n: document.querySelectorAll('.pdf-page canvas').length }));
  check('pdf: zoomed far in, the drawn pages stay within 64 million pixels in all', parseInt(big.zoom) >= 300 && big.px <= 64e6 && big.n >= 1, JSON.stringify(big));
  await p.keyboard.press(MOD + '+0'); await sleep(500);
  await p.evaluate(() => { window.__printed = 0; window.print = () => { window.__printed++; }; });
  await p.click('#btn-print'); await sleep(500);
  check('pdf: a PDF over 50 pages is not half-printed: Markly says to print it from a PDF reader', await p.evaluate(() => window.__printed === 0 && /up to 50 pages/.test(document.getElementById('mk-toast').textContent)));

  await open(F + 'locked.pdf', '.pdf-pass input');
  check('pdf: a protected PDF asks for its password', /protected with a password/.test(await text('.pdf-pass')) && await p.evaluate(() => document.activeElement?.type === 'password'));
  await p.fill('.pdf-pass input', 'wrong'); await p.press('.pdf-pass input', 'Enter'); await p.waitForSelector('.pdf-pass-note.wrong', { timeout: 10000 }).catch(() => {});
  check('pdf: a wrong password is said to be wrong', /isn’t right/.test(await text('.pdf-pass')));
  await p.fill('.pdf-pass input', 'markly'); await p.press('.pdf-pass input', 'Enter'); await p.waitForSelector('.pdf-page canvas', { timeout: 10000 }).catch(() => {});
  await sleep(500);
  check('pdf: the right password opens it', (await p.$$eval('.pdf-page canvas', (x) => x.length)) === 1 && /Secret page/.test(await p.$eval('.textLayer', (t) => t.textContent)));

  await open(F + 'damaged.pdf', '.vw-binary');
  check('pdf: a damaged PDF gets a clear message', /This PDF is damaged/.test(await text('.vw-binary')), await text('.vw-binary'));
}

// built-ins Safari 15.4 lacks (src/compat.js fills them in), in a second tab
{
  const md = path.join(ROOT, 'tests/files/old-safari.md');
  fs.writeFileSync(md, '# Old Safari\n\n```mermaid\nflowchart LR\n  A[Start] --> B[Docs]\n  click B "https://example.com/docs" "Docs"\n```\n');
  const q = await ctx.newPage();
  await q.addInitScript(() => { delete Object.groupBy; delete URL.canParse; });
  await q.goto(base + '?file=/tests/files/old-safari.md', { waitUntil: 'load' });
  await q.waitForSelector('body[data-ready="1"]');
  const r = await q.evaluate(() => ({ ok: typeof URL.canParse === 'function' && !!document.querySelector('.mermaid-block svg'), text: document.querySelector('.mermaid-block')?.textContent.slice(0, 80) }));
  check('mermaid diagram with a link works without URL.canParse and Object.groupBy (Safari before 17)', r.ok, r.ok ? '' : r.text);
  await q.close(); fs.rmSync(md);
}

// the engine of macOS 13 (tools/old-webkit.mjs): a newer Safari doesn't change what the app runs in
{
  const old = await b.newContext({ viewport: { width: 1200, height: 800 } });
  await oldWebkit(old);
  const q = await old.newPage();
  for (const [name, want] of [['document.pdf', /Quarterly report/], ['cjk.pdf', /日本語の文/]]) {
    await q.goto(`${base}?file=/tests/files/${name}`, { waitUntil: 'load' });
    await q.waitForFunction(() => document.querySelector('.textLayer')?.textContent || document.querySelector('.vw-binary'), null, { timeout: 15000 }).catch(() => {});
    const r = await q.evaluate(() => ({ text: document.querySelector('.textLayer')?.textContent || '', drawn: !!document.querySelector('.pdf-page canvas'), card: document.querySelector('.card-say')?.textContent || '' }));
    check(`older macOS engine: ${name} opens`, r.drawn && want.test(r.text), JSON.stringify(r));
  }
  await old.close();
}

// a second window of the same origin: theme and zoom follow, and nothing is written back
{
  const q = await ctx.newPage();
  await q.goto(base + '?file=/samples/showcase.md', { waitUntil: 'load' });
  await q.waitForSelector('body[data-ready="1"]');
  await q.evaluate(() => { localStorage.setItem('markly.theme', 'dark'); localStorage.setItem('markly.zoom', '1.25'); });
  const ok = await p.waitForFunction(() => document.documentElement.dataset.theme === 'dark' && document.getElementById('btn-zoom-reset').textContent === '125%', null, { timeout: 3000 }).then(() => true, () => false);
  check('theme and zoom changed in another window follow here', ok);
  await q.evaluate(() => { localStorage.setItem('markly.theme', 'light'); localStorage.removeItem('markly.zoom'); });
  const back = await p.waitForFunction(() => document.documentElement.dataset.theme === 'light' && document.getElementById('btn-zoom-reset').textContent === '100%', null, { timeout: 3000 }).then(() => true, () => false);
  check('a removed zoom goes back to 100% here', back);
  await q.close();
  await p.evaluate(() => { localStorage.removeItem('markly.theme'); localStorage.removeItem('markly.zoom'); });
}

// sanitizer
await openDoc('/tests/xss-test.md');
await new Promise((r) => setTimeout(r, 500));
check('scripts stripped', await p.evaluate(() => !document.querySelector('#mk-content script') && !document.querySelector('#mk-content [onerror]') && !window.__pwned));

const count = (kind) => results.filter((r) => r.startsWith(kind)).length;
console.log(`\n${BROWSER}: ${count('PASS')} passed, ${count('FAIL')} failed, ${count('SKIP')} skipped`);
if (errs.length) console.log('PAGE ERRORS:', errs);
if (count('FAIL')) process.exitCode = 1;
await b.close(); s.close();
