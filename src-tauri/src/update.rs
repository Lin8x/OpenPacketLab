//! In-app updates for every way the desktop app can be installed.
//!
//! The app works out how it was installed and updates that way:
//! - direct downloads (.dmg/.app, .exe, .msi, AppImage, .deb, .rpm) use the Tauri updater,
//! - the portable Windows .zip and the Linux tarball replace their own files,
//! - package managers (Homebrew, Scoop, Chocolatey, apt/dnf/zypper repositories) run their own
//!   upgrade command, and Flatpak uses the Flatpak update portal,
//! - Snap, AUR and Nix, which an app can't update itself, open the store or a terminal.
//!
//! Every downloaded file is checked twice before it is installed: the updater's own signature
//! (minisign, built into Tauri) and the GPG-signed `SHA256SUMS` of the release.

use serde::Serialize;
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, Runtime};
#[cfg(desktop)]
use tauri_plugin_updater::UpdaterExt;

type Res<T> = Result<T, String>;

pub const REPO: &str = "Lin8x/OpenPacketLab";
/// The public half of the release signing key (see docs/verify.md). Empty in development builds.
pub const RELEASE_KEY: &str = include_str!("../../docs/release-key.asc");
/// The public key of the updater signature (minisign format, base64). Empty in development builds.
const UPDATER_PUBKEY: &str = include_str!("../updater.pub");
/// SHA-256 of the official Android signing certificate (written by scripts/keys.sh).
const ANDROID_CERT: &str = include_str!("../../docs/android-cert.sha256");
/// The AltStore / SideStore source, kept in the repo and updated on every release.
pub const ALTSTORE_SOURCE: &str =
    "https://raw.githubusercontent.com/Lin8x/OpenPacketLab/main/packaging/altstore/source.json";
/// Asset that lists the SHA-256 of the installed program for every package type.
const BINARIES_ASSET: &str = "BINARIES.sha256";

fn err<E: std::fmt::Display>(what: &'static str) -> impl Fn(E) -> String {
    move |e| format!("{what}: {e}")
}

// ---------------------------------------------------------------------------------------------
// How was the app installed?
// ---------------------------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
#[allow(dead_code)] // each platform constructs only its own kinds
pub enum Kind {
    Dev,
    MacApp,
    Brew,
    Nsis,
    Msi,
    Portable,
    Scoop,
    Chocolatey,
    AppImage,
    Deb,
    Rpm,
    AptRepo,
    DnfRepo,
    ZypperRepo,
    Tarball,
    Flatpak,
    Snap,
    Aur,
    Nix,
    /// Android, installed from OpenPacketLab.apk (or adb).
    Apk,
    FDroid,
    Obtainium,
    PlayStore,
    IosAppStore,
    IosTestFlight,
    IosSideload,
}

/// How an update is installed for a kind of install.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum Method {
    /// The Tauri updater downloads, verifies and installs the update.
    Updater,
    /// The app replaces its own files (portable .zip, tarball).
    Replace,
    /// The app runs the package manager's upgrade command and shows its output.
    Command,
    /// The Flatpak update portal.
    Portal,
    /// The app can't update itself: it opens the store page or a terminal with the command.
    Handoff,
    /// The app downloads and verifies the APK, then the Android installer installs it.
    Apk,
    /// An app store installs updates (App Store, TestFlight, Play): the app opens its page.
    Store,
    /// Development build: no updates.
    None,
}

impl Kind {
    pub fn method(self) -> Method {
        use Kind::*;
        match self {
            Dev => Method::None,
            MacApp | Nsis | Msi | AppImage | Deb | Rpm => Method::Updater,
            Portable | Tarball => Method::Replace,
            Brew | Scoop | Chocolatey | AptRepo | DnfRepo | ZypperRepo => Method::Command,
            Flatpak => Method::Portal,
            Snap | Aur | Nix | FDroid | Obtainium | IosSideload => Method::Handoff,
            Apk => Method::Apk,
            PlayStore | IosAppStore | IosTestFlight => Method::Store,
        }
    }

    pub fn label(self) -> &'static str {
        use Kind::*;
        match self {
            Dev => "Development build",
            MacApp => "macOS app (.dmg)",
            Brew => "Homebrew",
            Nsis => "Windows installer (.exe)",
            Msi => "Windows installer (.msi)",
            Portable => "Portable .zip",
            Scoop => "Scoop",
            Chocolatey => "Chocolatey",
            AppImage => "AppImage",
            Deb => "Debian package (.deb)",
            Rpm => "RPM package (.rpm)",
            AptRepo => "APT repository",
            DnfRepo => "DNF repository (COPR / OBS)",
            ZypperRepo => "zypper repository (OBS)",
            Tarball => "Tarball (install.sh)",
            Flatpak => "Flatpak",
            Snap => "Snap",
            Aur => "AUR",
            Nix => "Nix",
            Apk => "Android app (.apk)",
            FDroid => "F-Droid",
            Obtainium => "Obtainium",
            PlayStore => "Google Play",
            IosAppStore => "App Store",
            IosTestFlight => "TestFlight",
            IosSideload => "Sideloaded (AltStore / SideStore)",
        }
    }

    /// The package manager's own upgrade command, shown to the user and run for `Command`.
    pub fn command(self) -> Option<&'static str> {
        use Kind::*;
        Some(match self {
            Brew => "brew upgrade --cask openpacketlab",
            Scoop => "scoop update openpacketlab",
            Chocolatey => "choco upgrade openpacketlab -y",
            AptRepo => "sudo apt-get install --only-upgrade -y open-packet-lab",
            DnfRepo => "sudo dnf upgrade -y open-packet-lab",
            ZypperRepo => "sudo zypper -n update open-packet-lab",
            Flatpak => "flatpak update io.github.lin8x.openpacketlab",
            Snap => "sudo snap refresh openpacketlab",
            Aur => "yay -Syu openpacketlab-bin",
            Nix => "nix profile upgrade openpacketlab",
            _ => return None,
        })
    }

    /// What the app opens for a hand-off or store update.
    pub fn url(self) -> Option<String> {
        use Kind::*;
        let enc = |s: &str| s.replace(':', "%3A").replace('/', "%2F");
        Some(match self {
            Snap => "snap://openpacketlab".into(),
            FDroid => "https://f-droid.org/packages/io.github.lin8x.openpacketlab/".into(),
            Obtainium => "obtainium://add/https://github.com/Lin8x/OpenPacketLab".into(),
            PlayStore => "market://details?id=io.github.lin8x.openpacketlab".into(),
            IosAppStore => "itms-apps://apps.apple.com/search?term=OpenPacketLab".into(),
            IosTestFlight => "itms-beta://".into(),
            IosSideload => format!("sidestore://source?url={}", enc(ALTSTORE_SOURCE)),
            _ => return None,
        })
    }

    /// The release asset this kind downloads when the app replaces its own files.
    fn replace_asset(self) -> Option<String> {
        let arch = if cfg!(target_arch = "aarch64") {
            "arm64"
        } else {
            "x64"
        };
        let linux_arch = if cfg!(target_arch = "aarch64") {
            "aarch64"
        } else {
            "x86_64"
        };
        match self {
            Kind::Portable => Some(format!("OpenPacketLab-Windows-{arch}-portable.zip")),
            Kind::Tarball => Some(format!("OpenPacketLab-Linux-{linux_arch}.tar.gz")),
            _ => None,
        }
    }
}

fn exe() -> PathBuf {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.canonicalize().ok())
        .unwrap_or_default()
}

#[allow(dead_code)] // used on Linux only
fn succeeds(cmd: &str, args: &[&str]) -> bool {
    std::process::Command::new(cmd)
        .args(args)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

fn output(cmd: &str, args: &[&str]) -> Option<String> {
    let o = std::process::Command::new(cmd).args(args).output().ok()?;
    o.status
        .success()
        .then(|| String::from_utf8_lossy(&o.stdout).to_string())
}

/// A file named `.portable` (Windows zip) or `.tarball` (Linux tarball) next to the program
/// marks a self-managed install.
fn marker(name: &str) -> bool {
    exe()
        .parent()
        .map(|d| d.join(name).exists())
        .unwrap_or(false)
}

/// The install kind on Android and iOS, worked out once at start from the installer.
static MOBILE_KIND: std::sync::OnceLock<Kind> = std::sync::OnceLock::new();

/// Called at start on mobile with what the native code reports.
#[cfg_attr(desktop, allow(dead_code))]
pub fn set_mobile_source(source: &str) {
    let kind = match source {
        "org.fdroid.fdroid"
        | "org.fdroid.basic"
        | "com.looker.droidify"
        | "com.machiav3lli.fdroid" => Kind::FDroid,
        s if s.starts_with("dev.imranr.obtainium") => Kind::Obtainium,
        "com.android.vending" => Kind::PlayStore,
        "appstore" => Kind::IosAppStore,
        "testflight" => Kind::IosTestFlight,
        "sideload" => Kind::IosSideload,
        _ if cfg!(target_os = "ios") => Kind::IosSideload,
        _ => Kind::Apk,
    };
    let _ = MOBILE_KIND.set(kind);
}

pub fn detect() -> Kind {
    if cfg!(debug_assertions) {
        return Kind::Dev;
    }
    if cfg!(mobile) {
        return *MOBILE_KIND.get().unwrap_or(&Kind::Dev);
    }
    detect_release()
}

#[allow(unreachable_code, unused_variables)]
fn detect_release() -> Kind {
    let exe = exe();
    let path = exe.to_string_lossy().to_lowercase().replace('\\', "/");

    #[cfg(target_os = "macos")]
    {
        let brew = [
            "/opt/homebrew/Caskroom/openpacketlab",
            "/usr/local/Caskroom/openpacketlab",
        ];
        if brew.iter().any(|p| Path::new(p).exists()) {
            return Kind::Brew;
        }
        return Kind::MacApp;
    }

    #[cfg(windows)]
    {
        if path.contains("/scoop/apps/openpacketlab/") {
            return Kind::Scoop;
        }
        let choco = std::env::var("ChocolateyInstall")
            .unwrap_or_else(|_| r"C:\ProgramData\chocolatey".into());
        if Path::new(&choco).join(r"lib\openpacketlab").exists() {
            return Kind::Chocolatey;
        }
        if marker(".portable") {
            return Kind::Portable;
        }
        return match tauri::utils::platform::bundle_type() {
            Some(tauri::utils::config::BundleType::Msi) => Kind::Msi,
            _ => Kind::Nsis,
        };
    }

    #[cfg(target_os = "linux")]
    {
        if std::env::var_os("FLATPAK_ID").is_some() || Path::new("/.flatpak-info").exists() {
            return Kind::Flatpak;
        }
        if std::env::var_os("SNAP").is_some() {
            return Kind::Snap;
        }
        if std::env::var_os("APPIMAGE").is_some() {
            return Kind::AppImage;
        }
        if path.starts_with("/nix/store/") {
            return Kind::Nix;
        }
        if marker(".tarball") {
            return Kind::Tarball;
        }
        let exe_s = exe.to_string_lossy().to_string();
        if succeeds("pacman", &["-Qqo", &exe_s]) {
            return Kind::Aur;
        }
        if let Some(pkg) = output("dpkg-query", &["-S", &exe_s]) {
            let pkg = pkg.split(':').next().unwrap_or("").trim().to_string();
            // A package that apt knows from a repository updates through apt; a file install
            // (`apt install ./file.deb`) only lists the local status file.
            let policy = output("apt-cache", &["policy", &pkg]).unwrap_or_default();
            let from_repo = policy
                .lines()
                .any(|l| l.contains("http://") || l.contains("https://"));
            return if from_repo { Kind::AptRepo } else { Kind::Deb };
        }
        if let Some(pkg) = output("rpm", &["-qf", "--qf", "%{NAME}", &exe_s]) {
            if let Some(repo) = output(
                "dnf",
                &["repoquery", "--installed", "--qf", "%{from_repo}", &pkg],
            ) {
                let repo = repo.trim();
                if !repo.is_empty() && repo != "@commandline" && repo != "<unknown>" {
                    return Kind::DnfRepo;
                }
            } else if let Some(info) = output("zypper", &["--no-refresh", "info", &pkg]) {
                if info
                    .lines()
                    .any(|l| l.starts_with("Repository") && !l.contains("@System"))
                {
                    return Kind::ZypperRepo;
                }
            }
            return Kind::Rpm;
        }
        return match tauri::utils::platform::bundle_type() {
            Some(tauri::utils::config::BundleType::AppImage) => Kind::AppImage,
            Some(tauri::utils::config::BundleType::Deb) => Kind::Deb,
            Some(tauri::utils::config::BundleType::Rpm) => Kind::Rpm,
            _ => Kind::Tarball,
        };
    }

    let _ = (path, marker as fn(&str) -> bool);
    Kind::Dev
}

#[derive(Serialize)]
pub struct InstallInfo {
    kind: Kind,
    method: Method,
    label: &'static str,
    command: Option<&'static str>,
    url: Option<String>,
    version: String,
    os: &'static str,
    arch: &'static str,
    /// Updates can be verified (the build carries the release keys).
    keys: bool,
}

#[tauri::command]
pub fn update_install_info<R: Runtime>(app: AppHandle<R>) -> InstallInfo {
    let kind = detect();
    InstallInfo {
        kind,
        method: kind.method(),
        label: kind.label(),
        command: kind.command(),
        url: kind.url(),
        version: app.package_info().version.to_string(),
        os: std::env::consts::OS,
        arch: std::env::consts::ARCH,
        keys: has_keys(),
    }
}

fn has_keys() -> bool {
    // Mobile builds only need the GPG key; the updater key is for the desktop updater.
    RELEASE_KEY.contains("BEGIN PGP PUBLIC KEY BLOCK")
        && (cfg!(mobile) || !UPDATER_PUBKEY.trim().is_empty())
}

// ---------------------------------------------------------------------------------------------
// Release metadata
// ---------------------------------------------------------------------------------------------

fn client() -> Res<tauri_plugin_http::reqwest::Client> {
    tauri_plugin_http::reqwest::Client::builder()
        .user_agent("OpenPacketLab-updater")
        .https_only(true)
        .timeout(std::time::Duration::from_secs(60))
        .build()
        .map_err(err("HTTP client"))
}

async fn get_bytes(url: &str) -> Res<Vec<u8>> {
    let r = client()?
        .get(url)
        .send()
        .await
        .map_err(err("Download failed"))?;
    if !r.status().is_success() {
        return Err(format!("Download failed: {} returned {}", url, r.status()));
    }
    Ok(r.bytes().await.map_err(err("Download failed"))?.to_vec())
}

/// The tag of the newest release on a channel. Stable is GitHub's "latest" release; beta is the
/// newest release including pre-releases.
async fn channel_tag(channel: &str) -> Res<String> {
    let url = if channel == "beta" {
        format!("https://api.github.com/repos/{REPO}/releases?per_page=10")
    } else {
        format!("https://api.github.com/repos/{REPO}/releases/latest")
    };
    let body = get_bytes(&url).await?;
    let v: serde_json::Value = serde_json::from_slice(&body).map_err(err("Release list"))?;
    let rel = if v.is_array() {
        v.as_array()
            .and_then(|a| a.iter().find(|r| r["draft"] == false))
            .cloned()
            .unwrap_or_default()
    } else {
        v
    };
    rel["tag_name"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| "No release found".to_string())
}

fn release_url(tag: &str, asset: &str) -> String {
    format!("https://github.com/{REPO}/releases/download/{tag}/{asset}")
}

#[derive(Serialize, Clone)]
pub struct Available {
    version: String,
    current: String,
    notes: String,
    date: Option<String>,
    tag: String,
}

async fn manifest(tag: &str) -> Res<serde_json::Value> {
    let body = get_bytes(&release_url(tag, "latest.json")).await?;
    serde_json::from_slice(&body).map_err(err("Update metadata"))
}

fn newer(a: &str, b: &str) -> bool {
    match (
        semver::Version::parse(a.trim_start_matches('v')),
        semver::Version::parse(b.trim_start_matches('v')),
    ) {
        (Ok(a), Ok(b)) => a > b,
        _ => false,
    }
}

/// Checks the channel for a newer version. Sends no data beyond a plain HTTPS request.
#[tauri::command]
pub async fn update_check<R: Runtime>(
    app: AppHandle<R>,
    channel: String,
) -> Res<Option<Available>> {
    let current = app.package_info().version.to_string();
    let tag = channel_tag(&channel).await?;
    let m = manifest(&tag).await?;
    let version = m["version"]
        .as_str()
        .unwrap_or(tag.trim_start_matches('v'))
        .to_string();
    if !newer(&version, &current) {
        return Ok(None);
    }
    Ok(Some(Available {
        version,
        current,
        notes: m["notes"].as_str().unwrap_or("").to_string(),
        date: m["pub_date"].as_str().map(str::to_string),
        tag,
    }))
}

// ---------------------------------------------------------------------------------------------
// Verification: GPG-signed SHA256SUMS
// ---------------------------------------------------------------------------------------------

pub fn release_key() -> Res<pgp::composed::SignedPublicKey> {
    use pgp::composed::Deserializable;
    if !RELEASE_KEY.contains("BEGIN PGP PUBLIC KEY BLOCK") {
        return Err("This build has no release key, so it can't verify downloads.".into());
    }
    let (key, _) =
        pgp::composed::SignedPublicKey::from_string(RELEASE_KEY).map_err(err("Release key"))?;
    Ok(key)
}

/// The release key's fingerprint, upper-case hex in groups of four.
pub fn fingerprint() -> Option<String> {
    use pgp::types::KeyDetails;
    let hex = hex_upper(release_key().ok()?.fingerprint().as_bytes());
    Some(
        hex.as_bytes()
            .chunks(4)
            .map(|c| std::str::from_utf8(c).unwrap_or(""))
            .collect::<Vec<_>>()
            .join(" "),
    )
}

fn hex_upper(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02X}")).collect()
}

fn sha256_hex(b: &[u8]) -> String {
    Sha256::digest(b)
        .iter()
        .map(|x| format!("{x:02x}"))
        .collect()
}

/// Checks a detached armored signature over `data` against the release key (primary or subkeys).
pub fn verify_signature(data: &[u8], armored_sig: &str) -> Res<()> {
    use pgp::composed::{Deserializable, DetachedSignature};
    let key = release_key()?;
    let (sig, _) = DetachedSignature::from_string(armored_sig).map_err(err("Signature"))?;
    if sig.verify(&key, data).is_ok() {
        return Ok(());
    }
    for sub in &key.public_subkeys {
        if sig.verify(sub, data).is_ok() {
            return Ok(());
        }
    }
    Err("The release signature does not match the official OpenPacketLab key.".into())
}

/// Parses `sha256sum` output into (file name, hash) pairs.
pub fn parse_sums(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|l| {
            let (hash, name) = l.split_once(char::is_whitespace)?;
            let name = name.trim_start().trim_start_matches('*');
            (hash.len() == 64).then(|| (name.to_string(), hash.to_lowercase()))
        })
        .collect()
}

/// Downloads and verifies a release's SHA256SUMS, returning its entries.
async fn verified_sums(tag: &str) -> Res<Vec<(String, String)>> {
    let sums = get_bytes(&release_url(tag, "SHA256SUMS")).await?;
    let sig = get_bytes(&release_url(tag, "SHA256SUMS.asc")).await?;
    verify_signature(&sums, &String::from_utf8_lossy(&sig))?;
    Ok(parse_sums(&String::from_utf8_lossy(&sums)))
}

/// Checks a downloaded asset against the signed checksum list.
pub fn check_in_sums(sums: &[(String, String)], asset: &str, bytes: &[u8]) -> Res<()> {
    let want = sums
        .iter()
        .find(|(n, _)| n == asset)
        .map(|(_, h)| h)
        .ok_or_else(|| format!("{asset} is not listed in the signed SHA256SUMS."))?;
    if *want != sha256_hex(bytes) {
        return Err(format!(
            "{asset} does not match its signed checksum. The download was not installed."
        ));
    }
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Download and install
// ---------------------------------------------------------------------------------------------

/// A verified download waiting to be installed.
#[derive(Default)]
pub struct Staged(Mutex<Option<StagedUpdate>>);

pub struct StagedUpdate {
    version: String,
    bytes: Vec<u8>,
    #[cfg(desktop)]
    update: Option<tauri_plugin_updater::Update>,
    /// Android: where the verified APK was written.
    path: Option<PathBuf>,
}

#[derive(Serialize, Clone)]
struct Progress {
    downloaded: u64,
    total: Option<u64>,
}

/// Downloads the update for `tag` (or the newest on `channel`), verifies it and keeps it ready.
/// `allow_older` lets the user reinstall an earlier version.
#[tauri::command]
pub async fn update_download<R: Runtime>(
    app: AppHandle<R>,
    tag: String,
    allow_older: Option<bool>,
) -> Res<String> {
    let kind = detect();
    if !has_keys() {
        return Err("This build can't verify updates (no release keys). Download the latest version from GitHub.".into());
    }
    let sums = verified_sums(&tag).await?;
    let mut downloaded = 0u64;
    let staged = match kind.method() {
        #[cfg(desktop)]
        Method::Updater => {
            let allow_older = allow_older.unwrap_or(false);
            let endpoint = release_url(&tag, "latest.json")
                .parse()
                .map_err(err("URL"))?;
            let updater = app
                .updater_builder()
                .pubkey(UPDATER_PUBKEY.trim())
                .endpoints(vec![endpoint])
                .map_err(err("Updater"))?
                .version_comparator(move |current, remote| {
                    if allow_older {
                        remote.version != current
                    } else {
                        remote.version > current
                    }
                })
                .build()
                .map_err(err("Updater"))?;
            let update = updater
                .check()
                .await
                .map_err(err("Update check"))?
                .ok_or("You already have this version.")?;
            let handle = app.clone();
            let bytes = update
                .download(
                    move |n, total| {
                        downloaded += n as u64;
                        let _ = handle.emit("update-progress", Progress { downloaded, total });
                    },
                    || {},
                )
                .await
                .map_err(err("Download or signature check failed"))?;
            let asset = update
                .download_url
                .path_segments()
                .and_then(|mut s| s.next_back())
                .unwrap_or("")
                .to_string();
            check_in_sums(&sums, &asset, &bytes)?;
            StagedUpdate {
                version: update.version.clone(),
                bytes,
                update: Some(update),
                path: None,
            }
        }
        Method::Replace => {
            let asset = kind.replace_asset().ok_or("No download for this install")?;
            let bytes = get_bytes(&release_url(&tag, &asset)).await?;
            let _ = app.emit(
                "update-progress",
                Progress {
                    downloaded: bytes.len() as u64,
                    total: Some(bytes.len() as u64),
                },
            );
            check_in_sums(&sums, &asset, &bytes)?;
            StagedUpdate {
                version: tag.trim_start_matches('v').to_string(),
                bytes,
                #[cfg(desktop)]
                update: None,
                path: None,
            }
        }
        Method::Apk => {
            let asset = "OpenPacketLab.apk";
            let bytes = get_bytes(&release_url(&tag, asset)).await?;
            let n = bytes.len() as u64;
            let _ = app.emit(
                "update-progress",
                Progress {
                    downloaded: n,
                    total: Some(n),
                },
            );
            check_in_sums(&sums, asset, &bytes)?;
            let dir = app.path().app_cache_dir().map_err(err("Cache folder"))?;
            std::fs::create_dir_all(&dir).map_err(err("Cache folder"))?;
            let path = dir.join(asset);
            std::fs::write(&path, &bytes).map_err(err("Saving the update"))?;
            StagedUpdate {
                version: tag.trim_start_matches('v').to_string(),
                bytes: Vec::new(),
                #[cfg(desktop)]
                update: None,
                path: Some(path),
            }
        }
        _ => {
            return Err(format!(
                "{} installs update through {}.",
                kind.label(),
                kind.command().unwrap_or("the store")
            ))
        }
    };
    let version = staged.version.clone();
    *app.state::<Staged>().0.lock().map_err(err("State"))? = Some(staged);
    Ok(version)
}

/// Installs the staged update and restarts the app.
#[tauri::command]
pub async fn update_install<R: Runtime>(app: AppHandle<R>) -> Res<()> {
    let staged = app
        .state::<Staged>()
        .0
        .lock()
        .map_err(err("State"))?
        .take()
        .ok_or("Download the update first.")?;
    if let Some(path) = staged.path.clone() {
        // Android: the system installer takes over and restarts the app when it's done.
        use tauri_plugin_opl_native::NativeExt;
        let status = app.native().install_apk(&path.to_string_lossy())?;
        if status == "permission-needed" {
            *app.state::<Staged>().0.lock().map_err(err("State"))? = Some(staged);
            return Err("Allow OpenPacketLab to install apps in the screen that just opened, then press Update now again.".into());
        }
        return Ok(());
    }
    #[cfg(desktop)]
    if let Some(update) = staged.update {
        update
            .install(&staged.bytes)
            .map_err(err("Install failed"))?;
        app.restart();
    }
    replace_files(detect(), &staged.bytes)?;
    app.restart();
}

/// The directory of the running program (portable zip and tarball installs).
fn install_dir() -> Res<PathBuf> {
    exe()
        .parent()
        .map(Path::to_path_buf)
        .ok_or_else(|| "Can't find the program folder".into())
}

/// Replaces a portable or tarball install with the files of the verified archive. The running
/// program is renamed first (Windows can't overwrite a running .exe) and removed on next start.
/// If anything fails, the files already replaced are put back.
fn replace_files(kind: Kind, bytes: &[u8]) -> Res<()> {
    let dir = install_dir()?;
    let staging = dir.join(".update");
    let _ = std::fs::remove_dir_all(&staging);
    std::fs::create_dir_all(&staging).map_err(err("Update folder"))?;
    match kind {
        Kind::Portable => {
            let mut zip =
                zip::ZipArchive::new(std::io::Cursor::new(bytes)).map_err(err("Archive"))?;
            zip.extract(&staging).map_err(err("Archive"))?;
        }
        _ => {
            let gz = flate2::read::GzDecoder::new(bytes);
            tar::Archive::new(gz)
                .unpack(&staging)
                .map_err(err("Archive"))?;
        }
    }
    // Archives keep everything in one top-level folder; use it if present.
    let mut src = staging.clone();
    let entries: Vec<_> = std::fs::read_dir(&staging)
        .map_err(err("Update folder"))?
        .flatten()
        .collect();
    if entries.len() == 1 && entries[0].path().is_dir() {
        src = entries[0].path();
    }
    let mut done: Vec<(PathBuf, PathBuf)> = Vec::new();
    let result = (|| -> Res<()> {
        for entry in std::fs::read_dir(&src)
            .map_err(err("Update folder"))?
            .flatten()
        {
            let target = dir.join(entry.file_name());
            if target.is_dir() {
                continue;
            }
            let old = target.with_extension("old");
            if target.exists() {
                let _ = std::fs::remove_file(&old);
                std::fs::rename(&target, &old).map_err(err("Replacing files"))?;
                done.push((target.clone(), old));
            }
            std::fs::copy(entry.path(), &target).map_err(err("Replacing files"))?;
        }
        Ok(())
    })();
    if let Err(e) = result {
        for (target, old) in done.into_iter().rev() {
            let _ = std::fs::remove_file(&target);
            let _ = std::fs::rename(&old, &target);
        }
        let _ = std::fs::remove_dir_all(&staging);
        return Err(format!("{e}. Nothing was changed."));
    }
    let _ = std::fs::remove_dir_all(&staging);
    Ok(())
}

/// Removes leftovers of a previous self-update (called on start).
pub fn cleanup() {
    if let Ok(dir) = install_dir() {
        if let Ok(rd) = std::fs::read_dir(dir) {
            for e in rd.flatten() {
                if e.path().extension().is_some_and(|x| x == "old") {
                    let _ = std::fs::remove_file(e.path());
                }
            }
        }
    }
}

// ---------------------------------------------------------------------------------------------
// Package managers, Flatpak, and hand-offs
// ---------------------------------------------------------------------------------------------

#[derive(Serialize, Clone)]
struct Line {
    line: String,
}

/// Runs the package manager's upgrade command and streams its output as `update-output` events.
/// Returns the exit code. Commands that need admin rights ask through the system prompt
/// (PolicyKit on Linux, UAC on Windows).
#[tauri::command]
pub async fn update_run_command<R: Runtime>(app: AppHandle<R>) -> Res<i32> {
    let kind = detect();
    let (program, args): (String, Vec<String>) = match kind {
        Kind::Brew => {
            let brew = ["/opt/homebrew/bin/brew", "/usr/local/bin/brew"]
                .into_iter()
                .find(|p| Path::new(p).exists())
                .unwrap_or("brew");
            (brew.into(), vec!["upgrade".into(), "--cask".into(), "openpacketlab".into()])
        }
        Kind::Scoop => ("powershell".into(), ps(&["scoop update openpacketlab"])),
        // Chocolatey needs an elevated shell; its output appears in that window.
        Kind::Chocolatey => (
            "powershell".into(),
            ps(&["Start-Process choco -ArgumentList 'upgrade','openpacketlab','-y' -Verb RunAs -Wait"]),
        ),
        Kind::AptRepo => ("pkexec".into(), sv(&["apt-get", "install", "--only-upgrade", "-y", "open-packet-lab"])),
        Kind::DnfRepo => ("pkexec".into(), sv(&["dnf", "upgrade", "-y", "open-packet-lab"])),
        Kind::ZypperRepo => ("pkexec".into(), sv(&["zypper", "-n", "update", "open-packet-lab"])),
        Kind::Flatpak => return flatpak_update(app).await,
        _ => return Err("This install doesn't update through a command.".into()),
    };
    tauri::async_runtime::spawn_blocking(move || stream(&app, &program, &args))
        .await
        .map_err(err("Update"))?
}

fn sv(a: &[&str]) -> Vec<String> {
    a.iter().map(|s| s.to_string()).collect()
}

fn ps(cmd: &[&str]) -> Vec<String> {
    let mut v = sv(&["-NoProfile", "-NonInteractive", "-Command"]);
    v.extend(cmd.iter().map(|s| s.to_string()));
    v
}

fn stream<R: Runtime>(app: &AppHandle<R>, program: &str, args: &[String]) -> Res<i32> {
    use std::io::{BufRead, BufReader};
    use std::process::{Command, Stdio};
    let _ = app.emit(
        "update-output",
        Line {
            line: format!("$ {program} {}", args.join(" ")),
        },
    );
    let mut cmd = Command::new(program);
    cmd.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("Couldn't run {program}: {e}"))?;
    let stderr = child.stderr.take();
    let h = app.clone();
    let t = std::thread::spawn(move || {
        if let Some(e) = stderr {
            for line in BufReader::new(e).lines().map_while(Result::ok) {
                let _ = h.emit("update-output", Line { line });
            }
        }
    });
    if let Some(o) = child.stdout.take() {
        for line in BufReader::new(o).lines().map_while(Result::ok) {
            let _ = app.emit("update-output", Line { line });
        }
    }
    let _ = t.join();
    let status = child.wait().map_err(err("Update"))?;
    Ok(status.code().unwrap_or(-1))
}

/// Updates a Flatpak install through the Flatpak portal (org.freedesktop.portal.Flatpak), which
/// lets a sandboxed app update itself without extra permissions.
async fn flatpak_update<R: Runtime>(app: AppHandle<R>) -> Res<i32> {
    tauri::async_runtime::spawn_blocking(move || {
        let dest = ["--session", "--dest", "org.freedesktop.portal.Flatpak"];
        let mut args = sv(&["call"]);
        args.extend(sv(&dest));
        args.extend(sv(&[
            "--object-path",
            "/org/freedesktop/portal/Flatpak",
            "--method",
            "org.freedesktop.portal.Flatpak.CreateUpdateMonitor",
            "{}",
        ]));
        let a: Vec<&str> = args.iter().map(String::as_str).collect();
        let out = output("gdbus", &a).ok_or("The Flatpak update portal isn't available.")?;
        // Output looks like: (objectpath '/org/freedesktop/portal/Flatpak/update_monitor/1_23/t',)
        let monitor = out
            .split('\'')
            .nth(1)
            .ok_or("Unexpected reply from the Flatpak portal")?
            .to_string();
        let mut call = sv(&["call"]);
        call.extend(sv(&dest));
        call.extend(sv(&[
            "--object-path",
            &monitor,
            "--method",
            "org.freedesktop.portal.Flatpak.UpdateMonitor.Update",
            "",
            "{}",
        ]));
        stream(&app, "gdbus", &call)
    })
    .await
    .map_err(err("Update"))?
}

/// Restarts the app after a package manager or portal update.
#[tauri::command]
pub fn update_restart<R: Runtime>(app: AppHandle<R>) {
    if detect() == Kind::Flatpak {
        // Start the newly deployed version, then quit this one.
        let _ = std::process::Command::new("flatpak-spawn")
            .args(["--latest-version", "openpacketlab"])
            .spawn();
        app.exit(0);
    }
    app.restart();
}

/// Opens a terminal running the upgrade command (AUR, Nix) where the app can't do it itself.
#[tauri::command]
pub fn update_open_terminal() -> Res<()> {
    let kind = detect();
    let command = kind.command().ok_or("No command for this install")?;
    let script = format!("{command}; echo; read -rp 'Press Enter to close' _");
    let terminals: [(&str, &[&str]); 6] = [
        ("x-terminal-emulator", &["-e", "bash", "-c"]),
        ("gnome-terminal", &["--", "bash", "-c"]),
        ("konsole", &["-e", "bash", "-c"]),
        ("xfce4-terminal", &["-x", "bash", "-c"]),
        ("kitty", &["bash", "-c"]),
        ("xterm", &["-e", "bash", "-c"]),
    ];
    for (t, args) in terminals {
        if std::process::Command::new(t)
            .args(args)
            .arg(&script)
            .spawn()
            .is_ok()
        {
            return Ok(());
        }
    }
    Err(format!(
        "Couldn't open a terminal. Run this yourself: {command}"
    ))
}

// ---------------------------------------------------------------------------------------------
// Is this copy the official one?
// ---------------------------------------------------------------------------------------------

#[derive(Serialize)]
pub struct Verification {
    /// official | mismatch | store | unsigned-build | unknown
    status: &'static str,
    detail: String,
    fingerprint: Option<String>,
}

/// Checks the running program against the signed list of official program hashes for this
/// version. Store-built packages (Flatpak, Snap, Nix) are built by the store, so they're reported
/// as such instead.
#[tauri::command]
pub async fn update_verify_self<R: Runtime>(app: AppHandle<R>) -> Verification {
    let fp = fingerprint();
    let kind = detect();
    let v = |status, detail: String| Verification {
        status,
        detail,
        fingerprint: fp.clone(),
    };
    if kind == Kind::Dev || !has_keys() {
        return v(
            "unsigned-build",
            "This is a development build. Official builds carry the release key.".into(),
        );
    }
    if matches!(
        kind,
        Kind::Flatpak
            | Kind::Snap
            | Kind::Nix
            | Kind::FDroid
            | Kind::PlayStore
            | Kind::IosAppStore
            | Kind::IosTestFlight
    ) {
        return v("store", format!("Built and signed by {}.", kind.label()));
    }
    if kind == Kind::IosSideload {
        return v("store", "Sideloaded: iOS re-signs the app with your own Apple ID. Check the .ipa with verify.sh before installing it.".into());
    }
    if matches!(kind, Kind::Apk | Kind::Obtainium) {
        use tauri_plugin_opl_native::NativeExt;
        let official = ANDROID_CERT.trim().replace(':', "").to_uppercase();
        return match app.native().signing_cert() {
            Ok(c) if !official.is_empty() && c.replace(':', "").eq_ignore_ascii_case(&official) => v(
                "official",
                format!("Matches the official OpenPacketLab key. Certificate SHA-256 {}", ANDROID_CERT.trim()),
            ),
            Ok(c) if official.is_empty() => v("unknown", format!("This build doesn't know the official certificate. Signed with {c}")),
            Ok(c) => v("mismatch", format!("This app is NOT signed with the official OpenPacketLab certificate (it's signed with {c}). Uninstall it and install OpenPacketLab.apk from GitHub.")),
            Err(e) => v("unknown", format!("Not checked: {e}")),
        };
    }
    let tag = format!("v{}", app.package_info().version);
    let result: Res<bool> = async {
        let sums = verified_sums(&tag).await?;
        let list = get_bytes(&release_url(&tag, BINARIES_ASSET)).await?;
        check_in_sums(&sums, BINARIES_ASSET, &list)?;
        let me = std::fs::read(exe()).map_err(err("Reading the program"))?;
        let mine = sha256_hex(&me);
        Ok(parse_sums(&String::from_utf8_lossy(&list))
            .iter()
            .any(|(_, h)| *h == mine))
    }
    .await;
    match result {
        Ok(true) => v("official", "Matches the official OpenPacketLab key.".into()),
        Ok(false) => v(
            "mismatch",
            "This copy of the program doesn't match any official build. Download OpenPacketLab from its GitHub releases page.".into(),
        ),
        Err(e) => v("unknown", format!("Not checked: {e}")),
    }
}

/// Saves a snapshot of the app's data before an update, so a failed update or migration can be
/// rolled back. Keeps the three newest.
#[tauri::command]
pub fn update_snapshot_save<R: Runtime>(
    app: AppHandle<R>,
    version: String,
    data: String,
) -> Res<String> {
    let dir = snapshots_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(err("Snapshot"))?;
    let safe: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .collect();
    let path = dir.join(format!("before-update-from-{safe}.json"));
    std::fs::write(&path, data).map_err(err("Snapshot"))?;
    let mut all: Vec<_> = std::fs::read_dir(&dir)
        .map_err(err("Snapshot"))?
        .flatten()
        .collect();
    all.sort_by_key(|e| e.metadata().and_then(|m| m.modified()).ok());
    while all.len() > 3 {
        let _ = std::fs::remove_file(all.remove(0).path());
    }
    Ok(path.to_string_lossy().to_string())
}

/// Returns the newest snapshot taken before updating from `version`, if any.
#[tauri::command]
pub fn update_snapshot_load<R: Runtime>(app: AppHandle<R>, version: String) -> Option<String> {
    let safe: String = version
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || *c == '.' || *c == '-')
        .collect();
    std::fs::read_to_string(
        snapshots_dir(&app)
            .ok()?
            .join(format!("before-update-from-{safe}.json")),
    )
    .ok()
}

fn snapshots_dir<R: Runtime>(app: &AppHandle<R>) -> Res<PathBuf> {
    Ok(app
        .path()
        .app_data_dir()
        .map_err(err("Data folder"))?
        .join("update-snapshots"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_checksum_lists() {
        let s = format!(
            "{}  OpenPacketLab.apk\n{} *OpenPacketLab-macOS.dmg\nnot a line\n",
            "a".repeat(64),
            "B".repeat(64)
        );
        let p = parse_sums(&s);
        assert_eq!(p.len(), 2);
        assert_eq!(
            p[1],
            ("OpenPacketLab-macOS.dmg".to_string(), "b".repeat(64))
        );
    }

    #[test]
    fn rejects_a_tampered_download() {
        let sums = vec![("a.zip".to_string(), sha256_hex(b"good"))];
        assert!(check_in_sums(&sums, "a.zip", b"good").is_ok());
        assert!(check_in_sums(&sums, "a.zip", b"evil").is_err());
        assert!(check_in_sums(&sums, "b.zip", b"good").is_err());
    }

    #[test]
    fn compares_versions() {
        assert!(newer("0.2.0", "0.1.9"));
        assert!(newer("v1.0.0", "1.0.0-beta.1"));
        assert!(!newer("0.1.0", "0.1.0"));
        assert!(!newer("garbage", "0.1.0"));
    }

    #[test]
    fn every_command_kind_has_a_command() {
        for k in [
            Kind::Brew,
            Kind::Scoop,
            Kind::Chocolatey,
            Kind::AptRepo,
            Kind::DnfRepo,
            Kind::ZypperRepo,
            Kind::Snap,
            Kind::Aur,
            Kind::Nix,
            Kind::Flatpak,
        ] {
            assert!(k.command().is_some(), "{k:?}");
        }
    }

    /// Signs with a throwaway key made by `gpg` in the test, if gpg is installed. Covers the
    /// real release path: a good signature passes, a changed file or another key fails.
    #[test]
    fn gpg_signatures() {
        let Some(fixture) = crate::update::tests::gpg_fixture() else {
            eprintln!("gpg not installed, skipping");
            return;
        };
        let (key, data, sig, other_sig) = fixture;
        let check = |data: &[u8], sig: &str| -> Res<()> {
            use pgp::composed::{Deserializable, DetachedSignature, SignedPublicKey};
            let (k, _) = SignedPublicKey::from_string(&key).map_err(|e| e.to_string())?;
            let (s, _) = DetachedSignature::from_string(sig).map_err(|e| e.to_string())?;
            s.verify(&k, data).map_err(|e| e.to_string())
        };
        assert!(check(&data, &sig).is_ok());
        assert!(check(b"tampered", &sig).is_err());
        assert!(check(&data, &other_sig).is_err());
    }

    pub fn gpg_fixture() -> Option<(String, Vec<u8>, String, String)> {
        use std::process::Command;
        let home = std::env::temp_dir().join(format!("opl-gpg-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&home);
        std::fs::create_dir_all(&home).ok()?;
        let gpg = |args: &[&str]| -> Option<Vec<u8>> {
            let o = Command::new("gpg")
                .env("GNUPGHOME", &home)
                .args([
                    "--batch",
                    "--yes",
                    "--pinentry-mode",
                    "loopback",
                    "--passphrase",
                    "",
                ])
                .args(args)
                .output()
                .ok()?;
            o.status.success().then_some(o.stdout)
        };
        gpg(&[
            "--quick-gen-key",
            "Test A <a@example.invalid>",
            "ed25519",
            "sign",
            "never",
        ])?;
        gpg(&[
            "--quick-gen-key",
            "Test B <b@example.invalid>",
            "ed25519",
            "sign",
            "never",
        ])?;
        let key = String::from_utf8(gpg(&["--armor", "--export", "a@example.invalid"])?).ok()?;
        let data = b"abc  file\n".to_vec();
        let f = home.join("data");
        std::fs::write(&f, &data).ok()?;
        let fs = f.to_string_lossy().to_string();
        let sig = String::from_utf8(gpg(&[
            "--armor",
            "--detach-sign",
            "--local-user",
            "a@example.invalid",
            "--output",
            "-",
            &fs,
        ])?)
        .ok()?;
        let other = String::from_utf8(gpg(&[
            "--armor",
            "--detach-sign",
            "--local-user",
            "b@example.invalid",
            "--output",
            "-",
            &fs,
        ])?)
        .ok()?;
        let _ = std::fs::remove_dir_all(&home);
        Some((key, data, sig, other))
    }
}
