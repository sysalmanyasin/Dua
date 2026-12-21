//! The tray icon and its menu: Open, version, update, Start with Windows, Show desktop widget, Quit.

use tauri::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};
use tauri_plugin_autostart::ManagerExt;

use crate::{updater, widget, windows};

const ID_OPEN: &str = "open";
const ID_UPDATE: &str = "update";
const ID_AUTOSTART: &str = "autostart";
const ID_WIDGET: &str = "widget";
const ID_QUIT: &str = "quit";

/// The entries whose text or tick changes while the app runs.
pub struct TrayItems {
    update: MenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    widget: CheckMenuItem<Wry>,
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let version = app.package_info().version.to_string();
    let launch_enabled = app.autolaunch().is_enabled().unwrap_or(false);

    let open = MenuItem::with_id(app, ID_OPEN, "Open Dua", true, None::<&str>)?;
    let about = MenuItem::with_id(app, "version", format!("Dua for Windows v{version}"), false, None::<&str>)?;
    let update = MenuItem::with_id(app, ID_UPDATE, "Check for updates", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, ID_AUTOSTART, "Start with Windows", true, launch_enabled, None::<&str>)?;
    let widget = CheckMenuItem::with_id(app, ID_WIDGET, "Show desktop widget", true, widget::prefs::is_shown(app), None::<&str>)?;
    let quit = MenuItem::with_id(app, ID_QUIT, "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&open, &PredefinedMenuItem::separator(app)?, &about, &update, &autostart, &widget, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    app.manage(TrayItems { update, autostart, widget });

    let mut tray = TrayIconBuilder::with_id("main")
        .tooltip(format!("Dua v{version}"))
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(on_menu_event)
        .on_tray_icon_event(|tray, event| {
            // A plain left click opens the window; the right click shows the menu.
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                windows::show_main(tray.app_handle());
            }
        });
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

fn on_menu_event(app: &AppHandle, event: MenuEvent) {
    match event.id().as_ref() {
        ID_OPEN => windows::show_main(app),
        ID_UPDATE => updater::on_update_clicked(app),
        ID_AUTOSTART => toggle_autostart(app),
        ID_WIDGET => toggle_widget(app),
        ID_QUIT => app.exit(0),
        _ => {}
    }
}

fn toggle_autostart(app: &AppHandle) {
    let launch = app.autolaunch();
    let result = if launch.is_enabled().unwrap_or(false) { launch.disable() } else { launch.enable() };
    if let Err(e) = result {
        eprintln!("could not change start with Windows: {e}");
    }
    // Show what Windows really has now, not what the click assumed.
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.autostart.set_checked(launch.is_enabled().unwrap_or(false));
    }
}

fn toggle_widget(app: &AppHandle) {
    // The tick shows what is true now: the widget is shown exactly when the marker says so.
    let show = !widget::prefs::is_shown(app);
    widget::prefs::set_shown(app, show);
    windows::widget_window::set_visible(app, show);
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.widget.set_checked(show);
    }
}

/// Change the update entry's text (and whether it can be clicked).
pub fn set_update_label(app: &AppHandle, text: &str, enabled: bool) {
    if let Some(items) = app.try_state::<TrayItems>() {
        let _ = items.update.set_text(text);
        let _ = items.update.set_enabled(enabled);
    }
}
