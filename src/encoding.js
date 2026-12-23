// Text decoding for the browser build (dev and test servers). Mirrors `decode_named` in src-tauri/src/main.rs:
// UTF-16 with a byte-order mark, valid UTF-8, and for anything else a conservative guess between
// Windows-1255 (Hebrew) and Windows-1252 (Western). The file itself is never changed.
const H = (b) => b >= 0xE0 && b <= 0xFA, A = (b) => /[A-Za-z]/.test(String.fromCharCode(b));
// Bytes each encoding leaves undefined (above 0x7F).
const U55 = new Set([0x81, 0x8A, 0x8C, 0x8D, 0x8E, 0x8F, 0x90, 0x9A, 0x9C, 0x9D, 0x9E, 0x9F, 0xD9, 0xDA, 0xDB, 0xDC, 0xDD, 0xDE, 0xDF, 0xFB, 0xFC, 0xFF]);
const U52 = new Set([0x81, 0x8D, 0x8F, 0x90, 0x9D]);

// Only called for bytes that are not valid UTF-8 (so there is at least one high byte).
export function legacy(b) {
  const high = b.filter((x) => x > 127).length;
  let hebrew = 0, latin = 0;
  for (let i = 0; i < b.length;) {
    if (!H(b[i])) { i++; continue; }
    const s = i;
    while (i < b.length && H(b[i])) i++;
    if ((s > 0 && A(b[s - 1])) || (i < b.length && A(b[i]))) latin += i - s;
    else if (i - s >= 2) hebrew += i - s;
  }
  const ok = (u) => !b.some((x) => u.has(x));
  if (hebrew >= 2 && (!latin || (hebrew >= 3 && hebrew >= 2 * latin)) && ok(U55)) return 'Windows-1255';
  if ((high * 3 <= b.length || b.length < 16) && ok(U52)) return 'Windows-1252';
  return null;
}

/** 'le' or 'be' for UTF-16 text with no byte-order mark: every other byte is NUL, the rest plain letters. */
function bareUtf16(b) {
  const h = b.subarray(0, Math.min(b.length, 8192) & ~1);
  if (h.length < 8) return null;
  const all = (at, ok) => { for (let i = at; i < h.length; i += 2) if (!ok(h[i])) return false; return true; };
  const nul = (c) => c === 0, letter = (c) => c === 9 || c === 10 || c === 13 || (c >= 0x20 && c <= 0x7e);
  return all(1, nul) && all(0, letter) ? 'le' : all(0, nul) && all(1, letter) ? 'be' : null;
}
/** NUL bytes near the start mean that a file isn't text, unless it is UTF-16. */
export const isBinary = (b) => !((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff)) && b.subarray(0, 8192).includes(0) && !bareUtf16(b);

/** { content, encoding } for the bytes of a file; `encoding` is null for plain UTF-8. */
export function decodeBytes(b) {
  const bare = bareUtf16(b), le = bare === 'le' || (b[0] === 0xff && b[1] === 0xfe), be = bare === 'be' || (b[0] === 0xfe && b[1] === 0xff);
  if (le || be) return { content: new TextDecoder(le ? 'utf-16le' : 'utf-16be').decode(b), encoding: le ? 'UTF-16 LE' : 'UTF-16 BE' };
  const text = new TextDecoder('utf-8').decode(b);
  if (!text.includes('\ufffd')) return { content: text, encoding: null };
  const bad = text.split('\ufffd').length - 1, multi = [...text.replace(/[\x00-\x7f\ufffd]/g, '')].length;
  const enc = multi < 3 * bad && legacy(b);
  return enc ? { content: new TextDecoder(enc.toLowerCase()).decode(b), encoding: enc } : { content: text, encoding: null };
}
