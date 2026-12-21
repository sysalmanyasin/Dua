//! Phase 2: the data side of the desktop widget (closing summary, lifetime sales, month target).
//!
//! Flow: the widget page (a local page shipped inside the app, `www/widget.html`) calls the three commands below. The commands run
//! here in Rust, hold the token in the Windows Credential Manager and talk to the read-only Edge Function. The widget page never sees
//! the token. Only the widget window is allowed to call them (`capabilities/widget.json`); the website in the main window is not.

mod client;
pub mod prefs;
mod store;
pub mod view;

use std::sync::Mutex;

use tauri::{AppHandle, WebviewWindow};

use crate::config::WIDGET_WINDOW;
use client::Outcome;
use view::{clean_code, Summary, View};

/// The last good answer, shown (marked as old) while the server cannot be reached.
#[derive(Default)]
pub struct Cache(Mutex<Option<Summary>>);

fn only_widget(window: &WebviewWindow) -> Result<(), String> {
    // The permission file already limits these commands to the widget window; this is the second lock.
    (window.label() == WIDGET_WINDOW).then_some(()).ok_or_else(|| "not allowed".to_owned())
}

fn remember(app: &AppHandle, summary: Option<Summary>) {
    use tauri::Manager;
    if let Ok(mut cache) = app.state::<Cache>().0.lock() {
        *cache = summary;
    }
}

fn last_good(app: &AppHandle) -> Option<Summary> {
    use tauri::Manager;
    app.state::<Cache>().0.lock().ok().and_then(|c| c.clone())
}

async fn refresh(app: &AppHandle) -> View {
    let Some(pairing) = store::load() else { return View::unpaired(None) };
    match client::summary(&pairing).await {
        Outcome::Ok(summary) => {
            remember(app, Some(summary.clone()));
            View::fresh(&pairing.label, summary)
        }
        Outcome::Rejected => {
            // Switched off by the owner, or the person lost the right: forget the token and ask for a new code.
            store::clear();
            remember(app, None);
            View::unpaired(Some("This PC was switched off or lost access. Ask the owner for a new pairing code."))
        }
        Outcome::Failed => View::offline(&pairing.label, last_good(app)),
    }
}

#[tauri::command]
pub async fn widget_refresh(app: AppHandle, window: WebviewWindow) -> Result<View, String> {
    only_widget(&window)?;
    Ok(refresh(&app).await)
}

#[tauri::command]
pub async fn widget_pair(app: AppHandle, window: WebviewWindow, code: String) -> Result<View, String> {
    only_widget(&window)?;
    let Some(code) = clean_code(&code) else {
        return Ok(View::unpaired(Some("That code does not look right. It has 12 letters and numbers, like AB12-CD34-EF56.")));
    };
    match client::pair(&code).await {
        Outcome::Ok(pairing) => {
            if store::save(&pairing).is_err() {
                return Ok(View::unpaired(Some("This PC could not keep the pairing. Please try again.")));
            }
            Ok(refresh(&app).await)
        }
        Outcome::Rejected => Ok(View::unpaired(Some("That code is wrong, already used or out of time. Ask the owner for a new one."))),
        Outcome::Failed => Ok(View::unpaired(Some("Cannot reach the server. Check the internet and try again."))),
    }
}

#[tauri::command]
pub fn widget_unpair(app: AppHandle, window: WebviewWindow) -> Result<View, String> {
    only_widget(&window)?;
    store::clear();
    remember(&app, None);
    Ok(View::unpaired(None))
}
