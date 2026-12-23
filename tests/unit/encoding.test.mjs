import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { decodeBytes, legacy } from '../../src/encoding.js';

const F = (n) => new Uint8Array(fs.readFileSync(new URL(`../files/${n}`, import.meta.url)));
const B = (...x) => Uint8Array.from(x);

test('Hebrew in Windows-1255 is detected and decoded', () => {
  assert.deepEqual(decodeBytes(B(0xF9, 0xEC, 0xE5, 0xED)), { content: 'שלום', encoding: 'Windows-1255' });
  const t = decodeBytes(F('win1255.txt'));
  assert.equal(t.encoding, 'Windows-1255');
  assert.ok(t.content.startsWith('שלום עולם\nזה קובץ'));
  const c = decodeBytes(F('win1255.csv'));
  assert.equal(c.encoding, 'Windows-1255');
  assert.equal(c.content, 'שם,עיר,ציון\nדנה,תל אביב,90\n');
  assert.equal(decodeBytes(B(0x61, 0x2C, 0xF9, 0xEC, 0xE5, 0xED, 0x2C, 0x93, 0x78, 0x94, 0x2C, 0xA4)).encoding, 'Windows-1255');
});

test('Western text in Windows-1252', () => {
  assert.deepEqual(decodeBytes(F('win1252.txt')), { content: 'Café crème brûlée, naïve façade.\n', encoding: 'Windows-1252' });
  assert.equal(decodeBytes(B(...Buffer.from('P'), 0xE4, 0xE4, 0x20, 0x68, 0x79, 0x76, 0xE4)).encoding, 'Windows-1252'); // Finnish, not Hebrew
  assert.equal(decodeBytes(B(0x78, 0xF9, 0xEC, 0x79, 0x20, 0x7A)).encoding, 'Windows-1252');
  assert.equal(decodeBytes(B(0x6E, 0x61, 0xEF, 0x76, 0x65, 0x20, 0x93, 0x71, 0x94)).encoding, 'Windows-1252');
});

test('short two-letter Hebrew word is Hebrew; undefined or dense bytes are not guessed', () => {
  assert.equal(decodeBytes(B(0xF9, 0xEC)).encoding, 'Windows-1255');
  assert.equal(decodeBytes(B(0x61, 0x62, 0x81, 0xFF)).encoding, null);
  assert.equal(legacy(Uint8Array.from([0x82, 0xA0, 0x82, 0xA2, 0x82, 0xA4, 0x82, 0xA6].concat([0x82, 0xA0, 0x82, 0xA2, 0x82, 0xA4, 0x82, 0xA6], [0x82, 0xA0, 0x82, 0xA2, 0x82, 0xA4, 0x82, 0xA6]))), null);
});

test('valid UTF-8 and UTF-16 decode as before', () => {
  assert.deepEqual(decodeBytes(Buffer.from('שלום עולם')), { content: 'שלום עולם', encoding: null });
  assert.deepEqual(decodeBytes(Buffer.from('plain')), { content: 'plain', encoding: null });
  assert.deepEqual(decodeBytes(B(0xEF, 0xBB, 0xBF, 0x62, 0x6F, 0x6D)), { content: 'bom', encoding: null });
  assert.deepEqual(decodeBytes(B(0xFF, 0xFE, 0x68, 0, 0x69, 0)), { content: 'hi', encoding: 'UTF-16 LE' });
  assert.deepEqual(decodeBytes(B(0xFE, 0xFF, 0, 0x68, 0, 0x69)), { content: 'hi', encoding: 'UTF-16 BE' });
  const u16 = decodeBytes(F('utf16.txt'));
  assert.equal(u16.encoding, 'UTF-16 LE');
  assert.equal(u16.content, new TextDecoder('utf-16le').decode(F('utf16.txt')));
});

test('a UTF-8 file with a stray bad byte stays UTF-8', () => {
  const r = decodeBytes(F('utf8-stray.txt'));
  assert.equal(r.encoding, null);
  assert.ok(r.content.startsWith('שלום עולם, שלום עולם') && r.content.includes('bad \ufffd byte'));
});
