import { describe, it, expect, beforeEach } from "vitest";

import { createSyncEngine } from "./syncEngine.js";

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
const localStore = () => {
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

  it("propagates a local deletion up, without resurrecting it", async () => {
    local.items = [bm(8)];
    cloud.docs.set(UUID(8), { ...bm(8) });
    await start();

    const node = local.items.find((b) => b.uuid === UUID(8));
    await local.removeMany([node.id]);
    await settle();

    expect(cloud.docs.has(UUID(8))).toBe(false);
    expect(local.calls.removeMany).toBe(1);
  });

  it("propagates a remote deletion down, without re-deleting up", async () => {
    local.items = [bm(9)];
    cloud.docs.set(UUID(9), { ...bm(9) });
    await start();
    const cloudRemoves = cloud.calls.removeMany;

    // Another device removes the cloud document.
    await cloud.removeMany([UUID(9)]);
    await settle();

    expect(local.items.some((b) => b.uuid === UUID(9))).toBe(false);
    // Only the external removal — the local one must not echo back up.
    expect(cloud.calls.removeMany).toBe(cloudRemoves + 1);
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
