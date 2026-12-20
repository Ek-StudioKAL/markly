// Writes the small OpenDocument text and EPUB samples in tests/files: sample.odt, hebrew.odt, template.ott,
// flat.fodt, damaged.odt, password.odt, and book.epub, hebrew.epub, drm.epub, damaged.epub. They are built
// here by hand, not saved by an office program: only the parts Markly's viewer reads. The big files the
// tests need (oversized, a novel of 5 MB with hundreds of pictures) are made when the tests run and never kept.
//   node tools/make-odt-epub-samples.mjs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/files');
const X = '<?xml version="1.0" encoding="UTF-8"?>';
const ZOPT = { mtime: new Date('2024-01-01T00:00:00Z') }; // the same bytes every run
const write = (name, bytes) => { fs.writeFileSync(path.join(OUT, name), bytes); console.log(name, bytes.length, 'bytes'); };
const stored = (s) => [strToU8(s), { level: 0 }]; // the mimetype entry comes first and is not compressed

// a 24 x 16 PNG: teal with a white stripe
export function png() {
  const w = 24, h = 16, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const o = y * (w * 3 + 1), c = y >= 6 && y < 10 ? [255, 255, 255] : [31, 143, 125];
    raw[o + 1 + x * 3] = c[0]; raw[o + 2 + x * 3] = c[1]; raw[o + 3 + x * 3] = c[2];
  }
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t, d) => { const b = Buffer.concat([Buffer.from(t), d]); const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length, 0); b.copy(o, 4); o.writeUInt32BE(crc(b), 8 + d.length); return o; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// ================================================================ OpenDocument text
const OD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"';
const manifest = (extra = '', mime = 'application/vnd.oasis.opendocument.text') => `${X}<manifest:manifest ${OD}><manifest:file-entry manifest:full-path="/" manifest:media-type="${mime}"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml">${extra}</manifest:file-entry><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/></manifest:manifest>`;
const odt = (content, { styles = '', files = {}, mime = 'application/vnd.oasis.opendocument.text', man = manifest('', mime) } = {}) => zipSync({
  mimetype: stored(mime),
  'content.xml': strToU8(content),
  'styles.xml': strToU8(`${X}<office:document-styles ${OD}>${styles}</office:document-styles>`),
  'META-INF/manifest.xml': strToU8(man),
  ...files,
}, ZOPT);

// Named styles (in styles.xml) and automatic ones (in content.xml): the look comes through parents.
const named = `<office:styles>
<style:style style:name="Standard" style:family="paragraph"/>
<style:style style:name="Heading" style:family="paragraph"><style:text-properties fo:font-weight="bold" fo:font-size="18pt"/></style:style>
<style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Heading"/>
<style:style style:name="Quotations" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="Strong_20_Emphasis" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="Emphasis" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="Source_20_Text" style:family="text"><style:text-properties style:font-name="Courier"/></style:style>
<text:list-style style:name="Bullets"><text:list-level-style-bullet text:level="1" text:bullet-char="•"/><text:list-level-style-bullet text:level="2" text:bullet-char="◦"/></text:list-style>
<text:list-style style:name="Numbers"><text:list-level-style-number text:level="1" style:num-format="1"/><text:list-level-style-number text:level="2" style:num-format="a"/></text:list-style>
</office:styles>
<office:master-styles><style:master-page style:name="Standard"><style:header><text:p>SECRET HEADER TEXT</text:p></style:header><style:footer><text:p>SECRET FOOTER TEXT</text:p></style:footer></style:master-page></office:master-styles>`;
const auto = `<office:automatic-styles>
<style:style style:name="T1" style:family="text" style:parent-style-name="Strong_20_Emphasis"><style:text-properties style:text-underline-style="solid"/></style:style>
<style:style style:name="T2" style:family="text" style:parent-style-name="Emphasis"/>
<style:style style:name="T3" style:family="text"><style:text-properties style:text-line-through-style="solid"/></style:style>
<style:style style:name="T4" style:family="text"><style:text-properties style:text-position="super 58%"/></style:style>
<style:style style:name="T5" style:family="text"><style:text-properties style:text-position="sub 58%"/></style:style>
<style:style style:name="T6" style:family="text"><style:text-properties text:display="none"/></style:style>
<style:style style:name="T7" style:family="text" style:parent-style-name="Strong_20_Emphasis"><style:text-properties fo:font-weight="normal"/></style:style>
<style:style style:name="P1" style:family="paragraph" style:parent-style-name="Standard"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="P2" style:family="paragraph" style:parent-style-name="Standard"><style:paragraph-properties fo:break-before="page"/></style:style>
<style:style style:name="P3" style:family="paragraph" style:parent-style-name="Standard" style:list-style-name="Numbers"/>
<text:list-style style:name="L1"><text:list-level-style-number text:level="1" style:num-format="1" text:start-value="1"/><text:list-level-style-number text:level="2" style:num-format="a"/></text:list-style>
</office:automatic-styles>`;
const p = (s, st = '') => `<text:p${st ? ` text:style-name="${st}"` : ''}>${s}</text:p>`;
const li = (...c) => `<text:list-item>${c.join('')}</text:list-item>`;
const cell = (s, at = '') => `<table:table-cell${at}>${p(s)}</table:table-cell>`;

const body = `<office:text>
<text:tracked-changes><text:changed-region text:id="ct1"><text:deletion><office:change-info><dc:creator>Someone</dc:creator></office:change-info>${p('DELETED TEXT THAT MUST NOT SHOW')}</text:deletion></text:changed-region></text:tracked-changes>
<text:h text:style-name="Heading_20_1" text:outline-level="1"><text:bookmark-start text:name="intro"/>Quarterly report<text:bookmark-end text:name="intro"/></text:h>
${p('Plain, <text:span text:style-name="T1">bold and underlined through a parent</text:span>, <text:span text:style-name="T2">italic through a parent</text:span>, <text:span text:style-name="T3">struck</text:span>, x<text:span text:style-name="T4">2</text:span> and H<text:span text:style-name="T5">2</text:span>O, <text:span text:style-name="Source_20_Text">plain again</text:span>.')}
${p('Spaces:<text:s text:c="3"/>after three, a<text:tab/>tab, a break<text:line-break/>and a new line.')}
${p('The whole paragraph is bold from its style.', 'P1')}
${p('Not bold: <text:span text:style-name="T7">overridden</text:span>. <text:span text:style-name="T6">HIDDEN TEXT</text:span>Visible.')}
${p('A paragraph that starts a new page, which is ignored.', 'P2')}
${p('A quotation is set apart.', 'Quotations')}
<text:h text:outline-level="2">Lists</text:h>
<text:list text:style-name="Bullets">${li(p('First point'), `<text:list>${li(p('Nested point'), `<text:list>${li(p('Third level'))}</text:list>`)}</text:list>`)}${li(p('Second point'))}</text:list>
<text:list text:style-name="Numbers">${li(p('Step one'), `<text:list>${li(p('Sub step a'))}${li(p('Sub step b'))}</text:list>`)}${li(p('Step two'))}</text:list>
<text:list text:style-name="L1">${`<text:list-item text:start-value="5">${p('Starts at five')}</text:list-item>`}${li(p('Then six'))}</text:list>
<text:list text:style-name="L1" text:continue-numbering="true">${li(p('Continues at seven'))}</text:list>
<text:list>${li(p('A list whose style comes from its paragraph', 'P3'))}</text:list>
<text:h text:outline-level="2">Table</text:h>
<table:table table:name="T"><table:table-column table:number-columns-repeated="3"/><table:table-header-rows><table:table-row>${cell('Phase')}${cell('Owner')}${cell('Date')}</table:table-row></table:table-header-rows>
<table:table-row>${cell('Design', ' table:number-rows-spanned="2"')}${cell('Dana')}${cell('March')}</table:table-row>
<table:table-row><table:covered-table-cell/>${cell('Eli')}${cell('April')}</table:table-row>
<table:table-row>${cell('Launch across all regions', ' table:number-columns-spanned="3"')}<table:covered-table-cell table:number-columns-repeated="2"/></table:table-row>
<table:table-row>${cell('Only one')}<table:table-cell table:number-columns-repeated="1000"/></table:table-row>
</table:table>
<text:h text:outline-level="2">Links, notes and pictures</text:h>
${p('See <text:a xlink:href="https://example.com/plan">the plan</text:a>, <text:a xlink:href="mailto:team@example.com">write to us</text:a>, <text:a xlink:href="javascript:alert(1)">a hostile link</text:a>, <text:a xlink:href="file:///etc/passwd">a local file</text:a>, <text:a xlink:href="#intro">back to the start</text:a>, <text:a xlink:href="#Lists|outline">the lists</text:a> and <text:a xlink:href="#Nowhere">a dead one</text:a>.')}
${p(`A footnote<text:note text:id="ftn1" text:note-class="footnote"><text:note-citation>1</text:note-citation><text:note-body>${p('The footnote text.')}</text:note-body></text:note> and an endnote<text:note text:id="ftn2" text:note-class="endnote"><text:note-citation>i</text:note-citation><text:note-body>${p('The endnote text.')}</text:note-body></text:note>.`)}
${p('<draw:frame draw:name="pic" text:anchor-type="as-char" svg:width="2cm" svg:height="1cm"><draw:image xlink:href="Pictures/a.png"/><svg:title>A teal banner</svg:title></draw:frame>')}
${p('<draw:frame text:anchor-type="as-char"><draw:image xlink:href="Pictures/old.emf"/></draw:frame> and <draw:frame text:anchor-type="as-char"><draw:image xlink:href="file:///etc/passwd.png"/></draw:frame> are not shown.')}
${p('<draw:frame text:anchor-type="paragraph"><draw:text-box>' + p('Text inside a text box.') + '</draw:text-box></draw:frame>Text before the box.')}
${p(`Markup is text: &lt;script&gt;alert(1)&lt;/script&gt; and a comment follows.<office:annotation><dc:creator>Reviewer</dc:creator>${p('COMMENT TEXT THAT MUST NOT SHOW')}</office:annotation>`)}
${p('')}
</office:text>`;
const sampleContent = `${X}<office:document-content ${OD}>${auto}<office:body>${body}</office:body></office:document-content>`;
const pictures = { 'Pictures/a.png': png(), 'Pictures/old.emf': new Uint8Array([1, 0, 0, 0]) };
write('sample.odt', odt(sampleContent, { styles: named, files: pictures }));
write('template.ott', odt(sampleContent, { styles: named, files: pictures, mime: 'application/vnd.oasis.opendocument.text-template' }));

// the flat form: one XML file, the picture inside it as base64
const flatBody = `<office:text>${p('A flat file.')}${p(`<draw:frame><draw:image><office:binary-data>${Buffer.from(png()).toString('base64')}</office:binary-data></draw:image></draw:frame>`)}<text:h text:outline-level="1">Flat heading</text:h></office:text>`;
write('flat.fodt', Buffer.from(`${X}<office:document ${OD} office:mimetype="application/vnd.oasis.opendocument.text"><office:automatic-styles/><office:body>${flatBody}</office:body></office:document>`));

const good = odt(sampleContent, { styles: named, files: pictures });
write('damaged.odt', good.subarray(0, Math.floor(good.length * 0.55)));
// a password-protected file: the manifest holds the encryption data, the parts are not readable
const enc = '<manifest:encryption-data manifest:checksum-type="SHA1/1K" manifest:checksum="AAAA"><manifest:algorithm manifest:algorithm-name="http://www.w3.org/2001/04/xmlenc#aes256-cbc"/></manifest:encryption-data>';
write('password.odt', odt('ciphertext', { man: manifest(enc) }));

// Hebrew: right to left in the text itself
const he = `<office:text>
<text:h text:outline-level="1">סקירה רבעונית</text:h>
${p('זוהי <text:span text:style-name="T1">פסקה מודגשת</text:span> בעברית, עם מספר 2026 ואנגלית (Markly).')}
<text:list text:style-name="Bullets">${li(p('הנקודה הראשונה'), `<text:list>${li(p('נקודה משנית'))}</text:list>`)}${li(p('הנקודה השנייה'))}</text:list>
<table:table table:name="H"><table:table-column table:number-columns-repeated="2"/><table:table-row>${cell('אזור')}${cell('הכנסות')}</table:table-row><table:table-row>${cell('צפון')}${cell('1,200')}</table:table-row></table:table>
${p('An English paragraph in the Hebrew document.')}
</office:text>`;
write('hebrew.odt', odt(`${X}<office:document-content ${OD}>${auto}<office:body>${he}</office:body></office:document-content>`, { styles: named }));

// ================================================================ EPUB
const XH = 'xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"';
const page = (title, body, head = '') => `${X}<html ${XH}><head><title>${title}</title>${head}</head><body>${body}</body></html>`;
const container = '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>';
const opf = ({ title, author, items, spine, dir = '', lang = 'en' }) => `${X}<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:identifier id="id">urn:uuid:1</dc:identifier><dc:title>${title}</dc:title><dc:creator>${author}</dc:creator><dc:language>${lang}</dc:language></metadata><manifest>${items.map(([id, href, type]) => `<item id="${id}" href="${href}" media-type="${type}"/>`).join('')}</manifest><spine${dir ? ` page-progression-direction="${dir}"` : ''}>${spine.map((i) => `<itemref idref="${i}"/>`).join('')}</spine></package>`;
const epub = (files, extra = {}) => zipSync({ mimetype: stored('application/epub+zip'), 'META-INF/container.xml': strToU8(container), ...Object.fromEntries(Object.entries({ ...files, ...extra }).map(([k, v]) => [k, typeof v === 'string' ? strToU8(v) : v])) }, ZOPT);
const XHTML = 'application/xhtml+xml';
const book = {
  'OEBPS/content.opf': opf({
    title: 'The Sample Book', author: 'Ada Writer', // the spine order differs from the order of the manifest
    items: [['c2', 'text/chapter 2.xhtml', XHTML], ['c1', 'text/chapter1.xhtml', XHTML], ['cover', 'text/cover.xhtml', XHTML], ['img', 'images/pic%201.png', 'image/png'], ['css', 'style.css', 'text/css'], ['font', 'fonts/f.otf', 'font/otf']],
    spine: ['cover', 'c1', 'c2'],
  }),
  'OEBPS/style.css': 'body { display: none } p { color: red }',
  'OEBPS/fonts/f.otf': new Uint8Array([0, 1, 2, 3]),
  'OEBPS/images/pic 1.png': png(),
  'OEBPS/text/cover.xhtml': page('Cover', '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 24 16"><image width="24" height="16" xlink:href="../images/pic%201.png"/></svg>'),
  'OEBPS/text/chapter1.xhtml': page('One', `<h1 id="ch1">Chapter one</h1>
<p>It begins <b>boldly</b> and <i>softly</i>.<a id="spot"/> A link to <a href="chapter 2.xhtml">the next chapter</a>, to <a href="chapter%202.xhtml#deep">a place in it</a>, to <a href="#end">the end of this one</a>, to <a href="chapter 2.xhtml#nothing">a missing place</a>, to <a href="missing.xhtml">a missing chapter</a>, to <a href="https://example.com/a">the web</a>, and to <a href="javascript:alert(1)">nowhere safe</a>.</p>
<p><img src="../images/pic%201.png" alt="A teal banner"/> <img src="https://tracker.example.com/pixel.png" alt="tracker"/> <img src="../images/missing.png" alt="gone"/></p>
<script>document.title = 'SCRIPT RAN'</script><style>p { display: none }</style>
<p id="end">The end of chapter one, &amp; a script-looking &lt;b&gt;text&lt;/b&gt;.</p><p><a href="#ch1">Back to the title</a> <a href="chapter1.xhtml#spot">and the empty anchor</a></p>`, '<link rel="stylesheet" href="../style.css"/><style>h1 { color: red }</style>'),
  'OEBPS/text/chapter 2.xhtml': page('Two', `<h1>Chapter two</h1><h2 id="deep">A deeper heading</h2><ul><li>One</li><li>Two<ol start="3"><li>Three</li></ol></li></ul>
<table><tr><th colspan="2">Head</th></tr><tr><td>a</td><td>b</td></tr></table><blockquote><p>A quotation.</p></blockquote><p onclick="alert(1)">Click handlers are dropped.<sup><a href="chapter1.xhtml#end" epub:type="noteref">1</a></sup></p><p id="lonely">An anchor that nobody links to.</p><iframe src="https://example.com"></iframe>`),
};
write('book.epub', epub(book));
// font obfuscation alone is no DRM
const encFont = '<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#"><enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.idpf.org/2008/embedding"/><enc:CipherData><enc:CipherReference URI="OEBPS/fonts/f.otf"/></enc:CipherData></enc:EncryptedData></encryption>';
write('obfuscated-font.epub', epub(book, { 'META-INF/encryption.xml': encFont }));
// DRM: the chapters themselves are encrypted
const encAll = encFont.replace('</encryption>', '<enc:EncryptedData><enc:EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/><enc:CipherData><enc:CipherReference URI="OEBPS/text/chapter1.xhtml"/></enc:CipherData></enc:EncryptedData></encryption>');
write('drm.epub', epub(book, { 'META-INF/encryption.xml': encAll, 'OEBPS/text/chapter1.xhtml': new Uint8Array(200).map((_, i) => (i * 37) % 251) }));
const goodEpub = epub(book);
write('damaged.epub', goodEpub.subarray(0, Math.floor(goodEpub.length * 0.55)));

// Hebrew, right to left; HTML with an entity that XML does not know (&nbsp;) in the second chapter
const heBook = {
  'OEBPS/content.opf': opf({ title: 'ספר לדוגמה', author: 'עדה כותבת', lang: 'he', dir: 'rtl', items: [['a', 'a.xhtml', XHTML], ['b', 'b.xhtml', XHTML]], spine: ['a', 'b'] }),
  'OEBPS/a.xhtml': page('פרק', '<h1>פרק ראשון</h1><p>זהו <b>הפרק הראשון</b> של הספר, עם <a href="b.xhtml">קישור לפרק השני</a> ומספר 2026.</p><ul><li>נקודה ראשונה</li></ul>'),
  'OEBPS/b.xhtml': '<html><head><title>b</title></head><body><h1>פרק שני</h1><p>טקסט&nbsp;עם&nbsp;רווחים<br>ושורה חדשה.</p><p>An English paragraph.</p></body></html>',
};
write('hebrew.epub', epub(heBook));
