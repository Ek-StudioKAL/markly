import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { build, convert, tidy, textBlock } from '../../src/notebook.js';
import { ZipError } from '../../src/zipguard.js';

// Samples built by tools/make-notebook-mail-samples.mjs. The Markdown renderer and the sanitizer need a browser
// (tools/interact.mjs checks them); here they are stubs, and what is tested is the notebook's own part.
const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const ctx = {
  renderMarkdown: async (src) => ({ html: `<md>${esc(src)}</md>`.replace(/\$([^$]+)\$/g, '<span data-tex="0">$1</span>'), sources: [src.match(/\$([^$]+)\$/)?.[1]].filter(Boolean) }),
  highlightCode: async (code, lang) => `[${lang}]${esc(code)}`,
};
const nb = (name) => convert(read(name), ctx);

test('ANSI colour codes go, a progress bar keeps its last state, lines are joined', () => {
  assert.equal(tidy('\u001b[0;31mred\u001b[0m and \u001b[1;38;5;241mgrey\u001b[39m'), 'red and grey');
  assert.equal(tidy('10%\r50%\r100%\nnext'), '100%\nnext');
  assert.equal(tidy('a\r\nb\r\n'), 'a\nb\n');
  assert.equal(tidy(['one\n', 'two']), 'one\ntwo');
  assert.equal(tidy('\u001b]0;title\u0007text'), 'text');
});

test('long outputs are cut with a count of what is hidden', () => {
  const lines = textBlock(Array.from({ length: 1200 }, (_, i) => `line ${i}`).join('\n'));
  assert.match(lines, /line 399<\/pre>/);
  assert.doesNotMatch(lines, /line 400/);
  assert.match(lines, /800 more lines hidden\. Source shows the whole file\./);
  assert.match(textBlock('x'.repeat(100000)), /40,000 more characters hidden/);
  assert.doesNotMatch(textBlock('short'), /hidden/);
});

test('the sample notebook: cells, numbers, language, outputs', async () => {
  const { html, extra } = await nb('analysis.ipynb');
  assert.match(html, /<md># Sales analysis/);
  assert.match(html, /<span class="code-lang">In \[1\]<\/span>/);
  assert.match(html, /\[python\]import pandas as pd/);
  assert.match(html, /<span class="nb-label">Out \[1\]<\/span>/);
  assert.deepEqual(extra.sources, ['E = mc^2']); // the stub finds one formula in the first cell
  assert.equal(html.match(/\bnb-cell\b/g).length >= 8, true);
  // the two streams of one kind are one output; colours and the progress bar are gone
  assert.match(html, /loading\ngreen text and bold red\nprogress 100%\nmore output<\/pre>/);
  assert.equal((html.match(/nb-out/g) || []).length >= 8, true);
  // the empty last cell is left out; the raw cell is kept
  assert.doesNotMatch(html, /In \[ \]/);
  assert.match(html, /A raw cell, shown as it is\./);
});

test('the richest safe output: HTML table, then pictures, then text; scripts and widgets never run', async () => {
  const { html } = await nb('analysis.ipynb');
  assert.match(html, /<div class="nb-html"><div>\s*<style scoped>[\s\S]*<table border="1" class="dataframe">/); // the sanitizer drops the style; here it is untouched
  assert.doesNotMatch(html, /  region  sales/); // its plain text is not shown next to it
  assert.match(html, /<img class="nb-img" alt="Output picture" src="data:image\/png;base64,iVBOR/);
  assert.match(html, /src="data:image\/svg\+xml;base64,PHN2Zy/);
  assert.match(html, /src="data:image\/jpeg;base64,\/9j\//);
  assert.doesNotMatch(html, /Figure size 640x480|svg figure/); // the picture is shown, not its description
  // JavaScript, a widget and an HTML output with a script show their plain text
  assert.match(html, /&lt;IPython\.core\.display\.Javascript object&gt;/);
  assert.match(html, /IntSlider\(value=3\)/);
  assert.match(html, /Figure\(\.\.\.\) from a library that needs scripts/);
  assert.doesNotMatch(html, /window\.__pwned = 1<\/script>|<div id="plot">/);
  assert.match(html, /Output not shown \(application\/x-unknown\)/);
});

test('an error shows its traceback without colours', async () => {
  const { html } = await nb('analysis.ipynb');
  assert.match(html, /<pre class="nb-text nb-err">-{20,}\nZeroDivisionError +Traceback \(most recent call last\)\nCell In\[4\], line 1\n----&gt; 1 1\/0\n\nZeroDivisionError: division by zero<\/pre>/);
});

test('a very long output is cut', async () => {
  const { html } = await nb('analysis.ipynb');
  assert.match(html, /line 399<\/pre><div class="nb-cut">800 more lines hidden/);
});

test('attachments in Markdown cells become pictures', async () => {
  const seen = [];
  await convert(read('analysis.ipynb'), { ...ctx, renderMarkdown: async (src) => { seen.push(src); return { html: '', sources: [] }; } });
  assert.match(seen[0], /!\[logo\]\(data:image\/png;base64,iVBOR[A-Za-z0-9+/=]+\)/);
  assert.doesNotMatch(seen[0], /attachment:/);
});

test('math numbers run on across the cells', async () => {
  const cells = ['a $x$', 'b $y$', 'c'].map((s) => ({ cell_type: 'markdown', source: s }));
  const { html, extra } = await build({ cells }, { ...ctx, renderMarkdown: async (src) => ({ html: src.replace(/\$(.)\$/g, '<span data-tex="0">$1</span>'), sources: src.includes('$') ? [src] : [] }) });
  assert.deepEqual(extra.sources, ['a $x$', 'b $y$']);
  assert.deepEqual([...html.matchAll(/data-tex="(\d+)"/g)].map((m) => m[1]), ['0', '1']);
});

test('nbformat 3: worksheets, headings, pyout, pyerr, stream', async () => {
  const { html } = await nb('old.ipynb');
  assert.match(html, /<md>## Old notebook<\/md>/);
  assert.match(html, /In \[1\]/);
  assert.match(html, /\[python\]x = 6 \* 7\nx/);
  assert.match(html, /<span class="nb-label">Out \[1\]<\/span><div class="nb-html"><b>forty-two<\/b>/); // html first, as for version 4
  assert.match(html, /from stdout/);
  assert.match(html, /NameError: nope/);
});

test('Hebrew notebook: Markdown and code stay as written (directions are set by office.js)', async () => {
  const { html } = await nb('hebrew.ipynb');
  assert.match(html, /דוח מכירות/);
  assert.match(html, /\[python\]# הערה בעברית\nprint\(&quot;שלום&quot;\)|\[python\]# הערה בעברית\nprint\("שלום"\)/);
  assert.match(html, /שלום עולם/);
});

test('a file that is not a notebook is refused', async () => {
  for (const f of ['damaged.ipynb', 'data.json', 'blob.bin', 'word.rtf']) await assert.rejects(nb(f), (e) => e instanceof ZipError && e.code === 'notzip', f);
  await assert.rejects(convert(new TextEncoder().encode('[1, 2]'), ctx), ZipError);
  await assert.rejects(convert(new TextEncoder().encode('{"cells": 3}'), ctx), ZipError);
  assert.equal((await convert(new TextEncoder().encode('{"cells": []}'), ctx)).html, '');
});

test('nothing in a hostile notebook is made into markup by this module', async () => {
  const { html } = await nb('hostile.ipynb');
  // the cells' own HTML is passed on for the sanitizer (browser checks); a picture's address is never a script
  assert.doesNotMatch(html, /src="javascript:/);
  assert.match(html, /<div class="nb-html">/);
});
