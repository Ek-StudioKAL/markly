//! The macOS menu bar. Most items run the same function in the page as their shortcut does: the page
//! sees a key first, and only what it leaves alone reaches the menu, so nothing runs twice. New Window
//! and Open also work while Markly has no windows.

use tauri::menu::{AboutMetadata, IsMenuItem, Menu, MenuEvent, MenuItem, MenuItemBuilder, PredefinedMenuItem, Submenu, HELP_SUBMENU_ID, WINDOW_SUBMENU_ID};
use tauri::{AppHandle, Emitter, EventTarget, Manager, Wry};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_opener::OpenerExt;

use crate::windows::{self, Windows};

const PROJECT_URL: &str = "https://github.com/MegrelY/markly";

/// When an item can be used.
#[derive(Clone, Copy, PartialEq)]
enum Needs {
    Nothing,
    Window,
    Document,
}
use Needs::{Document, Nothing, Window};

/// Items that are greyed out without a window or a document.
struct Items(Vec<(Needs, MenuItem<Wry>)>);

pub fn build(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let mut items = Vec::new();
    let mut item = |id: &str, text: &str, key: &str, needs: Needs| -> tauri::Result<MenuItem<Wry>> {
        let mut b = MenuItemBuilder::with_id(id, text).enabled(needs == Nothing);
        if !key.is_empty() {
            b = b.accelerator(key);
        }
        let it = b.build(app)?;
        items.push((needs, it.clone()));
        Ok(it)
    };
    let line = || PredefinedMenuItem::separator(app);
    let sub = |text: &str, list: &[&dyn IsMenuItem<Wry>]| Submenu::with_items(app, text, true, list);

    let info = app.package_info();
    let about = AboutMetadata {
        name: Some(info.name.clone()),
        version: Some(info.version.to_string()),
        copyright: app.config().bundle.copyright.clone(),
        ..Default::default()
    };
    let app_menu = sub(
        &info.name,
        &[
            &PredefinedMenuItem::about(app, None, Some(about))?,
            &line()?,
            &PredefinedMenuItem::services(app, None)?,
            &line()?,
            &PredefinedMenuItem::hide(app, None)?,
            &PredefinedMenuItem::hide_others(app, None)?,
            &PredefinedMenuItem::show_all(app, None)?,
            &line()?,
            &PredefinedMenuItem::quit(app, None)?,
        ],
    )?;
    let file = sub(
        "File",
        &[
            &item("new-window", "New Window", "Cmd+N", Nothing)?,
            &item("open", "Open…", "Cmd+O", Nothing)?,
            &item("go-to", "Go to Line or Path…", "Ctrl+G", Window)?,
            &line()?,
            &PredefinedMenuItem::close_window(app, None)?,
            &item("reload", "Reload", "Cmd+R", Document)?,
            &line()?,
            &item("print", "Print…", "Cmd+P", Document)?,
        ],
    )?;
    let edit = sub(
        "Edit",
        &[
            &PredefinedMenuItem::undo(app, None)?,
            &PredefinedMenuItem::redo(app, None)?,
            &line()?,
            &PredefinedMenuItem::cut(app, None)?,
            &PredefinedMenuItem::copy(app, None)?,
            &item("copy-path", "Copy Path", "Shift+Cmd+C", Document)?,
            &item("copy-reference", "Copy Reference", "Alt+Cmd+C", Document)?,
            &PredefinedMenuItem::paste(app, None)?,
            &PredefinedMenuItem::select_all(app, None)?,
            &line()?,
            &item("find", "Find…", "Cmd+F", Document)?,
            &item("find-next", "Find Next", "Cmd+G", Document)?,
            &item("find-previous", "Find Previous", "Shift+Cmd+G", Document)?,
        ],
    )?;
    let view = sub(
        "View",
        &[
            &item("contents", "Show or Hide Contents", "Cmd+\\", Document)?,
            &item("folder-browser", "Show or Hide Folder Browser", "Shift+Cmd+E", Window)?,
            &item("history", "Show or Hide File History", "Shift+Cmd+H", Document)?,
            &line()?,
            &item("zoom-in", "Zoom In", "Cmd+=", Window)?,
            &item("zoom-out", "Zoom Out", "Cmd+-", Window)?,
            &item("zoom-reset", "Actual Size", "Cmd+0", Window)?,
            &line()?,
            &item("page-width", "Switch Page Width", "Shift+Cmd+X", Window)?,
            &item("theme", "Switch Theme", "Shift+Cmd+L", Window)?,
            &line()?,
            &PredefinedMenuItem::fullscreen(app, None)?,
        ],
    )?;
    let go = sub(
        "Go",
        &[
            &item("back", "Back", "Cmd+[", Document)?,
            &item("forward", "Forward", "Cmd+]", Document)?,
            &line()?,
            &item("pin", "Pin or Unpin This Spot", "Cmd+F2", Document)?,
            &item("next-pin", "Next Pin", "F2", Document)?,
            &item("previous-pin", "Previous Pin", "Shift+F2", Document)?,
        ],
    )?;
    let window = Submenu::with_id_and_items(
        app,
        WINDOW_SUBMENU_ID,
        "Window",
        true,
        &[&PredefinedMenuItem::minimize(app, None)?, &PredefinedMenuItem::maximize(app, None)?],
    )?;
    let help = Submenu::with_id_and_items(app, HELP_SUBMENU_ID, "Help", true, &[&item("project-page", "Markly on GitHub", "", Nothing)?])?;

    app.manage(Items(items));
    Menu::with_items(app, &[&app_menu, &file, &edit, &view, &go, &window, &help])
}

/// Greys items out, or not, for the window in front. Called when it changes or shows another file.
pub fn refresh(app: &AppHandle) {
    let Some(items) = app.try_state::<Items>() else { return };
    let (window, document) = app.state::<Windows>().front_state();
    for (needs, item) in &items.0 {
        let on = match needs {
            Nothing => continue,
            Window => window,
            Document => document,
        };
        if item.is_enabled().ok() != Some(on) {
            let _ = item.set_enabled(on);
        }
    }
}

pub fn run(app: &AppHandle, event: MenuEvent) {
    let id = event.id().as_ref();
    let all = app.webview_windows();
    let front = all.values().find(|w| w.is_focused().unwrap_or(false));
    match (id, front) {
        ("new-window", _) => {
            let _ = windows::open_in_new(app, None);
        }
        ("project-page", _) => {
            let _ = app.opener().open_url(PROJECT_URL, None::<&str>);
        }
        (_, Some(win)) => {
            let _ = app.emit_to(EventTarget::webview_window(win.label()), "menu", id);
        }
        // No window, or they are all minimized
        ("open", None) => {
            let handle = app.clone();
            app.dialog().file().set_title("Open a file").pick_files(move |files| {
                let paths: Vec<String> = files.unwrap_or_default().into_iter().filter_map(|f| f.into_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
                windows::open_files(&handle, paths);
            });
        }
        _ => {}
    }
}
