//! What the system knows about a file Markly can't show itself: the programs that open it, a picture
//! of it (Quick Look), and, on macOS, old Word documents as HTML. Everything here may answer "nothing":
//! the page then does without.

use std::path::Path;

use serde::Serialize;

#[derive(Serialize, Debug, Clone, PartialEq)]
pub struct AppInfo {
    /// "Adobe Photoshop 2026"
    pub name: String,
    /// What `open_with` takes; empty where only the default program can be asked for.
    pub path: String,
}

/// At most this many programs are named.
#[cfg(target_os = "macos")]
const MAX_APPS: usize = 6;

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::c_void;
    use std::path::{Path, PathBuf};
    use std::sync::mpsc;
    use std::time::Duration;

    use objc2::rc::{autoreleasepool, Retained};
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2::{class, msg_send, sel};

    #[link(name = "QuickLookThumbnailing", kind = "framework")]
    extern "C" {}

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Size {
        w: f64,
        h: f64,
    }
    // SAFETY: the layout and encoding of CGSize on 64-bit systems.
    unsafe impl objc2::Encode for Size {
        const ENCODING: objc2::Encoding = objc2::Encoding::Struct("CGSize", &[f64::ENCODING, f64::ENCODING]);
    }

    fn ns_string(s: &str) -> Option<Retained<AnyObject>> {
        let c = std::ffi::CString::new(s).ok()?;
        // SAFETY: a valid, NUL-ended UTF-8 string; nil comes back as None.
        unsafe { msg_send![class!(NSString), stringWithUTF8String: c.as_ptr()] }
    }
    fn file_url(p: &Path) -> Option<Retained<AnyObject>> {
        let s = ns_string(p.to_str()?)?;
        unsafe { msg_send![class!(NSURL), fileURLWithPath: &*s] }
    }
    fn rust_string(s: &AnyObject) -> String {
        // SAFETY: `s` is an NSString, whose UTF8String lives as long as the autorelease pool.
        unsafe {
            let p: *const std::ffi::c_char = msg_send![s, UTF8String];
            if p.is_null() { String::new() } else { std::ffi::CStr::from_ptr(p).to_string_lossy().into_owned() }
        }
    }
    fn url_path(url: &AnyObject) -> Option<PathBuf> {
        let s: Option<Retained<AnyObject>> = unsafe { msg_send![url, path] };
        s.map(|s| PathBuf::from(rust_string(&s)))
    }

    /// The programs that open `p`, the default one first.
    pub fn apps(p: &Path) -> Vec<PathBuf> {
        autoreleasepool(|_| {
            let Some(url) = file_url(p) else { return Vec::new() };
            let mut out: Vec<PathBuf> = Vec::new();
            // SAFETY: documented NSWorkspace calls, safe off the main thread; nil becomes None.
            unsafe {
                let ws: Retained<AnyObject> = msg_send![class!(NSWorkspace), sharedWorkspace];
                let first: Option<Retained<AnyObject>> = msg_send![&*ws, URLForApplicationToOpenURL: &*url];
                out.extend(first.and_then(|u| url_path(&u)));
                let all: Bool = msg_send![&*ws, respondsToSelector: sel!(URLsForApplicationsToOpenURL:)]; // macOS 12
                if all.as_bool() {
                    let list: Retained<AnyObject> = msg_send![&*ws, URLsForApplicationsToOpenURL: &*url];
                    let n: usize = msg_send![&*list, count];
                    for i in 0..n {
                        let u: Retained<AnyObject> = msg_send![&*list, objectAtIndex: i];
                        if let Some(a) = url_path(&u) {
                            if !out.contains(&a) {
                                out.push(a);
                            }
                        }
                    }
                }
            }
            out
        })
    }

    /// The bundle identifier of a program, to leave Markly itself out.
    pub fn bundle_id(app: &Path) -> Option<String> {
        autoreleasepool(|_| {
            let url = file_url(app)?;
            let bundle: Option<Retained<AnyObject>> = unsafe { msg_send![class!(NSBundle), bundleWithURL: &*url] };
            let id: Option<Retained<AnyObject>> = unsafe { msg_send![&*bundle?, bundleIdentifier] };
            id.map(|s| rust_string(&s))
        })
    }

    /// Quick Look's picture of a file, as PNG. None when it has only an icon for it, or takes too long.
    pub fn thumbnail(p: &Path, size: f64) -> Option<Vec<u8>> {
        let (tx, rx) = mpsc::channel();
        autoreleasepool(|_| {
            let url = file_url(p)?;
            let generator_class = AnyClass::get(c"QLThumbnailGenerator")?;
            let done = block2::RcBlock::new(move |rep: *mut AnyObject, _err: *mut AnyObject| {
                let _ = tx.send(if rep.is_null() { None } else { autoreleasepool(|_| png(rep)) });
            });
            // SAFETY: documented QuickLookThumbnailing calls (macOS 10.15); the generator copies the block.
            unsafe {
                let request: *mut AnyObject = msg_send![class!(QLThumbnailGenerationRequest), alloc];
                // only real thumbnails (4): the page draws its own icon when there is none
                let request: Option<Retained<AnyObject>> = Retained::from_raw(msg_send![request, initWithFileAtURL: &*url, size: Size { w: size, h: size }, scale: 2.0f64, representationTypes: 4usize]);
                let generator: Retained<AnyObject> = msg_send![generator_class, sharedGenerator];
                let _: () = msg_send![&*generator, generateBestRepresentationForRequest: &*request?, completionHandler: &*done];
            }
            Some(())
        })?;
        rx.recv_timeout(Duration::from_secs(8)).ok().flatten()
    }

    #[link(name = "ImageIO", kind = "framework")]
    #[link(name = "CoreGraphics", kind = "framework")]
    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCGImageSourceCreateThumbnailFromImageAlways: *const AnyObject;
        static kCGImageSourceCreateThumbnailWithTransform: *const AnyObject;
        static kCGImageSourceThumbnailMaxPixelSize: *const AnyObject;
        static kCGImageDestinationLossyCompressionQuality: *const AnyObject;
        fn CGImageSourceCreateWithURL(url: *const AnyObject, options: *const AnyObject) -> *mut c_void;
        fn CGImageSourceGetPrimaryImageIndex(source: *mut c_void) -> usize;
        fn CGImageSourceCreateThumbnailAtIndex(source: *mut c_void, index: usize, options: *const AnyObject) -> *mut c_void;
        static kCGImagePropertyHasAlpha: *const AnyObject;
        fn CGImageSourceCopyPropertiesAtIndex(source: *mut c_void, index: usize, options: *const AnyObject) -> *mut AnyObject;
        fn CGImageDestinationCreateWithData(data: *const AnyObject, kind: *const AnyObject, count: usize, options: *const AnyObject) -> *mut c_void;
        fn CGImageDestinationAddImage(dest: *mut c_void, image: *mut c_void, properties: *const AnyObject);
        fn CGImageDestinationFinalize(dest: *mut c_void) -> bool;
        fn CFRelease(cf: *const c_void);
    }

    /// Something from a CoreFoundation "Create" call, released when it goes.
    struct Owned(*mut c_void);
    impl Owned {
        fn new(p: *mut c_void) -> Option<Self> {
            (!p.is_null()).then(|| Owned(p)) // not then_some: that would make one, and release it, for null too
        }
    }
    impl Drop for Owned {
        fn drop(&mut self) {
            // SAFETY: a live object this owns one reference to.
            unsafe { CFRelease(self.0) }
        }
    }

    /// A picture decoded by macOS (HEIC, for a web view that can't) as JPEG, or PNG where it may be see-through; upright,
    /// and at most `max` pixels on its longer side.
    pub fn picture(p: &Path, max: u32) -> Option<Vec<u8>> {
        autoreleasepool(|_| {
            let url = file_url(p)?;
            // SAFETY: documented ImageIO calls (all in macOS 10.15's SDK), safe on any thread. NSURL, NSDictionary,
            // NSString and NSMutableData are toll-free bridged; every "Create" result is checked and owned.
            unsafe {
                let source = Owned::new(CGImageSourceCreateWithURL(&*url, std::ptr::null()))?;
                let options: Retained<AnyObject> = msg_send![class!(NSMutableDictionary), dictionary];
                let yes: Retained<AnyObject> = msg_send![class!(NSNumber), numberWithBool: Bool::YES];
                let max: Retained<AnyObject> = msg_send![class!(NSNumber), numberWithUnsignedInt: max];
                let _: () = msg_send![&*options, setObject: &*yes, forKey: kCGImageSourceCreateThumbnailFromImageAlways];
                let _: () = msg_send![&*options, setObject: &*yes, forKey: kCGImageSourceCreateThumbnailWithTransform];
                let _: () = msg_send![&*options, setObject: &*max, forKey: kCGImageSourceThumbnailMaxPixelSize];
                let index = CGImageSourceGetPrimaryImageIndex(source.0);
                let image = Owned::new(CGImageSourceCreateThumbnailAtIndex(source.0, index, &*options))?;
                // asked of the file: a decoded HEIC always claims to have transparency
                let facts: Option<Retained<AnyObject>> = Retained::from_raw(CGImageSourceCopyPropertiesAtIndex(source.0, index, std::ptr::null()));
                let alpha: Option<Retained<AnyObject>> = facts.and_then(|f| msg_send![&*f, objectForKey: kCGImagePropertyHasAlpha]);
                let clear = alpha.is_some_and(|a| { let yes: Bool = msg_send![&*a, boolValue]; yes.as_bool() });
                let kind = ns_string(if clear { "public.png" } else { "public.jpeg" })?;
                let data: Retained<AnyObject> = msg_send![class!(NSMutableData), data];
                let dest = Owned::new(CGImageDestinationCreateWithData(&*data, &*kind, 1, std::ptr::null()))?;
                let quality: Retained<AnyObject> = msg_send![class!(NSNumber), numberWithDouble: 0.92f64];
                let how: Retained<AnyObject> = msg_send![class!(NSDictionary), dictionaryWithObject: &*quality, forKey: kCGImageDestinationLossyCompressionQuality];
                CGImageDestinationAddImage(dest.0, image.0, &*how);
                CGImageDestinationFinalize(dest.0).then(|| bytes(&data))
            }
        })
    }

    /// The contents of an NSData.
    unsafe fn bytes(data: &AnyObject) -> Vec<u8> {
        let len: usize = msg_send![data, length];
        let mut out = vec![0u8; len];
        let _: () = msg_send![data, getBytes: out.as_mut_ptr().cast::<c_void>(), length: len];
        out
    }

    /// The PNG bytes of a QLThumbnailRepresentation.
    fn png(rep: *mut AnyObject) -> Option<Vec<u8>> {
        // SAFETY: `rep` is live for the length of the completion handler; AppKit's bitmap classes may
        // be used on any thread, one thread at a time.
        unsafe {
            let image: Option<Retained<AnyObject>> = msg_send![rep, NSImage];
            let tiff: Option<Retained<AnyObject>> = msg_send![&*image?, TIFFRepresentation];
            let bitmap: Option<Retained<AnyObject>> = msg_send![class!(NSBitmapImageRep), imageRepWithData: &*tiff?];
            let none: Retained<AnyObject> = msg_send![class!(NSDictionary), dictionary];
            let data: Option<Retained<AnyObject>> = msg_send![&*bitmap?, representationUsingType: 4usize, properties: &*none]; // PNG
            Some(bytes(&*data?))
        }
    }
}

/// The programs that open a file, the default one first; Markly itself is left out.
#[cfg(target_os = "macos")]
pub fn apps(p: &Path) -> Vec<AppInfo> {
    mac::apps(p)
        .into_iter()
        .filter(|a| !mac::bundle_id(a).is_some_and(|id| id.starts_with("app.markly.")))
        .map(|a| AppInfo { name: a.file_stem().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default(), path: a.to_string_lossy().into_owned() })
        .fold(Vec::<AppInfo>::new(), |mut out, a| {
            // two copies of one program (versions, a second install) are named once
            if out.len() < MAX_APPS && !out.iter().any(|b| b.name == a.name) {
                out.push(a);
            }
            out
        })
}

/// Windows names the default program for the file's extension.
#[cfg(windows)]
pub fn apps(p: &Path) -> Vec<AppInfo> {
    #[link(name = "shlwapi")]
    extern "system" {
        fn AssocQueryStringW(flags: u32, what: u32, assoc: *const u16, extra: *const u16, out: *mut u16, len: *mut u32) -> i32;
    }
    const IGNORE_UNKNOWN: u32 = 0x400; // ASSOCF_INIT_IGNOREUNKNOWN: no "Pick an app" for a type nothing opens
    const FRIENDLY_APP_NAME: u32 = 4;
    let Some(ext) = p.extension() else { return Vec::new() };
    let ext: Vec<u16> = format!(".{}", ext.to_string_lossy()).encode_utf16().chain([0]).collect();
    let mut buf = [0u16; 260];
    let mut len = buf.len() as u32;
    // SAFETY: NUL-ended input, and an output buffer with its length in characters.
    let hr = unsafe { AssocQueryStringW(IGNORE_UNKNOWN, FRIENDLY_APP_NAME, ext.as_ptr(), std::ptr::null(), buf.as_mut_ptr(), &mut len) };
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    let name = String::from_utf16_lossy(&buf[..end]);
    if hr != 0 || name.is_empty() || name.eq_ignore_ascii_case("markly") {
        return Vec::new();
    }
    vec![AppInfo { name, path: String::new() }]
}

#[cfg(not(any(windows, target_os = "macos")))]
pub fn apps(_p: &Path) -> Vec<AppInfo> {
    Vec::new()
}

/// Opens a file in one of the programs `apps` names for it (and in no other).
pub fn open_with(p: &Path, app: &str) -> Result<(), String> {
    if !p.is_file() || !apps(p).iter().any(|a| !a.path.is_empty() && a.path == app) {
        return Err("That program doesn't open this file".into());
    }
    let status = std::process::Command::new("/usr/bin/open").arg("-a").arg(app).arg(p).status().map_err(|e| e.to_string())?;
    if status.success() { Ok(()) } else { Err(format!("Could not open it in {app}")) }
}

/// A PNG picture of the file's contents, where the system can make one.
pub fn thumbnail(p: &Path, size: u32) -> Option<Vec<u8>> {
    #[cfg(target_os = "macos")]
    return mac::thumbnail(p, size.clamp(64, 1024) as f64);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = (p, size);
        None
    }
}

/// A picture the web view can't draw, decoded by the system: JPEG or PNG. macOS only.
pub fn picture(p: &Path) -> Option<Vec<u8>> {
    #[cfg(target_os = "macos")]
    return mac::picture(p, 8192); // a 48-megapixel iPhone photo is 8064 wide
    #[cfg(not(target_os = "macos"))]
    {
        let _ = p;
        None
    }
}

/// An old Word document (.doc) as HTML, with the converter that comes with macOS. Macros don't run
/// and nothing is fetched (`-noload`). None on other systems.
#[cfg(target_os = "macos")]
pub fn old_word(p: &Path) -> Option<Result<String, String>> {
    use std::io::Read;
    use std::process::{Command, Stdio};
    use std::time::{Duration, Instant};
    let run = || -> std::io::Result<Option<String>> {
        let mut child = Command::new("/usr/bin/textutil")
            .args(["-format", "doc", "-convert", "html", "-noload", "-encoding", "UTF-8", "-stdout", "--"])
            .arg(p)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        // read while it runs: the pipe holds only a little
        let mut pipe = child.stdout.take().expect("piped");
        let reader = std::thread::spawn(move || {
            let mut out = Vec::new();
            pipe.read_to_end(&mut out).map(|_| out)
        });
        let started = Instant::now();
        let status = loop {
            if let Some(s) = child.try_wait()? {
                break s;
            }
            if started.elapsed() > Duration::from_secs(30) {
                let _ = child.kill();
                let _ = child.wait();
                return Ok(None);
            }
            std::thread::sleep(Duration::from_millis(10));
        };
        let out = reader.join().unwrap_or_else(|_| Ok(Vec::new()))?;
        Ok((status.success() && !out.is_empty()).then(|| String::from_utf8_lossy(&out).into_owned()))
    };
    Some(match run() {
        Ok(Some(html)) => Ok(html),
        Ok(None) => Err("damaged".into()),
        Err(e) => Err(e.to_string()),
    })
}
#[cfg(not(target_os = "macos"))]
pub fn old_word(_p: &Path) -> Option<Result<String, String>> {
    None
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp(name: &str, bytes: &[u8]) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("markly-system-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let p = dir.join(name);
        std::fs::write(&p, bytes).unwrap();
        p
    }

    #[test]
    fn only_programs_that_open_the_file_are_run() {
        let p = temp("note.txt", b"hello");
        assert!(open_with(&p, "/usr/bin/true").is_err());
        assert!(open_with(&p, "").is_err());
        assert!(apps(&p).iter().all(|a| !a.name.is_empty()));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_names_programs_draws_thumbnails_and_reads_old_word_files() {
        let p = temp("pic.svg", br##"<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="#c00"/></svg>"##);
        assert!(!apps(&p).is_empty());
        let rtf = temp("a.rtf", br"{\rtf1\ansi Hello \b bold\b0\par}");
        let doc = rtf.with_file_name("a.doc");
        assert!(std::process::Command::new("/usr/bin/textutil").args(["-convert", "doc", "-output"]).arg(&doc).arg(&rtf).status().unwrap().success());
        let html = old_word(&doc).unwrap().unwrap();
        assert!(html.contains("Hello") && html.contains("<b>bold</b>"), "{html}");
        assert!(old_word(&temp("bad.doc", b"\xD0\xCF\x11\xE0 no")).unwrap().is_err());
        // may be None on a machine without a window server; a picture must be a PNG
        if let Some(png) = thumbnail(&rtf, 256) {
            assert!(png.starts_with(b"\x89PNG"));
        }
        assert!(thumbnail(&temp("x.zzz", b"\x00\x01"), 256).is_none());
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn macos_decodes_pictures_the_web_view_cannot() {
        // a 32 × 32 grey TIFF, little-endian
        let mut tiff = b"II*\0\x08\0\0\0\x08\0".to_vec();
        for (tag, kind, value) in [(256u16, 3u16, 32u32), (257, 3, 32), (258, 3, 8), (259, 3, 1), (262, 3, 1), (273, 4, 110), (278, 3, 32), (279, 4, 1024)] {
            tiff.extend(tag.to_le_bytes());
            tiff.extend(kind.to_le_bytes());
            tiff.extend(1u32.to_le_bytes());
            tiff.extend(value.to_le_bytes());
        }
        tiff.extend([0; 4]);
        tiff.extend([0x80; 1024]);
        let p = temp("dot.tiff", &tiff);
        assert!(picture(&p).unwrap().starts_with(b"\xFF\xD8\xFF"));
        let heic = p.with_file_name("dot.heic");
        // may fail on a machine without an HEVC encoder
        if std::process::Command::new("/usr/bin/sips").args(["-s", "format", "heic"]).arg(&p).arg("--out").arg(&heic).output().is_ok_and(|o| o.status.success()) && heic.exists() {
            assert!(picture(&heic).unwrap().starts_with(b"\xFF\xD8\xFF"));
        }
        assert!(picture(&temp("bad.heic", b"no picture")).is_none());
        assert!(picture(Path::new("/nonexistent.heic")).is_none());
    }

    /// By hand: `MARKLY_THUMBS=<folder> cargo test -- --ignored thumbnails_of`; writes each file's picture and lists its programs.
    #[cfg(target_os = "macos")]
    #[test]
    #[ignore]
    fn thumbnails_of() {
        let Ok(dir) = std::env::var("MARKLY_THUMBS") else { return };
        for e in std::fs::read_dir(&dir).unwrap().flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| x == "thumb") { continue; }
            let t = thumbnail(&p, 320);
            if let Some(png) = &t { std::fs::write(p.with_extension("thumb"), png).unwrap(); }
            let started = std::time::Instant::now();
            println!("{:?}: decoded {:?} bytes in {:?}", p.file_name().unwrap(), picture(&p).map(|b| b.len()), started.elapsed());
            println!("{:?}: picture {:?}, programs {:?}", p.file_name().unwrap(), t.map(|b| b.len()), apps(&p).iter().map(|a| a.name.clone()).collect::<Vec<_>>());
        }
        assert!(old_word(Path::new("/nonexistent.doc")).unwrap().is_err());
    }
}
