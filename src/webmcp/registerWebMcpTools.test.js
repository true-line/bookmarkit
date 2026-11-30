import { describe, expect, it } from "vitest";
import { WRITE_POLICIES } from "../tools/schema.js";
import { isWebMcpSupported, registerWebMcpTools } from "./registerWebMcpTools.js";

/** A modelContext that remembers what was registered, like the real one. */
function fakeModelContext() {
  const registrations = new Map();
  return {
    registrations,
    registerTool: async (tool, options = {}) => {
      registrations.set(tool.name, { tool, options });
    },
  };
}

const EXPECTED_READ_TOOLS = [
  "app_get_state",
  "bookmarks_get",
  "bookmarks_search",
  "bookmarks_stats",
  "folders_list",
  "tags_list",
];

describe("isWebMcpSupported (#212)", () => {
  it("is false without the API and true with it, on documents", () => {
    expect(isWebMcpSupported({})).toBe(false);
    expect(isWebMcpSupported({ modelContext: null })).toBe(false);
    expect(isWebMcpSupported({ modelContext: {} })).toBe(true);
  });
});

describe("registerWebMcpTools (#212, #395)", () => {
  it("registers only read-only collection.read tools by default", async () => {
    const mc = fakeModelContext();
    const names = await registerWebMcpTools({ modelContext: mc, getList: () => [] });
    expect(names.sort()).toEqual(EXPECTED_READ_TOOLS);
    expect([...mc.registrations.keys()].sort()).toEqual(EXPECTED_READ_TOOLS);
  });

  it("hands the registration signal through, so aborting unregisters", async () => {
    const mc = fakeModelContext();
    const controller = new AbortController();
    await registerWebMcpTools({ modelContext: mc, getList: () => [], signal: controller.signal });
    for (const { options } of mc.registrations.values()) {
      expect(options.signal.aborted).toBe(false);
    }
    controller.abort();
    for (const { options } of mc.registrations.values()) {
      expect(options.signal.aborted).toBe(true);
    }
  });

  it("answers with the list as it is at call time, not at registration time", async () => {
    const mc = fakeModelContext();
    let current = [{ id: "a", title: "First", url: "https://a", tags: [], folderId: "" }];
    await registerWebMcpTools({ modelContext: mc, getList: () => current });

    const { tool } = mc.registrations.get("bookmarks_search");
    expect((await tool.execute({})).data.total).toBe(1);

    current = [
      { id: "a", title: "First", url: "https://a", tags: [], folderId: "" },
      { id: "b", title: "Second", url: "https://b", tags: [], folderId: "" },
    ];
    expect((await tool.execute({})).data.total).toBe(2);
  });

  it("respects enabledToolsets, disabledTools, and writePolicy", async () => {
    const mc = fakeModelContext();
    await registerWebMcpTools({
      modelContext: mc,
      getList: () => [],
      enabledToolsets: ["collection.read", "ui.navigation"],
      disabledTools: ["app_get_state"],
      writePolicy: WRITE_POLICIES.READ_ONLY,
    });
    expect(mc.registrations.has("app_get_state")).toBe(false);
    expect(mc.registrations.has("view_navigate")).toBe(false);

    const mcExpanded = fakeModelContext();
    await registerWebMcpTools({
      modelContext: mcExpanded,
      getList: () => [],
      enabledToolsets: ["collection.read", "ui.navigation"],
      writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
    });
    expect(mcExpanded.registrations.has("view_navigate")).toBe(true);
  });

  it("throws on a document without modelContext rather than registering partly", async () => {
    await expect(registerWebMcpTools({ getList: () => [] })).rejects.toThrow(/not available/);
  });
});
