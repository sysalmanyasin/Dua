//! The widget token lives in the Windows Credential Manager, under the signed-in Windows user. It is read here in Rust and is never
//! handed to a web page: the widget page only ever sees figures and the PC's name.

use serde::{Deserialize, Serialize};

use crate::config::WIDGET_CREDENTIAL_SERVICE;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Pairing {
    pub device_id: String,
    pub token: String,
    pub label: String,
}

fn entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(WIDGET_CREDENTIAL_SERVICE, "widget").map_err(|e| e.to_string())
}

pub fn load() -> Option<Pairing> {
    let text = entry().ok()?.get_password().ok()?;
    serde_json::from_str(&text).ok()
}

pub fn save(pairing: &Pairing) -> Result<(), String> {
    let text = serde_json::to_string(pairing).map_err(|e| e.to_string())?;
    entry()?.set_password(&text).map_err(|e| e.to_string())
}

pub fn clear() {
    if let Ok(e) = entry() {
        let _ = e.delete_credential(); // "no entry" is fine: nothing to remove
    }
}
