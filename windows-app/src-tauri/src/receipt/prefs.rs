//! Which printer Dua prints receipts to. Remembered as the printer's name in a small file in the app's config folder.
//! Chosen only from the tray menu, never by the website: the web page can ask to print, but cannot pick where the paper comes out.

use std::fs;
use std::path::PathBuf;

use tauri::{AppHandle, Manager};

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("receipt-printer.txt"))
}

/// The chosen printer, or `None` ("ask each time": the website uses the normal print box).
pub fn chosen(app: &AppHandle) -> Option<String> {
    let text = fs::read_to_string(file(app)?).ok()?;
    let name = text.trim();
    (!name.is_empty()).then(|| name.to_owned())
}

pub fn set(app: &AppHandle, printer: Option<&str>) {
    let Some(path) = file(app) else { return };
    match printer {
        Some(name) => {
            if let Some(dir) = path.parent() {
                let _ = fs::create_dir_all(dir);
            }
            let _ = fs::write(path, name.as_bytes());
        }
        None => {
            let _ = fs::remove_file(path);
        }
    }
}
