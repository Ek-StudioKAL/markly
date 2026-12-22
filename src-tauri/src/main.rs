// Markly: a small native shell (Tauri + the system webview: WebView2 on Windows, WKWebView on
// macOS, WebKitGTK on Linux) around a Markdown renderer.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::path::{Path, PathBuf};
use std::sync::Mutex;

use notify::{EventKind, RecursiveMode, Watcher};
use serde::Serialize;
use tauri::{Emitter, EventTarget, Manager, State, WebviewWindow, WindowEvent};
use tauri_plugin_window_state::StateFlags;

mod git;
#[cfg(target_os = "macos")]
mod menu;
mod system;
mod windows;

use windows::Windows;

const MAX_BYTES: u64 = 64 * 1024 * 1024;

/// Files to open at start-up (command line, or a macOS "open document" event that arrives first).
/// None once the app has started.
struct StartupFiles(Mutex<Option<Vec<String>>>);

#[derive(Serialize)]
struct Doc {
    path: String,
    name: String,
    dir: String,
    content: String,
    /// File size in bytes.
    size: u64,
    /// The file looks binary (NUL bytes near the start); `content` is then empty.
    binary: bool,
    /// The text encoding when it is not plain UTF-8 ("UTF-16 LE", "Windows-1255", …); the file itself is never changed.
    encoding: Option<&'static str>,
    /// Last change, in milliseconds since 1970 (0 when the system doesn't say).
    modified: u64,
    /// The file is larger than the page asked for; `content` is then empty.
    #[serde(rename = "tooLarge", skip_serializing_if = "std::ops::Not::not")]
    too_large: bool,
    /// Only the beginning of the file is in `content` (or its end, with `tail`).
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    partial: bool,
    /// `content` is the end of the file, not its beginning.
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    tail: bool,
    /// The file's first bytes, when its content isn't here: what tells its type (src/sniff.js).
    #[serde(skip_serializing_if = "Vec::is_empty")]
    head: Vec<u8>,
}

/// UTF-16 text without its byte-order mark: every other byte is NUL and the rest are plain letters.
/// Only text in Latin letters is recognized; `Some(true)` is little-endian.
fn bare_utf16(bytes: &[u8]) -> Option<bool> {
    let b = &bytes[..bytes.len().min(8192) & !1];
    if b.len() < 8 {
        return None;
    }
    let letters = |at: usize| b.iter().skip(at).step_by(2).all(|&c| matches!(c, 9 | 10 | 13 | 0x20..=0x7E));
    let nuls = |at: usize| b.iter().skip(at).step_by(2).all(|&c| c == 0);
    if nuls(1) && letters(0) {
        Some(true)
    } else if nuls(0) && letters(1) {
        Some(false)
    } else {
        None
    }
}

/// NUL bytes in the first 8 KB mean binary, unless the text is UTF-16.
fn looks_binary(bytes: &[u8]) -> bool {
    let utf16 = bytes.len() >= 2 && ((bytes[0] == 0xFF && bytes[1] == 0xFE) || (bytes[0] == 0xFE && bytes[1] == 0xFF));
    !utf16 && bytes[..bytes.len().min(8192)].contains(&0) && bare_utf16(bytes).is_none()
}

// Older single-byte text encodings (bytes 0x80..=0xFF), as the WHATWG Encoding Standard defines them;
// U+FFFD marks a byte the encoding leaves undefined. No dependency: two small tables are all that is needed.
const W1255: [u16; 128] = [
    0x20AC, 0xFFFD, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021,
    0x02C6, 0x2030, 0xFFFD, 0x2039, 0xFFFD, 0xFFFD, 0xFFFD, 0xFFFD,
    0xFFFD, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014,
    0x02DC, 0x2122, 0xFFFD, 0x203A, 0xFFFD, 0xFFFD, 0xFFFD, 0xFFFD,
    0x00A0, 0x00A1, 0x00A2, 0x00A3, 0x20AA, 0x00A5, 0x00A6, 0x00A7,
    0x00A8, 0x00A9, 0x00D7, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x00AF,
    0x00B0, 0x00B1, 0x00B2, 0x00B3, 0x00B4, 0x00B5, 0x00B6, 0x00B7,
    0x00B8, 0x00B9, 0x00F7, 0x00BB, 0x00BC, 0x00BD, 0x00BE, 0x00BF,
    0x05B0, 0x05B1, 0x05B2, 0x05B3, 0x05B4, 0x05B5, 0x05B6, 0x05B7,
    0x05B8, 0x05B9, 0x05BA, 0x05BB, 0x05BC, 0x05BD, 0x05BE, 0x05BF,
    0x05C0, 0x05C1, 0x05C2, 0x05C3, 0x05F0, 0x05F1, 0x05F2, 0x05F3,
    0x05F4, 0xFFFD, 0xFFFD, 0xFFFD, 0xFFFD, 0xFFFD, 0xFFFD, 0xFFFD,
    0x05D0, 0x05D1, 0x05D2, 0x05D3, 0x05D4, 0x05D5, 0x05D6, 0x05D7,
    0x05D8, 0x05D9, 0x05DA, 0x05DB, 0x05DC, 0x05DD, 0x05DE, 0x05DF,
    0x05E0, 0x05E1, 0x05E2, 0x05E3, 0x05E4, 0x05E5, 0x05E6, 0x05E7,
    0x05E8, 0x05E9, 0x05EA, 0xFFFD, 0xFFFD, 0x200E, 0x200F, 0xFFFD,
];
const W1252: [u16; 128] = [
    0x20AC, 0xFFFD, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021,
    0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0xFFFD, 0x017D, 0xFFFD,
    0xFFFD, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014,
    0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0xFFFD, 0x017E, 0x0178,
    0x00A0, 0x00A1, 0x00A2, 0x00A3, 0x00A4, 0x00A5, 0x00A6, 0x00A7,
    0x00A8, 0x00A9, 0x00AA, 0x00AB, 0x00AC, 0x00AD, 0x00AE, 0x00AF,
    0x00B0, 0x00B1, 0x00B2, 0x00B3, 0x00B4, 0x00B5, 0x00B6, 0x00B7,
    0x00B8, 0x00B9, 0x00BA, 0x00BB, 0x00BC, 0x00BD, 0x00BE, 0x00BF,
    0x00C0, 0x00C1, 0x00C2, 0x00C3, 0x00C4, 0x00C5, 0x00C6, 0x00C7,
    0x00C8, 0x00C9, 0x00CA, 0x00CB, 0x00CC, 0x00CD, 0x00CE, 0x00CF,
    0x00D0, 0x00D1, 0x00D2, 0x00D3, 0x00D4, 0x00D5, 0x00D6, 0x00D7,
    0x00D8, 0x00D9, 0x00DA, 0x00DB, 0x00DC, 0x00DD, 0x00DE, 0x00DF,
    0x00E0, 0x00E1, 0x00E2, 0x00E3, 0x00E4, 0x00E5, 0x00E6, 0x00E7,
    0x00E8, 0x00E9, 0x00EA, 0x00EB, 0x00EC, 0x00ED, 0x00EE, 0x00EF,
    0x00F0, 0x00F1, 0x00F2, 0x00F3, 0x00F4, 0x00F5, 0x00F6, 0x00F7,
    0x00F8, 0x00F9, 0x00FA, 0x00FB, 0x00FC, 0x00FD, 0x00FE, 0x00FF,
];

/// Picks a legacy encoding for text that is not valid UTF-8, or None when it can't tell.
/// Conservative: only Windows-1255 (Hebrew) and Windows-1252 (Western), and only when the bytes fit.
/// `src/encoding.js` mirrors these rules for the browser build and tests.
fn detect_legacy(bytes: &[u8]) -> Option<&'static str> {
    let high = bytes.iter().filter(|&&b| b >= 0x80).count();
    if high == 0 {
        return None;
    }
    // Runs of bytes in the Hebrew letter range: a run touching an ASCII letter looks like accented
    // Latin ("café", "pää"); a free-standing run of two or more looks like Hebrew words.
    let (mut hebrew, mut latin) = (0usize, 0usize);
    let mut i = 0;
    while i < bytes.len() {
        if !(0xE0..=0xFA).contains(&bytes[i]) {
            i += 1;
            continue;
        }
        let start = i;
        while i < bytes.len() && (0xE0..=0xFA).contains(&bytes[i]) {
            i += 1;
        }
        let touches = (start > 0 && bytes[start - 1].is_ascii_alphabetic()) || (i < bytes.len() && bytes[i].is_ascii_alphabetic());
        if touches {
            latin += i - start;
        } else if i - start >= 2 {
            hebrew += i - start;
        }
    }
    if hebrew >= 2 && (latin == 0 || (hebrew >= 3 && hebrew >= 2 * latin)) && bytes.iter().all(|&b| b < 0x80 || W1255[(b - 0x80) as usize] != 0xFFFD) {
        return Some("Windows-1255");
    }
    // Western text has few accented letters; a denser file is probably CJK or the like: not guessed.
    if (high * 3 <= bytes.len() || bytes.len() < 16) && bytes.iter().all(|&b| b < 0x80 || W1252[(b - 0x80) as usize] != 0xFFFD) {
        return Some("Windows-1252");
    }
    None
}

/// Counts the non-ASCII characters and the decoding errors in `bytes`, read as UTF-8.
fn utf8_stats(mut bytes: &[u8]) -> (usize, usize) {
    let (mut multi, mut bad) = (0, 0);
    loop {
        match std::str::from_utf8(bytes) {
            Ok(s) => return (multi + s.chars().filter(|c| !c.is_ascii()).count(), bad),
            Err(e) => {
                let (ok, rest) = bytes.split_at(e.valid_up_to());
                multi += std::str::from_utf8(ok).map_or(0, |s| s.chars().filter(|c| !c.is_ascii()).count());
                let skip = e.error_len().unwrap_or(rest.len()).max(1);
                bad += 1; // one error, however many bytes it spans (as in the browser build)
                bytes = &rest[skip..];
            }
        }
    }
}

/// Decodes a file's bytes and names the encoding when it is not plain UTF-8 (UTF-16 with a byte-order
/// mark, or a legacy encoding that was detected). Valid UTF-8 and UTF-16 decode exactly as they always did.
fn decode_named(bytes: Vec<u8>) -> (String, Option<&'static str>) {
    // UTF-16 (with BOM) is common for files produced by Windows tools.
    if bytes.len() >= 2 && bytes[0] == 0xFF && bytes[1] == 0xFE {
        let u: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
        return (String::from_utf16_lossy(&u), Some("UTF-16 LE"));
    }
    if bytes.len() >= 2 && bytes[0] == 0xFE && bytes[1] == 0xFF {
        let u: Vec<u16> = bytes[2..].chunks_exact(2).map(|c| u16::from_be_bytes([c[0], c[1]])).collect();
        return (String::from_utf16_lossy(&u), Some("UTF-16 BE"));
    }
    if let Some(little) = bare_utf16(&bytes) {
        let u: Vec<u16> = bytes.chunks_exact(2).map(|c| if little { u16::from_le_bytes([c[0], c[1]]) } else { u16::from_be_bytes([c[0], c[1]]) }).collect();
        return (String::from_utf16_lossy(&u), Some(if little { "UTF-16 LE" } else { "UTF-16 BE" }));
    }
    let s = match String::from_utf8(bytes) {
        Ok(s) => s,
        Err(e) => {
            let bytes = e.into_bytes();
            // A UTF-8 file with a stray bad byte stays UTF-8: real multi-byte text clearly outweighs the errors.
            let (multi, bad) = utf8_stats(&bytes);
            if multi < 3 * bad {
                if let Some(enc) = detect_legacy(&bytes) {
                    let t: &[u16; 128] = if enc == "Windows-1255" { &W1255 } else { &W1252 };
                    let text = bytes.iter().map(|&b| if b < 0x80 { b as char } else { char::from_u32(t[(b - 0x80) as usize] as u32).unwrap_or('\u{FFFD}') }).collect();
                    return (text, Some(enc));
                }
            }
            String::from_utf8_lossy(&bytes).into_owned()
        }
    };
    (s.strip_prefix('\u{feff}').map(str::to_owned).unwrap_or(s), None)
}

fn decode(bytes: Vec<u8>) -> String {
    decode_named(bytes).0
}

/// How much of a file is enough to tell its type.
const HEAD: usize = 4096;

/// How a text file is read. `max` is the largest size read whole (never more than `MAX_BYTES`); a
/// larger file comes back without its text, or with its first `start` bytes when that is given.
#[derive(serde::Deserialize, Default)]
#[serde(default)]
struct ReadHow {
    max: Option<u64>,
    start: Option<u64>,
    /// Only what the file is (size, date, first bytes), not its content.
    probe: bool,
    /// Show it as text even if it looks binary.
    force: bool,
    /// With `start`: the last `start` bytes instead of the first ones.
    end: bool,
}

/// The beginning of a file, cut after its last whole line (or character, in a file of one long line).
fn cut_start(mut bytes: Vec<u8>) -> Vec<u8> {
    let wide = bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) || bare_utf16(&bytes).is_some();
    if wide {
        bytes.truncate(bytes.len() & !1);
        return bytes;
    }
    if let Some(i) = bytes.iter().rposition(|&b| b == b'\n').filter(|&i| i > bytes.len() / 2) {
        bytes.truncate(i + 1);
        return bytes;
    }
    // step back over a UTF-8 character that was cut in two (at most three bytes of it are here)
    for back in 1..=bytes.len().min(3) {
        let b = bytes[bytes.len() - back];
        if b & 0xC0 == 0x80 {
            continue;
        }
        let len = if b >= 0xF0 { 4 } else if b >= 0xE0 { 3 } else if b >= 0xC0 { 2 } else { 1 };
        if len > back {
            bytes.truncate(bytes.len() - back);
        }
        break;
    }
    bytes
}

/// The end of a file, starting after its first whole line (or character, in a file of one long line). `bom` is the
/// file's UTF-16 byte-order mark, put back in front so the end reads as the same encoding.
fn cut_end(mut bytes: Vec<u8>, bom: Option<[u8; 2]>) -> Vec<u8> {
    if let Some(b) = bom {
        let mut out = b.to_vec();
        out.extend_from_slice(&bytes);
        return out;
    }
    if let Some(i) = bytes.iter().position(|&b| b == b'\n').filter(|&i| i < bytes.len() / 2) {
        bytes.drain(..=i);
        return bytes;
    }
    // step over the rest of a UTF-8 character that was cut in two
    let skip = bytes.iter().take(3).take_while(|&&b| b & 0xC0 == 0x80).count();
    bytes.drain(..skip);
    bytes
}

fn read_doc(p: PathBuf, how: ReadHow) -> Result<Doc, String> {
    use std::io::Read;
    let fail = |e: std::io::Error| format!("Could not open {}: {}", p.display(), e);
    // checked before opening: a pipe or a device would never end
    let meta = std::fs::metadata(&p).map_err(fail)?;
    if meta.is_dir() {
        return Err(format!("{} is a folder, not a file", p.display()));
    }
    if !meta.is_file() {
        return Err(format!("{} is not an ordinary file", p.display()));
    }
    let mut doc = Doc {
        size: meta.len(),
        binary: false,
        name: p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(),
        dir: p.parent().map(|d| d.to_string_lossy().into_owned()).unwrap_or_default(),
        path: p.to_string_lossy().into_owned(),
        content: String::new(),
        encoding: None,
        modified: meta.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map_or(0, |d| d.as_millis() as u64),
        too_large: false,
        partial: false,
        tail: false,
        head: Vec::new(),
    };
    let max = how.max.unwrap_or(MAX_BYTES).min(MAX_BYTES);
    let over = meta.len() > max;
    let limit = if how.probe || (over && how.start.is_none()) { HEAD as u64 } else if over { how.start.unwrap_or(0).min(MAX_BYTES) } else { MAX_BYTES };
    let mut bytes = Vec::with_capacity(meta.len().min(limit) as usize);
    let mut file = std::fs::File::open(&p).map_err(fail)?;
    let tail = over && how.end && how.start.is_some() && !how.probe;
    let mut bom = None;
    if tail {
        use std::io::{Seek, SeekFrom};
        let mut first = [0u8; 2];
        file.read_exact(&mut first).map_err(fail)?;
        let wide = first == [0xFF, 0xFE] || first == [0xFE, 0xFF];
        if wide {
            bom = Some(first);
        }
        let from = (meta.len() - limit) & if wide { !1 } else { !0 }; // UTF-16 keeps its pairs
        file.seek(SeekFrom::Start(from)).map_err(fail)?;
    }
    file.take(limit).read_to_end(&mut bytes).map_err(fail)?;
    let binary = looks_binary(&bytes);
    doc.too_large = over && how.start.is_none();
    if how.probe || doc.too_large || (binary && !how.force) {
        doc.binary = binary;
        bytes.truncate(HEAD);
        doc.head = bytes;
        return Ok(doc);
    }
    if over {
        doc.partial = true;
        doc.tail = tail;
        bytes = if tail { cut_end(bytes, bom) } else { cut_start(bytes) };
    }
    if binary {
        // forced: what isn't text shows as dots
        doc.content = bytes.iter().map(|&b| if matches!(b, 9 | 10 | 13 | 0x20..=0x7E) { b as char } else { '\u{B7}' }).collect();
        return Ok(doc);
    }
    (doc.content, doc.encoding) = decode_named(bytes);
    Ok(doc)
}

#[tauri::command]
async fn read_markdown(path: String, how: Option<ReadHow>) -> Result<Doc, String> {
    let p = PathBuf::from(&path);
    read_doc(dunce::canonicalize(&p).unwrap_or(p), how.unwrap_or_default())
}

/// The programs that open a file, the default one first (empty when the system doesn't say).
#[tauri::command]
async fn file_apps(path: String) -> Vec<system::AppInfo> {
    system::apps(Path::new(&path))
}

#[tauri::command]
async fn open_with(path: String, app: String) -> Result<(), String> {
    system::open_with(Path::new(&path), &app)
}

/// A PNG picture of a file's contents; no bytes when there is none.
#[tauri::command]
async fn thumbnail(path: String, size: u32) -> tauri::ipc::Response {
    tauri::ipc::Response::new(system::thumbnail(Path::new(&path), size).unwrap_or_default())
}

/// A picture the web view couldn't draw, decoded by the system (JPEG or PNG); no bytes when it can't either.
#[tauri::command]
async fn decode_picture(path: String) -> tauri::ipc::Response {
    tauri::ipc::Response::new(system::picture(Path::new(&path)).unwrap_or_default())
}

/// An old Word document as HTML; None where the system has no converter.
#[tauri::command]
async fn old_word(path: String) -> Result<Option<String>, String> {
    system::old_word(Path::new(&path)).transpose()
}

/// Largest file `read_bytes` ever returns, whatever limit the caller asks for.
const MAX_BINARY: u64 = 256 * 1024 * 1024;

#[derive(Serialize, Debug)]
struct BytesError {
    /// "too_large", "folder" or "other"
    kind: &'static str,
    message: String,
    /// Size of the file in bytes when `kind` is "too_large", else 0.
    size: u64,
}

fn bytes_error(kind: &'static str, message: String) -> BytesError {
    BytesError { kind, message, size: 0 }
}

/// The whole file, if it is at most `max` bytes (and never more than `MAX_BINARY`). The size is
/// checked from the file's metadata before reading and again on what was actually read, so a file
/// that grows meanwhile can't get past the limit.
fn read_capped(p: &Path, max: u64) -> Result<Vec<u8>, BytesError> {
    use std::io::Read;
    let max = max.min(MAX_BINARY);
    let fail = |e: std::io::Error| bytes_error("other", format!("Could not open {}: {}", p.display(), e));
    // before opening: Windows doesn't open a folder at all ("access denied")
    if p.is_dir() {
        return Err(bytes_error("folder", format!("{} is a folder, not a file", p.display())));
    }
    let f = std::fs::File::open(p).map_err(fail)?;
    let meta = f.metadata().map_err(fail)?;
    let too_large = |size: u64| BytesError { kind: "too_large", message: format!("{} is too large ({} MB)", p.display(), size / 1_048_576), size };
    if meta.len() > max {
        return Err(too_large(meta.len()));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    f.take(max + 1).read_to_end(&mut bytes).map_err(fail)?;
    if bytes.len() as u64 > max {
        return Err(too_large(bytes.len() as u64));
    }
    Ok(bytes)
}

/// The raw bytes of a file for the formats that are not text (Word, Excel, …): sent as binary, with
/// no base64 and no JSON array. Refuses folders and files over `max`.
#[tauri::command]
async fn read_bytes(path: String, max: u64) -> Result<tauri::ipc::Response, BytesError> {
    let p = PathBuf::from(&path);
    let p = dunce::canonicalize(&p).unwrap_or(p);
    read_capped(&p, max).map(tauri::ipc::Response::new)
}

/// Fallback for local images if the asset protocol refuses a path: returns a data: URL.
#[tauri::command]
async fn read_image(path: String) -> Result<String, String> {
    let p = PathBuf::from(&path);
    let ext = p.extension().map(|e| e.to_string_lossy().to_ascii_lowercase()).unwrap_or_default();
    let mime = match ext.as_str() {
        "png" => "image/png",
        "jpg" | "jpeg" | "jfif" => "image/jpeg",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "svg" => "image/svg+xml",
        "bmp" => "image/bmp",
        "ico" => "image/x-icon",
        "avif" => "image/avif",
        _ => return Err("not an image".into()),
    };
    let meta = std::fs::metadata(&p).map_err(|e| e.to_string())?;
    if meta.len() > 32 * 1024 * 1024 {
        return Err("image too large".into());
    }
    let bytes = std::fs::read(&p).map_err(|e| e.to_string())?;
    Ok(format!("data:{};base64,{}", mime, base64_encode(&bytes)))
}

fn base64_encode(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
    for c in data.chunks(3) {
        let b = [c[0], *c.get(1).unwrap_or(&0), *c.get(2).unwrap_or(&0)];
        let n = (b[0] as u32) << 16 | (b[1] as u32) << 8 | b[2] as u32;
        out.push(T[(n >> 18) as usize & 63] as char);
        out.push(T[(n >> 12) as usize & 63] as char);
        out.push(if c.len() > 1 { T[(n >> 6) as usize & 63] as char } else { '=' });
        out.push(if c.len() > 2 { T[n as usize & 63] as char } else { '=' });
    }
    out
}

#[tauri::command]
fn initial_file(window: WebviewWindow, windows: State<'_, Windows>) -> windows::OpenRequest {
    windows.page_started(window.label())
}

/// The page shows `path` now (None: the welcome screen).
#[tauri::command]
fn set_current(window: WebviewWindow, windows: State<'_, Windows>, path: Option<String>) {
    windows.set_current(window.label(), path);
    #[cfg(target_os = "macos")]
    menu::refresh(window.app_handle());
}

/// Opens a new window with a file, or with the welcome screen. (Async: creating a window in a
/// blocking command deadlocks on Windows.)
#[tauri::command]
async fn open_window(app: tauri::AppHandle, path: Option<String>) -> Result<(), String> {
    windows::open_in_new(&app, path).map_err(|e| e.to_string())
}

fn same_name(a: &std::ffi::OsStr, b: &std::ffi::OsStr) -> bool {
    if cfg!(windows) {
        a.to_string_lossy().eq_ignore_ascii_case(&b.to_string_lossy())
    } else {
        a == b
    }
}

/// Watch the folder containing `path` (editors often save via rename) and emit
/// `file-changed` to the window whenever the file itself is written, created or renamed into place.
#[tauri::command]
fn watch_file(window: WebviewWindow, windows: State<'_, Windows>, path: String) -> Result<(), String> {
    let target = PathBuf::from(&path);
    let dir = target.parent().map(Path::to_path_buf).ok_or("no parent folder")?;
    let name = target.file_name().map(|n| n.to_os_string()).ok_or("no file name")?;
    let emit_path = path.clone();
    let (app, target) = (window.app_handle().clone(), EventTarget::webview_window(window.label()));
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if !matches!(ev.kind, EventKind::Modify(_) | EventKind::Create(_) | EventKind::Any) {
            return;
        }
        if ev.paths.iter().any(|p| p.file_name().is_some_and(|n| same_name(n, &name))) {
            let _ = app.emit_to(target.clone(), "file-changed", &emit_path);
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(&dir, RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    windows.set_watcher(window.label(), watcher);
    Ok(())
}

// ---------------------------------------------------------------- folder browser

/// Folders listed beyond this many entries are cut off (the page says so).
const MAX_ENTRIES: usize = 5000;

#[derive(Serialize)]
struct Entry {
    name: String,
    /// Only for drives: the page joins the folder path and the name (sending every path would
    /// repeat the folder once per entry).
    #[serde(skip_serializing_if = "Option::is_none")]
    path: Option<String>,
    dir: bool,
}

#[derive(Serialize)]
struct Crumb {
    name: String,
    path: String,
}

#[derive(Serialize)]
struct Listing {
    /// Canonical folder path ("" is the list of drives on Windows).
    path: String,
    /// Folder that "Up" goes to; None at the top.
    parent: Option<String>,
    crumbs: Vec<Crumb>,
    entries: Vec<Entry>,
    truncated: bool,
}

#[derive(Serialize)]
struct ListError {
    /// "denied", "notfound" or "other"
    kind: &'static str,
    message: String,
}

fn list_error(e: std::io::Error) -> ListError {
    let kind = match e.kind() {
        std::io::ErrorKind::PermissionDenied => "denied",
        std::io::ErrorKind::NotFound => "notfound",
        _ => "other",
    };
    ListError { kind, message: e.to_string() }
}

/// Hidden by name: dot-files and dot-folders, except dotenv files (".env", ".env.local", …), which
/// Markly views. A folder named ".env" (often a Python virtualenv) stays hidden.
fn is_dotfile(name: &str, dir: bool) -> bool {
    name.starts_with('.') && (dir || (name != ".env" && !name.starts_with(".env.")))
}

/// Hidden entries are never listed: dot-files everywhere, plus the hidden/system attributes on Windows.
fn is_hidden(name: &str, dir: bool, _entry: &std::fs::DirEntry) -> bool {
    if is_dotfile(name, dir) {
        return true;
    }
    #[cfg(windows)]
    {
        use std::os::windows::fs::MetadataExt;
        const HIDDEN: u32 = 0x2;
        const SYSTEM: u32 = 0x4;
        if let Ok(m) = _entry.metadata() {
            return m.file_attributes() & (HIDDEN | SYSTEM) != 0;
        }
    }
    false
}

fn crumbs_for(p: &Path) -> Vec<Crumb> {
    let mut out: Vec<Crumb> = p
        .ancestors()
        .map(|a| Crumb {
            name: a
                .file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| a.to_string_lossy().trim_end_matches(['\\', '/']).to_string()),
            path: a.to_string_lossy().into_owned(),
        })
        .collect();
    out.reverse();
    if let Some(root) = out.first_mut() {
        if root.name.is_empty() {
            root.name = root.path.clone(); // "/" on Linux/macOS
        }
    }
    if cfg!(windows) {
        out.insert(0, Crumb { name: "This PC".into(), path: String::new() });
    }
    out
}

#[cfg(windows)]
fn list_drives() -> Listing {
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLogicalDrives() -> u32;
    }
    // SAFETY: GetLogicalDrives takes no arguments and only returns a bit mask.
    let mask = unsafe { GetLogicalDrives() };
    let entries = (0..26u8)
        .filter(|i| mask & (1 << i) != 0)
        .map(|i| {
            let letter = (b'A' + i) as char;
            Entry { name: format!("{letter}:"), path: Some(format!("{letter}:\\")), dir: true }
        })
        .collect();
    Listing {
        path: String::new(),
        parent: None,
        crumbs: vec![Crumb { name: "This PC".into(), path: String::new() }],
        entries,
        truncated: false,
    }
}

/// Lists a folder for the folder browser: visible entries only, unsorted (the page sorts).
#[tauri::command]
async fn list_dir(path: String) -> Result<Listing, ListError> {
    // On its own thread: macOS holds the call until the user says whether Markly may read Documents and the like.
    tauri::async_runtime::spawn_blocking(move || listing(path))
        .await
        .unwrap_or_else(|e| Err(ListError { kind: "other", message: e.to_string() }))
}

fn listing(path: String) -> Result<Listing, ListError> {
    #[cfg(windows)]
    if path.is_empty() {
        return Ok(list_drives());
    }
    let p = match path.as_str() {
        "" => PathBuf::from("/"),
        // "~": the user's home folder (start point when no document is open)
        "~" => std::env::var_os(if cfg!(windows) { "USERPROFILE" } else { "HOME" }).map(PathBuf::from).unwrap_or_else(|| PathBuf::from("/")),
        _ => PathBuf::from(&path),
    };
    let p = dunce::canonicalize(&p).map_err(list_error)?;
    let meta = std::fs::metadata(&p).map_err(list_error)?;
    if !meta.is_dir() {
        return Err(ListError { kind: "other", message: format!("{} is not a folder", p.display()) });
    }
    let mut entries = Vec::new();
    let mut truncated = false;
    for entry in std::fs::read_dir(&p).map_err(list_error)?.flatten() {
        let name = entry.file_name().to_string_lossy().into_owned();
        let Ok(ft) = entry.file_type() else { continue };
        // Follow symlinks to decide folder vs file; broken links count as files.
        let dir = if ft.is_symlink() { std::fs::metadata(entry.path()).is_ok_and(|m| m.is_dir()) } else { ft.is_dir() };
        if is_hidden(&name, dir, &entry) {
            continue;
        }
        if entries.len() == MAX_ENTRIES {
            truncated = true;
            break;
        }
        entries.push(Entry { name, path: None, dir });
    }
    let parent = match p.parent() {
        Some(parent) => Some(parent.to_string_lossy().into_owned()),
        None if cfg!(windows) => Some(String::new()), // drive root -> list of drives
        None => None,
    };
    Ok(Listing { path: p.to_string_lossy().into_owned(), parent, crumbs: crumbs_for(&p), entries, truncated })
}

/// Watches the folder shown in the folder browser and emits `dir-changed` to the window when its
/// entries change.
/// `also`: folders in it that show their first files. `None` (panel closed) stops watching.
#[tauri::command]
fn watch_dir(window: WebviewWindow, windows: State<'_, Windows>, path: Option<String>, also: Vec<String>) -> Result<(), String> {
    windows.set_dir_watcher(window.label(), None);
    let Some(path) = path.filter(|p| !p.is_empty()) else { return Ok(()) };
    let emit_path = path.clone();
    let (app, target) = (window.app_handle().clone(), EventTarget::webview_window(window.label()));
    let mut watcher = notify::recommended_watcher(move |res: notify::Result<notify::Event>| {
        let Ok(ev) = res else { return };
        if matches!(ev.kind, EventKind::Create(_) | EventKind::Remove(_) | EventKind::Modify(notify::event::ModifyKind::Name(_)) | EventKind::Any) {
            let _ = app.emit_to(target.clone(), "dir-changed", &emit_path);
        }
    })
    .map_err(|e| e.to_string())?;
    watcher.watch(Path::new(&path), RecursiveMode::NonRecursive).map_err(|e| e.to_string())?;
    for p in also {
        let _ = watcher.watch(Path::new(&p), RecursiveMode::NonRecursive); // one that can't be watched is still listed
    }
    windows.set_dir_watcher(window.label(), Some(watcher));
    Ok(())
}

// ---------------------------------------------------------------- file history (git, read-only)

async fn blocking<T: Send + 'static>(f: impl FnOnce() -> Result<T, git::GitError> + Send + 'static) -> Result<T, git::GitError> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .unwrap_or_else(|e| Err(git::GitError { kind: "git", message: e.to_string() }))
}

/// Is the file tracked in a git work tree? Runs after the document is shown, off the UI thread.
#[tauri::command]
async fn git_info(path: String) -> Result<Option<git::Info>, git::GitError> {
    blocking(move || git::info(&path)).await
}

#[tauri::command]
async fn git_log(root: String, rel: String) -> Result<git::Log, git::GitError> {
    blocking(move || git::log(&root, &rel)).await
}

#[tauri::command]
async fn git_diff(root: String, rev: Option<String>, base: Option<String>, paths: Vec<String>) -> Result<git::Diff, git::GitError> {
    blocking(move || git::diff(&root, rev.as_deref(), base.as_deref(), &paths)).await
}

/// The file as it was in commit `rev`, decoded like `read_markdown`.
#[tauri::command]
async fn git_file(root: String, rev: String, rel: String) -> Result<String, git::GitError> {
    blocking(move || git::show_file(&root, &rev, &rel).map(decode)).await
}

fn files_from_args() -> Vec<String> {
    std::env::args_os()
        .skip(1)
        .map(|a| a.to_string_lossy().into_owned())
        .filter(|a| !a.starts_with("--") && !a.is_empty())
        .map(|a| {
            let p = PathBuf::from(&a);
            let abs = if p.is_absolute() { p } else { std::env::current_dir().map(|d| d.join(&p)).unwrap_or(p) };
            abs.to_string_lossy().into_owned()
        })
        .collect()
}

/// Copies text natively: the web view only lets the page copy during a click or key press in it, which
/// choosing a menu item isn't.
#[tauri::command]
async fn copy_text(text: String) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    {
        use std::io::Write;
        use std::process::{Command, Stdio};
        let mut child = Command::new("/usr/bin/pbcopy").env("LC_CTYPE", "UTF-8").stdin(Stdio::piped()).spawn().map_err(|e| e.to_string())?;
        let written = child.stdin.take().ok_or("no input")?.write_all(text.as_bytes()); // closes it, too
        let status = child.wait().map_err(|e| e.to_string())?;
        written.map_err(|e| e.to_string())?;
        if status.success() { Ok(()) } else { Err("pbcopy failed".into()) }
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = text;
        Err("not supported".into())
    }
}

/// The page has painted: show its window.
#[tauri::command]
async fn reveal(window: WebviewWindow) {
    windows::reveal(&window);
}

fn main() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder.menu(menu::build).on_menu_event(menu::run);
    builder
        .plugin(
            tauri_plugin_window_state::Builder::default()
                .with_state_flags(StateFlags::all() & !StateFlags::VISIBLE)
                .with_filter(|label| label == windows::MAIN)
                .build(),
        )
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(StartupFiles(Mutex::new(Some(files_from_args()))))
        .manage(Windows::default())
        .invoke_handler(tauri::generate_handler![read_markdown, file_apps, open_with, thumbnail, decode_picture, old_word, read_bytes, read_image, initial_file, set_current, open_window, copy_text, reveal, watch_file, list_dir, watch_dir, git_info, git_log, git_diff, git_file])
        .on_window_event(|window, event| {
            let windows = window.state::<Windows>();
            match event {
                WindowEvent::Focused(true) => windows.set_front(window.label()),
                WindowEvent::Destroyed => windows.remove(window.label()),
                _ => return,
            }
            #[cfg(target_os = "macos")]
            menu::refresh(window.app_handle());
        })
        .setup(|app| {
            #[cfg(target_os = "macos")]
            windows::watch_full_screen(app.handle());
            let files = app.state::<StartupFiles>().0.lock().ok().and_then(|mut f| f.take()).unwrap_or_default();
            if files.is_empty() {
                windows::create(app.handle(), Default::default())?;
            } else {
                windows::open_files(app.handle(), files);
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building Markly")
        .run(|_app, _event| {
            #[cfg(target_os = "macos")]
            match _event {
                // The Finder's double-clicks / "Open With" / `open -a` arrive as an event, both at
                // launch and while running (Windows and Linux pass the path on the command line).
                tauri::RunEvent::Opened { urls } => {
                    let paths: Vec<String> = urls.iter().filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
                    if let Ok(mut startup) = _app.state::<StartupFiles>().0.lock() {
                        if let Some(files) = startup.as_mut() {
                            files.extend(paths);
                            return;
                        }
                    }
                    windows::open_files(_app, paths);
                }
                // As Mac apps do, Markly stays open when its last window closes. (Quit doesn't come
                // through here.)
                tauri::RunEvent::ExitRequested { code: None, api, .. } => api.prevent_exit(),
                // A click on the Dock icon with no windows
                tauri::RunEvent::Reopen { .. } if _app.webview_windows().is_empty() => {
                    let _ = windows::create(_app, Default::default());
                }
                _ => {}
            }
        });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn binary_detection_and_decoding() {
        assert!(looks_binary(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR"));
        assert!(!looks_binary(b"plain text\n"));
        assert!(!looks_binary(&[0xFF, 0xFE, b'h', 0, b'i', 0])); // UTF-16 LE text has NUL bytes
        assert_eq!(decode(vec![0xFF, 0xFE, b'h', 0, b'i', 0]), "hi");
        assert_eq!(decode(vec![0xFE, 0xFF, 0, b'h', 0, b'i']), "hi");
        assert_eq!(decode(b"\xEF\xBB\xBFbom".to_vec()), "bom");
    }

    const SHALOM: &str = "\u{5E9}\u{5DC}\u{5D5}\u{5DD}"; // shalom

    #[test]
    fn utf16_without_a_mark() {
        let le: Vec<u8> = "plain text\r\n".bytes().flat_map(|b| [b, 0]).collect();
        let be: Vec<u8> = "plain text\r\n".bytes().flat_map(|b| [0, b]).collect();
        assert!(!looks_binary(&le) && !looks_binary(&be));
        assert_eq!(decode_named(le), ("plain text\r\n".into(), Some("UTF-16 LE")));
        assert_eq!(decode_named(be), ("plain text\r\n".into(), Some("UTF-16 BE")));
        assert!(looks_binary(&[1, 0, 2, 0, 3, 0, 4, 0, 5, 0])); // numbers, not letters
    }

    #[test]
    fn large_files_come_as_asked() {
        let dir = std::env::temp_dir().join(format!("markly-read-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("big.log");
        std::fs::write(&p, "a line of text\n".repeat(1000)).unwrap();
        let how = |max, start| ReadHow { max: Some(max), start, ..Default::default() };
        let whole = read_doc(p.clone(), how(20_000, None)).unwrap();
        assert!((whole.content.len(), whole.too_large, whole.partial, whole.head.len()) == (15_000, false, false, 0) && whole.modified > 0);
        let asked = read_doc(p.clone(), how(1000, None)).unwrap();
        assert_eq!((asked.content.len(), asked.too_large, asked.size, asked.head.len(), asked.binary), (0, true, 15_000, HEAD, false));
        let start = read_doc(p.clone(), how(1000, Some(100))).unwrap();
        assert_eq!((start.content.as_str(), start.partial, start.too_large), ("a line of text\n".repeat(6).as_str(), true, false));
        let probe = read_doc(p, ReadHow { probe: true, ..Default::default() }).unwrap();
        assert_eq!((probe.content.len(), probe.head.len(), probe.too_large), (0, HEAD, false));
        let b = dir.join("b");
        std::fs::write(&b, b"ab\0\x01c\n").unwrap();
        let d = read_doc(b.clone(), ReadHow::default()).unwrap();
        assert!(d.binary && d.head == b"ab\0\x01c\n" && d.content.is_empty());
        assert_eq!(read_doc(b, ReadHow { force: true, ..Default::default() }).unwrap().content, "ab\u{B7}\u{B7}c\n");
        assert!(read_doc(dir, ReadHow::default()).is_err());
        assert_eq!(cut_start("one long line שלום".as_bytes()[..17].to_vec()), "one long line ש".as_bytes()); // not half a letter
        assert_eq!(cut_end("שלום end".as_bytes()[3..].to_vec(), None), "ום end".as_bytes()); // not half a letter
        assert_eq!(cut_end(vec![b'A', 0], Some([0xFF, 0xFE])), vec![0xFF, 0xFE, b'A', 0]);
    }

    #[test]
    fn read_end() {
        let dir = std::env::temp_dir().join(format!("markly-end-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join("log.txt");
        let text: String = (1..=1000).map(|i| format!("line {i}\n")).collect();
        std::fs::write(&p, &text).unwrap();
        let how = ReadHow { max: Some(1000), start: Some(100), end: true, ..Default::default() };
        let d = read_doc(p, how).unwrap();
        assert!(d.partial && d.tail && !d.too_large);
        assert!(d.content.ends_with("line 1000\n") && d.content.starts_with("line ") && d.content.len() < 100, "{:?}", d.content);
    }

    #[test]
    fn legacy_encodings() {
        // Windows-1255: "shalom olam" (two Hebrew words) and a short single word
        let (t, e) = decode_named(b"\xF9\xEC\xE5\xED \xF2\xE5\xEC\xED".to_vec());
        assert_eq!((t.as_str(), e), ("\u{5E9}\u{5DC}\u{5D5}\u{5DD} \u{5E2}\u{5D5}\u{5DC}\u{5DD}", Some("Windows-1255")));
        assert_eq!(decode_named(b"\xF9\xEC\xE5\xED".to_vec()), (SHALOM.to_string(), Some("Windows-1255")));
        // a CSV with Hebrew cells and quotes (0x93/0x94) and a shekel sign
        assert_eq!(decode_named(b"a,\xF9\xEC\xE5\xED,\x93x\x94,\xA4\n".to_vec()).1, Some("Windows-1255"));
        // Western text: Windows-1252
        assert_eq!(decode_named(b"caf\xE9 cr\xE8me".to_vec()), ("caf\u{E9} cr\u{E8}me".to_string(), Some("Windows-1252")));
        assert_eq!(decode_named(b"na\xEFve \x93quoted\x94".to_vec()).1, Some("Windows-1252"));
        assert_eq!(decode_named(b"P\xE4\xE4 hyv\xE4".to_vec()).1, Some("Windows-1252")); // Finnish, not Hebrew
        // a two-letter Hebrew word on its own is still Hebrew; the same bytes touching ASCII letters are Western
        assert_eq!(decode_named(b"\xF9\xEC".to_vec()).1, Some("Windows-1255"));
        assert_eq!(decode_named(b"x\xF9\xECy z".to_vec()).1, Some("Windows-1252"));
        // undefined bytes in both: not guessed, shown as before (replacement characters)
        assert_eq!(decode_named(b"ab\x81\xFF".to_vec()), ("ab\u{FFFD}\u{FFFD}".to_string(), None));
        // too dense to be either (looks like a multi-byte encoding): not guessed
        assert_eq!(decode_named([0x82u8, 0xA0, 0x82, 0xA2, 0x82, 0xA4, 0x82, 0xA6].repeat(3)).1, None);
        // valid UTF-8 and UTF-16 are untouched, names aside
        assert_eq!(decode_named("\u{5E9}\u{5DC}\u{5D5}\u{5DD}".as_bytes().to_vec()), (SHALOM.to_string(), None));
        assert_eq!(decode_named(b"plain ascii".to_vec()), ("plain ascii".to_string(), None));
        assert_eq!(decode_named(vec![0xFF, 0xFE, b'h', 0]).1, Some("UTF-16 LE"));
        assert_eq!(decode_named(vec![0xFE, 0xFF, 0, b'h']).1, Some("UTF-16 BE"));
        // a UTF-8 file with one stray bad byte stays UTF-8
        let mut b = "\u{5E9}\u{5DC}\u{5D5}\u{5DD} \u{5E2}\u{5D5}\u{5DC}\u{5DD}".as_bytes().to_vec();
        b.push(0xE9);
        let (t, e) = decode_named(b);
        assert_eq!(e, None);
        assert!(t.starts_with(SHALOM) && t.ends_with('\u{FFFD}'));
    }

    #[test]
    fn read_capped_checks_the_size() {
        // A sparse file (no disk used) in the build folder; it is overwritten by each run.
        let dir = std::env::var_os("CARGO_TARGET_DIR").map(PathBuf::from).unwrap_or_else(std::env::temp_dir);
        std::fs::create_dir_all(&dir).unwrap();
        let big = dir.join("markly-read-capped-test.bin");
        let f = std::fs::File::create(&big).unwrap();
        f.set_len(30 * 1024 * 1024).unwrap();
        drop(f);
        let e = read_capped(&big, 25 * 1024 * 1024).unwrap_err();
        assert_eq!((e.kind, e.size), ("too_large", 30 * 1024 * 1024));
        assert_eq!(read_capped(&big, 30 * 1024 * 1024).unwrap().len(), 30 * 1024 * 1024);
        assert_eq!(read_capped(&big, u64::MAX).unwrap().len(), 30 * 1024 * 1024); // capped by MAX_BINARY, still fits
        assert_eq!(read_capped(&dir, 1024).unwrap_err().kind, "folder");
        assert_eq!(read_capped(&dir.join("no-such-file"), 1024).unwrap_err().kind, "other");
        let small = dir.join("markly-read-capped-test.txt");
        std::fs::write(&small, b"PK\x03\x04 bytes \xff\x00").unwrap();
        assert_eq!(read_capped(&small, 1024).unwrap(), b"PK\x03\x04 bytes \xff\x00");
    }

    #[test]
    fn dotenv_files_are_listed() {
        assert!(is_dotfile(".git", true) && is_dotfile(".gitignore", false) && is_dotfile(".envrc", false) && is_dotfile(".environment", false));
        assert!(!is_dotfile(".env", false) && !is_dotfile(".env.local", false) && !is_dotfile(".env.example", false) && !is_dotfile("prod.env", false));
        assert!(is_dotfile(".env", true)); // a virtualenv folder
    }
}
