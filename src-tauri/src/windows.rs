//! The app's windows. Every window is the same page (the full app) with its own file, so what used to
//! be one-per-app is kept per window here: the file to show at start-up and the two watchers.

use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use notify::RecommendedWatcher;
use serde::Serialize;
use tauri::{AppHandle, Emitter, EventTarget, Manager, WebviewWindow, WebviewWindowBuilder};

/// The first window. Only this one's size and position are remembered between runs.
pub const MAIN: &str = "main";
/// At most this many files open in new windows at once (each window has its own web view process).
const MAX_AT_ONCE: usize = 8;
/// How far a new window is from the one it was opened from (logical pixels).
const CASCADE: f64 = 28.0;

/// A file to show in a window.
#[derive(Clone, Debug, Default, PartialEq, Serialize)]
pub struct OpenRequest {
    pub path: Option<String>,
    /// Files left out because too many were opened at once (the page says so).
    pub skipped: usize,
}

#[derive(Default)]
struct WindowCtx {
    /// File to show when the page starts (command line, or a macOS "open document" event).
    initial: OpenRequest,
    /// Set once the page has asked for `initial`; later open requests are sent as events.
    ready: bool,
    /// The file on screen, or about to be. None: the welcome screen.
    current: Option<String>,
    watcher: Option<RecommendedWatcher>,
    /// Watches the folder shown in the folder browser (non-recursive).
    dir_watcher: Option<RecommendedWatcher>,
}

/// What to do with a file that should open in a window.
#[derive(Debug, PartialEq)]
pub enum Delivery {
    /// The page hasn't started: it will ask for the file itself.
    Queued,
    /// The page is running: send it the file as an event.
    Send,
    /// There is no such window.
    NoWindow,
}

/// Where a file goes (see `route`).
#[derive(Debug, PartialEq)]
enum Route {
    /// A window shows it already.
    Focus(String),
    /// A window on the welcome screen takes it.
    Reuse(String, String),
    Create(String),
}

/// State of the open windows, by window label.
#[derive(Default)]
pub struct Windows {
    map: Mutex<HashMap<String, WindowCtx>>,
    /// The window used last. (While Markly is in the background, no window has the focus.)
    front: Mutex<Option<String>>,
}

fn same_path(a: &str, b: &str) -> bool {
    if cfg!(windows) {
        a.eq_ignore_ascii_case(b)
    } else {
        a == b
    }
}

impl Windows {
    fn map(&self) -> MutexGuard<'_, HashMap<String, WindowCtx>> {
        self.map.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn add(&self, label: &str, initial: OpenRequest) {
        let current = initial.path.clone();
        self.map().insert(label.to_owned(), WindowCtx { initial, current, ..Default::default() });
    }

    pub fn set_front(&self, label: &str) {
        *self.front.lock().unwrap_or_else(|e| e.into_inner()) = Some(label.to_owned());
    }

    fn front(&self) -> Option<String> {
        self.front.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }

    /// The page of `label` shows `path` (None: the welcome screen).
    pub fn set_current(&self, label: &str, path: Option<String>) {
        if let Some(ctx) = self.map().get_mut(label) {
            ctx.current = path;
        }
    }

    /// For the menu bar: is there a window in front, and does it show a file?
    #[cfg(target_os = "macos")]
    pub fn front_state(&self) -> (bool, bool) {
        let front = self.front();
        let map = self.map();
        let ctx = front.and_then(|l| map.get(&l));
        (ctx.is_some(), ctx.is_some_and(|c| c.current.is_some()))
    }

    fn showing(&self, path: &str) -> Option<String> {
        self.map().iter().find(|(_, c)| c.current.as_deref().is_some_and(|p| same_path(p, path))).map(|(l, _)| l.clone())
    }

    /// Decides where files opened from outside (the Finder, the command line) go: to the window that
    /// shows the file already, else to one on the welcome screen, else to a new window. Also returns
    /// how many were left out.
    fn route(&self, paths: &[String]) -> (Vec<Route>, usize) {
        let front = self.front();
        let mut blank = {
            let map = self.map();
            let is_blank = |l: &String| map.get(l).is_some_and(|c| c.current.is_none());
            front.filter(is_blank).or_else(|| map.keys().find(|l| is_blank(l)).cloned())
        };
        let mut routes = Vec::new();
        let mut seen: Vec<&String> = Vec::new();
        let mut skipped = 0;
        for path in paths {
            if seen.iter().any(|p| same_path(p, path)) {
                continue;
            }
            seen.push(path);
            if let Some(label) = self.showing(path) {
                routes.push(Route::Focus(label));
            } else if let Some(label) = blank.take() {
                routes.push(Route::Reuse(label, path.clone()));
            } else if routes.iter().filter(|r| !matches!(r, Route::Focus(_))).count() < MAX_AT_ONCE {
                routes.push(Route::Create(path.clone()));
            } else {
                skipped += 1;
            }
        }
        (routes, skipped)
    }

    /// Forgets a closed window; dropping its watchers stops them.
    pub fn remove(&self, label: &str) {
        let closed = self.map().remove(label);
        drop(closed); // after the lock is released
    }

    /// The page of `label` has started: the file it should show, if any.
    pub fn page_started(&self, label: &str) -> OpenRequest {
        let mut map = self.map();
        let Some(ctx) = map.get_mut(label) else { return OpenRequest::default() };
        ctx.ready = true;
        ctx.initial.clone()
    }

    fn deliver(&self, label: &str, request: &OpenRequest) -> Delivery {
        match self.map().get_mut(label) {
            None => Delivery::NoWindow,
            Some(ctx) if ctx.ready => Delivery::Send,
            Some(ctx) => {
                ctx.initial = request.clone();
                ctx.current = request.path.clone();
                Delivery::Queued
            }
        }
    }

    /// Replaces the window's file watcher (dropping the previous one stops it). A window that has
    /// closed in the meantime keeps none.
    pub fn set_watcher(&self, label: &str, watcher: RecommendedWatcher) {
        let old = self.map().get_mut(label).and_then(|c| c.watcher.replace(watcher));
        drop(old);
    }

    pub fn set_dir_watcher(&self, label: &str, watcher: Option<RecommendedWatcher>) {
        let old = self.map().get_mut(label).and_then(|c| std::mem::replace(&mut c.dir_watcher, watcher));
        drop(old);
    }
}

/// Where a window opened from `from` goes: the same size, a little down and to the right, or at the
/// top left of the screen when it would stick out. In logical pixels: (x, y, width, height).
fn cascade(from: (f64, f64, f64, f64), area: (f64, f64, f64, f64)) -> (f64, f64, f64, f64) {
    let (x, y, w, h) = from;
    let (ax, ay, aw, ah) = area;
    let nx = if x + CASCADE + w <= ax + aw { x + CASCADE } else { ax };
    let ny = if y + CASCADE + h <= ay + ah { y + CASCADE } else { ay };
    (nx, ny, w, h)
}

/// `cascade` for a real window; None when it is maximized, minimized or full screen (the new window
/// then gets the default size and place).
fn next_to(win: &WebviewWindow) -> Option<(f64, f64, f64, f64)> {
    if win.is_maximized().ok()? || win.is_fullscreen().ok()? || win.is_minimized().ok()? {
        return None;
    }
    let monitor = win.current_monitor().ok()??;
    let scale = win.scale_factor().ok()?;
    let pos = win.outer_position().ok()?.to_logical::<f64>(scale);
    let size = win.inner_size().ok()?.to_logical::<f64>(scale);
    let area = monitor.work_area();
    let (apos, asize) = (area.position.to_logical::<f64>(scale), area.size.to_logical::<f64>(scale));
    Some(cascade((pos.x, pos.y, size.width, size.height), (apos.x, apos.y, asize.width, asize.height)))
}

/// Creates a window from the one in tauri.conf.json, next to the one used last. It starts hidden: the
/// page shows it after its first paint (no white flash), with a safety net here in case that never
/// happens.
pub fn create(app: &AppHandle, initial: OpenRequest) -> tauri::Result<WebviewWindow> {
    let open = app.webview_windows();
    let windows = app.state::<Windows>();
    let mut config = app.config().app.windows.first().cloned().unwrap_or_default();
    if !open.is_empty() {
        // Every other label is an additional window: its page starts with the folder browser closed.
        static NEXT: AtomicUsize = AtomicUsize::new(1);
        config.label = format!("doc-{}", NEXT.fetch_add(1, Ordering::Relaxed));
        if let Some((x, y, w, h)) = windows.front().and_then(|l| open.get(&l).and_then(next_to)) {
            (config.center, config.x, config.y, config.width, config.height) = (false, Some(x), Some(y), w, h);
        }
    }
    #[cfg(target_os = "macos")]
    {
        // The page's toolbar is the title bar, with the window buttons in its left end (app.js and
        // style.css, .mac-bar). Accepting the first click lets an inactive window be dragged, too;
        // the page ignores such a click elsewhere.
        config.title_bar_style = tauri::TitleBarStyle::Overlay;
        config.hidden_title = true;
        config.traffic_light_position = Some(tauri::utils::config::LogicalPosition { x: 15.0, y: 24.0 });
        config.accept_first_mouse = true;
    }
    let label = config.label.clone();
    windows.add(&label, initial); // before the page can ask for it
    let win = match WebviewWindowBuilder::from_config(app, &config).and_then(|b| b.build()) {
        Ok(win) => win,
        Err(e) => {
            windows.remove(&label);
            return Err(e);
        }
    };
    windows.set_front(&label); // the next one goes next to this one
    #[cfg(target_os = "macos")]
    crate::menu::refresh(app);
    #[cfg(target_os = "macos")]
    paint_unseen(&win);
    let shown = win.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1500));
        reveal(&shown);
    });
    Ok(win)
}

/// Shows a window, once its page has painted (the page calls this; `create` does after a while in
/// case that never happens).
pub fn reveal(win: &WebviewWindow) {
    #[cfg(target_os = "macos")]
    set_alpha(win, 1.0);
    #[cfg(not(target_os = "macos"))]
    if !win.is_visible().unwrap_or(false) {
        let _ = win.show();
    }
}

/// macOS doesn't paint the page of a hidden window, so the page would wait for its first paint and
/// the window for the page. The window is there from the start, but see-through until `reveal`.
#[cfg(target_os = "macos")]
fn paint_unseen(win: &WebviewWindow) {
    set_alpha(win, 0.0);
    let _ = win.show();
}

#[cfg(target_os = "macos")]
fn set_alpha(win: &WebviewWindow, alpha: f64) {
    let target = win.clone();
    let _ = win.run_on_main_thread(move || {
        if let Ok(ns_window) = target.ns_window() {
            let ns_window = ns_window.cast::<objc2::runtime::AnyObject>();
            // SAFETY: a live NSWindow, used on the main thread; alphaValue is a CGFloat (f64).
            let _: () = unsafe { objc2::msg_send![ns_window, setAlphaValue: alpha] };
        }
    });
}

/// Tells a page when its window is about to enter or leave full screen, which hides the window buttons
/// in its toolbar. (The state Tauri reports changes only after the last resize, with no event.)
///
/// Closing a window that is in full screen posts the notification while Tauri is closing it, with its
/// list of windows locked: asking for a window there ends the app. So the page is told a moment later,
/// from the event loop. `run_on_main_thread` runs at once when called on the main thread, hence the
/// other thread.
#[cfg(target_os = "macos")]
pub fn watch_full_screen(app: &AppHandle) {
    use objc2::{class, msg_send, runtime::AnyObject};
    use tauri::{Emitter, EventTarget};
    for (name, on) in [(c"NSWindowWillEnterFullScreenNotification", true), (c"NSWindowWillExitFullScreenNotification", false)] {
        let app = app.clone();
        let told = block2::RcBlock::new(move |note: *mut AnyObject| {
            // SAFETY: AppKit passes a live NSNotification; its object is only compared, by address.
            let window: *mut AnyObject = unsafe { msg_send![note, object] };
            let (app, window) = (app.clone(), window as usize);
            std::thread::spawn(move || {
                let handle = app.clone();
                let _ = handle.run_on_main_thread(move || {
                    for (label, win) in app.webview_windows() {
                        if win.ns_window().is_ok_and(|w| w as usize == window) {
                            let _ = app.emit_to(EventTarget::webview_window(label), "full-screen", on);
                        }
                    }
                });
            });
        });
        // SAFETY: called on the main thread, where AppKit posts these too. The centre copies the block
        // and keeps the observer for as long as the app runs.
        unsafe {
            let centre: *mut AnyObject = msg_send![class!(NSNotificationCenter), defaultCenter];
            let name: *mut AnyObject = msg_send![class!(NSString), stringWithUTF8String: name.as_ptr()];
            let none = std::ptr::null_mut::<AnyObject>();
            let _: *mut AnyObject = msg_send![centre, addObserverForName: name, object: none, queue: none, usingBlock: &*told];
        }
    }
}

/// Brings a window to the front.
fn focus(app: &AppHandle, label: &str) {
    if let Some(win) = app.get_webview_window(label) {
        let _ = win.unminimize();
        let _ = win.set_focus();
    }
}

fn canonical(path: String) -> String {
    dunce::canonicalize(&path).map(|p| p.to_string_lossy().into_owned()).unwrap_or(path)
}

/// Opens files from outside the app, each in a window of its own (see `route`).
pub fn open_files(app: &AppHandle, paths: Vec<String>) {
    let windows = app.state::<Windows>();
    let paths: Vec<String> = paths.into_iter().map(canonical).collect();
    let (routes, skipped) = windows.route(&paths);
    let last = routes.iter().rposition(|r| !matches!(r, Route::Focus(_)));
    for (i, route) in routes.into_iter().enumerate() {
        let request = |path| OpenRequest { path: Some(path), skipped: if Some(i) == last { skipped } else { 0 } };
        match route {
            Route::Focus(label) => focus(app, &label),
            Route::Create(path) => {
                let _ = create(app, request(path));
            }
            Route::Reuse(label, path) => {
                let request = request(path);
                if windows.deliver(&label, &request) == Delivery::Send {
                    windows.set_current(&label, request.path.clone()); // taken, until the page reports it
                    let _ = app.emit_to(EventTarget::webview_window(&label), "open-file", &request);
                    focus(app, &label);
                }
            }
        }
    }
}

/// Opens a file in a new window, or brings the window that shows it to the front. Without a path: a
/// new window with the welcome screen.
pub fn open_in_new(app: &AppHandle, path: Option<String>) -> tauri::Result<()> {
    let path = path.map(canonical);
    if let Some(label) = path.as_deref().and_then(|p| app.state::<Windows>().showing(p)) {
        focus(app, &label);
        return Ok(());
    }
    create(app, OpenRequest { path, skipped: 0 }).map(|_| ())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn file(path: &str) -> OpenRequest {
        OpenRequest { path: Some(path.into()), skipped: 0 }
    }
    fn paths(list: &[&str]) -> Vec<String> {
        list.iter().map(|p| p.to_string()).collect()
    }

    #[test]
    fn each_window_has_its_own_file() {
        let w = Windows::default();
        w.add("main", file("/a.md"));
        w.add("doc-1", OpenRequest::default());
        assert_eq!(w.deliver("doc-1", &file("/b.md")), Delivery::Queued);
        assert_eq!(w.page_started("main"), file("/a.md"));
        assert_eq!(w.page_started("doc-1"), file("/b.md"));
        // a running page gets files as events, and they don't replace its start-up file
        assert_eq!(w.deliver("main", &file("/c.md")), Delivery::Send);
        assert_eq!(w.page_started("main"), file("/a.md"));
    }

    #[test]
    fn closing_a_window_leaves_the_others() {
        let w = Windows::default();
        w.add("main", file("/a.md"));
        w.add("doc-1", file("/b.md"));
        w.set_watcher("main", notify::recommended_watcher(|_| {}).unwrap());
        w.set_watcher("doc-1", notify::recommended_watcher(|_| {}).unwrap());
        w.remove("main");
        assert_eq!(w.deliver("main", &file("/c.md")), Delivery::NoWindow);
        assert_eq!(w.page_started("main"), OpenRequest::default());
        assert!(w.map()["doc-1"].watcher.is_some());
        // a watcher that arrives after its window closed is dropped, not kept
        w.set_watcher("main", notify::recommended_watcher(|_| {}).unwrap());
        assert_eq!(w.map().len(), 1);
    }

    #[test]
    fn files_go_to_their_window_then_the_welcome_screen_then_new_windows() {
        let w = Windows::default();
        assert_eq!(w.route(&paths(&["/a.md"])).0, [Route::Create("/a.md".into())]);
        w.add("main", file("/a.md"));
        w.add("doc-1", OpenRequest::default());
        w.add("doc-2", OpenRequest::default());
        w.set_front("doc-2");
        let (routes, skipped) = w.route(&paths(&["/b.md", "/a.md", "/b.md", "/c.md"]));
        assert_eq!(routes, [Route::Reuse("doc-2".into(), "/b.md".into()), Route::Focus("main".into()), Route::Create("/c.md".into())]);
        assert_eq!(skipped, 0);
        // a window that went on to another file, or back to the welcome screen
        w.set_current("main", Some("/z.md".into()));
        assert_eq!(w.showing("/a.md"), None);
        assert_eq!(w.showing("/z.md").as_deref(), Some("main"));
    }

    #[test]
    fn too_many_files_at_once_are_left_out() {
        let w = Windows::default();
        let many: Vec<String> = (0..20).map(|i| format!("/{i}.md")).collect();
        let (routes, skipped) = w.route(&many);
        assert_eq!((routes.len(), skipped), (MAX_AT_ONCE, 20 - MAX_AT_ONCE));
    }

    #[test]
    fn new_windows_stay_on_the_screen() {
        let screen = (0.0, 25.0, 1440.0, 875.0);
        assert_eq!(cascade((100.0, 50.0, 800.0, 600.0), screen), (128.0, 78.0, 800.0, 600.0));
        assert_eq!(cascade((630.0, 290.0, 800.0, 600.0), screen), (0.0, 25.0, 800.0, 600.0));
        // a second screen to the left
        assert_eq!(cascade((-1400.0, 100.0, 800.0, 600.0), (-1440.0, 0.0, 1440.0, 900.0)), (-1372.0, 128.0, 800.0, 600.0));
    }
}
