import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { inspectZip, verifyZip, guardZip, ZipError, DEFAULT_LIMITS } from '../../src/zipguard.js';

const dv = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
/** Offset of the first central directory entry of a zip made by zipSync (no comment, one disk). */
const cdStart = (z) => dv(z).getUint32(z.length - 22 + 16, true);
const code = (fn) => { try { fn(); } catch (e) { assert.ok(e instanceof ZipError, String(e)); return e.code; } return null; };

const small = () => zipSync({ 'a.txt': strToU8('hello '.repeat(200)), 'word/document.xml': strToU8('<w:document/>') });

test('a normal zip is listed and verified', () => {
  const entries = guardZip(small());
  assert.deepEqual(entries.map((e) => e.name), ['a.txt', 'word/document.xml']);
  assert.equal(entries[0].usize, 1200);
});

test('not a zip: other files, empty files, old Office files', () => {
  assert.equal(code(() => inspectZip(strToU8('just some text, long enough to pass the length check'))), 'notzip');
  assert.equal(code(() => inspectZip(new Uint8Array(0))), 'notzip');
  const ole = new Uint8Array(512); ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  assert.equal(code(() => inspectZip(ole)), 'ole'); // .doc, or a password-protected .docx
});

test('a truncated zip is damaged', () => {
  const z = small();
  assert.equal(code(() => inspectZip(z.subarray(0, z.length - 30))), 'damaged');
  assert.equal(code(() => inspectZip(z.subarray(0, 200))), 'damaged');
});

test('declared sizes are refused before anything is inflated, in well under 100 ms', () => {
  const z = small();
  dv(z).setUint32(cdStart(z) + 24, 2 * 1024 * 1024 * 1024, true); // the entry now "expands to 2 GB"
  const t0 = performance.now();
  assert.equal(code(() => guardZip(z)), 'toobig');
  assert.ok(performance.now() - t0 < 100);
});

test('a real bomb: 240 MB of zeros in a few hundred KB', () => {
  const zeros = new Uint8Array(80 * 1024 * 1024);
  const z = zipSync({ a: zeros, b: zeros, c: zeros }, { level: 1 });
  assert.ok(z.length < 2 * 1024 * 1024, `${z.length} bytes`);
  const t0 = performance.now();
  assert.equal(code(() => guardZip(z)), 'toobig');
  assert.ok(performance.now() - t0 < 100);
  assert.equal(code(() => inspectZip(zipSync({ a: new Uint8Array(110 * 1024 * 1024) }, { level: 1 }))), 'toobig'); // one entry over the entry limit
  // the same entries are fine when the limits allow them
  assert.equal(guardZip(z, { maxTotal: 300 * 1024 * 1024 }).length, 3);
});

test('a header that understates its size is caught while inflating', () => {
  const z = zipSync({ 'a.txt': new Uint8Array(1024 * 1024) }, { level: 1 });
  dv(z).setUint32(cdStart(z) + 24, 1000, true); // says 1000 bytes, holds 1 MB
  const entries = inspectZip(z); // the declared numbers look fine
  assert.equal(entries[0].usize, 1000);
  assert.equal(code(() => verifyZip(z, entries)), 'toobig');
});

test('a header that overstates its size is damaged', () => {
  const z = zipSync({ 'a.txt': strToU8('x'.repeat(5000)) });
  dv(z).setUint32(cdStart(z) + 24, 9000, true);
  assert.equal(code(() => guardZip(z)), 'damaged');
});

test('too many entries', () => {
  const files = {};
  for (let i = 0; i <= DEFAULT_LIMITS.maxEntries; i++) files[`f${i}`] = new Uint8Array(0);
  assert.equal(code(() => guardZip(zipSync(files))), 'toomany');
  delete files.f0;
  assert.equal(guardZip(zipSync(files)).length, DEFAULT_LIMITS.maxEntries);
});

test('password-protected entries are recognised', () => {
  const z = small();
  const at = cdStart(z) + 8;
  dv(z).setUint16(at, dv(z).getUint16(at, true) | 1, true);
  assert.equal(code(() => inspectZip(z)), 'encrypted');
});

test('damaged compressed data is reported, not thrown as a raw error', () => {
  const z = zipSync({ 'a.txt': strToU8('hello world '.repeat(500)) });
  for (let i = 40; i < 60; i++) z[i] = 0xff; // inside the deflate stream
  assert.equal(code(() => guardZip(z)), 'damaged');
});

test('zip64 sizes are read from the extra field', () => {
  const name = strToU8('big.bin');
  const local = new Uint8Array(30 + name.length + 4);
  const l = dv(local);
  l.setUint32(0, 0x04034b50, true); l.setUint16(26, name.length, true); l.setUint16(28, 0, true);
  local.set(name, 30);
  const extra = new Uint8Array(20); const e = dv(extra);
  e.setUint16(0, 1, true); e.setUint16(2, 16, true); e.setBigUint64(4, 5n * 1024n * 1024n * 1024n, true); e.setBigUint64(12, 4n, true); // 5 GB, 4 stored
  const cd = new Uint8Array(46 + name.length + extra.length); const c = dv(cd);
  c.setUint32(0, 0x02014b50, true); c.setUint16(10, 0, true);
  c.setUint32(20, 0xffffffff, true); c.setUint32(24, 0xffffffff, true); c.setUint16(28, name.length, true); c.setUint16(30, extra.length, true); c.setUint32(42, 0, true);
  cd.set(name, 46); cd.set(extra, 46 + name.length);
  const eocd = new Uint8Array(22); const o = dv(eocd);
  o.setUint32(0, 0x06054b50, true); o.setUint16(8, 1, true); o.setUint16(10, 1, true); o.setUint32(12, cd.length, true); o.setUint32(16, local.length + 4, true);
  const z = new Uint8Array(local.length + 4 + cd.length + 22);
  z.set(local, 0); z.set(cd, local.length + 4); z.set(eocd, local.length + 4 + cd.length);
  assert.equal(code(() => inspectZip(z)), 'toobig');
});
