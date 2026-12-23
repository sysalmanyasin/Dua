//! Phase 3: receipt printing. The live website (Emergency billing) draws the receipt as a picture and hands it to the two commands below;
//! Rust turns it into ESC/POS bytes and writes them to the printer chosen in the tray menu. If no printer is chosen, `receipt_printer_ready`
//! says so and the website falls back to the normal browser print box, so nothing breaks.
//!
//! Only the main window may call these, and only while it shows the Dua site (`capabilities/receipt.json`, scoped to the site's address).
//! The website never names a printer: that choice lives in the tray menu.

pub mod escpos;
pub mod prefs;
pub mod spooler;

use base64::{engine::general_purpose::STANDARD, Engine};
use tauri::{AppHandle, WebviewWindow};

use crate::config::MAIN_WINDOW;

fn only_main(window: &WebviewWindow) -> Result<(), String> {
    // The capability file already limits these commands to the main window on the Dua address; this is the second lock.
    (window.label() == MAIN_WINDOW).then_some(()).ok_or_else(|| "not allowed".to_owned())
}

/// Is a receipt printer chosen? (`false`: use the browser print box.)
#[tauri::command]
pub async fn receipt_printer_ready(window: WebviewWindow, app: AppHandle) -> Result<bool, String> {
    only_main(&window)?;
    Ok(prefs::chosen(&app).is_some())
}

/// Print one receipt. `data` is the picture, 1 bit per dot, base64; `width` is in dots (a multiple of 8).
#[tauri::command]
pub async fn print_receipt(window: WebviewWindow, app: AppHandle, width: u32, height: u32, data: String, drawer: bool) -> Result<(), String> {
    only_main(&window)?;
    let printer = prefs::chosen(&app).ok_or_else(|| "no receipt printer is chosen".to_owned())?;
    let picture = STANDARD.decode(data.trim()).map_err(|_| "the receipt picture is not valid".to_owned())?;
    let bytes = escpos::job(width, height, &picture, true, drawer).map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || spooler::write_raw(&printer, &bytes)).await.map_err(|_| "printing stopped unexpectedly".to_owned())?
}
