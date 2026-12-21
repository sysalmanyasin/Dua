fn main() {
    // The only native commands any window may be given. Each one becomes a permission named allow-<command> (see capabilities/widget.json).
    tauri_build::try_build(
        tauri_build::Attributes::new()
            .app_manifest(tauri_build::AppManifest::new().commands(&["widget_refresh", "widget_pair", "widget_unpair"])),
    )
    .expect("failed to run tauri-build");
}
