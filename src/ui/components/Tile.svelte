<script lang="ts" module>
  // Section icons: a white glyph on a small colored squircle, one color per
  // section everywhere in the app.
  const SECTIONS = {
    appearance: { icon: "palette", from: "#5ac8ff", to: "#0a6cf0" },
    simulation: { icon: "play", from: "#c79bff", to: "#7a35e0" },
    backups: { icon: "history", from: "#6fe39a", to: "#12a150" },
    sync: { icon: "refresh", from: "#66e0e6", to: "#0c8fa8" },
    about: { icon: "info", from: "#b4bac6", to: "#6b7280" },
    project: { icon: "folder", from: "#8fa2ff", to: "#3f4fe0" },
    learn: { icon: "graduation", from: "#ffc057", to: "#f07a0a" },
    cheatsheet: { icon: "terminal", from: "#6b7385", to: "#23272f" },
    design: { icon: "layers", from: "#ff94bd", to: "#e8306f" },
    image: { icon: "photo", from: "#ff9d85", to: "#ea4a2c" },
    import: { icon: "download", from: "#8fa2ff", to: "#3f4fe0" },
    shortcuts: { icon: "keyboard", from: "#b4bac6", to: "#6b7280" },
    security: { icon: "lock", from: "#ff9d85", to: "#ea4a2c" },
  };
  export type Section = keyof typeof SECTIONS;
</script>

<script lang="ts">
  import Icon from "./Icon.svelte";
  let { section, icon, size = 22 }: { section: Section; icon?: string; size?: number } = $props();
  const s = $derived(SECTIONS[section]);
</script>

<span class="tile" data-section={section} style="width:{size}px;height:{size}px;--from:{s.from};--to:{s.to}" aria-hidden="true">
  <Icon name={icon ?? s.icon} size={Math.round(size * 0.64)} stroke={2} />
</span>

<style>
  .tile {
    display: inline-grid;
    place-items: center;
    flex: none;
    color: #fff;
    background: linear-gradient(var(--from), var(--to));
    border-radius: 26%;
    box-shadow:
      inset 0 0.5px 0 rgba(255, 255, 255, 0.55),
      inset 0 0 0 0.5px rgba(0, 0, 0, 0.08),
      0 1px 2px rgba(0, 0, 0, 0.22);
  }
  .tile :global(svg) {
    filter: drop-shadow(0 0.5px 0.5px rgba(0, 0, 0, 0.25));
  }
  @supports (corner-shape: squircle) {
    .tile {
      corner-shape: squircle;
      border-radius: 44%;
    }
  }
</style>
