//! The tray icon and its menu: Open, version, update, Start with Windows, Show desktop widget, Receipt printer, Quit.

use tauri::{
    menu::{CheckMenuItem, Menu, MenuEvent, MenuItem, PredefinedMenuItem, Submenu},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    AppHandle, Manager, Wry,
};
use tauri_plugin_autostart::ManagerExt;

use crate::{receipt, updater, widget, windows};

const ID_OPEN: &str = "open";
const ID_UPDATE: &str = "update";
const ID_AUTOSTART: &str = "autostart";
const ID_WIDGET: &str = "widget";
const ID_QUIT: &str = "quit";
const ID_PRINTER_PREFIX: &str = "printer:";
const ID_PRINTER_NONE: &str = "printer-none";
const ID_PRINTER_REFRESH: &str = "printer-refresh";

/// The entries whose text or tick changes while the app runs.
pub struct TrayItems {
    update: MenuItem<Wry>,
    autostart: CheckMenuItem<Wry>,
    widget: CheckMenuItem<Wry>,
    printers: Submenu<Wry>,
}

pub fn build(app: &AppHandle) -> tauri::Result<()> {
    let version = app.package_info().version.to_string();
    let launch_enabled = app.autolaunch().is_enabled().unwrap_or(false);

    let open = MenuItem::with_id(app, ID_OPEN, "Open Dua", true, None::<&str>)?;
    let about = MenuItem::with_id(app, "version", format!("Dua for Windows v{version}"), false, None::<&str>)?;
    let update = MenuItem::with_id(app, ID_UPDATE, "Check for updates", true, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, ID_AUTOSTART, "Start with Windows", true, launch_enabled, None::<&str>)?;
    let widget = CheckMenuItem::with_id(app, ID_WIDGET, "Show desktop widget", true, widget::prefs::is_shown(app), None::<&str>)?;
    let printers = Submenu::with_id(app, "printers", "Receipt printer", true)?;
    fill_printers(app, &printers)?;
    let quit = MenuItem::with_id(app, ID_QUIT, "Quit", true, None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[&open, &PredefinedMenuItem::separator(app)?, &about, &update, &autostart, &widget, &printers, &PredefinedMenuItem::separator(app)?, &quit],
    )?;

    app.manage(TrayItems { update, autostart, widget, printers });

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
        ID_PRINTER_NONE => choose_printer(app, None),
        ID_PRINTER_REFRESH => refresh_printers(app),
        other => {
            if let Some(name) = other.strip_prefix(ID_PRINTER_PREFIX) {
                choose_printer(app, Some(name));
            }
        }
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

/// The "Receipt printer" list: every printer Windows knows, the one in use ticked, "Ask each time" (the normal print box) first.
fn fill_printers(app: &AppHandle, submenu: &Submenu<Wry>) -> tauri::Result<()> {
    let chosen = receipt::prefs::chosen(app);
    let none = CheckMenuItem::with_id(app, ID_PRINTER_NONE, "Ask each time (print box)", true, chosen.is_none(), None::<&str>)?;
    submenu.append(&none)?;
    let names = receipt::spooler::list();
    if !names.is_empty() {
        submenu.append(&PredefinedMenuItem::separator(app)?)?;
    }
    for name in names {
        let ticked = chosen.as_deref() == Some(name.as_str());
        submenu.append(&CheckMenuItem::with_id(app, format!("{ID_PRINTER_PREFIX}{name}"), &name, true, ticked, None::<&str>)?)?;
    }
    submenu.append(&PredefinedMenuItem::separator(app)?)?;
    submenu.append(&MenuItem::with_id(app, ID_PRINTER_REFRESH, "Refresh list", true, None::<&str>)?)?;
    Ok(())
}

fn choose_printer(app: &AppHandle, printer: Option<&str>) {
    receipt::prefs::set(app, printer);
    refresh_printers(app);
}

/// Rebuild the list so the ticks (and any newly plugged-in printer) are what is true now.
fn refresh_printers(app: &AppHandle) {
    let Some(items) = app.try_state::<TrayItems>() else { return };
    if let Ok(old) = items.printers.items() {
        for item in old {
            let _ = items.printers.remove(&item);
        }
    }
    if let Err(e) = fill_printers(app, &items.printers) {
        eprintln!("could not list the printers: {e}");
    }
}
