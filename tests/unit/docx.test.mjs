import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import mammoth from 'mammoth';
import { OPTIONS } from '../../src/docx.js';
import { guardZip, inspectZip, ZipError } from '../../src/zipguard.js';

// Samples built by tools/make-docx-samples.mjs. Node's mammoth takes `buffer`; the browser's (what
// src/docx.js passes) takes `arrayBuffer`: the same converter and options.
const read = (name) => new Uint8Array(fs.readFileSync(new URL(`../files/${name}`, import.meta.url)));
const html = async (name) => (await mammoth.convertToHtml({ buffer: Buffer.from(read(name)) }, OPTIONS)).value;
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ZipError, String(e)); return e.code; } return null; };

test('the samples pass the zip guard, or are refused for the right reason', () => {
  for (const f of ['word.docx', 'hebrew.docx', 'macro.docm']) assert.ok(guardZip(read(f)).length >= 6, f);
  assert.equal(code(() => inspectZip(read('damaged.docx'))), 'damaged');
  assert.equal(code(() => inspectZip(read('password.docx'))), 'ole');
  assert.equal(code(() => inspectZip(read('data.csv'))), 'notzip');
});

test('mammoth gives headings, lists, tables, formatting, images, footnotes', async () => {
  const h = await html('word.docx');
  assert.match(h, /<h1>Quarterly report<\/h1>/);
  assert.match(h, /<h2>Highlights<\/h2>/);
  assert.match(h, /<ul><li>First bullet<ul><li>Nested bullet<\/li><\/ul><\/li><li>Second bullet<\/li><\/ul>/);
  assert.match(h, /<ol><li>First step<\/li><li>Second step<\/li><\/ol>/);
  assert.match(h, /<strong>bold<\/strong>.*<em>italic<\/em>.*<u>underlined<\/u>.*<s>struck out<\/s>/);
  assert.match(h, /<table><thead><tr><th><p><strong>Region<\/strong><\/p><\/th>/);
  assert.match(h, /<img alt="A teal banner" src="data:image\/png;base64,/);
  assert.match(h, /<sup><a href="#footnote-1" id="footnote-ref-1">\[1\]<\/a><\/sup>/);
  assert.match(h, /<blockquote>A quotation\.<\/blockquote>/);
});

test('mammoth does not sanitize: the hostile links are still there for Markly to remove', async () => {
  const h = await html('word.docx');
  assert.match(h, /<a href="javascript:alert\(document\.domain\)">/); // the reason for the sanitizer (src/render.js sanitizeDoc)
  assert.match(h, /<a href="file:\/\/\/etc\/passwd">/);
  assert.match(h, /<a href="other\.docx">/);
});

test('mammoth drops the right-to-left direction; the Hebrew text survives', async () => {
  const h = await html('hebrew.docx');
  assert.doesNotMatch(h, /dir=/); // office.js puts the directions back
  assert.match(h, /<h1>דוח רבעוני<\/h1>/);
  assert.match(h, /<ul><li>הפריט הראשון<\/li>/);
  assert.match(h, /<td><p>צפון<\/p><\/td>/);
  assert.match(h, /<p>This paragraph is English/);
});

test('a .docm converts like a .docx; its macros are not part of the output', async () => {
  const h = await html('macro.docm');
  assert.match(h, /<h1>Quarterly report<\/h1>/);
  assert.doesNotMatch(h, /vba/i);
});
