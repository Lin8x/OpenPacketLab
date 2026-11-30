// Android and iOS: background wake-ups for scheduled backups, sync and update checks.
// Android uses WorkManager and iOS uses BGTaskScheduler (see src-tauri/plugins/opl-native).
// The operating system decides the exact time; anything missed runs when the app opens.
import { isTauri } from "./platform";

export const isMobileApp = isTauri && /Android|iPhone|iPad|iPod/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent);
export const isIOS = /iPhone|iPad|iPod/i.test(typeof navigator === "undefined" ? "" : navigator.userAgent) || (typeof navigator !== "undefined" && navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

export interface BackgroundOptions {
  minutes: number;
  wifiOnly: boolean;
  chargingOnly: boolean;
}

export async function startBackground(work: () => Promise<void>, opts: BackgroundOptions) {
  if (!isMobileApp) return;
  const { addPluginListener, invoke } = await import("@tauri-apps/api/core");
  await addPluginListener("opl-native", "background", () => void work());
  await invoke("plugin:opl-native|schedule_background", { ...opts }).catch(() => undefined);
}
