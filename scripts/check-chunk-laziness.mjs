// #362: the lazy vendor chunks are lazy by contract — DESIGN.md's "startup
// never parses it" for the AI SDK, and the same shape for three.js and the
// Firebase packages, which nothing statically imports either. #362 proved the
// contract can rot silently: the object-form manualChunks anchored Rollup's
// CommonJS interop helper at the top of ai-vendor, the shared chunk imported
// it, and both entry points shipped a modulepreload for 795 KB the popup
// never calls — while every comment still said the chunk was on-demand.
//
// This gate reads the built dist/ and fails when a lazy vendor chunk is
// statically reachable from an entry: referenced directly in the entry HTML
// (script/modulepreload) or reached through a chain of static `import` /
// `export … from` edges. A dynamic `import("./…")` is the only allowed edge —
// that is the whole point of the lazy chunks. build:chrome runs it after the
// Vite build, so the invariant is tested rather than stated.

import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// The chunks that must never load at startup. react-vendor is deliberately
// absent — the entries import React statically by design.
export const LAZY_CHUNKS = [
  "ai-vendor",
  "three",
  "firebase-app",
  "firebase-auth",
  "firebase-firestore",
];

const ENTRIES = ["index.html", "popup.html"];

const lazyChunkPattern = (name) => new RegExp(`^${name}-[A-Za-z0-9_-]+\\.js$`, "u");

// Every chunk the entry HTML pulls eagerly: script tags with a module type and
// modulepreload links. A lazy chunk named here is already too much. The HTML
// tag and attribute patterns are case-insensitive (CodeQL, bad-html-filtering-
// regexp): HTML is case-insensitive by spec, and the gate must not depend on
// Vite's own output happening to be lowercase.
function htmlChunkRefs(html) {
  const refs = [];
  for (const tag of html.matchAll(/<script\b[^>]*>/giu)) {
    const tagText = tag[0];
    if (!/type\s*=\s*["']module["']/iu.test(tagText)) continue;
    const src = tagText.match(/\bsrc\s*=\s*["']([^"']+)["']/iu);
    if (src) refs.push(src[1]);
  }
  for (const tag of html.matchAll(/<link\b[^>]*>/giu)) {
    const tagText = tag[0];
    if (!/rel\s*=\s*["']modulepreload["']/iu.test(tagText)) continue;
    const href = tagText.match(/\bhref\s*=\s*["']([^"']+)["']/iu);
    if (href) refs.push(href[1]);
  }
  return refs;
}

// Static import edges of a built chunk, with dynamic imports masked first so
// an `import("./lazy.js")` is never read as the static `import "./lazy.js"`.
// Re-exports (`export … from "./x.js"`) are static edges too.
export function staticImports(source) {
  const masked = source.replace(
    /import\(\s*(["'])((?:\.\/|\.\.\/)[^"']+)\1\s*\)/gu,
    "DYNAMIC_IMPORT"
  );
  const edges = [];
  for (const match of masked.matchAll(
    /(?:^|[^\w$])(?:import|from)\s*(["'])((?:\.\/|\.\.\/)[^"']+)\1/gu
  )) {
    edges.push(match[2]);
  }
  return edges;
}

/**
 * Walk the static import graph from both entries' chunks and collect every
 * lazy vendor chunk it reaches, with the edge chain that reaches it.
 *
 * @param {string} distDir The built dist/ directory.
 * @returns {{ violations: string[] }} Empty when every lazy chunk is lazy.
 */
export function analyzeDist(distDir) {
  const violations = [];
  const isLazy = (file) =>
    LAZY_CHUNKS.some((name) => lazyChunkPattern(name).test(path.basename(file)));

  for (const entry of ENTRIES) {
    const htmlPath = path.join(distDir, entry);
    const queue = htmlChunkRefs(fs.readFileSync(htmlPath, "utf8")).map((ref) =>
      path.normalize(ref.replace(/^\.\//u, ""))
    );
    const visited = new Set();
    while (queue.length > 0) {
      const current = queue.shift();
      if (visited.has(current)) continue;
      visited.add(current);
      const resolved = path.join(distDir, current);
      if (isLazy(current)) {
        violations.push(`${entry}: statically reaches ${path.basename(current)}`);
        continue;
      }
      if (!fs.existsSync(resolved)) {
        violations.push(`${entry}: references missing chunk ${current}`);
        continue;
      }
      for (const edge of staticImports(fs.readFileSync(resolved, "utf8"))) {
        queue.push(path.normalize(path.join(path.dirname(current), edge)));
      }
    }
  }
  return { violations };
}

function main() {
  const distDir = path.resolve(__dirname, "../dist");
  if (!fs.existsSync(path.join(distDir, "index.html"))) {
    console.error(`chunk-laziness: no build output at ${distDir} — run vite build first.`);
    process.exitCode = 1;
    return;
  }
  const { violations } = analyzeDist(distDir);
  if (violations.length > 0) {
    console.error(
      [
        "chunk-laziness: a lazy vendor chunk is statically reachable from an entry.",
        // DESIGN.md's LLM boundary states the invariant this enforces.
        "Startup must not parse ai-vendor, three, or the Firebase chunks — they are",
        "load-on-demand; a dynamic import() is the only edge an entry may have to them.",
        "",
        ...violations.map((line) => `  - ${line}`),
        "",
        "The usual cause is a static import of a lazy package in reachable code, or a",
        "shared helper synthesized into the lazy chunk. Check vite.config.js manualChunks.",
      ].join("\n")
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `Chunk laziness OK: ${LAZY_CHUNKS.join(", ")} are not statically reachable from either entry.`
  );
}

// The test imports analyzeDist; running a build gate on import would fail the
// suite's dist-less environment, so main() only fires when executed directly.
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main();
}
