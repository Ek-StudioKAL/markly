// Bundles the frontend into dist-web/ (consumed by Tauri as frontendDist).
import * as esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const out = 'dist-web';
const watch = process.argv.includes('--watch');
fs.rmSync(out, { recursive: true, force: true });

fs.mkdirSync(`${out}/katex/fonts`, { recursive: true });


// --- KaTeX: keep woff2 only ---
const kdir = 'node_modules/katex/dist';
let kcss = fs.readFileSync(`${kdir}/katex.min.css`, 'utf8');
kcss = kcss.replace(/,\s*url\([^)]*\.woff\)\s*format\("woff"\)/g, '').replace(/,\s*url\([^)]*\.ttf\)\s*format\("truetype"\)/g, '');
fs.writeFileSync(`${out}/katex/katex.css`, kcss);
for (const f of fs.readdirSync(`${kdir}/fonts`)) if (f.endsWith('.woff2')) fs.copyFileSync(`${kdir}/fonts/${f}`, `${out}/katex/fonts/${f}`);

// --- pdf.js (PDF documents, loaded on first use): its worker, the fonts PDFs name without carrying them, and the
// image decoders that need no WebAssembly (so the security policy stays without 'wasm-unsafe-eval') ---
const pdf = 'node_modules/pdfjs-dist';
fs.mkdirSync(`${out}/pdfjs/standard_fonts`, { recursive: true }); fs.mkdirSync(`${out}/pdfjs/wasm`, { recursive: true }); fs.mkdirSync(`${out}/pdfjs/cmaps`, { recursive: true });
fs.copyFileSync(`${pdf}/LICENSE`, `${out}/pdfjs/LICENSE`);
for (const f of fs.readdirSync(`${pdf}/standard_fonts`)) fs.copyFileSync(`${pdf}/standard_fonts/${f}`, `${out}/pdfjs/standard_fonts/${f}`);
// Adobe's character maps for Chinese, Japanese and Korean text (1.6 MB), fetched only by a PDF that names one
for (const f of fs.readdirSync(`${pdf}/cmaps`)) if (/\.bcmap$|^LICENSE$/.test(f)) fs.copyFileSync(`${pdf}/cmaps/${f}`, `${out}/pdfjs/cmaps/${f}`);
for (const f of fs.readdirSync(`${pdf}/wasm`)) if (/_nowasm_fallback\.js$|^LICENSE_(JBIG2|OPENJPEG|PDFJS_JBIG2|PDFJS_OPENJPEG)$/.test(f)) fs.copyFileSync(`${pdf}/wasm/${f}`, `${out}/pdfjs/wasm/${f}`);

// --- Static files ---
fs.copyFileSync('src/index.html', `${out}/index.html`);
fs.copyFileSync('src/theme-init.js', `${out}/theme-init.js`);

// Lazy highlight.js language table (aliases/sub-languages resolved like the eager build).
execFileSync(process.execPath, ['tools/gen-hljs.cjs'], { stdio: 'inherit' });

const opts = {
  entryPoints: { app: 'src/app.js', style: 'src/style.css', files: 'src/files.css', history: 'src/history.css', viewer: 'src/viewer.css', graph: 'src/graph.css', marks: 'src/marks.css' },
  bundle: true,
  format: 'esm',
  splitting: true,          // mermaid becomes a lazily loaded chunk
  minify: true,
  // WebView2 on Windows; WKWebView on macOS 10.15+ needs Safari 15.4 (WebKitGTK on Linux is newer).
  // esbuild lowers newer syntax, such as class static blocks, and adds -webkit- prefixes for it.
  target: ['chrome105', 'safari15.4'],
  outdir: out,
  chunkNames: 'chunks/[name]-[hash]',
  assetNames: 'assets/[name]-[hash]',
  legalComments: 'none',
  loader: { '.woff2': 'file', '.svg': 'dataurl' },
  logLevel: 'info',
  metafile: true,
};
// Preload the body text font (Inter latin, upright) so the first layout already uses it instead of
// laying the page out with a fallback font and again when Inter arrives.
function injectPreload(meta) {
  const font = Object.keys(meta.outputs).find((f) => /assets\/inter-latin-wght-normal-[^/]+\.woff2$/.test(f));
  if (!font) throw new Error('Inter font asset not found');
  const href = path.relative(out, font).split(path.sep).join('/');
  const cur = fs.readFileSync(`${out}/index.html`, 'utf8');
  if (cur.includes('rel="preload"')) return;
  const html = cur
    .replace('<link rel="stylesheet" href="style.css">', `<link rel="preload" href="${href}" as="font" type="font/woff2" crossorigin>\n  <link rel="stylesheet" href="style.css">`);
  fs.writeFileSync(`${out}/index.html`, html);
}
// pdf.js's worker is one file of its own, built for the same engines as the app
const worker = { entryPoints: { 'pdfjs/pdf.worker.min': 'src/pdfworker.js' }, bundle: true, format: 'esm', minify: true, target: opts.target, outdir: out, legalComments: 'none', logLevel: 'info' };
await esbuild.build(worker);
if (watch) {
  const ctx = await esbuild.context({ ...opts, plugins: [{ name: 'preload', setup(b) { b.onEnd((r) => r.metafile && injectPreload(r.metafile)); } }] });
  await ctx.watch();
} else {
  const r = await esbuild.build(opts);
  injectPreload(r.metafile);
}
