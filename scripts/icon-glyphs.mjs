// Writes src/ui/glyphs.{material,fluent}.json: the toolbar glyphs listed in
// design/icons/glyphs.json, taken from Google's Material Symbols (Android) and
// Microsoft's Fluent System Icons (Windows). The packages are large, so they
// are fetched only for this step:
//   ./scripts/icons.sh glyphs
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const modules = process.argv[2] ?? path.join(root, "node_modules");
const map = JSON.parse(fs.readFileSync(path.join(root, "design/icons/glyphs.json"), "utf8"));
const file = {
  material: (n) => path.join(modules, "@material-symbols/svg-400/rounded", `${n}.svg`),
  fluent: (n) => path.join(modules, "@fluentui/svg-icons/icons", `${n}_24_regular.svg`),
};
let missing = 0;
for (const [i, set] of ["material", "fluent"].entries()) {
  const out = {};
  for (const [name, names] of Object.entries(map)) {
    if (!names[i]) continue; // no good match, so the app keeps its own icon
    const f = file[set](names[i]);
    if (!fs.existsSync(f)) {
      console.error(`${set} has no "${names[i]}" (for ${name})`);
      missing++;
      continue;
    }
    out[name] = [...fs.readFileSync(f, "utf8").matchAll(/ d="([^"]+)"/g)].map((m) => m[1]).join("");
  }
  fs.writeFileSync(path.join(root, `src/ui/glyphs.${set}.json`), `${JSON.stringify(out, null, 1)}\n`);
}
process.exit(missing ? 1 : 0);
