# Markly

**Read anything, beautifully.** Markly is a lightweight viewer for Windows, Linux and macOS: Markdown
fully rendered, PDFs, Word, Excel and PowerPoint files, books, notebooks and e-mail in a clean reading view,
pictures and video, and text, code, config and data files (highlighted, formatted, CSV as a table, JSON as a
graph). Any other file gets a card that says what it is and which of your programs open it.
It is a small native shell built with [Tauri 2](https://tauri.app) on top of the system web view
(WebView2 on Windows, WebKitGTK on Linux, WKWebView on macOS), so the app itself is only a few MB. It
reads files and never edits them, and it sends no telemetry.

![A Markdown document in Markly](docs/screenshot-light.png)

<table>
  <tr>
    <td width="50%"><img src="docs/screenshot-graph.png" alt="A JSON file as a graph of boxes joined by coloured lines"><br>JSON as a graph</td>
    <td width="50%"><img src="docs/screenshot-table.png" alt="A CSV file as a table, sorted and filtered, with the sum in the status bar"><br>CSV and Excel as a table you can filter</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshot-slides.png" alt="A PowerPoint file as an outline of its slides"><br>PowerPoint as an outline</td>
    <td width="50%"><img src="docs/screenshot-dark.png" alt="Math and diagrams in dark mode"><br>Math and diagrams, in dark mode</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshot-history.png" alt="The commits that changed a file, and what each one changed"><br>The file's Git history</td>
    <td width="50%"><img src="docs/screenshot-folder-browser.png" alt="The folder browser panel"><br>The folder browser</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshot-files.png" alt="A JSON file, formatted and highlighted"><br>Formatted JSON</td>
    <td width="50%"><img src="docs/screenshot-copy-menu.png" alt="The Copy menu: the path, a reference or the content"><br>Copy a path, a reference or the content</td>
  </tr>
</table>

## Download

From the [latest release](../../releases/latest):

| Platform | File |
|---|---|
| Windows 10/11 x64 | `Markly_1.8.4_x64-setup.exe` (installer) or `Markly_1.8.4_x64_portable.exe` |
| Debian / Ubuntu x64 | `Markly_1.8.4_amd64.deb` |
| Fedora / openSUSE x64 | `Markly-1.8.4-1.x86_64.rpm` |
| Any Linux x64 | `Markly_1.8.4_amd64.AppImage` |
| macOS 12.3 or later (Intel and Apple silicon) | `Markly_1.8.4_universal.dmg` (not notarized) |

## Features

- CommonMark + GitHub Flavored Markdown: tables (wide ones scroll horizontally), task lists, strikethrough,
  autolinks, footnotes, heading anchors, GitHub alerts (`> [!NOTE]` and friends), `==highlight==`, emoji shortcodes
- Syntax highlighting (40+ languages) with copy buttons
- KaTeX math (`$…$`, `$$…$$`, ```` ```math ````) and Mermaid diagrams. Both load only when a document uses them.
- YAML front matter shown as a collapsible “Properties” panel
- Inter for text and JetBrains Mono for code, all bundled. Works fully offline.
- Light and dark themes that follow the system, plus a toggle (System → Light → Dark)
- Automatic right-to-left layout for Hebrew and Arabic: paragraphs, plain-text code blocks and text files.
  Each line of a text block runs the way its own first letter does, and highlighted code stays left to right.
- Table-of-contents sidebar (drag its edge to resize it), find, zoom, print / Save as PDF
- Page width button in the toolbar (Ctrl+Shift+X), cycling through three choices:
  - **Normal**: a readable text column.
  - **Wide tables**: the text column stays as it is, and a table that needs more room grows past it, centred,
    up to about 1,400px, so wide tables scroll sideways less or not at all.
  - **Wide page**: the whole page widens (text, tables, code, plain text files), up to about 1,400px.
- Folder browser panel on the right (Ctrl+Shift+E):
  - Shows the document's folder with breadcrumbs, an Up button and a copyable full path.
  - Click a file to open it: Markdown (accent colour), or text, code and data files (muted, with a type icon). Double-click a folder to go into it.
  - The arrow beside a folder shows its first files in place, Markdown on top; *See more…* goes into the folder.
  - Other files are dimmed and never opened. Hidden files are not shown (except `.env` files).
  - File type filter: show every file, only the files Markly opens, or pick any mix of the types
    found in the folder (Markdown, JSON, Python, …, each with a count). Full keyboard navigation.
  - Right-click a file to open it in its own program, show it in Finder (*Show in Explorer* on Windows),
    or copy its path.
  - Resizable, refreshes when the folder changes, and remembers its state.
- File history for files tracked in Git (Ctrl+Shift+H):
  - Lists every commit that changed the file, following renames, with short hash, subject, author and
    relative and local date, plus an *Uncommitted changes* entry when the working copy differs.
  - Click a commit to see how the file changed in it: GitHub-style green/red lines with line numbers and
    hunk headers, word-level highlights, and a Unified / Split (side-by-side) toggle.
  - *View file at this commit* renders the Markdown as it was then, read-only, with a banner to go back.
  - Ctrl+click a second commit to compare two commits. Each hash has a copy button.
  - Uses the `git` you already have installed, only reads the repository, and loads only when first opened.
- Copy button next to Find: **Copy path** copies the file's full path, and **Copy content** copies the raw
  Markdown source exactly as it is on disk, not the rendered page. Ctrl+Shift+C copies the path.
- **Document / Source** shows a Markdown file rendered or as written, at the same place.
- A status bar counts lines, words and characters, also of the selected text, and names the file's size,
  encoding and type.
- **Copy reference**, to point an AI agent (or a person) at an exact place: select text or right-click a
  paragraph, heading, list item, table row or code line, and choose *Copy reference* (or press
  Ctrl+Alt+C; ⌥⌘C on macOS; with nothing selected it takes the top of the window). It copies the file,
  the lines in the file, the section and a quote:

  ```text
  docs/guide.md:42-45 (Install › Windows)
  > Run the setup file. It installs for the current user only.
  ```

  The lines are those of the file on disk, also in the Formatted view and in CSV tables. The path is
  relative to the Git repository for files tracked in one, and an earlier version from the file
  history says which commit it is.
- **Go to** (Ctrl+G; ⌃G on macOS), the way back: type a line number, or paste a reference from an
  agent's answer, a terminal or a pull request (`docs/guide.md:42-45`, `@docs/guide.md`,
  `guide.md#L42`, a GitHub link to the file, or a whole reference copied with *Copy reference*).
  Markly opens the file (paths are tried from the Git repository's top, then from the open file's
  folder and the folders above it), scrolls to the lines and lights them up for a moment. Alt+← goes
  back.
- Opens files from the command line, by double-click or *Open with*, by drag and drop, with Ctrl+O (⌘O on macOS), or
  from a pasted path (*Or paste a path* on the start screen, or Ctrl+G). Keeps a list of recent files.
- Several windows: a new one with Ctrl+N, and *Open in new window* for links to files, recent files and files in the
  folder browser. Theme, zoom, page width, recent files, pins and highlights stay in step between them.
- Relative images and links resolve from the document's folder. Links to `.md` files (and to text, code and data files) open in Markly
  (Alt+← goes back), and web links open in your default browser (also with middle-click); hovering a link shows its
  real address. URLs in code blocks and in text, code and data files open with Ctrl+click, so a plain click still
  selects text.
- Right-click selected text to copy it or search Google for it (or open it, when it is a web address); right-click a link
  to open it or copy its address.
- Pins and highlights, to find your way back in long files:
  - Right-click a paragraph, heading, list item or code line and choose *Pin this spot* (Ctrl+F2 pins the top of the
    window). F2 / Shift+F2 go to the next / previous pin.
  - Select text, right-click and choose *Highlight*. Right-click it again to remove it.
  - Both are listed in the sidebar under the contents (it opens for them in files without headings too). They follow
    their text when the file is edited, and are kept by Markly per file: the file itself is never changed.
- Reopening a file continues where you left off (a link to it still opens at the top).
- Reloads automatically when the file changes on disk and keeps your scroll position
- Remembers window size, position, theme, zoom, page width and sidebar state
- Strips scripts and unsafe HTML from documents, and never launches executables from links
- Also opens text, code and data files (see [Supported file types](#supported-file-types)):
  - Highlighted code with line numbers, a readable plain-text view, CSV/TSV as a sortable table, and
    HTML as source or a sandboxed preview.
  - A **Formatted / Original** toggle shows JSON, YAML, XML/SVG, HTML, CSS and JS/TS nicely formatted
    (Prettier-style) without ever changing the file. *Copy formatted* copies what you see.
- **Documents**, in a view made for reading, not a copy of the page. Contents, find, zoom, printing,
  pins and highlights work in them too:
  - Word and Rich Text: headings, lists, tables, links, footnotes and pictures. Colours, fonts, headers,
    footers and comments are not shown.
  - PowerPoint: the slides as an outline, in order, with their titles, text, tables, pictures and speaker
    notes. Simple charts become a table of their numbers.
  - Excel: each sheet as a table, with the sheets along the bottom. Cells show the values saved in the file;
    formulas are a tooltip and are never calculated.
  - Macros never run, nothing is fetched from the web, and right-to-left text reads correctly.
- **PDF**, drawn by [pdf.js](https://mozilla.github.io/pdf.js/): pages drawn as you reach them, text to
  select, copy and find, links, the PDF's outline in Contents, zoom, *Fit the width* and *Dark pages*. A PDF with a password asks
  for it, and PDFs of up to 50 pages print. Scripts in a PDF never run. Chinese, Japanese and Korean text reads correctly,
  and the toolbar says when text can't be shown in full, such as in a scan.
- **More to read**, in the same reading view:
  - OpenDocument text and EPUB books, and on macOS Word 97–2003 (`.doc`).
  - Jupyter notebooks: Markdown cells with math, highlighted code and the saved outputs. Nothing runs.
  - E-mail (`.eml`): the message, inline pictures and a list of attachments. Pictures from the web are never
    loaded.
  - Claude skills (`.skill`): the skill's name and description, its files, SKILL.md, and every other file under
    its path. Scripts are shown, never run, and links between the files jump within the page.
- **Pictures, sound and video**: pictures fit the window, zoom and drag, on a light or dark background;
  SVG shows as a picture or its code. Video and audio play in the system's player.
- **Any file**: Markly knows a file by its contents when the name is missing or wrong. Text over 10 MB
  asks first, and can show just its beginning or its end (a log's last lines), then all of it up to 64 MB. A file Markly can't show gets a card with its type, size, the
  system's picture of it (Quick Look on macOS) and the programs that open it. Programs and installers are never
  offered to be opened.
- **Graph** for JSON files: every object and list is a box, joined by lines to what is inside it.
  - Drag or scroll to move, Ctrl+wheel (or pinch) to zoom. Click − or + on a box to fold or open what it
    leads to; the toolbar folds or opens everything, or fits it in the window.
  - Find searches the graph. Double-click a value to see it in the text.
  - Right-click to copy the path of a value (such as `products[0].price`), copy the value, or open a link.
  - Each main branch has its own colour, colours in the file have a swatch, and short lists stay in their row.
- **Tables**, for CSV files and spreadsheets: click a heading to sort.
  - *Filter rows* gives each column a filter: `word`, `!word` (without it), `=exact`, `>5`, `<=5` or `10..20`.
  - *Columns* hides columns, and says whether the first row has the names.
  - The status bar counts the rows that are left, and sums a sorted column of numbers.
  - *Copy as Markdown table* copies the rows and columns you see. Headings and row numbers stay in sight.

## Supported file types

| Type | Extensions | View |
|---|---|---|
| Markdown | `.md` `.markdown` `.mdown` `.mkd` `.mkdn` `.mdwn` `.mdx` | Rendered document |
| Plain text | `.txt` `.text` `.log` `.out` `.nfo` `.rst` `.adoc`, and `README`, `LICENSE`, `CHANGELOG`, `AUTHORS`, … without extension | Wrapped reading view; optional line numbers and monospace |
| Word | `.docx` `.docm` | Simplified reading view |
| Rich Text | `.rtf` | Simplified reading view |
| Spreadsheets | `.xlsx` `.xlsm` `.xlsb` `.xls` `.ods` | A table for each sheet |
| Presentations | `.pptx` `.pptm` `.ppsx` `.potx` `.odp` | Outline of the slides |
| PDF | `.pdf` | Pages, with text to select and find |
| OpenDocument text, books | `.odt` `.ott` `.fodt` `.epub`, and `.doc` on macOS | Simplified reading view |
| Notebooks, e-mail | `.ipynb` `.eml` | Notebook or source; the message |
| Claude skills | `.skill` | The skill and its files on one page |
| Pictures | `.png` `.jpg` `.jpeg` `.jfif` `.gif` `.webp` `.avif` `.bmp` `.ico` `.apng`, and `.tif` `.tiff` `.heic` `.heif` on macOS | Fit to the window, zoom |
| Sound and video | `.mp4` `.m4v` `.mov` `.webm` `.mp3` `.m4a` `.aac` `.wav` `.flac` `.ogg` `.oga` `.opus` | The system's player (codecs depend on the system) |
| JSON | `.json` `.jsonc` `.json5` `.geojson` `.webmanifest` | Highlighted; formatted by default (key order and comments kept), or as a graph |
| JSON Lines | `.jsonl` `.ndjson` | Highlighted |
| YAML | `.yaml` `.yml` | Highlighted; formatted by default |
| XML / SVG | `.xml` `.svg` `.xsd` `.xsl` `.plist` | Highlighted; formatted by default (SVG as a picture or its code) |
| HTML | `.html` `.htm` `.xhtml` | Source (formatted) or sandboxed Preview |
| CSS | `.css` `.scss` `.less` | Highlighted; formatted by default |
| JavaScript / TypeScript | `.js` `.mjs` `.cjs` `.jsx` `.ts` `.tsx` `.mts` `.cts` | Highlighted; formatted by default |
| Config | `.toml` `.ini` `.cfg` `.conf` `.env` (also `.env.local`, `.env.example`, …) `.properties` `.editorconfig` `.gitignore` | Highlighted |
| Data | `.csv` `.tsv` `.psv` `.tab` | Table you can sort and filter, or Raw |
| Subtitles, calendars, contacts | `.srt` `.vtt` `.ass` `.ics` `.vcf` | Plain text |
| Code | `.py` `.sql` `.sh` `.bash` `.zsh` `.ps1` `.bat` `.cmd` `.rs` `.go` `.java` `.c` `.h` `.cpp` `.hpp` `.cs` `.rb` `.php` `.kt` `.swift` `.lua` `.pl` `.r` `.diff` `.graphql` `.proto`, `Dockerfile`, `Makefile` `.tex` `.hs` `.scala` `.groovy` `.gradle` `.clj` `.erl` `.ex` `.dart` `.vue` `.svelte` `.tf` `.jinja` and others | Highlighted with line numbers |

Files over 1 MB are shown as written (not formatted), files over 5 MB as plain text, and text over 10 MB
asks first. Any other file gets a card naming what it is and the programs that open it. Word, Rich Text and
Excel files open up to 25 MB, presentations, books and skills up to 50 MB, and PDFs up to 200 MB. A table reads up to 100,000 rows of a sheet and shows up to 10,000 rows at once; sorting and
filters look at all that were read. The graph draws up to 20,000 boxes.

Installers add Markly to *Open with* for `.txt .log .json .yaml
.yml .toml .ini .env .csv .xml .html .htm .css .js .ts .py` (on macOS, for every type in the table), but
never make it the default for them. On Windows and Linux, open documents from Markly itself or drop them on
its window.

## Shortcuts

The keyboard shortcuts, and what clicks and right-clicks do. On macOS use ⌘ wherever the table says
Ctrl (⌘[ and ⌘] also go back and forward).

| To | Do this |
|---|---|
| **Files** | |
| Open a file | Ctrl+O, or drop it on the window |
| Open a file by its path | Ctrl+G (⌃G on macOS), then paste the path |
| Open a new window | Ctrl+N |
| Open a link, recent file or file from the folder browser in a new window | Ctrl+click, middle-click, or right-click and choose *Open in new window* (Ctrl+Enter in the folder list) |
| Browse the folder | Ctrl+Shift+E, then ↑ ↓ to move, → to show a folder's first files (again to go in), Enter to open, Backspace for the parent folder, type to jump, Esc to return |
| See the file's Git history | Ctrl+Shift+H, then ↑ ↓ to pick a commit, Enter to view the file at it, Ctrl+click a second commit to compare, Esc to close |
| Copy the file's path | Ctrl+Shift+C |
| Copy a reference to the selection or a spot (file, lines and a quote, for an AI agent) | Ctrl+Alt+C, or right-click and choose *Copy reference* (with nothing selected, the shortcut takes the top of the window) |
| Reload / close the window | F5 / Ctrl+W |
| **Move around** | |
| Find, then next / previous match | Ctrl+F, then Enter / Shift+Enter (or F3 / Shift+F3) |
| Go to a line, or to a reference such as `docs/guide.md:42` (pasted from an agent) | Ctrl+G (⌃G on macOS) |
| Show or hide the contents | Ctrl+\ |
| Go to the top / end | Home / End |
| Go back / forward between linked files | Alt+← / Alt+→, or the mouse's back and forward buttons |
| Continue where you left off | Just reopen the file |
| **Pins and highlights** (kept by Markly; the file is never changed) | |
| Pin a spot to come back to | Right-click it and choose *Pin this spot*, or Ctrl+F2 to pin the top of the window (again to unpin) |
| Jump to the next / previous pin | F2 / Shift+F2 |
| Highlight text | Select it, right-click and choose *Highlight* (right-click it again to remove) |
| Go to a pin or highlight | Click it in the sidebar under the contents |
| **Links and text** | |
| Open a link (web links open in your browser) | Click, or middle-click |
| Open a URL inside code or plain text | Ctrl+click |
| Copy a link, or search Google for selected text | Right-click |
| **Graph of a JSON file** | |
| Move between values | ↑ ↓ in a box, ← to the box it came from, → into the box it leads to |
| Fold or open a box | Space |
| Show the value in the text | Enter, or double-click it |
| Copy the path of the value | Ctrl+C |
| Fit the graph in the window | 0 |
| **View** | |
| Zoom in / out / reset | Ctrl+= / Ctrl+- / Ctrl+0, or Ctrl+mouse wheel |
| Switch theme (System → Light → Dark) | Ctrl+Shift+L |
| Switch page width (Normal → Wide tables → Wide page) | Ctrl+Shift+X |
| Print or save as PDF | Ctrl+P |

## Install

### Windows

Run `Markly_1.8.4_x64-setup.exe`. It installs for the current user only, so no admin prompt.
The installer registers Markly as an **Open with** handler for `.md`, `.markdown`, `.mdown` and `.mkd`. It does
not take over an existing default app. To make Markly the default, right-click a `.md` file and choose
*Open with → Choose another app → Markly → Always*, or use *Settings → Apps → Default apps → Markly*.
If no app was registered for `.md` before, Markly becomes the handler.

There is also a portable option: `Markly_1.8.4_x64_portable.exe` runs without installing, but it
does not register file associations.

The binaries are not code-signed, so Windows SmartScreen may warn you the first time.
Click **More info → Run anyway**.

### Linux

- Debian/Ubuntu: `sudo apt install ./Markly_1.8.4_amd64.deb`
- Fedora/RHEL/openSUSE: `sudo dnf install ./Markly-1.8.4-1.x86_64.rpm` (or `zypper install`)
- AppImage: `chmod +x Markly_1.8.4_amd64.AppImage && ./Markly_1.8.4_amd64.AppImage file.md`.
  It is large (~105 MB) because it bundles WebKitGTK. Prefer the deb/rpm where possible.

The deb and rpm install `markly` to `/usr/bin` and a desktop entry for `text/markdown`, so Markly shows
up under *Open With*. Your desktop keeps any existing default app. To make Markly the default, run
`xdg-mime default Markly.desktop text/markdown`. Needs WebKitGTK 4.1 (`libwebkit2gtk-4.1-0`, which the
packages pull in).

### macOS

Open the `.dmg` and drag Markly to *Applications*. The app is signed ad hoc, **not with a Developer ID, and
not notarized**, so the first launch of a downloaded copy is blocked by Gatekeeper. Either right-click Markly in
*Applications* → **Open** → **Open** (or allow it in *System Settings → Privacy & Security*), or run:

```bash
xattr -dr com.apple.quarantine /Applications/Markly.app
```

Markly is registered as a viewer for every file type it opens, as an alternate handler. It appears under
*Open With* without becoming the default. To make it the default, use
*Get Info → Open with → Markly → Change All…*.

Markly uses the WebKit built into macOS, so there is nothing else to install. That engine comes with macOS
itself: updating Safari doesn't change it (macOS 13.7 with Safari 18.6 still gives apps the WebKit of about Safari
16.6), so what counts is the version of macOS. Markly is made for macOS 12.3 and later. It may start on 10.15 to 12.2,
but parts of it, or all of it, may not work there.

macOS asks before an app may read Documents, Desktop, Downloads or another disk. Markly isn't notarized yet, so macOS
may ask again after an update.

## Performance

1.1 renders faster than 1.0, and its output is unchanged: screenshots are pixel-identical in light and
dark, and the rendered HTML is identical. Measured on the same Linux box with the same method for both
versions. Desktop timings come from headless Chrome (`node tools/bench.mjs`): each figure is the median
of 7 cold runs, averaged over 2 interleaved rounds. Memory and size come from the real binaries
(`tools/linux-rss.sh`, Xvfb, 10 s idle).

| Metric | 1.0.0 | 1.1.0 | Change |
|---|---:|---:|---:|
| Start-up JS + CSS | 455 + 46 KB | 247 + 24 KB | −46% |
| Start-up download (gzip) | 169 KB | 98 KB | −42% |
| First render, text-only doc (3,400 words) | 393 ms | 269 ms | −32% |
| First render, `showcase.md` (code, math, diagrams) | 689 ms | 614 ms | −11% |
| `showcase.md` fully ready (math + diagrams drawn) | 1257 ms | 1194 ms | −5% |
| JS heap, text-only / showcase | 2.9 / 15.1 MB | 2.3 / 14.7 MB | −0.6 / −0.4 MB |
| Renderer memory (PSS), text-only / showcase | 77 / 114 MB | 76 / 115 MB | ≈ same |
| Windows installer | 3.49 MiB | 3.41 MiB | −2.5% |
| Windows portable exe | 5.53 MiB | 5.06 MiB | −8.5% |
| Linux binary | 6.80 MiB | 6.41 MiB | −5.7% |
| Linux idle memory, showcase open (app + WebKit processes, PSS) | ~461 MB | ~460 MB | ≈ same |

**1.2.0 vs 1.1.0, with the folder browser closed.** The Copy button and the folder browser don't slow
start-up. Same method, median of 7 runs averaged over 3 interleaved rounds. This was a later session on
a busier machine, so compare numbers within one table, not across tables:

| Metric | 1.1.0 | 1.2.0 |
|---|---:|---:|
| Start-up JS + CSS | 247.1 + 24.1 KB | 249.5 + 25.2 KB |
| Start-up download (gzip) | 98.4 KB | 99.8 KB |
| Requests, text-only / showcase | 8 / 62 | 8 / 62 |
| First render, text-only doc | 290 ms | 294 ms (within noise) |
| First render, `showcase.md` | 671 ms | 670 ms |
| JS heap, text-only / showcase | 2.3 / 14.7 MB | 2.3 / 14.8 MB |

The folder browser's script (9.4 KB) and stylesheet (3.5 KB) load only when the panel is first opened.

**1.3.0 vs 1.2.0, with the history closed.** The file history doesn't slow start-up or change the
rendered page (screenshots pixel-identical, HTML identical). Same method, median of 7 runs averaged over 3
interleaved rounds, measured in one session:

| Metric | 1.2.0 | 1.3.0 |
|---|---:|---:|
| Start-up JS + CSS | 249.5 + 25.2 KB | 251.4 + 25.3 KB |
| Start-up download (gzip) | 99.8 KB | 100.5 KB |
| Requests, text-only / showcase | 8 / 62 | 8 / 62 |
| First render, text-only doc | 252 ms | 256 ms (within noise) |
| First render, `showcase.md` | 579 ms | 576 ms |
| `showcase.md` fully ready | 1129 ms | 1124 ms |
| JS heap, text-only / showcase | 2.3 / 14.8 MB | 2.3 / 14.8 MB |
| Renderer memory (PSS), text-only / showcase | 76.0 / 115.5 MB | 76.5 / 115.5 MB |
| Windows installer / portable exe | 3,583,396 / 5,328,896 B | 3,611,192 / 5,400,064 B (+27 / +70 KB) |
| Linux binary | 6,742,848 B | 6,817,344 B (+73 KB) |

The history's script (18 KB) and stylesheet (10 KB) load only when it is first opened. Whether a file is
tracked is checked after the document is shown: Markly looks for a `.git` folder, and only then runs one
`git ls-files` (about 1 ms) off the UI thread. Markly calls the `git` command-line tool rather than
bundling a Git library: a minimal build using the `gix` crate for the same operations was about 1.8 MB
larger.

Where the 1.1 gains come from:
- The text font is preloaded, and Chromium's default `text-rendering` is used, so the first layout is not
  redone when the font arrives.
- highlight.js loads only the grammars a document uses, the YAML parser loads only for front matter, and
  KaTeX's stylesheet loads only with KaTeX.
- The table of contents is built before the first layout.
- The Rust binary is optimized for size.

## Build

You need Node 20+, Rust (stable) and the Tauri CLI: `cargo install --locked tauri-cli@^2`.

**Test build that cannot collide with an installed Markly:** `cargo tauri build --bundles app --config src-tauri/tauri.dev.conf.json`
builds `Markly Dev.app` with its own identifier (`app.markly.viewer.dev`), its own data folders, and no file associations, so it never
touches an installed Markly or becomes a default handler.

**Windows (on Windows):** `npm install`, then `cargo tauri build`. The output is in `src-tauri/target/release/bundle/nsis/`.

**Windows (cross-compiled from Linux, used for the release builds):**

```bash
rustup target add x86_64-pc-windows-msvc
cargo install --locked cargo-xwin
sudo apt install nsis lld llvm clang    # plus: ln -s clang-cl-19 /usr/local/bin/clang-cl
./build-windows.sh                      # installer + portable exe in dist/
```

**Linux:**

```bash
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev patchelf file dpkg-dev
./build-linux.sh                        # .deb, .rpm, .AppImage in dist/
```

**macOS:** `npm install`, then
`rustup target add aarch64-apple-darwin x86_64-apple-darwin && cargo tauri build --target universal-apple-darwin`.

**CI / releases:** `.github/workflows/ci.yml` runs the UI checks, then builds every push and pull
request on all three platforms and runs the Rust tests on each. Pushing a tag such as `v1.8.2` runs `.github/workflows/release.yml`, which creates a GitHub
release with the Windows installer and portable exe, the Linux deb/rpm/AppImage and the macOS dmg.
To rebuild an existing tag, run `gh workflow run release.yml --ref main -f tag=v1.8.2`. It reuses
that tag's release, whether it is a draft or published, and replaces assets that have the same names.

Frontend only: `npm run build` (writes `dist-web/`). Then:
- `node tools/screenshot.mjs` renders the sample in headless Chrome. With `SHOTS=docs` it retakes the pictures on
  this page.
- `node tools/interact.mjs` runs the UI checks in headless Chrome (it builds a small Git repository with
  `tools/make-git-fixture.sh` for the history tests). It prints PASS, FAIL or SKIP (with the reason) for
  each check, then a count, and exits with an error if a check fails.
- Both use the browser in `CHROME` (default `/usr/bin/google-chrome`). On Windows, point it at any Chrome
  or Chromium, such as Playwright's (`%LOCALAPPDATA%\ms-playwright\chromium-*\chrome-win64\chrome.exe`). In
  Git Bash, add `MSYS_NO_PATHCONV=1` before passing a `/samples/…` path, or Bash rewrites it.
- `BROWSER=webkit node tools/interact.mjs` runs the same checks in WebKit, the engine of the macOS and Linux
  apps. Install Playwright's WebKit once with `npx playwright-core install webkit` (on Linux, add
  `--with-deps` for the system libraries it needs). Playwright's WebKit reports a Mac on every system, so
  the app shows the macOS shortcut labels (⌘) there. CI runs the checks in both browsers.
- `npm test` runs the unit tests (file types, JSON formatting, paths and references), and `npm run serve` serves the
  built page with the samples at `http://127.0.0.1:8787`.
- `cargo test --manifest-path src-tauri/Cargo.toml` runs the Rust tests (git commands on a temporary repository).
- `node tools/bench.mjs` measures first-render time and memory.

## Layout

```
src/            frontend (vanilla JS + CSS, bundled by esbuild)
  app.js        UI: loading, TOC, find, zoom, theme, links, shortcuts
  render.js     markdown-it pipeline + DOMPurify + Mermaid
  math.js       $/$$ math plugin, lazy KaTeX
  viewer.js     text, code and data files; table.js is the table of CSV files and spreadsheets
  graph.js      the graph of a JSON file; jsontree.js reads its values (lazy-loaded with graph.css)
  office.js     documents: docx.js, rtf.js, pptx.js and sheet.js convert them, zipguard.js checks them first (all lazy)
  files.js      folder browser panel (lazy-loaded with files.css)
  history.js    file history view; diff.js parses and renders diffs (lazy-loaded with history.css)
  marks.js      pins and highlights (lazy-loaded with marks.css)
  host.js       Tauri bridge (or plain-browser fallback for previews)
src-tauri/      Rust shell: file reading, file watching, CLI args, window state
  src/windows.rs  opening, reusing and showing windows; src/menu.rs is the macOS menu bar
  src/git.rs    read-only git commands for the file history (runs the git CLI)
  windows/hooks.nsh   Windows installer file-association hooks
  linux/markly.desktop  Linux desktop entry (deb/rpm/AppImage)
  tauri.{windows,linux,macos}.conf.json  per-platform bundle settings
samples/        showcase documents
docs/           the pictures of this page, and the files in them (docs/samples/)
vendor/         SheetJS, which is no longer published to npm
tools/          screenshot, interaction test and benchmark scripts
```

## Version history

All releases so far, newest first. See [CHANGELOG.md](CHANGELOG.md) for full details.

### 1.8.4 — 2026-12-22
- **macOS 13**: PDFs open, and HEIC photos are decoded by macOS.
- **Folder browser**: the arrow beside a folder shows its first files in place.
- The contents sidebar can be resized, and long lines in code blocks can be wrapped.
- Fixes to the JSON graph's keys and to the card for files Markly can't show.

### 1.8.3 — 2026-12-21
- **PDF**, drawn by pdf.js, with text to select and find, the outline in Contents, zoom, dark pages and print.
- **Open any file**: known by its contents, large files on request, and a card with the programs that open the
  rest.
- **Pictures, sound and video**, and SVG as a picture or its code.
- OpenDocument text, EPUB books, Jupyter notebooks, e-mail, Claude skills, and `.doc` on macOS.

### 1.8.2 — 2026-12-19
- **Documents**: Word, Rich Text, Excel, PowerPoint and OpenDocument spreadsheets and presentations open in a
  reading view.
- **Graph** view for JSON files.
- **Tables**: filter rows, hide columns, copy as a Markdown table.
- A toolbar for the file and a **status bar**, *Source* for Markdown files, and *Open in Finder* in the folder
  browser.

### 1.8.1 — 2026-12-19
- **Several windows**: Ctrl+N, and *Open in new window* for links, recent files and the folder browser.
  Settings, pins and highlights stay in step between windows.
- **Open by path**: paste a file or folder path on the start screen, or with Ctrl+G.
- **macOS**: a menu bar, a window per file opened from the Finder, a toolbar that is the title bar, windows
  that open at once instead of after 1.5 seconds, and *Open With* for every file type.
- A warm paper light theme, calmer labels, and the folder browser button on the side of its panel.

### 1.8.0 — 2026-11-15
- **Copy reference**, to point an AI agent at an exact place: select text or right-click a paragraph,
  heading, list item, table row or code line (or press Ctrl+Alt+C) to copy the file, its lines, the
  section and a quote, such as `docs/guide.md:42-45 (Install › Windows)`. Works in text and code
  files too, with the file's own lines.
- **Go to** (Ctrl+G), the way back: paste a reference from an agent's answer (`docs/guide.md:42`,
  `@docs/guide.md`, a GitHub link) or type a line number, and Markly opens the file there and lights
  up the lines.

### 1.7.0 — 2026-11-15
- **Right-to-left text everywhere**: Hebrew and Arabic code blocks (without a language) and plain
  text files read right to left, line by line, while English lines, URLs and highlighted code stay
  left to right. Lists with blank lines between items, quotes of several paragraphs and callouts now
  put their numbers, bullets or bar on the right too.
- **Page width** button (Ctrl+Shift+X): *Normal*, *Wide tables* (wide tables grow past the text
  column) or *Wide page*.
- **macOS fixes**: Print / Save as PDF works, no more prompts to install the Command Line Tools, and
  Mermaid diagrams and YAML formatting work with Safari 15.4 to 16.3 (such as macOS 10.15).
- Security updates for DOMPurify, markdown-it and Mermaid.

### 1.6.0 — 2026-10-24
- **Web links open in your default browser** (they showed "Not allowed to open url"). Middle-click
  opens them too, URLs in code and plain text open with Ctrl+click, and a link's tooltip always shows
  its real address.
- **Right-click menu**: copy selected text or search Google for it, open or copy a link.
- **Pins and highlights**: pin spots to come back to (F2 / Shift+F2 jump between them) and highlight
  text. Both are listed in the sidebar and follow their text when the file is edited.
- **Continue where you left off**: reopening a file returns to the place you were reading.
- New tagline, *Read anything, beautifully.* The Open dialog now lists every type Markly opens.

### 1.5.0 — 2026-10-23
- **New look**: a teal accent replaces the purple, with a new bookmark icon. Secondary text is easier
  to read in both themes.
- **Folder browser filter by file type**: show every file, only the files Markly opens, or any mix
  of the types found in the folder, each with a count.
- **`.env` files** (and `.env.local`, `.env.example`, …) open highlighted and appear in the folder
  browser.
- Large folders list about 40% faster.

### 1.4.0 — 2026-10-13
- **Text, code and data files**, read-only like Markdown:
  - Plain text in a readable, wrapped view; extension-less README/LICENSE files too.
  - Highlighted code and config with line numbers, for 40+ languages.
  - CSV/TSV as a sortable table, and HTML as source or a sandboxed, script-free preview.
  - A Formatted / Original toggle (Prettier-style) for JSON, YAML, XML/SVG, HTML, CSS and JS/TS. It
    never changes the file. *Copy formatted* copies what you see.
  - Openable from the folder browser, and offered in *Open with* (never as the default).
- Opening Markdown is as fast as before: all of this loads only when such a file is opened.
- Fix: closing the folder browser with Esc no longer leaves focus in the hidden list.

### 1.3.0 — 2026-10-12
- **File history** for files tracked in Git (History button or Ctrl+Shift+H):
  - Every commit that changed the file, following renames, plus uncommitted changes.
  - Each commit's diff of the file, inline or side by side, with word-level highlights.
  - View the rendered file as it was at any commit, or compare two commits.
  - Read-only, uses the installed `git`, and loads only when first opened.

### 1.2.0 — 2026-10-08
- **Folder browser** panel on the right (Ctrl+Shift+E):
  - Breadcrumbs, an Up button and the folder path (copyable).
  - Click Markdown files to open them. Other files are dimmed and never launched.
  - The current file is highlighted and followed. Optional only-Markdown filter.
  - Keyboard navigation, resizable, auto-refreshing, and loaded only when first opened.
- **Copy button** next to Find: copy the file's path (Ctrl+Shift+C) or its raw Markdown source.
- Release workflow fixed: installers are attached reliably, and existing tags can be rebuilt.
- macOS release is a universal `.dmg` (Intel and Apple silicon).

### 1.1.0 — 2026-10-08
- **Faster**: the start-up bundle is 46% smaller (501 → 271 KB). First render is 32% faster for
  text-only documents (393 → 269 ms) and 11% faster for the showcase (689 → 614 ms). Output is
  pixel-identical.
- **Linux** (`.deb`, `.rpm`, `.AppImage`) and **macOS** (`.dmg`, unsigned) support, with *Open With*
  registration and Finder double-click handling.
- CI builds for all three platforms, and a tag-triggered release workflow.
- Links to scripts, launchers and installers for macOS and Linux are blocked too, not only Windows ones.

### 1.0.0 — 2026-10-08
- First release: a lightweight Markdown viewer for Windows (Tauri 2 + WebView2).
- GitHub Flavored Markdown, syntax highlighting, KaTeX math, Mermaid diagrams, front matter, RTL text.
- Light/dark themes, table of contents, find, zoom, print / PDF, recent files, auto-reload.
- Sanitized HTML, no launching of executables, per-user installer, *Open with* without taking over `.md`.

## License

[MIT](LICENSE)
