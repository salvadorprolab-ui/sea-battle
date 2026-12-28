import { copyFileSync, mkdirSync, rmSync } from "node:fs";

// Only ship the browser files. Never serve the repository as an asset tree.
rmSync(".dist", { recursive: true, force: true });
mkdirSync(".dist/public", { recursive: true });
copyFileSync("index.html", ".dist/index.html");
copyFileSync("cloudflare/_headers", ".dist/_headers");
for (const file of [
  "anchor.svg",
  "water.svg",
  "sea.png",
  "style.css",
  "FONT-LICENSE.txt",
  "cyrillic.woff2",
  "latin.woff2",
  "app.js",
  "audio.js",
  "board.js",
  "capture.js",
  "rules.js",
  "ships.js",
])
  copyFileSync("public/" + file, ".dist/public/" + file);
