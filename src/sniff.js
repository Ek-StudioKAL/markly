// What a file is, told from its first bytes rather than its name. Loaded only when the name says
// nothing or turned out wrong: an unknown or missing extension, or a "text" file that isn't text.
//   sniffBytes(head, name) -> { ext, label, apps?, program? }   for a file that isn't text
//   sniffText(text)        -> an extension ('json', 'py', …) or null, for text of no known type
// `ext` is one that fileType() knows when Markly can show the file. `apps` names programs to
// suggest when the system has none for it, and `program` marks what could run when opened.

// By extension, for files whose bytes say too little (or only "a zip"): [label, programs that open it].
const ADOBE = 'Photoshop, Affinity or Photopea', OFFICE = 'Microsoft Office or LibreOffice', CAD = 'AutoCAD, FreeCAD or an online viewer';
const VIDEO = 'VLC or IINA', ZIP = 'your system’s archive tool', E3D = 'Blender';
const KNOWN = {
  psd: ['Photoshop document', ADOBE], psb: ['Photoshop document', ADOBE], ai: ['Illustrator document', 'Illustrator, Affinity or Inkscape'],
  eps: ['EPS drawing', 'Illustrator, Affinity or Inkscape'], indd: ['InDesign document', 'InDesign'], idml: ['InDesign document', 'InDesign or Affinity'], xd: ['Adobe XD document', 'Adobe XD'],
  sketch: ['Sketch document', 'Sketch or Figma'], fig: ['Figma document', 'Figma'], afphoto: ['Affinity document', 'Affinity'], afdesign: ['Affinity document', 'Affinity'], xcf: ['GIMP picture', 'GIMP'], kra: ['Krita picture', 'Krita'],
  pdf: ['PDF', 'a PDF reader or a web browser'], doc: ['Word 97–2003 document', OFFICE], ppt: ['PowerPoint 97–2003 presentation', OFFICE], mpp: ['Project plan', 'Microsoft Project'], vsdx: ['Visio drawing', 'Microsoft Visio or LibreOffice'],
  one: ['OneNote notebook', 'OneNote'], msg: ['Outlook message', 'Outlook'], pub: ['Publisher document', OFFICE], accdb: ['Access database', 'Microsoft Access'], mdb: ['Access database', 'Microsoft Access'],
  pages: ['Pages document', 'Pages, or iCloud.com in a browser'], numbers: ['Numbers spreadsheet', 'Numbers, or iCloud.com in a browser'], key: ['Keynote presentation', 'Keynote, or iCloud.com in a browser'],
  zip: ['Zip archive', ZIP], rar: ['RAR archive', 'The Unarchiver, Keka or 7-Zip'], '7z': ['7-Zip archive', 'The Unarchiver, Keka or 7-Zip'], gz: ['Gzip archive', ZIP], tgz: ['Gzip archive', ZIP], tar: ['Tar archive', ZIP], bz2: ['Bzip2 archive', ZIP], xz: ['XZ archive', 'The Unarchiver, Keka or 7-Zip'], zst: ['Zstandard archive', 'Keka or 7-Zip'],
  mobi: ['Kindle book', 'Kindle or Calibre'], azw3: ['Kindle book', 'Kindle or Calibre'], djvu: ['DjVu document', 'DjView or Okular'],
  dwg: ['AutoCAD drawing', CAD], step: ['3D model', 'FreeCAD or Fusion'], stl: ['3D model', E3D], blend: ['Blender file', E3D], fbx: ['3D model', E3D], glb: ['3D model', E3D], '3mf': ['3D model', 'your 3D printer’s slicer'], skp: ['SketchUp model', 'SketchUp'],
  ...Object.fromEntries(['mp4', 'm4v', 'mov', 'webm', 'mkv', 'avi', 'wmv', 'flv'].map((e) => [e, ['Video', VIDEO]])),
  ...Object.fromEntries(['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus', 'wma', 'aiff'].map((e) => [e, ['Audio', VIDEO]])),
  prproj: ['Premiere project', 'Premiere Pro'], aep: ['After Effects project', 'After Effects'], mid: ['MIDI music', 'GarageBand or another music program'],
  sqlite: ['SQLite database', 'DB Browser for SQLite'], db: ['Database', 'DB Browser for SQLite'], parquet: ['Parquet table', 'DuckDB or Python'],
  ttf: ['Font', 'your system’s font viewer'], otf: ['Font', 'your system’s font viewer'], ttc: ['Font', 'your system’s font viewer'], woff: ['Web font'], woff2: ['Web font'],
  heic: ['HEIC photo', 'Photos or Preview'], heif: ['HEIF photo', 'Photos or Preview'], tif: ['TIFF picture', ADOBE], tiff: ['TIFF picture', ADOBE], cr2: ['Camera raw photo', 'Lightroom, Photos or darktable'], cr3: ['Camera raw photo', 'Lightroom, Photos or darktable'], nef: ['Camera raw photo', 'Lightroom, Photos or darktable'], arw: ['Camera raw photo', 'Lightroom, Photos or darktable'], dng: ['Camera raw photo', 'Lightroom, Photos or darktable'], raf: ['Camera raw photo', 'Lightroom, Photos or darktable'],
  jar: ['Java program', '', 1], apk: ['Android app', '', 1], exe: ['Windows program', '', 1], dll: ['Program library', '', 1], msi: ['Windows installer', '', 1], dmg: ['Disk image', '', 1], iso: ['Disk image', '', 1], pkg: ['Mac installer', '', 1], deb: ['Linux package', '', 1], rpm: ['Linux package', '', 1], appimage: ['Linux program', '', 1], dylib: ['Program library', '', 1], so: ['Program library', '', 1],
  class: ['Java class', '', 1], pyc: ['Compiled Python', '', 1], wasm: ['WebAssembly program', '', 1],
};
const known = (ext, extra) => { const k = KNOWN[ext]; return k ? { ext, label: k[0], apps: k[1] || '', program: !!k[2], ...extra } : null; };

const ascii = (b, at, n) => { let s = ''; for (let i = at; i < at + n && i < b.length; i++) s += String.fromCharCode(b[i]); return s; };
const starts = (b, ...x) => x.every((v, i) => b[i] === v);
const extOf = (name) => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : ''; };
const shown = (ext, label) => ({ ext, label, apps: '', program: false }); // Markly shows these itself

/** A zip says what it holds through the names of its first parts (they come first in the file). */
function zipKind(b, ext) {
  const s = ascii(b, 0, b.length);
  const mime = /mimetype(application\/[\w.+-]+)/.exec(s)?.[1] || '';
  if (mime) {
    if (mime.includes('epub')) return 'epub';
    if (mime.includes('opendocument.text')) return 'odt';
    if (mime.includes('opendocument.spreadsheet')) return 'ods';
    if (mime.includes('opendocument.presentation')) return 'odp';
  }
  if (s.includes('Index/Document.iwa') || s.includes('Index/Metadata.iwa')) return ['pages', 'numbers', 'key'].includes(ext) ? ext : 'pages';
  if (/(^|[^\w/])word\//.test(s)) return 'docx';
  if (/(^|[^\w/])xl\//.test(s)) return s.includes('xl/workbook.bin') ? 'xlsb' : 'xlsx';
  if (/(^|[^\w/])ppt\//.test(s)) return 'pptx';
  if (s.includes('AndroidManifest.xml')) return 'apk';
  if (s.includes('META-INF/MANIFEST.MF')) return 'jar';
  return null;
}

/** What a file that isn't text is. Always answers; `unknown` when neither bytes nor name tell. */
export function sniffBytes(b, name = '') {
  const ext = extOf(name);
  const a4 = ascii(b, 0, 4), a8 = ascii(b, 4, 4);
  if (starts(b, 0x89, 0x50, 0x4e, 0x47)) return shown('png', 'PNG picture');
  if (starts(b, 0xff, 0xd8, 0xff)) return shown('jpg', 'JPEG picture');
  if (a4 === 'GIF8') return shown('gif', 'GIF picture');
  if (a4 === 'RIFF') {
    const t = ascii(b, 8, 4);
    if (t === 'WEBP') return shown('webp', 'WebP picture');
    if (t === 'WAVE') return known('wav');
    if (t === 'AVI ') return known('avi');
  }
  if (starts(b, 0x42, 0x4d) && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0) return shown('bmp', 'BMP picture');
  if (starts(b, 0, 0, 1, 0) && b[4] > 0 && b[5] === 0) return shown('ico', 'Icon');
  if (a4 === '%PDF') return ext === 'ai' ? known('ai') : known('pdf'); // Illustrator files are PDFs inside
  if (a4 === '8BPS') return known('psd');
  if (starts(b, 0x49, 0x49, 0x2a, 0) || starts(b, 0x4d, 0x4d, 0, 0x2a)) return /^(cr2|nef|arw|dng)$/.test(ext) ? known(ext) : known('tiff');
  if (a8 === 'ftyp') {
    const brand = ascii(b, 8, 4);
    if (/^avi[fs]/.test(brand)) return shown('avif', 'AVIF picture');
    if (/^(hei|hev|mif1|msf1)/.test(brand)) return known('heic');
    if (brand === 'crx ') return known('cr3');
    if (/^M4[AB]/.test(brand)) return known('m4a');
    return known(brand === 'qt  ' ? 'mov' : 'mp4');
  }
  if (starts(b, 0x1a, 0x45, 0xdf, 0xa3)) return ascii(b, 0, 64).includes('webm') ? known('webm') : known('mkv');
  if (a4 === 'OggS') return known('ogg');
  if (a4 === 'fLaC') return known('flac');
  if (ascii(b, 0, 3) === 'ID3' || (b[0] === 0xff && (b[1] & 0xe6) === 0xe2 && (b[2] & 0xf0) !== 0xf0)) return known('mp3');
  if (b[0] === 0xff && (b[1] & 0xf6) === 0xf0) return known('aac');
  if (a4 === 'MThd') return known('mid');
  if (ascii(b, 0, 5) === '{\\rtf') return { ext: 'rtf', label: 'Rich text', apps: '', program: false };
  if (starts(b, 0x50, 0x4b, 3, 4) || starts(b, 0x50, 0x4b, 5, 6)) {
    const z = zipKind(b, ext);
    if (z) return known(z) || { ext: z, label: 'Document', apps: OFFICE, program: false };
    return (KNOWN[ext] && known(ext)) || known('zip');
  }
  if (starts(b, 0xd0, 0xcf, 0x11, 0xe0)) { // an OLE file: Office 97–2003 and others; the name tells which
    if (/^(xls|xla|xlt)$/.test(ext)) return { ext: 'xls', label: 'Excel', apps: OFFICE, program: false };
    return known(ext) || { ext: 'ole', label: 'Office 97–2003 document', apps: OFFICE, program: false };
  }
  if (a4 === 'Rar!') return known('rar');
  if (starts(b, 0x37, 0x7a, 0xbc, 0xaf)) return known('7z');
  if (starts(b, 0x1f, 0x8b)) return known('gz');
  if (ascii(b, 0, 3) === 'BZh') return known('bz2');
  if (starts(b, 0xfd, 0x37, 0x7a, 0x58)) return known('xz');
  if (starts(b, 0x28, 0xb5, 0x2f, 0xfd)) return known('zst');
  if (ascii(b, 257, 5) === 'ustar') return known('tar');
  if (ascii(b, 0, 15) === 'SQLite format 3') return known('sqlite');
  if (a4 === 'wOFF') return known('woff');
  if (a4 === 'wOF2') return known('woff2');
  if (a4 === 'OTTO') return known('otf');
  if (a4 === 'ttcf') return known('ttc');
  if (starts(b, 0, 1, 0, 0, 0) && b[5] < 64) return known('ttf');
  if (ascii(b, 0, 6) === 'bplist') return { ext: 'bplist', label: 'Binary property list', apps: 'Xcode', program: false };
  if (a4 === 'PAR1') return known('parquet');
  if (starts(b, 0, 0x61, 0x73, 0x6d)) return known('wasm');
  if (ascii(b, 0, 2) === 'MZ') return known('exe');
  if (a4 === '\x7fELF') return { ext: 'elf', label: 'Linux program', apps: '', program: true };
  const m = ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0;
  if ([0xcffaedfe, 0xcefaedfe, 0xfeedface, 0xfeedfacf].includes(m)) return { ext: 'macho', label: 'Mac program', apps: '', program: true };
  if (m === 0xcafebabe) return b[7] < 45 ? { ext: 'macho', label: 'Mac program', apps: '', program: true } : known('class'); // the count of parts, or Java's version
  return known(ext) || { ext: '', label: ext ? `${ext.toUpperCase()} file` : 'Unknown type', apps: '', program: false, unknown: true };
}

const SHEBANG = [[/python/, 'py'], [/node|deno|bun/, 'js'], [/ruby/, 'rb'], [/perl/, 'pl'], [/php/, 'php'], [/lua/, 'lua'], [/pwsh/, 'ps1'], [/Rscript/, 'r'], [/groovy/, 'groovy'], [/(?:ba|z|k|da|fi)?sh\b/, 'sh']];
const XML_ROOT = { svg: 'svg', html: 'html', plist: 'plist', rss: 'rss', feed: 'atom', kml: 'kml', gpx: 'gpx' };

/** The extension that fits a text with no telling name, or null: only what is certain enough. */
export function sniffText(text) {
  const t = text.slice(0, 4096).replace(/^\ufeff/, '');
  const s = t.trimStart();
  if (!s) return null;
  const bang = /^#!(.*)/.exec(t);
  if (bang) return SHEBANG.find(([re]) => re.test(bang[1]))?.[1] || null;
  if (t.startsWith('%PDF-')) return 'pdf'; // a PDF without compressed parts reads as text
  if (s.startsWith('{\\rtf')) return 'rtf';
  if (/^<!doctype html/i.test(s) || /^<html[\s>]/i.test(s)) return 'html';
  if (/^<\?php/.test(s)) return 'php';
  if (/^<\?xml\s/.test(s) || /^<svg[\s>]/.test(s)) {
    const root = /<(?:\w+:)?([a-zA-Z]+)[\s>]/.exec(s.replace(/<\?[\s\S]*?\?>|<!--[\s\S]*?-->|<![^>]*>/g, ''))?.[1];
    return XML_ROOT[root] || 'xml';
  }
  if (/^(diff --git |--- \S.*\n\+\+\+ )/.test(s)) return 'diff';
  if (s.startsWith('BEGIN:VCALENDAR')) return 'ics';
  if (s.startsWith('BEGIN:VCARD')) return 'vcf';
  if (/^[[{]/.test(s)) {
    // A whole small file must parse. Of a longer one only the start is looked at: a key or a value that opens it.
    if (text.length <= 4096 && !/\n/.test(s.trimEnd())) { try { JSON.parse(s); return 'json'; } catch { return null; } }
    if (/^\{"[^\n]*\}\r?\n\{"/.test(s)) return 'jsonl';
    if (/^\{\s*("(?:[^"\\]|\\.)*"\s*:|\})/.test(s) || /^\[\s*([[{"\]]|-?\d+(\.\d+)?\s*[,\]])/.test(s)) {
      if (text.length > 1e6) return 'json';
      try { JSON.parse(text); return 'json'; } catch { return null; }
    }
    if (/^\[[\w .:"-]+\]\s*\n\s*[\w.-]+\s*=/.test(s)) return 'ini';
    return null;
  }
  if (/^---\s*\n[\w"'-]+\s*:/.test(s)) return /\n---\s*\n[\s\S]*(^|\n)#{1,6} /.test(s) ? 'md' : 'yaml';
  // Markdown without its extension: a heading, and something else only Markdown has
  if (/(^|\n)#{1,6} \S/.test(s) && /(\]\((https?:|[\w./#-]+\))|\n```|\n\s*[-*] \S[^\n]*\n\s*[-*] |\*\*\S)/.test(s) && !/^#{1,2} .*\n[\w.-]+\s*=/.test(s)) return 'md';
  return null;
}
