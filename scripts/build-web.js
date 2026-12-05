// The web build skips Vite's public directory because it contains MV3 files.
import { copyFileSync } from "node:fs";

for (const [source, output] of [
  ["public/icon128.png", "icon128.png"],
  ["LICENSE", "LICENSE"],
  ["THIRD-PARTY-NOTICES.md", "THIRD-PARTY-NOTICES.md"],
]) {
  copyFileSync(
    new URL(`../${source}`, import.meta.url),
    new URL(`../out/${output}`, import.meta.url)
  );
}
