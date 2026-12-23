// What kind of view a file gets, decided from its name (part of the start-up bundle, so kept tiny).
//   md    Markdown (the main renderer)
//   text  plain text (readable view)
//   code  highlighted source with line numbers (lang = highlight.js name)
//   csv   table (sortable) or raw
//   json  pretty-printed JSON
//   html  source, or a sandboxed preview
//   sheet spreadsheet, shown as a table (sheet.js)
//   docx  Word document, rich text, OpenDocument text or EPUB book, converted to a simplified view (office.js); `max` is the largest size read
//   pptx  presentation (PowerPoint, .odp), shown as a text outline (office.js, pptx.js)
//   image, media  pictures, sound and video: shown from disk by the web view (picture.js), not read as text
// `ask` is the size from which Markly asks before loading (app.js has the one for text).
// A name that says nothing gets its type from the file's contents (sniff.js).
//   notebook  Jupyter notebook, shown with its outputs (office.js, notebook.js)
//   mail  e-mail message (.eml), shown as headers and body (office.js, mail.js)
//   pdf   PDF document, drawn page by page by pdf.js (pdfview.js, loaded on first use)
// `fmt` names the formatter used by the Formatted view (absent: shown as written).
const CODE = {
  py: 'python', pyw: 'python', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'typescript',
  yaml: 'yaml', yml: 'yaml', toml: 'ini', ini: 'ini', cfg: 'ini', conf: 'ini', env: 'ini', properties: 'ini', editorconfig: 'ini',
  css: 'css', scss: 'scss', less: 'less', xml: 'xml', svg: 'xml', xsd: 'xml', xsl: 'xml', plist: 'xml',
  sql: 'sql', sh: 'bash', bash: 'bash', zsh: 'bash', ps1: 'powershell', psm1: 'powershell', bat: 'dos', cmd: 'dos',
  rs: 'rust', go: 'go', java: 'java', c: 'c', h: 'c', cpp: 'cpp', cc: 'cpp', cxx: 'cpp', hpp: 'cpp', hh: 'cpp', cs: 'csharp',
  rb: 'ruby', php: 'php', kt: 'kotlin', kts: 'kotlin', swift: 'swift', lua: 'lua', pl: 'perl', r: 'r', vb: 'vbnet',
  dockerfile: 'dockerfile', gitignore: 'bash', gitattributes: 'bash', dockerignore: 'bash', npmignore: 'bash',
  diff: 'diff', patch: 'diff', graphql: 'graphql', proto: 'protobuf', mk: 'makefile', nginx: 'nginx',
  tex: 'latex', sty: 'latex', bib: 'latex', hs: 'haskell', scala: 'scala', groovy: 'groovy', gradle: 'groovy', clj: 'clojure',
  erl: 'erlang', ex: 'elixir', exs: 'elixir', dart: 'dart', j2: 'django', jinja: 'django', ino: 'cpp',
  vue: 'xml', svelte: 'xml', resx: 'xml', csproj: 'xml', vcxproj: 'xml', props: 'xml', targets: 'xml', kml: 'xml', gpx: 'xml', rss: 'xml', atom: 'xml',
  service: 'ini', timer: 'ini', mount: 'ini', gitconfig: 'ini', npmrc: 'ini', zshrc: 'bash', bashrc: 'bash', zprofile: 'bash', bash_profile: 'bash', profile: 'bash',
};
// Numbered text without colours (no grammar that fits): the label shown.
const PLAIN = { tf: 'Terraform', hcl: 'HCL', po: 'Gettext', pot: 'Gettext', strings: 'Strings', sln: 'Solution', reg: 'Registry file', lock: 'Lock file' };
// Text formats read as plain text: [label, fixed-width].
const PLAINTEXT = { srt: ['Subtitles', 0], vtt: ['Subtitles', 0], ass: ['Subtitles', 1], ics: ['Calendar', 1], vcf: ['Contact card', 1] };
const FMT = { js: 'babel', mjs: 'babel', cjs: 'babel', jsx: 'babel', ts: 'babel-ts', mts: 'babel-ts', cts: 'babel-ts', tsx: 'babel-ts',
  css: 'css', scss: 'scss', less: 'less', yaml: 'yaml', yml: 'yaml', xml: 'xml', svg: 'xml', xsd: 'xml', xsl: 'xml', plist: 'xml',
  json: 'json', jsonc: 'json', json5: 'json', html: 'html', htm: 'html', xhtml: 'html' };
const LABEL = { python: 'Python', javascript: 'JavaScript', typescript: 'TypeScript', yaml: 'YAML', ini: 'Config', css: 'CSS', scss: 'SCSS',
  less: 'Less', xml: 'XML', sql: 'SQL', bash: 'Shell', powershell: 'PowerShell', dos: 'Batch', rust: 'Rust', go: 'Go', java: 'Java',
  c: 'C', cpp: 'C++', csharp: 'C#', ruby: 'Ruby', php: 'PHP', kotlin: 'Kotlin', swift: 'Swift', lua: 'Lua', perl: 'Perl', r: 'R',
  vbnet: 'VB.NET', dockerfile: 'Dockerfile', diff: 'Diff', latex: 'LaTeX', haskell: 'Haskell', scala: 'Scala', groovy: 'Groovy', clojure: 'Clojure', erlang: 'Erlang', elixir: 'Elixir', dart: 'Dart', django: 'Jinja', graphql: 'GraphQL', protobuf: 'Protocol Buffers', makefile: 'Makefile', nginx: 'nginx' };
const MD = ['md', 'markdown', 'mdown', 'mkd', 'mkdn', 'mdwn', 'mdx'];
const TEXT = ['txt', 'text', 'log', 'out', 'nfo', 'asc', 'rst', 'adoc'];
const TABLE = ['csv', 'tsv', 'psv', 'tab'];
const JSONS = ['json', 'jsonc', 'json5', 'geojson', 'webmanifest', 'code-workspace'];
const HTML = ['html', 'htm', 'xhtml'];
const WORD = ['docx', 'docm', 'doc'];
const RTF = ['rtf'];
const ODT = ['odt', 'ott', 'fodt'];
const EPUB = ['epub'];
const SKILL = ['skill'];
const SHEET = ['xlsx', 'xlsm', 'xlsb', 'xls', 'ods'];
const SLIDES = ['pptx', 'pptm', 'ppsx', 'potx', 'odp'];
const NOTEBOOK = ['ipynb'];
const MAIL = ['eml'];
const PDF = ['pdf'];
const IMAGE = { png: 'PNG', apng: 'PNG', jpg: 'JPEG', jpeg: 'JPEG', jfif: 'JPEG', gif: 'GIF', webp: 'WebP', avif: 'AVIF', bmp: 'BMP', ico: 'Icon', tif: 'TIFF', tiff: 'TIFF', heic: 'HEIC', heif: 'HEIF' };
const VIDEO = ['mp4', 'm4v', 'mov', 'webm'], AUDIO = ['mp3', 'm4a', 'aac', 'wav', 'flac', 'ogg', 'oga', 'opus'];
const MB = 1024 * 1024;
/** The extensions listed in the Open dialog. */
export const IMAGE_EXT = [...Object.keys(IMAGE), 'svg'], MEDIA_EXT = [...VIDEO, ...AUDIO], MD_EXT = MD, WORD_EXT = WORD, SHEET_EXT = SHEET, SLIDES_EXT = SLIDES, RTF_EXT = RTF, ODT_EXT = ODT, EPUB_EXT = EPUB, SKILL_EXT = SKILL, NOTEBOOK_EXT = NOTEBOOK, MAIL_EXT = MAIL, PDF_EXT = PDF;
export const OTHER_EXT = [...TEXT, ...TABLE, ...JSONS, 'jsonl', 'ndjson', ...HTML, ...Object.keys(CODE), ...Object.keys(PLAIN), ...Object.keys(PLAINTEXT)];
// Extension-less names that are plain text (README, LICENSE, …) or code (Makefile, Dockerfile).
const BARE_TEXT = /^(readme|license|licence|copying|authors|contributors|changelog|changes|history|news|notice|todo|install|thanks|version|codeowners)$/i;
const BARE_CODE = { makefile: 'makefile', gnumakefile: 'makefile', dockerfile: 'dockerfile', containerfile: 'dockerfile', gemfile: 'ruby', rakefile: 'ruby', vagrantfile: 'ruby', jenkinsfile: 'javascript' };

const EXT_LABEL = { toml: 'TOML', svg: 'SVG', jsx: 'JSX', tsx: 'TSX', env: 'Environment', editorconfig: 'EditorConfig',
  gitignore: 'Git ignore', gitattributes: 'Git attributes', dockerignore: 'Docker ignore', npmignore: 'npm ignore', plist: 'Property list',
  bib: 'BibTeX', gradle: 'Gradle', vue: 'Vue', svelte: 'Svelte', csproj: 'MSBuild', vcxproj: 'MSBuild', props: 'MSBuild', targets: 'MSBuild',
  kml: 'KML', gpx: 'GPX', rss: 'RSS', atom: 'Atom', ino: 'Arduino', service: 'systemd', timer: 'systemd', mount: 'systemd',
  gitconfig: 'Git config', npmrc: 'npm config' };
const base = (p) => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** { kind, lang?, fmt?, label, ext } or null when Markly doesn't view this kind of file. */
export function fileType(path) {
  const name = base(path);
  const lower = name.toLowerCase();
  const dot = lower.lastIndexOf('.');
  // ".gitignore" style names: the part after the dot is the type
  const ext = dot >= 0 ? lower.slice(dot + 1) : '';
  const stem = dot > 0 ? lower.slice(0, dot) : lower;
  if (MD.includes(ext)) return { kind: 'md', label: 'Markdown', ext };
  if (dot <= 0 && BARE_CODE[lower.replace(/^\./, '')]) { const l = BARE_CODE[lower.replace(/^\./, '')]; return { kind: 'code', lang: l, label: LABEL[l], ext: lower }; }
  if (stem === 'dockerfile' || ext === 'dockerfile') return { kind: 'code', lang: 'dockerfile', label: 'Dockerfile', ext };
  if (TEXT.includes(ext) || (dot < 0 && BARE_TEXT.test(lower)) || (BARE_TEXT.test(stem) && !CODE[ext] && !PLAIN[ext] && !PLAINTEXT[ext] && ext.length <= 4 && ![...TABLE, ...JSONS, ...HTML, ...WORD, ...RTF, ...ODT, ...EPUB, ...SHEET, ...SLIDES, ...NOTEBOOK, ...PDF, ...MAIL, ...VIDEO, ...AUDIO, ...Object.keys(IMAGE)].includes(ext))) return { kind: 'text', label: ext === 'log' ? 'Log' : 'Text', ext, mono: ext === 'log' || ext === 'out' };
  if (PLAINTEXT[ext]) return { kind: 'text', label: PLAINTEXT[ext][0], ext, mono: !!PLAINTEXT[ext][1] };
  if (TABLE.includes(ext)) return { kind: 'csv', label: ext === 'tab' ? 'Tab-separated' : ext.toUpperCase(), ext, sep: ext === 'csv' ? null : ext === 'psv' ? '|' : '\t' };
  if (WORD.includes(ext)) return { kind: 'docx', label: ext === 'doc' ? 'Word 97–2003' : 'Word', ext, max: 25 * MB };
  if (ext === 'rtf') return { kind: 'docx', label: 'Rich text', ext, max: 25 * MB }; // viewed like Word documents; office.js tells them apart by `ext`
  if (ODT.includes(ext)) return { kind: 'docx', label: 'OpenDocument', ext, max: 25 * MB }; // .odt .ott and flat .fodt: office.js tells them apart by `ext`
  if (EPUB.includes(ext)) return { kind: 'docx', label: 'EPUB', ext, max: 50 * MB }; // a book, in the same view
  if (SKILL.includes(ext)) return { kind: 'docx', label: 'Skill', ext, max: 50 * MB }; // a Claude skill (a zip): SKILL.md and its files on one page (skill.js)
  if (SHEET.includes(ext)) return { kind: 'sheet', label: ext === 'ods' ? 'Spreadsheet' : 'Excel', ext, max: 25 * MB, ask: 8 * MB };
  if (SLIDES.includes(ext)) return { kind: 'pptx', label: ext === 'odp' ? 'Presentation' : 'PowerPoint', ext, max: 50 * MB };
  if (ext === 'ipynb') return { kind: 'notebook', label: 'Notebook', ext, max: 25 * MB };
  if (ext === 'eml') return { kind: 'mail', label: 'E-mail', ext, max: 25 * MB };
  if (ext === 'pdf') return { kind: 'pdf', label: 'PDF', ext, max: 200 * MB, ask: 50 * MB }; // pages are drawn as they come into view
  if (IMAGE[ext]) return { kind: 'image', label: IMAGE[ext], ext, ask: 40 * MB };
  if (VIDEO.includes(ext) || AUDIO.includes(ext)) return { kind: 'media', video: VIDEO.includes(ext), label: VIDEO.includes(ext) ? 'Video' : 'Audio', ext };
  if (ext === 'jsonl' || ext === 'ndjson') return { kind: 'code', lang: 'json', label: 'JSON Lines', ext };
  if (PLAIN[ext]) return { kind: 'code', label: PLAIN[ext], ext };
  if (JSONS.includes(ext)) return { kind: 'json', lang: 'json', fmt: 'json', label: 'JSON', ext };
  if (HTML.includes(ext)) return { kind: 'html', lang: 'xml', fmt: 'html', label: 'HTML', ext };
  if (CODE[ext]) return { kind: 'code', lang: CODE[ext], fmt: FMT[ext], label: EXT_LABEL[ext] || LABEL[CODE[ext]], ext };
  // dotenv variants: .env.local, .env.example, .env.production, … (".env" itself is handled above)
  if (lower.startsWith('.env.')) return { kind: 'code', lang: 'ini', label: EXT_LABEL.env, ext: 'env' };
  return null;
}
export const isMarkdownPath = (p) => fileType(p)?.kind === 'md';
/** Files whose name says that Markly shows them. (It opens any other file too, and looks inside.) */
export const isViewable = (p) => !!fileType(p);
