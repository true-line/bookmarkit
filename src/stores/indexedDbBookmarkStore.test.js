import { IDBFactory } from "fake-indexeddb";
import { getStore, STORE_TYPES } from "./index.js";

const bookmark = (title, fields = {}) => ({
  title,
  url: `https://example.com/${title.toLowerCase()}`,
  ...fields,
});

let stores;

beforeEach(() => {
  vi.stubGlobal("indexedDB", new IDBFactory());
  stores = [];
});

afterEach(() => {
  stores.forEach((store) => store.teardown());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

async function openStore() {
  const store = await getStore(STORE_TYPES.INDEXED_DB);
  stores.push(store);
  await store.init();
  return store;
}

describe("IndexedDB bookmark store", () => {
  it("keeps fresh identities, edited metadata, and order when the library reopens", async () => {
    const store = await openStore();
    expect(await store.list()).toEqual([]);
    const alpha = await store.create(bookmark("Alpha", { id: null }));
    const [beta, gamma] = await store.bulkAdd([
      bookmark("Beta", { id: "extension-id", folderId: "Work/Research" }),
      bookmark("Gamma"),
    ]);
    await store.update(beta.id, { id: "overwrite", tags: ["reading"], rating: 4 });
    await store.reorderBookmarks([gamma.id, "missing", gamma.id]);
    store.teardown();

    const reopened = await openStore();
    const rows = await reopened.list();
    expect(beta.id).not.toBe("extension-id");
    expect(rows.map((row) => row.id)).toEqual([gamma.id, alpha.id, beta.id]);
    expect(rows[2]).toMatchObject({ folderId: "Work/Research", tags: ["reading"], rating: 4 });
  });

  it("emits one committed snapshot per batch and sorts without editing timestamps", async () => {
    const store = await openStore();
    const listener = vi.fn();
    const unsubscribe = store.subscribe(listener);
    const [zulu, alpha] = await store.bulkAdd([bookmark("Zulu"), bookmark("Alpha")]);
    expect(listener).toHaveBeenCalledTimes(1);
    await store.updateMany([
      { id: zulu.id, rating: 3, updatedAt: "2025-01-01T00:00:00Z" },
      { id: alpha.id, rating: 5, updatedAt: "2025-02-01T00:00:00Z" },
    ]);
    expect(listener).toHaveBeenCalledTimes(2);
    await store.persistSortedOrder({ sortBy: "rating", order: "desc" });
    expect(listener).toHaveBeenCalledTimes(3);
    expect(listener).toHaveBeenLastCalledWith([
      expect.objectContaining({ id: alpha.id, updatedAt: "2025-02-01T00:00:00Z" }),
      expect.objectContaining({ id: zulu.id, updatedAt: "2025-01-01T00:00:00Z" }),
    ]);

    await store.removeMany([alpha.id, "already-deleted"]);
    expect(listener).toHaveBeenCalledTimes(4);
    expect(listener).toHaveBeenLastCalledWith([expect.objectContaining({ id: zulu.id })]);
    unsubscribe();
    await store.remove(zulu.id);
    expect(listener).toHaveBeenCalledTimes(4);
    expect(await store.list()).toEqual([]);
  });

  it("rolls back a replacement when a later request cannot be cloned", async () => {
    const store = await openStore();
    const original = await store.create(bookmark("Original"));
    const listener = vi.fn();
    store.subscribe(listener);

    await expect(
      store.bulkReplace([bookmark("Valid"), bookmark("Invalid", { tags: [() => {}] })])
    ).rejects.toMatchObject({ name: "DataCloneError" });
    expect(await store.list()).toEqual([original]);
    expect(listener).not.toHaveBeenCalled();

    await store.bulkReplace([bookmark("Replacement", { id: original.id })]);
    expect(await store.list()).toEqual([
      expect.objectContaining({ title: "Replacement", id: expect.not.stringMatching(original.id) }),
    ]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("rejects an asynchronous request failure without keeping part of the batch", async () => {
    const store = await openStore();
    const original = await store.create(bookmark("Original"));
    const listener = vi.fn();
    store.subscribe(listener);
    vi.spyOn(crypto, "randomUUID").mockReturnValue(original.id);

    await expect(store.bulkReplace([bookmark("First"), bookmark("Second")])).rejects.toMatchObject({
      name: "ConstraintError",
    });
    expect(await store.list()).toEqual([original]);
    expect(listener).not.toHaveBeenCalled();
  });

  it("keeps concurrent writes from separate connections and refreshes the peer", async () => {
    const writer = await openStore();
    const peer = await openStore();
    const observed = vi.fn();
    peer.subscribe(observed);
    const [alpha, beta] = await Promise.all([
      writer.create(bookmark("Alpha")),
      peer.create(bookmark("Beta")),
    ]);
    const all = await writer.list();
    expect(all).toHaveLength(2);
    expect(all).toEqual(expect.arrayContaining([alpha, beta]));
    expect(all.map((row) => row.position)).toEqual([0, 1]);

    await writer.update(alpha.id, { rating: 3 });
    await vi.waitFor(() =>
      expect(observed).toHaveBeenLastCalledWith(
        expect.arrayContaining([expect.objectContaining({ id: alpha.id, rating: 3 })])
      )
    );
  });

  it("rejects missing storage and operations on a closed store", async () => {
    const store = await openStore();
    store.teardown();
    await expect(store.list()).rejects.toThrow("not open");
    await expect(store.create(bookmark("Unsaved"))).rejects.toThrow("not open");

    vi.stubGlobal("indexedDB", undefined);
    await expect(openStore()).rejects.toThrow("IndexedDB is unavailable");
  });
});
