# Contributing to Markly

Bug reports, ideas and pull requests are welcome. For a larger change, please open an issue first.

Markly should stay **light, read-only and private**. A new feature loads only when a file needs it, never changes the
user's files, and sends nothing anywhere. Please say in the pull request what it adds to the size and memory.

## Build

You need Node 20+, Rust (stable) and the Tauri CLI: `cargo install --locked tauri-cli@^2`.

| System | Steps | Result |
|---|---|---|
| Windows | `npm install`, then `cargo tauri build` | `src-tauri/target/release/bundle/nsis/` |
| Linux | Install the packages below, then `./build-linux.sh` | `.deb`, `.rpm` and `.AppImage` in `dist/` |
| macOS | `npm install`, `rustup target add aarch64-apple-darwin x86_64-apple-darwin`, then `cargo tauri build --target universal-apple-darwin` | `src-tauri/target/universal-apple-darwin/release/bundle/` |

```bash
# Linux
sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libayatana-appindicator3-dev patchelf file dpkg-dev
```

The Windows release is built on Linux:

```bash
rustup target add x86_64-pc-windows-msvc
cargo install --locked cargo-xwin
sudo apt install nsis lld llvm clang    # plus: ln -s clang-cl-19 /usr/local/bin/clang-cl
./build-windows.sh                      # installer and portable exe in dist/
```

On macOS, `cargo tauri build --bundles app --config src-tauri/tauri.dev.conf.json` builds *Markly Dev*, which has its own
data and doesn't touch an installed Markly.

## Test

| Command | What it does |
|---|---|
| `npm test` | Unit tests |
| `npm run build` | Builds the page into `dist-web/`; the commands below need it |
| `node tools/interact.mjs` | The interface checks, in Chrome |
| `BROWSER=webkit node tools/interact.mjs` | The same in WebKit, the engine on macOS and Linux (once: `npx playwright-core install webkit`) |
| `cargo test --manifest-path src-tauri/Cargo.toml` | Rust tests |
| `npm run serve` | The page with the samples, at `http://127.0.0.1:8787` |
| `node tools/bench.mjs` | First-render time and memory |
| `SHOTS=docs node tools/screenshot.mjs` | Retakes the pictures in the README |

The tools use the browser in `CHROME` (default `/usr/bin/google-chrome`). In Git Bash on Windows, set
`MSYS_NO_PATHCONV=1` before passing a `/samples/…` path.

## Where things are

```
src/              the page: plain JavaScript and CSS, bundled by esbuild
  app.js          opening files, contents, find, zoom, themes, links, shortcuts
  render.js       Markdown
  viewer.js       every other type; it loads the module a file needs (table.js, graph.js, pdfview.js, picture.js, card.js)
  office.js       documents, converted by docx.js, rtf.js, odt.js, epub.js, pptx.js, sheet.js, mail.js, notebook.js, skill.js
  files.js        folder browser        history.js  Git history
  marks.js        pins and highlights   ref.js      references and Go to
  host.js         the bridge to the Rust side
src-tauri/        the native app: reading and watching files, windows, menus, Git commands
tests/, tools/    unit tests and test files; interface checks, benchmark, screenshots
docs/             the README's pictures and the files in them
```

## Release

Set the version in `package.json`, `package-lock.json`, `src-tauri/Cargo.toml`, `src-tauri/Cargo.lock` and
`src-tauri/tauri.conf.json`, and describe it in `CHANGELOG.md`. Pushing a tag such as `v1.9.0` builds every installer and
creates the GitHub release. To build an existing tag again: `gh workflow run release.yml --ref main -f tag=v1.9.0`.
If GitHub has no Apple silicon machine free, add `-f mac=macos-26-intel`; the app is the same.
