<script lang="ts">
  import type { Diagram, DNode, Tone } from "../../cheatsheet/types";
  import DeviceGlyph from "./DeviceGlyph.svelte";

  let { d }: { d: Diagram } = $props();

  const W = 640;
  const uid = `cd${Math.random().toString(36).slice(2, 8)}`;
  const TONES: Tone[] = ["blue", "green", "orange", "red", "purple", "teal", "gray", "pink", "indigo"];
  const color = (t?: Tone) => (t === "blue" || !t ? "var(--accent)" : t === "gray" ? "var(--secondary)" : `var(--${t})`);
  const textW = (s: string, px = 6.4) => s.length * px;

  // ---------------------------------------------------------- sequence layout
  const seqX = (i: number, n: number) => (n === 1 ? W / 2 : 70 + (i * (W - 140)) / (n - 1));
  const seqCol = $derived(new Map(d.nodes.map((n, i) => [n.id, seqX(i, d.nodes.length)])));
  const ROW = 32;
  const SEQ_TOP = 96;
  const seqH = $derived(SEQ_TOP + (d.steps?.length ?? 0) * ROW + 6);

  // ---------------------------------------------------------- topology layout
  const topoH = $derived(Math.max(150, (d.height ?? 46) * 2.7));
  const px = (n: DNode) => 50 + ((n.x ?? 50) / 100) * (W - 100);
  const py = (n: DNode) => 26 + ((n.y ?? 50) / 100) * (topoH - 76);
  const node = (id: string) => d.nodes.find((n) => n.id === id)!;
  const boxW = (n: DNode) => Math.max(textW(n.label, 7.2), textW(n.sub ?? "", 6.2)) + 24;
</script>

<figure class="dia">
  {#if d.layout === "seq"}
    <svg viewBox="0 0 {W} {seqH}" role="img" aria-label={d.caption}>
      <defs>
        {#each TONES as t}
          <marker id="{uid}-{t}" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0L10 5L0 10z" fill={color(t)} />
          </marker>
        {/each}
      </defs>
      {#each d.nodes as n, i}
        {@const x = seqX(i, d.nodes.length)}
        <line x1={x} y1="72" x2={x} y2={seqH - 4} class="life" />
        {#if n.kind === "box"}
          <rect x={x - 40} y="6" width="80" height="34" rx="8" class="box" style="stroke:{color(n.tone)}" />
        {:else}
          <DeviceGlyph kind={n.kind} size={36} x={x - 18} y={2} />
        {/if}
        <text x={x} y="54" class="nl">{n.label}</text>
        {#if n.sub}<text x={x} y="67" class="ns">{n.sub}</text>{/if}
      {/each}
      {#each d.steps ?? [] as s, i}
        {@const y = SEQ_TOP + i * ROW}
        {@const x1 = seqCol.get(s.from)!}
        {@const x2 = seqCol.get(s.to)!}
        {#if s.from === s.to}
          <rect x={x1 - 6} y={y - 9} width="12" height="18" rx="3" fill={color(s.tone)} opacity="0.35" />
          <text x={x1 + 14} y={y + 4} class="sl left" style="fill:{color(s.tone)}">{s.label}</text>
        {:else}
          {@const dir = x2 > x1 ? 1 : -1}
          {@const end = s.lost ? x1 + (x2 - x1) * 0.7 : x2 - dir * 4}
          <line x1={x1 + dir * 4} y1={y} x2={end} y2={y} stroke={color(s.tone)} stroke-width="1.8" stroke-dasharray={s.dashed ? "5 4" : undefined} marker-end={s.lost ? undefined : `url(#${uid}-${s.tone ?? "blue"})`} />
          {#if s.lost}
            <path d="M{end - 5} {y - 5}l10 10M{end + 5} {y - 5}l-10 10" stroke="var(--red)" stroke-width="2.2" stroke-linecap="round" />
          {/if}
          <text x={(x1 + x2) / 2} y={y - 6} class="sl">{s.label}</text>
        {/if}
      {/each}
    </svg>
  {:else}
    <svg viewBox="0 0 {W} {topoH}" role="img" aria-label={d.caption}>
      <defs>
        <marker id="{uid}-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="6" markerHeight="6" orient="auto"><path d="M0 0L10 5L0 10z" fill="var(--secondary)" /></marker>
      </defs>
      {#each d.links ?? [] as l}
        {@const a = node(l.a)}
        {@const b = node(l.b)}
        {@const x1 = px(a)}
        {@const y1 = py(a)}
        {@const x2 = px(b)}
        {@const y2 = py(b)}
        {@const mx = (x1 + x2) / 2}
        {@const my = (y1 + y2) / 2}
        <line {x1} {y1} {x2} {y2} stroke={color(l.tone)} stroke-width={l.thick ? 5 : 2.2} stroke-dasharray={l.dashed ? "6 5" : undefined} stroke-linecap="round" opacity={l.thick ? 0.85 : 1} />
        {#if l.blocked}
          <path d="M{mx - 7} {my - 7}l14 14M{mx + 7} {my - 7}l-14 14" stroke="var(--red)" stroke-width="3" stroke-linecap="round" />
        {/if}
        {#if l.label}<text x={mx} y={my - (l.blocked ? 13 : 7)} class="ll">{l.label}</text>{/if}
        {#if l.aLabel}<text x={x1 + (x2 - x1) * 0.3} y={y1 + (y2 - y1) * 0.3 + 14} class="pl">{l.aLabel}</text>{/if}
        {#if l.bLabel}<text x={x1 + (x2 - x1) * 0.7} y={y1 + (y2 - y1) * 0.7 + 14} class="pl">{l.bLabel}</text>{/if}
      {/each}
      {#each d.nodes as n}
        {@const x = px(n)}
        {@const y = py(n)}
        {#if n.kind === "box"}
          {@const w = boxW(n)}
          <rect x={x - w / 2} y={y - (n.sub ? 18 : 13)} width={w} height={n.sub ? 36 : 26} rx="8" class="box" style="stroke:{color(n.tone)}" />
          <text x={x} y={y + (n.sub ? -2 : 4)} class="bl" style="fill:{color(n.tone)}">{n.label}</text>
          {#if n.sub}<text x={x} y={y + 12} class="ns">{n.sub}</text>{/if}
        {:else}
          <DeviceGlyph kind={n.kind} size={38} x={x - 19} y={y - 21} />
          <text x={x} y={y + 30} class="nl" style={n.tone ? `fill:${color(n.tone)}` : ""}>{n.label}</text>
          {#if n.sub}<text x={x} y={y + 43} class="ns">{n.sub}</text>{/if}
        {/if}
      {/each}
    </svg>
  {/if}
  <figcaption>{d.caption}</figcaption>
</figure>

<style>
  .dia {
    margin: 0;
    background: var(--elevated);
    border-radius: var(--r-md);
    box-shadow: var(--shadow-sm);
    padding: 10px 12px 12px;
  }
  svg {
    display: block;
    width: 100%;
    height: auto;
    overflow: visible;
  }
  text {
    font-family: var(--font);
    text-anchor: middle;
    paint-order: stroke;
    stroke: var(--elevated);
    stroke-width: 4px;
    stroke-linejoin: round;
  }
  .nl {
    font-size: 12px;
    font-weight: 600;
    fill: var(--label);
  }
  .ns {
    font-size: 10px;
    fill: var(--secondary);
    font-family: var(--mono);
  }
  .sl {
    font-size: 11px;
    fill: var(--label);
  }
  .sl.left {
    text-anchor: start;
  }
  .ll {
    font-size: 11px;
    fill: var(--label);
    font-weight: 500;
  }
  .pl {
    font-size: 10px;
    fill: var(--secondary);
    font-family: var(--mono);
  }
  .bl {
    font-size: 11.5px;
    font-family: var(--mono);
    font-weight: 600;
  }
  .life {
    stroke: var(--separator);
    stroke-width: 1.5;
    stroke-dasharray: 3 4;
  }
  .box {
    fill: var(--surface-solid);
    stroke-width: 1.5;
  }
  figcaption {
    font-size: 12px;
    color: var(--secondary);
    margin-top: 6px;
    line-height: 1.45;
  }
</style>
