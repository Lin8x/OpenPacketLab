<script lang="ts" module>
  import type { Tone } from "../../../learn/types";

  // Diagram colors follow the system palette in styles.css so they work in light and dark.
  const TONE: Record<Tone, string> = {
    blue: "var(--accent)",
    green: "var(--green)",
    orange: "var(--orange)",
    red: "var(--red)",
    purple: "var(--purple)",
    teal: "var(--teal)",
    gray: "var(--gray)",
    yellow: "var(--yellow)",
    pink: "var(--pink)",
    indigo: "var(--indigo)",
  };
  export function tone(t?: Tone) {
    return TONE[t ?? "blue"];
  }

  /** Splits text into at most two lines of roughly `max` characters. */
  export function wrap(text: string, max: number): string[] {
    if (text.length <= max) return [text];
    const words = text.split(" ");
    let a = "";
    let i = 0;
    while (i < words.length && (a + " " + words[i]).trim().length <= max) a = (a + " " + words[i++]).trim();
    if (!a) return [text];
    return [a, words.slice(i).join(" ")];
  }

  export function ipBits(ip: string): number[] {
    const o = ip.split(".").map((x) => Number(x) & 255);
    return o.flatMap((n) => Array.from({ length: 8 }, (_, i) => (n >> (7 - i)) & 1));
  }

  export function bitsToIp(bits: number[]): string {
    const out: number[] = [];
    for (let i = 0; i < 4; i++) out.push(bits.slice(i * 8, i * 8 + 8).reduce((a, b) => a * 2 + b, 0));
    return out.join(".");
  }
</script>

<script lang="ts">
  import type { Diagram } from "../../../learn/types";
  import DeviceGlyph from "../DeviceGlyph.svelte";

  let { d }: { d: Diagram } = $props();

  // ---- topology helpers -------------------------------------------------
  const TW = 680;
  const S = TW / 100;
  function nodeAt(id: string) {
    if (d.kind !== "topo") return { x: 0, y: 0 };
    const n = d.nodes.find((x) => x.id === id);
    return n ? { x: n.x * S, y: n.y * S + 20 } : { x: 0, y: 0 };
  }
  function lerp(a: { x: number; y: number }, b: { x: number; y: number }, t: number) {
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
  }

  // ---- sequence helpers --------------------------------------------------
  const seqW = $derived(d.kind === "sequence" ? Math.max(560, d.actors.length * 150) : 0);
  function actorX(i: number) {
    if (d.kind !== "sequence") return 0;
    const m = 70;
    return d.actors.length === 1 ? seqW / 2 : m + (i * (seqW - 2 * m)) / (d.actors.length - 1);
  }

  // ---- spectrum helpers --------------------------------------------------
  const SPW = 680;
  const SPM = 24;
  function sx(v: number) {
    if (d.kind !== "spectrum") return 0;
    return SPM + ((v - d.min) / (d.max - d.min)) * (SPW - 2 * SPM);
  }
  const spRows = $derived(d.kind === "spectrum" ? Math.max(...d.bands.map((b) => b.row ?? 0)) + 1 : 0);
  const spTop = $derived(d.kind === "spectrum" && d.title ? 26 : 6);

  // ---- stack helpers -----------------------------------------------------
  const stackRows = $derived(d.kind === "stack" ? Math.max(...d.columns.map((c) => c.layers.reduce((a, l) => a + (l.span ?? 1), 0))) : 0);
  function starts(layers: { span?: number }[]) {
    let r = 0;
    return layers.map((l) => {
      const s = r;
      r += l.span ?? 1;
      return s;
    });
  }

  // ---- bits helpers ------------------------------------------------------
  const bits = $derived(d.kind === "bits" ? ipBits(d.address) : []);
  const netBits = $derived(d.kind === "bits" ? bits.map((b, i) => (i < d.prefix ? b : 0)) : []);
  const bcastBits = $derived(d.kind === "bits" ? bits.map((b, i) => (i < d.prefix ? b : 1)) : []);
  const maskBits = $derived(d.kind === "bits" ? bits.map((_, i) => (i < d.prefix ? 1 : 0)) : []);
</script>

{#if d.kind === "stack"}
  <div class="stack" style="grid-template-columns: repeat({d.columns.length}, minmax(0, 1fr)); grid-template-rows: auto repeat({stackRows}, minmax(38px, auto));">
    {#each d.columns as c, ci}
      {#if c.title}<div class="colh" style="grid-column: {ci + 1}; grid-row: 1;">{c.title}</div>{/if}
      {#each c.layers as l, li}
        {@const st = starts(c.layers)[li]}
        <div class="layer" style="--t: {tone(l.tone)}; grid-column: {ci + 1}; grid-row: {st + 2} / span {l.span ?? 1};">
          <b>{l.label}</b>{#if l.sub}<span>{l.sub}</span>{/if}
        </div>
      {/each}
    {/each}
  </div>
{:else if d.kind === "fields"}
  <div class="fields">
    {#each d.rows as r}
      <div class="frow">
        {#if r.label}<div class="flabel">{r.label}</div>{/if}
        <div class="fcells">
          {#each r.fields as f}
            <div class="fcell" style="--t: {tone(f.tone)}; flex: {f.w} 1 0;">
              <b>{f.label}</b>{#if f.size}<span>{f.size}</span>{/if}
            </div>
          {/each}
        </div>
      </div>
    {/each}
    {#if d.note}<div class="fnote">{d.note}</div>{/if}
  </div>
{:else if d.kind === "compare"}
  <div class="compare">
    {#each d.items as it}
      <div class="ccard" style="--t: {tone(it.tone)}">
        <div class="chead">{it.title}</div>
        <ul>
          {#each it.points as p}<li>{p}</li>{/each}
        </ul>
      </div>
    {/each}
  </div>
{:else if d.kind === "flow"}
  <div class="flow" class:horizontal={d.horizontal}>
    {#each d.steps as s, i}
      {#if i > 0}<div class="arrow" aria-hidden="true">{d.horizontal ? "→" : "↓"}</div>{/if}
      <div class="step" style="--t: {tone(s.tone)}">
        <b>{s.label}</b>{#if s.sub}<span>{s.sub}</span>{/if}
      </div>
    {/each}
  </div>
  {#if d.loop}<div class="loop">↺ {d.loop}</div>{/if}
{:else if d.kind === "bits"}
  <div class="bits">
    {#if d.label}<div class="blabel">{d.label}</div>{/if}
    <div class="octets">
      {#each [0, 1, 2, 3] as o}
        <div class="octet">
          <div class="cells">
            {#each bits.slice(o * 8, o * 8 + 8) as b, i}
              <span class="bit" class:net={o * 8 + i < d.prefix}>{b}</span>
            {/each}
          </div>
          <div class="dec">{d.address.split(".")[o]}</div>
        </div>
        {#if o < 3}<div class="dot">.</div>{/if}
      {/each}
    </div>
    <div class="legend">
      <span><i class="sw net"></i>Network: {d.prefix} bits</span>
      <span><i class="sw"></i>Host: {32 - d.prefix} bits</span>
    </div>
    <div class="bfacts">
      <div><span>Mask</span><b>{bitsToIp(maskBits)}</b></div>
      <div><span>Network</span><b>{bitsToIp(netBits)}/{d.prefix}</b></div>
      <div><span>Broadcast</span><b>{bitsToIp(bcastBits)}</b></div>
      <div><span>Usable hosts</span><b>{d.prefix >= 31 ? (d.prefix === 31 ? 2 : 1) : (2 ** (32 - d.prefix) - 2).toLocaleString()}</b></div>
    </div>
  </div>
{:else if d.kind === "sequence"}
  {@const h = 64 + d.messages.length * 42}
  <svg class="svg" viewBox="0 0 {seqW} {h}" role="img" aria-label="Sequence diagram">
    <defs>
      <marker id="seq-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
        <path d="M0 0L10 5L0 10z" fill="context-stroke" />
      </marker>
    </defs>
    {#each d.actors as a, i}
      {@const lines = wrap(a, 20)}
      <line x1={actorX(i)} y1={40} x2={actorX(i)} y2={h - 4} class="life" />
      <rect x={actorX(i) - 64} y={4} width={128} height={34} rx={8} class="actor" />
      {#each lines as ln, k}
        <text x={actorX(i)} y={lines.length === 1 ? 25 : 18 + k * 13} class="actor-t">{ln}</text>
      {/each}
    {/each}
    {#each d.messages as m, i}
      {@const y = 66 + i * 42}
      {@const x1 = actorX(m.from)}
      {@const x2 = actorX(m.to)}
      <line x1={x1} y1={y} x2={x2 + (x2 > x1 ? -3 : 3)} y2={y} stroke={tone(m.tone)} stroke-width="2" stroke-dasharray={m.dashed ? "5 4" : undefined} marker-end="url(#seq-arrow)" />
      <text x={(x1 + x2) / 2} y={y - 6} class="msg">{m.label}</text>
      {#if m.note}<text x={(x1 + x2) / 2} y={y + 14} class="note">{m.note}</text>{/if}
    {/each}
  </svg>
{:else if d.kind === "topo"}
  {@const hh = (d.height ?? 50) * S + 52}
  <svg class="svg" viewBox="0 0 {TW} {hh}" role="img" aria-label="Topology diagram">
    {#each d.zones ?? [] as z}
      <rect x={z.x * S} y={z.y * S + 20 - 16} width={z.w * S} height={z.h * S + 8} rx={12} fill={tone(z.tone)} fill-opacity="0.08" stroke={tone(z.tone)} stroke-opacity="0.35" stroke-dasharray="4 4" />
      <text x={z.x * S + 10} y={z.y * S + 20 - 3} class="zone">{z.label}</text>
    {/each}
    {#each d.links as l}
      {@const a = nodeAt(l.a)}
      {@const b = nodeAt(l.b)}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={l.tone ? tone(l.tone) : "var(--secondary)"} stroke-width={l.width ?? 2} stroke-dasharray={l.dashed || l.blocked ? "6 5" : undefined} stroke-linecap="round" opacity={l.blocked ? 0.6 : 1} />
      {#if l.blocked}
        {@const p = lerp(a, b, 0.72)}
        <circle cx={p.x} cy={p.y} r="6" fill="var(--orange)" stroke="var(--window)" stroke-width="2" />
      {/if}
      {#if l.label}
        {@const p = lerp(a, b, 0.5)}
        <text x={p.x} y={p.y - 7} class="link-t halo">{l.label}</text>
        <text x={p.x} y={p.y - 7} class="link-t">{l.label}</text>
      {/if}
      {#if l.aLabel}
        {@const p = lerp(a, b, 0.28)}
        <text x={p.x} y={p.y + 14} class="port-t halo">{l.aLabel}</text>
        <text x={p.x} y={p.y + 14} class="port-t">{l.aLabel}</text>
      {/if}
      {#if l.bLabel}
        {@const p = lerp(a, b, 0.72)}
        <text x={p.x} y={p.y + 16} class="port-t halo">{l.bLabel}</text>
        <text x={p.x} y={p.y + 16} class="port-t" class:warn={l.blocked}>{l.bLabel}</text>
      {/if}
    {/each}
    {#each d.nodes as n}
      {@const p = nodeAt(n.id)}
      <DeviceGlyph kind={n.kind} size={36} x={p.x - 18} y={p.y - 20} />
      {#if n.label}
        <text x={p.x} y={p.y + 30} class="node-t halo">{n.label}</text>
        <text x={p.x} y={p.y + 30} class="node-t">{n.label}</text>
      {/if}
      {#if n.sub}
        <text x={p.x} y={p.y + (n.label ? 43 : 30)} class="node-s halo">{n.sub}</text>
        <text x={p.x} y={p.y + (n.label ? 43 : 30)} class="node-s">{n.sub}</text>
      {/if}
    {/each}
  </svg>
{:else if d.kind === "spectrum"}
  {@const rowH = 50}
  {@const h = spTop + spRows * rowH + 30}
  <svg class="svg" viewBox="0 0 {SPW} {h}" role="img" aria-label={d.title ?? "Range diagram"}>
    {#if d.title}<text x={SPM} y={16} class="sp-title">{d.title}</text>{/if}
    {#each d.bands as b}
      {@const x1 = sx(b.from)}
      {@const x2 = sx(b.to)}
      {@const y = spTop + (b.row ?? 0) * rowH}
      {@const fits = x2 - x1 > b.label.length * 6.4 + 8}
      <rect x={x1} y={y} width={Math.max(2, x2 - x1)} height={26} rx={5} fill={tone(b.tone)} fill-opacity="0.22" stroke={tone(b.tone)} stroke-width="1.5" />
      {#if fits}
        <text x={(x1 + x2) / 2} y={y + 17} class="band-t">{b.label}</text>
      {:else}
        <text x={Math.min(Math.max(x1, SPM), SPW - SPM - b.label.length * 6.2)} y={y + 40} class="band-t left">{b.label}</text>
      {/if}
    {/each}
    <line x1={SPM} x2={SPW - SPM} y1={h - 26} y2={h - 26} class="axis" />
    {#each d.ticks ?? [] as t}
      <line x1={sx(t)} x2={sx(t)} y1={h - 30} y2={h - 22} class="axis" />
      <text x={sx(t)} y={h - 8} class="tick">{t.toLocaleString()}</text>
    {/each}
    {#if d.unit}<text x={SPW - SPM} y={h - 32} class="tick unit">{d.unit}</text>{/if}
  </svg>
{/if}

<style>
  /* Shared tinted-box look. --t is the tone color. */
  .layer,
  .fcell,
  .step,
  .ccard {
    --tint: color-mix(in srgb, var(--t) 14%, transparent);
    --edge: color-mix(in srgb, var(--t) 55%, transparent);
  }

  .stack {
    display: grid;
    gap: 4px 10px;
  }
  .colh {
    font-size: 11px;
    font-weight: 600;
    color: var(--secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 0 2px 2px;
  }
  .layer {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 1px;
    padding: 5px 10px;
    border-radius: 7px;
    background: var(--tint);
    border-left: 3px solid var(--t);
    min-width: 0;
  }
  .layer b {
    font-size: 12.5px;
    font-weight: 600;
  }
  .layer span,
  .fcell span,
  .step span {
    font-size: 11px;
    color: var(--secondary);
  }

  .fields {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .frow {
    display: flex;
    align-items: stretch;
    gap: 8px;
  }
  .flabel {
    width: 84px;
    flex: none;
    font-size: 11px;
    font-weight: 600;
    color: var(--secondary);
    display: flex;
    align-items: center;
  }
  .fcells {
    display: flex;
    flex: 1;
    gap: 2px;
    min-width: 0;
  }
  .fcell {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 6px 4px;
    background: var(--tint);
    border: 1px solid var(--edge);
    border-radius: 5px;
    min-width: 0;
    overflow: hidden;
  }
  .fcell b {
    font-size: 11.5px;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .fnote {
    font-size: 11.5px;
    color: var(--secondary);
    margin-top: 2px;
  }

  .compare {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
    gap: 10px;
  }
  .ccard {
    border-radius: 10px;
    border: 1px solid var(--edge);
    background: var(--elevated);
    overflow: hidden;
  }
  .chead {
    background: var(--tint);
    border-bottom: 1px solid var(--edge);
    padding: 7px 12px;
    font-weight: 600;
    font-size: 13px;
  }
  .ccard ul {
    margin: 0;
    padding: 8px 12px 10px 28px;
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .flow {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 2px;
    max-width: 560px;
    margin: 0 auto;
  }
  .flow.horizontal {
    flex-direction: row;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    max-width: none;
    gap: 4px;
  }
  .step {
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 8px 12px;
    border-radius: 8px;
    background: var(--tint);
    border: 1px solid var(--edge);
  }
  .horizontal .step {
    align-items: center;
    text-align: center;
    min-width: 90px;
    max-width: 180px;
  }
  .step b {
    font-size: 12.5px;
    font-weight: 600;
  }
  .arrow {
    color: var(--tertiary);
    text-align: center;
    font-size: 14px;
    line-height: 1;
  }
  .loop {
    text-align: center;
    font-size: 12px;
    color: var(--secondary);
    margin-top: 8px;
  }

  .bits {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
  }
  .blabel {
    font-weight: 600;
  }
  .octets {
    display: flex;
    align-items: flex-start;
    gap: 2px;
    flex-wrap: wrap;
    justify-content: center;
  }
  .octet {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 3px;
  }
  .cells {
    display: flex;
    gap: 1px;
  }
  .bit {
    width: 17px;
    height: 24px;
    display: grid;
    place-items: center;
    font: 600 12px var(--mono);
    border-radius: 3px;
    background: color-mix(in srgb, var(--green) 18%, transparent);
    color: var(--label);
  }
  .bit.net {
    background: color-mix(in srgb, var(--accent) 28%, transparent);
  }
  .dec {
    font: 600 13px var(--mono);
  }
  .dot {
    font: 700 16px var(--mono);
    padding-top: 2px;
  }
  .legend {
    display: flex;
    gap: 16px;
    font-size: 12px;
    color: var(--secondary);
  }
  .legend span {
    display: flex;
    align-items: center;
    gap: 5px;
  }
  .sw {
    width: 12px;
    height: 12px;
    border-radius: 3px;
    background: color-mix(in srgb, var(--green) 30%, transparent);
  }
  .sw.net {
    background: color-mix(in srgb, var(--accent) 40%, transparent);
  }
  .bfacts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(130px, 1fr));
    gap: 6px 14px;
    width: 100%;
    max-width: 620px;
  }
  .bfacts div {
    display: flex;
    flex-direction: column;
    background: var(--fill);
    border-radius: 7px;
    padding: 5px 9px;
  }
  .bfacts span {
    font-size: 10.5px;
    color: var(--secondary);
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .bfacts b {
    font: 600 13px var(--mono);
  }

  .svg {
    width: 100%;
    height: auto;
    display: block;
    overflow: visible;
  }
  .svg text {
    font-family: var(--font);
    text-anchor: middle;
    fill: var(--label);
  }
  .life {
    stroke: var(--separator);
    stroke-width: 1.5;
    stroke-dasharray: 4 4;
  }
  .actor {
    fill: var(--elevated);
    stroke: var(--separator);
  }
  .svg .actor-t {
    font-size: 12px;
    font-weight: 600;
  }
  .svg .msg {
    font-size: 12px;
    font-weight: 500;
  }
  .svg .note {
    font-size: 10.5px;
    fill: var(--secondary);
    font-style: italic;
  }
  .svg .zone {
    font-size: 11px;
    font-weight: 600;
    text-anchor: start;
    fill: var(--secondary);
  }
  .svg .node-t {
    font-size: 12px;
    font-weight: 600;
  }
  .svg .node-s {
    font-size: 10.5px;
    fill: var(--secondary);
  }
  .svg .link-t {
    font-size: 11px;
    font-weight: 600;
    fill: var(--secondary);
  }
  .svg .port-t {
    font-size: 10.5px;
    fill: var(--secondary);
  }
  .svg .port-t.warn {
    fill: var(--orange);
    font-weight: 700;
  }
  .svg .halo {
    stroke: var(--window);
    stroke-width: 4px;
    stroke-linejoin: round;
    fill: var(--window);
  }
  .svg .sp-title {
    font-size: 12px;
    font-weight: 600;
    text-anchor: start;
  }
  .svg .band-t {
    font-size: 11.5px;
    font-weight: 600;
  }
  .svg .band-t.left {
    text-anchor: start;
  }
  .axis {
    stroke: var(--tertiary);
    stroke-width: 1.2;
  }
  .svg .tick {
    font-size: 10.5px;
    fill: var(--secondary);
  }
  :global(html[data-width="compact"]) .flabel {
    width: 52px;
  }
  :global(html[data-width="compact"]) .fcell b {
    font-size: 10.5px;
  }
  .svg .tick.unit {
    text-anchor: end;
    font-style: italic;
  }
</style>
