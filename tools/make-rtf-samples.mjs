// Writes the small Rich Text samples in tests/files (word.rtf, hebrew.rtf, plain.rtf, damaged.rtf,
// disguised.rtf), so the files can be rebuilt and read. They are written here by hand, the way Word
// writes them (code page escapes, style sheet, list table, \rtlpar and \rtlch for Hebrew): only the
// parts Markly's viewer reads. tests/files/textedit.rtf is different: macOS `textutil` made it from a
// small HTML file (headings, lists, a table, Hebrew, links), to check against a real writer:
//   textutil -convert rtf -output textedit.rtf sample.html
// The oversized and hostile files the tests need are made when they run and never kept.
//   node tools/make-rtf-samples.mjs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/files');
const write = (name, data) => { fs.writeFileSync(path.join(OUT, name), data); console.log(name, data.length, 'bytes'); };

// a 24 x 16 PNG: teal with a white stripe (as in make-docx-samples.mjs)
function png() {
  const w = 24, h = 16;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1);
    const c = y >= 6 && y < 10 ? [255, 255, 255] : [31, 143, 125];
    raw[o + 1 + x * 3] = c[0]; raw[o + 2 + x * 3] = c[1]; raw[o + 3 + x * 3] = c[2];
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const hex = (b) => b.toString('hex').replace(/(.{64})/g, '$1\n');

// Hebrew letters as Word writes them in a Hebrew document: \'xx bytes of Windows-1255.
const rev = new Map();
{ const d = new TextDecoder('windows-1255'); for (let b = 128; b < 256; b++) rev.set(d.decode(Uint8Array.of(b)), b); }
const he = (s) => [...s].map((c) => (rev.has(c) ? `\\'${rev.get(c).toString(16)}` : c)).join('');

const LIST = `{\\*\\listtable{\\list\\listtemplateid1{\\listlevel\\levelnfc23\\levelstartat1{\\leveltext\\'01\\'b7;}{\\levelnumbers;}\\f1}{\\listlevel\\levelnfc23\\levelstartat1{\\leveltext\\'01o;}{\\levelnumbers;}\\f2}\\listid101}
{\\list\\listtemplateid2{\\listlevel\\levelnfc0\\levelstartat1{\\leveltext\\'02\\'00.;}{\\levelnumbers\\'01;}}\\listid102}}
{\\*\\listoverridetable{\\listoverride\\listid101\\listoverridecount0\\ls1}{\\listoverride\\listid102\\listoverridecount0\\ls2}}`;

// ---------------------------------------------------------------- English, as Word writes it
const english = String.raw`{\rtf1\ansi\ansicpg1252\deff0\nouicompat\deflang1033{\fonttbl{\f0\fswiss\fcharset0 Calibri;}{\f1\fnil\fcharset2 Symbol;}{\f2\fnil\fcharset0 Courier New;}}
{\colortbl ;\red0\green0\blue255;}
{\*\generator Riched20 10.0.19041}{\info{\title Hidden title}{\author Test Author}}
{\stylesheet{\s0\snext0 Normal;}{\s1\sbasedon0\snext0\outlinelevel0\b\fs32 heading 1;}{\s2\sbasedon0\snext0\outlinelevel1\b\fs26 heading 2;}{\s3\sbasedon0\snext0 Quote;}}
${LIST}
{\header\pard Header text that is never shown\par}
\viewkind4\uc1
\pard\sa200\sl276\slmult1\f0\fs22\lang9 {\pard\s1\sa120\f0\fs32 Quarterly report\par}
\pard\sa200 Plain paragraph with \b bold\b0 , \i italic\i0 , \ul underlined\ulnone , \strike struck\strike0  and H{\sub 2}O, x{\super 2}.\par
\pard\s2 Highlights\par
\pard{\pntext\f1\'b7\tab}{\*\pn\pnlvlblt\pnf1\pnindent360{\pntxtb\'b7}}\fi-360\li720 Legacy bullet\par
\pard\ls1\ilvl0\fi-360\li720{\listtext\f1\'b7\tab}First bullet\par
\pard\ls1\ilvl1\fi-360\li1440{\listtext\f2 o\tab}Nested bullet\par
\pard\ls1\ilvl0\fi-360\li720{\listtext\f1\'b7\tab}Second bullet\par
\pard\ls2\ilvl0\fi-360\li720{\listtext 1.\tab}First step\par
\pard\ls2\ilvl0\fi-360\li720{\listtext 2.\tab}Second step\par
\pard\s2 Numbers\par
\trowd\trgaph108\trleft-108\clbrdrt\brdrs\cellx2400\clbrdrt\brdrs\cellx4800\clbrdrt\brdrs\cellx7200\pard\intbl\b Region\cell Q1\cell Q2\cell\row
\trowd\trgaph108\trleft-108\clbrdrt\brdrs\cellx2400\clbrdrt\brdrs\cellx4800\clbrdrt\brdrs\cellx7200\pard\intbl\b0 North\cell 1,200\cell 1,350\cell\row
\trowd\trgaph108\trleft-108\clmgf\cellx2400\clmrg\cellx4800\cellx7200\pard\intbl South and east, merged\cell\cell 950\cell\row
\pard\par
\pard\s2 Links\par
\pard {\field{\*\fldinst{HYPERLINK "https://example.com/report"}}{\fldrslt{\cf1\ul Example}}} and {\field{\*\fldinst HYPERLINK "mailto:team@example.com"}{\fldrslt Write to us}}.\par
\pard {\field{\*\fldinst{HYPERLINK "javascript:alert(document.domain)"}}{\fldrslt Click for a surprise}}, {\field{\*\fldinst{HYPERLINK "file:///etc/passwd"}}{\fldrslt A local file}} and {\field{\*\fldinst{HYPERLINK \\l "top"}}{\fldrslt Back to the top}}.\par
\pard\s2 Other things\par
\pard Footnote here.{\super\chftn}{\footnote\pard\plain\s0 {\super\chftn} The text of the note.} The sentence goes on.\par
\pard Visible{\v hidden words}text, and {\deleted removed words}kept words.\par
\pard Unicode: caf\'e9 \u8364?5, a pair of surrogates \u-10179?\u-8704?, and \u1488?\u1489?.\par
\pard Quotes: \lquote one\rquote  \ldblquote two\rdblquote  \emdash  \endash  \bullet  non\~breaking and a line\line break.\par
\pard A picture: {\pict\pngblip\picw24\pich16\picwgoal360\pichgoal240
${hex(png())}}\par
\pard A drawing that is not shown: {\pict\wmetafile8\picw10\pich10 0102030405060708}\par
\pard An object: {\object\objemb{\*\objclass Excel.Sheet.8}{\*\objdata 0123456789abcdef}{\result The result of the object}}.\par
\pard {\*\unknowndest This is skipped}After an unknown group.\par
}`;
write('word.rtf', Buffer.from(english, 'latin1'));

// ---------------------------------------------------------------- Hebrew, as Word writes it (Windows-1255)
const rt = (t, extra = '') => `{\\rtlch\\fcs1 \\af0${extra} \\ltrch\\fcs0 \\lang1037\\langfe1033 ${he(t)}}`;
const hebrew = String.raw`{\rtf1\ansi\ansicpg1255\deff0\nouicompat\deflang1037{\fonttbl{\f0\fswiss\fcharset177 Arial;}{\f1\fnil\fcharset2 Symbol;}}
{\colortbl ;\red0\green0\blue255;}
{\stylesheet{\s0\snext0 ${he('רגיל')};}{\s1\sbasedon0\snext0\b\fs32 ${he('כותרת 1')};}{\s2\sbasedon0\snext0\b\fs26 ${he('כותרת 2')};}}
${LIST}
\viewkind4\uc1
\pard\s1\rtlpar\qr\f0\fs32 ${rt('דוח רבעוני')}\par
\pard\s2\rtlpar\qr ${rt('עיקרי הדברים')}\par
\pard\rtlpar\qr\sa200 ${rt('זהו משפט בעברית עם ')}\b ${rt('הדגשה')}\b0 ${rt(' וקישור ')}{\field{\*\fldinst{HYPERLINK "https://example.com/he"}}{\fldrslt{\ul ${rt('לאתר')}}}}.\par
\pard\ls1\ilvl0\rtlpar\qr\fi-360\ri720{\listtext\f1\'b7\tab}${rt('הפריט הראשון')}\par
\pard\ls1\ilvl0\rtlpar\qr\fi-360\ri720{\listtext\f1\'b7\tab}${rt('הפריט השני')}\par
\pard\ls2\ilvl0\rtlpar\qr\fi-360\ri720{\listtext 1.\tab}${rt('שלב ראשון')}\par
\pard\ls2\ilvl0\rtlpar\qr\fi-360\ri720{\listtext 2.\tab}${rt('שלב שני')}\par
\trowd\rtlrow\trgaph108\clbrdrt\brdrs\cellx2400\clbrdrt\brdrs\cellx4800\pard\intbl\rtlpar\qr\b ${rt('אזור')}\cell ${rt('מכירות')}\cell\row
\trowd\rtlrow\trgaph108\clbrdrt\brdrs\cellx2400\clbrdrt\brdrs\cellx4800\pard\intbl\rtlpar\qr\b0 ${rt('צפון')}\cell 1,200\cell\row
\pard\par
\pard\ltrpar\ql This paragraph is English, inside a Hebrew document.\par
\pard\rtlpar\qr 2024\par
\pard\rtlpar\qr ${rt('מספר בסוף: ')}\u1488?\u1489? 42\par
}`;
write('hebrew.rtf', Buffer.from(hebrew, 'latin1'));

// ---------------------------------------------------------------- odd files
write('plain.rtf', Buffer.from('A plain text file with the name .rtf.\r\nIt has two lines in one paragraph.\r\n\r\nAnd a second paragraph with <b>no markup</b> & "quotes".\r\n'));
write('damaged.rtf', Buffer.from(english.slice(0, english.indexOf('Footnote here.') + 40), 'latin1')); // cut in the middle of a footnote group
write('disguised.rtf', fs.readFileSync(path.join(OUT, 'word.docx'))); // a Word document saved with the name .rtf
