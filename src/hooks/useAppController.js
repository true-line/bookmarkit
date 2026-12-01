// Stable, ref-backed command/read facade over BookmarkApp's hooks & state.
// Tools in `src/tools/` interact exclusively with this interface (Dependency
// Inversion), never with React setters or store backends directly.

import { useMemo, useRef } from "react";
import { mergeAgentPlan, widenPlanSearch } from "../utils/bookmarkFilters.js";
import {
  dissolveFolderPatches,
  moveToFolderPatches,
  parentFolder,
  renameFolderPatches,
} from "../utils/folderTree.js";
import { EMPTY_FILTERS } from "../utils/manualFilters.js";
import { buildMaintenanceMethods, buildSettingsMethods } from "./controllerMaintenanceSettings.js";

const SURFACE_CHECKS = [
  ["wizardOpen", "storageWizard"],
  ["isOptionsOpen", "options"],
  ["isHelpModalOpen", "help"],
  ["isImportExportModalOpen", "importExport"],
  ["isModalOpen", "bookmarkForm"],
  ["isDeleteConfirmModalOpen", "deleteConfirm"],
  ["isMessageModalOpen", "message"],
  ["review", "changeReview"],
  ["duplicateReview", "duplicateReview"],
  ["isAgentBarOpen", "agentBar"],
  ["navDrawerOpen", "navDrawer"],
  ["bulkEditorOpen", "bulkEdit"],
  ["digest", "digest"],
  ["linkHealthOpen", "linkHealth"],
];

function computeOpenSurface(s) {
  for (const [prop, surface] of SURFACE_CHECKS) {
    if (s[prop]) return surface;
  }
  return "list";
}

function applyPatchesToBookmarks(bookmarks = [], patches = []) {
  const byId = new Map(patches.map((p) => [p.id, p]));
  return bookmarks.map((b) => (byId.has(b.id) ? { ...b, ...byId.get(b.id) } : b));
}

async function syncBookmarksSnapshot(latest) {
  const refresh = latest.current?.refreshBookmarks;
  if (typeof refresh !== "function") return;
  try {
    const fresh = await refresh();
    if (Array.isArray(fresh)) latest.current.bookmarks = fresh;
  } catch {
    // Best-effort snapshot sync; the store subscription still reconciles React state.
  }
}

function triggerFileDownload({ filename, mimeType, content }) {
  if (
    typeof document === "undefined" ||
    typeof URL?.createObjectURL !== "function" ||
    typeof Blob === "undefined"
  ) {
    return false;
  }
  const blob = new Blob([content], { type: mimeType });
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  document.body?.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL?.(href);
  return true;
}

function buildReadMethods(latest) {
  return {
    getBookmarks: () => latest.current.bookmarks ?? [],
    getDisplayedBookmarks: () => latest.current.displayedBookmarks ?? [],
    getActiveStoreType: () => latest.current.activeStore?.type ?? "unknown",

    getUiState: () => {
      const s = latest.current;
      const plan = s.lastAction;
      const agentPlanCount = Array.isArray(plan) ? plan.length : plan ? 1 : 0;
      return {
        activeSmartView: s.currentView ?? null,
        activeSavedViewId: s.activeViewId ?? null,
        manualFilters: s.manualFilters ?? null,
        agentPlanCount,
        selectedIds: s.selectedIds ?? [],
        viewMode: s.viewMode ?? "flow",
        sidebarCollapsed: Boolean(s.sidebarCollapsed),
        headerVisible: s.isHeaderVisible !== false,
        openSurface: computeOpenSurface(s),
        undo: s.getUndoState?.() ?? { depth: 0, topLabel: null },
        jobs: {
          linkSweepRunning: Boolean(s.sweepRunning),
          organizerRunning: Boolean(s.organizerRunning),
          archiveRunning: Boolean(s.archiveRunning),
          semanticIndexing: Boolean(s.semanticIndexing),
          digestRunning: Boolean(s.digestRunning),
        },
      };
    },

    semanticSearch: async (query, list) => {
      const fn = latest.current.semanticSearch;
      if (typeof fn !== "function") return [];
      return (await fn(query, list)) ?? [];
    },
  };
}

function buildUiMethods(latest) {
  return {
    setAgentPlan: (steps, { merge = false } = {}) => {
      const s = latest.current;
      const nextPlan = merge ? mergeAgentPlan(s.lastAction, steps) : steps;
      const committed = nextPlan.length === 1 ? nextPlan[0] : nextPlan;
      // Keep latest.current synchronized so same-tick merge/read calls do not lose updates.
      s.lastAction = committed;
      s.setLastAction?.(committed);
      return nextPlan;
    },

    widenAgentSearch: (searchTerm, ids) => {
      latest.current.setLastAction?.((plan) => {
        const next = widenPlanSearch(plan, searchTerm, ids);
        latest.current.lastAction = next;
        return next;
      });
    },

    setManualFilters: (nextFilters) => {
      latest.current.manualFilters = nextFilters;
      latest.current.setManualFilters?.(nextFilters);
    },

    clearFilters: (target) => {
      const s = latest.current;
      if (target === "manual") {
        s.manualFilters = EMPTY_FILTERS;
        s.clearManualFilters?.();
      } else if (target === "agent") {
        s.lastAction = null;
        s.resetSearch?.();
      } else if (target === "both") {
        s.manualFilters = EMPTY_FILTERS;
        s.lastAction = null;
        s.clearAllFilters?.();
      }
    },

    navigate: async (destination) => {
      const s = latest.current;
      if (["all", "neverOpened", "untagged", "brokenLinks", "digest"].includes(destination)) {
        await s.applySmartView?.(destination);
        return;
      }
      if (destination === "options") s.openOptions?.();
      else if (destination === "help") s.openHelp?.();
      else if (destination === "importExport") s.openImportExport?.();
      else if (destination === "storageWizard") s.openStorageWizard?.();
    },

    setLayout: (patch = {}) => {
      const s = latest.current;
      if (patch.viewMode !== undefined) s.setViewMode?.(patch.viewMode);
      if (patch.sidebarCollapsed !== undefined) s.setSidebarCollapsed?.(patch.sidebarCollapsed);
      if (patch.headerVisible !== undefined) s.setHeaderVisible?.(patch.headerVisible);
    },

    setSelection: (ids) => {
      latest.current.setSelection?.(ids);
    },

    openBookmark: (bookmark) => {
      latest.current.openBookmark?.(bookmark);
    },

    openBookmarkEditor: (bookmarkOrPrefill) => {
      latest.current.openBookmarkEditor?.(bookmarkOrPrefill);
    },
  };
}

function buildWriteMethods(latest) {
  return {
    createBookmark: async (bookmark) => {
      const created = await latest.current.saveBookmark?.(bookmark);
      if (created && typeof created === "object") {
        latest.current.bookmarks = [...(latest.current.bookmarks ?? []), created];
      }
      return created;
    },

    updateBookmark: async (id, patch) => {
      const updated = await latest.current.saveBookmark?.({ id, ...patch });
      if (updated && typeof updated === "object") {
        latest.current.bookmarks = applyPatchesToBookmarks(latest.current.bookmarks, [updated]);
      }
      return updated;
    },

    bulkEditBookmarks: async (patches) => {
      await latest.current.applyBulkEdit?.(patches);
      if (Array.isArray(patches) && patches.length > 0) {
        latest.current.bookmarks = applyPatchesToBookmarks(latest.current.bookmarks, patches);
      }
    },

    stageChangeReview: (title, rows) => {
      const s = latest.current;
      s.review = { title, rows };
      s.stageChangeReview?.(title, rows);
    },

    stageDeletion: (ids) => {
      const s = latest.current;
      s.isDeleteConfirmModalOpen = true;
      s.stageDeletion?.(ids);
    },

    deleteBookmarksDirect: async (ids) => {
      await latest.current.deleteBookmarksDirect?.(ids);
      const drop = new Set(ids ?? []);
      latest.current.bookmarks = (latest.current.bookmarks ?? []).filter((b) => !drop.has(b?.id));
    },

    persistSortedOrder: async (orderParams) => {
      await latest.current.persistSortedOrder?.(orderParams);
      await syncBookmarksSnapshot(latest);
    },

    undoLast: async () => {
      const label = latest.current.getUndoState?.()?.topLabel ?? null;
      const undone = Boolean(await latest.current.undoLast?.());
      if (undone) await syncBookmarksSnapshot(latest);
      return { undone, label: undone ? label : null };
    },

    moveBookmarksToFolder: async (ids, targetFolder) => {
      const patches = moveToFolderPatches(latest.current.bookmarks ?? [], ids, targetFolder);
      if (patches.length > 0) {
        await latest.current.applyBulkEdit?.(patches);
        latest.current.bookmarks = applyPatchesToBookmarks(latest.current.bookmarks, patches);
      }
      return { updatedCount: patches.length };
    },

    renameFolder: async (from, to) => {
      const patches = renameFolderPatches(latest.current.bookmarks ?? [], from, to);
      if (patches.length > 0) {
        await latest.current.applyBulkEdit?.(patches);
        latest.current.bookmarks = applyPatchesToBookmarks(latest.current.bookmarks, patches);
        latest.current.followFolder?.(from, to);
      }
      return { updatedCount: patches.length };
    },

    dissolveFolder: async (path) => {
      const patches = dissolveFolderPatches(latest.current.bookmarks ?? [], path);
      if (patches.length > 0) {
        await latest.current.applyBulkEdit?.(patches);
        latest.current.bookmarks = applyPatchesToBookmarks(latest.current.bookmarks, patches);
        latest.current.followFolder?.(path, parentFolder(path));
      }
      return { updatedCount: patches.length };
    },

    stageImport: (payload) => {
      const s = latest.current;
      s.isImportExportModalOpen = true;
      s.stageImport?.(payload);
    },

    downloadExport: (spec) => triggerFileDownload(spec),
  };
}

function buildSavedViewsMethods(latest) {
  return {
    list: () => latest.current.views ?? [],
    getActiveId: () => latest.current.activeViewId ?? null,
    apply: (view) => {
      const s = latest.current;
      if (view && typeof view === "object") {
        if (view.id !== undefined) s.activeViewId = view.id;
        if (view.filters !== undefined) s.manualFilters = view.filters;
        if (Array.isArray(view.plan)) s.lastAction = view.plan.length > 0 ? view.plan : null;
      }
      return s.applyView?.(view);
    },
    save: (name, { filters, plan } = {}) => {
      const s = latest.current;
      return Boolean(
        s.saveView?.(
          name,
          plan !== undefined ? plan : s.lastAction,
          filters !== undefined ? filters : s.manualFilters
        )
      );
    },
    remove: (id) => latest.current.forgetView?.(id),
  };
}

/**
 * Build a stable controller object whose methods always read the latest state
 * through a ref, so long-lived WebMCP registrations and multi-step agent runs
 * never observe stale closures or force re-registration on every list edit.
 */
export function useAppController(params = {}) {
  const latest = useRef(params);
  latest.current = params;

  return useMemo(
    () => ({
      ...buildReadMethods(latest),
      ...buildUiMethods(latest),
      ...buildWriteMethods(latest),
      ...buildMaintenanceMethods(latest),
      ...buildSettingsMethods(latest),
      savedViews: buildSavedViewsMethods(latest),
    }),
    []
  );
}
