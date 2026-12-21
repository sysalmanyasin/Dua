//! Whether the desktop widget is shown. Remembered as an empty marker file in the app's config folder (no plugin, no extra permission).

use std::fs;
use std::path::PathBuf;

use tauri::{AppHandle, Manager};

fn marker(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join("widget-shown"))
}

pub fn is_shown(app: &AppHandle) -> bool {
    marker(app).is_some_and(|p| p.exists())
}

pub fn set_shown(app: &AppHandle, shown: bool) {
    let Some(path) = marker(app) else { return };
    if shown {
        if let Some(dir) = path.parent() {
            let _ = fs::create_dir_all(dir);
        }
        let _ = fs::write(path, b"1");
    } else {
        let _ = fs::remove_file(path);
    }
}
