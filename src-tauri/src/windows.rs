//! The app's windows. Every window is the same page (the full app) with its own file, so what used to
//! be one-per-app is kept per window here: the file to show at start-up and the two watchers.

use std::collections::HashMap;
use std::sync::{Mutex, MutexGuard};
use std::time::Duration;

use notify::RecommendedWatcher;
use tauri::{AppHandle, Manager, WebviewWindow, WebviewWindowBuilder};

/// The first window. Only this one's size and position are remembered between runs.
pub const MAIN: &str = "main";

#[derive(Default)]
struct WindowCtx {
    /// File to show when the page starts (command line, or a macOS "open document" event).
    initial: Option<String>,
    /// Set once the page has asked for `initial`; later open requests are sent as events.
    ready: bool,
    watcher: Option<RecommendedWatcher>,
    /// Watches the folder shown in the folder browser (non-recursive).
    dir_watcher: Option<RecommendedWatcher>,
}

/// What to do with a file that should open in a window.
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
#[derive(Debug, PartialEq)]
pub enum Delivery {
    /// The page hasn't started: it will ask for the file itself.
    Queued,
    /// The page is running: send it the file as an event.
    Send,
    /// There is no such window.
    NoWindow,
}

/// State of the open windows, by window label.
#[derive(Default)]
pub struct Windows(Mutex<HashMap<String, WindowCtx>>);

impl Windows {
    fn map(&self) -> MutexGuard<'_, HashMap<String, WindowCtx>> {
        self.0.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn add(&self, label: &str, initial: Option<String>) {
        self.map().insert(label.to_owned(), WindowCtx { initial, ..Default::default() });
    }

    /// Forgets a closed window; dropping its watchers stops them.
    pub fn remove(&self, label: &str) {
        let closed = self.map().remove(label);
        drop(closed); // after the lock is released
    }

    /// The page of `label` has started: the file it should show, if any.
    pub fn page_started(&self, label: &str) -> Option<String> {
        let mut map = self.map();
        let ctx = map.get_mut(label)?;
        ctx.ready = true;
        ctx.initial.clone()
    }

    #[cfg_attr(not(target_os = "macos"), allow(dead_code))]
    pub fn deliver(&self, label: &str, path: &str) -> Delivery {
        match self.map().get_mut(label) {
            None => Delivery::NoWindow,
            Some(ctx) if ctx.ready => Delivery::Send,
            Some(ctx) => {
                ctx.initial = Some(path.to_owned());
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

/// Creates a window from the one in tauri.conf.json. It starts hidden: the page shows it after its
/// first paint (no white flash), with a safety net here in case that never happens.
pub fn create(app: &AppHandle, label: &str, initial: Option<String>) -> tauri::Result<WebviewWindow> {
    let mut config = app.config().app.windows.first().cloned().unwrap_or_default();
    config.label = label.to_owned();
    let windows = app.state::<Windows>();
    windows.add(label, initial); // before the page can ask for it
    let win = match WebviewWindowBuilder::from_config(app, &config).and_then(|b| b.build()) {
        Ok(win) => win,
        Err(e) => {
            windows.remove(label);
            return Err(e);
        }
    };
    let shown = win.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(1500));
        if !shown.is_visible().unwrap_or(true) {
            let _ = shown.show();
        }
    });
    Ok(win)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_window_has_its_own_file() {
        let w = Windows::default();
        w.add("main", Some("/a.md".into()));
        w.add("doc-1", None);
        assert_eq!(w.deliver("doc-1", "/b.md"), Delivery::Queued);
        assert_eq!(w.page_started("main").as_deref(), Some("/a.md"));
        assert_eq!(w.page_started("doc-1").as_deref(), Some("/b.md"));
        // a running page gets files as events, and they don't replace its start-up file
        assert_eq!(w.deliver("main", "/c.md"), Delivery::Send);
        assert_eq!(w.page_started("main").as_deref(), Some("/a.md"));
    }

    #[test]
    fn closing_a_window_leaves_the_others() {
        let w = Windows::default();
        w.add("main", Some("/a.md".into()));
        w.add("doc-1", Some("/b.md".into()));
        w.set_watcher("main", notify::recommended_watcher(|_| {}).unwrap());
        w.set_watcher("doc-1", notify::recommended_watcher(|_| {}).unwrap());
        w.remove("main");
        assert_eq!(w.deliver("main", "/c.md"), Delivery::NoWindow);
        assert_eq!(w.page_started("main"), None);
        assert!(w.map()["doc-1"].watcher.is_some());
        // a watcher that arrives after its window closed is dropped, not kept
        w.set_watcher("main", notify::recommended_watcher(|_| {}).unwrap());
        assert_eq!(w.map().len(), 1);
    }
}
