// Writes the small presentation samples in tests/files: deck.pptx (English), deck-he.pptx (Hebrew,
// right to left), deck.pptm, deck.ppsx, small.odp, damaged.pptx and password.pptx. They are built here
// by hand, not saved by PowerPoint: only the parts Markly's viewer reads. The big files the tests need
// (200 slides, oversized, zip bomb) are made when the tests run and never kept.
//   node tools/make-pptx-samples.mjs
import fs from 'node:fs'; import path from 'node:path'; import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { zipSync, strToU8 } from 'fflate';

const OUT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../tests/files');
const X = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS = `xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="${R}" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram"`;
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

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

// ---------------------------------------------------------------- shapes
let id = 1;
const xfrm = (x, y, cx = 4000000, cy = 800000) => `<a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm>`;
const run = (s, rpr = '', attrs = '') => `<a:r><a:rPr lang="en-US"${attrs}>${rpr}</a:rPr><a:t>${esc(s)}</a:t></a:r>`;
const para = (inner, ppr = '', pattrs = '') => `<a:p>${ppr || pattrs ? `<a:pPr${pattrs}>${ppr}</a:pPr>` : ''}${inner}</a:p>`;
const body = (...ps) => `<p:txBody><a:bodyPr/><a:lstStyle/>${ps.join('')}</p:txBody>`;
const sp = (name, ph, pos, txBody) => `<p:sp><p:nvSpPr><p:cNvPr id="${id++}" name="${name}"/><p:cNvSpPr/><p:nvPr>${ph}</p:nvPr></p:nvSpPr><p:spPr>${pos}</p:spPr>${txBody}</p:sp>`;
const box = (name, x, y, ...ps) => sp(name, '', xfrm(x, y), body(...ps));
const title = (s, type = 'title', pos = '') => sp('Title', `<p:ph type="${type}"/>`, pos, body(para(run(s))));
const link = (rId, s, action = '') => run(s, `<a:hlinkClick r:id="${rId}"${action ? ` action="${action}"` : ''}/>`);
const slide = (shapes, attrs = '') => `${X}<p:sld ${NS}${attrs}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>${shapes}</p:spTree></p:cSld></p:sld>`;
const table = (x, y, rows) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id++}" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="6000000" cy="1500000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1"/><a:tblGrid><a:gridCol w="2000000"/><a:gridCol w="2000000"/><a:gridCol w="2000000"/></a:tblGrid>${rows}</a:tbl></a:graphicData></a:graphic></p:graphicFrame>`;
const tc = (s, at = '') => `<a:tc${at}>${body(para(run(s)))}</a:tc>`;
const tcEmpty = (at) => `<a:tc${at}><a:txBody><a:bodyPr/><a:lstStyle/><a:p/></a:txBody></a:tc>`;
const pic = (rId, descr, x, y, nv = '') => `<p:pic><p:nvPicPr><p:cNvPr id="${id++}" name="Picture" descr="${descr}"/><p:cNvPicPr/><p:nvPr>${nv}</p:nvPr></p:nvPicPr><p:blipFill><a:blip r:embed="${rId}"/></p:blipFill><p:spPr>${xfrm(x, y, 1143000, 762000)}</p:spPr></p:pic>`;
const frameOf = (uri, inner, y) => `<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="${id++}" name="Frame"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="500000" y="${y}"/><a:ext cx="4000000" cy="2000000"/></p:xfrm><a:graphic><a:graphicData uri="${uri}">${inner}</a:graphicData></a:graphic></p:graphicFrame>`;

// ---------------------------------------------------------------- layout, master, notes, chart, diagram
const lvl = (n, bu) => `<a:lvl${n}pPr marL="${n * 300000}">${bu}</a:lvl${n}pPr>`;
const layout = `${X}<p:sldLayout ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(500000, 300000, 8000000, 900000)}</p:spPr></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(500000, 1600000, 8000000, 3500000)}</p:spPr></p:sp>
</p:spTree></p:cSld></p:sldLayout>`;
const master = `${X}<p:sldMaster ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(500000, 300000, 8000000, 900000)}</p:spPr></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>${xfrm(500000, 1600000, 8000000, 3500000)}</p:spPr></p:sp>
</p:spTree></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr><a:buNone/></a:lvl1pPr></p:titleStyle>
<p:bodyStyle>${lvl(1, '<a:buChar char="•"/>')}${lvl(2, '<a:buChar char="–"/>')}${lvl(3, '<a:buChar char="•"/>')}</p:bodyStyle>
<p:otherStyle><a:lvl1pPr><a:buNone/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
const notes = (...ps) => `${X}<p:notes ${NS}><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr/><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/>${body(...ps)}</p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="4" name="Number"/><p:cNvSpPr/><p:nvPr><p:ph type="sldNum" idx="2"/></p:nvPr></p:nvSpPr><p:spPr/>${body(para('<a:fld id="{1}" type="slidenum"><a:t>9</a:t></a:fld>'))}</p:sp>
</p:spTree></p:cSld></p:notes>`;
const chart = `${X}<c:chartSpace ${NS}><c:chart><c:title><c:tx><c:rich><a:bodyPr/><a:p><a:r><a:t>Revenue by quarter</a:t></a:r></a:p></c:rich></c:tx></c:title><c:plotArea><c:barChart>
<c:ser><c:tx><c:strRef><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>2025</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:strCache><c:ptCount val="3"/><c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt><c:pt idx="2"><c:v>Q3</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>120</c:v></c:pt><c:pt idx="1"><c:v>150</c:v></c:pt><c:pt idx="2"><c:v>180</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
<c:ser><c:tx><c:strRef><c:strCache><c:ptCount val="1"/><c:pt idx="0"><c:v>2026</c:v></c:pt></c:strCache></c:strRef></c:tx><c:cat><c:strRef><c:strCache><c:ptCount val="3"/><c:pt idx="0"><c:v>Q1</c:v></c:pt><c:pt idx="1"><c:v>Q2</c:v></c:pt><c:pt idx="2"><c:v>Q3</c:v></c:pt></c:strCache></c:strRef></c:cat><c:val><c:numRef><c:numCache><c:ptCount val="3"/><c:pt idx="0"><c:v>140</c:v></c:pt><c:pt idx="1"><c:v>170</c:v></c:pt><c:pt idx="2"><c:v>210</c:v></c:pt></c:numCache></c:numRef></c:val></c:ser>
</c:barChart></c:plotArea></c:chart></c:chartSpace>`;
const diagram = `${X}<dgm:dataModel ${NS}><dgm:ptLst>
<dgm:pt modelId="{d}" type="doc"><dgm:t><a:bodyPr/><a:p><a:r><a:t>ignored</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="{1}"><dgm:t><a:bodyPr/><a:p><a:r><a:t>Plan</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="{2}"><dgm:t><a:bodyPr/><a:p><a:r><a:t>Build</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="{3}"><dgm:t><a:bodyPr/><a:p><a:r><a:t>Design</a:t></a:r></a:p></dgm:t></dgm:pt>
<dgm:pt modelId="{p}" type="parTrans"><dgm:t><a:bodyPr/><a:p><a:endParaRPr/></a:p></dgm:t></dgm:pt>
</dgm:ptLst><dgm:cxnLst><dgm:cxn srcId="{d}" destId="{1}" srcOrd="0"/><dgm:cxn srcId="{d}" destId="{2}" srcOrd="1"/><dgm:cxn srcId="{2}" destId="{3}" srcOrd="0"/></dgm:cxnLst></dgm:dataModel>`;

// ---------------------------------------------------------------- the package
const rel = (rid, type, target, external = false) => `<Relationship Id="${rid}" Type="${type.startsWith('http') ? type : `${R}/${type}`}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`;
const rels = (...r) => strToU8(`${X}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${r.join('')}</Relationships>`);
const CT = (main, more = '') => strToU8(`${X}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="${main}"/>${more}</Types>`);
const MAIN = 'application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml';
const layoutRels = rels(rel('rId1', 'slideMaster', '../slideMasters/slideMaster1.xml'));

/** `order` lists the slide files in presentation order; `slides` maps file number to { xml, rels, notes }. */
function deck(order, slides, { main = MAIN, extra = {}, rtl = false } = {}) {
  const files = {
    '[Content_Types].xml': CT(main), '_rels/.rels': rels(rel('rId1', 'officeDocument', 'ppt/presentation.xml')),
    'ppt/slideLayouts/slideLayout1.xml': strToU8(layout), 'ppt/slideLayouts/_rels/slideLayout1.xml.rels': layoutRels,
    'ppt/slideMasters/slideMaster1.xml': strToU8(master),
    'ppt/media/image1.png': png(), 'ppt/media/image2.emf': new Uint8Array([1, 0, 0, 0]), 'ppt/media/clip1.mp4': new Uint8Array(1000),
    ...extra,
  };
  const prs = [];
  order.forEach((n, i) => prs.push(rel(`rId${i + 10}`, 'slide', `slides/slide${n}.xml`)));
  files['ppt/_rels/presentation.xml.rels'] = rels(...prs);
  files['ppt/presentation.xml'] = strToU8(`${X}<p:presentation ${NS}${rtl ? ' rtl="1"' : ''}><p:sldIdLst>${order.map((n, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 10}"/>`).join('')}</p:sldIdLst><p:sldSz cx="9144000" cy="6858000"/></p:presentation>`);
  for (const [n, s] of Object.entries(slides)) {
    files[`ppt/slides/slide${n}.xml`] = strToU8(s.xml);
    const r = [rel('rId1', 'slideLayout', '../slideLayouts/slideLayout1.xml'), ...(s.rels || [])];
    if (s.notes) { r.push(rel('rIdN', 'notesSlide', `../notesSlides/notesSlide${n}.xml`)); files[`ppt/notesSlides/notesSlide${n}.xml`] = strToU8(s.notes); }
    files[`ppt/slides/_rels/slide${n}.xml.rels`] = rels(...r);
  }
  return files;
}
const ZOPT = { mtime: new Date('2024-01-01T00:00:00Z') }; // the same bytes every run
const write = (name, bytes) => { fs.writeFileSync(path.join(OUT, name), bytes); console.log(name, bytes.length, 'bytes'); };

// ---------------------------------------------------------------- English deck
// Files are numbered 1..5; the deck shows them as 3, 1, 2, 4, 5 (the order of the list, not of the names).
const en = {
  1: { // Agenda: bullets inherited from the master, levels, numbers, formatting, links, a footnote text box that comes first in the file but last on the slide
    xml: slide(
      box('Footnote', 500000, 5600000, para(run('Source: internal planning notes'))) +
      title('Agenda') +
      sp('Content', '<p:ph idx="1"/>', '', body(
        para(run('Plain, ') + run('bold', '', ' b="1"') + run(', ') + run('italic', '', ' i="1"') + run(' and ') + run('underlined', '', ' u="sng"')),
        para(run('Nested point'), '', ' lvl="1"'),
        para(run('Back to the top level')),
        para(run('Line one') + '<a:br/>' + run('line two')),
        para(run('Step one'), '<a:buAutoNum type="arabicPeriod"/>'),
        para(run('Step two'), '<a:buAutoNum type="arabicPeriod"/>'),
        para(run('A paragraph with no bullet'), '<a:buNone/>'),
        para(run('<script>alert(1)</script> is text, not markup')),
      )) +
      sp('Links', '', xfrm(500000, 5200000), body(para(
        link('rIdWeb', 'Example site') + run(' · ') + link('rIdJs', 'Click for a surprise') + run(' · ') + link('rIdMail', 'Write to us') + run(' · ') + link('rIdGo', 'Go to the roadmap', 'ppaction://hlinksldjump') + run(' · ') + link('rIdFile', 'A local file'))))
      + sp('Date', '<p:ph type="dt" idx="10"/>', '', body(para(run('1 January')))) + sp('Footer', '<p:ph type="ftr" idx="11"/>', '', body(para(run('Confidential footer')))) + sp('Number', '<p:ph type="sldNum" idx="12"/>', '', body(para('<a:fld id="{1}" type="slidenum"><a:t>2</a:t></a:fld>'))),
    ),
    rels: [rel('rIdWeb', 'hyperlink', 'https://example.com/plan', true), rel('rIdJs', 'hyperlink', 'javascript:alert(document.domain)', true), rel('rIdMail', 'hyperlink', 'mailto:team@example.com', true),
      rel('rIdGo', 'slide', 'slide2.xml'), rel('rIdFile', 'hyperlink', 'file:///etc/passwd', true), rel('rIdPing', 'image', 'https://tracker.example.com/pixel.png', true)],
    notes: notes(para(run('Remember to mention the budget.')), para(run('Ask for questions at the end.'))),
  },
  2: { // Roadmap: hidden, with a table that has merged cells and a heading row
    xml: slide(
      title('Roadmap') +
      table(500000, 1600000,
        `<a:tr h="400000">${tc('Phase')}${tc('Owner')}${tc('Date')}</a:tr>` +
        `<a:tr h="400000">${tc('Design', ' rowSpan="2"')}${tc('Dana')}${tc('March')}</a:tr>` +
        `<a:tr h="400000">${tcEmpty(' vMerge="1"')}${tc('Eli')}${tc('April')}</a:tr>` +
        `<a:tr h="400000">${tc('Launch across all regions', ' gridSpan="3"')}${tcEmpty(' hMerge="1"')}${tcEmpty(' hMerge="1"')}</a:tr>`),
      ' show="0"'),
  },
  3: { // title slide
    xml: slide(title('Quarterly review', 'ctrTitle', xfrm(500000, 1500000, 8000000, 900000)) + sp('Subtitle', '<p:ph type="subTitle" idx="1"/>', xfrm(500000, 2600000), body(para(run('Results and plans for the year')))) +
      sp('Footer', '<p:ph type="ftr" idx="11"/>', '', body(para(run('Confidential footer'))))),
  },
  4: { // pictures, a group, media
    xml: slide(
      title('Pictures and groups') +
      pic('rIdPng', 'A teal banner with a white stripe', 500000, 1600000) +
      pic('rIdEmf', 'A metafile drawing', 2500000, 1600000) +
      pic('rIdPoster', 'Poster frame', 4500000, 1600000, '<a:videoFile r:link="rIdClip"/>') +
      `<p:grpSp><p:nvGrpSpPr><p:cNvPr id="${id++}" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="500000" y="3000000"/><a:ext cx="4000000" cy="2000000"/><a:chOff x="0" y="0"/><a:chExt cx="2000000" cy="1000000"/></a:xfrm></p:grpSpPr>` +
      box('Lower', 0, 800000, para(run('Group, second line'))) + box('Upper', 0, 0, para(run('Group, first line'))) + '</p:grpSp>'),
    rels: [rel('rIdPng', 'image', '../media/image1.png'), rel('rIdEmf', 'image', '../media/image2.emf'), rel('rIdPoster', 'image', '../media/image1.png'), rel('rIdClip', 'video', '../media/clip1.mp4')],
  },
  5: { // no title, a chart, a diagram, notes
    xml: slide(
      box('Lower box', 500000, 4800000, para(run('Second text box, lower on the slide'))) +
      box('Upper box', 500000, 600000, para(run('First text box, higher on the slide'))) +
      frameOf('http://schemas.openxmlformats.org/drawingml/2006/chart', `<c:chart r:id="rIdChart"/>`, 1500000) +
      frameOf('http://schemas.openxmlformats.org/drawingml/2006/diagram', `<dgm:relIds r:dm="rIdDm" r:lo="rIdLo" r:qs="rIdQs" r:cs="rIdCs"/>`, 3300000)),
    rels: [rel('rIdChart', 'chart', '../charts/chart1.xml'), rel('rIdDm', 'diagramData', '../diagrams/data1.xml')],
    notes: notes(para(run('Notes on the last slide.'))),
  },
};
const enExtra = { 'ppt/charts/chart1.xml': strToU8(chart), 'ppt/diagrams/data1.xml': strToU8(diagram) };
const deckEn = zipSync(deck([3, 1, 2, 4, 5], en, { extra: enExtra }), ZOPT);
write('deck.pptx', deckEn);
write('deck.pptm', zipSync({ ...deck([3, 1, 2, 4, 5], en, { main: 'application/vnd.ms-powerpoint.presentation.macroEnabled.main+xml', extra: { ...enExtra, 'ppt/vbaProject.bin': new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0, 0, 0, 0]) } }) }, ZOPT));
write('deck.ppsx', zipSync(deck([3, 1], { 1: en[1], 3: en[3] }, { main: 'application/vnd.openxmlformats-officedocument.presentationml.slideshow.main+xml' }), ZOPT));
write('damaged.pptx', deckEn.subarray(0, Math.floor(deckEn.length * 0.55)));
const ole = new Uint8Array(1536); ole.set([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); ole.set(strToU8('EncryptedPackage'), 512);
write('password.pptx', ole);

// ---------------------------------------------------------------- Hebrew deck (right to left)
const R1 = ' rtl="1" algn="r"';
const he = (s, rpr = '', at = '') => `<a:r><a:rPr lang="he-IL"${at}>${rpr}</a:rPr><a:t>${esc(s)}</a:t></a:r>`;
const hp = (inner, ppr = '', at = '') => para(inner, ppr, R1 + at);
const hebrew = {
  1: {
    xml: slide(title('סקירה רבעונית', 'ctrTitle', xfrm(500000, 1500000, 8000000, 900000)).replace('<a:p>', `<a:p><a:pPr${R1}/>`) +
      sp('Subtitle', '<p:ph type="subTitle" idx="1"/>', xfrm(500000, 2600000), body(hp(he('תוצאות ותוכניות לשנה הקרובה'))))),
  },
  2: {
    xml: slide(
      title('סדר היום').replace('<a:p>', `<a:p><a:pPr${R1}/>`) +
      box('Left column', 500000, 1700000, hp(he('עמודה שמאלית, ראשונה בקובץ'))) +
      box('Right column', 4800000, 1700000, hp(he('עמודה ימנית, צריכה להופיע ראשונה'))) +
      sp('Content', '<p:ph idx="1"/>', xfrm(500000, 2600000), body(hp(he('הנקודה הראשונה')), hp(he('נקודה משנית'), '', ' lvl="1"'), hp(he('הנקודה השנייה עם ') + he('מודגש', '', ' b="1"') + he(' ומספר 2026')), hp(he('מספרים: '), '<a:buAutoNum type="arabicPeriod"/>'))) +
      table(500000, 4300000, `<a:tr h="400000">${tc('אזור')}${tc('הכנסות')}${tc('שנה')}</a:tr><a:tr h="400000">${tc('צפון')}${tc('1,200')}${tc('2026')}</a:tr>`),
    ),
    notes: notes(hp(he('הערות דובר בעברית'))),
  },
  3: {
    xml: slide(title('Summary in English') + sp('Content', '<p:ph idx="1"/>', '', body(para(run('An English slide inside the Hebrew deck')))))
  },
};
write('deck-he.pptx', zipSync(deck([1, 2, 3], hebrew, { rtl: true }), ZOPT));

// ---------------------------------------------------------------- OpenDocument presentation
const OD = 'xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:presentation="urn:oasis:names:tc:opendocument:xmlns:presentation:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" xmlns:svg="urn:oasis:names:tc:opendocument:xmlns:svg-compatible:1.0" xmlns:xlink="http://www.w3.org/1999/xlink"';
const frame = (cls, x, y, inner) => `<draw:frame${cls ? ` presentation:class="${cls}"` : ''} svg:x="${x}cm" svg:y="${y}cm" svg:width="20cm" svg:height="3cm">${inner}</draw:frame>`;
const tb = (...ps) => `<draw:text-box>${ps.join('')}</draw:text-box>`;
const content = `${X}<office:document-content ${OD}><office:automatic-styles>
<style:style style:name="B" style:family="text"><style:text-properties fo:font-weight="bold"/></style:style>
<style:style style:name="I" style:family="text"><style:text-properties fo:font-style="italic"/></style:style>
<style:style style:name="dp-hidden" style:family="drawing-page"><style:drawing-page-properties presentation:visibility="hidden"/></style:style>
<text:list-style style:name="Num"><text:list-level-style-number text:level="1"/></text:list-style>
</office:automatic-styles><office:body><office:presentation>
<draw:page draw:name="page1">
${frame('subtitle', 2, 7, tb('<text:p>Results for the year</text:p>'))}
${frame('title', 2, 2, tb('<text:p>Quarterly review</text:p>'))}
<presentation:notes><draw:frame presentation:class="notes"><draw:text-box><text:p>Notes for the first page.</text:p></draw:text-box></draw:frame></presentation:notes>
</draw:page>
<draw:page draw:name="page2">
${frame('title', 2, 1, tb('<text:p>Agenda</text:p>'))}
${frame('outline', 2, 3, tb('<text:list><text:list-item><text:p>Plain, <text:span text:style-name="B">bold</text:span> and <text:span text:style-name="I">italic</text:span></text:p><text:list><text:list-item><text:p>Nested point</text:p></text:list-item></text:list></text:list-item><text:list-item><text:p>Second point with <text:a xlink:href="https://example.com/plan">a link</text:a> and <text:a xlink:href="javascript:alert(1)">a hostile one</text:a></text:p></text:list-item></text:list>', '<text:list text:style-name="Num"><text:list-item><text:p>Step one</text:p></text:list-item><text:list-item><text:p>Step two</text:p></text:list-item></text:list>'))}
<draw:frame svg:x="2cm" svg:y="10cm" svg:width="4cm" svg:height="3cm"><draw:image xlink:href="Pictures/a.png"/><svg:title>A teal banner</svg:title></draw:frame>
<presentation:notes><draw:frame presentation:class="notes"><draw:text-box><text:p>Notes for the agenda.</text:p></draw:text-box></draw:frame></presentation:notes>
</draw:page>
<draw:page draw:name="page3" draw:style-name="dp-hidden">
${frame('title', 2, 1, tb('<text:p>Roadmap</text:p>'))}
<draw:frame svg:x="2cm" svg:y="4cm" svg:width="15cm" svg:height="4cm"><table:table><table:table-header-rows><table:table-row><table:table-cell><text:p>Phase</text:p></table:table-cell><table:table-cell><text:p>Owner</text:p></table:table-cell></table:table-row></table:table-header-rows>
<table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>Launch</text:p></table:table-cell><table:covered-table-cell/></table:table-row></table:table></draw:frame>
</draw:page>
</office:presentation></office:body></office:document-content>`;
write('small.odp', zipSync({ mimetype: [strToU8('application/vnd.oasis.opendocument.presentation'), { level: 0 }], 'content.xml': strToU8(content), 'Pictures/a.png': png() }, ZOPT));
