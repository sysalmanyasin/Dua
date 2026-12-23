//! Dua for Windows: a thin Tauri v2 shell around the live website.
//!
//! The window shows `https://dua.duapharma.com/`, so web changes reach everyone without a new installer. The shell adds only what a
//! web page cannot do: tray icon, one running copy, start with Windows, signed auto-update. See `docs/WINDOWS_APP.md`.
//!
//! Layout (add new things as new files, do not grow these):
//!   config.rs    fixed facts (address, window label)
//!   nav.rs       the navigation lock (pure, unit-tested)
//!   windows/     one file per window (main: the website; widget: the desktop widget)
//!   widget/      Phase 2 data side: token in Credential Manager, calls to the read-only Edge Function
//!   tray.rs      tray icon and menu
//!   updater.rs   signed updates

mod config;
mod nav;
mod receipt;
mod tray;
mod updater;
mod widget;
mod windows;

use tauri::WindowEvent;
use tauri_plugin_autostart::MacosLauncher;

use crate::config::{HIDDEN_ARG, MAIN_WINDOW, WIDGET_WINDOW};

pub fn run() {
    let started_hidden = std::env::args().any(|a| a == HIDDEN_ARG);

    tauri::Builder::default()
        // Must be the first plugin: a second start only brings the running window to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| windows::show_main(app)))
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, Some(vec![HIDDEN_ARG])))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .manage(updater::Pending::default())
        .manage(widget::Cache::default())
        // The only native commands in the app. Which window may call them is decided by the files in capabilities/.
        .invoke_handler(tauri::generate_handler![
            widget::widget_refresh,
            widget::widget_pair,
            widget::widget_unpair,
            receipt::receipt_printer_ready,
            receipt::print_receipt
        ])
        // The close button (or Alt+F4) hides a window to the tray; "Quit" in the tray menu really exits.
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == MAIN_WINDOW || window.label() == WIDGET_WINDOW {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        })
        .setup(move |app| {
            let handle = app.handle();
            windows::main_window::create(handle, !started_hidden)?;
            windows::widget_window::create(handle, widget::prefs::is_shown(handle))?;
            tray::build(handle)?;
            updater::spawn_background_checks(handle.clone());
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running Dua for Windows");
}
