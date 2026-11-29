import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const __dirname = dirname(fileURLToPath(import.meta.url));

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const config = {
    plugins: [react()],
    // Chrome extensions require relative asset paths so that
    // chrome-extension:// URLs resolve correctly. './' turns all
    // /assets/... references into ./assets/... and removes the
    // crossorigin attribute that breaks dynamic chunk loading in MV3.
    base: "./",
    build: {
      sourcemap: mode === "development",
      minify: mode !== "development",
      rollupOptions: {
        // #51: two entry points — the full app and the toolbar popup. Both are built
        // by Vite so the popup gets the same hashed/bundled assets as the app.
        input: {
          main: resolve(__dirname, "index.html"),
          popup: resolve(__dirname, "popup.html"),
        },
        output: {
          manualChunks: {
            // React runtime — stable, cache-friendly. 'react-dom/client' is a distinct
            // module id from 'react-dom'; without it listed, the react-dom runtime lands
            // in whichever shared chunk Rollup synthesizes instead of here.
            "react-vendor": ["react", "react-dom", "react-dom/client"],
            // Firebase split by sub-package so each chunk stays under 500 kB.
            // #369: the store signs in through 'firebase/auth/web-extension',
            // which is a distinct module id from 'firebase/auth' — the same
            // trap as 'react-dom' vs 'react-dom/client' above — so both are
            // named or the auth runtime would land in a synthesized chunk.
            "firebase-app": ["firebase/app"],
            "firebase-auth": ["firebase/auth", "firebase/auth/web-extension"],
            "firebase-firestore": ["firebase/firestore"],
            // three.js is only reachable through dynamic imports (the 3D brand
            // mark and empty-state stack), so this chunk never loads with the app
            // or the popup — naming it keeps it out of the synthesized chunks.
            three: ["three"],
            // #224 joins three.js in the load-on-demand club: the whole AI SDK
            // layer — core, provider packages, and the zod runtime they validate
            // against — is reachable only through llm/aiVendor.js's dynamic
            // import, so this chunk never loads at startup. Naming it keeps it
            // out of the synthesized chunks and its cost visible in build logs.
            "ai-vendor": [
              "ai",
              "zod",
              "@ai-sdk/google",
              "@ai-sdk/openai",
              "@ai-sdk/openai-compatible",
            ],
          },
        },
      },
    },
  };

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
