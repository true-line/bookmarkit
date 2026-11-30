import { describe, expect, it, vi } from "vitest";
import { UNFILED } from "../../utils/folderTree.js";
import { EMPTY_FILTERS } from "../../utils/manualFilters.js";
import { ERROR_CODES } from "../schema.js";
import {
  executeClearFilters,
  executeNavigate,
  executeOpenBookmark,
  executeOpenBookmarkEditor,
  executeSetAgentFilter,
  executeSetLayout,
  executeSetManualFilters,
  executeSetSelection,
} from "./uiNavigation.js";

const LIST = [
  { id: "1", title: "Docs", url: "https://docs.example.com", tags: ["dev"], rating: 4 },
  { id: "2", title: "Unsafe", url: "javascript:alert(1)", tags: [], rating: 0 },
];

function makeController(overrides = {}) {
  let manualFilters = { ...EMPTY_FILTERS, text: "keep" };
  let agentPlan = null;
  let selectedIds = [];
  return {
    getBookmarks: () => LIST,
    getDisplayedBookmarks: () => [LIST[0]],
    getUiState: () => ({ manualFilters, selectedIds }),
    setAgentPlan: vi.fn((steps) => {
      agentPlan = steps;
      return steps;
    }),
    setManualFilters: vi.fn((next) => {
      manualFilters = next;
    }),
    clearFilters: vi.fn(),
    navigate: vi.fn(),
    setLayout: vi.fn(),
    setSelection: vi.fn((ids) => {
      selectedIds = ids;
    }),
    openBookmark: vi.fn(),
    openBookmarkEditor: vi.fn(),
    getAgentPlan: () => agentPlan,
    ...overrides,
  };
}

describe("ui.navigation tools (#395)", () => {
  it("sets agent filter steps without touching manualFilters", () => {
    const ctrl = makeController();
    const empty = executeSetAgentFilter({}, ctrl);
    expect(empty.ok).toBe(false);
    expect(empty.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const res = executeSetAgentFilter(
      { query: "docs", includeTags: ["dev"], minRating: 4, sortBy: "folderId", limit: 5 },
      ctrl
    );
    expect(res.ok).toBe(true);
    expect(ctrl.setAgentPlan).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ action: "searchBookmarks", parameters: { searchTerm: "docs" } }),
        expect.objectContaining({
          action: "sortBookmarks",
          parameters: { sortBy: "folder", order: "asc" },
        }),
        expect.objectContaining({
          action: "limitResults",
          parameters: { count: 5, direction: "first", scope: "current" },
        }),
      ]),
      { merge: false }
    );
    expect(ctrl.setManualFilters).not.toHaveBeenCalled();
  });

  it("merges or replaces manual filters while preserving rating/unratedOnly exclusivity", () => {
    const ctrl = makeController();
    const merged = executeSetManualFilters({ minRating: 4, unfiled: true }, ctrl);
    expect(merged.ok).toBe(true);
    expect(merged.data.filters).toMatchObject({
      text: "keep",
      minRating: 4,
      unratedOnly: false,
      folder: UNFILED,
    });

    const replaced = executeSetManualFilters(
      { mode: "replace", unratedOnly: true, folder: " Work / ML " },
      ctrl
    );
    expect(replaced.data.filters).toMatchObject({
      text: "",
      minRating: 0,
      unratedOnly: true,
      folder: "Work/ML",
    });

    // Picking minRating: 0 ("Any") clears unratedOnly in merge mode
    const clearedUnrated = executeSetManualFilters({ minRating: 0 }, ctrl);
    expect(clearedUnrated.data.filters).toMatchObject({ minRating: 0, unratedOnly: false });

    // Clearing unfiled with `unfiled: false` leaves a named folder intact
    const keepNamed = executeSetManualFilters({ unfiled: false }, ctrl);
    expect(keepNamed.data.filters.folder).toBe("Work/ML");

    // Switching to UNFILED then passing `unfiled: false` clears the unfiled filter
    executeSetManualFilters({ unfiled: true }, ctrl);
    const clearedUnfiled = executeSetManualFilters({ unfiled: false }, ctrl);
    expect(clearedUnfiled.data.filters.folder).toBe("");
  });

  it("supports folder, unfiled, unratedOnly, and untagged in view_set_agent_filter", () => {
    const ctrl = makeController();
    executeSetAgentFilter({ folder: " Work / ML ", unratedOnly: true, untagged: true }, ctrl);
    expect(ctrl.setAgentPlan).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ action: "findInFolder", parameters: { folder: "Work/ML" } }),
        expect.objectContaining({ action: "filterByRating", parameters: { exact: 0 } }),
        expect.objectContaining({ action: "findUntagged", parameters: {} }),
      ]),
      { merge: false }
    );

    executeSetAgentFilter({ unfiled: true, folder: "Ignored" }, ctrl);
    expect(ctrl.setAgentPlan).toHaveBeenLastCalledWith(
      [expect.objectContaining({ action: "findInFolder", parameters: { unfiled: true } })],
      { merge: false }
    );
  });

  it("clears filters, navigates destinations, and updates layout", async () => {
    const ctrl = makeController();
    expect(executeClearFilters({ target: "agent" }, ctrl)).toEqual({
      ok: true,
      data: { cleared: "agent" },
    });
    expect(ctrl.clearFilters).toHaveBeenCalledWith("agent");

    expect(await executeNavigate({ destination: "options" }, ctrl)).toEqual({
      ok: true,
      data: { destination: "options" },
    });
    expect(ctrl.navigate).toHaveBeenCalledWith("options");

    expect(executeSetLayout({}, ctrl).error.code).toBe(ERROR_CODES.VALIDATION_ERROR);
    expect(executeSetLayout({ viewMode: "grid", sidebarCollapsed: true }, ctrl).ok).toBe(true);
    expect(ctrl.setLayout).toHaveBeenCalledWith({ viewMode: "grid", sidebarCollapsed: true });
  });

  it("manages selection modes and filters out unknown ids", () => {
    const ctrl = makeController();
    const setRes = executeSetSelection({ mode: "set", ids: ["1", "missing"] }, ctrl);
    expect(setRes.data).toEqual({ selectedIds: ["1"], count: 1, unknownIds: ["missing"] });

    const allVis = executeSetSelection({ mode: "allVisible" }, ctrl);
    expect(allVis.data).toEqual({ selectedIds: ["1"], count: 1 });

    const cleared = executeSetSelection({ mode: "clear" }, ctrl);
    expect(cleared.data).toEqual({ selectedIds: [], count: 0 });
  });

  it("opens bookmark editor and enforces safe http(s) URLs on open and prefill", () => {
    const ctrl = makeController();
    expect(executeOpenBookmarkEditor({ id: "missing" }, ctrl).error.code).toBe(
      ERROR_CODES.NOT_FOUND
    );
    expect(executeOpenBookmarkEditor({ id: "1" }, ctrl).ok).toBe(true);
    expect(ctrl.openBookmarkEditor).toHaveBeenCalledWith(LIST[0]);

    expect(
      executeOpenBookmarkEditor({ prefill: { url: "javascript:alert(1)" } }, ctrl).error.code
    ).toBe(ERROR_CODES.INVALID_URL);
    expect(
      executeOpenBookmarkEditor({ prefill: { title: "New", url: "https://a.test" } }, ctrl).ok
    ).toBe(true);

    expect(executeOpenBookmark({ id: "2" }, ctrl).error.code).toBe(ERROR_CODES.INVALID_URL);
    expect(ctrl.openBookmark).not.toHaveBeenCalled();

    expect(executeOpenBookmark({ id: "1" }, ctrl).ok).toBe(true);
    expect(ctrl.openBookmark).toHaveBeenCalledWith(LIST[0]);
  });
});
