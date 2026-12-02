// #360 / #409: Persisted Firebase Cloud Sync connection settings. Chrome
// bookmarks stay the sole primary local store; these settings hold the optional
// Firebase web app config for the sync overlay and never a credential (the
// session is the Firebase SDK's own persisted one).
//
// Keys, via utils/extensionStorage.js (`chrome.storage.local` in the extension,
// `localStorage` fallback):
//
// - `bm_store`        the committed Firebase Cloud Sync target, promoted only
//                     after sign-in and a Firestore read succeed.
// - `bm_store_draft`  a staged connection awaiting its passwordless email link,
//                     promoted to `bm_store` on success or cleared on refusal.
//
// SDK-free so startup paints avoid importing Firebase chunks until sync runs.

import { STORE_TYPES } from "./index.js";
import { readSetting, writeSetting, dropSetting } from "../utils/extensionStorage.js";

export const STORE_SETTING_KEY = "bm_store";
export const STORE_DRAFT_KEY = "bm_store_draft";

const parseChoice = (raw) => {
  try {
    const parsed = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!parsed || typeof parsed !== "object") return null;
    if (parsed.type === STORE_TYPES.FIREBASE && !parsed.firebaseConfig?.apiKey) return null;
    return parsed;
  } catch {
    return null;
  }
};

const STORAGE_KEYS = ["apiKey", "authDomain", "projectId", "appId"];

/** #360 requirement 2: the four config keys a connection needs, none empty. */
export const firebaseConfigProblem = (config) => {
  const missing = STORAGE_KEYS.filter(
    (key) => typeof config?.[key] !== "string" || !config[key].trim()
  );
  return missing.length > 0 ? { missing } : null;
};

/** Parse a pasted JSON config, refusing anything that is not a usable object. */
export const parsePastedConfig = (text) => {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { problem: "invalid-json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { problem: "invalid-json" };
  }
  const problem = firebaseConfigProblem(parsed);
  if (problem) return { problem: "missing-keys", missing: problem.missing };
  return { config: parsed };
};

export const readStoreChoice = async () => parseChoice(await readSetting(STORE_SETTING_KEY));
export const writeStoreChoice = async (setting) =>
  writeSetting(STORE_SETTING_KEY, JSON.stringify(setting));
export const clearStoreChoice = async () => dropSetting(STORE_SETTING_KEY);

export const readStoreDraft = async () => parseChoice(await readSetting(STORE_DRAFT_KEY));
export const writeStoreDraft = async (setting) =>
  writeSetting(STORE_DRAFT_KEY, JSON.stringify(setting));
export const clearStoreDraft = async () => dropSetting(STORE_DRAFT_KEY);

function readBuildTimeDefaults(overrides) {
  const parseConfig = () => {
    if (typeof __firebase_config === "undefined") return undefined;
    try {
      return JSON.parse(__firebase_config);
    } catch {
      return undefined;
    }
  };
  return {
    enabled:
      overrides.buildTimeFirebase ?? (typeof __use_firebase__ !== "undefined" && __use_firebase__),
    config: overrides.buildTimeConfig ?? parseConfig(),
    appId: overrides.buildTimeAppId ?? (typeof __app_id !== "undefined" ? __app_id : undefined),
    authToken:
      overrides.buildTimeAuthToken ??
      (typeof __initial_auth_token !== "undefined" ? __initial_auth_token : undefined),
  };
}

function asFirebaseChoice(entry, staged) {
  if (entry?.type !== STORE_TYPES.FIREBASE || !entry.firebaseConfig?.apiKey) return null;
  return {
    type: STORE_TYPES.FIREBASE,
    firebaseConfig: entry.firebaseConfig,
    appId: entry.appId,
    staged,
  };
}

/**
 * Resolve persisted or build-time Firebase Cloud Sync config in precedence order:
 * a staged wizard draft (`bm_store_draft`), a committed connection (`bm_store`),
 * build-time Firebase defaults, or local-only (`type: LOCAL`).
 *
 * SDK-free and API-aware: surfaces without `chrome.bookmarks` return
 * `{ type: LOCAL, apiMissing: true }` when no cloud config overrides, and
 * `useBookmarkStore` always treats `localCompositeStore` as the primary store.
 */
export const resolveStoreChoice = async (options = {}) => {
  const bookmarksApiAvailable = typeof chrome !== "undefined" && Boolean(chrome.bookmarks);
  const localResult = {
    type: STORE_TYPES.LOCAL,
    staged: false,
    apiMissing: !bookmarksApiAvailable,
  };

  const draft = options.skipDraft ? null : asFirebaseChoice(await readStoreDraft(), true);
  if (draft) return draft;

  const choice = await readStoreChoice();
  const committed = asFirebaseChoice(choice, false);
  if (committed) return committed;
  if (choice?.type === STORE_TYPES.LOCAL) return localResult;

  const defaults = readBuildTimeDefaults(options);
  if (defaults.enabled && defaults.config?.apiKey) {
    return {
      type: STORE_TYPES.FIREBASE,
      firebaseConfig: defaults.config,
      appId: defaults.appId,
      initialAuthToken: defaults.authToken,
      staged: false,
    };
  }
  return localResult;
};
