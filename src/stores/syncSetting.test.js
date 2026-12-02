import { describe, it, expect, beforeEach } from "vitest";

import {
  SYNC_ENABLED_KEY,
  readSyncEnabled,
  readSyncEnabledRaw,
  resolveCloudSyncTarget,
  writeSyncEnabled,
} from "./syncSetting.js";
import { writeStoreChoice, writeStoreDraft } from "./storeSetting.js";

describe("syncSetting (#409)", () => {
  beforeEach(() => localStorage.clear());

  it("is off by default and exposes null when unset so legacy upgrades can detect it", async () => {
    await expect(readSyncEnabledRaw()).resolves.toBeNull();
    await expect(readSyncEnabled()).resolves.toBe(false);
  });

  it("round-trips the flag", async () => {
    await writeSyncEnabled(true);

    expect(localStorage.getItem(SYNC_ENABLED_KEY)).toBe("true");
    await expect(readSyncEnabledRaw()).resolves.toBe("true");
    await expect(readSyncEnabled()).resolves.toBe(true);

    await writeSyncEnabled(false);

    await expect(readSyncEnabledRaw()).resolves.toBe("false");
    await expect(readSyncEnabled()).resolves.toBe(false);
  });

  it("returns null from resolveCloudSyncTarget when no Firebase config is stored", async () => {
    await expect(resolveCloudSyncTarget()).resolves.toBeNull();
  });

  it("prioritizes staged draft over committed choice in resolveCloudSyncTarget", async () => {
    await writeStoreChoice({
      type: "firebase",
      firebaseConfig: { apiKey: "committed-key", projectId: "committed-proj" },
      appId: "committed-proj",
    });
    await writeSyncEnabled(false);
    await writeStoreDraft({
      type: "firebase",
      firebaseConfig: { apiKey: "staged-key", projectId: "staged-proj" },
      appId: "staged-proj",
    });

    await expect(resolveCloudSyncTarget()).resolves.toMatchObject({
      staged: true,
      paused: false,
      autoEnableLegacy: false,
      config: { appId: "staged-proj" },
    });
  });

  it("detects paused vs auto-enabled legacy committed Firebase config", async () => {
    await writeStoreChoice({
      type: "firebase",
      firebaseConfig: { apiKey: "k", projectId: "legacy-proj" },
      appId: "legacy-proj",
    });

    await expect(resolveCloudSyncTarget()).resolves.toMatchObject({
      staged: false,
      paused: false,
      autoEnableLegacy: true,
      config: { appId: "legacy-proj" },
    });

    await writeSyncEnabled(false);
    await expect(resolveCloudSyncTarget()).resolves.toMatchObject({
      staged: false,
      paused: true,
      autoEnableLegacy: false,
    });
  });

  it("falls back to build-time Firebase defaults when no bm_store is persisted", async () => {
    const buildDefaults = {
      buildTimeFirebase: true,
      buildTimeConfig: { apiKey: "bt-key", projectId: "bt-proj" },
      buildTimeAppId: "bt-app",
      buildTimeAuthToken: "tok",
    };

    await expect(resolveCloudSyncTarget(buildDefaults)).resolves.toMatchObject({
      staged: false,
      paused: false,
      autoEnableLegacy: true,
      config: {
        type: "firebase",
        appId: "bt-app",
        initialAuthToken: "tok",
        firebaseConfig: { apiKey: "bt-key", projectId: "bt-proj" },
      },
    });

    await writeSyncEnabled(false);
    await expect(resolveCloudSyncTarget(buildDefaults)).resolves.toMatchObject({
      staged: false,
      paused: true,
      autoEnableLegacy: false,
    });

    await writeStoreChoice({ type: "local" });
    await expect(resolveCloudSyncTarget(buildDefaults)).resolves.toBeNull();
  });
});
