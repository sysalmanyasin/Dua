//! Signed auto-update from GitHub Releases (`latest.json`, see `tauri.conf.json` > `plugins.updater`).
//!
//! The updater plugin refuses any update whose signature does not match `pubkey` in `tauri.conf.json`.
//! Flow: check quietly -> download in the background -> tray entry says "Restart to install vX" -> the person chooses the moment
//! (nobody is interrupted in the middle of billing). Installing closes the app; the installer reopens it.

use std::sync::Mutex;
use std::time::Duration;

use tauri::{AppHandle, Manager};
use tauri_plugin_updater::{Update, UpdaterExt};

use crate::config::{FIRST_UPDATE_CHECK_SECS, UPDATE_CHECK_EVERY_SECS};
use crate::tray;

struct Ready {
    update: Update,
    bytes: Vec<u8>,
}

/// A downloaded update waiting for the person to restart.
#[derive(Default)]
pub struct Pending(Mutex<Option<Ready>>);

/// Check now and then every few hours, for as long as the app runs.
pub fn spawn_background_checks(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        tokio::time::sleep(Duration::from_secs(FIRST_UPDATE_CHECK_SECS)).await;
        loop {
            check(&app, false).await;
            tokio::time::sleep(Duration::from_secs(UPDATE_CHECK_EVERY_SECS)).await;
        }
    });
}

/// Tray entry "Check for updates" / "Restart to install": install when one is ready, otherwise check.
pub fn on_update_clicked(app: &AppHandle) {
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        if !install_if_ready(&app) {
            check(&app, true).await;
        }
    });
}

/// If a downloaded update is waiting, install it (the app exits) and return true.
fn install_if_ready(app: &AppHandle) -> bool {
    let ready = app.state::<Pending>().0.lock().ok().and_then(|mut p| p.take());
    let Some(Ready { update, bytes }) = ready else {
        return false;
    };
    if let Err(e) = update.install(bytes) {
        eprintln!("update install failed: {e}");
        tray::set_update_label(app, "Update failed: check again", true);
    }
    true
}

async fn check(app: &AppHandle, manual: bool) {
    // Already downloaded: nothing to do until the person restarts.
    if app.state::<Pending>().0.lock().map(|p| p.is_some()).unwrap_or(false) {
        return;
    }
    if manual {
        tray::set_update_label(app, "Checking for updates…", false);
    }
    match fetch(app).await {
        Ok(Some(version)) => tray::set_update_label(app, &format!("Restart to install v{version}"), true),
        Ok(None) => tray::set_update_label(app, "Up to date: check again", true),
        Err(e) => {
            // Offline, GitHub down, or a signature that does not match: keep running, say so quietly.
            eprintln!("update check failed: {e}");
            tray::set_update_label(app, "Update check failed: try again", true);
        }
    }
}

/// Returns the new version once it is downloaded and verified, `None` when already current.
async fn fetch(app: &AppHandle) -> Result<Option<String>, String> {
    let updater = app.updater().map_err(|e| e.to_string())?;
    let Some(update) = updater.check().await.map_err(|e| e.to_string())? else {
        return Ok(None);
    };
    let version = update.version.clone();
    tray::set_update_label(app, &format!("Downloading v{version}…"), false);
    let bytes = update.download(|_chunk, _total| {}, || {}).await.map_err(|e| e.to_string())?;
    *app.state::<Pending>().0.lock().map_err(|e| e.to_string())? = Some(Ready { update, bytes });
    Ok(Some(version))
}
