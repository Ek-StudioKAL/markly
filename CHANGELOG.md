# Changelog

## Unreleased

### Added
- **Themes**: the theme button opens a small menu. Light and Dark are as they were and stay the defaults; Sage, Mist
  and Paper are softer light pages for those who want less glare. Ctrl+Shift+L still goes System, Light, Dark.

### Changed
- Video and sound are not played. The card for such a file has a button that opens it in the default app.
- Skills, books and OpenDocument files with many parts open far faster (4,000 files: 0.1 s to read, not 47), and
  Rich Text up to twice as fast. PowerPoint files are read one part at a time.

### Fixed
- E-mail: a video or sound in a message was fetched on opening, which told the sender. Nothing is fetched now.
- E-mail: "Last, First" sent as an encoded name showed as two people; some malformed messages froze the window.
- A long CSV or spreadsheet used far more memory than its rows need (20,000 rows: 821 MB, now 507). Over 1,000 rows,
  the row numbers scroll sideways with the table instead of staying in view.
- Linux and macOS: "Open in the default app" did nothing for a file in a hidden folder (.config, .cache).
- A PDF could open slightly wider than its room.
- Rich Text from LibreOffice: raised and lowered text. Presentations from LibreOffice: no stray "image not shown".

## 1.8.4 — 2026-12-22

### Added
- Folder browser: the arrow beside a folder shows its first files in place, Markdown on top, and *See more…* goes into
  it. On the keyboard, → shows them and → again goes in; ← goes back.
- The contents sidebar can be resized: drag its edge, double-click it to reset. The width is remembered.
- **Wrap long lines** in the header of every code block. Plain text blocks wrap from the start (unless they are drawn
  with lines, such as a folder tree); code scrolls until you press the button, and shares its choice with code files.
  *Copy* still copies the lines as written.

### Fixed
- **macOS 13**: PDFs didn't open, because pdf.js needs parts that this system's WebKit lacks. Markly now supplies them.
  HEIC photos that WebKit can't show are decoded by macOS.
- The JSON graph cut the longest key of each box with "…" on older versions of WebKit.
- The card for a file Markly can't show said "You have no program for it" above the programs that open it.
- The block being read stays at the top when the text gets wider or narrower: a panel opens, closes or is resized.
- The folder browser says when a folder is slow to list, and where to look for macOS's question about access to
  Documents, Desktop or Downloads. It used to stay blank until that was answered.
- The README names the version of macOS Markly needs. Updating Safari doesn't update the engine Markly runs in.

## 1.8.3 — 2026-12-21

### Added
- **Open any file.** Markly tells a file by its contents when the name says nothing or is wrong: a Word file
  renamed `.txt` opens as Word, and a script with no extension is highlighted. A file it can't show gets a card
  that says what it is, with its size and date, the system's picture of it (Quick Look on macOS), and the
  programs that open it: the default as a button, others as links. Programs and installers are named but never
  offered to be opened. Unknown bytes can still be shown as text.
- **Large files open on request.** Text over 10 MB asks first: *Show the beginning* or *Show the end* (2 MB,
  and the end opens at its last line, as a log is read), *Open anyway*, or open it in the default app. Once part of a
  file is shown, the toolbar switches between *Beginning*, *End* and *All*, and a line where the text stops says
  how much more there is. Files over 64 MB open whole only in their program. Large JSON, very long lines and
  very long files are shown without colours so they stay fast; a 4.4 MB one-line JSON now opens in 2 seconds
  instead of 98.
- **PDF**, with [pdf.js](https://mozilla.github.io/pdf.js/): pages drawn as they come into view, text you can
  select, copy and find, links, the PDF's outline in Contents, zoom, *Fit the width* and *Dark pages*. A
  password-protected PDF asks for its password. PDFs of up to 50 pages print. Scripts in PDFs never run and
  forms are shown, not filled in. Asks first above 50 MB, up to 200 MB. Chinese, Japanese and Korean text in fonts the
  PDF doesn't carry is read with Adobe's character maps, which come with Markly. The toolbar says when text
  can't be shown in full: text that can't be read as letters, a character map that couldn't be loaded, or a PDF
  with no text at all (a scan). Drawn pages share about 256 MB, however far you zoom.
- **Pictures**: PNG, JPEG, GIF, WebP, AVIF, BMP, ICO (and TIFF and HEIC on macOS) fit the
  window, zoom and drag, on a light or dark background. Video and sound are
  not played: the card for such a file has a button that opens it in your own player.
- **SVG** shows as a picture, with a switch to its code. The picture can run no script and load nothing.
- **More documents** in the reading view:
  - OpenDocument text (`.odt`, `.ott`, `.fodt`) and **EPUB** books (chapters in order, pictures, links between
    chapters; books with DRM get a clear message).
  - Word 97–2003 (`.doc`) on macOS, through the system's converter: text, lists and tables.
  - **Jupyter notebooks** (`.ipynb`): Markdown cells with math, highlighted code, and the saved outputs: text,
    tables, pictures and errors. Nothing runs. *Notebook* or *Source*.
  - **E-mail** (`.eml`): headers, the message, inline pictures and the list of attachments. Pictures from the
    web are never loaded, so nobody learns that you opened it.
  - **Claude skills** (`.skill`): the skill's name and description, its files, SKILL.md, and every other file
    under its path: guides formatted, scripts highlighted (never run), pictures shown. Links between the files
    jump within the page.
- Folder browser: *Open in* the file's own program (*Open in Preview*, *Open in Excel*, …) on the right-click
  menu. Not offered for programs and scripts.
- Text files in UTF-16 without a byte-order mark are read correctly.
- macOS: *Open With* lists Markly for PDFs, pictures, notebooks, e-mail, books and skills too,
  never as the default.

### Changed
- macOS: *Open in Finder* in the folder browser is now *Show in Finder*, as the system says it.
- The security policy lets the app fetch its own bundled files, which PDF fonts need. Nothing from the web.

## 1.8.2 — 2026-12-19

### Added
- **Documents**, read-only, in a view made for reading rather than a copy of the page. Contents, find, zoom,
  printing, pins and highlights work in them. Macros never run, and pictures linked from the web aren't fetched.
  - **Word** (`.docx`, `.docm`) and **Rich Text** (`.rtf`): headings, lists, tables, links, footnotes and
    pictures. Up to 25 MB.
  - **PowerPoint** (`.pptx`, `.pptm`, `.ppsx`, `.potx`) and OpenDocument (`.odp`): an outline of the deck, with
    each slide's title, text, tables, pictures and speaker notes. Simple charts are shown as a table of their
    numbers. Up to 50 MB.
  - **Excel** (`.xlsx`, `.xlsm`, `.xlsb`, `.xls`) and OpenDocument (`.ods`): each sheet is a table, with the
    sheets along the bottom. Formulas are shown as a tooltip and never calculated. Up to 25 MB, and the first
    100,000 rows of a sheet.
  - Damaged, password-protected and oversized files, and zip bombs, get a clear message.
- **Graph** view for JSON files, next to *Formatted* and *Original*: objects and lists are boxes joined by lines,
  with a colour for each main branch. Drag or scroll to move, Ctrl+wheel or pinch to zoom, fold what you don't
  need, and right-click to copy a path or a value.
- **Tables** (CSV and spreadsheets): a filter for each column (`word`, `!word`, `=exact`, `>5`, `10..20`), a
  *Columns* menu to hide columns, *Copy as Markdown table*, and the sum and average of a sorted column of numbers.
- **Status bar**: lines, words and characters (or rows, slides or nodes), the size of the selection, and the
  file's size, encoding and type.
- **Source** view for Markdown files, at the same place in the document.
- Folder browser: *Open in Finder* (*Show in Explorer* on Windows) and *Copy file path* on the right-click menu.
- More text and data files: `.psv`, `.tab`, `.jsonl`, `.srt`, `.vtt`, `.ics`, `.vcf`, `.tex`, `.tf`, `.vue`, `.gpx`,
  `.dart` and others. Hebrew (Windows-1255) and Western (Windows-1252) text files are recognized.

### Changed
- The tools for a file are in a toolbar above it, in the same order for every type. The title bar has back and
  forward buttons, open, recent files, theme and the folder browser.
- Tables keep their headings and row numbers in sight while you scroll, with tighter rows and number headings
  over their numbers.
- The separator of a `.csv` file is detected more reliably.
- Keyboard focus is shown in the accent colour.

## 1.8.1 — 2026-12-19

### Added
- **Several windows.** New window (Ctrl+N; ⌘N on macOS). *Open in new window* for links to files, recent
  files and files in the folder browser: Ctrl+click (⌘-click), middle-click or right-click, or Ctrl+Enter
  (⌘↵) in the folder list. Dropping several files opens the first one here and the others in windows of
  their own, up to 8 in all. A link's `#heading` isn't followed in a new window.
- Theme, zoom, page width, contents, recent files, pins and highlights stay in step between windows.
- **Open by path**: paste a path with *Or paste a path* on the start screen or with Go to (Ctrl+G). Quotes,
  `~`, `$HOME` and `file://` links are understood, and a folder opens in the folder browser.
- macOS:
  - A full menu bar, with the shortcuts next to their commands.
  - Files opened from the Finder get a window each. Markly stays open when its last window closes.
  - The toolbar is the title bar, with the window buttons in it, and drags the window.
  - Listed under *Open With* for every file type it opens, always as an alternative.

### Changed
- Printing is always on white, whatever the theme.
- The folder browser button is on the right of the toolbar, where its panel opens, and page width is on
  the left.
- Labels are in sentence case, with fewer text sizes and weights.

### Fixed
- macOS: windows appeared only after about 1.5 seconds. They now open in about 0.2.
- macOS: the app bundle is signed ad hoc, so its signature is valid. It is still not notarized.
- The Formatted view of JSON with comments failed when a comment came between a value and its comma.

### Security
- DOMPurify 3.5.1, and `ws` 8.23.4 in the build tools. `npm audit` reports nothing.

## 1.8.0 — 2026-11-15

### Added
- **Copy reference**: copies where something is, to point an AI agent (or a person) at it: the file,
  the lines in the file, the section and a quote, such as `docs/guide.md:42-45 (Install › Windows)`
  followed by `> Run the setup file. …`. Select text, or right-click a paragraph, heading, list item,
  table row or code line, and choose *Copy reference*; or press Ctrl+Alt+C (⌥⌘C on macOS), which
  takes the selection or the top of the window. It is also in the Copy menu, where it shows what it
  will copy. A selection inside a paragraph gives its own lines. Text and code files refer to their
  lines too, also in the Formatted view (where the rows aren't the file's lines) and in CSV tables
  (where a quoted cell can span lines). The path is relative to the Git repository for files tracked
  in one, and an earlier version from the file history names its commit.
- **Go to** (Ctrl+G; ⌃G on macOS, as ⌘G finds the next match there): the way back from an agent's
  answer. Type a line number, or paste a reference: `docs/guide.md:42-45`, `docs/guide.md:42:7`,
  `@docs/guide.md`, `guide.md#L42-L45`, a GitHub or GitLab link to the file, or a whole reference
  copied with *Copy reference* (its first line is used). Markly opens the file if it isn't the open
  one, trying the path from the top of the Git repository, then from the open file's folder and the
  folders above it, scrolls to the lines and lights them up for a moment (a single code line on its
  own where the browser engine can). Alt+← goes back. In the Formatted view, the file's lines are
  found among the formatted rows.

## 1.7.0 — 2026-11-15

### Added
- **Page width** button in the toolbar (Ctrl+Shift+X; ⇧⌘X on macOS) that cycles through
  *Normal*, *Wide tables* and *Wide page*, and is remembered. *Wide tables* keeps the text column
  and lets a top-level table that needs more room grow past it, centred, up to about 1,400px; tables
  that already fit, and tables inside lists, quotes and callouts, are unchanged. *Wide page* widens
  the whole column (up to about 1,400px), in Markdown and plain text files. Printing is unchanged.
- macOS: Markly is offered under *Open With* for `.env` files too, as on Windows.
- Right-to-left text in code blocks and text files. A code block without highlighting (no language,
  or `text`) that is written in Hebrew or Arabic now reads right to left, its header included, and so
  do the Hebrew and Arabic lines of plain text files. Each line follows its own first letter, so an
  English line or a URL inside a Hebrew block stays left to right, and a line with no letters follows
  the block. Long lines still scroll sideways, in either direction. Highlighted code always stays left
  to right, now also inside a right-to-left list item, where it used to be laid out right to left.

### Fixed
- Hebrew and Arabic lists with blank lines between their items, quotes of more than one paragraph,
  and callouts (`> [!NOTE]` and friends) kept their numbers, bullets or bar on the left, though their
  text was right-aligned. They now take the direction of their text, and a callout's title follows it.
- macOS: *Print / Save as PDF* (and ⌘P) did nothing. The web view needs a permission to print
  there that Windows and Linux don't.
- macOS: on a Mac without the Command Line Tools, opening a file in a Git repository could make
  macOS offer to install them, every time (Apple's `/usr/bin/git` is only a stub then). Markly now
  uses that git only when the tools are installed, and also finds Git from Homebrew or MacPorts.
- macOS and Linux: closing the folder browser with its shortcut (⇧⌘E; Ctrl+Shift+E on Linux) after
  clicking one of its buttons left nothing focused, so the arrow keys and Page Down didn't scroll the
  document until you clicked it. WebKit doesn't focus a button when you click it; the document now
  gets the focus in that case too.
- macOS with Safari 15.4 to 16.3 (such as macOS 10.15): no Mermaid diagram loaded, and YAML files
  weren't formatted, because the bundle used JavaScript syntax that Safari only parses from 16.4. The
  build now also targets Safari 15.4, the oldest the Mac app supports, and adds the `-webkit-` CSS
  prefixes older WebKit needs (so interface text such as the toolbar can't be selected by mistake).
- macOS with Safari before 17: a Mermaid diagram with a link failed ("URL.canParse is not a
  function"), and use case diagrams failed before Safari 17.4. Markly now supplies those two functions.
- macOS with Safari before 16.2: the banner shown while viewing an earlier version from the file
  history was see-through, so the document showed behind it when scrolling.

### Security
- Updated DOMPurify (3.4.17), markdown-it (15.0.3) and Mermaid (12.2.0, which uses a fixed KaTeX) for
  published advisories, including two ways a crafted Markdown file could make rendering very slow.

### Changed
- CI runs the Rust tests on Windows, Linux and macOS.
- CI runs the UI checks in WebKit, the engine of the macOS and Linux apps, as well as in Chrome. The
  checks (`tools/interact.mjs`) use Playwright instead of Puppeteer (`BROWSER=webkit` picks WebKit), and a
  run that stops early now fails CI instead of passing.

## 1.6.0 — 2026-10-24

### Added
- **Pins**: right-click a paragraph, heading, list item, code line or table row and choose *Pin this
  spot* to mark a place to come back to (Ctrl+F2 pins the top of the window; ⌘F2 on macOS). F2 and
  Shift+F2 go to the next and previous pin, wrapping around. A pinned block gets a bar in the margin.
- **Highlights**: select text, right-click and choose *Highlight* (green, so find's yellow matches
  stay visible on it). Highlighting across an existing highlight joins the two; right-click a
  highlight to remove it.
- Pins and highlights are listed in the sidebar under the contents, where a click goes to one and
  × removes it. The sidebar also opens for them in text, code and data files. They are kept by
  Markly per file (the file is never changed) and follow their text when the file is edited:
  a pin by the start of its paragraph (else its section), a highlight by its text and the words
  around it. Not shown on earlier versions from the file history.
- **Continue where you left off**: reopening a file (recent files, folder browser, command line,
  drag and drop) returns to the place you were reading, by the section on screen, so edits above it
  don't move it. Following a link still opens at the top or the anchor, and Back / Forward return
  to where you were in the page as before.
- **URLs in code and plain text open with Ctrl+click** (⌘-click on macOS) in your default browser:
  in Markdown code blocks and inline code, and in text, code, JSON, CSV and HTML source views. A
  plain click still selects text. Hovering a URL shows a hint, and holding Ctrl shows it as a link.
- **Right-click menu.** On selected text: *Copy* and *Search Google for “…”*, or *Open in browser*
  when the selection is a web address. On a web link or a URL in code: *Open link in browser* and
  *Copy link address* (*Copy email address* for `mailto:` links). Esc or a click elsewhere closes it.
- **Link tooltips always show the address**, so a link's text can't hide where it goes: now also
  for links with their own title (shown first, the address below) and for links to other files.
- **Middle-click** opens a web link, or a URL in code, in your default browser.

### Changed
- **New tagline: *Read anything, beautifully.*** Markly opens more than Markdown now, so the welcome
  screen (*Open a file…*), the sample banner, the README and the app's descriptions in the
  installers, Windows *Open with* and the Linux app menu say so.
- **Open dialog** (Ctrl+O): titled *Open a file*, and it lists every type Markly opens by default
  (Markdown, text, code and data) instead of Markdown only. *Markdown*, *Text, code and data* and
  *All files* are still in the type list.

### Fixed
- **Web links open in your default browser.** Clicking an `https://`, `http://`, `mailto:` or
  `tel:` link showed "Not allowed to open url …": the window was allowed to open URLs, but no
  address was in scope.
- The Copy menu showed *Copy formatted* for Markdown files too, where it does nothing. It now only
  appears in the Formatted view of code and data files.
- Copying or searching for a selected heading no longer includes its hidden `#` anchor.

## 1.5.0 — 2026-10-23

### Added
- **Folder browser: filter by file type.** The filter button opens a menu listing the file types in
  the current folder with a count for each (Markdown, JSON, Python, Environment, …). Pick one or
  several to show only those files, or show every file, or only the files Markly opens. Folders
  always stay visible; the choice carries over to other folders and is remembered. The status line
  says how many files are shown. Replaces the *only Markdown* switch (that setting carries over).
- **`.env` files**: `.env` and its variants (`.env.local`, `.env.example`, `.env.production`, …)
  open highlighted and are listed in the folder browser (other dot-files stay hidden). The Windows
  installer offers Markly in *Open with* for `.env`.

### Changed
- **New look.** A teal accent replaces the purple across the app: Markdown files in the folder
  browser, selected rows, toggles and the contents highlight. Diagrams use matching teal tones.
- **New icon**: a teal bookmark with an "M", on a transparent background, in the installers, the
  window and taskbar, and the welcome screen. The sample banner uses it too.
- **Better contrast**: secondary text (status line, counts, menu headings, captions) now meets
  WCAG AA (4.5:1) in both themes, and buttons in the accent color use dark text in dark mode.

### Performance
- Folder browser: a listing is classified and sorted once, so changing the filter only redraws the
  list; rows scrolled out of view are not laid out or painted; and listings no longer carry a full
  path per entry (the panel joins folder and name), which makes them 50–75% smaller.

## 1.4.0 — 2026-10-13

### Added
- **Text, code and data files.** Markly now opens more than Markdown, read-only as always:
  - **Plain text** (`.txt`, `.log`, `.text`, and extension-less `README`, `LICENSE`, `CHANGELOG` and
    similar): a calm reading view with wrapped lines and comfortable type. Line numbers and a
    monospace font are a click away; logs open in monospace.
  - **Code and config** (Python, JavaScript/TypeScript, JSON, YAML, TOML, INI/CFG/CONF/.env, HTML,
    CSS/SCSS, XML/SVG, SQL, shell/PowerShell/batch, Rust, Go, Java, C/C++, C#, Ruby, PHP, Kotlin,
    Swift, Lua, Dockerfile, .gitignore, .editorconfig and more): syntax highlighting with line
    numbers, plus a Wrap toggle.
  - **CSV/TSV** as a table in the Markdown table style. Click a column header to sort (numbers sort
    as numbers; a third click restores file order), or switch to Raw.
  - **HTML**: the source, or a **Preview**. The preview is sanitized like Markdown and shown in a
    sandboxed frame. Scripts can't run, links don't go anywhere, and nothing is loaded from the
    network (only inline styles and local images).
  - **Formatted / Original** toggle: JSON, YAML, XML/SVG, HTML, CSS/SCSS/Less and JavaScript/TypeScript
    are shown nicely formatted by default, like Prettier in an editor. JSON keeps its key order,
    number text and comments (JSONC). Formatting changes only what you see, never the file. If a
    file can't be parsed, Markly shows it as written with a short note. Files over 1 MB are shown as
    written.
  - **Copy formatted** in the Copy menu when the formatted view is on screen. *Copy content* still
    copies the file exactly as it is on disk.
  - Files over 5 MB open as plain text (no highlighting or formatting). Binary files show a short
    "not a text file" message. UTF-8 and UTF-16 files with a byte-order mark are decoded correctly.
  - Find, zoom, themes, auto-reload, recent files, back/forward, the window title and file history
    (diffs and *view at this commit*) all work for these files.
- **Folder browser**: these files can be opened from the panel too, and are listed with muted
  per-type icons. Markdown keeps its accent colour.
- Links from a Markdown document to these files open them in Markly.
- Installers offer Markly in *Open with* for `.txt .log .json .yaml .yml .toml .ini .csv .xml .html
  .htm .css .js .ts .py`. These are never made the default; Markdown registration is unchanged.

### Changed
- `.txt` files open in the plain-text view instead of being rendered as Markdown.

### Performance
- Opening a Markdown file is unchanged: the new views, formatters and their styles are separate
  chunks that load only when such a file is opened, and Prettier's parsers load per language
  (TypeScript uses Prettier's Babel parser rather than the 900 KB TypeScript plugin). Rendered
  Markdown is identical to 1.3.0 (pixel-identical screenshots, identical HTML).

### Fixed
- Folder browser: after closing the panel with Esc, focus stays in the document, so keys no longer
  reach the hidden folder list.

## 1.3.0 — 2026-10-12

### Added
- **File history**: when the open file is tracked in a Git repository, a History button appears in the
  header (Ctrl+Shift+H, ⇧⌘H on macOS). The check runs after the document is shown, so it never delays it.
  - The history lists every commit that changed the file, following renames (`git log --follow`): short
    hash, subject, author, and relative and local date. An *Uncommitted changes* entry at the top shows
    staged and unstaged edits against the last commit.
  - Click a commit to see exactly how the file changed in it: green/red lines with old and new line
    numbers, hunk headers and word-level highlights. Switch between Unified and Split (side-by-side)
    views; the choice is remembered.
  - *View file at this commit* (or Enter) renders the Markdown as it was then, read-only, under a banner
    with *Back to history* and *Return to current version* (or Esc).
  - Ctrl+click (⌘-click) a second commit to compare two commits. Each hash has a copy button.
  - Keyboard: ↑ ↓ Home End PageUp PageDown to move through commits, Esc to close.
  - Markly runs the `git` command-line tool you have installed and only reads the repository. It never
    runs a command that changes it, and turns off pagers, external diff tools, text-conversion filters
    and fsmonitor hooks. Calls time out after 20 s, and very large diffs are cut off with a note.
    If Git isn't installed, the history explains that instead.
  - The history code and styles load only when the history is first opened.

## 1.2.0 — 2026-10-08

### Added
- **Folder browser**: a panel on the right side of the window. Open it with the toolbar button
  next to Contents, or with Ctrl+Shift+E (⇧⌘E on macOS).
  - It shows the current document's folder, with the full path and a copy button, clickable
    breadcrumbs and an Up button.
  - Folders are listed first, sorted naturally.
  - Double-click a folder to open it. Click a Markdown file to open it in the same window.
  - Markdown files are shown in the accent colour. Other files are dimmed and never launched.
  - Hidden files are not shown.
  - The current file is highlighted, and the panel follows it to its folder.
  - Optional filter: show only Markdown files.
  - Full keyboard navigation (arrows, Enter, Backspace, type-ahead).
  - The panel is resizable, refreshes when the folder changes, and remembers whether it was open,
    its width and its filter.
  - It explains empty folders and folders it has no permission to open.
  - On Windows it can go up to "This PC" to switch drives.
  - It loads on first use, so start-up is unchanged while the panel is closed.
- **Copy** button in the header, next to Find. It opens a small menu:
  - **Copy path** copies the open file's full path with the OS's own separators. Ctrl+Shift+C does the
    same (⇧⌘C on macOS).
  - **Copy content** copies the file's raw Markdown source as read from disk, not the rendered HTML.
    Line endings, tabs and Unicode are kept as they are; a UTF-8/UTF-16 byte-order mark is not included.

  A checkmark and a short "Copied" toast confirm the copy. The button is disabled when no file is open.

### Fixed
- Release workflow: the release is now reliably found or created, so installers are attached to it
  (v1.1.0's builds were skipped and the files were attached by hand). Existing tags can be rebuilt
  with `gh workflow run release.yml -f tag=vX.Y.Z`, which replaces files that have the same names.
- macOS releases are a **universal** `.dmg` (Intel and Apple silicon). v1.1.0 shipped only an Apple
  silicon build.

## 1.1.0 — 2026-10-08

### Added
- **Linux**: `.deb`, `.rpm` and `.AppImage` builds. The desktop entry registers Markly for
  `text/markdown` (`Exec=markly %f`), so it appears under *Open With*.
- **macOS** (unsigned, untested on real hardware): `.dmg` (Apple silicon for v1.1.0). Markly is
  offered under *Open With* for `.md`, `.markdown`, `.mdown` and `.mkd` (as an alternate viewer,
  not the default), and Finder double-clicks work whether or not Markly is already running.
  The UI shows ⌘ instead of Ctrl, and ⌘[ / ⌘] go back and forward.
- GitHub Actions: CI builds for Windows, Linux and macOS on every push and pull request, and a
  release workflow that publishes all installers when a `v*` tag is pushed.
- `build-linux.sh`, plus benchmark and verification tools in `tools/`.

### Changed
- Faster first render, with identical output (pixel-identical screenshots and identical HTML):
  - The text font is preloaded, and the browser's default text rendering is used, so pages are laid out once.
  - Highlight.js grammars, the YAML parser and KaTeX's stylesheet now load only when a document needs them.
  - The start-up bundle is about 46% smaller.
- The Windows/Linux executable is built for size (`opt-level = "z"`).
- Links to macOS app bundles, scripts and installers, and to Linux launchers, scripts and packages,
  are never launched from documents (on top of the existing Windows list).

## 1.0.0 — 2026-10-08

First release: a lightweight Markdown viewer for Windows (Tauri 2 + WebView2).
- CommonMark + GitHub Flavored Markdown: tables, task lists, footnotes, alerts, `==highlight==` and emoji.
- Syntax highlighting with copy buttons, KaTeX math and Mermaid diagrams (both loaded only when used).
- YAML front matter panel, and automatic right-to-left layout for Hebrew and Arabic.
- Light and dark themes that follow Windows, table of contents, find, zoom, and print / Save as PDF.
- Opens files from the command line, double-click, *Open with* or drag and drop. Keeps recent files,
  follows relative links and images, and reloads when the file changes.
- Remembers window size and position, theme, zoom and sidebar state.
- Strips scripts and unsafe HTML, and never launches executables from links.
- Per-user NSIS installer that registers *Open with* without taking over `.md`, plus a portable exe.
