//! The desktop widget: a small borderless window pinned to the desktop, behind other windows, with no taskbar button.
//! It shows a local page (`www/widget.html`), never a website. It starts in the top-right corner of the main screen.

use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindowBuilder};

use crate::config::WIDGET_WINDOW;

const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 472.0;
const MARGIN: f64 = 24.0;

/// Top-right corner of the usable area of the main screen (above the taskbar), in the logical units the window builder expects.
fn corner(app: &AppHandle) -> (f64, f64) {
    match app.primary_monitor() {
        Ok(Some(monitor)) => {
            let area = monitor.work_area();
            let scale = monitor.scale_factor();
            let right = (f64::from(area.position.x) + f64::from(area.size.width)) / scale;
            let top = f64::from(area.position.y) / scale;
            ((right - WIDTH - MARGIN).max(0.0), top + MARGIN)
        }
        _ => (MARGIN, MARGIN),
    }
}

/// Create the widget window (hidden or shown). Called once at start-up.
pub fn create(app: &AppHandle, visible: bool) -> tauri::Result<()> {
    let (x, y) = corner(app);
    WebviewWindowBuilder::new(app, WIDGET_WINDOW, WebviewUrl::App("widget.html".into()))
        .title("Dua widget")
        .inner_size(WIDTH, HEIGHT)
        .position(x, y)
        .decorations(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_bottom(true)
        .skip_taskbar(true)
        .visible(visible)
        .build()?;
    Ok(())
}

/// Show or hide the widget (tray tick "Show desktop widget"). It stays behind other windows when shown.
pub fn set_visible(app: &AppHandle, visible: bool) {
    if let Some(w) = app.get_webview_window(WIDGET_WINDOW) {
        let _ = if visible { w.show() } else { w.hide() };
    }
}
