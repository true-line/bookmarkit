import { describe, expect, it, vi } from "vitest";
import {
  COLLECTION_READ_TOOLS,
  executeBookmarksStats,
  executeGetAppState,
  executeGetBookmarks,
  executeListFolders,
  executeListTags,
  executeSearchBookmarks,
} from "./collectionRead.js";
import { DEFAULT_RESULT_LIMIT, MAX_RESULT_LIMIT, RISK_TIERS, SURFACES } from "../schema.js";

const LIST = [
  {
    id: "1",
    title: "Pinecone docs",
    url: "https://docs.pinecone.io/guides",
    description: "vector database docs",
    tags: ["Work", "AI"],
    rating: 4,
    folderId: "Work/ML",
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    lastOpenedAt: "2026-01-03T00:00:00.000Z",
    urlStatus: "valid",
    faviconUrl: "data:image/png,not-for-agents",
  },
  {
    id: "2",
    title: "Sourdough starter guide",
    url: "https://example.com/bread",
    tags: [],
    rating: 0,
    folderId: "",
  },
  {
    id: "3",
    title: "The Go Blog",
    url: "https://go.dev/blog",
    tags: ["work"],
    rating: 5,
    folderId: "Work",
    lastOpenedAt: "2026-02-01T00:00:00.000Z",
  },
  {
    id: "4",
    title: "Deprecation archive",
    url: "http://old.example.com",
    tags: ["archive"],
    rating: 1,
    folderId: "Work/ML/Old",
    urlStatus: "invalid",
    urlStatusReason: "http:404",
  },
];

const makeController = (list = LIST, extra = {}) => ({
  getBookmarks: () => list,
  getDisplayedBookmarks: () => list.slice(0, 2),
  getActiveStoreType: () => "local",
  getUiState: () => ({
    activeSmartView: "all",
    activeSavedViewId: null,
    selectedIds: ["1"],
  }),
  ...extra,
});

describe("collection.read tools (#395)", () => {
  it("matches text, tags, folder, unfiled, rating, fieldMatch, and state flags", async () => {
    const ctrl = makeController();
    expect(
      (await executeSearchBookmarks({ query: "pinecone" }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["1"]);
    expect(
      (await executeSearchBookmarks({ includeTags: ["work"] }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["1", "3"]);
    expect(
      (await executeSearchBookmarks({ excludeTags: ["work"] }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["2", "4"]);
    expect(
      (await executeSearchBookmarks({ folder: "Work" }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["1", "3", "4"]);
    expect(
      (await executeSearchBookmarks({ unfiled: true, folder: "Work" }, ctrl)).data.items.map(
        (i) => i.id
      )
    ).toEqual(["2"]);
    expect(
      (await executeSearchBookmarks({ minRating: 4 }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["1", "3"]);
    expect(
      (await executeSearchBookmarks({ unratedOnly: true }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["2"]);
    expect(
      (await executeSearchBookmarks({ brokenOnly: true }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["4"]);
    expect(
      (await executeSearchBookmarks({ neverOpened: true }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["2", "4"]);
    expect(
      (await executeSearchBookmarks({ untagged: true }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["2"]);
    expect(
      (
        await executeSearchBookmarks(
          { fieldMatch: { field: "title", op: "startsWith", value: "The" } },
          ctrl
        )
      ).data.items.map((i) => i.id)
    ).toEqual(["3"]);
    expect(
      (
        await executeSearchBookmarks(
          { fieldMatch: { field: "tags", op: "includes", value: "k,A" } },
          ctrl
        )
      ).data.items
    ).toEqual([]);
    expect(
      (
        await executeSearchBookmarks(
          { fieldMatch: { field: "tags", op: "includes", value: "chi" } },
          ctrl
        )
      ).data.items.map((i) => i.id)
    ).toEqual(["4"]);
  });

  it("keeps a real folder named 'unfiled' reachable by its own name", async () => {
    const colliding = [
      ...LIST,
      {
        id: "5",
        title: "In unfiled folder",
        url: "https://example.com/u",
        tags: [],
        rating: 0,
        folderId: "unfiled",
      },
    ];
    const ctrl = makeController(colliding);
    expect(
      (await executeSearchBookmarks({ folder: "unfiled" }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["5"]);
    expect(
      (await executeSearchBookmarks({ unfiled: true }, ctrl)).data.items.map((i) => i.id)
    ).toEqual(["2"]);
  });

  it("supports semantic and hybrid query modes via controller.semanticSearch", async () => {
    const semanticSearch = vi.fn(async () => ["2", "3"]);
    const ctrl = makeController(LIST, { semanticSearch });

    const hybrid = await executeSearchBookmarks({ query: "pinecone", mode: "hybrid" }, ctrl);
    expect(hybrid.data.items.map((i) => i.id)).toEqual(["1", "2", "3"]);

    const semanticOnly = await executeSearchBookmarks({ query: "baking", mode: "semantic" }, ctrl);
    expect(semanticOnly.data.items.map((i) => i.id)).toEqual(["2", "3"]);

    semanticSearch.mockClear();
    const webmcpRes = await executeSearchBookmarks({ query: "pinecone", mode: "semantic" }, ctrl, {
      surface: SURFACES.WEBMCP,
    });
    expect(semanticSearch).not.toHaveBeenCalled();
    expect(webmcpRes.data.items.map((i) => i.id)).toEqual(["1"]);
    expect(webmcpRes.meta).toEqual({ semanticSkipped: true });
  });

  it("paginates with offset and clamped limit, and leaks no faviconUrl", async () => {
    const ctrl = makeController();
    const res = await executeSearchBookmarks({ offset: 1, limit: 2 }, ctrl);
    expect(res.data).toMatchObject({ total: 4, offset: 1, limit: 2, truncated: true });
    expect(res.data.items.map((i) => i.id)).toEqual(["2", "3"]);
    expect((await executeSearchBookmarks({ limit: 0 }, ctrl)).data.limit).toBe(
      DEFAULT_RESULT_LIMIT
    );
    expect((await executeSearchBookmarks({ limit: 999 }, ctrl)).data.limit).toBe(MAX_RESULT_LIMIT);

    const [item] = (await executeSearchBookmarks({ query: "pinecone" }, ctrl)).data.items;
    expect(item).not.toHaveProperty("faviconUrl");
  });

  it("fetches detailed items and reports missingIds in bookmarks_get", () => {
    const res = executeGetBookmarks({ ids: ["4", "missing"] }, makeController());
    expect(res.ok).toBe(true);
    expect(res.data.missingIds).toEqual(["missing"]);
    expect(res.data.items[0]).toMatchObject({
      id: "4",
      urlStatus: "invalid",
      urlStatusReason: "http:404",
      lastOpenedAt: null,
    });
    expect(res.data.items[0]).not.toHaveProperty("faviconUrl");
  });

  it("computes bookmarks_stats for all and displayed scopes", () => {
    const all = executeBookmarksStats({ scope: "all" }, makeController());
    expect(all.data).toEqual({
      scope: "all",
      total: 4,
      unfiled: 1,
      untagged: 1,
      unrated: 1,
      neverOpened: 2,
      broken: 1,
      folderCount: 3,
      tagCount: 3,
      activeStoreType: "local",
    });
    expect(executeBookmarksStats({ scope: "displayed" }, makeController()).data.total).toBe(2);
  });

  it("lists folders with parentPath filtering and pagination", () => {
    const ctrl = makeController();
    const all = executeListFolders({}, ctrl);
    expect(all.data.items).toEqual([
      { path: "Work", name: "Work", count: 1, total: 3 },
      { path: "Work/ML", name: "ML", count: 1, total: 2 },
      { path: "Work/ML/Old", name: "Old", count: 1, total: 1 },
    ]);
    expect(all.data.unfiled).toBe(1);
    expect(all.data.bookmarksTotal).toBe(4);

    const underWork = executeListFolders({ parentPath: "work", offset: 1, limit: 1 }, ctrl);
    expect(underWork.data).toMatchObject({
      items: [{ path: "Work/ML/Old", name: "Old", count: 1, total: 1 }],
      total: 2,
      offset: 1,
      limit: 1,
      truncated: false,
    });
  });

  it("lists normalized tags filtered by query and scope", () => {
    const res = executeListTags({ query: "wo" }, makeController());
    expect(res.data.items).toEqual([{ tag: "work", count: 2 }]);
  });

  it("returns app UI state via app_get_state", () => {
    const res = executeGetAppState({}, makeController());
    expect(res).toEqual({
      ok: true,
      data: { activeSmartView: "all", activeSavedViewId: null, selectedIds: ["1"] },
    });
  });

  it("marks every collection.read tool read-only with strict schema", () => {
    for (const tool of COLLECTION_READ_TOOLS) {
      expect(tool.toolset).toBe("collection.read");
      expect(tool.risk).toBe(RISK_TIERS.READ);
      expect(tool.annotations.readOnlyHint).toBe(true);
      expect(tool.inputSchema.additionalProperties).toBe(false);
    }
  });

  it("supports anyQueries, excludeQueries, includeAnyTags, and ids in bookmarks_search (#435)", async () => {
    const ctrl = makeController();
    const byAny = await executeSearchBookmarks(
      { anyQueries: ["pinecone", "sourdough", "old"], excludeQueries: ["deprecation"] },
      ctrl
    );
    expect(byAny.data.items.map((b) => b.id)).toEqual(["1", "2"]);

    const byIds = await executeSearchBookmarks({ ids: ["2", "4"] }, ctrl);
    expect(byIds.data.items.map((b) => b.id)).toEqual(["2", "4"]);

    const byAnyTag = await executeSearchBookmarks({ includeAnyTags: ["ai", "archive"] }, ctrl);
    expect(byAnyTag.data.items.map((b) => b.id)).toEqual(["1", "4"]);
  });
});
