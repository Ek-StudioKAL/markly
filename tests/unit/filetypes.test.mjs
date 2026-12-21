import test from 'node:test';
import assert from 'node:assert/strict';
import { fileType, isViewable, isMarkdownPath, MD_EXT, OTHER_EXT, WORD_EXT, RTF_EXT, ODT_EXT, EPUB_EXT, SKILL_EXT, SHEET_EXT, SLIDES_EXT, NOTEBOOK_EXT, MAIL_EXT, IMAGE_EXT, MEDIA_EXT } from '../../src/filetypes.js';
import { sniff } from '../../src/viewer.js';

const kind = (n) => fileType(n)?.kind ?? null;

test('kinds by name', () => {
  const rows = {
    'a.md': 'md', 'A.MARKDOWN': 'md', 'a.mdx': 'md', 'CHANGELOG.md': 'md', 'LICENSE.md': 'md',
    'a.txt': 'text', 'a.TXT': 'text', 'a.log': 'text', 'a.rst': 'text', 'a.adoc': 'text', 'a.out': 'text',
    README: 'text', LICENSE: 'text', 'readme.rst': 'text', 'changelog.txt': 'text', 'History.txt': 'text',
    'data.csv': 'csv', 'x.tsv': 'csv', 'news.csv': 'csv',
    'a.json': 'json', 'a.JSONC': 'json', 'a.json5': 'json', 'a.geojson': 'json', 'a.webmanifest': 'json', '.eslintrc.json': 'json', 'history.json': 'json',
    'page.html': 'html', 'a.htm': 'html', 'install.html': 'html',
    'a.py': 'code', 'a.svg': 'code', 'a.xml': 'code', 'readme.xml': 'code', 'a.yml': 'code', 'authors.yaml': 'code', 'config.toml': 'code',
    '/p/q/a.rs': 'code', 'C:\\p\\a.go': 'code', 'a.tsx': 'code', 'a.cmd': 'code', 'todo.sh': 'code', 'version.py': 'code', 'license.rs': 'code',
    Makefile: 'code', makefile: 'code', Dockerfile: 'code', 'a.dockerfile': 'code', 'Dockerfile.dev': 'code', Jenkinsfile: 'code',
    '.gitignore': 'code', '.npmignore': 'code', '.editorconfig': 'code',
    '.env': 'code', '.env.local': 'code', '.env.example': 'code', 'x.env': 'code',
  };
  for (const [name, want] of Object.entries(rows)) assert.equal(kind(name), want, name);
});

test('Word documents are read as bytes, up to 25 MB', () => {
  for (const n of ['a.docx', 'A.DOCX', '/p/report.docx', 'macro.docm']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).max], ['docx', 'Word', 25 * 1024 * 1024], n);
  assert.deepEqual([fileType('a.doc').kind, fileType('a.doc').label], ['docx', 'Word 97–2003']); // olddoc.js
  assert.equal(fileType('a.md').max, undefined);
});

test('code languages, formatters and labels', () => {
  const rows = [
    // name, lang, fmt, label
    ['a.py', 'python', undefined, 'Python'],
    ['a.mjs', 'javascript', 'babel', 'JavaScript'],
    ['a.tsx', 'typescript', 'babel-ts', 'TSX'],
    ['a.yml', 'yaml', 'yaml', 'YAML'],
    ['config.toml', 'ini', undefined, 'TOML'],
    ['a.svg', 'xml', 'xml', 'SVG'],
    ['.gitignore', 'bash', undefined, 'Git ignore'],
    ['Makefile', 'makefile', undefined, 'Makefile'],
    ['Dockerfile', 'dockerfile', undefined, 'Dockerfile'],
    ['Dockerfile.dev', 'dockerfile', undefined, 'Dockerfile'],
    ['.env.local', 'ini', undefined, 'Environment'],
    ['a.proto', 'protobuf', undefined, 'Protocol Buffers'],
    ['a.css', 'css', 'css', 'CSS'],
  ];
  for (const [name, lang, fmt, label] of rows) {
    const t = fileType(name);
    assert.equal(t.lang, lang, `${name} lang`);
    assert.equal(t.fmt, fmt, `${name} fmt`);
    assert.equal(t.label, label, `${name} label`);
  }
});

test('json, html, csv and text details', () => {
  assert.deepEqual(fileType('a.json'), { kind: 'json', lang: 'json', fmt: 'json', label: 'JSON', ext: 'json' });
  assert.deepEqual(fileType('a.html'), { kind: 'html', lang: 'xml', fmt: 'html', label: 'HTML', ext: 'html' });
  assert.equal(fileType('x.tsv').sep, '\t');
  assert.equal(fileType('x.csv').sep, null);
  assert.equal(fileType('a.log').mono, true);
  assert.equal(fileType('a.out').mono, true);
  assert.equal(fileType('a.txt').mono, false);
  assert.equal(fileType('a.log').label, 'Log');
});

test('names are case-insensitive and may carry a full path of either style', () => {
  assert.equal(fileType('/Users/me/Notes/README.MD').kind, 'md');
  assert.equal(fileType('C:\\Users\\me\\a.PY').kind, 'code');
  assert.equal(fileType('/some.dir/Makefile').lang, 'makefile', 'a dot in a folder name is ignored');
  assert.equal(fileType('/some.dir/README').kind, 'text');
});

test('a bare-name stem decides only when the extension is not a known data type', () => {
  assert.equal(kind('history.json'), 'json');
  assert.equal(kind('readme.xml'), 'code');
  assert.equal(kind('news.csv'), 'csv');
  assert.equal(kind('install.html'), 'html');
  assert.equal(kind('license.rs'), 'code');
});

// Not viewable today (audit finding F1). These pin the CURRENT answer so a change is a deliberate
// decision: when a type is added in stage 5, move it out of this list and into the table above.
test('spreadsheets: Excel and OpenDocument, up to 25 MB', () => {
  for (const e of SHEET_EXT) assert.deepEqual([fileType('a.' + e).kind, fileType('a.' + e).max], ['sheet', 25 * 1024 * 1024], e);
});

test('presentations: PowerPoint and OpenDocument, up to 50 MB', () => {
  for (const e of SLIDES_EXT) assert.deepEqual([fileType('a.' + e).kind, fileType('a.' + e).max], ['pptx', 50 * 1024 * 1024], e);
  assert.deepEqual(['a.pptx', 'a.PPTM', 'x.ppsx', 'x.potx'].map((n) => fileType(n).label), ['PowerPoint', 'PowerPoint', 'PowerPoint', 'PowerPoint']);
  assert.equal(fileType('/p/deck.odp').label, 'Presentation');
  assert.equal(kind('a.ppt'), null); // the old binary format
});

test('pictures, sound and video are shown from disk, never read as text', () => {
  for (const e of IMAGE_EXT.filter((x) => x !== 'svg')) assert.deepEqual([fileType('a.' + e).kind, fileType('a.' + e).max], ['image', undefined], e);
  assert.equal(fileType('a.svg').kind, 'code');
  for (const e of MEDIA_EXT) assert.equal(fileType('a.' + e).kind, 'media', e);
  assert.deepEqual(['a.MOV', 'a.mp3'].map((n) => fileType(n).label), ['Video', 'Audio']);
  assert.equal(kind('notice.png'), 'image'); // not the text file NOTICE
});

test('a name that says nothing: fileType returns null and the contents decide (sniff.js)', () => {
  const nope = ['a.ppt', 'a.pem', 'Podfile', 'Brewfile'];
  for (const n of nope) assert.equal(fileType(n), null, n);
  assert.equal(isViewable('a.ppt'), false);
});

test('PDF: drawn by pdf.js, asked about from 50 MB, read up to 200 MB', () => {
  assert.deepEqual(fileType('Report.PDF'), { kind: 'pdf', label: 'PDF', ext: 'pdf', max: 200 * 1024 * 1024, ask: 50 * 1024 * 1024 });
  assert.equal(isViewable('a.pdf'), true);
});

test('degenerate names', () => {
  for (const n of ['a', '', '.', 'x.', 'a.tar.gz', 'notes.todo']) assert.equal(fileType(n), null, JSON.stringify(n));
  assert.equal(kind('.md'), 'md', 'a dotfile named .md counts as Markdown (quirk, pinned)');
});

test('isMarkdownPath and isViewable agree with fileType', () => {
  assert.equal(isMarkdownPath('a.md'), true);
  assert.equal(isMarkdownPath('a.txt'), false);
  assert.equal(isMarkdownPath('a.md.txt'), false);
  assert.equal(isViewable('a.py'), true);
  assert.equal(isViewable('a.bin'), false);
});

test('more text types: each has a view that shows it well', () => {
  const rows = [
    ['a.jsonl', 'code', 'json', 'JSON Lines'], ['a.ndjson', 'code', 'json', 'JSON Lines'],
    ['a.srt', 'text', undefined, 'Subtitles'], ['a.vtt', 'text', undefined, 'Subtitles'], ['a.ass', 'text', undefined, 'Subtitles'],
    ['a.ics', 'text', undefined, 'Calendar'], ['a.vcf', 'text', undefined, 'Contact card'],
    ['a.tex', 'code', 'latex', 'LaTeX'], ['a.bib', 'code', 'latex', 'BibTeX'], ['a.sty', 'code', 'latex', 'LaTeX'],
    ['a.vue', 'code', 'xml', 'Vue'], ['a.svelte', 'code', 'xml', 'Svelte'], ['a.dart', 'code', 'dart', 'Dart'],
    ['a.ex', 'code', 'elixir', 'Elixir'], ['a.exs', 'code', 'elixir', 'Elixir'], ['a.erl', 'code', 'erlang', 'Erlang'],
    ['a.hs', 'code', 'haskell', 'Haskell'], ['a.scala', 'code', 'scala', 'Scala'], ['a.groovy', 'code', 'groovy', 'Groovy'],
    ['build.gradle', 'code', 'groovy', 'Gradle'], ['a.clj', 'code', 'clojure', 'Clojure'], ['a.tf', 'code', undefined, 'Terraform'],
    ['a.hcl', 'code', undefined, 'HCL'], ['a.j2', 'code', 'django', 'Jinja'], ['a.jinja', 'code', 'django', 'Jinja'],
    ['a.po', 'code', undefined, 'Gettext'], ['a.pot', 'code', undefined, 'Gettext'], ['a.strings', 'code', undefined, 'Strings'],
    ['a.resx', 'code', 'xml', 'XML'], ['a.csproj', 'code', 'xml', 'MSBuild'], ['a.vcxproj', 'code', 'xml', 'MSBuild'],
    ['a.sln', 'code', undefined, 'Solution'], ['a.props', 'code', 'xml', 'MSBuild'], ['a.targets', 'code', 'xml', 'MSBuild'],
    ['a.kml', 'code', 'xml', 'KML'], ['a.gpx', 'code', 'xml', 'GPX'], ['a.rss', 'code', 'xml', 'RSS'], ['a.atom', 'code', 'xml', 'Atom'],
    ['a.reg', 'code', undefined, 'Registry file'], ['yarn.lock', 'code', undefined, 'Lock file'], ['a.ino', 'code', 'cpp', 'Arduino'],
    ['a.service', 'code', 'ini', 'systemd'], ['a.timer', 'code', 'ini', 'systemd'], ['a.mount', 'code', 'ini', 'systemd'],
    ['a.code-workspace', 'json', 'json', 'JSON'],
    ['.zshrc', 'code', 'bash', 'Shell'], ['.bashrc', 'code', 'bash', 'Shell'], ['.gitconfig', 'code', 'ini', 'Git config'], ['.npmrc', 'code', 'ini', 'npm config'],
  ];
  for (const [name, k, lang, label] of rows) {
    const t = fileType(name);
    assert.ok(t, name);
    assert.equal(t.kind, k, `${name} kind`);
    assert.equal(t.lang, lang, `${name} lang`);
    assert.equal(t.label, label, `${name} label`);
  }
  assert.equal(fileType('a.ass').mono, true);
  assert.equal(fileType('a.srt').mono, false);
});

test('.psv and .tab are tables with their own separator; look-alike names stay tables', () => {
  assert.deepEqual([fileType('a.psv').kind, fileType('a.psv').sep], ['csv', '|']);
  assert.deepEqual([fileType('a.tab').kind, fileType('a.tab').sep], ['csv', '\t']);
  assert.equal(fileType('news.psv').kind, 'csv');
  assert.equal(fileType('history.tab').kind, 'csv');
  assert.equal(fileType('version.lock').kind, 'code');
});

test('Rich text is read as bytes, up to 25 MB, and viewed like a Word document', () => {
  for (const n of ['a.rtf', 'A.RTF', '/p/letter.rtf', 'readme.rtf']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).ext, fileType(n).max], ['docx', 'Rich text', 'rtf', 25 * 1024 * 1024], n);
  assert.deepEqual(RTF_EXT, ['rtf']);
  assert.equal(fileType('a.rtfd'), null); // a folder on the Mac
});

test('OpenDocument text (25 MB) and EPUB books (50 MB) are read as bytes and viewed like Word documents', () => {
  for (const n of ['a.odt', 'A.ODT', '/p/letter.odt', 'readme.odt', 'a.ott', 'a.fodt']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).max], ['docx', 'OpenDocument', 25 * 1024 * 1024], n);
  for (const n of ['a.epub', 'A.EPUB', '/p/novel.epub', 'readme.epub']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).ext, fileType(n).max], ['docx', 'EPUB', 'epub', 50 * 1024 * 1024], n);
  assert.deepEqual(ODT_EXT, ['odt', 'ott', 'fodt']); assert.deepEqual(EPUB_EXT, ['epub']);
  assert.equal(fileType('a.odm'), null); assert.equal(fileType('a.mobi'), null); assert.equal(fileType('a.azw3'), null);
});

test('notebooks and e-mail messages are read as bytes, up to 25 MB, each with its own kind', () => {
  for (const n of ['a.ipynb', 'A.IPYNB', '/p/analysis.ipynb', 'readme.ipynb']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).ext, fileType(n).max], ['notebook', 'Notebook', 'ipynb', 25 * 1024 * 1024], n);
  for (const n of ['a.eml', 'A.EML', '/p/message.eml', 'readme.eml']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).ext, fileType(n).max], ['mail', 'E-mail', 'eml', 25 * 1024 * 1024], n);
  assert.deepEqual([NOTEBOOK_EXT, MAIL_EXT], [['ipynb'], ['eml']]);
  assert.equal(fileType('a.emlx'), null);
  assert.equal(fileType('.ipynb_checkpoints'), null);
});

test('the Open dialog lists every type Markly views, once', () => {
  for (const e of MD_EXT) assert.equal(fileType('x.' + e)?.kind, 'md', e);
  for (const e of OTHER_EXT) assert.ok(isViewable('x.' + e) && fileType('x.' + e).kind !== 'md', e);
  const all = [...MD_EXT, ...OTHER_EXT, ...WORD_EXT, ...RTF_EXT, ...ODT_EXT, ...EPUB_EXT, ...NOTEBOOK_EXT, ...MAIL_EXT];
  for (const e of WORD_EXT) assert.equal(fileType('x.' + e)?.kind, 'docx', e);
  assert.equal(new Set(all).size, all.length);
  for (const e of ['txt', 'log', 'csv', 'json', 'html', 'yaml', 'env', 'dockerfile', 'jsonl', 'srt', 'tf', 'psv', 'code-workspace']) assert.ok(all.includes(e), e);
});

test('the separator of a .csv', () => {
  assert.equal(sniff('a,b,c\n1,2,3\n'), ',');
  assert.equal(sniff('a;b;c\n1,5;2,5;3\n2,5;1,0;4\n'), ';'); // decimal commas
  assert.equal(sniff('Report for May, June\na;b;c\n1;2;3\n4;5;6\n'), ';'); // a title first
  assert.equal(sniff('a;b;c\n1;2;3\n\nnote\n'), ';'); // a line without separators
  assert.equal(sniff('a;b\n1;"one,\ntwo, three"\n2;x\n'), ';'); // a break inside a quoted cell
  assert.equal(sniff('a;b\n' + 'x'.repeat(9000) + ';y\n'), ';'); // the sample ends inside a row
  assert.equal(sniff('one\ntwo\n'), ',');
});

test('links to programs and scripts stay blocked (UNSAFE_EXT)', async () => {
  const fs = await import('node:fs');
  const src = fs.readFileSync(new URL('../../src/app.js', import.meta.url), 'utf8');
  const a = src.indexOf('new RegExp(', src.indexOf('const UNSAFE_EXT')), b = src.indexOf("'i');", a) + 4;
  const re = new Function('return ' + src.slice(a, b))();
  for (const e of ['exe', 'bat', 'cmd', 'ps1', 'sh', 'py', 'js', 'reg', 'app', 'command', 'jar', 'desktop', 'rb', 'pl', 'dmg', 'msi']) assert.ok(re.test('x.' + e), e);
  // none of the newly viewable names is launchable except where it was blocked before (.reg)
  for (const e of ['jsonl', 'srt', 'tex', 'vue', 'tf', 'psv', 'ics', 'service', 'ino', 'lock', 'sln', 'csproj', 'hs', 'ex', 'erl'])
    assert.ok(!re.test('x.' + e) || e === 'reg', e);
});

test('Claude skills (.skill, a zip) are read as bytes, up to 50 MB, and viewed like Word documents', () => {
  for (const n of ['a.skill', 'A.SKILL', '/p/report-writer.skill']) assert.deepEqual([fileType(n).kind, fileType(n).label, fileType(n).ext, fileType(n).max], ['docx', 'Skill', 'skill', 50 * 1024 * 1024], n);
  assert.deepEqual(SKILL_EXT, ['skill']);
  assert.equal(fileType('SKILL.md').kind, 'md'); // the file inside a skill's folder is plain Markdown
});

test('macOS Open With (tauri.macos.conf.json) lists every type Markly views, never as the default', async () => {
  const fs = await import('node:fs');
  const conf = JSON.parse(fs.readFileSync(new URL('../../src-tauri/tauri.macos.conf.json', import.meta.url), 'utf8')).bundle.fileAssociations;
  const listed = conf.flatMap((g) => g.ext);
  assert.equal(new Set(listed).size, listed.length);
  for (const g of conf) assert.deepEqual([g.role, g.rank], ['Viewer', 'Alternate'], g.name);
  for (const e of listed) assert.ok(isViewable('x.' + e), e);
  // names such as .gitignore and Dockerfile have no extension to list
  const bare = ['dockerfile', 'gitignore', 'gitattributes', 'dockerignore', 'npmignore', 'editorconfig', 'gitconfig', 'npmrc', 'zshrc', 'bashrc', 'zprofile', 'bash_profile', 'profile'];
  assert.deepEqual([...MD_EXT, ...OTHER_EXT, ...WORD_EXT, ...RTF_EXT, ...ODT_EXT, ...EPUB_EXT, ...SKILL_EXT, ...SHEET_EXT, ...SLIDES_EXT, ...NOTEBOOK_EXT, ...MAIL_EXT, ...IMAGE_EXT, ...MEDIA_EXT].filter((e) => !listed.includes(e) && !bare.includes(e)), []);
});
