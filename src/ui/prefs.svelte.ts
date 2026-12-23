// User preferences, stored locally.

import { UPDATE_DEFAULTS, type UpdatePrefs } from "../update/schedule";

const KEY = "openpacketlab.prefs";

/** Settings for File > Export Image, remembered between exports. */
export interface ImageExportPrefs {
  format: "png" | "svg";
  scale: 1 | 2 | 3 | 4;
  style: "diagram" | "canvas";
  transparent: boolean;
  portLabels: boolean;
  addresses: boolean;
  notes: boolean;
  legend: boolean;
}

/** What diagram mode shows on the canvas. */
export interface DiagramPrefs {
  portLabels: boolean;
  addresses: boolean;
  notes: boolean;
}

export const IMAGE_DEFAULTS: ImageExportPrefs = { format: "png", scale: 2, style: "diagram", transparent: false, portLabels: true, addresses: true, notes: true, legend: true };
export const DIAGRAM_DEFAULTS: DiagramPrefs = { portLabels: true, addresses: true, notes: true };

interface Prefs {
  appearance: "system" | "light" | "dark";
  /** The app icon, by its id in design/icons/app/variants.json. */
  appIcon: string;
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
  imageExport: ImageExportPrefs;
  diagram: DiagramPrefs;
}

const defaults: Prefs = {
  appearance: "system",
  appIcon: "default",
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
  imageExport: { ...IMAGE_DEFAULTS },
  diagram: { ...DIAGRAM_DEFAULTS },
};

function load(): Prefs {
  try {
    const stored = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return { ...defaults, ...stored, updates: { ...UPDATE_DEFAULTS, ...stored.updates }, imageExport: { ...IMAGE_DEFAULTS, ...stored.imageExport }, diagram: { ...DIAGRAM_DEFAULTS, ...stored.diagram } };
  } catch {
    return { ...defaults, updates: { ...UPDATE_DEFAULTS }, imageExport: { ...IMAGE_DEFAULTS }, diagram: { ...DIAGRAM_DEFAULTS } };
  }
}

export const prefs = $state<Prefs>(typeof localStorage === "undefined" ? { ...defaults, updates: { ...UPDATE_DEFAULTS }, imageExport: { ...IMAGE_DEFAULTS }, diagram: { ...DIAGRAM_DEFAULTS } } : load());

export function savePrefs() {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* storage unavailable */
  }
}
