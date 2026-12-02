// #409 phase 2/3: whether the cloud sync engine runs over the local composite store.
// Off by default everywhere unless a user enables Cloud Sync in StorageWizard,
// migrates from a pre-#409 Firebase choice, or builds with build-time Firebase
// defaults. SDK-free so startup paints stay fast.

import { readSetting, writeSetting } from "../utils/extensionStorage.js";
import { STORE_TYPES } from "./index.js";
import { resolveStoreChoice } from "./storeSetting.js";

export const SYNC_ENABLED_KEY = "bm_sync_enabled";

export const readSyncEnabledRaw = async () => readSetting(SYNC_ENABLED_KEY);

export const readSyncEnabled = async () => (await readSyncEnabledRaw()) === "true";

export const writeSyncEnabled = async (enabled) =>
  writeSetting(SYNC_ENABLED_KEY, enabled ? "true" : "false");

/**
 * Resolve persisted or build-time cloud sync target metadata without importing
 * Firebase SDKs. Staged wizard connections (`bm_store_draft`) take precedence.
 */
export async function resolveCloudSyncTarget(options = {}) {
  const [resolved, syncRaw] = await Promise.all([
    resolveStoreChoice(options),
    readSyncEnabledRaw(),
  ]);

  if (resolved?.type !== STORE_TYPES.FIREBASE || !resolved.firebaseConfig?.apiKey) {
    return null;
  }

  if (resolved.staged) {
    return {
      config: resolved,
      staged: true,
      paused: false,
      autoEnableLegacy: false,
    };
  }

  return {
    config: resolved,
    staged: false,
    paused: syncRaw === "false",
    // Auto-upgrade pre-#409 Firebase users and build-time defaults onto the sync overlay
    autoEnableLegacy: syncRaw === null,
  };
}
