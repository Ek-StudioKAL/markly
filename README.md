# Markly

**Read anything, beautifully.** Open a file and just read it: Markdown, PDF, Word, Excel, PowerPoint, e-mail, books,
pictures, code and data. For Windows, Linux and macOS.

**[Download](https://github.com/MegrelY/markly/releases/latest)** · [What it opens](#what-it-opens) · [Features](#features) · [Shortcuts](#shortcuts) · [What's new](CHANGELOG.md)

![A Markdown document in Markly](docs/screenshot-light.png)

- **Light.** About 10 MB. It uses the web view your system already has, and loads each feature only when a file needs it.
- **Read-only.** Your files are never changed.
- **Private.** Works offline, with no account and no tracking. Scripts and macros in files never run.

<table>
  <tr>
    <td width="50%"><img src="docs/screenshot-table.png" alt="A CSV file as a table, sorted and filtered"><br>CSV and Excel: sort and filter</td>
    <td width="50%"><img src="docs/screenshot-graph.png" alt="A JSON file as a graph of boxes joined by lines"><br>JSON as a graph</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshot-slides.png" alt="A PowerPoint file as an outline of its slides"><br>PowerPoint as an outline</td>
    <td width="50%"><img src="docs/screenshot-history.png" alt="The commits that changed a file, and what each one changed"><br>A file's Git history</td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshot-dark.png" alt="Math and diagrams in the dark theme"><br>Math and diagrams, in Dark</td>
    <td width="50%"><img src="docs/screenshot-themes.png" alt="The theme menu, with the Sage theme chosen"><br>Six themes, here Sage</td>
  </tr>
</table>

## Download

Get the file for your system from the [latest release](https://github.com/MegrelY/markly/releases/latest):

| System | File | First run |
|---|---|---|
| Windows 10 and 11 | `x64-setup.exe`, or `x64_portable.exe` to run without installing | Not code-signed yet: click **More info → Run anyway** |
| Debian, Ubuntu | `amd64.deb` | `sudo apt install ./Markly_*_amd64.deb` |
| Fedora, openSUSE | `x86_64.rpm` | `sudo dnf install ./Markly-*.x86_64.rpm` |
| Any Linux | `amd64.AppImage` (larger: it brings its own web view) | `chmod +x` it, then run it |
| macOS 12.3 or later | `universal.dmg` | Not notarized yet: allow it in **System Settings → Privacy & Security** |

Markly adds itself to *Open with* and leaves your default apps as they are.

## What it opens

| Files | What you get |
|---|---|
| **Markdown** | The full GitHub style: tables, task lists, alerts, footnotes, math and Mermaid diagrams |
| **PDF** | Pages, contents, find, copy, and dark pages |
| **Word, Rich Text, OpenDocument** | The text, tables and pictures in a clean reading view |
| **Excel, CSV** | A table you can sort and filter |
| **PowerPoint** | An outline of the slides, with speaker notes |
| **JSON, YAML, XML, HTML, CSS** | Formatted and highlighted; JSON, YAML and TOML also as a graph |
| **Code, config and plain text** | Highlighting for 40+ languages, with line numbers |
| **E-mail** (`.eml`) | The message and a list of its attachments; remote pictures are never loaded |
| **EPUB books, Jupyter notebooks, Claude skills** | Everything on one readable page |
| **Pictures and SVG** | Fit to the window, zoom and drag |
| **Video, sound and anything else** | What the file is, and a button to open it in your default app |

<details>
<summary>All file extensions</summary>

| Type | Extensions |
|---|---|
| Markdown | `.md` `.markdown` `.mdown` `.mkd` `.mkdn` `.mdwn` `.mdx` |
| Documents | `.pdf` `.docx` `.docm` `.rtf` `.odt` `.ott` `.fodt` `.epub`; `.doc` on macOS |
| Spreadsheets and tables | `.xlsx` `.xlsm` `.xlsb` `.xls` `.ods` `.csv` `.tsv` `.psv` `.tab` |
| Presentations | `.pptx` `.pptm` `.ppsx` `.potx` `.odp` |
| E-mail, notebooks, skills | `.eml` `.ipynb` `.skill` |
| Pictures | `.png` `.apng` `.jpg` `.jpeg` `.jfif` `.gif` `.webp` `.avif` `.bmp` `.ico` `.svg`; `.tif` `.tiff` `.heic` `.heif` on macOS |
| Data | `.json` `.jsonc` `.json5` `.jsonl` `.ndjson` `.geojson` `.webmanifest` `.yaml` `.yml` `.xml` `.xsd` `.xsl` `.plist` |
| Web | `.html` `.htm` `.xhtml` `.css` `.scss` `.less` `.js` `.mjs` `.cjs` `.jsx` `.ts` `.tsx` `.mts` `.cts` `.vue` `.svelte` |
| Config | `.toml` `.ini` `.cfg` `.conf` `.env` `.properties` `.editorconfig` `.gitignore` |
| Code | `.py` `.sql` `.sh` `.bash` `.zsh` `.ps1` `.bat` `.cmd` `.rs` `.go` `.java` `.c` `.h` `.cpp` `.hpp` `.cs` `.rb` `.php` `.kt` `.swift` `.lua` `.pl` `.r` `.dart` `.scala` `.groovy` `.gradle` `.clj` `.erl` `.ex` `.hs` `.tex` `.tf` `.jinja` `.graphql` `.proto` `.diff`, `Dockerfile`, `Makefile` |
| Text | `.txt` `.text` `.log` `.out` `.nfo` `.rst` `.adoc` `.srt` `.vtt` `.ass` `.ics` `.vcf`, and `README`, `LICENSE` and the like |

A file with a missing or wrong extension is recognized by its contents. Very large files ask before they open.

</details>

## Features

- **Find your way:** contents sidebar, find, zoom, print and save as PDF. Reopening a file continues where you left off.
- **Themes:** Light and Dark follow your system. Sage, Mist and Paper are softer light pages.
- **Folder browser:** the files next to the one you're reading, with a filter by type.
- **Git history:** every commit that changed the file, what it changed, and the file as it was then.
- **Copy reference:** copies the file, lines and a quote, such as `docs/guide.md:42-45`, to point an AI agent or a
  person at an exact place. **Go to** opens such a reference.
- **Pins and highlights:** mark places in a long file. Markly keeps them; the file stays as it is.
- **Right to left:** Hebrew and Arabic are laid out correctly, line by line.
- **Always current:** the page reloads when the file changes, and stays where you were.
- **Wide pages and several windows,** when you need the room.

## Shortcuts

On macOS, use ⌘ for Ctrl.

| To | Press |
|---|---|
| Open a file | Ctrl+O, or drop it on the window |
| Find | Ctrl+F |
| Go to a line, path or reference | Ctrl+G (⌃G on macOS) |
| Contents / folder browser / Git history | Ctrl+\\ / Ctrl+Shift+E / Ctrl+Shift+H |
| Copy a reference | Ctrl+Alt+C |
| Back / forward | Alt+← / Alt+→ |
| Switch theme / page width | Ctrl+Shift+L / Ctrl+Shift+X |

<details>
<summary>All shortcuts</summary>

| To | Press |
|---|---|
| New window | Ctrl+N |
| Open a link or file in a new window | Ctrl+click, or middle-click |
| Copy the file's path | Ctrl+Shift+C |
| Reload / close the window | F5 / Ctrl+W |
| Next / previous match | F3 / Shift+F3 |
| Top / end | Home / End |
| Zoom in / out / reset | Ctrl+= / Ctrl+- / Ctrl+0 |
| Print or save as PDF | Ctrl+P |
| Pin the top of the window | Ctrl+F2 |
| Next / previous pin | F2 / Shift+F2 |
| Open a URL inside code or plain text | Ctrl+click |
| **In the folder browser** | |
| Move / show a folder's files / open / go up | ↑ ↓ / → / Enter / Backspace |
| **In the Git history** | |
| Pick a commit / see the file at it / compare two | ↑ ↓ / Enter / Ctrl+click the second |
| **In a graph** | |
| Move / fold / show in the text / fit | ← ↑ ↓ → / Space / Enter / 0 |
| Copy the path of a value | Ctrl+C |

Right-click text, a link, a paragraph or a file for more.

</details>

## Contributing

Ideas, bug reports and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) explains how to build and test Markly.

**Thank you to [Ek-StudioKAL](https://github.com/Ek-StudioKAL)**, Markly's first contributor. The documents, PDF,
pictures, JSON graph, table filters, several windows and much of the macOS app in version 1.9 are
[their work](https://github.com/MegrelY/markly/pull/10).

Built with [Tauri](https://tauri.app), [markdown-it](https://github.com/markdown-it/markdown-it),
[highlight.js](https://highlightjs.org), [KaTeX](https://katex.org), [Mermaid](https://mermaid.js.org),
[pdf.js](https://mozilla.github.io/pdf.js/) and [SheetJS](https://sheetjs.com).

## License

[MIT](LICENSE)
