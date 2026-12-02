fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&["vc_update_check", "vc_update_install"]),
    ))
    .expect("tauri build");
}
