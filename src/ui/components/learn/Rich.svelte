<script lang="ts" module>
  export type Tok = { k: "t" | "b" | "c"; v: string };
  /** Tiny inline markup: **bold** and `code`. Everything else is plain text. */
  export function tokens(text: string): Tok[] {
    const out: Tok[] = [];
    const re = /\*\*(.+?)\*\*|`([^`]+)`/g;
    let last = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text))) {
      if (m.index > last) out.push({ k: "t", v: text.slice(last, m.index) });
      out.push(m[1] !== undefined ? { k: "b", v: m[1] } : { k: "c", v: m[2] });
      last = re.lastIndex;
    }
    if (last < text.length) out.push({ k: "t", v: text.slice(last) });
    return out;
  }
</script>

<script lang="ts">
  let { text }: { text: string } = $props();
  const toks = $derived(tokens(text));
</script>

{#each toks as t}{#if t.k === "b"}<strong>{t.v}</strong>{:else if t.k === "c"}<code>{t.v}</code>{:else}{t.v}{/if}{/each}
