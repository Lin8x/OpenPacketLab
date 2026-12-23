//! OpenPacketLab's native code for Android and iOS, called from Rust (see `update.rs`) and JS.
//!
//! - `install_source`: who installed the app (F-Droid, Obtainium, Play, a file; App Store,
//!   TestFlight or sideloaded on iOS), so updates go the right way.
//! - `signing_cert`: SHA-256 of the APK signing certificate, to check this copy is official.
//! - `install_apk`: hands a verified APK to the Android system installer.
//! - `schedule_background`: WorkManager (Android) and BGTaskScheduler (iOS) wake-ups for
//!   scheduled backups, sync and update checks.
//! - `set_app_icon`: switches the home screen icon (launcher aliases on Android, alternate icons
//!   on iOS).
use serde::{de::DeserializeOwned, Serialize};
use tauri::{plugin::TauriPlugin, Manager, Runtime};

#[cfg(mobile)]
use tauri::plugin::PluginHandle;

#[cfg(target_os = "ios")]
tauri::ios_plugin_binding!(init_plugin_opl_native);

pub struct Native<R: Runtime> {
    #[cfg(mobile)]
    handle: PluginHandle<R>,
    #[cfg(not(mobile))]
    _p: std::marker::PhantomData<fn() -> R>,
}

impl<R: Runtime> Native<R> {
    #[allow(unused_variables)]
    fn call<T: DeserializeOwned, A: Serialize>(&self, cmd: &str, args: A) -> Result<T, String> {
        #[cfg(mobile)]
        return self.handle.run_mobile_plugin(cmd, args).map_err(|e| e.to_string());
        #[cfg(not(mobile))]
        Err("Only available on Android and iOS".into())
    }

    /// Android: the installer's package name ("" for a file install). iOS: appstore, testflight
    /// or sideload.
    pub fn install_source(&self) -> Result<String, String> {
        self.call::<serde_json::Value, _>("installSource", ())
            .map(|v| v["source"].as_str().unwrap_or("").to_string())
    }

    /// SHA-256 of the signing certificate, upper-case hex with colons (Android).
    pub fn signing_cert(&self) -> Result<String, String> {
        self.call::<serde_json::Value, _>("signingCert", ())
            .map(|v| v["sha256"].as_str().unwrap_or("").to_string())
    }

    /// Opens the system installer for an APK in the app's cache folder. Returns "started", or
    /// "permission-needed" after opening the "install unknown apps" setting.
    pub fn install_apk(&self, path: &str) -> Result<String, String> {
        self.call::<serde_json::Value, _>("installApk", serde_json::json!({ "path": path }))
            .map(|v| v["status"].as_str().unwrap_or("").to_string())
    }
}

pub trait NativeExt<R: Runtime> {
    fn native(&self) -> &Native<R>;
}

impl<R: Runtime, T: Manager<R>> NativeExt<R> for T {
    fn native(&self) -> &Native<R> {
        self.state::<Native<R>>().inner()
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    tauri::plugin::Builder::new("opl-native")
        .setup(|app, _api| {
            #[cfg(target_os = "android")]
            let handle = _api.register_android_plugin("io.github.lin8x.openpacketlab.oplnative", "NativePlugin")?;
            #[cfg(target_os = "ios")]
            let handle = _api.register_ios_plugin(init_plugin_opl_native)?;
            #[cfg(mobile)]
            app.manage(Native { handle });
            #[cfg(not(mobile))]
            app.manage(Native::<R> { _p: std::marker::PhantomData });
            Ok(())
        })
        .build()
}
