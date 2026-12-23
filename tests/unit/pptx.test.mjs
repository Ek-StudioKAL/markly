import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { zipSync, strToU8, unzipSync, strFromU8 } from 'fflate';
import { guardZip, inspectZip, ZipError } from '../../src/zipguard.js';

// The converter needs DOMParser, which Node lacks: mammoth's XML parser stands in (the same API for what
// pptx.js uses). The page itself is checked in tools/interact.mjs.
const xml = createRequire(import.meta.url)('@xmldom/xmldom');
const fail = (m) => { throw new Error(m); }; // a browser's DOMParser gives an error document; here it is an error
globalThis.DOMParser = class { parseFromString(s, t) { return new xml.DOMParser({ errorHandler: { warning() {}, error: fail, fatalError: fail } }).parseFromString(s, t); } };
globalThis.btoa ??= (s) => Buffer.from(s, 'binary').toString('base64');
const pptx = await import('../../src/pptx.js');
const convert = async (bytes) => (await pptx.convert(bytes)).html;

const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const html = (name) => convert(read(name));
const slides = (h) => h.split('<section class="slide"').slice(1);
const titles = (h) => [...h.matchAll(/<h2[^>]*>(.*?)<\/h2>/g)].map((m) => m[1]);
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ZipError, String(e)); return e.code; } return null; };

test('the samples pass the zip guard, or are refused for the right reason', () => {
  for (const f of ['deck.pptx', 'deck.pptm', 'deck.ppsx', 'deck-he.pptx', 'small.odp']) assert.ok(guardZip(read(f)).length >= 3, f);
  assert.equal(code(() => inspectZip(read('damaged.pptx'))), 'damaged');
  assert.equal(code(() => inspectZip(read('password.pptx'))), 'ole');
});

test('slides come in the order of the slide list, not of the file names', async () => {
  const h = await html('deck.pptx');
  assert.deepEqual(titles(h), ['Quarterly review', 'Agenda', 'Roadmap', 'Pictures and groups', 'Slide 5']);
  assert.match(h, /id="slide-2"[^]*?<h2>Agenda/);
});

test('a hidden slide is shown and marked', async () => {
  const s = slides(await html('deck.pptx'));
  assert.match(s[2], /<p class="slide-tag">Hidden<\/p>/);
  assert.doesNotMatch(s[1], /Hidden/);
});

test('a title slide has its subtitle; date, footer and slide number placeholders are left out', async () => {
  const h = await html('deck.pptx');
  assert.match(slides(h)[0], /<h2>Quarterly review<\/h2><p class="slide-sub">Results and plans for the year<\/p>/);
  assert.doesNotMatch(h, /Confidential footer|1 January/);
});

test('bullets come from the master, levels nest, numbers and "no bullet" are kept', async () => {
  const s = slides(await html('deck.pptx'))[1];
  assert.match(s, /<ul><li>Plain, <strong>bold<\/strong>, <em>italic<\/em> and <u>underlined<\/u><ul><li>Nested point<\/li><\/ul><\/li><li>Back to the top level<\/li><li>Line one<br>line two<\/li><\/ul>/);
  assert.match(s, /<ol><li>Step one<\/li><li>Step two<\/li><\/ol><p>A paragraph with no bullet<\/p>/);
  assert.doesNotMatch(s, /<li>Source: internal/); // a text box, not a placeholder: no bullets
});

test('text is escaped, never markup', async () => {
  const h = await html('deck.pptx');
  assert.match(h, /&lt;script&gt;alert\(1\)&lt;\/script&gt; is text/);
  assert.doesNotMatch(h, /<script/);
});

test('links: web, mail and slides stay; javascript: and file: are plain text', async () => {
  const s = slides(await html('deck.pptx'))[1];
  assert.match(s, /<a href="https:\/\/example\.com\/plan">Example site<\/a>/);
  assert.match(s, /<a href="mailto:team@example\.com">Write to us<\/a>/);
  assert.match(s, /<a href="#slide-3">Go to the roadmap<\/a>/); // the roadmap is the third slide
  assert.match(s, /Click for a surprise/); assert.match(s, /A local file/);
  assert.doesNotMatch(s, /javascript:|file:/);
});

test('reading order: top to bottom; groups are walked; the placeholder takes its place from the layout', async () => {
  const s = slides(await html('deck.pptx'));
  assert.ok(s[1].indexOf('Plain, ') < s[1].indexOf('Example site') && s[1].indexOf('Example site') < s[1].indexOf('Source: internal')); // the footnote box is first in the file, last on the slide
  assert.ok(s[3].indexOf('Group, first line') < s[3].indexOf('Group, second line'));
  assert.ok(s[4].indexOf('First text box') < s[4].indexOf('Second text box'));
});

test('a table keeps its merged cells', async () => {
  const s = slides(await html('deck.pptx'))[2];
  assert.match(s, /<tr><th>Phase<\/th><th>Owner<\/th><th>Date<\/th><\/tr>/);
  assert.match(s, /<td rowspan="2">Design<\/td><td>Dana<\/td><td>March<\/td><\/tr><tr><td>Eli<\/td>/);
  assert.match(s, /<td colspan="3">Launch across all regions<\/td><\/tr>/);
});

test('pictures: png as a data URL with its alternative text; emf is not shown; media and objects are named', async () => {
  const s = slides(await html('deck.pptx'))[3];
  assert.match(s, /<img alt="A teal banner with a white stripe" src="data:image\/png;base64,/);
  assert.match(s, /<p class="vw-missing">\[image not shown\]<\/p>/);
  assert.match(s, /<p class="slide-aside">\[video\]<\/p>/);
  assert.equal((s.match(/<img /g) || []).length, 1); // the video's poster frame is not shown
  assert.doesNotMatch(s, /tracker\.example\.com/);
});

test('a slide without a title is called by its number; a chart and a diagram give their text', async () => {
  const s = slides(await html('deck.pptx'))[4];
  assert.match(s, /<h2 class="untitled">Slide 5<\/h2>/);
  assert.match(s, /<figcaption>Revenue by quarter<\/figcaption>.*<th>2025<\/th><th>2026<\/th>.*<th>Q1<\/th><td>120<\/td><td>140<\/td>/);
  assert.match(s, /<ul><li>Plan<\/li><li>Build<ul><li>Design<\/li><\/ul><\/li><\/ul>/);
  assert.doesNotMatch(s, /ignored/);
});

test('speaker notes sit below the slide in a closed details', async () => {
  const s = slides(await html('deck.pptx'));
  assert.match(s[1], /<details class="slide-notes"><summary>Notes<\/summary><div><p>Remember to mention the budget\.<\/p><p>Ask for questions at the end\.<\/p><\/div><\/details>/);
  assert.doesNotMatch(s[1], /<details[^>]* open/);
  assert.doesNotMatch(s[0], /<details/);
});

test('a Hebrew deck: right column first, text and notes kept', async () => {
  const s = slides(await html('deck-he.pptx'));
  assert.equal(s.length, 3);
  assert.ok(s[1].indexOf('עמודה ימנית') < s[1].indexOf('עמודה שמאלית'));
  assert.match(s[1], /<ul><li>הנקודה הראשונה<ul><li>נקודה משנית<\/li><\/ul><\/li>/);
  assert.match(s[1], /<details class="slide-notes"><summary>Notes<\/summary><div><p>הערות דובר בעברית/);
});

test('.ppsx converts like .pptx; .pptm too', async () => {
  assert.deepEqual(titles(await html('deck.ppsx')), ['Quarterly review', 'Agenda']);
  assert.deepEqual(titles(await html('deck.pptm')), titles(await html('deck.pptx')));
});

test('.odp: titles, lists with levels and numbers, links, tables, pictures, notes, hidden pages', async () => {
  const h = await html('small.odp');
  const s = slides(h);
  assert.deepEqual(titles(h), ['Quarterly review', 'Agenda', 'Roadmap']);
  assert.match(s[0], /<p class="slide-sub">Results for the year<\/p>/);
  assert.match(s[1], /<ul><li>Plain, <strong>bold<\/strong> and <em>italic<\/em><ul><li>Nested point<\/li><\/ul><\/li>/);
  assert.match(s[1], /<a href="https:\/\/example\.com\/plan">a link<\/a> and a hostile one/);
  assert.doesNotMatch(h, /javascript:/);
  assert.match(s[1], /<ol><li>Step one<\/li><li>Step two<\/li><\/ol>/);
  assert.match(s[1], /<img alt="A teal banner" src="data:image\/png/);
  assert.match(s[1], /<details class="slide-notes"><summary>Notes<\/summary><div><p>Notes for the agenda\./);
  assert.match(s[2], /slide-tag">Hidden/);
  assert.match(s[2], /<tr><th>Phase<\/th><th>Owner<\/th><\/tr><tr><td colspan="2">Launch<\/td><\/tr>/);
});

test('one slide that can not be read gives a short line; the others still show', async () => {
  const files = unzipSync(read('deck.pptx'));
  files['ppt/slides/slide1.xml'] = strToU8('<p:sld><broken');
  const h = await convert(zipSync(files));
  assert.equal(slides(h).length, 5);
  assert.match(slides(h)[1], /<h2 class="untitled">Slide 2<\/h2><p class="vw-missing">This slide could not be read\.<\/p>/);
  assert.match(slides(h)[2], /Roadmap/);
});

test('external pictures and links are never read; only parts of the file are', async () => {
  const files = unzipSync(read('deck.pptx'));
  assert.ok(!Object.keys(files).some((n) => /tracker/.test(n)));
  const h = await html('deck.pptx');
  assert.doesNotMatch(h, /tracker|passwd|http:\/\/schemas/);
});

test('video and embedded files are not even inflated', async () => {
  const noise = Uint8Array.from({ length: 3000 }, (_, i) => (i * 7919) % 251);
  const files = { ...unzipSync(read('deck.pptx')), 'ppt/media/clip1.mp4': noise, 'ppt/embeddings/oleObject1.bin': noise };
  const zip = zipSync(files, { level: 9 });
  for (const e of inspectZip(zip)) if (/clip1|oleObject1/.test(e.name) && e.method === 8) for (let i = 40; i < 60; i++) zip[e.offset + 30 + e.name.length + i] ^= 0xff; // damage their data
  assert.throws(() => guardZip(zip)); // the zip guard does inflate everything, and sees it
  assert.equal(slides(await convert(zip)).length, 5); // the converter reads only what it shows
});

test('odp: a chart, a table or a video is named once, without its stand-in picture', async () => {
  const NS = 'xmlns:office="o" xmlns:draw="d" xmlns:presentation="p" xmlns:table="t" xmlns:text="x" xmlns:xlink="l"';
  const page = (...frames) => convert(zipSync({ 'content.xml': strToU8(`<office:document-content ${NS}><office:body><office:presentation><draw:page>${frames.map((f) => `<draw:frame>${f}<draw:image xlink:href="./ObjectReplacements/Object 1"/></draw:frame>`).join('')}</draw:page></office:presentation></office:body></office:document-content>`) }));
  const h = await page('<draw:object xlink:href="./Object 1"/>', '<draw:plugin/>', '<table:table><table:table-row><table:table-cell><text:p>Cell</text:p></table:table-cell></table:table-row></table:table>');
  assert.match(h, /<table><tr><td>Cell<\/td><\/tr><\/table>/); assert.match(h, /\[embedded object\] · \[video\]/); assert.doesNotMatch(h, /image not shown/);
  assert.match(await page(''), /\[image not shown\]/);
});

test('looks and flags written as "true" count as well as "1"', async () => {
  const b = unzipSync(boxes([300000, 1800, 'Bold words'], [900000, 1800, 'More'])), f = 'ppt/slides/slide1.xml';
  b[f] = strToU8(strFromU8(b[f]).replace('<a:rPr sz', '<a:rPr b="true" i="1" sz').replace('<p:sld ', '<p:sld show="false" '));
  const h = await convert(zipSync(b));
  assert.match(h, /<strong><em>Bold words<\/em><\/strong>/); assert.match(h, /Hidden/);
});

test('a file that is not a presentation is refused as not valid', async () => {
  await assert.rejects(convert(zipSync({ 'hello.txt': strToU8('hi') })), (e) => e instanceof ZipError && e.code === 'notzip');
});

test('pictures over the total are replaced by a short placeholder', async () => {
  const files = unzipSync(read('deck.pptx'));
  const big = new Uint8Array(5 * 1024 * 1024); big.set(files['ppt/media/image1.png']);
  files['ppt/media/image1.png'] = big;
  // the same 5 MB picture used by many slides is counted every time it is shown
  const slideXml = strFromU8(files['ppt/slides/slide4.xml']);
  for (let n = 6; n < 12; n++) {
    files[`ppt/slides/slide${n}.xml`] = strToU8(slideXml);
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = files['ppt/slides/_rels/slide4.xml.rels'];
  }
  let pres = strFromU8(files['ppt/presentation.xml']), rels = strFromU8(files['ppt/_rels/presentation.xml.rels']);
  for (let n = 6; n < 12; n++) {
    pres = pres.replace('</p:sldIdLst>', `<p:sldId id="${300 + n}" r:id="rIdX${n}"/></p:sldIdLst>`);
    rels = rels.replace('</Relationships>', `<Relationship Id="rIdX${n}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${n}.xml"/></Relationships>`);
  }
  files['ppt/presentation.xml'] = strToU8(pres); files['ppt/_rels/presentation.xml.rels'] = strToU8(rels);
  const h = await convert(zipSync(files));
  const shown = (h.match(/<img /g) || []).length, omitted = (h.match(/\[image omitted\]/g) || []).length;
  assert.ok(shown >= 2 && shown <= 4 && omitted >= 3, `${shown} shown, ${omitted} omitted`);
});

// a deck whose slides have text boxes only, as Google Slides, Canva and report generators write them
const boxes = (...sps) => {
  const ns = 'xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const sp = ([y, size, ...lines]) => `<p:sp><p:nvSpPr><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="${y}"/></a:xfrm></p:spPr><p:txBody>${lines.map((l) => `<a:p><a:r><a:rPr sz="${size}"/><a:t>${l}</a:t></a:r></a:p>`).join('')}</p:txBody></p:sp>`;
  return zipSync({
    'ppt/presentation.xml': strToU8(`<p:presentation ${ns}><p:sldIdLst><p:sldId r:id="r1"/></p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`),
    'ppt/_rels/presentation.xml.rels': strToU8('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="x/slide" Target="slides/slide1.xml"/></Relationships>'),
    'ppt/slides/slide1.xml': strToU8(`<p:sld ${ns}><p:cSld><p:spTree>${sps.map(sp).join('')}</p:spTree></p:cSld></p:sld>`),
  });
};
test('a title in a plain text box is found by its size and place, and not shown twice', async () => {
  const h = await convert(boxes([3000000, 1800, 'Body text'], [300000, 3200, 'Costs per month']));
  assert.deepEqual(titles(h), ['Costs per month']);
  assert.equal(h.split('Costs per month').length, 2);
});
test('no title is guessed when no line stands out', async () => {
  for (const b of [[[300000, 1800, 'One'], [900000, 1800, 'Two']], [[5000000, 3200, 'Big, but at the bottom'], [300000, 1800, 'Small']], [[300000, 3200, 'Two', 'lines']], [[300000, 3200, 'x'.repeat(130)]]])
    assert.deepEqual(titles(await convert(boxes(...b))), ['Slide 1'], JSON.stringify(b).slice(0, 60));
});
