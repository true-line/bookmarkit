import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import { WRITE_POLICIES } from "../tools/schema.js";
import { useWebMcpTools, WEBMCP_TOOLS_KEY } from "./useWebMcpTools.js";

const installModelContext = () => {
  const registrations = new Map();
  const mc = {
    registrations,
    registerTool: vi.fn(async (tool, options = {}) => {
      registrations.set(tool.name, { tool, options });
    }),
  };
  Object.defineProperty(document, "modelContext", { value: mc, configurable: true });
  return mc;
};

let tools;

const Probe = ({
  controller,
  bookmarks = [],
  isLoading = false,
  loadError = null,
  enabledToolsets,
  writePolicy,
}) => {
  tools = useWebMcpTools({
    controller,
    bookmarks,
    isLoading,
    loadError,
    enabledToolsets,
    writePolicy,
  });
  return (
    <div>
      <span data-testid="enabled">{tools.webMcpEnabled ? "on" : "off"}</span>
      <span data-testid="available">{tools.webMcpAvailable ? "yes" : "no"}</span>
    </div>
  );
};

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  delete document.modelContext;
  delete globalThis.chrome;
  tools = undefined;
});

describe("useWebMcpTools (#212, #395)", () => {
  it("is off and dormant by default, even where the API exists", async () => {
    installModelContext();
    render(<Probe bookmarks={[{ id: "1" }]} />);

    await waitFor(() => expect(screen.getByTestId("enabled")).toHaveTextContent("off"));
    expect(screen.getByTestId("available")).toHaveTextContent("yes");
    expect(document.modelContext.registerTool).not.toHaveBeenCalled();
  });

  it("reports unavailable where the browser has no modelContext", () => {
    render(<Probe />);
    expect(screen.getByTestId("available")).toHaveTextContent("no");
  });

  it("registers the canonical collection.read tools once enabled and the store opened cleanly", async () => {
    const mc = installModelContext();
    render(<Probe bookmarks={[{ id: "1" }]} />);

    await act(async () => {
      tools.setWebMcpEnabled(true);
    });

    await waitFor(() =>
      expect([...mc.registrations.keys()].sort()).toEqual([
        "app_get_state",
        "bookmarks_get",
        "bookmarks_search",
        "bookmarks_stats",
        "folders_list",
        "tags_list",
      ])
    );
    expect(localStorage.getItem(WEBMCP_TOOLS_KEY)).toBe("true");
  });

  it("holds registration back while the store is loading or failed", async () => {
    const mc = installModelContext();
    const { rerender } = render(<Probe isLoading={true} />);
    await act(async () => {
      tools.setWebMcpEnabled(true);
    });
    expect(mc.registerTool).not.toHaveBeenCalled();

    rerender(<Probe isLoading={false} loadError={new Error("no store")} />);
    expect(mc.registerTool).not.toHaveBeenCalled();

    rerender(<Probe isLoading={false} loadError={null} />);
    await waitFor(() => expect(mc.registerTool).toHaveBeenCalled());
  });

  it("unregisters on unmount by aborting the registration signal", async () => {
    const mc = installModelContext();
    const { unmount } = render(<Probe bookmarks={[{ id: "1" }]} />);
    await act(async () => {
      tools.setWebMcpEnabled(true);
    });
    await waitFor(() => expect(mc.registerTool).toHaveBeenCalled());

    unmount();
    for (const { options } of mc.registrations.values()) {
      expect(options.signal.aborted).toBe(true);
    }
  });

  it("withdraws the tools when the toggle turns back off", async () => {
    const mc = installModelContext();
    render(<Probe bookmarks={[{ id: "1" }]} />);
    await act(async () => {
      tools.setWebMcpEnabled(true);
    });
    await waitFor(() => expect(mc.registerTool).toHaveBeenCalled());

    await act(async () => {
      tools.setWebMcpEnabled(false);
    });
    for (const { options } of mc.registrations.values()) {
      expect(options.signal.aborted).toBe(true);
    }
    expect(localStorage.getItem(WEBMCP_TOOLS_KEY)).toBe("false");
  });

  it("reads the persisted setting on mount, from either storage shape", async () => {
    installModelContext();
    globalThis.chrome = {
      storage: {
        local: {
          get: async (_keys) => ({ [WEBMCP_TOOLS_KEY]: true }),
          set: async () => {},
        },
      },
    };
    render(<Probe bookmarks={[{ id: "1" }]} />);
    await waitFor(() => expect(screen.getByTestId("enabled")).toHaveTextContent("on"));
    expect(document.modelContext.registerTool).toHaveBeenCalled();
  });

  it("aborts the registration signal if a registerTool call rejects mid-registration", async () => {
    const registrations = new Map();
    let count = 0;
    const mc = {
      registrations,
      registerTool: vi.fn(async (tool, options = {}) => {
        count += 1;
        if (count === 2) throw new Error("quota exceeded");
        registrations.set(tool.name, { tool, options });
      }),
    };
    Object.defineProperty(document, "modelContext", { value: mc, configurable: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});

    render(<Probe bookmarks={[{ id: "1" }]} />);
    await act(async () => {
      tools.setWebMcpEnabled(true);
    });

    await waitFor(() => expect(warn).toHaveBeenCalled());
    for (const { options } of registrations.values()) {
      expect(options.signal.aborted).toBe(true);
    }
    expect(tools.registeredTools).toEqual([]);
    warn.mockRestore();
  });

  it("forwards write, folder, import/export, and undo controller methods through the WebMCP proxy (#396)", async () => {
    const mc = installModelContext();
    const list = [
      {
        id: "1",
        title: "ML",
        url: "https://ml.test",
        folderId: "Work/AI",
        tags: ["ml"],
        rating: 3,
      },
    ];
    const controller = {
      getBookmarks: () => list,
      getDisplayedBookmarks: () => list,
      getActiveStoreType: () => "local",
      getUiState: () => ({ selectedIds: ["1"] }),
      createBookmark: vi.fn(async (b) => ({ id: "2", ...b })),
      updateBookmark: vi.fn(async (id, patch) => ({ id, ...patch })),
      bulkEditBookmarks: vi.fn(async () => {}),
      stageChangeReview: vi.fn(),
      stageDeletion: vi.fn(),
      deleteBookmarksDirect: vi.fn(async () => {}),
      persistSortedOrder: vi.fn(async () => {}),
      undoLast: vi.fn(async () => ({ undone: true, label: "Create" })),
      moveBookmarksToFolder: vi.fn(async () => ({ updatedCount: 1 })),
      renameFolder: vi.fn(async () => ({ updatedCount: 1 })),
      dissolveFolder: vi.fn(async () => ({ updatedCount: 1 })),
      stageImport: vi.fn(),
      downloadExport: vi.fn(() => true),
    };

    render(
      <Probe
        controller={controller}
        enabledToolsets={["bookmarks.write", "folders.manage", "import_export"]}
        writePolicy={WRITE_POLICIES.DIRECT_WITH_UNDO}
      />
    );
    await act(async () => {
      tools.setWebMcpEnabled(true);
    });
    await waitFor(() => expect(mc.registrations.has("bookmarks_import_stage")).toBe(true));

    const run = async (name, args) => mc.registrations.get(name).tool.execute(args);

    const created = await run("bookmarks_create", {
      title: "New",
      url: "https://new.test",
      mode: "apply",
    });
    expect(created.ok).toBe(true);
    expect(controller.createBookmark).toHaveBeenCalledTimes(1);

    const updated = await run("bookmarks_update", {
      id: "1",
      patch: { title: "Updated" },
      mode: "apply",
    });
    expect(updated.ok).toBe(true);
    expect(controller.updateBookmark).toHaveBeenCalledWith("1", { title: "Updated" });

    const bulk = await run("bookmarks_bulk_edit", {
      scope: "ids",
      ids: ["1"],
      rating: 5,
      mode: "apply",
    });
    expect(bulk.ok).toBe(true);
    expect(controller.bulkEditBookmarks).toHaveBeenCalledWith([{ id: "1", rating: 5 }]);

    const del = await run("bookmarks_delete", { ids: ["1"], mode: "confirm_dialog" });
    expect(del.ok).toBe(true);
    expect(controller.stageDeletion).toHaveBeenCalledWith(["1"]);

    const order = await run("bookmarks_persist_order", { sortBy: "title", order: "asc" });
    expect(order.ok).toBe(true);
    expect(controller.persistSortedOrder).toHaveBeenCalledWith({ sortBy: "title", order: "asc" });

    const undo = await run("history_undo", {});
    expect(undo).toEqual({ ok: true, data: { undone: true, label: "Create" } });
    expect(controller.undoLast).toHaveBeenCalledTimes(1);

    const moved = await run("folders_move_bookmarks", {
      ids: ["1"],
      targetFolder: "Archive",
      mode: "apply",
    });
    expect(moved.ok).toBe(true);
    expect(controller.moveBookmarksToFolder).toHaveBeenCalledWith(["1"], "Archive");

    const renamed = await run("folders_rename", {
      from: "Work",
      to: "Career",
      mode: "apply",
    });
    expect(renamed.ok).toBe(true);
    expect(controller.renameFolder).toHaveBeenCalledWith("Work", "Career");

    const dissolved = await run("folders_dissolve", { path: "Work/AI", mode: "apply" });
    expect(dissolved.ok).toBe(true);
    expect(controller.dissolveFolder).toHaveBeenCalledWith("Work/AI");

    const exported = await run("bookmarks_export", { format: "json", download: true });
    expect(exported.ok).toBe(true);
    expect(exported.data.downloaded).toBe(true);
    expect(controller.downloadExport).toHaveBeenCalledTimes(1);

    const staged = await run("bookmarks_import_stage", {
      format: "json",
      data: JSON.stringify([{ title: "Staged", url: "https://staged.test" }]),
    });
    expect(staged.ok).toBe(true);
    expect(controller.stageImport).toHaveBeenCalledTimes(1);
  });

  it("forwards Phase 2B maintenance and settings methods through the WebMCP proxy (#397)", async () => {
    const mc = installModelContext();
    let settings = {
      theme: "default",
      availableThemes: ["system", "default", "dark"],
      locale: "en",
      availableLocales: ["system", "en"],
      reduceMotion: false,
      effects: true,
      remoteFavicons: false,
      viewMode: "flow",
      sidebarCollapsed: false,
      activeStoreType: "local",
      llm: {
        provider: "gemini",
        model: "gemini-2.5-flash",
        enableTemperature: false,
        temperature: null,
        hasApiKey: true,
        encrypted: false,
        locked: false,
      },
      webMcp: { available: true, enabled: true, registeredToolCount: 10 },
    };
    const list = [
      { id: "1", title: "Public", url: "https://public.example.com", tags: [], urlStatus: "valid" },
    ];
    const controller = {
      getBookmarks: () => list,
      getDisplayedBookmarks: () => list,
      getActiveStoreType: () => "local",
      getUiState: () => ({ selectedIds: ["1"] }),
      proposeSemanticDuplicates: vi.fn(async () => ({ pairs: [] })),
      stageDuplicateReview: vi.fn(),
      sweep: {
        status: vi.fn(() => ({ running: false, checked: 0, total: 1, checkedTotal: 0 })),
        start: vi.fn(),
        stop: vi.fn(),
      },
      checkSingleUrl: vi.fn(async () => ({ status: "valid", reason: null, updated: false })),
      findArchiveSnapshots: vi.fn(async () => ({ rows: [], asked: [] })),
      fetchPageMetadata: vi.fn(async () => ({ title: "Pub", description: "Desc", text: "Body" })),
      buildDigest: vi.fn(async () => null),
      openDigestView: vi.fn(),
      organizeBookmarks: vi.fn(async () => []),
      stageChangeReview: vi.fn(),
      isLlmReady: () => true,
      getSettings: () => settings,
      updateAppearanceSettings: vi.fn((patch) => {
        settings = { ...settings, ...patch };
      }),
      updateLlmPreferences: vi.fn((patch) => {
        settings = { ...settings, llm: { ...settings.llm, ...patch } };
      }),
    };

    render(
      <Probe
        controller={controller}
        enabledToolsets={["maintenance.health", "settings.manage"]}
        writePolicy={WRITE_POLICIES.DIRECT_WITH_UNDO}
      />
    );
    await act(async () => {
      tools.setWebMcpEnabled(true);
    });
    await waitFor(() => expect(mc.registrations.has("settings_llm_update")).toBe(true));

    const run = async (name, args) => mc.registrations.get(name).tool.execute(args);

    expect((await run("links_sweep_control", { action: "status" })).ok).toBe(true);
    expect((await run("links_check_single", { id: "1" })).ok).toBe(true);
    expect((await run("page_fetch_metadata", { id: "1" })).data.untrusted).toBe(true);
    expect((await run("digest_generate", { includeAiThemes: false })).ok).toBe(true);
    expect((await run("settings_get", {})).data.theme).toBe("default");
    expect((await run("settings_update", { theme: "dark" })).data.theme).toBe("dark");
    expect((await run("settings_llm_update", { model: "gemini-2.5-pro" })).data.llm.model).toBe(
      "gemini-2.5-pro"
    );
    expect((await run("settings_llm_update", { provider: "openai" })).error.code).toBe(
      "POLICY_DENIED"
    );
  });
});
