import React from "react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { render, act } from "@testing-library/react";

const embedTexts = vi.fn();

vi.mock("../llm/embeddings.js", async (importOriginal) => ({
  ...(await importOriginal()),
  embedTexts,
}));

const { useSemanticSearch } = await import("./useSemanticSearch.js");
const { contentHash, embeddingText } = await import("../utils/semanticSearch.js");
const { embeddingSource } = await import("../llm/embeddings.js");
const { INDEX_STORAGE_KEY } = await import("../utils/indexStorage.js");
const { fakeIndexedDB } = await import("../test/fakeIndexedDB.js");

const INDEX_KEY = "bookmarkit.semanticIndex";

const bookmark = (id, over = {}) => ({
  id,
  title: `Title ${id}`,
  description: "",
  tags: [],
  url: `https://example.com/${id}`,
  folderId: "",
  ...over,
});

let semantic;

const Probe = (props) => {
  semantic = useSemanticSearch(props);
  return (
    <span>
      {semantic.indexing ? "indexing" : "idle"} / {semantic.indexSaveFailed ? "unsaved" : "saved"}
    </span>
  );
};

const setup = (props = {}) =>
  render(<Probe provider="openai" providerOptions={{ apiKey: "k" }} locked={false} {...props} />);

/** A vector pointing at whichever axis this id should sit on. */
const axis = (n) => [n === 0 ? 1 : 0, n === 1 ? 1 : 0];

beforeEach(() => {
  embedTexts.mockReset();
  localStorage.clear();
});

afterEach(() => {
  localStorage.clear();
});

describe("useSemanticSearch (#46)", () => {
  it("embeds the collection, then ranks the query against it", async () => {
    const list = [bookmark("0"), bookmark("1")];
    embedTexts
      .mockResolvedValueOnce([axis(0), axis(1)]) // the collection
      .mockResolvedValueOnce([axis(1)]); // the query
    setup();

    let ids;
    await act(async () => {
      ids = await semantic.search("something like title 1", list);
    });

    expect(ids).toEqual(["1"]);
  });

  it("remembers vectors, so a second search only embeds the query", async () => {
    const list = [bookmark("0")];
    embedTexts.mockResolvedValue([axis(0)]);
    setup();

    await act(async () => {
      await semantic.search("first", list);
    });
    const afterFirst = embedTexts.mock.calls.length;
    await act(async () => {
      await semantic.search("second", list);
    });

    // The collection was embedded once; each search embeds its own query.
    expect(embedTexts.mock.calls.length).toBe(afterFirst + 1);
    expect(JSON.parse(localStorage.getItem(INDEX_KEY))["0"].hash).toBe(
      contentHash(embeddingText(list[0]))
    );
  });

  it("re-embeds a bookmark whose text changed", async () => {
    const before = bookmark("0");
    embedTexts.mockResolvedValue([axis(0)]);
    setup();

    await act(async () => {
      await semantic.search("q", [before]);
    });
    embedTexts.mockClear();
    await act(async () => {
      await semantic.search("q", [{ ...before, title: "A different title entirely" }]);
    });

    // Once for the changed bookmark, once for the query.
    expect(embedTexts).toHaveBeenCalledTimes(2);
  });

  it("forgets a bookmark that is gone", async () => {
    embedTexts.mockResolvedValue([axis(0)]);
    setup();

    await act(async () => {
      await semantic.search("q", [bookmark("0")]);
    });
    embedTexts.mockResolvedValue([axis(1)]);
    await act(async () => {
      await semantic.search("q", [bookmark("1")]);
    });

    expect(Object.keys(JSON.parse(localStorage.getItem(INDEX_KEY)))).toEqual(["1"]);
  });

  it("says nothing rather than failing when the provider does", async () => {
    embedTexts.mockRejectedValue(new Error("429 slow down"));
    setup();

    let ids;
    await act(async () => {
      ids = await semantic.search("q", [bookmark("0")]);
    });

    expect(ids).toEqual([]);
  });

  it("asks nothing of a provider with no embeddings endpoint", async () => {
    setup({ provider: "grok" });

    let ids;
    await act(async () => {
      ids = await semantic.search("q", [bookmark("0")]);
    });

    expect(ids).toEqual([]);
    expect(embedTexts).not.toHaveBeenCalled();
  });

  // A provider name is not consent, and searching sends the query out.
  it("asks nothing without a usable key, or while one is locked", async () => {
    setup({ providerOptions: {} });
    await act(async () => {
      await semantic.search("q", [bookmark("0")]);
    });
    expect(embedTexts).not.toHaveBeenCalled();

    setup({ locked: true });
    await act(async () => {
      await semantic.search("q", [bookmark("0")]);
    });
    expect(embedTexts).not.toHaveBeenCalled();
  });

  it("has nothing to search for when the query is blank", async () => {
    setup();

    await act(async () => {
      await semantic.search("   ", [bookmark("0")]);
    });

    expect(embedTexts).not.toHaveBeenCalled();
  });

  // Codex-review P1: with the search box unlocked, a second query can arrive
  // while the first is still rebuilding the index. The rebuilds serialize —
  // the second waits for the first to commit and then re-checks what is still
  // missing — so the collection is never embedded twice.
  it("re-embeds the collection once for concurrent searches", async () => {
    const list = [bookmark("0"), bookmark("1")];
    let releaseCollection;
    let collectionStarted;
    const started = new Promise((resolve) => {
      collectionStarted = resolve;
    });
    embedTexts
      .mockImplementationOnce(() => {
        collectionStarted();
        return new Promise((resolve) => {
          releaseCollection = resolve;
        });
      })
      .mockResolvedValue([axis(0)]);
    setup();

    await act(async () => {
      const first = semantic.search("first", list);
      const second = semantic.search("second", list);
      await started; // the first rebuild is now mid-embed
      releaseCollection([axis(0), axis(1)]);
      await Promise.all([first, second]);
    });

    // One collection batch (both bookmarks), one query vector per search.
    expect(embedTexts.mock.calls.filter((call) => call[2].length === 2)).toHaveLength(1);
    expect(embedTexts).toHaveBeenCalledTimes(3);
  });

  it("commits a mid-rebuild snapshot's fresh text over the older one", async () => {
    const original = bookmark("0");
    const edited = { ...original, title: "A different title entirely" };
    let releaseFirst;
    let firstStarted;
    const started = new Promise((resolve) => {
      firstStarted = resolve;
    });
    embedTexts
      .mockImplementationOnce(() => {
        firstStarted();
        return new Promise((resolve) => {
          releaseFirst = resolve;
        });
      })
      .mockResolvedValue([axis(0)]);
    setup();

    await act(async () => {
      const first = semantic.search("q", [original]); // slow refresh, old text
      const second = semantic.search("q", [edited]); // arrives mid-rebuild
      await started;
      releaseFirst([axis(0)]);
      await Promise.all([first, second]);
    });

    // The second search waited out the first rebuild, saw the stored hash no
    // longer matched the edited text, and earned its own vector for it.
    expect(embedTexts.mock.calls.map((call) => call[2])).toEqual([
      [embeddingText(original)],
      ["q"],
      [embeddingText(edited)],
      ["q"],
    ]);
    expect(JSON.parse(localStorage.getItem(INDEX_KEY))["0"].hash).toBe(
      contentHash(embeddingText(edited))
    );
  });
});

// #363: the index moved to IndexedDB — a storage-layer story, told in
// utils/indexStorage.test.js. What the hook owns is the rule around it: a
// refused save is reported once rather than swallowed, and an index read back
// from storage is one the session does not have to earn again.
describe("#363: the index and its refused save", () => {
  beforeEach(() => {
    // jsdom has no IndexedDB; keep that explicit so the fallback path is the
    // one under test unless a test installs the fake.
    vi.stubGlobal("indexedDB", undefined);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("says once that the index could not be saved, until a write lands", async () => {
    // The issue's test shape: a failing writeSetting. Without IndexedDB the
    // storage helper writes through to it, so breaking localStorage's setItem
    // breaks exactly that link.
    const setItem = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    const list = [bookmark("0")];
    embedTexts.mockResolvedValue([axis(0)]);
    setup();

    await act(async () => {
      await semantic.search("first", list);
    });
    expect(semantic.indexSaveFailed).toBe(true);

    // A second refused write reports nothing new — the flag, not a fresh error.
    await act(async () => {
      await semantic.search("second", list);
    });
    expect(semantic.indexSaveFailed).toBe(true);

    // A write that lands clears the report.
    setItem.mockRestore();
    await act(async () => {
      await semantic.search("third", [{ ...list[0], title: "A different title entirely" }]);
    });
    expect(semantic.indexSaveFailed).toBe(false);
  });

  it("keeps a 5,000-bookmark index across sessions on the default model", async () => {
    // 1,536 dimensions is text-embedding-3-small's — the size the settings
    // store's 10 MiB quota choked on at roughly 540 bookmarks.
    const vector = Array.from({ length: 1536 }, (_, i) => (i % 97) / 97);
    const library = Array.from({ length: 5000 }, (_, i) => bookmark(`bm-${i}`));
    embedTexts.mockImplementation(async (_provider, _options, texts) => texts.map(() => vector));
    vi.stubGlobal("indexedDB", fakeIndexedDB());
    const first = setup();

    await act(async () => {
      await semantic.search("q", library);
    });

    // 100 collection batches of 50, plus this session's query.
    expect(embedTexts.mock.calls).toHaveLength(101);
    expect(semantic.indexSaveFailed).toBe(false);

    // The next session reads the same IndexedDB and earns only its query.
    first.unmount();
    setup();

    let ids;
    await act(async () => {
      ids = await semantic.search("a different query", library);
    });

    expect(embedTexts.mock.calls).toHaveLength(102);
    // Every stored vector is the query's own, so the ranking tops out at its
    // limit of 20 — read from storage, not from this session's memory.
    expect(ids).toHaveLength(20);
  });

  it("reads an index from the settings store instead of re-embedding it", async () => {
    const list = [bookmark("0")];
    const source = embeddingSource("openai", { apiKey: "k" });
    localStorage.setItem(
      INDEX_STORAGE_KEY,
      JSON.stringify({
        0: { hash: contentHash(embeddingText(list[0])), source, vector: axis(0) },
      })
    );
    embedTexts.mockResolvedValue([axis(0)]);
    setup();

    let ids;
    await act(async () => {
      ids = await semantic.search("q", list);
    });

    // One request, for the query itself: the stored vector answered.
    expect(embedTexts).toHaveBeenCalledTimes(1);
    expect(embedTexts.mock.calls[0][2]).toEqual(["q"]);
    expect(ids).toEqual(["0"]);
  });
});
