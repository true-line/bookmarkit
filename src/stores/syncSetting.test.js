import { describe, it, expect, beforeEach } from "vitest";

import { SYNC_ENABLED_KEY, readSyncEnabled, writeSyncEnabled } from "./syncSetting.js";

describe("syncSetting (#409 phase 2)", () => {
  beforeEach(() => localStorage.clear());

  it("is off by default", async () => {
    await expect(readSyncEnabled()).resolves.toBe(false);
  });

  it("round-trips the flag", async () => {
    await writeSyncEnabled(true);

    expect(localStorage.getItem(SYNC_ENABLED_KEY)).toBe("true");
    await expect(readSyncEnabled()).resolves.toBe(true);

    await writeSyncEnabled(false);

    await expect(readSyncEnabled()).resolves.toBe(false);
  });
});
