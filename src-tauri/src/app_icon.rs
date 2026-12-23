//! The app icon people pick in Settings, on desktop: the Dock on macOS, the window and taskbar on
//! Windows, and the window and app menu on Linux. The web view draws the PNGs (src/ui/appIcon.ts).
use serde::Deserialize;
use tauri::WebviewWindow;

#[derive(Deserialize)]
pub struct IconPng {
    size: u32,
    png: Vec<u8>,
}

/// `chosen` is true when the person just picked the icon, false when it is put back at launch.
#[tauri::command]
#[allow(unused_variables)]
pub async fn set_app_icon(
    window: WebviewWindow,
    images: Vec<IconPng>,
    chosen: bool,
) -> Result<(), String> {
    let largest = images.iter().max_by_key(|i| i.size).ok_or("No image")?;

    #[cfg(target_os = "macos")]
    {
        let png = largest.png.clone();
        window
            .run_on_main_thread(move || set_dock_icon(&png))
            .map_err(|e| e.to_string())?;
    }

    #[cfg(not(target_os = "macos"))]
    {
        let image = tauri::image::Image::from_bytes(&largest.png).map_err(|e| e.to_string())?;
        window.set_icon(image).map_err(|e| e.to_string())?;
    }

    #[cfg(windows)]
    {
        let w = window.clone();
        window
            .run_on_main_thread(move || use_icon_in_taskbar(&w))
            .map_err(|e| e.to_string())?;
    }

    #[cfg(target_os = "linux")]
    if chosen {
        let data = std::env::var_os("XDG_DATA_HOME")
            .map(std::path::PathBuf::from)
            .filter(|p| p.is_absolute())
            .or_else(|| {
                std::env::var_os("HOME").map(|h| std::path::PathBuf::from(h).join(".local/share"))
            })
            .ok_or("No home folder")?;
        write_theme_icons(&data, &images).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Wayland desktops and app menus take the icon from the icon theme, where the user's own folder
/// wins over the installed one at the same size.
#[cfg(target_os = "linux")]
fn write_theme_icons(data: &std::path::Path, images: &[IconPng]) -> std::io::Result<()> {
    let theme = data.join("icons/hicolor");
    for i in images {
        let dir = theme.join(format!("{0}x{0}/apps", i.size));
        std::fs::create_dir_all(&dir)?;
        std::fs::write(dir.join("openpacketlab.png"), &i.png)?;
    }
    // Desktops notice a changed theme by its folder's time.
    std::fs::File::open(&theme)?.set_modified(std::time::SystemTime::now())
}

#[cfg(target_os = "macos")]
fn set_dock_icon(png: &[u8]) {
    use objc2::{AnyThread, MainThreadMarker};
    use objc2_app_kit::{NSApplication, NSImage};
    use objc2_foundation::NSData;
    let Some(main) = MainThreadMarker::new() else {
        return;
    };
    if let Some(image) = NSImage::initWithData(NSImage::alloc(), &NSData::with_bytes(png)) {
        unsafe { NSApplication::sharedApplication(main).setApplicationIconImage(Some(&image)) };
    }
}

/// Tauri sets the window's small icon; the taskbar and Alt+Tab use the big one.
#[cfg(windows)]
fn use_icon_in_taskbar(window: &WebviewWindow) {
    use std::ffi::c_void;
    #[link(name = "user32")]
    extern "system" {
        fn SendMessageW(hwnd: *mut c_void, msg: u32, wparam: usize, lparam: isize) -> isize;
    }
    const WM_GETICON: u32 = 0x7f;
    const WM_SETICON: u32 = 0x80;
    const SMALL: usize = 0;
    const BIG: usize = 1;
    if let Ok(hwnd) = window.hwnd() {
        unsafe {
            let icon = SendMessageW(hwnd.0 as _, WM_GETICON, SMALL, 0);
            if icon != 0 {
                SendMessageW(hwnd.0 as _, WM_SETICON, BIG, icon);
            }
        }
    }
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::*;

    #[test]
    fn theme_icons_land_in_their_size_folders() {
        let dir = std::env::temp_dir().join(format!("opl-icons-{}", std::process::id()));
        let images = [48, 256].map(|size| IconPng {
            size,
            png: vec![size as u8],
        });
        write_theme_icons(&dir, &images).unwrap();
        assert_eq!(
            std::fs::read(dir.join("icons/hicolor/48x48/apps/openpacketlab.png")).unwrap(),
            [48]
        );
        assert!(dir
            .join("icons/hicolor/256x256/apps/openpacketlab.png")
            .exists());
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
