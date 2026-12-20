// Writes the PDF samples the UI checks use (tests/files/*.pdf), by hand, so they are small and exact:
//   document.pdf  3 pages (the third one landscape), an outline, a web link, a link to page 3, text with known words
//   long.pdf      120 pages, "Page N of 120" on each (pages are drawn only near the window)
//   locked.pdf    one page, encrypted (RC4 40-bit, the PDF 1.1 standard handler): password "markly"
//   damaged.pdf   a PDF header and nothing usable after it
// Run: node tools/make-pdf-samples.mjs
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const dir = new URL('../tests/files/', import.meta.url);
const enc = (s) => Buffer.from(s, 'latin1');

/** A PDF from objects (strings or { dict, stream }); 1-based numbers in the order given. `crypt(num, bytes)` encrypts. */
function pdf(objs, root, { trailer = '', crypt = null } = {}) {
  const parts = [enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n')], offs = [];
  let len = parts[0].length;
  const push = (b) => { parts.push(b); len += b.length; };
  objs.forEach((o, n) => {
    offs.push(len);
    push(enc(`${n + 1} 0 obj\n`));
    if (typeof o === 'string') push(enc(o));
    else {
      let data = enc(o.stream);
      if (crypt) data = crypt(n + 1, data);
      push(enc(`<< ${o.dict || ''} /Length ${data.length} >>\nstream\n`)); push(data); push(enc('\nendstream'));
    }
    push(enc('\nendobj\n'));
  });
  const x = len;
  push(enc(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`));
  push(enc(`trailer\n<< /Size ${objs.length + 1} /Root ${root} 0 R ${trailer}>>\nstartxref\n${x}\n%%EOF\n`));
  return Buffer.concat(parts);
}
const text = (lines) => lines.map(([x, y, size, s]) => `BT /F1 ${size} Tf ${x} ${y} Td (${s.replace(/[()\\]/g, '\\$&')}) Tj ET`).join('\n');

// --- document.pdf: 1 catalog, 2 pages, 3 font, 4-6 pages, 7-9 contents, 10 outlines, 11-13 outline items, 14-15 links
{
  const page = (n, w, h, content, annots = '') => `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${content} 0 R /Resources << /Font << /F1 3 0 R >> >>${annots} >>`;
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R /Outlines 10 0 R /PageMode /UseOutlines >>',
    '<< /Type /Pages /Kids [4 0 R 5 0 R 6 0 R] /Count 3 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    page(1, 612, 792, 7, ' /Annots [14 0 R 15 0 R]'),
    page(2, 612, 792, 8),
    page(3, 792, 612, 9),
    { stream: text([[72, 720, 28, 'Quarterly report'], [72, 680, 14, 'Plain text on the first page, with a link to the web:'], [72, 660, 14, 'https://example.com/'], [72, 620, 14, 'Go to the appendix'], [72, 560, 12, 'Revenue grew in every region this quarter.']]) },
    { stream: text([[72, 720, 22, 'Results'], [72, 680, 14, 'The word needle appears here once,'], [72, 660, 14, 'and a second needle on the next line.'], [72, 400, 14, 'Lower on the second page.']]) },
    { stream: text([[72, 540, 22, 'Appendix'], [72, 500, 14, 'A landscape page, wider than it is tall.'], [72, 470, 14, 'One more needle to find.']]) },
    '<< /Type /Outlines /First 11 0 R /Last 13 0 R /Count 3 >>',
    '<< /Title (Introduction) /Parent 10 0 R /Next 12 0 R /Dest [4 0 R /XYZ 0 792 0] >>',
    '<< /Title (Results) /Parent 10 0 R /Prev 11 0 R /Next 13 0 R /Dest [5 0 R /XYZ 0 792 0] >>',
    '<< /Title (Appendix) /Parent 10 0 R /Prev 12 0 R /Dest [6 0 R /XYZ 0 612 0] >>',
    '<< /Type /Annot /Subtype /Link /Rect [70 655 220 675] /Border [0 0 0] /A << /S /URI /URI (https://example.com/) >> >>',
    '<< /Type /Annot /Subtype /Link /Rect [70 615 210 635] /Border [0 0 0] /Dest [6 0 R /XYZ 0 612 0] >>',
  ];
  fs.writeFileSync(new URL('document.pdf', dir), pdf(objs, 1));
}

// --- long.pdf: 1 catalog, 2 pages, 3 font, then a page and its contents for each of 120 pages
{
  const N = 120, objs = ['<< /Type /Catalog /Pages 2 0 R >>', '', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  const kids = [];
  for (let i = 0; i < N; i++) {
    const p = 4 + 2 * i;
    kids.push(`${p} 0 R`);
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${p + 1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`);
    objs.push({ stream: text([[60, 760, 30, `Page ${i + 1} of ${N}`], [60, 720, 13, `Line marker L${i + 1}X on this page.`]]) });
  }
  objs[1] = `<< /Type /Pages /Kids [${kids.join(' ')}] /Count ${N} >>`;
  fs.writeFileSync(new URL('long.pdf', dir), pdf(objs, 1));
}

// --- locked.pdf: the standard security handler, revision 2 (40-bit RC4), user password "markly"
{
  const PAD = Buffer.from('28bf4e5e4e758a4164004e56fffa01082e2e00b6d0683e802f0ca9fe6453697a', 'hex');
  const pad = (pw) => Buffer.concat([enc(pw), PAD]).subarray(0, 32);
  const md5 = (...b) => createHash('md5').update(Buffer.concat(b)).digest();
  const rc4 = (key, data) => {
    const S = [...Array(256).keys()]; let j = 0;
    for (let i = 0; i < 256; i++) { j = (j + S[i] + key[i % key.length]) & 255; [S[i], S[j]] = [S[j], S[i]]; }
    const out = Buffer.alloc(data.length); let i = 0; j = 0;
    for (let n = 0; n < data.length; n++) { i = (i + 1) & 255; j = (j + S[i]) & 255; [S[i], S[j]] = [S[j], S[i]]; out[n] = data[n] ^ S[(S[i] + S[j]) & 255]; }
    return out;
  };
  const id = md5(enc('markly locked sample')), P = -4, p32 = Buffer.alloc(4); p32.writeInt32LE(P);
  const O = rc4(md5(pad('markly-owner')).subarray(0, 5), pad('markly'));
  const key = md5(pad('markly'), O, p32, id).subarray(0, 5);
  const U = rc4(key, PAD);
  const crypt = (num, data) => { const k = Buffer.alloc(5 + 5); key.copy(k); k.writeUIntLE(num, 5, 3); k.writeUInt16LE(0, 8); return rc4(md5(k).subarray(0, 10), data); };
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [4 0 R] /Count 1 >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 5 0 R /Resources << /Font << /F1 3 0 R >> >> >>',
    { stream: text([[72, 700, 26, 'Secret page'], [72, 660, 14, 'Only readers with the password see this.']]) },
    `<< /Filter /Standard /V 1 /R 2 /O <${O.toString('hex')}> /U <${U.toString('hex')}> /P ${P} >>`,
  ];
  fs.writeFileSync(new URL('locked.pdf', dir), pdf(objs, 1, { crypt, trailer: `/Encrypt 6 0 R /ID [<${id.toString('hex')}> <${id.toString('hex')}>] ` }));
}

fs.writeFileSync(new URL('damaged.pdf', dir), enc('%PDF-1.7\n1 0 obj\n<< /Type /Catalog /Pages 2 0 R\nthis is not a PDF any more\n'));
console.log('wrote document.pdf, long.pdf, locked.pdf, damaged.pdf');
