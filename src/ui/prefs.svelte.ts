// User preferences, stored locally.

import { UPDATE_DEFAULTS, type UpdatePrefs } from "../update/schedule";

const KEY = "openpacketlab.prefs";

interface Prefs {
  appearance: "system" | "light" | "dark";
  autosaveSeconds: number;
  backupCount: number;
  showPortLabels: boolean;
  showLinkLights: boolean;
  showGrid: boolean;
  snapToGrid: boolean;
  fastStp: boolean;
  terminalFontSize: number;
  accent: string;
  recent: { name: string; path: string; time: number }[];
  updates: UpdatePrefs;
  /** Mobile: only run scheduled backups and sync on Wi-Fi / while charging. */
  mobileWifiOnly: boolean;
  mobileChargingOnly: boolean;
}

const defaults: Prefs = {
  appearance: "system",
  autosaveSeconds: 30,
  backupCount: 30,
  showPortLabels: true,
  showLinkLights: true,
  showGrid: true,
  snapToGrid: false,
  fastStp: false,
  terminalFontSize: 13,
  accent: "blue",
  recent: [],
  updates: { ...UPDATE_DEFAULTS },
  mobileWifiOnly: false,
  mobileChargingOnly: false,
};

function load(): Prefs {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { ...defaults, ...stored, updates: { ...UPDATE_DEFAULTS, ...stored.updates } };
  } catch {
    return { ...defaults, updates: { ...UPDATE_DEFAULTS } };
  }
}

export const prefs = $state<Prefs>(typeof localStorage === "undefined" ? { ...defaults, updates: { ...UPDATE_DEFAULTS } } : load());

export function savePrefs() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable */
  }
}
