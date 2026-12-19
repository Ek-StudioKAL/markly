// Writes the small Word samples in tests/files (word.docx, hebrew.docx, macro.docm, damaged.docx,
// password.docx), so the files can be rebuilt and read. They are built here by hand, not saved by
// Word: only the parts Markly's viewer reads. The oversized and zip-bomb files the tests need are
// made when they run and never kept.
//   node tools/make-docx-samples.mjs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/files');
const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"';
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

// a 24 x 16 PNG: teal with a white stripe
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
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

const styles = `${X}<w:styles ${NS}>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/></w:style>
</w:styles>`;
const numbering = `${X}<w:numbering ${NS}>
<w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="o"/></w:lvl></w:abstractNum>
<w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl></w:abstractNum>
<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>
</w:numbering>`;
const footnotes = `${X}<w:footnotes ${NS}>
<w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote>
<w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>
<w:footnote w:id="1"><w:p><w:r><w:t>The footnote text.</w:t></w:r></w:p></w:footnote>
</w:footnotes>`;

const t = (s) => `<w:t xml:space="preserve">${s}</w:t>`;
const run = (s, rpr = '') => `<w:r>${rpr ? `<w:rPr>${rpr}</w:rPr>` : ''}${t(s)}</w:r>`;
const p = (inner, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${inner}</w:p>`;
const li = (s, numId, bidi = false, lvl = 0) => p(run(s, bidi ? '<w:rtl/>' : ''), `<w:numPr><w:ilvl w:val="${lvl}"/><w:numId w:val="${numId}"/></w:numPr>${bidi ? '<w:bidi/>' : ''}`);
const cell = (inner) => `<w:tc><w:tcPr><w:tcW w:w="2400" w:type="dxa"/></w:tcPr>${inner}</w:tc>`;
const borders = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="888888"/>`).join('') + '</w:tblBorders>';
const table = (rows, bidiVisual = false) => `<w:tbl><w:tblPr>${bidiVisual ? '<w:bidiVisual/>' : ''}${borders}</w:tblPr><w:tblGrid><w:gridCol w:w="2400"/><w:gridCol w:w="2400"/></w:tblGrid>${rows.map((r, i) =>
  `<w:tr>${i === 0 ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}${r.map((c) => cell(p(run(c[0], i === 0 ? '<w:b/>' : ''), c[1] || ''))).join('')}</w:tr>`).join('')}</w:tbl>`;
const link = (id, s) => `<w:hyperlink r:id="${id}">${run(s, '<w:u w:val="single"/>')}</w:hyperlink>`;
const image = `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="1143000" cy="762000"/><wp:docPr id="1" name="Picture 1" descr="A teal banner"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="1" name="banner.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg"/></pic:blipFill><pic:spPr/></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>`;

const english = [
  p(run('Quarterly report'), '<w:pStyle w:val="Heading1"/>'),
  p(run('Plain text, ') + run('bold', '<w:b/>') + run(', ') + run('italic', '<w:i/>') + run(', ') + run('underlined', '<w:u w:val="single"/>') + run(' and ') + run('struck out', '<w:strike/>') + run('.')),
  p(run('Highlights'), '<w:pStyle w:val="Heading2"/>'),
  li('First bullet', 1), li('Nested bullet', 1, false, 1), li('Second bullet', 1),
  li('First step', 2), li('Second step', 2),
  p(run('Numbers'), '<w:pStyle w:val="Heading2"/>'),
  table([[['Region'], ['Revenue']], [['North'], ['1,200']], [['South'], ['950']]]),
  p(image + run(' An embedded picture.')),
  p(run('Links'), '<w:pStyle w:val="Heading2"/>'),
  p(link('rIdWeb', 'Example site') + run(' · ') + link('rIdJs', 'Click for a surprise') + run(' · ') + link('rIdFile', 'A local file') + run(' · ') + link('rIdRel', 'Another document') + run(' · ') + `<w:hyperlink w:anchor="top">${run('Back to the top')}</w:hyperlink>`),
  p(run('A sentence with a footnote.') + '<w:r><w:footnoteReference w:id="1"/></w:r>'),
  p(run('A quotation.'), '<w:pStyle w:val="Quote"/>'),
  `<w:p><w:bookmarkStart w:id="9" w:name="top"/><w:bookmarkEnd w:id="9"/>${run('The end.')}</w:p>`,
].join('');

const he = (s, rpr = '') => run(s, '<w:rtl/>' + rpr);
const hebrew = [
  p(he('דוח רבעוני'), '<w:pStyle w:val="Heading1"/><w:bidi/>'),
  p(he('זהו מסמך בעברית עם ') + he('טקסט מודגש', '<w:b/>') + he(' ומספרים כמו 2024.'), '<w:bidi/>'),
  p(run('This paragraph is English, left to right, inside a Hebrew document.')),
  p(he('נקודות עיקריות'), '<w:pStyle w:val="Heading2"/><w:bidi/>'),
  li('הפריט הראשון', 1, true), li('הפריט השני', 1, true), li('הפריט השלישי', 1, true),
  li('שלב ראשון', 2, true), li('שלב שני', 2, true),
  table([[['אזור'], ['הכנסות']], [['צפון'], ['1,200']], [['דרום'], ['950']]].map((r) => r.map((c) => [c[0], '<w:bidi/>'])), true),
  p(he('2024'), '<w:bidi/>'),
].join('');

const doc = (body) => `${X}<w:document ${NS}><w:body>${body}</w:body></w:document>`;
const rels = (extra = '') => `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
<Relationship Id="rIdSt" Type="${R}/styles" Target="styles.xml"/><Relationship Id="rIdNum" Type="${R}/numbering" Target="numbering.xml"/><Relationship Id="rIdFn" Type="${R}/footnotes" Target="footnotes.xml"/>${extra}</Relationships>`;
const ext = (id, target) => `<Relationship Id="${id}" Type="${R}/hyperlink" Target="${target}" TargetMode="External"/>`;
const types = (main, extra = '') => `${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>
<Override PartName="/word/document.xml" ContentType="${main}"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>${extra}</Types>`;
const rootRels = `${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${R}/officeDocument" Target="word/document.xml"/></Relationships>`;
const MAIN = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml';

const parts = (body, docRels, main = MAIN, more = {}) => ({
  '[Content_Types].xml': strToU8(types(main)), '_rels/.rels': strToU8(rootRels),
  'word/document.xml': strToU8(doc(body)), 'word/_rels/document.xml.rels': strToU8(rels(docRels)),
  'word/styles.xml': strToU8(styles), 'word/numbering.xml': strToU8(numbering), 'word/footnotes.xml': strToU8(footnotes), ...more,
});
const englishRels = ext('rIdWeb', 'https://example.com/report') + ext('rIdJs', 'javascript:alert(document.domain)') + ext('rIdFile', 'file:///etc/passwd') + ext('rIdRel', 'other.docx') + `<Relationship Id="rIdImg" Type="${R}/image" Target="media/image1.png"/>`;
const write = (name, bytes) => { fs.writeFileSync(path.join(OUT, name), bytes); console.log(name, bytes.length, 'bytes'); };

const ZOPT = { mtime: new Date('2024-01-01T00:00:00Z') }; // the same bytes every run
const word = zipSync({ ...parts(english, englishRels), 'word/media/image1.png': png() }, ZOPT);
write('word.docx', word);
write('hebrew.docx', zipSync(parts(hebrew, ''), ZOPT));
write('macro.docm', zipSync(parts(english, englishRels, 'application/vnd.ms-word.document.macroEnabled.main+xml', { 'word/vbaProject.bin': new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]), 'word/media/image1.png': png() }), ZOPT));
write('damaged.docx', word.subarray(0, Math.floor(word.length * 0.55))); // cut short: the central directory is gone
// A password-protected .docx is not a zip at all: Word stores it in an old-style container.
const ole = new Uint8Array(1536); ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); ole.set(strToU8('EncryptedPackage'), 512);
write('password.docx', ole);
