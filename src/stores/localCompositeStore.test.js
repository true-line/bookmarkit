import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { installFakeChromeBookmarks } from "../test/fakeChromeBookmarks.js";
import { createLocalCompositeStore, orphanMetaKeys } from "./localCompositeStore.js";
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
