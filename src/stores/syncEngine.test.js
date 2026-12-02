import { describe, it, expect, beforeEach } from "vitest";

import { createSyncEngine } from "./syncEngine.js";
import { createMemorySyncBase, createMemoryTombstones } from "./syncTombstones.js";

const UUID = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

const bm = (n, overrides = {}) => ({
  uuid: UUID(n),
  title: `B${n}`,
  url: `https://b${n}.example/`,
  description: "",
  tags: [],
  rating: 0,
  faviconUrl: "",
  urlStatus: "valid",
  urlStatusReason: null,
  lastOpenedAt: "",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  folderId: "",
  ...overrides,
});

// The local double mirrors the composite's relevant semantics: notifications
// carry the full list, updates honor an explicit updatedAt (the sync engine's
// applies must land with the moment the change happened), and creates preserve
// the uuid and timestamps the caller passes.
const localStore = (tombstones = createMemoryTombstones()) => {
  let seq = 0;
  let items = [];
  const listeners = new Set();
  const calls = { create: 0, updateMany: 0, removeMany: 0 };
  const notify = () => {
    if (listeners.size === 0) return;
    const snapshot = items.map((b) => ({ ...b }));
    listeners.forEach((cb) => cb(snapshot));
  };
  return {
    calls,
    tombstones,
    set items(list) {
      // Seeded bookmarks arrive without device ids, like raw chrome nodes.
      items = list.map((b) => ({ id: `local-${++seq}`, ...b }));
    },
    get items() {
      return items;
    },
    async list() {
      return items.map((b) => ({ ...b }));
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async create(bookmark) {
      calls.create += 1;
      const node = { ...bookmark, id: `local-${++seq}` };
      items.push(node);
      if (node.uuid) tombstones.clear([node.uuid]);
      notify();
      return { ...node };
    },
    async updateMany(patches) {
      calls.updateMany += 1;
      for (const { id, ...patch } of patches) {
        const item = items.find((b) => b.id === id);
        Object.assign(item, patch, { updatedAt: patch.updatedAt ?? new Date().toISOString() });
      }
      notify();
    },
    async removeMany(ids) {
      calls.removeMany += 1;
      const removedUuids = items.filter((b) => ids.includes(b.id) && b.uuid).map((b) => b.uuid);
      if (removedUuids.length > 0) tombstones.record(removedUuids);
      items = items.filter((b) => !ids.includes(b.id));
      notify();
    },
    teardown() {},
  };
};

const cloudStore = () => {
  const docs = new Map();
  const listeners = new Set();
  const calls = { putMany: 0, removeMany: 0 };
  const fire = () => {
    if (listeners.size === 0) return;
    const snap = [...docs.entries()].map(([uuid, data]) => ({ ...data, id: uuid }));
    listeners.forEach((cb) => cb(snap));
  };
  return {
    calls,
    docs,
    async list() {
      return [...docs.entries()].map(([uuid, data]) => ({ ...data, id: uuid }));
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async putMany(items) {
      calls.putMany += 1;
      if (items.length === 0) return; // like Firestore: a no-op write says nothing
      for (const item of items) docs.set(item.uuid, { ...item });
      fire();
    },
    async removeMany(ids) {
      calls.removeMany += 1;
      if (ids.length === 0) return;
      ids.forEach((id) => docs.delete(id));
      fire();
    },
    teardown() {},
  };
};

// Reconciles run unawaited off the notifications; a macrotask flushes them.
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("syncEngine (#409 phase 2)", () => {
  let local;
  let cloud;
  let states;
  let engine;

  beforeEach(() => {
    local = localStore();
    cloud = cloudStore();
    states = [];
    engine = createSyncEngine({
      local,
      cloud,
      onState: (state) => states.push(state),
    });
  });

  const start = () => engine.start();

  it("pushes local-only bookmarks up and adopts cloud-only ones on start", async () => {
    local.items = [bm(1), bm(2)];
    cloud.docs.set(UUID(2), { ...bm(2) });
    cloud.docs.set(UUID(3), { ...bm(3), title: "Cloud three" });
    await start();

    // Local-only went up, keyed by uuid, carrying no device id (#407).
    expect(cloud.docs.has(UUID(1))).toBe(true);
    const pushed = cloud.docs.get(UUID(1));
    expect(pushed.title).toBe("B1");
    expect(Object.keys(pushed)).not.toContain("id");
    // Cloud-only came down, same uuid, timestamps preserved.
    const adopted = local.items.find((b) => b.uuid === UUID(3));
    expect(adopted.title).toBe("Cloud three");
    expect(adopted.updatedAt).toBe("2026-01-01T00:00:00.000Z");
    // Identical on both sides: nothing written for it.
    expect(cloud.docs.get(UUID(2)).title).toBe("B2");
    expect(states.at(-1)).toEqual({ status: "synced" });
  });

  it("lets the newer updatedAt win when both sides hold a bookmark", async () => {
    local.items = [
      bm(4, { title: "Local newer", updatedAt: "2026-03-01T00:00:00.000Z" }),
      bm(5, { title: "Local older", updatedAt: "2026-01-01T00:00:00.000Z" }),
    ];
    cloud.docs.set(UUID(4), { ...bm(4), title: "Cloud older" });
    cloud.docs.set(UUID(5), {
      ...bm(5),
      title: "Cloud newer",
      updatedAt: "2026-03-01T00:00:00.000Z",
    });
    await start();

    expect(cloud.docs.get(UUID(4)).title).toBe("Local newer");
    const lost = local.items.find((b) => b.uuid === UUID(5));
    expect(lost.title).toBe("Cloud newer");
    // The applied side keeps the moment the change happened.
    expect(lost.updatedAt).toBe("2026-03-01T00:00:00.000Z");
  });

  it("pushes a local edit with its own timestamp, and the echo stays down", async () => {
    local.items = [bm(6)];
    cloud.docs.set(UUID(6), { ...bm(6) });
    await start();
    const puts = cloud.calls.putMany;

    const item = local.items.find((b) => b.uuid === UUID(6));
    await local.updateMany([
      { id: item.id, title: "Edited", updatedAt: "2026-04-01T00:00:00.000Z" },
    ]);
    // The edit itself went through updateMany; the echo must add nothing.
    const applies = local.calls.updateMany;
    await settle();

    expect(cloud.docs.get(UUID(6)).title).toBe("Edited");
    // The cloud mirrors when the change happened, not when it was uploaded.
    expect(cloud.docs.get(UUID(6)).updatedAt).toBe("2026-04-01T00:00:00.000Z");
    // One push — the cloud's echo of it applies nothing locally.
    expect(cloud.calls.putMany).toBe(puts + 1);
    expect(local.calls.updateMany).toBe(applies);
    expect(local.calls.create).toBe(0);
  });

  it("applies a remote change, and its local echo stays up", async () => {
    local.items = [];
    await start();
    const creates = local.calls.create;

    // Another device writes through the same surface the engine uses.
    await cloud.putMany([{ ...bm(7), updatedAt: "2026-05-01T00:00:00.000Z" }]);
    await settle();

    expect(local.items.some((b) => b.uuid === UUID(7))).toBe(true);
    expect(local.items.find((b) => b.uuid === UUID(7)).updatedAt).toBe("2026-05-01T00:00:00.000Z");
    // The created bookmark's local echo must not push it back up: the only
    // putMany is the external write above.
    expect(cloud.calls.putMany).toBe(1);
    expect(local.calls.create).toBe(creates + 1);
  });

  it("propagates a local deletion up as a tombstone, without resurrecting it", async () => {
    local.items = [bm(8)];
    cloud.docs.set(UUID(8), { ...bm(8) });
    await start();
    const puts = cloud.calls.putMany;

    const node = local.items.find((b) => b.uuid === UUID(8));
    await local.removeMany([node.id]);
    await settle();

    expect(cloud.docs.get(UUID(8))).toMatchObject({
      uuid: UUID(8),
      deleted: true,
      deletedAt: expect.any(String),
    });
    expect(local.items.some((b) => b.uuid === UUID(8))).toBe(false);
    expect(local.calls.removeMany).toBe(1);
    expect(cloud.calls.putMany).toBe(puts + 1);
  });

  it("propagates a remote hard-delete down without echoing back up", async () => {
    local.items = [bm(9)];
    cloud.docs.set(UUID(9), { ...bm(9) });
    await start();
    const cloudRemoves = cloud.calls.removeMany;
    const puts = cloud.calls.putMany;

    // Another legacy client removes the cloud document directly.
    await cloud.removeMany([UUID(9)]);
    await settle();

    expect(local.items.some((b) => b.uuid === UUID(9))).toBe(false);
    expect(cloud.calls.removeMany).toBe(cloudRemoves + 1);
    expect(cloud.calls.putMany).toBe(puts);
  });

  it("ignores cloud documents whose id is not a uuid", async () => {
    local.items = [];
    cloud.docs.set("doc-legacy", { title: "Legacy", url: "https://legacy.example/" });
    await start();

    expect(local.items.some((b) => b.title === "Legacy")).toBe(false);
    expect(cloud.docs.has("doc-legacy")).toBe(true);
    // And a local push never collides with the legacy document's key.
    await local.create(bm(10));
    await settle();
    expect(cloud.docs.has("doc-legacy")).toBe(true);
    expect(cloud.docs.get(UUID(10)).title).toBe("B10");
  });

  it("reports a refused push and retries it on the next local change", async () => {
    local.items = [bm(11)];
    cloud.docs.set(UUID(11), { ...bm(11) });
    await start();

    const original = cloud.putMany.bind(cloud);
    let failing = true;
    cloud.putMany = async (items) => {
      if (failing) {
        failing = false;
        throw new Error("permission-denied");
      }
      return original(items);
    };

    const item = local.items.find((b) => b.uuid === UUID(11));
    await local.updateMany([
      { id: item.id, title: "Refused", updatedAt: "2026-06-01T00:00:00.000Z" },
    ]);
    await settle();

    // The failure is named and the snapshot stayed behind...
    expect(states.at(-1)).toMatchObject({ status: "error" });
    expect(cloud.docs.get(UUID(11)).title).toBe("B11");

    // ...so the next notification retries with what still differs.
    await local.updateMany([
      { id: item.id, title: "Refused twice", updatedAt: "2026-06-02T00:00:00.000Z" },
    ]);
    await settle();

    expect(cloud.docs.get(UUID(11)).title).toBe("Refused twice");
    // The refused write was named exactly once; a landed retry reports quietly.
    expect(states.filter((state) => state.status === "error")).toHaveLength(1);
  });

  it("does nothing after stop, and says so", async () => {
    local.items = [bm(12)];
    cloud.docs.set(UUID(12), { ...bm(12) });
    await start();
    await engine.stop();

    expect(states.at(-1)).toEqual({ status: "stopped" });
    const puts = cloud.calls.putMany;
    const item = local.items.find((b) => b.uuid === UUID(12));
    await local.updateMany([{ id: item.id, title: "After stop" }]);
    await settle();

    expect(cloud.docs.get(UUID(12)).title).toBe("B12");
    expect(cloud.calls.putMany).toBe(puts);
  });

  it("fails start when a side cannot be read, rather than syncing half-blind", async () => {
    cloud.list = async () => Promise.reject(new Error("permission-denied"));
    await expect(start()).rejects.toThrow(/permission-denied/u);
    // The failure is named on the state channel too, not only thrown.
    expect(states).toContainEqual({ status: "error", error: expect.any(Error) });
    expect(states.at(-1)).toMatchObject({ status: "error" });
    // And nothing is left running: no subscriptions, no snapshot.
    const puts = cloud.calls.putMany;
    local.items = [bm(13)];
    await settle();
    expect(cloud.calls.putMany).toBe(puts);
  });

  it("adopts a cloud document's uuid from its id when the data omits the field", async () => {
    const { uuid, ...idOnly } = bm(14);
    cloud.docs.set(uuid, { ...idOnly });
    await start();

    const adopted = local.items.find((b) => b.uuid === uuid);
    expect(adopted.title).toBe("B14");
    // The adopted identity is the document's, so an edit edits that document
    // instead of minting a rival one.
    await local.updateMany([{ id: adopted.id, title: "Retitled", updatedAt: adopted.updatedAt }]);
    await settle();
    expect(cloud.docs.has(uuid)).toBe(true);
    expect(cloud.docs.get(uuid).title).toBe("Retitled");
    expect([...cloud.docs.keys()].filter((key) => key === uuid)).toHaveLength(1);
  });

  it("does not lose a local change made while startup is still reading", async () => {
    local.items = [bm(15)];
    cloud.docs.set(UUID(15), { ...bm(15) });
    // Hold the startup's cloud read open; the edit happens inside that window.
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const realList = cloud.list.bind(cloud);
    cloud.list = async () => {
      await gate;
      return realList();
    };

    const startPromise = engine.start();
    const item = local.items.find((b) => b.uuid === UUID(15));
    await local.updateMany([
      { id: item.id, title: "Edited mid-startup", updatedAt: "2026-07-01T00:00:00.000Z" },
    ]);
    release();
    await startPromise;
    await settle();

    // The edit rode the ordinary notification path, queued behind the initial
    // reconcile, and reached the cloud — it was not silently marked as said.
    expect(cloud.docs.get(UUID(15)).title).toBe("Edited mid-startup");
  });

  it("a stop while a reconcile is queued prevents both its write and its bookkeeping", async () => {
    local.items = [bm(16)];
    cloud.docs.set(UUID(16), { ...bm(16) });
    await start();

    // Park the queued reconcile mid-flight, then stop underneath it.
    let release;
    const gate = new Promise((resolve) => {
      release = resolve;
    });
    const realList = local.list.bind(local);
    local.list = async () => {
      await gate;
      return realList();
    };

    const item = local.items.find((b) => b.uuid === UUID(16));
    await local.updateMany([{ id: item.id, title: "Never uploaded" }]);
    // Let the queued reconcile start and reach its gated read.
    await new Promise((resolve) => setTimeout(resolve, 0));
    engine.stop();
    release();
    await settle();

    expect(cloud.docs.get(UUID(16)).title).toBe("B16");
    const puts = cloud.calls.putMany;
    await settle();
    expect(cloud.calls.putMany).toBe(puts);
  });
});

describe("syncEngine (#409 phase 4 — tombstones and 3-way conflict resolution)", () => {
  const daysAgo = (days) => new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();

  it("propagates offline local deletion on startup instead of resurrecting from cloud", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const deletedAt = daysAgo(2);
    const tombstones = createMemoryTombstones({
      [UUID(20)]: deletedAt,
    });
    cloud.docs.set(UUID(20), { ...bm(20), updatedAt: daysAgo(5) });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(local.items).toHaveLength(0);
    expect(cloud.docs.get(UUID(20))).toMatchObject({
      uuid: UUID(20),
      deleted: true,
      deletedAt,
    });
    engine.stop();
  });

  it("applies remote tombstones offline and live without echoing back to cloud", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const tombstones = createMemoryTombstones();
    const t21Del = daysAgo(3);
    const t22Del = daysAgo(1);
    local.items = [bm(21, { updatedAt: daysAgo(6) }), bm(22, { updatedAt: daysAgo(6) })];
    cloud.docs.set(UUID(21), {
      uuid: UUID(21),
      deleted: true,
      deletedAt: t21Del,
      updatedAt: t21Del,
    });
    cloud.docs.set(UUID(22), { ...bm(22), updatedAt: daysAgo(6) });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(local.items.map((b) => b.uuid)).toEqual([UUID(22)]);
    expect(tombstones.read()[UUID(21)]).toBe(t21Del);

    const puts = cloud.calls.putMany;
    await cloud.putMany([
      {
        uuid: UUID(22),
        deleted: true,
        deletedAt: t22Del,
        updatedAt: t22Del,
      },
    ]);
    await settle();

    expect(local.items).toHaveLength(0);
    expect(tombstones.read()[UUID(22)]).toBe(t22Del);
    // Only the external tombstone write touched cloud
    expect(cloud.calls.putMany).toBe(puts + 1);
    engine.stop();
  });

  it("lets edits strictly newer than a tombstone resurrect in both directions", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const del23 = daysAgo(5);
    const del24 = daysAgo(4);
    const rev23 = daysAgo(1);
    const rev24 = daysAgo(1);
    const tombstones = createMemoryTombstones({
      [UUID(23)]: del23,
      [UUID(24)]: del24,
    });
    // Local edit newer than cloud tombstone -> resurrect to cloud
    local.items = [bm(24, { title: "Revived Local", updatedAt: rev24 })];
    cloud.docs.set(UUID(24), {
      uuid: UUID(24),
      deleted: true,
      deletedAt: del24,
      updatedAt: del24,
    });
    // Cloud edit newer than local tombstone -> resurrect locally and clear tombstone
    cloud.docs.set(UUID(23), {
      ...bm(23),
      title: "Revived Cloud",
      updatedAt: rev23,
    });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(local.items.find((b) => b.uuid === UUID(23))).toMatchObject({ title: "Revived Cloud" });
    expect(tombstones.read()[UUID(23)]).toBeUndefined();
    expect(tombstones.read()[UUID(24)]).toBeUndefined();
    expect(cloud.docs.get(UUID(24))).toMatchObject({ title: "Revived Local" });
    expect(cloud.docs.get(UUID(24)).deleted).toBeUndefined();
    engine.stop();
  });

  it("merges concurrent live edits on different fields and resolves same-field conflicts by updatedAt", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const base = bm(25, { title: "Base", tags: ["work"], rating: 2 });
    local.items = [{ ...base }];
    cloud.docs.set(UUID(25), { ...base });

    const engine = createSyncEngine({ local, cloud });
    await engine.start();

    // Pause deliveries while simulating simultaneous offline/concurrent edits on two devices
    const item = local.items[0];
    // Mutate underlying stores directly then fire a cloud snapshot while both differ from base
    item.tags = ["work", "sync"];
    item.rating = 4;
    item.updatedAt = "2026-06-02T00:00:00.000Z";
    const putsBefore = cloud.calls.putMany;

    await cloud.putMany([
      {
        ...base,
        title: "Cloud Retitled",
        rating: 5,
        updatedAt: "2026-06-03T00:00:00.000Z",
      },
    ]);
    await settle();

    // Both non-overlapping edits survive; rating (edited by both) takes cloud's newer value.
    const settledLocal = local.items.find((b) => b.uuid === UUID(25));
    const settledCloud = cloud.docs.get(UUID(25));
    expect(settledLocal).toMatchObject({
      title: "Cloud Retitled",
      tags: ["work", "sync"],
      rating: 5,
      updatedAt: "2026-06-03T00:00:00.000Z",
    });
    expect(settledCloud).toMatchObject({
      title: "Cloud Retitled",
      tags: ["work", "sync"],
      rating: 5,
      updatedAt: "2026-06-03T00:00:00.000Z",
    });
    // Cloud received the external write + one merged push, then echoes settled cleanly.
    expect(cloud.calls.putMany).toBe(putsBefore + 2);
    engine.stop();
  });

  it("rejects unsafe incoming cloud URLs and strips unsafe favicon URLs", async () => {
    const local = localStore();
    const cloud = cloudStore();
    cloud.docs.set(UUID(26), {
      ...bm(26),
      url: "javascript:alert(1)",
    });
    cloud.docs.set(UUID(27), {
      ...bm(27),
      url: "https://safe.example/",
      faviconUrl: "javascript:alert(2)",
    });

    const engine = createSyncEngine({ local, cloud });
    await engine.start();

    expect(local.items.some((b) => b.uuid === UUID(26))).toBe(false);
    expect(local.items.find((b) => b.uuid === UUID(27))).toMatchObject({
      url: "https://safe.example/",
      faviconUrl: "",
    });
    engine.stop();
  });

  it("deletes live bookmarks when tombstone timestamp is newer than or equal to updatedAt", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const tombstones = createMemoryTombstones({
      [UUID(30)]: daysAgo(1),
    });
    // Cloud was edited 3 days ago, local deleted 1 day ago -> delete wins
    cloud.docs.set(UUID(30), { ...bm(30), title: "Edited Older", updatedAt: daysAgo(3) });
    // Local was edited 3 days ago, cloud deleted 1 day ago -> delete wins
    const cloudDelTs = daysAgo(1);
    local.items = [bm(31, { title: "Local Edited Older", updatedAt: daysAgo(3) })];
    cloud.docs.set(UUID(31), {
      uuid: UUID(31),
      deleted: true,
      deletedAt: cloudDelTs,
      updatedAt: cloudDelTs,
    });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(local.items.some((b) => b.uuid === UUID(31))).toBe(false);
    expect(cloud.docs.get(UUID(30))).toMatchObject({ deleted: true });
    expect(tombstones.read()[UUID(31)]).toBe(cloudDelTs);
    engine.stop();
  });

  it("prunes expired local and cloud tombstones on startup", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const oldTs = new Date(Date.now() - 40 * 24 * 60 * 60 * 1000).toISOString();
    const freshTs = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000).toISOString();
    const tombstones = createMemoryTombstones({
      [UUID(28)]: oldTs,
      [UUID(29)]: freshTs,
    });
    cloud.docs.set(UUID(28), { uuid: UUID(28), deleted: true, deletedAt: oldTs, updatedAt: oldTs });
    cloud.docs.set(UUID(29), {
      uuid: UUID(29),
      deleted: true,
      deletedAt: freshTs,
      updatedAt: freshTs,
    });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(tombstones.read()).toEqual({ [UUID(29)]: freshTs });
    expect(cloud.docs.has(UUID(28))).toBe(false);
    expect(cloud.docs.has(UUID(29))).toBe(true);
    engine.stop();
  });

  it("merges offline non-overlapping field edits across restarts using persisted syncBase", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const baseStore = createMemorySyncBase();
    const base = bm(32, { title: "Initial", tags: ["v1"], rating: 2, updatedAt: daysAgo(5) });
    local.items = [{ ...base }];
    cloud.docs.set(UUID(32), { ...base });

    const engine1 = createSyncEngine({ local, cloud, baseStore });
    await engine1.start();
    engine1.stop();

    // While stopped (offline/paused), local changes tags and cloud changes title + rating
    local.items[0].tags = ["v1", "offline-local"];
    local.items[0].rating = 3;
    local.items[0].updatedAt = daysAgo(2);
    cloud.docs.set(UUID(32), {
      ...base,
      title: "Offline Cloud Title",
      rating: 5,
      updatedAt: daysAgo(1),
    });

    const engine2 = createSyncEngine({ local, cloud, baseStore });
    await engine2.start();

    expect(local.items.find((b) => b.uuid === UUID(32))).toMatchObject({
      title: "Offline Cloud Title",
      tags: ["v1", "offline-local"],
      rating: 5,
    });
    expect(cloud.docs.get(UUID(32))).toMatchObject({
      title: "Offline Cloud Title",
      tags: ["v1", "offline-local"],
      rating: 5,
    });
    engine2.stop();
  });

  it("bounds far-future remote tombstone timestamps against clock skew", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const tombstones = createMemoryTombstones();
    const futureTs = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
    local.items = [bm(33, { updatedAt: daysAgo(1) })];
    cloud.docs.set(UUID(33), {
      uuid: UUID(33),
      deleted: true,
      deletedAt: futureTs,
      updatedAt: futureTs,
    });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(local.items).toHaveLength(0);
    const recordedMs = Date.parse(tombstones.read()[UUID(33)]);
    // Bounded near now + 5m rather than stored a year in the future
    expect(recordedMs).toBeLessThanOrEqual(Date.now() + 6 * 60 * 1000);
    engine.stop();
  });

  it("ignores a transient empty local read without pushing tombstones or duplicating bookmarks", async () => {
    const local = localStore();
    const cloud = cloudStore();
    local.items = [bm(34)];
    cloud.docs.set(UUID(34), { ...bm(34) });

    const engine = createSyncEngine({ local, cloud });
    await engine.start();
    const putsBefore = cloud.calls.putMany;
    const createsBefore = local.calls.create;

    // Simulate a transient empty local list while syncedBase is non-empty and no tombstones exist
    local.items = [];
    engine.stop();

    const baseStore = createMemorySyncBase({ [UUID(34)]: bm(34) });
    const engine2 = createSyncEngine({ local, cloud, baseStore });
    await engine2.start();

    expect(cloud.calls.putMany).toBe(putsBefore);
    expect(cloud.docs.get(UUID(34))).toMatchObject({ title: "B34" });
    expect(local.calls.create).toBe(createsBefore);
    engine2.stop();
  });

  it("keys cloud tombstones and docs by Firestore doc id so mismatched payload uuid cannot target another bookmark", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const tombstones = createMemoryTombstones();
    local.items = [bm(36, { title: "Protected", updatedAt: daysAgo(5) })];
    // Document stored under UUID(35) with a mismatched payload uuid pointing at UUID(36)
    cloud.docs.set(UUID(35), {
      uuid: UUID(36),
      deleted: true,
      deletedAt: daysAgo(1),
      updatedAt: daysAgo(1),
    });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    expect(local.items.find((b) => b.uuid === UUID(36))).toMatchObject({ title: "Protected" });
    expect(tombstones.read()[UUID(36)]).toBeUndefined();
    expect(tombstones.read()[UUID(35)]).toEqual(expect.any(String));
    engine.stop();
  });

  it("overwrites an invalid paired cloud document with the valid local bookmark and keeps syncing", async () => {
    const local = localStore();
    const cloud = cloudStore();
    local.items = [bm(37, { title: "Valid Local", updatedAt: daysAgo(3) })];
    cloud.docs.set(UUID(37), {
      ...bm(37),
      title: "Corrupt Cloud",
      url: "javascript:alert(1)",
      updatedAt: daysAgo(1),
    });

    const engine = createSyncEngine({ local, cloud });
    await engine.start();

    expect(cloud.docs.get(UUID(37))).toMatchObject({
      title: "Valid Local",
      url: "https://b37.example/",
    });

    const node = local.items.find((b) => b.uuid === UUID(37));
    await local.updateMany([{ id: node.id, title: "Edited Later", updatedAt: daysAgo(0) }]);
    await settle();

    expect(cloud.docs.get(UUID(37))).toMatchObject({ title: "Edited Later" });
    engine.stop();
  });

  it("re-checks a transient empty cloud snapshot before removing a single synced local bookmark", async () => {
    const local = localStore();
    const cloud = cloudStore();
    local.items = [bm(38, { title: "Sole Bookmark" })];
    cloud.docs.set(UUID(38), { ...bm(38), title: "Sole Bookmark" });

    const engine = createSyncEngine({ local, cloud });
    await engine.start();

    const origList = cloud.list.bind(cloud);
    let returnTransientEmptyOnce = true;
    cloud.list = async () => {
      if (returnTransientEmptyOnce) {
        returnTransientEmptyOnce = false;
        return [];
      }
      return origList();
    };

    // Trigger a cloud event whose first cloud.list() read returns [] transiently
    await cloud.putMany([{ ...bm(38), title: "Sole Updated" }]);
    await settle();

    expect(local.items.find((b) => b.uuid === UUID(38))).toMatchObject({
      title: "Sole Updated",
    });
    engine.stop();
  });

  it("does not drop a local deletion recorded while cloud.list() is awaiting", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const tombstones = local.tombstones;
    local.items = [bm(39, { title: "Delete Mid-Read", updatedAt: daysAgo(2) })];
    cloud.docs.set(UUID(39), { ...bm(39), title: "Delete Mid-Read", updatedAt: daysAgo(2) });

    let releaseCloud;
    const gate = new Promise((resolve) => {
      releaseCloud = resolve;
    });
    const realCloudList = cloud.list.bind(cloud);
    cloud.list = async () => {
      await gate;
      return realCloudList();
    };

    const engine = createSyncEngine({ local, cloud, tombstones });
    const startPromise = engine.start();
    // Wait a tick so reconcileBoth has read local.list() and is awaiting cloud.list()
    await settle();
    const node = local.items.find((b) => b.uuid === UUID(39));
    await local.removeMany([node.id]);
    releaseCloud();
    await startPromise;
    await settle();

    expect(local.items).toHaveLength(0);
    expect(cloud.docs.get(UUID(39))).toMatchObject({ uuid: UUID(39), deleted: true });
    expect(tombstones.read()[UUID(39)]).toEqual(expect.any(String));
    engine.stop();
  });

  it("preserves a deleted bookmark restored with a post-tombstone timestamp even when cloud already holds its tombstone", async () => {
    const local = localStore();
    const cloud = cloudStore();
    const tombstones = local.tombstones;
    const delTs = daysAgo(1);
    tombstones.record([{ uuid: UUID(40), deletedAt: delTs }]);
    cloud.docs.set(UUID(40), {
      uuid: UUID(40),
      deleted: true,
      deletedAt: delTs,
      updatedAt: delTs,
    });

    const engine = createSyncEngine({ local, cloud, tombstones });
    await engine.start();

    const restoredTs = new Date(Date.parse(delTs) + 1000).toISOString();
    await local.create({ ...bm(40), title: "Undone", updatedAt: restoredTs });
    await settle();

    expect(local.items.find((b) => b.uuid === UUID(40))).toMatchObject({ title: "Undone" });
    expect(cloud.docs.get(UUID(40))).toMatchObject({ title: "Undone" });
    expect(cloud.docs.get(UUID(40)).deleted).toBeUndefined();
    engine.stop();
  });

  it("batches cloud pulls via bulkAdd, emits syncing progress and synced status, and coalesces local burst notifications", async () => {
    const bulkAddCalls = [];
    const baseLocal = localStore();
    const localSubs = new Set();
    const local = {
      ...baseLocal,
      subscribe(cb) {
        localSubs.add(cb);
        const unsub = baseLocal.subscribe(cb);
        return () => {
          localSubs.delete(cb);
          unsub();
        };
      },
      bulkAdd: async (items) => {
        bulkAddCalls.push(items.length);
        const created = [];
        for (const item of items) {
          created.push(await baseLocal.create(item));
        }
        return created;
      },
    };
    const cloud = cloudStore();
    const total = 60;
    for (let i = 1; i <= total; i += 1) {
      cloud.docs.set(UUID(100 + i), {
        uuid: UUID(100 + i),
        title: `Cloud ${i}`,
        url: `https://c${i}.example`,
        tags: [],
        folder: "",
        createdAt: daysAgo(2),
        updatedAt: daysAgo(1),
      });
    }

    let cloudListCalls = 0;
    const realCloudList = cloud.list.bind(cloud);
    cloud.list = async () => {
      cloudListCalls += 1;
      return realCloudList();
    };

    const states = [];
    const engine = createSyncEngine({
      local,
      cloud,
      tombstones: baseLocal.tombstones,
      onState: (state) => states.push(state),
    });

    const startPromise = engine.start();
    // Simulate a burst of local notifications arriving concurrently with startup.
    localSubs.forEach((cb) => cb(baseLocal.items));
    localSubs.forEach((cb) => cb(baseLocal.items));
    localSubs.forEach((cb) => cb(baseLocal.items));
    await startPromise;
    await settle();

    expect(bulkAddCalls).toEqual([25, 25, 10]);
    expect(baseLocal.items).toHaveLength(total);
    expect(states).toContainEqual({
      status: "syncing",
      progress: { phase: "pulling", done: 25, total },
    });
    expect(states).toContainEqual({
      status: "syncing",
      progress: { phase: "pulling", done: 50, total },
    });
    expect(states).toContainEqual({
      status: "syncing",
      progress: { phase: "pulling", done: total, total },
    });
    expect(states[states.length - 1]).toEqual({ status: "synced" });
    // Initial start + at most one coalesced pass for the burst local notifications.
    expect(cloudListCalls).toBeLessThanOrEqual(2);
    engine.stop();
  });

  it("does not emit synced after stop() during startup and clears transient errors on next sync", async () => {
    const local = localStore();
    const cloud = cloudStore();
    let releaseList;
    const realList = cloud.list.bind(cloud);
    cloud.list = () =>
      new Promise((resolve) => {
        releaseList = () => resolve(realList());
      });

    const states = [];
    const engine = createSyncEngine({
      local,
      cloud,
      tombstones: local.tombstones,
      onState: (state) => states.push(state),
    });

    const startPromise = engine.start();
    await settle();
    engine.stop();
    releaseList();
    await startPromise;

    expect(states[states.length - 1]).toEqual({ status: "stopped" });

    // Verify recovery from a cloud error back to synced on a subsequent reconcile.
    let failCloud = false;
    const baseErrCloud = cloudStore();
    const cloudSubs = new Set();
    const errCloud = {
      ...baseErrCloud,
      subscribe(cb) {
        cloudSubs.add(cb);
        const unsub = baseErrCloud.subscribe(cb);
        return () => {
          cloudSubs.delete(cb);
          unsub();
        };
      },
      async list() {
        if (failCloud) throw new Error("temporary failure");
        return baseErrCloud.list();
      },
    };
    const errStates = [];
    const engine2 = createSyncEngine({
      local,
      cloud: errCloud,
      tombstones: local.tombstones,
      onState: (state) => errStates.push(state),
    });
    await engine2.start();
    // Trigger an error via live cloud event.
    failCloud = true;
    cloudSubs.forEach((cb) => cb([]));
    await settle();
    expect(errStates.some((s) => s.status === "error")).toBe(true);
    failCloud = false;
    cloudSubs.forEach((cb) => cb([]));
    await settle();
    expect(errStates[errStates.length - 1]).toEqual({ status: "synced" });
    engine2.stop();
  });

  it("continues draining queued local sources when an earlier cloud pass throws", async () => {
    const baseLocal = localStore();
    const localSubs = new Set();
    const local = {
      ...baseLocal,
      subscribe(cb) {
        localSubs.add(cb);
        const unsub = baseLocal.subscribe(cb);
        return () => {
          localSubs.delete(cb);
          unsub();
        };
      },
    };
    const baseCloud = cloudStore();
    const cloudSubs = new Set();
    let failNextCloudList = false;
    let releaseCloudList = null;
    const cloud = {
      ...baseCloud,
      subscribe(cb) {
        cloudSubs.add(cb);
        const unsub = baseCloud.subscribe(cb);
        return () => {
          cloudSubs.delete(cb);
          unsub();
        };
      },
      async list() {
        if (failNextCloudList) {
          failNextCloudList = false;
          await new Promise((resolve) => {
            releaseCloudList = resolve;
          });
          throw new Error("cloud list failed");
        }
        return baseCloud.list();
      },
    };

    const states = [];
    const engine = createSyncEngine({
      local,
      cloud,
      tombstones: baseLocal.tombstones,
      onState: (state) => states.push(state),
    });
    await engine.start();

    failNextCloudList = true;
    cloudSubs.forEach((cb) => cb([]));
    await settle();
    await baseLocal.create(bm(210, { title: "Local Queued" }));
    localSubs.forEach((cb) => cb(baseLocal.items));
    releaseCloudList();
    await settle();

    expect(states.some((s) => s.status === "error")).toBe(true);
    expect(baseCloud.docs.get(UUID(210))).toMatchObject({ title: "Local Queued" });
    expect(states[states.length - 1]).toEqual({ status: "synced" });
    engine.stop();
  });

  it("suppresses pushing progress on small edits and chunks bulk pushes with advancing progress", async () => {
    const local = localStore();
    const putSizes = [];
    const baseCloud = cloudStore();
    const cloud = {
      ...baseCloud,
      async putMany(items) {
        putSizes.push(items.length);
        return baseCloud.putMany(items);
      },
    };

    const states = [];
    const engine = createSyncEngine({
      local,
      cloud,
      tombstones: local.tombstones,
      onState: (state) => states.push(state),
    });
    await engine.start();

    // Small edit (1 item) should push quietly without flashing a pushing bar.
    await local.create(bm(220, { title: "Quiet Edit" }));
    await settle();
    expect(states.some((s) => s.progress?.phase === "pushing")).toBe(false);

    // Restart on a bulk local set (> 25 items) to exercise chunked push progress.
    engine.stop();
    const bulkLocal = localStore();
    const bulkCloudBase = cloudStore();
    const bulkPutSizes = [];
    const bulkCloud = {
      ...bulkCloudBase,
      async putMany(items) {
        bulkPutSizes.push(items.length);
        return bulkCloudBase.putMany(items);
      },
    };
    const bulkTotal = 35;
    bulkLocal.items = Array.from({ length: bulkTotal }, (_, i) =>
      bm(300 + i, { title: `Bulk ${i}` })
    );
    const bulkStates = [];
    const bulkEngine = createSyncEngine({
      local: bulkLocal,
      cloud: bulkCloud,
      tombstones: bulkLocal.tombstones,
      onState: (state) => bulkStates.push(state),
    });
    await bulkEngine.start();

    expect(bulkPutSizes).toEqual([25, 10]);
    expect(bulkStates).toContainEqual({
      status: "syncing",
      progress: { phase: "pushing", done: 0, total: bulkTotal },
    });
    expect(bulkStates).toContainEqual({
      status: "syncing",
      progress: { phase: "pushing", done: 25, total: bulkTotal },
    });
    expect(bulkStates).toContainEqual({
      status: "syncing",
      progress: { phase: "pushing", done: bulkTotal, total: bulkTotal },
    });
    expect(bulkStates[bulkStates.length - 1]).toEqual({ status: "synced" });
    bulkEngine.stop();
  });

  it("retries only missing items and does not duplicate landed bookmarks when bulkAdd fails partway", async () => {
    const baseLocal = localStore();
    const retriedCreates = [];
    const local = {
      ...baseLocal,
      create: async (item) => {
        retriedCreates.push(item.uuid);
        return baseLocal.create(item);
      },
      bulkAdd: async (items) => {
        await baseLocal.create(items[0]);
        await baseLocal.create(items[1]);
        throw new Error("partial Chrome quota failure");
      },
    };
    const cloud = cloudStore();
    cloud.docs.set(UUID(401), bm(401, { title: "One" }));
    cloud.docs.set(UUID(402), bm(402, { title: "Two" }));
    cloud.docs.set(UUID(403), bm(403, { title: "Three" }));

    const engine = createSyncEngine({ local, cloud, tombstones: baseLocal.tombstones });
    await engine.start();
    await settle();

    expect(retriedCreates).toEqual([UUID(403)]);
    expect(baseLocal.items.map((b) => b.uuid).sort()).toEqual([UUID(401), UUID(402), UUID(403)]);
    expect(cloud.docs.size).toBe(3);

    // A follow-up local reconcile must not create duplicates or re-upload fresh uuids.
    await baseLocal.create(bm(404, { title: "Four" }));
    await settle();
    expect(baseLocal.items).toHaveLength(4);
    expect(cloud.docs.size).toBe(4);
    engine.stop();
  });

  it("re-reads tombstones after the guarded local list() so concurrent deletions are not recreated", async () => {
    const local = localStore();
    const tombstones = local.tombstones;
    local.items = [
      bm(410, { title: "First Del", updatedAt: daysAgo(2) }),
      bm(411, { title: "Second Del", updatedAt: daysAgo(2) }),
    ];
    const cloud = cloudStore();
    cloud.docs.set(UUID(410), bm(410, { title: "First Del", updatedAt: daysAgo(2) }));
    cloud.docs.set(UUID(411), bm(411, { title: "Second Del", updatedAt: daysAgo(2) }));

    let releaseCloud;
    const cloudGate = new Promise((resolve) => {
      releaseCloud = resolve;
    });
    const realCloudList = cloud.list.bind(cloud);
    let cloudCalls = 0;
    cloud.list = async () => {
      cloudCalls += 1;
      if (cloudCalls === 1) await cloudGate;
      return realCloudList();
    };

    const realLocalList = local.list.bind(local);
    let localCalls = 0;
    let triggerSecondDelete = false;
    local.list = async () => {
      localCalls += 1;
      const items = await realLocalList();
      if (localCalls === 2 && triggerSecondDelete) {
        triggerSecondDelete = false;
        const second = local.items.find((b) => b.uuid === UUID(411));
        await local.removeMany([second.id]);
        return realLocalList();
      }
      return items;
    };

    const engine = createSyncEngine({ local, cloud, tombstones });
    const startPromise = engine.start();
    await settle();
    const first = local.items.find((b) => b.uuid === UUID(410));
    await local.removeMany([first.id]);
    triggerSecondDelete = true;
    releaseCloud();
    await startPromise;
    await settle();

    expect(local.items).toHaveLength(0);
    expect(cloud.docs.get(UUID(410))).toMatchObject({ deleted: true });
    expect(cloud.docs.get(UUID(411))).toMatchObject({ deleted: true });
    engine.stop();
  });
});
