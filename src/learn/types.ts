// Data model for the Learn section. Lessons are plain data so they can be
// tested in Node and reused by other parts of the app (labs, cheatsheet).

/** A device drawn in a topology diagram. Kinds match DeviceGlyph. */
export type TopoKind =
  | "router" | "switch" | "l3switch" | "hub" | "pc" | "laptop" | "server" | "printer"
  | "phone" | "tablet" | "iot" | "ap" | "firewall" | "cloud";

export type Tone = "blue" | "green" | "orange" | "red" | "purple" | "teal" | "gray" | "yellow" | "pink" | "indigo";

export type Diagram =
  /** Layered stack, top to bottom (OSI, TCP/IP, encapsulation). */
  | { kind: "stack"; columns: { title?: string; layers: { label: string; sub?: string; tone?: Tone; span?: number }[] }[] }
  /** Ladder/sequence diagram: actors across the top, messages down the page. */
  | { kind: "sequence"; actors: string[]; messages: { from: number; to: number; label: string; note?: string; dashed?: boolean; tone?: Tone }[] }
  /** Header or frame layout. Each field has a relative width. */
  | { kind: "fields"; rows: { label?: string; fields: { label: string; size?: string; w: number; tone?: Tone }[] }[]; note?: string }
  /** Topology: devices on a 0-100 x 0-60 grid, links between them. */
  | {
      kind: "topo";
      height?: number;
      nodes: { id: string; kind: TopoKind; x: number; y: number; label?: string; sub?: string }[];
      links: { a: string; b: string; label?: string; tone?: Tone; dashed?: boolean; blocked?: boolean; width?: number; aLabel?: string; bLabel?: string }[];
      zones?: { x: number; y: number; w: number; h: number; label: string; tone?: Tone }[];
    }
  /** Vertical or horizontal list of steps joined by arrows. */
  | { kind: "flow"; steps: { label: string; sub?: string; tone?: Tone }[]; horizontal?: boolean; loop?: string }
  /** Binary view of an address split into network and host bits. */
  | { kind: "bits"; address: string; prefix: number; label?: string }
  /** Ranges along a line, like Wi-Fi channels or a number line. */
  | { kind: "spectrum"; title?: string; min: number; max: number; unit?: string; bands: { from: number; to: number; label: string; tone?: Tone; row?: number }[]; ticks?: number[] }
  /** Side-by-side comparison cards. */
  | { kind: "compare"; items: { title: string; tone?: Tone; points: string[] }[] };

export type Block =
  | { t: "p"; text: string }
  | { t: "h"; text: string }
  | { t: "list"; items: string[]; ordered?: boolean }
  | { t: "table"; head: string[]; rows: string[][]; caption?: string }
  | { t: "diagram"; d: Diagram; caption?: string }
  | { t: "callout"; kind: "tip" | "exam" | "warn" | "cisco"; text: string }
  | { t: "code"; text: string; caption?: string };

export interface QuizQuestion {
  q: string;
  choices: string[];
  /** Index into choices. */
  answer: number;
  why: string;
}

export type Track = "Network+" | "CCNA";

export interface Lesson {
  id: string;
  title: string;
  summary: string;
  tracks: Track[];
  /** Exam objective references, e.g. "N10-009 1.1", "200-301 1.1". */
  objectives?: string[];
  minutes: number;
  blocks: Block[];
  terms?: { term: string; def: string }[];
  quiz?: QuizQuestion[];
  /** Sample lab ids (SAMPLES in src/ui/samples.ts). Missing ids are hidden. */
  labs?: string[];
  /** Cheatsheet entry ids. Missing ids are hidden. */
  commands?: string[];
  /** Other lesson ids. */
  related?: string[];
}

export interface Module {
  id: string;
  title: string;
  blurb: string;
  icon: string;
  lessons: Lesson[];
}
