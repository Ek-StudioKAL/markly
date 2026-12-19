import test from 'node:test';
import assert from 'node:assert/strict';
import { fileType, isViewable, isMarkdownPath } from '../../src/filetypes.js';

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
  assert.equal(fileType('a.doc'), null); // the old binary format is not supported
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
test('not yet supported (F1): fileType returns null', () => {
  const nope = ['a.jsonl', 'a.ndjson', 'a.ipynb', 'a.pdf', 'a.png', 'a.jpg', 'a.gif', 'a.webp', 'a.heic', 'a.xlsx',
    'a.srt', 'a.vtt', 'a.ino', 'a.service', 'a.code-workspace', 'a.tf', 'a.hcl', 'a.tex', 'a.bib', 'a.vue', 'a.svelte', 'a.dart', 'a.j2', 'a.lock',
    'a.pem', '.zshrc', '.bashrc', '.gitconfig', '.npmrc', 'Podfile', 'Brewfile'];
  for (const n of nope) assert.equal(fileType(n), null, n);
  assert.equal(isViewable('a.pdf'), false);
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
