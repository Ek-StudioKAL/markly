// A guard to run before any zip-based file (Word, Excel, PowerPoint, EPUB, …) is unpacked. Loaded
// lazily, only by the viewers of those formats (office.js).
//
// A zip bomb is a small file that expands to gigabytes. The guard works in two steps and never keeps
// what it inflates:
//   1. `inspectZip` reads the central directory (the list at the end of the file) and refuses the
//      file when it holds too many entries or declares too much data. Nothing is inflated: this is
//      instant, whatever the file declares.
//   2. `verifyZip` inflates every entry once into nothing, counting the bytes, and stops at the first
//      entry that produces more than it declared (or the total limit). A file whose headers lie
//      about their sizes is caught here, before the library that really unpacks it (mammoth's own
//      zip reader) is let near it. Memory stays at one small chunk.
// `guardZip` does both. Failures are `ZipError`s with a `code`, for office.js to put into words:
//   notzip, ole (an old or password-protected Office file), encrypted, damaged, unsupported,
//   toomany, toobig.
import { Inflate } from 'fflate';

export const DEFAULT_LIMITS = {
  maxEntries: 5000,
  maxTotal: 200 * 1024 * 1024, // all entries together, once expanded
  maxEntry: 100 * 1024 * 1024, // one entry, once expanded
};

export class ZipError extends Error {
  constructor(code, message = code) { super(message); this.name = 'ZipError'; this.code = code; }
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const u64 = (b, o) => u32(b, o) + u32(b, o + 4) * 4294967296; // exact up to 2^53, far above any limit
const OLE = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

export const isZip = (b) => b[0] === 0x50 && b[1] === 0x4b;

/** Reads the central directory. Returns [{ name, method, csize, usize, offset }]. Inflates nothing. */
export function inspectZip(bytes, limits = {}) {
  const { maxEntries, maxTotal, maxEntry } = { ...DEFAULT_LIMITS, ...limits };
  const n = bytes.length;
  if (OLE.every((c, i) => bytes[i] === c)) throw new ZipError('ole');
  if (n < 22 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) throw new ZipError('notzip');
  // end of central directory record: the last 22 bytes, or before a comment of up to 64 KB
  let eocd = -1;
  for (let i = n - 22, stop = Math.max(0, n - 22 - 65535); i >= stop; i--) {
    if (bytes[i] === 0x50 && u32(bytes, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new ZipError('damaged', 'no central directory');
  let count = u16(bytes, eocd + 10), cdSize = u32(bytes, eocd + 12), cdOffset = u32(bytes, eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) { // zip64
    const loc = eocd - 20;
    if (loc < 0 || u32(bytes, loc) !== 0x07064b50) throw new ZipError('damaged', 'zip64 locator');
    const rec = u64(bytes, loc + 8);
    if (rec + 56 > n || u32(bytes, rec) !== 0x06064b50) throw new ZipError('damaged', 'zip64 record');
    count = u64(bytes, rec + 32); cdSize = u64(bytes, rec + 40); cdOffset = u64(bytes, rec + 48);
  }
  if (count > maxEntries) throw new ZipError('toomany', `${count} entries`);
  if (cdOffset + cdSize > n) throw new ZipError('damaged', 'central directory out of range');
  const entries = [];
  let total = 0, p = cdOffset;
  for (let i = 0; i < count; i++) {
    if (p + 46 > n || u32(bytes, p) !== 0x02014b50) throw new ZipError('damaged', 'bad central directory entry');
    const flags = u16(bytes, p + 8), method = u16(bytes, p + 10);
    let csize = u32(bytes, p + 20), usize = u32(bytes, p + 24), offset = u32(bytes, p + 42);
    const nameLen = u16(bytes, p + 28), extraLen = u16(bytes, p + 30), commentLen = u16(bytes, p + 32);
    const extra = p + 46 + nameLen;
    if (extra + extraLen > n) throw new ZipError('damaged', 'entry out of range');
    if (flags & 1) throw new ZipError('encrypted');
    if (usize === 0xffffffff || csize === 0xffffffff || offset === 0xffffffff) { // sizes held in the zip64 extra field
      for (let e = extra; e + 4 <= extra + extraLen;) {
        const id = u16(bytes, e), len = u16(bytes, e + 2);
        if (id === 1) {
          let q = e + 4;
          if (usize === 0xffffffff) { usize = u64(bytes, q); q += 8; }
          if (csize === 0xffffffff) { csize = u64(bytes, q); q += 8; }
          if (offset === 0xffffffff) offset = u64(bytes, q);
          break;
        }
        e += 4 + len;
      }
    }
    if (method !== 0 && method !== 8) throw new ZipError('unsupported', `method ${method}`);
    if (usize > maxEntry) throw new ZipError('toobig', `entry of ${usize} bytes`);
    total += usize;
    if (total > maxTotal) throw new ZipError('toobig', `${total} bytes in all`);
    entries.push({ name: new TextDecoder().decode(bytes.subarray(p + 46, extra)), method, csize, usize, offset });
    p = extra + extraLen + commentLen;
  }
  return entries;
}

/** The bytes of an entry as the file has them (deflated when `method` is 8), or null when they aren't there. */
export function dataOf(bytes, { offset: h, csize }) {
  if (h + 30 > bytes.length || u32(bytes, h) !== 0x04034b50) return null;
  const start = h + 30 + u16(bytes, h + 26) + u16(bytes, h + 28);
  return start + csize > bytes.length ? null : bytes.subarray(start, start + csize);
}

const CHUNK = 64 * 1024;
/** Inflates every entry into nothing and checks each against what it declared. */
export function verifyZip(bytes, entries, limits = {}) {
  const { maxTotal } = { ...DEFAULT_LIMITS, ...limits };
  let total = 0;
  for (const e of entries) {
    const data = dataOf(bytes, e);
    if (!data) throw new ZipError('damaged', `data of ${e.name}`);
    if (e.method === 0) {
      if (e.csize !== e.usize) throw new ZipError('damaged', `size of ${e.name}`);
      total += e.usize;
    } else {
      let out = 0;
      const inf = new Inflate((chunk) => {
        out += chunk.length; total += chunk.length;
        if (out > e.usize) throw new ZipError('toobig', `${e.name} expands beyond its declared size`);
        if (total > maxTotal) throw new ZipError('toobig', 'more than the total limit when expanded');
      });
      try {
        for (let i = 0; i < data.length; i += CHUNK) inf.push(data.subarray(i, i + CHUNK), i + CHUNK >= data.length);
        if (!data.length) inf.push(data, true);
      } catch (err) {
        if (err instanceof ZipError) throw err;
        throw new ZipError('damaged', `${e.name}: ${err.message || err}`);
      }
      if (out !== e.usize) throw new ZipError('damaged', `${e.name} is shorter than declared`);
    }
    if (total > maxTotal) throw new ZipError('toobig', 'more than the total limit');
  }
}

/** Both steps. Returns the entries; throws a ZipError when the file must not be unpacked. */
export function guardZip(bytes, limits = {}) {
  const entries = inspectZip(bytes, limits);
  verifyZip(bytes, entries, limits);
  return entries;
}
