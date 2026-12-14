// Areas: named rectangles drawn behind devices to group them into sites,
// buildings, rooms, racks, security zones or VLANs, the way architecture
// diagrams do. Stored as notes with shape "area".

import type { NoteRecord } from "../engine/project";

export type AreaKind = "site" | "building" | "room" | "rack" | "zone" | "vlan" | "cloud";

export const AREA_KINDS: Record<AreaKind, { label: string; color: string; dashed: boolean; hint: string }> = {
  site: { label: "Site", color: "#007aff", dashed: false, hint: "A campus, office or data center" },
  building: { label: "Building", color: "#5856d6", dashed: false, hint: "A building or floor inside a site" },
  room: { label: "Room", color: "#30b0c7", dashed: false, hint: "A wiring closet, MDF/IDF or server room" },
  rack: { label: "Rack", color: "#8e8e93", dashed: false, hint: "Equipment mounted together" },
  zone: { label: "Security zone", color: "#ff3b30", dashed: true, hint: "Inside, DMZ, guest or outside: traffic between zones is filtered" },
  vlan: { label: "VLAN / subnet", color: "#34c759", dashed: true, hint: "A broadcast domain or IP subnet" },
  cloud: { label: "Cloud / WAN", color: "#ff9500", dashed: true, hint: "A provider network, VPC or the internet" },
};

export const areaKind = (n: NoteRecord): AreaKind => (n.area && n.area in AREA_KINDS ? n.area : "site");

export function isArea(n: NoteRecord): boolean {
  return n.shape === "area" && !!n.w && !!n.h;
}

export function contains(a: NoteRecord, x: number, y: number): boolean {
  return x >= a.x && y >= a.y && x <= a.x + (a.w ?? 0) && y <= a.y + (a.h ?? 0);
}

/** Areas and notes that sit wholly inside another area (they move with it). */
export function nestedNotes(a: NoteRecord, notes: NoteRecord[]): NoteRecord[] {
  return notes.filter((n) => n !== a && contains(a, n.x, n.y) && contains(a, n.x + (n.w ?? 0), n.y + (n.h ?? 0)) && (n.w ?? 0) * (n.h ?? 0) < (a.w ?? 0) * (a.h ?? 0));
}

/** The default name for a new area of a kind: "Site 1", "Rack 2"… */
export function nextAreaName(kind: AreaKind, notes: NoteRecord[]): string {
  const base = kind === "zone" ? "Zone" : kind === "vlan" ? "VLAN" : AREA_KINDS[kind].label;
  let i = 1;
  const taken = new Set(notes.filter(isArea).map((n) => n.text));
  while (taken.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}
