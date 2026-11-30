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
});
