//! Every window of the app lives here, one file per window.
//!
//! * `main_window`: the live website (Phase 1). It gets no native commands.
//! * `widget_window`: the desktop widget (Phase 2), a local page pinned to the desktop. Its only native commands are the three in
//!   `crate::widget`, granted by `capabilities/widget.json`.
//! A new window is a new file here, a `create` call in `lib.rs` and its own capability file.
//!
//! Helpers shared by all windows (show, hide, focus) stay in this file.

use tauri::{AppHandle, Manager};

use crate::config::MAIN_WINDOW;

pub mod main_window;
pub mod widget_window;

/// Show the main window and bring it to the front (tray "Open", a second start of the app, a tray click).
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
