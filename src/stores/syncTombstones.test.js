import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SYNC_BASE_KEY,
  TOMBSTONE_KEY,
  TOMBSTONE_TTL_MS,
  clearSyncBase,
  clearTombstones,
  createLocalStorageSyncBase,
  createLocalStorageTombstones,
  createMemorySyncBase,
  createMemoryTombstones,
  pruneTombstones,
  readSyncBase,
  readTombstones,
  recordTombstones,
  writeSyncBase,
} from "./syncTombstones.js";

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

describe("syncTombstones (#409 phase 4)", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("records and reads valid uuid tombstones, ignoring invalid entries", () => {
    recordTombstones(["not-a-uuid", UUID(1), { uuid: UUID(2), deletedAt: "not-a-date" }], {
      nowIso: "2026-06-01T12:00:00.000Z",
    });

    expect(readTombstones()).toEqual({
      [UUID(1)]: "2026-06-01T12:00:00.000Z",
      [UUID(2)]: "2026-06-01T12:00:00.000Z",
    });
  });

  it("keeps timestamps monotonic unless force is set", () => {
    recordTombstones([{ uuid: UUID(1), deletedAt: "2026-06-10T00:00:00.000Z" }]);
    // Older timestamp is ignored by default
    recordTombstones([{ uuid: UUID(1), deletedAt: "2026-06-01T00:00:00.000Z" }]);
    expect(readTombstones()[UUID(1)]).toBe("2026-06-10T00:00:00.000Z");

    // Force allows exact remote tombstone timestamps without local clock skew
    recordTombstones([{ uuid: UUID(1), deletedAt: "2026-06-01T00:00:00.000Z" }], { force: true });
    expect(readTombstones()[UUID(1)]).toBe("2026-06-01T00:00:00.000Z");
  });

  it("clears tombstones when bookmarks are restored or recreated", () => {
    recordTombstones([UUID(1), UUID(2)], { nowIso: "2026-06-01T00:00:00.000Z" });
    clearTombstones([UUID(1), "invalid"]);

    expect(readTombstones()).toEqual({ [UUID(2)]: "2026-06-01T00:00:00.000Z" });

    clearTombstones([UUID(2)]);
    expect(readTombstones()).toEqual({});
    expect(localStorage.getItem(TOMBSTONE_KEY)).toBeNull();
  });

  it("prunes expired tombstones beyond TTL and preserves recent ones", () => {
    const expired = "2026-01-01T00:00:00.000Z";
    const fresh = "2026-05-20T00:00:00.000Z";
    recordTombstones([
      { uuid: UUID(1), deletedAt: expired },
      { uuid: UUID(2), deletedAt: fresh },
    ]);

    const nowMs = Date.parse("2026-06-01T00:00:00.000Z");
    const pruned = pruneTombstones(TOMBSTONE_TTL_MS, nowMs);

    expect(pruned).toEqual([UUID(1)]);
    expect(readTombstones()).toEqual({ [UUID(2)]: fresh });
  });

  it("tolerates corrupt or malformed localStorage values", () => {
    localStorage.setItem(TOMBSTONE_KEY, "{not-json");
    expect(readTombstones()).toEqual({});

    localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(["array"]));
    expect(readTombstones()).toEqual({});

    localStorage.setItem(
      TOMBSTONE_KEY,
      JSON.stringify({
        [UUID(3)]: "2026-06-01T00:00:00.000Z",
        [UUID(4)]: "invalid-ts",
        badKey: "2026-06-01T00:00:00.000Z",
      })
    );
    expect(readTombstones()).toEqual({ [UUID(3)]: "2026-06-01T00:00:00.000Z" });
  });

  it("supports createLocalStorageTombstones and createMemoryTombstones adapters", () => {
    const ls = createLocalStorageTombstones();
    ls.record([UUID(5)], { nowIso: "2026-06-01T00:00:00.000Z" });
    expect(ls.read()).toEqual({ [UUID(5)]: "2026-06-01T00:00:00.000Z" });

    const mem = createMemoryTombstones({
      [UUID(6)]: "2026-05-01T00:00:00.000Z",
      bad: "2026-05-01T00:00:00.000Z",
    });
    expect(mem.read()).toEqual({ [UUID(6)]: "2026-05-01T00:00:00.000Z" });
    mem.record([UUID(7)], { nowIso: "2026-06-02T00:00:00.000Z" });
    expect(Object.keys(mem.read())).toHaveLength(2);
    mem.clear([UUID(6)]);
    expect(mem.read()).toEqual({ [UUID(7)]: "2026-06-02T00:00:00.000Z" });
  });

  it("persists and clears sync baseline maps across storage and memory adapters", () => {
    const map = new Map([[UUID(1), { title: "Saved", tags: ["a"] }]]);
    writeSyncBase(map);
    expect(readSyncBase().get(UUID(1))).toEqual({ title: "Saved", tags: ["a"] });

    localStorage.setItem(SYNC_BASE_KEY, "{broken-json");
    expect(readSyncBase().size).toBe(0);

    const lsBase = createLocalStorageSyncBase();
    lsBase.write(map);
    expect(lsBase.read().get(UUID(1))).toEqual({ title: "Saved", tags: ["a"] });
    clearSyncBase();
    expect(localStorage.getItem(SYNC_BASE_KEY)).toBeNull();

    const memBase = createMemorySyncBase({ bad: { title: "skip" }, [UUID(2)]: { title: "Keep" } });
    expect(memBase.read().size).toBe(1);
    expect(memBase.read().get(UUID(2))).toEqual({ title: "Keep" });
    memBase.clear();
    expect(memBase.read().size).toBe(0);
  });
});
