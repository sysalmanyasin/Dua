//! The few fixed facts of the shell. Everything else the app shows comes from the live website.

/// The live site. Must equal `https://` + the `CNAME` file at the repository root (checked by `scripts/check-shell.mjs`).
pub const SITE_URL: &str = "https://dua.duapharma.com/";

/// The only host the main window may navigate to. Every other address opens in the default browser.
pub const SITE_HOST: &str = "dua.duapharma.com";

/// Label of the main window. A capability file lists windows by this label.
pub const MAIN_WINDOW: &str = "main";

/// Argument added to the "start with Windows" entry so a login start goes straight to the tray, with no window.
pub const HIDDEN_ARG: &str = "--hidden";

/// How long after start-up the first update check waits, and how often it repeats.
pub const FIRST_UPDATE_CHECK_SECS: u64 = 20;
pub const UPDATE_CHECK_EVERY_SECS: u64 = 6 * 60 * 60;

/// Phase 2: the desktop widget (a small window pinned to the desktop, behind other windows).
pub const WIDGET_WINDOW: &str = "widget";

/// The read-only Edge Function behind the widget (migration 1701). Must equal the project URL in `js/core/config.js` + `/functions/v1/widget-summary`
/// (checked by `scripts/check-shell.mjs`). It is public by design: the PC authenticates with its own revocable token, never a key.
pub const WIDGET_ENDPOINT: &str = "https://sdsynzsflubdxnelgthh.supabase.co/functions/v1/widget-summary";

/// Windows Credential Manager entry that holds the widget token (never given to any web page).
pub const WIDGET_CREDENTIAL_SERVICE: &str = "Dua for Windows widget";
