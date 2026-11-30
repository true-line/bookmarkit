import { describe, expect, it, vi } from "vitest";
import { defaultRegistry } from "../registry.js";
import { ERROR_CODES, SURFACES, WRITE_POLICIES } from "../schema.js";
import {
  bookmarksDeleteTool,
  executeBulkEditBookmarks,
  executeCreateBookmark,
  executeDeleteBookmarks,
  executeHistoryUndo,
  executePersistOrder,
  executeUpdateBookmark,
} from "./bookmarksWrite.js";

const BASE_LIST = [
  {
    id: "1",
    title: "React Docs",
    url: "https://react.dev/learn?utm_source=x",
    description: "Official guide",
    tags: ["react", "docs"],
    rating: 4,
    folderId: "Work/FE",
    urlStatus: "valid",
  },
  {
    id: "2",
    title: "Unfiled Item",
    url: "https://example.org/post",
    description: "",
    tags: [],
    rating: 0,
    folderId: "",
  },
];

function makeController(overrides = {}) {
  return {
    getBookmarks: () => BASE_LIST,
    getDisplayedBookmarks: () => [BASE_LIST[0]],
    getUiState: () => ({ selectedIds: ["1", "2"] }),
    openBookmarkEditor: vi.fn(),
    createBookmark: vi.fn(async (payload) => ({ id: "created-1", ...payload })),
    updateBookmark: vi.fn(async (id, patch) => ({ id, ...patch })),
    bulkEditBookmarks: vi.fn(async () => {}),
    stageChangeReview: vi.fn(),
    stageDeletion: vi.fn(),
    deleteBookmarksDirect: vi.fn(async () => {}),
    persistSortedOrder: vi.fn(async () => {}),
    undoLast: vi.fn(async () => ({ undone: true, label: "Create" })),
    ...overrides,
  };
}

describe("bookmarks.write tools (#396)", () => {
  it("validates URL, detects duplicates, and supports propose vs apply in bookmarks_create", async () => {
    const ctrl = makeController();

    expect(
      (await executeCreateBookmark({ title: "XSS", url: "javascript:alert(1)" }, ctrl)).error.code
    ).toBe(ERROR_CODES.INVALID_URL);

    // Trailing slash / tracking query params collide cleanly via normalizeUrl
    const dup = await executeCreateBookmark(
      { title: "Dup", url: "https://www.react.dev/learn/" },
      ctrl
    );
    expect(dup.ok).toBe(false);
    expect(dup.error.code).toBe(ERROR_CODES.CONFLICT);

    const proposed = await executeCreateBookmark(
      {
        title: " New ",
        url: "https://new.example.com/a",
        tags: ["ai", "AI", "ml"],
        folderId: " Research / Agents ",
      },
      ctrl
    );
    expect(proposed.ok).toBe(true);
    expect(proposed.data.status).toBe("proposed");
    expect(ctrl.openBookmarkEditor).toHaveBeenCalledWith(
      expect.objectContaining({
        id: null,
        title: "New",
        tags: ["ai", "ml"],
        folderId: "Research/Agents",
      })
    );
    expect(ctrl.createBookmark).not.toHaveBeenCalled();

    const applied = await executeCreateBookmark(
      { title: "Dup Allowed", url: "https://react.dev/learn", allowDuplicate: true, mode: "apply" },
      ctrl
    );
    expect(applied.ok).toBe(true);
    expect(applied.data).toMatchObject({ status: "applied", id: "created-1" });
    expect(ctrl.createBookmark).toHaveBeenCalledTimes(1);
  });

  it("stages review rows or applies updates in bookmarks_update", async () => {
    const ctrl = makeController();

    expect(
      (await executeUpdateBookmark({ id: "missing", patch: { title: "X" } }, ctrl)).error.code
    ).toBe(ERROR_CODES.NOT_FOUND);
    expect((await executeUpdateBookmark({ id: "1", patch: {} }, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect(
      (await executeUpdateBookmark({ id: "1", patch: { url: "file:///etc/passwd" } }, ctrl)).error
        .code
    ).toBe(ERROR_CODES.INVALID_URL);

    const unchanged = await executeUpdateBookmark({ id: "1", patch: { rating: 4 } }, ctrl);
    expect(unchanged).toEqual({ ok: true, data: { status: "unchanged", id: "1" } });

    const proposed = await executeUpdateBookmark(
      { id: "1", patch: { title: "Updated Title", folderId: "" } },
      ctrl
    );
    expect(proposed.data).toEqual({
      status: "proposed",
      id: "1",
      changedFields: ["title", "folderId"],
    });
    expect(ctrl.stageChangeReview).toHaveBeenCalledTimes(1);

    const applied = await executeUpdateBookmark(
      { id: "1", patch: { urlStatus: "ignored" }, mode: "apply" },
      ctrl
    );
    expect(applied.data).toEqual({
      status: "applied",
      id: "1",
      changedFields: ["urlStatus"],
    });
    expect(ctrl.updateBookmark).toHaveBeenCalledWith("1", { urlStatus: "ignored" });
  });

  it("performs additive/subtractive bulk edits and stages proposals or applies atomically", async () => {
    const ctrl = makeController();

    expect((await executeBulkEditBookmarks({ scope: "ids" }, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );
    expect((await executeBulkEditBookmarks({ scope: "selected" }, ctrl)).error.code).toBe(
      ERROR_CODES.VALIDATION_ERROR
    );

    const proposed = await executeBulkEditBookmarks(
      { scope: "selected", addTags: ["frontend", "REACT"], rating: 5 },
      ctrl
    );
    expect(proposed.data).toEqual({
      status: "proposed",
      matched: 2,
      proposed: 2,
      unchanged: 0,
    });
    expect(ctrl.stageChangeReview).toHaveBeenCalledTimes(1);
    const [, stagedRows] = ctrl.stageChangeReview.mock.calls[0];
    expect(stagedRows[0].after.tags).toEqual(["react", "docs", "frontend"]);

    const unchanged = await executeBulkEditBookmarks(
      { scope: "displayed", addTags: ["docs"] },
      ctrl
    );
    expect(unchanged.data).toEqual({
      status: "unchanged",
      matched: 1,
      updated: 0,
      unchanged: 1,
    });

    const applied = await executeBulkEditBookmarks(
      { scope: "ids", ids: ["2"], addTags: ["bread"], folderId: " Food ", mode: "apply" },
      ctrl
    );
    expect(applied.data).toEqual({
      status: "applied",
      matched: 1,
      updated: 1,
      unchanged: 0,
    });
    expect(ctrl.bulkEditBookmarks).toHaveBeenCalledWith([
      { id: "2", tags: ["bread"], folderId: "Food" },
    ]);
  });

  it("enforces confirm-first safety on bookmarks_delete and autonomous opt-in gating", async () => {
    const ctrl = makeController();
    expect(bookmarksDeleteTool.annotations.destructiveHint).toBe(true);

    expect((await executeDeleteBookmarks({ ids: ["missing"] }, ctrl)).error.code).toBe(
      ERROR_CODES.NOT_FOUND
    );

    const dialog = await executeDeleteBookmarks({ ids: ["1", "missing", "1"] }, ctrl);
    expect(dialog.data).toEqual({
      status: "confirm_dialog",
      count: 1,
      ids: ["1"],
      unknownIds: ["missing"],
    });
    expect(ctrl.stageDeletion).toHaveBeenCalledWith(["1"]);

    // Blocked under DIRECT_WITH_UNDO unless allowAutonomousDestructive is true
    const blockedAutonomous = await defaultRegistry.executeTool(
      "bookmarks_delete",
      { ids: ["1"], mode: "apply" },
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
      }
    );
    expect(blockedAutonomous.ok).toBe(false);
    expect(blockedAutonomous.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    expect(ctrl.deleteBookmarksDirect).not.toHaveBeenCalled();

    // Propose policy clamps mode to confirm_dialog even when caller asks for apply
    const clamped = await defaultRegistry.executeTool(
      "bookmarks_delete",
      { ids: ["2"], mode: "apply" },
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
      }
    );
    expect(clamped.ok).toBe(true);
    expect(clamped.data.status).toBe("confirm_dialog");
    expect(ctrl.stageDeletion).toHaveBeenLastCalledWith(["2"]);

    // Allowed when both DIRECT_WITH_UNDO and allowAutonomousDestructive are set
    const autonomous = await defaultRegistry.executeTool(
      "bookmarks_delete",
      { ids: ["1"], mode: "apply" },
      {
        controller: ctrl,
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
        allowAutonomousDestructive: true,
      }
    );
    expect(autonomous.ok).toBe(true);
    expect(autonomous.data.status).toBe("applied");
    expect(ctrl.deleteBookmarksDirect).toHaveBeenCalledWith(["1"]);
  });

  it("persists sorted order and executes single-step undo", async () => {
    const ctrl = makeController();
    const orderRes = await executePersistOrder({ sortBy: "rating", order: "desc" }, ctrl);
    expect(orderRes).toEqual({ ok: true, data: { sortBy: "rating", order: "desc" } });
    expect(ctrl.persistSortedOrder).toHaveBeenCalledWith({ sortBy: "rating", order: "desc" });

    expect(await executeHistoryUndo({}, ctrl)).toEqual({
      ok: true,
      data: { undone: true, label: "Create" },
    });

    const emptyCtrl = makeController({
      undoLast: vi.fn(async () => ({ undone: false, label: null })),
    });
    expect((await executeHistoryUndo({}, emptyCtrl)).error.code).toBe(ERROR_CODES.NOT_FOUND);
  });
});
