// #409 phase 2/3: whether the cloud sync engine runs over the local composite store.
// Off by default everywhere unless a user enables Cloud Sync in StorageWizard or
// migrates from a pre-#409 Firebase choice. SDK-free so startup paints stay fast.

import { readSetting, writeSetting } from "../utils/extensionStorage.js";
import { STORE_TYPES } from "./index.js";
import { readStoreChoice, readStoreDraft } from "./storeSetting.js";

export const SYNC_ENABLED_KEY = "bm_sync_enabled";

export const readSyncEnabledRaw = async () => readSetting(SYNC_ENABLED_KEY);

export const readSyncEnabled = async () => (await readSyncEnabledRaw()) === "true";

export const writeSyncEnabled = async (enabled) =>
  writeSetting(SYNC_ENABLED_KEY, enabled ? "true" : "false");

/**
 * Resolve persisted cloud sync target metadata without importing Firebase SDKs.
 * Staged wizard connections (`bm_store_draft`) take precedence over committed config.
 */
export async function resolveCloudSyncTarget() {
  const [draft, choice, syncRaw] = await Promise.all([
    readStoreDraft(),
    readStoreChoice(),
    readSyncEnabledRaw(),
  ]);

  if (draft?.type === STORE_TYPES.FIREBASE && draft.firebaseConfig?.apiKey) {
    return {
      config: draft,
      staged: true,
      paused: false,
      autoEnableLegacy: false,
    };
  }

  if (choice?.type === STORE_TYPES.FIREBASE && choice.firebaseConfig?.apiKey) {
    return {
      config: choice,
      staged: false,
      paused: syncRaw === "false",
      // Auto-upgrade pre-#409 Firebase users onto the sync overlay on first run
      autoEnableLegacy: syncRaw === null,
    };
  }

  return null;
}
