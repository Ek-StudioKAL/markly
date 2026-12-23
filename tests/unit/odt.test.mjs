import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { guardZip, inspectZip, ZipError } from '../../src/zipguard.js';

// The converter needs DOMParser, which Node lacks: mammoth's XML parser stands in. The page itself is checked in tools/interact.mjs.
const xml = createRequire(import.meta.url)('@xmldom/xmldom');
const fail = (m) => { throw new Error(m); };
globalThis.DOMParser = class { parseFromString(s, t) { return new xml.DOMParser({ errorHandler: { warning() {}, error: fail, fatalError: fail } }).parseFromString(s, t); } };
globalThis.btoa ??= (s) => Buffer.from(s, 'binary').toString('base64');
const { convert } = await import('../../src/odt.js');

const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const html = async (name) => (await convert(read(name))).html;
const code = async (p) => { try { await p; } catch (e) { assert.ok(e instanceof ZipError, String(e)); return e.code; } return null; };

test('the samples pass the zip guard, or are refused for the right reason', async () => {
  for (const f of ['sample.odt', 'template.ott', 'hebrew.odt', 'password.odt']) assert.ok(guardZip(read(f)).length >= 3, f);
  assert.equal(await code(Promise.resolve().then(() => inspectZip(read('damaged.odt')))), 'damaged');
  assert.equal(await code(convert(read('damaged.odt'))), 'damaged');
  assert.equal(await code(convert(read('password.odt'))), 'encrypted');
});

test('headings, bold, italic, underline, strike, super- and subscript come through named and automatic styles', async () => {
  const h = await html('sample.odt');
  assert.match(h, /^<h1><span id="odt-bm-intro"><\/span>Quarterly report<\/h1>/); // the heading style's own bold is not repeated
  assert.match(h, /<strong><u>bold and underlined through a parent<\/u><\/strong>/);
  assert.match(h, /<em>italic through a parent<\/em>, <s>struck<\/s>, x<sup>2<\/sup> and H<sub>2<\/sub>O, plain again\./);
  assert.match(h, /<p><strong>The whole paragraph is bold from its style\.<\/strong><\/p>/);
  assert.match(h, /<p>Not bold: overridden\. Visible\.<\/p>/); // a child style may switch the parent's bold off; hidden text is gone
  assert.match(h, /<blockquote><p><em>A quotation is set apart\.<\/em><\/p><\/blockquote>/);
  assert.match(h, /<h2><span id="odt-hd-1"><\/span>Lists<\/h2>/);
});

test('spaces, tabs and line breaks; page breaks are ignored', async () => {
  const h = await html('sample.odt');
  assert.match(h, /Spaces: \u00a0\u00a0after three, a\u2003tab, a break<br>and a new line\./);
  assert.match(h, /<p>A paragraph that starts a new page, which is ignored\.<\/p>/);
});

test('lists nest, are bulleted or numbered by their style, and keep their start and continued numbers', async () => {
  const h = await html('sample.odt');
  assert.match(h, /<ul><li>First point<ul><li>Nested point<ul><li>Third level<\/li><\/ul><\/li><\/ul><\/li><li>Second point<\/li><\/ul>/);
  assert.match(h, /<ol><li>Step one<ol type="a"><li>Sub step a<\/li><li>Sub step b<\/li><\/ol><\/li><li>Step two<\/li><\/ol>/);
  assert.match(h, /<ol start="5"><li>Starts at five<\/li><li>Then six<\/li><\/ol><ol start="7"><li>Continues at seven<\/li><\/ol>/);
  assert.match(h, /<ol><li>A list whose style comes from its paragraph<\/li><\/ol>/);
});

test('a table keeps its header, merged cells and width; a run of empty cells is cut to the columns', async () => {
  const h = await html('sample.odt');
  assert.match(h, /<tr><th>Phase<\/th><th>Owner<\/th><th>Date<\/th><\/tr>/);
  assert.match(h, /<td rowspan="2">Design<\/td><td>Dana<\/td><td>March<\/td><\/tr><tr><td>Eli<\/td><td>April<\/td><\/tr>/);
  assert.match(h, /<td colspan="3">Launch across all regions<\/td><\/tr>/);
  assert.match(h, /<td>Only one<\/td><td><\/td><td><\/td><\/tr><\/table>/);
});

test('links: web and mail stay, anchors that exist are kept, the rest are plain text', async () => {
  const h = await html('sample.odt');
  assert.match(h, /<a href="https:\/\/example\.com\/plan">the plan<\/a>, <a href="mailto:team@example\.com">write to us<\/a>, a hostile link, a local file, <a href="#odt-bm-intro">back to the start<\/a>, <a href="#odt-hd-1">the lists<\/a> and a dead one\./);
  assert.doesNotMatch(h, /javascript:|file:|Nowhere/);
});

test('footnotes and endnotes are numbered, listed at the end and link back', async () => {
  const h = await html('sample.odt');
  assert.match(h, /A footnote<sup><a href="#odt-fn-1" id="odt-fn-1-ref">1<\/a><\/sup> and an endnote<sup><a href="#odt-en-1" id="odt-en-1-ref">i<\/a><\/sup>\./);
  assert.match(h, /<hr><ol class="vw-notes"><li id="odt-fn-1">The footnote text\. <a href="#odt-fn-1-ref">.<\/a><\/li><\/ol><ol type="i" class="vw-notes"><li id="odt-en-1">The endnote text\./);
});

test('pictures are data URLs with their alternative text; metafiles and linked pictures are named, never read', async () => {
  const h = await html('sample.odt');
  assert.match(h, /<img alt="A teal banner" src="data:image\/png;base64,iVBOR/);
  assert.equal((h.match(/<img /g) || []).length, 1);
  assert.equal((h.match(/\[image not shown\]/g) || []).length, 2);
  assert.match(h, /Text before the box\.<\/p><p>Text inside a text box\./);
});

test('what is not the text of the document is left out: deletions, comments, headers and footers', async () => {
  const h = await html('sample.odt');
  assert.doesNotMatch(h, /DELETED|COMMENT TEXT|SECRET|HIDDEN TEXT|<script|Someone|Reviewer/);
  assert.match(h, /Markup is text: &lt;script&gt;alert\(1\)&lt;\/script&gt; and a comment follows\.<\/p>/);
});

test('.ott opens as a document; a flat .fodt too, with its picture inside it', async () => {
  assert.equal(await html('template.ott'), await html('sample.odt'));
  const h = await html('flat.fodt');
  assert.match(h, /^<p>A flat file\.<\/p><p><img alt="" src="data:image\/png;base64,iVBOR[^>]*><\/p><h1>Flat heading<\/h1>$/);
});

test('a Hebrew document keeps its text, lists and table (directions are set by office.js)', async () => {
  const h = await html('hebrew.odt');
  assert.match(h, /^<h1>סקירה רבעונית<\/h1><p>זוהי <strong><u>פסקה מודגשת<\/u><\/strong> בעברית/);
  assert.match(h, /<ul><li>הנקודה הראשונה<ul><li>נקודה משנית<\/li><\/ul><\/li><li>הנקודה השנייה<\/li><\/ul>/);
  assert.match(h, /<td>צפון<\/td><td>1,200<\/td>/);
});

test('a file that is not a text document is refused as not valid', async () => {
  assert.equal(await code(convert(zipSync({ 'hello.txt': strToU8('hi') }))), 'notzip');
  const files = unzipSync(read('sample.odt'));
  files.mimetype = strToU8('application/vnd.oasis.opendocument.spreadsheet');
  assert.equal(await code(convert(zipSync(files))), 'notzip');
  assert.equal(await code(convert(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 1, 2, 3, 4]))), 'notzip');
  assert.equal(await code(convert(strToU8('just some text'))), 'notzip');
});

test('pictures over the total are replaced by a short placeholder, and the note says so', async () => {
  const files = unzipSync(read('sample.odt'));
  const big = new Uint8Array(2.5 * 1024 * 1024); big.set(files['Pictures/a.png']);
  files['Pictures/a.png'] = big;
  const one = strFromU8(files['content.xml']).match(/<text:p><draw:frame draw:name="pic".*?<\/text:p>/)[0];
  files['content.xml'] = strToU8(strFromU8(files['content.xml']).replace(one, one.repeat(8)));
  const r = await convert(zipSync(files));
  const shown = (r.html.match(/<img /g) || []).length, omitted = (r.html.match(/\[image omitted\]/g) || []).length;
  assert.equal(shown + omitted, 8); assert.ok(shown >= 3 && shown <= 5 && omitted >= 3, `${shown} shown, ${omitted} omitted`);
  assert.match(r.note, new RegExp(`${omitted} pictures not shown`));
});

test('hostile files: deep nesting and huge repeats cost little and do not crash', async () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"';
  const deep = 1500;
  const lists = '<text:list><text:list-item><text:p>x</text:p>'.repeat(deep) + '</text:list-item></text:list>'.repeat(deep);
  const tables = '<table:table><table:table-column/><table:table-row><table:table-cell>'.repeat(deep) + '<text:p>core</text:p>' + '</table:table-cell></table:table-row></table:table>'.repeat(deep);
  const repeat = `<table:table><table:table-column table:number-columns-repeated="1000000"/><table:table-row table:number-rows-repeated="1000000"><table:table-cell table:number-columns-repeated="1000000"/></table:table-row></table:table>`;
  const make = (body) => zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }], 'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text>${body}</office:text></office:body></office:document-content>`) });
  const t0 = Date.now();
  for (const b of [lists, tables, repeat]) { const r = await convert(make(b)); assert.ok(r.html.length < 5e6); }
  assert.ok(Date.now() - t0 < 5000, `${Date.now() - t0} ms`);
});

test('a long document is converted in well under a second per thousand paragraphs', async () => {
  const NS = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"';
  const paras = Array.from({ length: 20000 }, (_, i) => `<text:p>Paragraph ${i} with <text:span text:style-name="T1">some</text:span> words in it.</text:p>`).join('');
  const zip = zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.text'), { level: 0 }], 'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:text>${paras}</office:text></office:body></office:document-content>`) });
  const t0 = Date.now();
  const r = await convert(zip);
  assert.equal(r.html.split('<p>').length - 1, 20000);
  assert.ok(Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
});
