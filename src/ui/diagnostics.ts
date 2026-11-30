// "Copy diagnostics": what a bug report needs, without private data. No lab contents, device
// names, addresses, file paths, backup destinations' URLs or credentials.
import { logger } from "./log";
import { prefs } from "./prefs.svelte";
import { updater } from "../update/updater.svelte";
import { backupManager } from "../backup/manager.svelte";
import { sync } from "../sync/client.svelte";
import { openExternal } from "../backup/env";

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
    sync: { on: sync.connected, status: sync.status, pending: sync.pending, conflicts: sync.conflicts.length },
    log: logger.entries().slice(-100),
  };
  return "```json\n" + JSON.stringify(d, null, 2) + "\n```";
}

export async function copyDiagnostics() {
  await navigator.clipboard.writeText(diagnostics());
}

/** Opens a new GitHub issue with the version and platform filled in, and diagnostics copied. */
export async function reportProblem() {
  await copyDiagnostics().catch(() => {});
  const q = new URLSearchParams({
    template: "bug_report.yml",
    version: __APP_VERSION__,
    install: updater.info ? `${updater.info.label} (${updater.info.kind})` : "",
  });
  await openExternal(`https://github.com/Lin8x/OpenPacketLab/issues/new?${q}`);
}
