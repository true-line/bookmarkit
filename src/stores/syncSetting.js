// #409 phase 2: whether the cloud sync engine runs. Off by default everywhere —
// phase 3's wizard rework is what turns it on, so nothing in this build syncs
// until then. SDK-free, like storeSetting.js, for the same reason: the first
// paint must not pull the Firebase chunks.

import { readSetting, writeSetting } from "../utils/extensionStorage.js";

export const SYNC_ENABLED_KEY = "bm_sync_enabled";

export const readSyncEnabled = async () => (await readSetting(SYNC_ENABLED_KEY)) === "true";

export const writeSyncEnabled = async (enabled) =>
  writeSetting(SYNC_ENABLED_KEY, enabled ? "true" : "false");
