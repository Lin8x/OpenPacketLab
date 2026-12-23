// The app icon picked in Settings > Appearance, switched the way each platform does it.
import variants from "../../design/icons/app/variants.json";
import { isTauri } from "./platform";
import { isIOS, isMobileApp } from "./mobile";

export const APP_ICONS = variants.map((v) => ({ id: v.id, name: v.name }));

export const iconUrl = (id: string) => `./icons/app/${APP_ICONS.some((i) => i.id === id) ? id : "default"}.png`;

const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
/** What the choice changes here, and what keeps the default icon. */
export const ICON_NOTE = isMobileApp
  ? isIOS
    ? "Changes the icon on your Home Screen."
    : "Changes the icon on your home screen. It can take a few seconds to appear."
  : !isTauri
    ? "Changes the icon in the browser tab. Browsers can't change the icon of an installed web app."
    : /Mac/i.test(ua)
      ? "Changes the Dock icon while the app is open. macOS keeps the default icon in Finder and when the app is closed."
      : /Windows/i.test(ua)
        ? "Changes the window and taskbar icon while the app is open. Windows keeps the default icon on pinned and Start menu shortcuts."
        : "Changes the window and app menu icon. Some desktops show it after you sign in again. The Flatpak and Snap versions change only the window.";

const THEME_SIZES = [16, 24, 32, 48, 64, 128, 256];

async function drawn(id: string, sizes: number[]) {
  const img = new Image();
  img.src = iconUrl(id);
  await img.decode();
  return Promise.all(
    sizes.map(async (size) => {
      const c = document.createElement("canvas");
      c.width = c.height = size;
      const g = c.getContext("2d")!;
      g.imageSmoothingQuality = "high";
      g.drawImage(img, 0, 0, size, size);
      const blob = await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("Couldn't draw the icon"))), "image/png"));
      return { size, png: [...new Uint8Array(await blob.arrayBuffer())] };
    }),
  );
}

/** Applies an icon. `chosen`: the person just picked it, rather than the app starting up. */
export async function applyAppIcon(id: string, chosen: boolean) {
  if (!isTauri) {
    if (id === "default" && !chosen) return;
    document.querySelectorAll('link[rel="icon"]').forEach((l) => l.remove());
    const link = Object.assign(document.createElement("link"), { rel: "icon", href: id === "default" ? "./favicon.svg" : iconUrl(id) });
    document.head.append(link);
    return;
  }
  const { invoke } = await import("@tauri-apps/api/core");
  if (isMobileApp) {
    // The system remembers the choice.
    if (chosen) await invoke("plugin:opl-native|set_app_icon", { id, all: APP_ICONS.map((i) => i.id) });
    return;
  }
  if (id === "default" && !chosen) return;
  await invoke("set_app_icon", { images: await drawn(id, chosen ? THEME_SIZES : [256]), chosen });
}
