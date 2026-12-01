import React from "react";
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { useAppController } from "./useAppController.js";

describe("useAppController (#395)", () => {
  it("returns a stable reference whose methods always read the latest state", async () => {
    let controller;
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };

    const setManualFilters = vi.fn();
    const applySmartView = vi.fn();
    const openOptions = vi.fn();
    const setViewMode = vi.fn();
    const setSidebarCollapsed = vi.fn();
    const setHeaderVisible = vi.fn();
    const saveView = vi.fn(() => true);

    const { rerender } = render(
      <Probe
        props={{
          bookmarks: [{ id: "1", title: "A" }],
          displayedBookmarks: [{ id: "1", title: "A" }],
          activeStore: { type: "local" },
          currentView: "all",
          activeViewId: null,
          manualFilters: { text: "" },
          lastAction: null,
          selectedIds: [],
          viewMode: "flow",
          sidebarCollapsed: false,
          isHeaderVisible: true,
          getUndoState: () => ({ depth: 1, topLabel: "Edit" }),
          setManualFilters,
          applySmartView,
          openOptions,
          setViewMode,
          setSidebarCollapsed,
          saveView,
        }}
      />
    );

    const firstRef = controller;
    expect(firstRef.getBookmarks()).toHaveLength(1);
    expect(firstRef.getUiState()).toMatchObject({
      activeSmartView: "all",
      viewMode: "flow",
      openSurface: "list",
      undo: { depth: 1, topLabel: "Edit" },
    });

    rerender(
      <Probe
        props={{
          bookmarks: [{ id: "1" }, { id: "2" }],
          displayedBookmarks: [{ id: "2" }],
          activeStore: { type: "firebase" },
          isOptionsOpen: true,
          manualFilters: { text: "two" },
          setManualFilters,
          applySmartView,
          openOptions,
          setViewMode,
          setSidebarCollapsed,
          setHeaderVisible,
          saveView,
        }}
      />
    );

    expect(controller).toBe(firstRef);
    expect(firstRef.getBookmarks()).toHaveLength(2);
    expect(firstRef.getActiveStoreType()).toBe("firebase");
    expect(firstRef.getUiState().openSurface).toBe("options");

    await firstRef.navigate("digest");
    expect(applySmartView).toHaveBeenCalledWith("digest");
    await firstRef.navigate("options");
    expect(openOptions).toHaveBeenCalled();

    firstRef.setLayout({ viewMode: "grid", sidebarCollapsed: true, headerVisible: false });
    expect(setViewMode).toHaveBeenCalledWith("grid");
    expect(setSidebarCollapsed).toHaveBeenCalledWith(true);
    expect(setHeaderVisible).toHaveBeenCalledWith(false);

    expect(firstRef.savedViews.save("Search")).toBe(true);
    expect(saveView).toHaveBeenCalledWith("Search", undefined, { text: "two" });
  });

  it("reports blocking overlays and scrims in openSurface ahead of workspace views", () => {
    let controller;
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };

    const { rerender } = render(<Probe props={{ digest: { weekStart: "2026-01-01" } }} />);
    expect(controller.getUiState().openSurface).toBe("digest");

    rerender(<Probe props={{ isMessageModalOpen: true, digest: { weekStart: "2026-01-01" } }} />);
    expect(controller.getUiState().openSurface).toBe("message");

    rerender(<Probe props={{ isAgentBarOpen: true, linkHealthOpen: true }} />);
    expect(controller.getUiState().openSurface).toBe("agentBar");

    rerender(<Probe props={{ navDrawerOpen: true, linkHealthOpen: true }} />);
    expect(controller.getUiState().openSurface).toBe("navDrawer");

    rerender(<Probe props={{ bulkEditorOpen: true, digest: {} }} />);
    expect(controller.getUiState().openSurface).toBe("bulkEdit");
  });

  it("preserves prior steps across consecutive same-tick setAgentPlan merges", () => {
    let controller;
    const setLastAction = vi.fn();
    const clearManualFilters = vi.fn();
    const resetSearch = vi.fn();
    const clearAllFilters = vi.fn();
    const setManualFilters = vi.fn();
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };
    render(
      <Probe
        props={{
          lastAction: null,
          manualFilters: { text: "old" },
          setLastAction,
          setManualFilters,
          clearManualFilters,
          resetSearch,
          clearAllFilters,
        }}
      />
    );

    controller.setAgentPlan([{ action: "searchBookmarks", parameters: { searchTerm: "docs" } }], {
      merge: true,
    });
    const merged = controller.setAgentPlan([{ action: "findBrokenLinks", parameters: {} }], {
      merge: true,
    });

    expect(merged.map((s) => s.action)).toEqual(["searchBookmarks", "findBrokenLinks"]);
    expect(controller.getUiState().agentPlanCount).toBe(2);

    controller.clearFilters("both");
    expect(controller.getUiState().agentPlanCount).toBe(0);
    expect(controller.getUiState().manualFilters.text).toBe("");
    const postClear = controller.setAgentPlan([{ action: "findBrokenLinks", parameters: {} }], {
      merge: true,
    });
    expect(postClear.map((s) => s.action)).toEqual(["findBrokenLinks"]);
  });

  it("delegates bookmark writes, folder mutations, undo, and staged imports", async () => {
    let controller;
    const saveBookmark = vi.fn(async (b) => ({ id: b.id || "new-1", ...b }));
    const applyBulkEdit = vi.fn(async () => {});
    const stageChangeReview = vi.fn();
    const stageDeletion = vi.fn();
    const deleteBookmarksDirect = vi.fn(async () => {});
    const persistSortedOrder = vi.fn(async () => {});
    const undoLast = vi.fn(async () => true);
    const followFolder = vi.fn();
    const stageImport = vi.fn();
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };

    render(
      <Probe
        props={{
          bookmarks: [{ id: "1", title: "Docs", folderId: "Work/ML" }],
          getUndoState: () => ({ depth: 1, topLabel: "Edit" }),
          saveBookmark,
          applyBulkEdit,
          stageChangeReview,
          stageDeletion,
          deleteBookmarksDirect,
          persistSortedOrder,
          undoLast,
          followFolder,
          stageImport,
        }}
      />
    );

    await controller.createBookmark({ title: "New", url: "https://a.test" });
    expect(saveBookmark).toHaveBeenCalledWith({ title: "New", url: "https://a.test" });
    expect(controller.getBookmarks().map((b) => b.id)).toEqual(["1", "new-1"]);

    await controller.updateBookmark("1", { title: "Renamed" });
    expect(saveBookmark).toHaveBeenCalledWith({ id: "1", title: "Renamed" });
    expect(controller.getBookmarks()[0].title).toBe("Renamed");

    controller.stageChangeReview("Review", [{ id: "1", fields: ["title"], before: {}, after: {} }]);
    expect(controller.getUiState().openSurface).toBe("changeReview");
    expect(stageChangeReview).toHaveBeenCalledTimes(1);

    await controller.persistSortedOrder({ sortBy: "title", order: "asc" });
    expect(persistSortedOrder).toHaveBeenCalledWith({ sortBy: "title", order: "asc" });

    expect(await controller.undoLast()).toEqual({ undone: true, label: "Edit" });

    expect(await controller.moveBookmarksToFolder(["1"], "Work/Sub")).toEqual({ updatedCount: 1 });
    expect(controller.getBookmarks()[0].folderId).toBe("Work/Sub");
    expect(await controller.renameFolder("Work", "Career")).toEqual({ updatedCount: 1 });
    expect(followFolder).toHaveBeenCalledWith("Work", "Career");
    expect(controller.getBookmarks()[0].folderId).toBe("Career/Sub");
    expect(await controller.dissolveFolder("Career/Sub")).toEqual({ updatedCount: 1 });
    expect(followFolder).toHaveBeenCalledWith("Career/Sub", "Career");
    expect(controller.getBookmarks()[0].folderId).toBe("Career");

    controller.stageDeletion(["1"]);
    expect(controller.getUiState().openSurface).toBe("deleteConfirm");
    expect(stageDeletion).toHaveBeenCalledWith(["1"]);

    await controller.deleteBookmarksDirect(["1"]);
    expect(deleteBookmarksDirect).toHaveBeenCalledWith(["1"]);
    expect(controller.getBookmarks().map((b) => b.id)).toEqual(["new-1"]);

    controller.stageImport({ type: "json", count: 1 });
    expect(stageImport).toHaveBeenCalledWith({ type: "json", count: 1 });
    expect(controller.getUiState().openSurface).toBe("importExport");
  });

  it("synchronizes controller bookmarks snapshot immediately after undoLast and persistSortedOrder", async () => {
    let controller;
    let storeState = [{ id: "1", title: "Original", url: "https://a.test" }];
    const saveBookmark = vi.fn(async (b) => {
      const next = b.id ? { ...storeState[0], ...b } : { id: "2", ...b };
      storeState = b.id ? [next] : [...storeState, next];
      return next;
    });
    const undoLast = vi.fn(async () => {
      storeState = [{ id: "1", title: "Original", url: "https://a.test" }];
      return true;
    });
    const persistSortedOrder = vi.fn(async () => {
      storeState = [
        { id: "2", title: "Alpha", url: "https://b.test" },
        { id: "1", title: "Original", url: "https://a.test" },
      ];
    });
    const refreshBookmarks = vi.fn(async () => storeState);
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };

    render(
      <Probe
        props={{
          bookmarks: storeState,
          getUndoState: () => ({ depth: 1, topLabel: "Edit" }),
          saveBookmark,
          undoLast,
          persistSortedOrder,
          refreshBookmarks,
        }}
      />
    );

    // Same-tick edit + undo without any React rerender in between
    await controller.updateBookmark("1", { title: "Modified" });
    expect(controller.getBookmarks()[0].title).toBe("Modified");

    expect(await controller.undoLast()).toEqual({ undone: true, label: "Edit" });
    expect(refreshBookmarks).toHaveBeenCalledTimes(1);
    expect(controller.getBookmarks()).toEqual([
      { id: "1", title: "Original", url: "https://a.test" },
    ]);

    // Same-tick create + undo removes the created item immediately
    await controller.createBookmark({ title: "Temp", url: "https://temp.test" });
    expect(controller.getBookmarks()).toHaveLength(2);
    await controller.undoLast();
    expect(controller.getBookmarks()).toHaveLength(1);

    // persistSortedOrder syncs the reordered list
    await controller.persistSortedOrder({ sortBy: "title", order: "asc" });
    expect(controller.getBookmarks().map((b) => b.id)).toEqual(["2", "1"]);

    // Best-effort refresh failures do not fail undoLast()
    refreshBookmarks.mockRejectedValueOnce(new Error("transient store error"));
    expect(await controller.undoLast()).toEqual({ undone: true, label: "Edit" });
  });

  it("exposes maintenance delegates and strictly non-secret settings with same-tick sync (#397)", async () => {
    let controller;
    const selectTheme = vi.fn();
    const setLocale = vi.fn();
    const setReduceMotion = vi.fn();
    const setEffects = vi.fn();
    const setRemoteFavicons = vi.fn();
    const setViewMode = vi.fn();
    const setSidebarCollapsed = vi.fn();
    const setRuntimeProvider = vi.fn();
    const updateProviderOptions = vi.fn();
    const startSweep = vi.fn();
    const stopSweep = vi.fn();
    const checkSingleUrl = vi.fn(async () => ({
      status: "valid",
      reason: null,
      patch: { id: "1", urlStatus: "valid", urlStatusReason: null },
      updated: true,
    }));

    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };

    render(
      <Probe
        props={{
          bookmarks: [{ id: "1", title: "Docs", url: "https://a.test", urlStatus: "invalid" }],
          activeStore: { type: "local" },
          currentTheme: "default",
          availableThemes: ["system", "default", "dark"],
          selectTheme,
          localeChoice: "system",
          availableLocales: ["system", "en"],
          setLocale,
          reduceMotion: false,
          setReduceMotion,
          effects: true,
          setEffects,
          remoteFavicons: false,
          setRemoteFavicons,
          viewMode: "flow",
          setViewMode,
          sidebarCollapsed: false,
          setSidebarCollapsed,
          runtimeProvider: "openai",
          setRuntimeProvider,
          providerOptions: {
            model: "gpt-4o",
            apiKey: "sk-secret",
            baseUrl: "https://custom.example",
          },
          providerOptionsMap: {
            openai: {
              model: "gpt-4o",
              apiKey: "sk-secret",
              baseUrl: "https://custom.example",
            },
          },
          updateProviderOptions,
          encryption: { encrypted: true, locked: false },
          getWebMcpState: () => ({ available: true, enabled: true, registeredToolCount: 6 }),
          sweepRunning: false,
          sweepChecked: 0,
          sweepTotal: 1,
          sweepCheckedTotal: 4,
          sweepLastSweepAt: 1234,
          startSweep,
          stopSweep,
          checkSingleUrl,
        }}
      />
    );

    const initialSettings = controller.getSettings();
    expect(initialSettings.llm).toEqual({
      provider: "openai",
      model: "gpt-4o",
      enableTemperature: false,
      temperature: null,
      hasApiKey: true,
      encrypted: true,
      locked: false,
    });
    expect(JSON.stringify(initialSettings)).not.toContain("sk-secret");
    expect(JSON.stringify(initialSettings)).not.toContain("custom.example");

    controller.updateAppearanceSettings({
      theme: "dark",
      locale: "en",
      reduceMotion: true,
      effects: false,
      remoteFavicons: true,
      viewMode: "grid",
      sidebarCollapsed: true,
    });
    expect(selectTheme).toHaveBeenCalledWith("dark");
    expect(setLocale).toHaveBeenCalledWith("en");
    expect(controller.getSettings()).toMatchObject({
      theme: "dark",
      locale: "en",
      reduceMotion: true,
      effects: false,
      remoteFavicons: true,
      viewMode: "grid",
      sidebarCollapsed: true,
    });

    controller.updateLlmPreferences({
      provider: "gemini",
      model: "gemini-2.5-flash",
      enableTemperature: true,
      temperature: 0.3,
    });
    expect(setRuntimeProvider).toHaveBeenCalledWith("gemini");
    expect(updateProviderOptions).toHaveBeenCalledWith(
      { model: "gemini-2.5-flash", enableTemperature: true, temperature: 0.3 },
      "gemini"
    );
    expect(controller.getSettings().llm).toMatchObject({
      provider: "gemini",
      model: "gemini-2.5-flash",
      enableTemperature: true,
      temperature: 0.3,
      hasApiKey: false,
    });

    // Switching to another unconfigured provider clears prior provider's local ref options
    controller.updateLlmPreferences({ provider: "ollama" });
    expect(controller.getSettings().llm).toMatchObject({
      provider: "ollama",
      model: "",
      hasApiKey: false,
    });

    expect(controller.sweep.status()).toMatchObject({ running: false, checkedTotal: 4 });
    controller.sweep.start();
    expect(startSweep).toHaveBeenCalledTimes(1);
    expect(controller.sweep.status().running).toBe(true);
    controller.sweep.stop();
    expect(stopSweep).toHaveBeenCalledTimes(1);

    await controller.checkSingleUrl("https://a.test", { id: "1", urlStatus: "invalid" });
    expect(controller.getBookmarks()[0].urlStatus).toBe("valid");
  });

  it("merges build-time __llm_options__ defaults into getSettings().llm and projects target providers", () => {
    let controller;
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };

    const previous = globalThis.__llm_options__;
    globalThis.__llm_options__ = {
      apiKey: "sk-build-secret",
      baseUrl: "https://build.example/v1",
      model: "gemini-2.5-pro",
      enableTemperature: true,
      temperature: 0.25,
    };

    try {
      render(
        <Probe
          props={{
            runtimeProvider: "gemini",
            providerOptions: {},
            providerOptionsMap: {
              openai: { model: "o3-mini" },
            },
            encryption: { encrypted: false, locked: false },
          }}
        />
      );

      const settings = controller.getSettings();
      expect(settings.llm).toEqual({
        provider: "gemini",
        model: "gemini-2.5-pro",
        enableTemperature: true,
        temperature: 0.25,
        hasApiKey: true,
        encrypted: false,
        locked: false,
      });
      expect(JSON.stringify(settings)).not.toContain("sk-build-secret");
      expect(JSON.stringify(settings)).not.toContain("build.example");

      expect(controller.getLlmProviderSummary("openai")).toMatchObject({
        provider: "openai",
        model: "o3-mini",
      });
      expect(controller.getSettings().llm.provider).toBe("gemini");
    } finally {
      if (previous === undefined) delete globalThis.__llm_options__;
      else globalThis.__llm_options__ = previous;
    }
  });

  it("widens matching searchBookmarks steps in lastAction via widenAgentSearch (#398)", () => {
    let controller;
    const Probe = ({ props }) => {
      controller = useAppController(props);
      return null;
    };
    let currentPlan = [{ action: "searchBookmarks", parameters: { searchTerm: "vectors" } }];
    const setLastAction = vi.fn((updater) => {
      currentPlan = typeof updater === "function" ? updater(currentPlan) : updater;
    });

    render(<Probe props={{ lastAction: currentPlan, setLastAction }} />);
    controller.widenAgentSearch("vectors", ["bm-9", "bm-3"]);

    expect(currentPlan).toEqual([
      {
        action: "semanticMatches",
        parameters: { searchTerm: "vectors", ids: ["bm-9", "bm-3"] },
      },
    ]);
  });
});
