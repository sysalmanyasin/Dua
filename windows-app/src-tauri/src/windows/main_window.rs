//! The main window: the live website, locked to our own host.

use tauri::{webview::NewWindowResponse, AppHandle, WebviewUrl, WebviewWindowBuilder};
use tauri_plugin_opener::OpenerExt;

use crate::config::{MAIN_WINDOW, SITE_HOST, SITE_URL};
use crate::nav::{decide, Decision};

/// Open `url` in the default browser. Only called for addresses that `nav::decide` allowed to leave the app.
fn open_in_browser(app: &AppHandle, url: &url::Url) {
    if let Err(e) = app.opener().open_url(url.as_str(), None::<&str>) {
        eprintln!("could not open {} in the browser: {e}", url.scheme());
    }
}

/// Create the main window. `visible` is false when Windows started the app at login (`--hidden`): it then lives in the tray.
pub fn create(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let site: url::Url = SITE_URL.parse().expect("SITE_URL is a valid address");

    let nav_app = app.clone();
    let popup_app = app.clone();

    WebviewWindowBuilder::new(app, MAIN_WINDOW, WebviewUrl::External(site))
        .title("Dua")
        .inner_size(1280.0, 800.0)
        .min_inner_size(900.0, 600.0)
        .visible(visible)
        // Links that would leave the site (and window.open / target=_blank) go to the default browser, never into the app.
        .on_navigation(move |url| match decide(url, SITE_HOST) {
            Decision::Allow => true,
            Decision::OpenExternally => {
                open_in_browser(&nav_app, url);
                false
            }
            Decision::Block => false,
        })
        .on_new_window(move |url, _features| {
            if decide(&url, SITE_HOST) == Decision::OpenExternally {
                open_in_browser(&popup_app, &url);
            }
            NewWindowResponse::Deny
        })
        .build()?;

    Ok(())
}

