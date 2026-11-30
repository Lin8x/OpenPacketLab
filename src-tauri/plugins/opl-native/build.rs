const COMMANDS: &[&str] = &["install_source", "signing_cert", "install_apk", "schedule_background"];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
}
