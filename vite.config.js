import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const web = mode === "web";
  const config = {
    plugins: [react()],
    // Chrome extensions require relative asset paths so that
    // chrome-extension:// URLs resolve correctly. './' turns all
    // /assets/... references into ./assets/... and removes the
    // crossorigin attribute that breaks dynamic chunk loading in MV3.
    base: "./",
    build: {
      ...(web && { outDir: "out", copyPublicDir: false }),
      sourcemap: mode === "development",
      minify: mode !== "development",
      rollupOptions: {
        // #51: two entry points — the full app and the toolbar popup. Both are built
        // by Vite so the popup gets the same hashed/bundled assets as the app.
        input: {
          main: resolve(__dirname, "index.html"),
          ...(!web && { popup: resolve(__dirname, "popup.html") }),
        },
        output: {
          // #362: the function form, not the object form. The object form pins
          // the listed module ids only, and Rollup's CommonJS interop helper
          // (getDefaultExportFromCjs) was synthesized at the top of ai-vendor —
          // the shared chunk's JSX runtime imports it, so the shared chunk
          // statically depended on ai-vendor and both entries inherited a
          // modulepreload for 795 KB the popup never calls. Returning
          // undefined for everything else keeps shared helpers in the
          // synthesized chunks; scripts/check-chunk-laziness.mjs, run by
          // build:chrome, fails the build if a lazy chunk ever becomes
          // statically reachable from an entry again.
          manualChunks(id) {
            // Whole packages by path: a package's internals follow its entry
            // into the named chunk, which is where the object form's ids put
            // them anyway. Everything unlisted stays undefined.
            const packages = [
              // React runtime — stable, cache-friendly. Matching the react-dom
              // directory puts 'react-dom' and 'react-dom/client' (distinct
              // module ids of one package) in the same vendor chunk.
              ["react-vendor", /node_modules\/(?:react|react-dom|scheduler)\//u],
              // Firebase split by sub-package so each chunk stays under 500 kB.
              // The @firebase/* internals follow the firebase/* entry that
              // imports them. #369 signs in through firebase/auth/web-extension,
              // which lives in the same auth package as firebase/auth.
              ["firebase-app", /node_modules\/(?:@firebase\/app|firebase\/app)\//u],
              ["firebase-auth", /node_modules\/(?:@firebase\/auth|firebase\/auth)\//u],
              [
                "firebase-firestore",
                /node_modules\/(?:@firebase\/firestore|firebase\/firestore)\//u,
              ],
              // three.js is only reachable through dynamic imports (the 3D brand
              // mark and empty-state stack) — naming it keeps its cost visible
              // in build logs and out of the synthesized chunks.
              ["three", /node_modules\/three\//u],
              // #224 puts the whole AI SDK layer — core, provider packages, and
              // the zod runtime they validate against — in a chunk reachable
              // only through llm/aiVendor.js's dynamic import.
              ["ai-vendor", /node_modules\/(?:ai|zod|@ai-sdk\/[^/]+)\//u],
            ];
            for (const [chunk, pattern] of packages) {
              if (pattern.test(id)) return chunk;
            }
            return undefined;
          },
        },
      },
    },
  };

  if (web) return config;

  // #369: Firebase mode is wired at build time from the gitignored .env.local
  // (never committed — AGENTS.md forbids real provider configuration in the
  // repository). Each define lands only when its variable is set, so the
  // hook's typeof guards stay live and a build without .env.local — with no
  // define block at all — is byte-for-byte the local-only build it has always
  // been. Every value must be a string: define replacements are spliced into
  // the bundle as-is. VITE_FIREBASE_CONFIG is already JSON text, so it takes
  // exactly one stringify — a second one makes JSON.parse hand back a string
  // whose apiKey is undefined and sign-in dies with auth/invalid-api-key.
  const env = loadEnv(mode, __dirname);
  const defines = {};
  if (env.VITE_USE_FIREBASE === "true") defines.__use_firebase__ = JSON.stringify(true);
  if (env.VITE_FIREBASE_CONFIG) {
    defines.__firebase_config = JSON.stringify(env.VITE_FIREBASE_CONFIG);
  }
  if (env.VITE_FIREBASE_APP_ID) defines.__app_id = JSON.stringify(env.VITE_FIREBASE_APP_ID);
  if (env.VITE_FIREBASE_AUTH_TOKEN) {
    defines.__initial_auth_token = JSON.stringify(env.VITE_FIREBASE_AUTH_TOKEN);
  }
  if (env.VITE_USE_FIREBASE === "true" && !defines.__firebase_config) {
    console.warn(
      "VITE_USE_FIREBASE is set but VITE_FIREBASE_CONFIG is not — " +
        "the Firebase store will refuse to open. See README, Firebase (optional)."
    );
  }
  if (Object.keys(defines).length > 0) config.define = defines;

  return config;
});
