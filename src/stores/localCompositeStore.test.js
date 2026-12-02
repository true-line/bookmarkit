import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installFakeChromeBookmarks } from "../test/fakeChromeBookmarks.js";
import { createLocalCompositeStore, orphanMetaKeys } from "./localCompositeStore.js";
import { readTombstones } from "./syncTombstones.js";
import { isBookmarkUuid, mintBookmarkUuid } from "../utils/bookmarkUuid.js";

describe("orphanMetaKeys (#16)", () => {
  it("returns bm_meta keys whose bookmark id is no longer valid", () => {
    const keys = ["bm_meta:1", "bm_meta:2", "bm_meta:3"];
    const valid = new Set(["2"]);
    expect(orphanMetaKeys(keys, valid)).toEqual(["bm_meta:1", "bm_meta:3"]);
  });

  it("ignores non-metadata keys", () => {
    const keys = ["bm_current_theme", "bm_themes", "bm_meta:1"];
    expect(orphanMetaKeys(keys, new Set())).toEqual(["bm_meta:1"]);
  });

  it("returns [] when every id is still valid", () => {
    const keys = ["bm_meta:1", "bm_meta:2"];
    expect(orphanMetaKeys(keys, new Set(["1", "2"]))).toEqual([]);
  });

  it("tolerates null/empty keys", () => {
    expect(orphanMetaKeys([null, undefined, ""], new Set())).toEqual([]);
    expect(orphanMetaKeys(null, new Set())).toEqual([]);
  });
});

describe("teardown (#19)", () => {
  let fake;

  beforeEach(() => {
    fake = installFakeChromeBookmarks();
    localStorage.clear();
  });

  afterEach(() => {
    delete globalThis.chrome;
  });

  it("releases the underlying chrome listeners and the pending debounced notify", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const seen = [];
    store.subscribe((all) => seen.push(all));

    store.teardown();
    // Longer than the 50ms notify debounce that init() scheduled.
    await new Promise((resolve) => setTimeout(resolve, 80));

    expect(seen).toEqual([]);
    expect(fake.listenerCount).toBe(0);
  });
});

// #409: the per-bookmark uuid — the identity the cloud sync layer will key
// on, since Chrome's own ids differ per device. Minted on every write path,
// backfilled on read, and reused forever after.
describe("per-bookmark uuid (#409)", () => {
  beforeEach(() => {
    installFakeChromeBookmarks();
    localStorage.clear();
  });

  afterEach(() => {
    delete globalThis.chrome;
  });

  it("mints a stable uuid on create and keeps it on every later read", async () => {
    const store = createLocalCompositeStore();
    await store.init();

    const created = await store.create({ title: "Kept", url: "https://kept.example" });

    expect(isBookmarkUuid(created.uuid)).toBe(true);
    expect((await store.list()).find((b) => b.id === created.id).uuid).toBe(created.uuid);
    expect((await store.list()).find((b) => b.id === created.id).uuid).toBe(created.uuid);
  });

  it("backfills a uuid for bookmarks that predate it, keeping the rest of the metadata", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const created = await store.create({ title: "Old", url: "https://old.example" });
    // A meta entry from before uuids existed.
    localStorage.setItem(`bm_meta:${created.id}`, JSON.stringify({ description: "kept meta" }));

    const uuid = (await store.list()).find((b) => b.id === created.id).uuid;

    expect(isBookmarkUuid(uuid)).toBe(true);
    const stored = JSON.parse(localStorage.getItem(`bm_meta:${created.id}`));
    expect(stored.uuid).toBe(uuid);
    expect(stored.description).toBe("kept meta");
  });

  it("re-mints when what is stored was never a uuid", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const created = await store.create({ title: "Junk", url: "https://junk.example" });
    localStorage.setItem(`bm_meta:${created.id}`, JSON.stringify({ uuid: "42" }));

    const uuid = (await store.list()).find((b) => b.id === created.id).uuid;

    // Chrome's device-local id shape must never become cloud identity.
    expect(isBookmarkUuid(uuid)).toBe(true);
    expect(JSON.parse(localStorage.getItem(`bm_meta:${created.id}`)).uuid).toBe(uuid);
  });

  it("keeps the uuid an undo restore or import already carries, minting only for missing ones", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const preserved = mintBookmarkUuid();

    const added = await store.bulkAdd([
      { title: "Carried", url: "https://carried.example", uuid: preserved },
      { title: "Fresh", url: "https://fresh.example" },
    ]);

    expect(added.find((b) => b.title === "Carried").uuid).toBe(preserved);
    expect(isBookmarkUuid(added.find((b) => b.title === "Fresh").uuid)).toBe(true);
  });

  it("survives a metadata value that parses to a primitive, and mints over it", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const created = await store.create({ title: "Weird", url: "https://weird.example" });
    localStorage.setItem(`bm_meta:${created.id}`, JSON.stringify("corrupt"));

    const listed = await store.list();

    // The primitive was always "no metadata"; it stays so — the uuid mints
    // over it instead of the whole list dying on the backfill's assignment.
    expect(isBookmarkUuid(listed.find((b) => b.id === created.id).uuid)).toBe(true);
    expect(isBookmarkUuid(JSON.parse(localStorage.getItem(`bm_meta:${created.id}`)).uuid)).toBe(
      true
    );
  });

  // #409 phase 2: the sync engine's applies carry the moment the change
  // happened; restamping would corrupt last-write-wins at the next reconcile.
  it("honors an explicit updatedAt in a patch instead of restamping", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const created = await store.create({ title: "Stamped", url: "https://stamped.example" });

    await store.update(created.id, {
      title: "Applied",
      updatedAt: "2026-06-01T00:00:00.000Z",
    });

    expect((await store.list()).find((b) => b.id === created.id).updatedAt).toBe(
      "2026-06-01T00:00:00.000Z"
    );
  });

  it("keeps the failure reason of a bookmark adopted from the cloud", async () => {
    const store = createLocalCompositeStore();
    await store.init();

    const created = await store.create({
      title: "Dead",
      url: "https://dead.example/",
      urlStatus: "invalid",
      urlStatusReason: "http:404",
    });

    const listed = (await store.list()).find((b) => b.id === created.id);
    expect(listed.urlStatus).toBe("invalid");
    expect(listed.urlStatusReason).toBe("http:404");
  });
});

describe("deletion tombstones (#409 phase 4)", () => {
  beforeEach(() => {
    installFakeChromeBookmarks();
    localStorage.clear();
  });

  afterEach(() => {
    delete globalThis.chrome;
    localStorage.clear();
  });

  it("records tombstones on remove and removeMany and clears on restore with same uuid", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const a = await store.create({ title: "A", url: "https://a.example" });
    const b = await store.create({ title: "B", url: "https://b.example" });
    const c = await store.create({ title: "C", url: "https://c.example" });

    await store.remove(a.id);
    expect(readTombstones()[a.uuid]).toEqual(expect.any(String));

    await store.removeMany([b.id, c.id]);
    const all = readTombstones();
    expect(all[b.uuid]).toEqual(expect.any(String));
    expect(all[c.uuid]).toEqual(expect.any(String));

    // Undo / restore reuses the same uuid and clears its tombstone.
    await store.create({ title: "A", url: "https://a.example", uuid: a.uuid });
    expect(readTombstones()[a.uuid]).toBeUndefined();
    expect(readTombstones()[b.uuid]).toEqual(expect.any(String));
  });

  it("records tombstones for replaced-out uuids on bulkReplace and clears kept/bulkAdded uuids", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const kept = await store.create({ title: "Kept", url: "https://kept.example" });
    const dropped = await store.create({ title: "Dropped", url: "https://dropped.example" });

    await store.bulkReplace([{ title: "Kept", url: "https://kept.example", uuid: kept.uuid }]);

    const tombs = readTombstones();
    expect(tombs[dropped.uuid]).toEqual(expect.any(String));
    expect(tombs[kept.uuid]).toBeUndefined();

    // Restoring dropped via bulkAdd clears its tombstone
    await store.bulkAdd([{ title: "Dropped", url: "https://dropped.example", uuid: dropped.uuid }]);
    expect(readTombstones()[dropped.uuid]).toBeUndefined();
  });

  it("records a tombstone in list() when a bookmark was deleted directly in Chrome", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const kept = await store.create({ title: "Kept", url: "https://kept.example" });
    const item = await store.create({ title: "Chrome Deleted", url: "https://chrome-del.example" });

    // Direct Chrome deletion outside BookmarkIt leaves orphaned bm_meta:<id>
    await globalThis.chrome.bookmarks.remove(item.id);
    const listed = await store.list();

    expect(listed.map((b) => b.uuid)).toEqual([kept.uuid]);
    expect(readTombstones()[item.uuid]).toEqual(expect.any(String));
    expect(localStorage.getItem(`bm_meta:${item.id}`)).toBeNull();
  });

  it("records tombstones in list() when all remaining bookmarks are deleted directly in Chrome", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const a = await store.create({ title: "A", url: "https://a.example" });
    const b = await store.create({ title: "B", url: "https://b.example" });

    await globalThis.chrome.bookmarks.remove(a.id);
    await globalThis.chrome.bookmarks.remove(b.id);
    const listed = await store.list();

    expect(listed).toEqual([]);
    const tombs = readTombstones();
    expect(tombs[a.uuid]).toEqual(expect.any(String));
    expect(tombs[b.uuid]).toEqual(expect.any(String));
    expect(localStorage.getItem(`bm_meta:${a.id}`)).toBeNull();
    expect(localStorage.getItem(`bm_meta:${b.id}`)).toBeNull();
  });

  it("preserves bm_meta and skips tombstones when list() recreates a missing root folder", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const a = await store.create({ title: "A", url: "https://a.example" });
    const b = await store.create({ title: "B", url: "https://b.example" });
    const originalGetTree = globalThis.chrome.bookmarks.getTree;
    let emptyRootCreated = false;
    globalThis.chrome.bookmarks.getTree = async () => [
      {
        id: "0",
        title: "",
        children: [
          {
            id: "1",
            title: "Bookmarks bar",
            children: emptyRootCreated
              ? [{ id: "recreated-root", title: "bookmarkit", children: [] }]
              : [],
          },
        ],
      },
    ];
    const originalGetChildren = globalThis.chrome.bookmarks.getChildren;
    globalThis.chrome.bookmarks.getChildren = async (parentId) =>
      parentId === "recreated-root" ? [] : originalGetChildren(parentId);
    try {
      // First read sees no bookmarkit root and recreates it empty; second read sees that empty root.
      expect(await store.list()).toEqual([]);
      emptyRootCreated = true;
      expect(await store.list()).toEqual([]);
      expect(readTombstones()).toEqual({});
      expect(localStorage.getItem(`bm_meta:${a.id}`)).not.toBeNull();
      expect(localStorage.getItem(`bm_meta:${b.id}`)).not.toBeNull();
    } finally {
      globalThis.chrome.bookmarks.getTree = originalGetTree;
      globalThis.chrome.bookmarks.getChildren = originalGetChildren;
    }
  });

  it("does not tombstone a bookmark created while list() is awaiting Chrome", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const existing = await store.create({ title: "Existing", url: "https://existing.example" });

    // Intercept chrome.bookmarks.getChildren so create() finishes while list() is mid-flight
    const origGetChildren = globalThis.chrome.bookmarks.getChildren;
    let createDuringRead;
    globalThis.chrome.bookmarks.getChildren = async (parentId) => {
      const result = await origGetChildren(parentId);
      if (createDuringRead) {
        const fn = createDuringRead;
        createDuringRead = null;
        await fn();
      }
      return result;
    };

    let created;
    createDuringRead = async () => {
      globalThis.chrome.bookmarks.getChildren = origGetChildren;
      created = await store.create({ title: "Concurrent", url: "https://concurrent.example" });
    };

    await store.list();

    expect(created).toBeDefined();
    expect(readTombstones()).toEqual({});
    expect(localStorage.getItem(`bm_meta:${created.id}`)).not.toBeNull();
    const listed = await store.list();
    expect(listed.map((b) => b.uuid)).toEqual([existing.uuid, created.uuid]);
  });

  it("does not tombstone a bookmark created by another context (popup) while list() awaits Chrome", async () => {
    const appStore = createLocalCompositeStore();
    const popupStore = createLocalCompositeStore();
    await appStore.init();
    const existing = await appStore.create({ title: "Existing", url: "https://existing.example" });

    const origGetChildren = globalThis.chrome.bookmarks.getChildren;
    let createFromPopup;
    globalThis.chrome.bookmarks.getChildren = async (parentId) => {
      const result = await origGetChildren(parentId);
      if (createFromPopup) {
        const fn = createFromPopup;
        createFromPopup = null;
        await fn();
      }
      return result;
    };

    let popupCreated;
    createFromPopup = async () => {
      globalThis.chrome.bookmarks.getChildren = origGetChildren;
      popupCreated = await popupStore.create({
        title: "From Popup",
        url: "https://popup.example",
      });
    };

    await appStore.list();

    expect(popupCreated).toBeDefined();
    expect(readTombstones()).toEqual({});
    expect(localStorage.getItem(`bm_meta:${popupCreated.id}`)).not.toBeNull();
    const listed = await appStore.list();
    expect(listed.map((b) => b.uuid)).toEqual([existing.uuid, popupCreated.uuid]);
  });

  it("bumps updatedAt strictly past cleared tombstone when restoring/undoing a deleted bookmark", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const oldTs = "2026-01-01T00:00:00.000Z";
    const deleted = await store.create({
      title: "Deleted",
      url: "https://deleted.example",
      updatedAt: oldTs,
    });

    await store.remove(deleted.id);
    const tombTs = readTombstones()[deleted.uuid];
    expect(Date.parse(tombTs)).toBeGreaterThan(Date.parse(oldTs));

    // Restoring via create or bulkAdd with the pre-delete timestamp must advance
    // updatedAt past the cleared tombstone so synced cloud tombstones do not re-delete it.
    const restoredCreate = await store.create({
      title: "Deleted",
      url: "https://deleted.example",
      uuid: deleted.uuid,
      updatedAt: oldTs,
    });
    expect(readTombstones()[deleted.uuid]).toBeUndefined();
    expect(Date.parse(restoredCreate.updatedAt)).toBeGreaterThan(Date.parse(tombTs));

    await store.remove(restoredCreate.id);
    const tombTs2 = readTombstones()[deleted.uuid];
    const [restoredBulk] = await store.bulkAdd([
      {
        title: "Deleted",
        url: "https://deleted.example",
        uuid: deleted.uuid,
        updatedAt: oldTs,
      },
    ]);
    expect(readTombstones()[deleted.uuid]).toBeUndefined();
    expect(Date.parse(restoredBulk.updatedAt)).toBeGreaterThan(Date.parse(tombTs2));
  });

  it("does not tombstone or delete metadata when Chrome removal fails in removeMany", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const a = await store.create({ title: "A", url: "https://a.example" });
    const b = await store.create({ title: "B", url: "https://b.example" });

    const origRemove = globalThis.chrome.bookmarks.remove;
    globalThis.chrome.bookmarks.remove = async (id) => {
      if (id === b.id) throw new Error("remove-failed");
      return origRemove(id);
    };
    try {
      await store.removeMany([a.id, b.id]);
    } finally {
      globalThis.chrome.bookmarks.remove = origRemove;
    }

    expect(readTombstones()[a.uuid]).toEqual(expect.any(String));
    expect(readTombstones()[b.uuid]).toBeUndefined();
    expect(localStorage.getItem(`bm_meta:${a.id}`)).toBeNull();
    expect(localStorage.getItem(`bm_meta:${b.id}`)).not.toBeNull();
    expect((await store.list()).map((item) => item.uuid)).toEqual([b.uuid]);
  });

  it("flushes subscribers immediately on explicit bulkAdd writes even during Chrome event bursts", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const snapshots = [];
    store.subscribe((all) => snapshots.push(all.length));

    await store.bulkAdd([
      { title: "One", url: "https://one.example" },
      { title: "Two", url: "https://two.example" },
    ]);
    await store.bulkAdd([{ title: "Three", url: "https://three.example" }]);

    // Even immediately after await (before the 50ms debounce expires), subscribers already saw both flushes.
    expect(snapshots).toEqual([2, 3]);
    store.teardown();
  });

  it("preserves explicit patch.createdAt in update", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const created = await store.create({
      title: "Original",
      url: "https://orig.example",
      createdAt: "2024-01-01T00:00:00.000Z",
    });

    const olderCreatedAt = "2023-05-01T12:00:00.000Z";
    await store.update(created.id, { createdAt: olderCreatedAt });
    expect((await store.list()).find((b) => b.id === created.id).createdAt).toBe(olderCreatedAt);
    store.teardown();
  });

  it("records tombstones when the bookmarkit Chrome folder itself is deleted directly", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const item = await store.create({ title: "Folder Victim", url: "https://victim.example" });

    const [tree] = await globalThis.chrome.bookmarks.getTree();
    const bar = tree.children.find((n) => n.id === "1");
    const rootFolder = bar.children.find((n) => n.title === "bookmarkit");
    await globalThis.chrome.bookmarks.remove(rootFolder.id);

    const remaining = await store.list();
    expect(remaining).toEqual([]);
    expect(readTombstones()[item.uuid]).toEqual(expect.any(String));
    store.teardown();
  });

  it("does not reject completed writes when post-write notify list() fails", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    store.subscribe(() => {});

    const origGetTree = globalThis.chrome.bookmarks.getTree;
    let getTreeCalls = 0;
    globalThis.chrome.bookmarks.getTree = async () => {
      getTreeCalls += 1;
      if (getTreeCalls >= 2) throw new Error("transient read failure");
      return origGetTree();
    };

    try {
      const saved = await store.create({ title: "Saved", url: "https://saved.example" });
      expect(saved).toMatchObject({ title: "Saved", url: "https://saved.example" });
    } finally {
      globalThis.chrome.bookmarks.getTree = origGetTree;
    }
    store.teardown();
  });

  it("writes metadata and uuids for landed bookmarks when bulkAdd fails partway", async () => {
    const store = createLocalCompositeStore();
    await store.init();
    const u1 = mintBookmarkUuid();
    const u2 = mintBookmarkUuid();
    const u3 = mintBookmarkUuid();

    const origCreate = globalThis.chrome.bookmarks.create;
    globalThis.chrome.bookmarks.create = async (node) => {
      if (node.url === "https://fail.example") throw new Error("quota exceeded");
      return origCreate(node);
    };

    try {
      await expect(
        store.bulkAdd([
          { title: "One", url: "https://one.example", uuid: u1 },
          { title: "Fail", url: "https://fail.example", uuid: u2 },
          { title: "Three", url: "https://three.example", uuid: u3 },
        ])
      ).rejects.toThrow(/quota exceeded/);
    } finally {
      globalThis.chrome.bookmarks.create = origCreate;
    }

    const listed = await store.list();
    expect(listed.map((b) => [b.title, b.uuid])).toEqual([
      ["One", u1],
      ["Three", u3],
    ]);
    store.teardown();
  });
});
