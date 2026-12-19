//! Every window of the app lives here, one file per window.
//!
//! * `main_window`: the live website (Phase 1).
//! * Phase 2 adds `widget_window.rs` (a small always-on-top window) and a matching `capabilities/widget.json`; register it by
//!   calling its `create` from `lib.rs`. Nothing in `main_window` needs to change.
//!
//! Helpers shared by all windows (show, hide, focus) stay in this file.

use tauri::{AppHandle, Manager};

use crate::config::MAIN_WINDOW;

pub mod main_window;

/// Show the main window and bring it to the front (tray "Open", a second start of the app, a tray click).
pub fn show_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(MAIN_WINDOW) {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}
