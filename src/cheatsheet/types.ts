// Command cheatsheet: data model. Pure data so it can be tested in Node.

import type { DeviceKind } from "../engine/network";

export type Platform = "ios" | "windows" | "linux" | "macos";

/** Where an IOS command runs. */
export type IosMode = "user" | "priv" | "config" | "if" | "subif" | "line" | "router" | "vlan" | "dhcp" | "acl";

export type Tone = "blue" | "green" | "orange" | "red" | "purple" | "teal" | "gray" | "pink" | "indigo";

export interface DNode {
  id: string;
  kind: DeviceKind | "box";
  label: string;
  sub?: string;
  /** Topology layout: 0–100 across, 0–100 down. Ignored by sequence diagrams. */
  x?: number;
  y?: number;
  tone?: Tone;
}

export interface DLink {
  a: string;
  b: string;
  label?: string;
  aLabel?: string;
  bLabel?: string;
  tone?: Tone;
  dashed?: boolean;
  thick?: boolean;
  /** Draw a red cross on the link (blocked, down or dropped). */
  blocked?: boolean;
}

export interface DStep {
  from: string;
  to: string;
  label: string;
  tone?: Tone;
  dashed?: boolean;
  /** Arrow ends in a cross: the message is dropped. */
  lost?: boolean;
}

export interface Diagram {
  layout: "seq" | "topo";
  nodes: DNode[];
  links?: DLink[];
  steps?: DStep[];
  caption: string;
  /** Topology height in units of the 0–100 grid (default 46). */
  height?: number;
}

export interface Entry {
  /** Stable slug, e.g. "show-ip-route" or "ping-windows". Lessons link to these. */
  id: string;
  platform: Platform;
  /** IOS only: which devices take the command. */
  device?: "router" | "switch" | "both";
  mode?: IosMode;
  category: string;
  /** The command as you'd type it, with <placeholders>. */
  syntax: string;
  title: string;
  /** One line: what it does. */
  summary: string;
  /** A few sentences: how it works and when to reach for it. */
  explain: string;
  /** A short transcript with prompts (R1#, C:\>, $). */
  example: string;
  /** What you'll see back. Representative, trimmed. */
  output?: string;
  /** How to read the output, field by field. */
  fields?: [string, string][];
  tips?: string[];
  diagram: Diagram;
  /** True when OpenPacketLab's simulated CLI accepts the example (checked by tests). */
  sim?: boolean;
  exam?: ("Net+" | "CCNA")[];
  related?: string[];
  /** Ids of lessons in the Learn section. */
  lessons?: string[];
  aliases?: string[];
}

export const PLATFORM_LABEL: Record<Platform, string> = {
  ios: "Cisco IOS",
  windows: "Windows",
  linux: "Linux",
  macos: "macOS",
};

export const MODE_LABEL: Record<IosMode, string> = {
  user: "User EXEC  >",
  priv: "Privileged EXEC  #",
  config: "Global config  (config)#",
  if: "Interface config  (config-if)#",
  subif: "Subinterface  (config-subif)#",
  line: "Line config  (config-line)#",
  router: "Router config  (config-router)#",
  vlan: "VLAN config  (config-vlan)#",
  dhcp: "DHCP pool  (dhcp-config)#",
  acl: "Named ACL  (config-ext-nacl)#",
};
