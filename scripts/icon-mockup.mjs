// Writes design/mockup/index.html: every app icon concept on the real tile, at
// full and small sizes, on light, dark and colored backgrounds.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { render, tile } from "./icon-tile.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { appIcon } = JSON.parse(fs.readFileSync(path.join(root, "design/mockup/mockup.json"), "utf8"));
const uri = (png) => `data:image/png;base64,${png.toString("base64")}`;

const cards = appIcon.concepts.map((c, i) => {
  const svg = tile(fs.readFileSync(path.join(root, "design/icons/concepts", `${c.id}.svg`), "utf8"));
  const small = [38, 28, 16].map((s) => `<img src="${uri(render(svg, s * 2))}" width="${s}" height="${s}" alt="">`).join("");
  return `<article${appIcon.chosen === c.id ? ' class="chosen"' : ""}>
<img class="big" src="${uri(render(svg, 440))}" width="220" height="220" alt="${c.name}">
<h2>${i + 1}. ${c.name}</h2>
<div class="sizes"><span>${small}</span><span class="dark">${small}</span><span class="color">${small}</span></div>
</article>`;
});

fs.writeFileSync(path.join(root, "design/mockup/index.html"), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>OpenPacketLab app icon concepts</title>
<style>
body{margin:0;padding:36px;background:#eef0f4;color:#1d1d1f;font:15px/1.4 -apple-system,"SF Pro Text",Inter,"Segoe UI",sans-serif}
main{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:20px;max-width:1260px;margin:auto}
article{background:#fff;border-radius:20px;padding:14px;text-align:center}
article.chosen{outline:3px solid #0a6cf0}
h2{font-size:17px;font-weight:600;margin:0 0 12px}
.big{display:block;margin:auto}
.sizes{display:flex;gap:6px}
.sizes span{flex:1;min-width:0;display:flex;align-items:center;justify-content:center;gap:3px;height:76px;border-radius:12px;background:#f2f3f6}
.sizes img{flex:none}.sizes img:nth-child(1){width:38px;height:38px}.sizes img:nth-child(2){width:28px;height:28px}
.sizes .dark{background:#17181c}.sizes .color{background:linear-gradient(135deg,#f49ac1,#4a7bdc)}
</style>
<main>${cards.join("\n")}</main></html>
`);
console.log("design/mockup/index.html");
