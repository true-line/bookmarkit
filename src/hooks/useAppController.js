// Stable, ref-backed command/read facade over BookmarkApp's hooks & state.
// Tools in `src/tools/` interact exclusively with this interface (Dependency
// Inversion), never with React setters or store backends directly.

import { useMemo, useRef } from "react";
import { mergeAgentPlan } from "../utils/bookmarkFilters.js";
import { EMPTY_FILTERS } from "../utils/manualFilters.js";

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

      setAgentPlan: (steps, { merge = false } = {}) => {
        const s = latest.current;
        const nextPlan = merge ? mergeAgentPlan(s.lastAction, steps) : steps;
        const committed = nextPlan.length === 1 ? nextPlan[0] : nextPlan;
        // Keep latest.current synchronized so same-tick merge/read calls do not lose updates.
        s.lastAction = committed;
        s.setLastAction?.(committed);
        return nextPlan;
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

      savedViews: {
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
      },
    }),
    []
  );
}
