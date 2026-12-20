import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { guardZip, inspectZip, ZipError } from '../../src/zipguard.js';
import { OfficeError } from '../../src/office.js';

// The converter needs DOMParser, which Node lacks: mammoth's XML parser stands in. The page itself is checked in tools/interact.mjs.
const xml = createRequire(import.meta.url)('@xmldom/xmldom');
const fail = (m) => { throw new Error(m); };
globalThis.DOMParser = class { parseFromString(s, t) { return new xml.DOMParser({ errorHandler: { warning() {}, error: fail, fatalError: fail } }).parseFromString(s, t); } };
globalThis.btoa ??= (s) => Buffer.from(s, 'binary').toString('base64');
const { convert } = await import('../../src/epub.js');

const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const html = async (name) => (await convert(read(name))).html;
const code = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof ZipError, String(e)); return e.code; } return null; };
const chapters = (h) => h.split('<section class="epub-ch"').slice(1);

test('the samples pass the zip guard, or are refused for the right reason', async () => {
  for (const f of ['book.epub', 'hebrew.epub', 'drm.epub', 'obfuscated-font.epub']) assert.ok(guardZip(read(f)).length >= 4, f);
  assert.throws(() => inspectZip(read('damaged.epub')), (e) => e.code === 'damaged');
  assert.equal(await code(convert(read('damaged.epub'))), 'damaged');
});

test('title and author first, then the chapters in the order of the spine, not of the manifest', async () => {
  const h = await html('book.epub');
  assert.match(h, /^<h1>The Sample Book<\/h1><p class="epub-author">Ada Writer<\/p><section class="epub-ch" id="ep0">/);
  const c = chapters(h);
  assert.equal(c.length, 3);
  assert.match(c[1], /<h1>.*Chapter one<\/h1>/); assert.match(c[2], /<h1>Chapter two<\/h1><h2>.*A deeper heading<\/h2>/);
});

test('headings, lists, tables and quotes are kept; styles, scripts, frames and handlers are not', async () => {
  const h = await html('book.epub');
  assert.match(h, /<ul><li>One<\/li><li>Two<ol start="3"><li>Three<\/li><\/ol><\/li><\/ul>/);
  assert.match(h, /<table><tr><th colspan="2">Head<\/th><\/tr><tr><td>a<\/td><td>b<\/td><\/tr><\/table><blockquote><p>A quotation\.<\/p><\/blockquote>/);
  assert.match(h, /It begins <b>boldly<\/b> and <i>softly<\/i>\./);
  assert.doesNotMatch(h, /<script|<style|<link|<iframe|onclick|SCRIPT RAN|display: none|color: red|tracker/);
  assert.match(h, /Click handlers are dropped\./);
  assert.match(h, /The end of chapter one, &amp; a script-looking &lt;b&gt;text&lt;\/b&gt;\./);
});

test('pictures come from the zip, with percent-encoded paths; outside ones are never loaded', async () => {
  const h = await html('book.epub');
  assert.equal((h.match(/<img /g) || []).length, 2); // the cover (an image in an svg) and the picture of chapter one
  assert.match(h, /<img alt="A teal banner" src="data:image\/png;base64,iVBOR/);
  assert.equal((h.match(/\[image not shown\]/g) || []).length, 2); // a web address, and a file that is not in the book
});

test('links between chapters and to anchors become in-page anchors; dead ones lose their link; ids nobody links to are dropped', async () => {
  const h = await html('book.epub');
  assert.match(h, /<a href="#ep2">the next chapter<\/a>, to <a href="#ep2-deep">a place in it<\/a>, to <a href="#ep1-end">the end of this one<\/a>, to <a>a missing place<\/a>, to a missing chapter, to <a href="https:\/\/example\.com\/a">the web<\/a>, and to nowhere safe\./);
  assert.match(h, /<a href="#ep1-ch1">Back to the title<\/a> <a href="#ep1-spot">and the empty anchor<\/a>/);
  for (const id of ['ep1-ch1', 'ep1-spot', 'ep1-end', 'ep2-deep']) assert.ok(h.includes(`<span id="${id}"></span>`), id);
  assert.doesNotMatch(h, /lonely/);
  assert.match(h, /<h1><span id="ep1-ch1"><\/span>Chapter one<\/h1>/); // inside the heading, as finish() gives headings ids of its own
  assert.doesNotMatch(h, /javascript:/);
});

test('a font that is only hidden is not DRM; encrypted chapters are refused with a clear message', async () => {
  assert.ok((await html('obfuscated-font.epub')).includes('Chapter one'));
  await assert.rejects(convert(read('drm.epub')), (e) => e instanceof OfficeError && e.title === `Can't show this book` && /DRM.*can\u2019t open it/.test(e.message));
});

test('a Hebrew book: text, links and a chapter that is HTML, not XML', async () => {
  const h = await html('hebrew.epub');
  assert.match(h, /^<h1>ספר לדוגמה<\/h1><p class="epub-author">עדה כותבת<\/p>/);
  assert.match(h, /<a href="#ep1">קישור לפרק השני<\/a> ומספר 2026/);
  assert.match(h, /<h1>פרק שני<\/h1><p>טקסט\u00a0עם\u00a0רווחים<br>ושורה חדשה\.<\/p><p>An English paragraph\.<\/p>/);
});

test('a chapter that is missing gives a short line; the others still show', async () => {
  const files = unzipSync(read('book.epub'));
  delete files['OEBPS/text/chapter1.xhtml'];
  const h = (await convert(zipSync(files))).html;
  assert.match(chapters(h)[1], /<p class="vw-missing">This chapter could not be read\.<\/p>/);
  assert.match(chapters(h)[2], /Chapter two/);
});

test('a file that is not a book is refused as not valid; a book without chapters says so', async () => {
  assert.equal(await code(convert(zipSync({ 'hello.txt': strToU8('hi') }))), 'notzip');
  const files = unzipSync(read('book.epub'));
  files['OEBPS/content.opf'] = strToU8(strFromU8(files['OEBPS/content.opf']).replace(/<itemref[^>]*>/g, ''));
  assert.match((await convert(zipSync(files))).html, /No chapters|no chapters/);
});

test('a novel: 5 MB of text and 1000 pictures opens fast, with pictures up to a total and the rest named in the note', async () => {
  const files = unzipSync(read('book.epub'));
  const items = [], spine = [], pic = files['OEBPS/images/pic 1.png'];
  const para = '<p>' + 'The quick brown fox jumps over the lazy dog. '.repeat(18) + '</p>';
  for (let i = 0; i < 100; i++) {
    const imgs = Array.from({ length: 10 }, (_, k) => `<img src="../images/p${i}-${k}.png" alt=""/>`).join('');
    files[`OEBPS/text/n${i}.xhtml`] = strToU8(`<html xmlns="http://www.w3.org/1999/xhtml"><body><h1>Part ${i}</h1>${para.repeat(60)}<p>${imgs}</p></body></html>`);
    for (let k = 0; k < 10; k++) { const big = new Uint8Array(k === 0 ? 1.2 * 1024 * 1024 : 2000); big.set(pic); files[`OEBPS/images/p${i}-${k}.png`] = big; }
    items.push(`<item id="n${i}" href="text/n${i}.xhtml" media-type="application/xhtml+xml"/>`); spine.push(`<itemref idref="n${i}"/>`);
  }
  files['OEBPS/content.opf'] = strToU8(strFromU8(files['OEBPS/content.opf']).replace('</manifest>', items.join('') + '</manifest>').replace(/<itemref[^>]*>/g, '').replace('</spine>', spine.join('') + '</spine>'));
  const zip = zipSync(files, { level: 1 });
  const text = 100 * 60 * para.length;
  assert.ok(text > 4.5e6, `${text} bytes of text`);
  const t0 = Date.now();
  const r = await convert(zip);
  const ms = Date.now() - t0;
  const shown = (r.html.match(/<img /g) || []).length, omitted = (r.html.match(/\[image omitted\]/g) || []).length;
  assert.equal(shown + omitted, 1000);
  assert.ok(omitted > 0 && r.html.length < 22e6, `${shown} shown, ${omitted} omitted, ${r.html.length} bytes`);
  assert.match(r.note, new RegExp(`${omitted} pictures not shown`));
  assert.ok(ms < 8000, `${ms} ms`);
});
