import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { analyzeDist, staticImports } from "../../scripts/check-chunk-laziness.mjs";

// #362: the lazy vendor chunks are lazy by contract, and DESIGN.md states it —
// so the invariant is tested here against synthetic dist trees, not just stated
// and left to the build gate's honesty. The gate itself runs on the real dist/
// inside build:chrome.

let root;

const buildDist = (entries, chunks) => {
  root = mkdtempSync(join(tmpdir(), "chunk-laziness-"));
  mkdirSync(join(root, "dist", "assets"), { recursive: true });
  for (const [name, html] of Object.entries(entries)) {
    writeFileSync(join(root, "dist", name), html);
  }
  for (const [name, source] of Object.entries(chunks)) {
    writeFileSync(join(root, "dist", name), source);
  }
  return join(root, "dist");
};

afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
  root = null;
});

describe("check-chunk-laziness (#362)", () => {
  it("reads the static edges of a built chunk, masking dynamic imports", () => {
    const source = [
      'import"./assets/react-vendor-1.js";',
      'import{e as t}from"./assets/LocaleProvider-2.js";',
      'export{a}from"./assets/b-3.js";',
      'const load = () => import("./assets/ai-vendor-4.js");',
      'const lazy = () => import(\n  "./assets/three-5.js"\n);',
    ].join("\n");

    expect(staticImports(source)).toEqual([
      "./assets/react-vendor-1.js",
      "./assets/LocaleProvider-2.js",
      "./assets/b-3.js",
    ]);
  });

  it("passes when the lazy chunks are reached only through dynamic imports", () => {
    const dist = buildDist(
      {
        "index.html": `<script type="module" crossorigin src="./assets/main-1.js"></script>
          <link rel="modulepreload" href="./assets/react-vendor-2.js">
          <link rel="modulepreload" href="./assets/LocaleProvider-3.js">`,
        "popup.html": `<script type="module" crossorigin src="./assets/popup-4.js"></script>
          <link rel="modulepreload" href="./assets/react-vendor-2.js">`,
      },
      {
        "assets/main-1.js":
          'import"./react-vendor-2.js";import"./LocaleProvider-3.js";import"./firebaseStore-6.js";import"./brand-mark-7.js";',
        "assets/popup-4.js": 'import"./react-vendor-2.js";import"./LocaleProvider-3.js";',
        "assets/react-vendor-2.js": "export default null;",
        "assets/LocaleProvider-3.js":
          'import"./react-vendor-2.js";const load=()=>import("./ai-vendor-4.js");',
        "assets/firebaseStore-6.js":
          'const openAuth = () => import("./firebase-auth-8.js");\nconst scene = () => import("./three-5.js");',
        "assets/brand-mark-7.js": 'const scene = () => import("./three-5.js");',
        "assets/ai-vendor-4.js": "export default null;",
        "assets/three-5.js": "export default null;",
        "assets/firebase-auth-8.js": "export default null;",
      }
    );

    expect(analyzeDist(dist)).toEqual({ violations: [] });
  });

  it("fails when the entry HTML itself preloads a lazy chunk", () => {
    const dist = buildDist(
      {
        "index.html": `<script type="module" crossorigin src="./assets/main-1.js"></script>
          <link rel="modulepreload" href="./assets/ai-vendor-4.js">`,
        "popup.html": `<script type="module" crossorigin src="./assets/popup-4.js"></script>`,
      },
      {
        "assets/main-1.js": "export default null;",
        "assets/popup-4.js": "export default null;",
        "assets/ai-vendor-4.js": "export default null;",
      }
    );

    const { violations } = analyzeDist(dist);
    expect(violations).toEqual(["index.html: statically reaches ai-vendor-4.js"]);
  });

  it("reads HTML tags regardless of case, as the spec allows", () => {
    // CodeQL's bad-html-filtering-regexp nit (#362): HTML tag and attribute
    // names are case-insensitive, so the gate must not lean on Vite's output
    // happening to be lowercase.
    const dist = buildDist(
      {
        "index.html": `<SCRIPT TYPE="module" CROSSORIGIN SRC="./assets/main-1.js"></SCRIPT>
          <LINK REL="modulepreload" HREF="./assets/ai-vendor-4.js">`,
        "popup.html": `<SCRIPT TYPE="module" SRC="./assets/popup-4.js"></SCRIPT>`,
      },
      {
        "assets/main-1.js": "export default null;",
        "assets/popup-4.js": "export default null;",
        "assets/ai-vendor-4.js": "export default null;",
      }
    );

    const { violations } = analyzeDist(dist);
    expect(violations).toEqual(["index.html: statically reaches ai-vendor-4.js"]);
  });

  it("fails when a statically imported chunk imports a lazy chunk", () => {
    const dist = buildDist(
      {
        "index.html": `<script type="module" crossorigin src="./assets/main-1.js"></script>`,
        "popup.html": `<script type="module" crossorigin src="./assets/popup-4.js"></script>`,
      },
      {
        "assets/main-1.js": 'import"./LocaleProvider-3.js";',
        "assets/popup-4.js": "export default null;",
        // The #362 repro: the shared chunk's CJS interop helper anchored
        // ai-vendor, and both entries inherited the edge through it.
        "assets/LocaleProvider-3.js": 'import"./ai-vendor-4.js";',
        "assets/ai-vendor-4.js": "export default null;",
      }
    );

    const { violations } = analyzeDist(dist);
    expect(violations).toEqual(["index.html: statically reaches ai-vendor-4.js"]);
  });

  it("fails when a static chain crosses a lazy chunk through re-exports", () => {
    const dist = buildDist(
      {
        "index.html": `<script type="module" crossorigin src="./assets/main-1.js"></script>`,
        "popup.html": `<script type="module" crossorigin src="./assets/popup-4.js"></script>`,
      },
      {
        "assets/main-1.js": 'import"./LocaleProvider-3.js";',
        "assets/popup-4.js": "export default null;",
        "assets/LocaleProvider-3.js": 'export{vendor}from"./ai-vendor-4.js";',
        "assets/ai-vendor-4.js": "export default null;",
      }
    );

    const { violations } = analyzeDist(dist);
    expect(violations).toEqual(["index.html: statically reaches ai-vendor-4.js"]);
  });

  it("names a missing chunk file rather than silently walking past it", () => {
    const dist = buildDist(
      {
        "index.html": `<script type="module" crossorigin src="./assets/main-1.js"></script>`,
        "popup.html": `<script type="module" crossorigin src="./assets/popup-4.js"></script>`,
      },
      { "assets/popup-4.js": "export default null;" }
    );

    const { violations } = analyzeDist(dist);
    expect(violations).toEqual(["index.html: references missing chunk assets/main-1.js"]);
  });
});
