import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { convert, convertRtf } from '../../src/rtf.js';
import { ZipError } from '../../src/zipguard.js';

// The converter's HTML before office.js finishes it (directions, sanitizer): what is tested here is
// what the tokenizer and the block builder make of the file. Samples are built by tools/make-rtf-samples.mjs.
const bytes = (s) => (typeof s === 'string' ? new Uint8Array(Buffer.from(s, 'latin1')) : s);
const rtf = (body, head = '') => convertRtf(bytes(`{\\rtf1\\ansi${head} ${body}}`));
const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const sample = (name) => convert(read(name)).then((h) => h.replace(/base64,[A-Za-z0-9+/=]{20,}/g, 'base64,…'));
const hebrew = (bytesList, head, font = '\\f0') => rtf(`${font} ${bytesList.map((b) => `\\'${b.toString(16)}`).join('')}`, head);

test('control words, symbols and the space that ends a word', () => {
  assert.equal(rtf('one\\par two'), '<p>one</p><p>two</p>');
  assert.equal(rtf('a\\b bold\\b0  and\\~nbsp, \\\\ \\{ \\}'), '<p>a<strong>bold</strong> and\u00a0nbsp, \\ { }</p>'); // one space ends \b, the second is text
  assert.equal(rtf('a\\_b\\-c'), '<p>a\u2011bc</p>');
  assert.equal(rtf('a\\tab b\\line c\\par'), '<p>a\u2003b<br>c</p>');
  assert.equal(rtf('\\emdash \\endash \\bullet \\lquote \\rquote \\ldblquote \\rdblquote'), '<p>\u2014\u2013\u2022\u2018\u2019\u201C\u201D</p>');
  assert.equal(rtf('x\\sect y\\page z'), '<p>x</p><p>y</p><p>z</p>');
  assert.equal(rtf('line one\r\nstill line one\\par'), '<p>line onestill line one</p>'); // a break in the file is not text
  assert.equal(rtf('a\\fs-20 \\fs24b\\unknownword123 \\unknown-5 c'), '<p>abc</p>');
  assert.equal(rtf('\\' + 'x'.repeat(100) + ' text'), '<p>' + 'x'.repeat(68) + ' text</p>'.replace(' text', ' text')); // a word is cut at 32 letters; the rest is text
});

test('hex escapes decode with the code page of the document and of the font', () => {
  assert.equal(hebrew([0xf9, 0xec, 0xe5, 0xed], '\\ansicpg1255'), '<p>שלום</p>');
  assert.equal(hebrew([0xe9, 0xfc], '\\ansicpg1252'), '<p>éü</p>');
  assert.equal(hebrew([0xcf, 0xf0], '\\ansicpg1251'), '<p>Пр</p>');
  assert.equal(hebrew([0xe1, 0xe3], '\\ansicpg1256'), '<p>لم</p>'); // Arabic
  assert.equal(hebrew([0xb3, 0xf1], '\\ansicpg1250'), '<p>łń</p>');
  // the font's charset beats the document's: 177 Hebrew, 178 Arabic, 204 Cyrillic, 238 Central European
  const fonts = '{\\fonttbl{\\f0\\fcharset0 A;}{\\f1\\fcharset177 B;}{\\f2\\fcharset178 C;}{\\f3\\fcharset204 D;}{\\f4\\fcharset238 E;}}';
  assert.equal(rtf(`${fonts}\\f0 \\'e3 \\f1 \\'e3 \\f2 \\'e3 \\f3 \\'e3 \\f4 \\'e3`, '\\ansicpg1252\\deff0'), '<p>ã ד م г ă</p>');
  // \cpg in a font, and the default font for text with no \f
  assert.equal(rtf('{\\fonttbl{\\f0\\cpg1255 A;}}\\deff0 \\\'e0', '\\ansicpg1252'), '<p>א</p>');
  // the document's own page when the font has none; \mac, \pc and \pca
  assert.equal(rtf("\\'8e"), '<p>Ž</p>'.replace('Ž', '\u017d')); // 1252: 0x8e is Ž
  assert.equal(convertRtf(bytes("{\\rtf1\\mac \\'8e}")), '<p>é</p>');
  assert.equal(convertRtf(bytes("{\\rtf1\\pc \\'82\\'9b}")), '<p>é¢</p>');
  assert.equal(convertRtf(bytes("{\\rtf1\\pca \\'82\\'9b}")), '<p>éø</p>');
  assert.equal(rtf("\\'e9", '\\ansicpg99999'), '<p>é</p>'); // an unknown page is Windows-1252
});

test('raw bytes above 127 use the current code page too', () => {
  assert.equal(convertRtf(Uint8Array.of(...bytes('{\\rtf1\\ansi\\ansicpg1255 '), 0xf9, 0xec, 0xe5, 0xed, 0x7d)), '<p>שלום</p>');
});

test('multi-byte code pages decode across consecutive escapes', () => {
  assert.equal(hebrew([0x93, 0xfa, 0x96, 0x7b], '\\ansicpg932'), '<p>日本</p>'); // Shift-JIS
  assert.equal(hebrew([0xc4, 0xe3, 0xba, 0xc3], '\\ansicpg936'), '<p>你好</p>'); // GBK
  assert.equal(hebrew([0xbe, 0xc8, 0xb3, 0xe7], '\\ansicpg949'), '<p>안녕</p>'); // EUC-KR
  assert.equal(hebrew([0xa7, 0x41, 0xa6, 0x6e], '\\ansicpg950'), '<p>你好</p>'); // Big5
  const fonts = '{\\fonttbl{\\f0\\fcharset0 A;}{\\f1\\fcharset128 B;}}';
  assert.equal(rtf(`${fonts}\\f1 \\'93\\'fa\\'96\\'7b\\f0  ok`, '\\ansicpg1252'), '<p>日本 ok</p>');
  assert.equal(hebrew([0x93, 0xfa], '\\ansicpg932').includes('\uFFFD'), false);
});

test('\\u escapes: sign, fallback characters, surrogate pairs', () => {
  assert.equal(rtf('\\u1488?\\u1489?'), '<p>אב</p>');
  assert.equal(rtf('\\u-3913?'), '<p>\uf0b7</p>'); // negative: 65536 - 3913
  assert.equal(rtf('\\u8364?5'), '<p>€5</p>'); // the one fallback character is skipped
  assert.equal(rtf("\\u1488\\'e0 x"), '<p>א x</p>'); // a hex escape is a fallback character too
  assert.equal(rtf('\\uc2\\u1488ab c'), '<p>א c</p>');
  assert.equal(rtf('\\uc0\\u1488 c'), '<p>אc</p>');
  assert.equal(rtf('\\u-10179?\\u-8704?'), '<p>😀</p>');
  assert.equal(rtf('\\u-10179? x'), '<p>\uFFFD x</p>'); // half a pair
  assert.equal(rtf('{\\uc0 \\u233}\\u233?'), '<p>éé</p>'); // \uc is scoped to its group
  assert.equal(rtf('\\u65 \\u0?x'), '<p>Ax</p>'); // NUL is dropped
});

test('character formatting is scoped by groups; \\plain resets it', () => {
  assert.equal(rtf('{\\b bold {\\i both}} none'), '<p><strong>bold </strong><strong><em>both</em></strong> none</p>');
  assert.equal(rtf('\\b\\i\\ul\\strike all\\plain  none'), '<p><strong><em><u><s>all</s></u></em></strong> none</p>');
  assert.equal(rtf('\\ul a\\ulnone b\\uldb c\\ulth d\\ul0 e\\ulc3 f'), '<p><u>a</u>b<u>cd</u>ef</p>');
  assert.equal(rtf('H{\\sub 2}O x{\\super 2}\\super y\\nosupersub z'), '<p>H<sub>2</sub>O x<sup>2y</sup>z</p>');
  assert.equal(rtf('{\\b a}{\\b b}'), '<p><strong>ab</strong></p>'); // equal runs join
});

test('headings: \\outlinelevel, and style names in English and Hebrew', () => {
  const styles = "{\\stylesheet{\\s0 Normal;}{\\s1\\sbasedon0\\outlinelevel0 heading 1;}{\\s2\\sbasedon0 Heading 2;}{\\s3 \\'eb\\'e5\\'fa\\'f8\\'fa 3;}{\\s4 Body text;}{\\s5 Title;}{\\*\\cs10 \\additive heading 1;}}";
  const body = (s, t) => rtf(`${styles}\\pard\\s${s} ${t}\\par`, '\\ansicpg1255');
  assert.equal(body(1, 'A'), '<h1>A</h1>');
  assert.equal(body(2, 'B'), '<h2>B</h2>');
  assert.equal(body(3, 'C'), '<h3>C</h3>'); // כותרת 3
  assert.equal(body(4, 'D'), '<p>D</p>');
  assert.equal(body(5, 'E'), '<h1>E</h1>');
  assert.equal(rtf('\\pard\\outlinelevel1 A\\par\\pard B\\par'), '<h2>A</h2><p>B</p>'); // \pard clears it
  assert.equal(rtf('\\pard\\outlinelevel9 A\\par'), '<p>A</p>'); // body text level
  assert.equal(rtf(`${styles}\\pard\\s1\\outlinelevel9 A\\par`), '<p>A</p>');
  assert.equal(rtf('\\pard\\outlinelevel0\\b Bold heading\\par'), '<h1>Bold heading</h1>'); // no <strong> inside a heading
  // with no heading styles, a short bold line in a larger size is one
  const sized = rtf('\\fs24 body body body body body body body\\par\\b\\fs48 Big title\\par\\b\\fs36 Smaller\\par\\b0\\fs24 more text\\par\\b\\fs24 only bold\\par');
  assert.match(sized, /<h1>Big title<\/h1><h2>Smaller<\/h2><p>more text<\/p><p><strong>only bold<\/strong><\/p>/);
  assert.equal(rtf('\\pard\\outlinelevel0 A\\par\\pard\\b\\fs48 B\\par'), '<h1>A</h1><p><strong>B</strong></p>'); // a document that names headings is not guessed at
});

test('lists: bullets, numbers and levels from the list table; legacy paragraph numbering', () => {
  const lt = '{\\*\\listtable{\\list{\\listlevel\\levelnfc23{\\leveltext\\\'01\\u8226;}}{\\listlevel\\levelnfc0{\\leveltext\\\'02\\\'00.;}}\\listid7}{\\list{\\listlevel\\levelnfc0\\levelstartat1{\\leveltext\\\'02\\\'00.;}}{\\listlevel\\levelnfc4}\\listid8}}' +
    '{\\*\\listoverridetable{\\listoverride\\listid7\\ls1}{\\listoverride\\listid8\\ls2}}';
  const item = (ls, il, t) => `\\pard\\ls${ls}\\ilvl${il}{\\listtext x\\tab}${t}\\par`;
  assert.equal(rtf(lt + item(1, 0, 'a') + item(1, 0, 'b')), '<ul><li>a</li><li>b</li></ul>');
  assert.equal(rtf(lt + item(2, 0, 'a') + item(2, 0, 'b')), '<ol><li>a</li><li>b</li></ol>');
  assert.equal(rtf(lt + item(1, 0, 'a') + item(1, 1, 'b') + item(1, 1, 'c') + item(1, 0, 'd')), '<ul><li>a<ol><li>b</li><li>c</li></ol></li><li>d</li></ul>');
  assert.equal(rtf(lt + item(2, 0, 'a') + item(2, 1, 'b') + item(2, 0, 'c')), '<ol><li>a<ol><li>b</li></ol></li><li>c</li></ol>');
  assert.equal(rtf(lt + item(1, 0, 'a') + item(2, 0, 'b')), '<ul><li>a</li></ul><ol><li>b</li></ol>'); // a different list
  assert.equal(rtf(lt + item(2, 0, 'a') + '\\pard Interrupt\\par' + item(2, 0, 'b')), '<ol><li>a</li></ol><p>Interrupt</p><ol start="2"><li>b</li></ol>'); // numbering goes on
  assert.equal(rtf(lt + item(1, 2, 'deep')), '<ul><li><ul><li><ul><li>deep</li></ul></li></ul></li></ul>'); // a level that was skipped
  assert.equal(rtf(lt + '\\pard\\ls1\\ilvl999999999 x\\par'), rtf(lt + '\\pard\\ls1\\ilvl8 x\\par')); // depth is capped
  // legacy numbering, and a list whose table is missing: the marker decides
  assert.equal(rtf("\\pard{\\pntext\\f1\\'b7\\tab}{\\*\\pn\\pnlvlblt}one\\par\\pard{\\pntext 1.\\tab}two\\par"), '<ul><li>one</li></ul><ol><li>two</li></ol>');
  assert.equal(rtf('\\pard\\ls9\\ilvl0{\\listtext a)\\tab}x\\par'), '<ol><li>x</li></ol>');
  assert.equal(rtf('\\pard\\ls9 x\\par'), '<ul><li>x</li></ul>');
});

test('tables: rows, cells, header, merged cells, nested tables, truncated rows', () => {
  const row = (...cells) => '\\trowd' + cells.map((_, i) => `\\cellx${(i + 1) * 1000}`).join('') + '\\pard\\intbl ' + cells.map((c) => `${c}\\cell `).join('') + '\\row ';
  assert.equal(rtf(row('a', 'b') + row('c', 'd') + '\\pard After\\par'),
    '<table><tbody><tr><td><p>a</p></td><td><p>b</p></td></tr><tr><td><p>c</p></td><td><p>d</p></td></tr></tbody></table><p>After</p>');
  assert.match(rtf('\\trowd\\trhdr\\cellx1000\\pard\\intbl H\\cell\\row ' + row('x')), /<thead><tr><th><p>H<\/p><\/th><\/tr><\/thead><tbody><tr><td><p>x<\/p><\/td>/);
  assert.match(rtf(row('\\b A', '\\b B') + row('\\b0 c', 'd')), /<thead><tr><th><p><strong>A<\/strong><\/p><\/th><th><p><strong>B/); // a bold first row heads the table
  assert.match(rtf(row('\\b A') ), /<tbody><tr><td>/); // a table of one row is not given a head
  // horizontal merge
  assert.match(rtf('\\trowd\\clmgf\\cellx1000\\clmrg\\cellx2000\\cellx3000\\pard\\intbl a\\cell\\cell b\\cell\\row'), /<td colspan="2"><p>a<\/p><\/td><td><p>b<\/p><\/td>/);
  // more than one paragraph in a cell, a list in a cell, and the definition repeated before \row
  assert.match(rtf('\\trowd\\cellx1000\\pard\\intbl one\\par two\\cell\\trowd\\cellx1000\\row'), /<td><p>one<\/p><p>two<\/p><\/td>/);
  // a nested table, the way Word writes it
  const nested = '\\trowd\\cellx5000\\pard\\intbl Outer\\par\\pard\\intbl\\itap2 in\\nestcell{\\*\\nesttableprops\\trowd\\cellx900\\nestrow}{\\nonesttables\\par}\\pard\\intbl\\itap1 end\\cell\\row ';
  assert.equal(rtf(nested), '<table><tbody><tr><td><p>Outer</p><table><tbody><tr><td><p>in</p></td></tr></tbody></table><p>end</p></td></tr></tbody></table>');
  // a file cut off in the middle of a row keeps what was read
  assert.match(rtf('\\trowd\\cellx1000\\pard\\intbl half\\cell\\pard\\intbl lost'), /<td><p>half<\/p><\/td>/);
  assert.equal(rtf('\\row\\cell\\nestrow\\nestcell\\cellx5\\clmrg'), ''); // stray table words, and a grid with nothing in it, make nothing
  const deep = rtf('\\trowd\\cellx1\\pard\\intbl\\itap999999999 deep\\cell\\row');
  assert.ok(deep.includes('deep') && deep.split('<table>').length <= 7, deep); // depth is capped, the text is kept
});

test('links: only http, https and mailto, from the field instruction', () => {
  const f = (inst, text = 'T') => rtf(`{\\field{\\*\\fldinst{${inst}}}{\\fldrslt ${text}}}`);
  assert.equal(f('HYPERLINK "https://example.com/a?b=1&c=2"'), '<p><a href="https://example.com/a?b=1&amp;c=2">T</a></p>');
  assert.equal(f('HYPERLINK "http://example.com"'), '<p><a href="http://example.com">T</a></p>');
  assert.equal(f('HYPERLINK "mailto:a@example.com"'), '<p><a href="mailto:a@example.com">T</a></p>');
  assert.equal(f('HYPERLINK https://example.com/x'), '<p><a href="https://example.com/x">T</a></p>');
  for (const bad of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', 'file:///etc/passwd', 'vbscript:x', '//evil.example.com', 'other.docx', 'tel:123', '\\\\\\\\server\\\\share', 'http\\tab://x'])
    assert.equal(f(`HYPERLINK "${bad}"`), '<p>T</p>', bad);
  assert.equal(f('HYPERLINK \\\\l "bookmark"'), '<p>T</p>'); // a place in the document
  assert.equal(f('PAGE'), '<p>T</p>'); // other fields show their result
  assert.equal(f('HYPERLINK "https://example.com/\\"onmouseover=\\"alert(1)"'), '<p><a href="https://example.com/onmouseover=alert(1)">T</a></p>'); // a quote cannot get out of the attribute
  assert.equal(rtf('{\\field{\\*\\fldinst HYPERLINK "https://example.com"}}no result'), '<p>no result</p>'); // no \fldrslt
  assert.equal(rtf('{\\*\\fldinst HYPERLINK "https://example.com"}text'), '<p>text</p>'); // a field instruction alone shows nothing
  const h = rtf('{\\field{\\*\\fldinst{HYPERLINK "https://example.com"}}{\\fldrslt {\\b bold } text}} after');
  assert.equal(h, '<p><a href="https://example.com"><strong>bold </strong></a><a href="https://example.com"> text</a> after</p>');
});

test('footnotes go to the end, numbered', () => {
  assert.equal(rtf('One.{\\super\\chftn}{\\footnote\\pard\\plain {\\super\\chftn} Note one.} Two.{\\footnote Note two.} End.'),
    '<p>One.<sup><a href="#footnote-1" id="footnote-ref-1">[1]</a></sup> Two.<sup><a href="#footnote-2" id="footnote-ref-2">[2]</a></sup> End.</p>' +
    '<ol><li id="footnote-1"><p>Note one. <a href="#footnote-ref-1">↑</a></p></li><li id="footnote-2"><p>Note two. <a href="#footnote-ref-2">↑</a></p></li></ol>');
  assert.match(rtf('A{\\footnote B{\\footnote C}}'), /Note|<li id="footnote-1"><p>BC /); // a note inside a note is flattened, not lost or looped
  assert.match(rtf('{\\footnote\\pard cut off'), /<li id="footnote-1"><p>cut off/); // a file ending inside a note
});

test('hidden text, deleted revisions, and what is never shown', () => {
  assert.equal(rtf('a{\\v hidden}b\\v secret\\v0 c'), '<p>abc</p>');
  assert.equal(rtf('a{\\deleted gone}b{\\revised kept}c'), '<p>ab<span>kept</span>c</p>'.replace('<span>kept</span>', 'kept'));
  for (const g of ['{\\header text}', '{\\footer text}', '{\\headerl text}', '{\\footerf text}', '{\\info{\\author Someone}{\\title T}}', '{\\*\\generator Word}', '{\\colortbl;\\red1\\green2\\blue3;}',
    '{\\*\\themedata 504b0304}', '{\\*\\unknown{\\b text}{\\*\\nested more}}', '{\\*\\revtbl{Unknown;}}', '{\\*\\bkmkstart mark}', '{\\*\\annotation comment}',
    '{\\object{\\*\\objdata 0102}{\\*\\objclass X}}', '{\\shp{\\*\\shpinst{\\sp{\\sn x}{\\sv y}}}}', '{\\upr{\\fonttbl{\\f0 Arial;}}}', '{\\nonshppict{\\pict\\wmetafile8 00}}', '{\\*\\htmltag64 <p>}', '{\\*\\xmlnstbl{\\xmlns1 x}}'])
    assert.equal(rtf(`a${g}b`), '<p>ab</p>', g);
  assert.equal(rtf('a{\\object{\\*\\objdata 0102}{\\result shown}}b'), '<p>ashownb</p>'); // the picture of an object, not the object
});

test('pictures: PNG and JPEG are embedded, anything else is "not shown"', () => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  const hex = (b) => b.toString('hex');
  const img = rtf(`{\\pict\\pngblip\\picw1 ${hex(png).replace(/(.{40})/g, '$1\r\n')}}`);
  assert.equal(img, `<p><img src="data:image/png;base64,${png.toString('base64')}" alt=""></p>`);
  assert.equal(rtf(`{\\*\\shppict{\\pict\\pngblip ${hex(png)}}}{\\nonshppict{\\pict\\wmetafile8 0102}}`), `<p><img src="data:image/png;base64,${png.toString('base64')}" alt=""></p>`);
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(30, 1), Buffer.from([0xff, 0xd9])]);
  assert.match(rtf(`{\\pict\\jpegblip ${hex(jpeg)}}`), /^<p><img src="data:image\/jpeg;base64,/);
  // binary data after \bin, with braces in it
  const raw = rtf(`{\\pict\\pngblip\\bin${png.length} `.concat('') ).length; assert.ok(raw >= 0);
  const bin = convertRtf(Buffer.concat([Buffer.from(`{\\rtf1 {\\pict\\pngblip\\bin${png.length} `), png, Buffer.from('}after}')]));
  assert.match(bin, /^<p><img src="data:image\/png;base64,.*after<\/p>$/);
  const braces = Buffer.concat([Buffer.from('{\\rtf1 x{\\pict\\wmetafile8\\bin5 '), Buffer.from('{}\\{}'), Buffer.from('}y}')]);
  assert.equal(convertRtf(braces), '<p>x<img alt="">y</p>');
  for (const kind of ['wmetafile8', 'emfblip', 'macpict', 'dibitmap0']) assert.equal(rtf(`{\\pict\\${kind} 0102030405060708}`), '<p><img alt=""></p>', kind);
  // a PNG that is cut short, a JPEG that is not one, hex with odd digits, and nothing in the picture
  assert.equal(rtf(`{\\pict\\pngblip ${hex(png).slice(0, 60)}}`), '<p><img alt=""></p>');
  assert.equal(rtf(`{\\pict\\jpegblip ${hex(png)}}`), '<p><img alt=""></p>');
  assert.equal(rtf('{\\pict\\pngblip }'), '<p><img alt=""></p>');
  assert.equal(rtf('{\\pict }text'), '<p>text</p>');
  // the total of the pictures is capped
  const big = Buffer.concat([png.subarray(0, png.length - 12), Buffer.alloc(5 * 1024 * 1024, 7), png.subarray(png.length - 12)]);
  const many = rtf(`{\\pict\\pngblip ${hex(big)}}{\\pict\\pngblip ${hex(big)}}{\\pict\\pngblip ${hex(big)}}`);
  assert.equal((many.match(/<img src=/g) || []).length, 2);
  assert.equal((many.match(/<img alt="">/g) || []).length, 1);
});

test('right-to-left marks are only hints: no direction is written (office.js sets it from the text)', () => {
  const h = rtf('\\pard\\rtlpar\\qr {\\rtlch\\fcs1 \\af0 \\ltrch\\fcs0 \\lang1037 \\\'e0\\\'e1}\\par\\pard\\ltrpar text\\par', '\\ansicpg1255');
  assert.equal(h, '<p>אב</p><p>text</p>');
  assert.doesNotMatch(h, /dir=/);
  // \rtlch text uses the font that goes with \af, \loch and \ltrch the one of \f
  const fonts = '{\\fonttbl{\\f0\\fcharset0 L;}{\\f1\\fcharset177 H;}}';
  assert.equal(rtf(`${fonts}\\rtlch\\af1\\ltrch\\f0 \\'e0\\rtlch \\'e0\\ltrch \\'e0`, '\\ansicpg1252'), '<p>àאà</p>');
});

test('the samples written by tools/make-rtf-samples.mjs', async () => {
  const w = await sample('word.rtf');
  assert.match(w, /^<h1>Quarterly report<\/h1><p>Plain paragraph with <strong>bold<\/strong>, <em>italic<\/em>, <u>underlined<\/u>, <s>struck<\/s> and H<sub>2<\/sub>O, x<sup>2<\/sup>\.<\/p><h2>Highlights<\/h2>/);
  assert.match(w, /<ul><li>Legacy bullet<\/li><li>First bullet<ul><li>Nested bullet<\/li><\/ul><\/li><li>Second bullet<\/li><\/ul><ol><li>First step<\/li><li>Second step<\/li><\/ol>/);
  assert.match(w, /<table><thead><tr><th><p><strong>Region<\/strong><\/p><\/th><th><p><strong>Q1<\/strong>/);
  assert.match(w, /<td colspan="2"><p>South and east, merged<\/p><\/td><td><p>950<\/p><\/td>/);
  assert.match(w, /<a href="https:\/\/example.com\/report">Example<\/a> and <a href="mailto:team@example.com">Write to us<\/a>/);
  assert.match(w, /<p>Click for a surprise, A local file and Back to the top\.<\/p>/); // the hostile links are plain text
  assert.doesNotMatch(w, /javascript|passwd|href="#top|Header text|Hidden title|Test Author|hidden words|removed words|This is skipped|Excel/);
  assert.match(w, /Footnote here\.<sup><a href="#footnote-1" id="footnote-ref-1">\[1\]<\/a><\/sup> The sentence goes on\./);
  assert.match(w, /<li id="footnote-1"><p>The text of the note\. <a href="#footnote-ref-1">↑<\/a><\/p><\/li>/);
  assert.match(w, /Visibletext, and kept words\./);
  assert.match(w, /café €5, a pair of surrogates 😀, and אב\./);
  assert.match(w, /‘one’ “two” — – • non\u00a0breaking and a line<br>break\./);
  assert.match(w, /<p>A picture: <img src="data:image\/png;base64,…" alt=""><\/p>/);
  assert.match(w, /<p>A drawing that is not shown: <img alt=""><\/p>/);
  assert.match(w, /<p>An object: The result of the object\.<\/p><p>After an unknown group\.<\/p>/);

  const h = await sample('hebrew.rtf');
  assert.match(h, /^<h1>דוח רבעוני<\/h1><h2>עיקרי הדברים<\/h2><p>זהו משפט בעברית עם <strong>הדגשה<\/strong> וקישור <a href="https:\/\/example.com\/he">לאתר<\/a>\.<\/p>/);
  assert.match(h, /<ul><li>הפריט הראשון<\/li><li>הפריט השני<\/li><\/ul><ol><li>שלב ראשון<\/li><li>שלב שני<\/li><\/ol>/);
  assert.match(h, /<th><p><strong>אזור<\/strong><\/p><\/th><th><p><strong>מכירות<\/strong><\/p><\/th>/);
  assert.match(h, /<p>This paragraph is English, inside a Hebrew document\.<\/p><p>2024<\/p><p>מספר בסוף: אב 42<\/p>$/);
  assert.doesNotMatch(h, /\uFFFD/);
});

test('a file saved by macOS TextEdit (textutil): headings by size, lists, table, Hebrew, links', async () => {
  const t = await sample('textedit.rtf');
  assert.match(t, /^<h1>Quarterly report<\/h1><p>Plain paragraph with <strong>bold<\/strong>, <em>italic<\/em>, <u>underlined<\/u> and <s>struck<\/s> text, and a <a href="https:\/\/example.com\/report">web link<\/a>\.<\/p><h2>Highlights<\/h2>/);
  assert.match(t, /<ul><li>First bullet<ul><li>Nested bullet<\/li><\/ul><\/li><li>Second bullet<\/li><\/ul><ol><li>First step<\/li><li>Second step<\/li><\/ol>/);
  assert.match(t, /<table><thead><tr><th><p><strong>Region<\/strong><\/p><\/th><th><p><strong>Sales<\/strong><\/p><\/th><\/tr><\/thead><tbody><tr><td><p>North<\/p><\/td><td><p>1,200<\/p><\/td><\/tr><tr><td><p>South<\/p><\/td><td><p>950<\/p><\/td><\/tr><\/tbody><\/table>/);
  assert.match(t, /<h2>עברית<\/h2><p>זהו משפט בעברית עם <strong>הדגשה<\/strong> וקישור <a href="https:\/\/example.com\/he">לאתר<\/a>\.<\/p><ul><li>הפריט הראשון<\/li><li>הפריט השני<\/li><\/ul>/);
  assert.match(t, /<p>Mixed: Café, naïve, “quotes” and an em dash — done\.<\/p>$/);
});

test('what a file with the name .rtf can really be', async () => {
  assert.equal(await sample('plain.rtf'), '<p>A plain text file with the name .rtf.<br>It has two lines in one paragraph.</p><p>And a second paragraph with &lt;b&gt;no markup&lt;/b&gt; &amp; &quot;quotes&quot;.</p>');
  // (disguised.rtf, a Word document, goes to the Word converter: checked in tools/interact.mjs, where mammoth runs as it does in the app)
  await assert.rejects(convert(read('blob.bin')), (e) => e instanceof ZipError && e.code === 'notzip');
  assert.equal(await convert(bytes('')), '');
  assert.equal(await convert(bytes('   \r\n  ')), '');
  assert.equal(await convert(Uint8Array.of(0xef, 0xbb, 0xbf, ...bytes('{\\rtf1 after a mark}'))), '<p>after a mark</p>');
  assert.equal(await convert(bytes('\r\n{\\rtf1 after blanks}')), '<p>after blanks</p>');
  assert.equal(await convert(bytes('{\\RTF1 upper}')), '<p>upper</p>');
  assert.equal(await convert(bytes('{\\rtf1')), ''); // nothing but the header
});

test('a damaged file keeps what could be read', async () => {
  const d = await sample('damaged.rtf');
  assert.match(d, /^<h1>Quarterly report<\/h1>/);
  assert.match(d, /Footnote here\./);
  for (const cut of [1, 5, 40, 200, 700, 1500, 2400]) assert.equal(typeof (await convert(read('word.rtf').subarray(0, cut))), 'string', String(cut));
  assert.equal(rtf('text}}}}}more'), '<p>text</p>'); // braces that close nothing end the document
});

test('markup in the text is text, never markup', () => {
  const h = rtf('<script>alert(1)</script> <img src=x onerror=alert(1)> &amp; "q" \\u60?img\\u62?');
  assert.equal(h, '<p>&lt;script&gt;alert(1)&lt;/script&gt; &lt;img src=x onerror=alert(1)&gt; &amp;amp; &quot;q&quot; &lt;img&gt;</p>');
  assert.equal(rtf('\\u1?\\u8?\\u11?\\u31? x'), '<p> x</p>'); // control characters are dropped
  const l = rtf('{\\field{\\*\\fldinst HYPERLINK "https://example.com/\\u62?\\u60?script"}{\\fldrslt t}}');
  assert.match(l, /href="https:\/\/example.com\/&gt;&lt;script"/); // an attribute value is escaped
});

test('raised and lowered text: \\super and \\sub, and \\up and \\dn as LibreOffice writes them', () => {
  assert.match(convertRtf(bytes('{\\rtf1 x\\super 2\\nosupersub  H{\\dn8 2}O x{\\up8 2}\\par}')), /x<sup>2<\/sup> H<sub>2<\/sub>O x<sup>2<\/sup>/);
});

test('hostile input: nesting, unclosed groups, huge numbers, binary data, truncation', () => {
  const t0 = Date.now();
  const timed = (label, f) => { const t = Date.now(); const r = f(); assert.ok(Date.now() - t < 3000, `${label} took ${Date.now() - t} ms`); return r; };
  assert.equal(timed('nested', () => convertRtf(bytes('{'.repeat(1_000_000) + 'deep text' + '}'.repeat(1_000_000)))), '<p>deep text</p>');
  assert.equal(timed('unclosed', () => convertRtf(bytes('{\\rtf1 ' + '{\\b '.repeat(1_000_000) + 'x'))), '<p><strong>x</strong></p>');
  assert.equal(timed('skipped nest', () => convertRtf(bytes('{\\rtf1 a{\\*\\x ' + '{'.repeat(1_000_000) + 'hidden}b'))), '<p>a</p>');
  assert.equal(timed('footnotes', () => convertRtf(bytes('{\\rtf1 ' + '{\\footnote '.repeat(200_000) + 'x'))).includes('footnote-1'), true);
  assert.equal(timed('picts', () => convertRtf(bytes('{\\rtf1 ' + '{\\pict\\pngblip 00'.repeat(200_000)))).length > 0, true);
  assert.equal(timed('bin', () => convertRtf(bytes('{\\rtf1 {\\pict\\pngblip\\bin999999999 abc}}'))), '<p><img alt=""></p>'.replace('<img alt="">', '<img alt="">'));
  assert.equal(timed('bin2', () => convertRtf(bytes('{\\rtf1 a\\bin2147483647 b}c'))), '<p>a</p>');
  assert.equal(timed('numbers', () => convertRtf(bytes('{\\rtf1 \\u99999999999999999999? \\fs-99999999999 \\ls99999999999 \\ilvl99999999999 \\itap99999999999 x}'))).includes('x'), true);
  assert.equal(timed('words', () => convertRtf(bytes('{\\rtf1 ' + '\\b '.repeat(1_000_000) + 'x}'))), '<p><strong>x</strong></p>');
  assert.equal(timed('cells', () => convertRtf(bytes('{\\rtf1 ' + '\\trowd\\cellx1\\pard\\intbl x\\cell\\row '.repeat(100_000) + '}'))).startsWith('<table>'), true);
  assert.equal(timed('lists', () => convertRtf(bytes('{\\rtf1 ' + '\\pard\\ls1\\ilvl0 x\\par\\pard\\ls1\\ilvl8 y\\par'.repeat(100_000) + '}'))).startsWith('<ul>'), true);
  assert.equal(timed('random', () => {
    let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    const junk = new Uint8Array(2_000_000); for (let i = 0; i < junk.length; i++) junk[i] = [92, 123, 125, 39, 42, 32, 97, 117, 98, 48, 57, 45, rnd() & 255][rnd() % 13];
    return convertRtf(junk);
  }).length >= 0, true);
  assert.ok(Date.now() - t0 < 20000);
});

// found by comparing 1,600 files that come with macOS and its programs with Apple's own converter
test('a Western font is Western in a Japanese or Mac document, not in a Hebrew one', () => {
  const f0 = '{\\fonttbl{\\f0\\fcharset0 A;}}\\f0 ';
  assert.equal(rtf(f0 + "f\\'fcr", '\\ansicpg932'), '<p>für</p>');
  assert.equal(rtf(f0 + "\\'8ato", '\\mac\\ansicpg10000'), '<p>Što</p>');
  assert.equal(rtf(f0 + "\\'f9\\'ec", '\\ansicpg1255'), '<p>של</p>');
});
test('the font named last is the one in use, also after \\dbch', () => {
  const fonts = '{\\fonttbl{\\f0\\fcharset0 A;}{\\f13\\fcharset134 B;}{\\f14\\fcharset136 C;}}';
  assert.equal(rtf(fonts + "\\loch\\af0\\hich\\af0\\dbch\\af13\\dbch\\f14 \\'a7\\'41", '\\ansicpg1252'), '<p>你</p>');
  assert.equal(rtf(fonts + "\\dbch\\af13\\f0 gro\\'df", '\\ansicpg1252'), '<p>groß</p>');
});
test('UTF-8 written as it is is read as UTF-8, and other bytes are not', () => {
  const raw = (b) => convertRtf(Uint8Array.of(...Buffer.from('{\\rtf1\\ansi\\ansicpg1252 '), ...b, 0x7d));
  assert.equal(raw(Buffer.from('שלום — é')), '<p>שלום — é</p>');
  assert.equal(raw([0x63, 0x61, 0x66, 0xe9]), '<p>café</p>');
});
test('\\plain goes back to the default font', () => {
  assert.equal(rtf("{\\fonttbl{\\f0\\fcharset0 A;}{\\f13\\fcharset134 B;}}\\f13 a \\plain gro\\'df", '\\ansicpg1252\\deff0'), '<p>a groß</p>');
});
