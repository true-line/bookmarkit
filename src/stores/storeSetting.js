// #360: Runtime store selection — the store is a persisted setting read before
// the factory, so one build serves every store. The setting holds the choice
// and, for Firebase, the project's web app config; never a credential (the
// session is the Firebase SDK's own persisted one).
//
// Three keys, all through utils/extensionStorage.js (chrome.storage.local in
// the extension, localStorage on the web):
//
// - `bm_store`        the committed choice, written only once a connection has
//                     proved itself (sign-in completed and a first read
//                     succeeded — #360 requirement 3).
// - `bm_store_draft`  a staged connection awaiting its emailed link. Staged
//                     before the link is sent so the load that lands back in
//                     the app can complete the round trip with the right
//                     project; promoted to `bm_store` on success, cleared on a
//                     refused link or a refused first read, which leaves the
//                     previous store active and names the cause.
//
// SDK-free, like signIn.js: the hook reads the choice before it ever imports
// a store, so the Firebase chunks stay out of the first paint.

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

/**
 * Which store this session should open, in precedence order: a staged draft
 * (a wizard connection awaiting its link — completing it is what adopts the
 * store), the committed choice, then the build-time Firebase deployment
 * default, then the local composite store. `staged` marks the draft path,
 * where the connection must prove itself before the draft is promoted.
 *
 * SDK-free and API-aware: choosing the local store on a surface without the
 * bookmarks API returns `{ type: LOCAL, apiMissing: true }` so the hook can
 * show the purposeful no-store screen instead of a raw TypeError (#361).
 */
export const resolveStoreChoice = async ({
  // #360: skipDraft resolves the store a staged connection is leaving — the
  // committed choice or the build-time default — without the draft outranking
  // it. The adoption's merge read needs that underlying store even when there
  // is no committed bm_store.
  skipDraft = false,
  buildTimeFirebase = typeof __use_firebase__ !== "undefined" && __use_firebase__,
  buildTimeConfig = typeof __firebase_config !== "undefined"
    ? (() => {
        try {
          return JSON.parse(__firebase_config);
        } catch {
          return undefined;
        }
      })()
    : undefined,
  buildTimeAppId = typeof __app_id !== "undefined" ? __app_id : undefined,
  buildTimeAuthToken = typeof __initial_auth_token !== "undefined"
    ? __initial_auth_token
    : undefined,
} = {}) => {
  const bookmarksApiAvailable = typeof chrome !== "undefined" && Boolean(chrome.bookmarks);

  const draft = skipDraft ? null : await readStoreDraft();
  if (draft?.type === STORE_TYPES.FIREBASE && draft.firebaseConfig?.apiKey) {
    return {
      type: STORE_TYPES.FIREBASE,
      firebaseConfig: draft.firebaseConfig,
      appId: draft.appId,
      staged: true,
    };
  }

  const choice = await readStoreChoice();
  if (choice?.type === STORE_TYPES.FIREBASE && choice.firebaseConfig?.apiKey) {
    return {
      type: STORE_TYPES.FIREBASE,
      firebaseConfig: choice.firebaseConfig,
      appId: choice.appId,
      staged: false,
    };
  }
  if (choice?.type === STORE_TYPES.LOCAL) {
    return { type: STORE_TYPES.LOCAL, staged: false, apiMissing: !bookmarksApiAvailable };
  }

  if (buildTimeFirebase && buildTimeConfig?.apiKey) {
    return {
      type: STORE_TYPES.FIREBASE,
      firebaseConfig: buildTimeConfig,
      appId: buildTimeAppId,
      initialAuthToken: buildTimeAuthToken,
      staged: false,
    };
  }
  return { type: STORE_TYPES.LOCAL, staged: false, apiMissing: !bookmarksApiAvailable };
};
