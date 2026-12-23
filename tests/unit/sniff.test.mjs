import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { zipSync } from 'fflate';
import { sniffBytes, sniffText } from '../../src/sniff.js';
import { fileType } from '../../src/filetypes.js';

const F = (n) => new Uint8Array(fs.readFileSync(new URL(`../files/${n}`, import.meta.url))).subarray(0, 4096);
const B = (s, ...rest) => Uint8Array.from([...[...s].map((c) => c.charCodeAt(0)), ...rest, ...new Array(300).fill(0)]);
const kind = (b, name) => sniffBytes(b, name).ext;

test('documents are known by their contents, whatever their name', () => {
  for (const [f, ext] of [['word.docx', 'docx'], ['book.xlsx', 'xlsx'], ['deck.pptx', 'pptx'], ['open.ods', 'ods'], ['small.odp', 'odp'], ['word.rtf', 'rtf']]) {
    assert.equal(kind(F(f), 'no-extension'), ext, f);
    assert.equal(kind(F(f), 'renamed.txt'), ext, f);
  }
  assert.equal(kind(F('old.xls'), 'old.xls'), 'xls');
});

test('pictures, sound and video', () => {
  for (const [head, ext] of [['\x89PNG\r\n\x1a\n', 'png'], ['\xff\xd8\xff\xe0', 'jpg'], ['GIF89a', 'gif'], ['RIFF\0\0\0\0WEBPVP8 ', 'webp'], ['RIFF\0\0\0\0WAVEfmt ', 'wav'],
    ['\0\0\0\x1cftypavif', 'avif'], ['\0\0\0\x1cftypheic', 'heic'], ['\0\0\0\x20ftypisom', 'mp4'], ['\0\0\0\x14ftypqt  ', 'mov'], ['\0\0\0\x20ftypM4A ', 'm4a'],
    ['ID3\x04', 'mp3'], ['\xff\xfb\x90\x64', 'mp3'], ['\xff\xf1\x50\x80', 'aac'], ['fLaC', 'flac'], ['OggS', 'ogg'], ['\x1aE\xdf\xa3\x01\0\0webm', 'webm'], ['\x1aE\xdf\xa3\x01\0\0matroska', 'mkv']]) assert.equal(kind(B(head), 'x'), ext, ext);
  for (const [head, label] of [['\0\0\0\x20ftypisom', 'Video'], ['ID3\x04', 'Audio'], ['RIFF\0\0\0\0WAVEfmt ', 'Audio']]) { const f = sniffBytes(B(head), 'x'); assert.deepEqual([f.label, f.program, /VLC/.test(f.apps)], [label, false, true]); }
});

test('what Markly can’t show gets a name and a program to open it with', () => {
  const psd = sniffBytes(B('8BPS\0\x01'), 'poster');
  assert.equal(psd.label, 'Photoshop document'); assert.match(psd.apps, /Photoshop/);
  assert.equal(sniffBytes(B('%PDF-1.7'), 'a.pdf').label, 'PDF');
  assert.equal(kind(B('%PDF-1.5'), 'logo.ai'), 'ai');
  assert.equal(kind(B('II*\0'), 'shot.nef'), 'nef');
  assert.equal(kind(B('II*\0'), 'scan'), 'tiff');
  assert.equal(kind(B('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'), 'letter.doc'), 'doc');
  assert.equal(sniffBytes(B('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1'), 'letter').label, 'Office 97–2003 document');
  assert.equal(kind(zipSync({ 'a.txt': new Uint8Array(3) }), 'stuff'), 'zip');
  assert.equal(kind(zipSync({ 'document.json': new Uint8Array(3) }), 'ui.sketch'), 'sketch');
  assert.equal(kind(zipSync({ 'Index/Document.iwa': new Uint8Array(3) }), 'plan.numbers'), 'numbers');
  assert.equal(sniffBytes(B('\x01\x02\x03'), 'data.qqq').label, 'QQQ file');
  assert.equal(sniffBytes(B('\x01\x02\x03'), 'data').unknown, true);
});

test('programs are marked, so they are never offered to be opened', () => {
  for (const [head, name] of [['MZ\x90', 'setup'], ['\x7fELF', 'tool'], ['\xcf\xfa\xed\xfe', 'tool'], ['\xca\xfe\xba\xbe\0\0\0\x02', 'tool'], ['\xca\xfe\xba\xbe\0\0\0\x41', 'A'], ['PK\x03\x04', 'app.jar'], ['\0\0', 'x.dmg']]) assert.equal(sniffBytes(B(head), name).program, true, name);
  assert.equal(sniffBytes(B('%PDF-'), 'a').program, false);
});

test('text without a telling name', () => {
  for (const [text, ext] of [
    ['#!/usr/bin/env python3\nprint(1)\n', 'py'], ['#!/bin/bash\necho\n', 'sh'], ['#!/usr/bin/env node\n', 'js'], ['#!/opt/thing\n', null],
    ['{"a": 1}', 'json'], ['[1, 2, 3]', 'json'], ['{\n  "a": [1]\n}\n', 'json'], ['{"a":1}\n{"a":2}\n', 'jsonl'], ['{not json}', null], ['{\n  "a": 1,\n', null],
    ['[core]\n\tbare = false\n', 'ini'], ['<!DOCTYPE html>\n<p>', 'html'], ['<?xml version="1.0"?>\n<!-- x --><svg xmlns="x">', 'svg'], ['<?xml version="1.0"?><a/>', 'xml'], ['<svg width="1">', 'svg'],
    ['---\nname: x\n', 'yaml'], ['---\ntitle: x\n---\n\n# Hi\n', 'md'], ['# Title\n\nSee [this](https://a.b) and\n', 'md'], ['# just a comment\nkey = 1\n', null],
    ['diff --git a/x b/x\n', 'diff'], ['%PDF-1.4\n1 0 obj\n', 'pdf'], ['{\\rtf1 hi}', 'rtf'], ['[note] a line\nanother\n', null], ['Dear Dana,\n', null], ['', null], ['שלום עולם\n', null],
  ]) assert.equal(sniffText(text), ext, JSON.stringify(text));
});

test('every answer that Markly can show is a type it knows', () => {
  for (const ext of ['py', 'sh', 'js', 'rb', 'pl', 'php', 'lua', 'ps1', 'r', 'groovy', 'json', 'jsonl', 'ini', 'html', 'svg', 'xml', 'plist', 'rss', 'atom', 'kml', 'gpx', 'yaml', 'md', 'diff', 'ics', 'vcf', 'rtf']) assert.ok(fileType('x.' + ext), ext);
});
