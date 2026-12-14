<script lang="ts" module>
  export { KIND_COLOR } from "../glyphs";
</script>

<script lang="ts">
  import type { DeviceKind } from "../../engine/network";
  import { KIND_COLOR, GLYPH } from "../glyphs";
  let { kind, size = 44, x, y, dim = false }: { kind: DeviceKind; size?: number; x?: number; y?: number; dim?: boolean } = $props();
  const id = `g${Math.random().toString(36).slice(2, 8)}`;
  const c = $derived(KIND_COLOR[kind] ?? KIND_COLOR.pc);
  const round = $derived(kind === "router" ? 20 : 10);
</script>

<svg {x} {y} width={size} height={size} viewBox="0 0 40 44" opacity={dim ? 0.45 : 1} aria-hidden="true">
  <defs>
    <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color={c[0]} />
      <stop offset="1" stop-color={c[1]} />
    </linearGradient>
  </defs>
  <rect x="2" y="3.5" width="36" height="38" rx={round} fill="rgba(0,0,0,.18)" />
  <rect x="2" y="2" width="36" height="38" rx={round} fill="url(#{id})" />
  <rect x="2.5" y="2.5" width="35" height="37" rx={round - 0.5} fill="none" stroke="rgba(255,255,255,.28)" />
  <path d={GLYPH[kind] ?? GLYPH.pc} fill="none" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" transform="translate(0 -1)" />
</svg>
