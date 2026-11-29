---
"bookmarkit": patch
---

The AI SDK chunk no longer loads at startup. `manualChunks`'s object form anchored Rollup's shared CommonJS interop helper at the top of `ai-vendor`, so the shared chunk statically depended on it and both entry points shipped a `modulepreload` for 795 KB the quick-add popup never calls. `vite.config.js` now uses the function form, keeping `ai-vendor`, `three`, and the Firebase chunks reachable only through their dynamic imports, and a new build gate (`scripts/check-chunk-laziness.mjs`, run by `build:chrome`) fails the build if a lazy chunk becomes statically reachable from an entry again.
