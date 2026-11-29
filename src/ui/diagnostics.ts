// "Copy diagnostics": what a bug report needs, without private data. No lab contents, device
// names, addresses, file paths, backup destinations' URLs or credentials.
import { logger } from "./log";
import { prefs } from "./prefs.svelte";
import { updater } from "../update/updater.svelte";
import { backupManager } from "../backup/manager.svelte";

export function diagnostics(): string {
  const { recent: _recent, ...settings } = prefs;
  const d = {
    app: "OpenPacketLab",
    version: __APP_VERSION__,
    install: updater.info ? { kind: updater.info.kind, method: updater.info.method } : null,
    verification: updater.verification?.status ?? null,
    platform: typeof navigator !== "undefined" ? navigator.userAgent : "",
    language: typeof navigator !== "undefined" ? navigator.language : "",
    screen: typeof screen !== "undefined" ? `${screen.width}x${screen.height}@${devicePixelRatio}` : "",
    settings,
    backupDestinations: backupManager.destinations.map((x) => x.kind),
    log: logger.entries().slice(-100),
  };
  return "```json\n" + JSON.stringify(d, null, 2) + "\n```";
}

export async function copyDiagnostics() {
  await navigator.clipboard.writeText(diagnostics());
}
