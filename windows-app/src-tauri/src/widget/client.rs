//! Talks to the read-only Edge Function `widget-summary`. The PC holds only its own revocable token, never a key.

use std::time::Duration;

use serde::Deserialize;
use serde_json::json;

use super::store::Pairing;
use super::view::Summary;
use crate::config::WIDGET_ENDPOINT;

/// How a call ended, in the three ways the widget cares about.
pub enum Outcome<T> {
    Ok(T),
    /// HTTP 401: wrong or used code, revoked PC, or the person lost the right. Same answer for all, by design.
    Rejected,
    /// Network down, server error, unreadable answer.
    Failed,
}

#[derive(Deserialize)]
struct Paired {
    device_id: String,
    token: String,
    label: String,
}

fn http() -> Option<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .user_agent(concat!("DuaWindowsWidget/", env!("CARGO_PKG_VERSION")))
        .build()
        .ok()
}

async fn post<T: for<'de> Deserialize<'de>>(body: serde_json::Value) -> Outcome<T> {
    let Some(client) = http() else { return Outcome::Failed };
    let Ok(response) = client.post(WIDGET_ENDPOINT).json(&body).send().await else { return Outcome::Failed };
    match response.status().as_u16() {
        200 => response.json::<T>().await.map_or(Outcome::Failed, Outcome::Ok),
        401 => Outcome::Rejected,
        _ => Outcome::Failed,
    }
}

/// Trade a one-time code (already cleaned: 12 hex characters) for this PC's token.
pub async fn pair(code: &str) -> Outcome<Pairing> {
    match post::<Paired>(json!({ "action": "pair", "code": code })).await {
        Outcome::Ok(p) => Outcome::Ok(Pairing { device_id: p.device_id, token: p.token, label: p.label }),
        Outcome::Rejected => Outcome::Rejected,
        Outcome::Failed => Outcome::Failed,
    }
}

pub async fn summary(pairing: &Pairing) -> Outcome<Summary> {
    post(json!({ "action": "summary", "device_id": pairing.device_id, "token": pairing.token })).await
}
