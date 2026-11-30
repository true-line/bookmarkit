import { describe, it, expect, afterEach, vi } from "vitest";

import { fakeIndexedDB } from "../test/fakeIndexedDB.js";
import { INDEX_STORAGE_KEY, readIndexStore, writeIndexStore } from "./indexStorage.js";
import { readIndex } from "./semanticSearch.js";

const storedIndex = () => ({
  1: { hash: "h1", source: "openai|k|", vector: [1, 0] },
  2: { hash: "h2", source: "openai|k|", vector: [0, 1] },
});

describe("indexStorage (#363)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  /** jsdom has no IndexedDB; these tests say so out loud rather than assume it. */
  const withoutIndexedDB = () => vi.stubGlobal("indexedDB", undefined);

  it("keeps the plain object in IndexedDB when there is one", async () => {
    const fake = fakeIndexedDB();
    vi.stubGlobal("indexedDB", fake);
    const index = storedIndex();

    await expect(writeIndexStore(index)).resolves.toBe(true);

    // Structured clone territory: the object goes over as it is, no JSON pass.
    expect(fake.data.get(INDEX_STORAGE_KEY)).toEqual(index);
    expect(localStorage.getItem(INDEX_STORAGE_KEY)).toBeNull();
    await expect(readIndexStore()).resolves.toEqual(index);
  });

  it("reads back an index readIndex can parse", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB());
    await writeIndexStore(storedIndex());

    expect(readIndex(await readIndexStore())).toEqual(storedIndex());
  });

  it("writes through to the settings store without IndexedDB", async () => {
    withoutIndexedDB();
    const index = storedIndex();

    await expect(writeIndexStore(index)).resolves.toBe(true);

    expect(localStorage.getItem(INDEX_STORAGE_KEY)).toBe(JSON.stringify(index));
    await expect(readIndexStore()).resolves.toBe(JSON.stringify(index));
  });

  it("keeps the boolean honest when every store refuses", async () => {
    withoutIndexedDB();
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });

    await expect(writeIndexStore(storedIndex())).resolves.toBe(false);

    setItem.mockRestore();
  });

  it("falls back to the settings store when IndexedDB refuses to open", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB({ refuse: true }));
    const index = storedIndex();

    await expect(writeIndexStore(index)).resolves.toBe(true);

    expect(localStorage.getItem(INDEX_STORAGE_KEY)).toBe(JSON.stringify(index));
    await expect(readIndexStore()).resolves.toBe(JSON.stringify(index));
  });

  it("adopts an index saved before the move, and drops the old copy", async () => {
    const fake = fakeIndexedDB();
    vi.stubGlobal("indexedDB", fake);
    const index = storedIndex();
    localStorage.setItem(INDEX_STORAGE_KEY, JSON.stringify(index));

    await expect(readIndexStore()).resolves.toEqual(index);

    expect(fake.data.get(INDEX_STORAGE_KEY)).toEqual(index);
    expect(localStorage.getItem(INDEX_STORAGE_KEY)).toBeNull();
  });

  // Codex-review P2: the adoption write going to the settings-store fallback
  // would succeed and then be dropped by the very next line — deleting the
  // only persisted index for a session that ends before any IndexedDB write
  // lands.
  it("keeps the legacy copy when IndexedDB reads but refuses its write", async () => {
    const fake = fakeIndexedDB({ refuseWrites: true });
    vi.stubGlobal("indexedDB", fake);
    const index = storedIndex();
    localStorage.setItem(INDEX_STORAGE_KEY, JSON.stringify(index));

    // The session still gets the index — handed back as what the settings
    // store holds, which readIndex parses.
    await expect(readIndexStore()).resolves.toBe(JSON.stringify(index));

    expect(fake.data.size).toBe(0);
    expect(localStorage.getItem(INDEX_STORAGE_KEY)).toBe(JSON.stringify(index));
  });

  it("treats an unparsable legacy value as an index that was not there", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB());
    localStorage.setItem(INDEX_STORAGE_KEY, "{not json");

    await expect(readIndexStore()).resolves.toBe("{not json");

    // Adoption never happened, so nothing was dropped either.
    expect(localStorage.getItem(INDEX_STORAGE_KEY)).toBe("{not json");
  });

  it("answers undefined when nothing is stored anywhere", async () => {
    vi.stubGlobal("indexedDB", fakeIndexedDB());

    await expect(readIndexStore()).resolves.toBeUndefined();
  });
});
