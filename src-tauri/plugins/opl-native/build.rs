const COMMANDS: &[&str] = &[
    "install_source",
    "signing_cert",
    "install_apk",
    "schedule_background",
    "set_app_icon",
    // addPluginListener (background wake-ups) goes through these.
    "register_listener",
    "remove_listener",
];

fn main() {
    tauri_plugin::Builder::new(COMMANDS)
        .android_path("android")
        .ios_path("ios")
        .build();
}
