import { act, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_AGENT_CONFIG } from "../tools/agentProfiles.js";
import { WRITE_POLICIES } from "../tools/schema.js";
import { AGENT_CONFIG_KEY, useAgentConfig } from "./useAgentConfig.js";

function mountConfigHook() {
  const ref = { current: null };
  function Harness() {
    ref.current = useAgentConfig();
    return null;
  }
  render(<Harness />);
  return ref;
}

describe("useAgentConfig (#398)", () => {
  afterEach(() => {
    localStorage.removeItem(AGENT_CONFIG_KEY);
  });

  it("initializes with DEFAULT_AGENT_CONFIG when storage is empty", async () => {
    const hook = mountConfigHook();
    await waitFor(() => expect(hook.current.isLoaded).toBe(true));

    expect(hook.current.defaultAgentId).toBe("assistant");
    expect(hook.current.activeAgent.id).toBe("assistant");
    expect(hook.current.webMcpToolsets).toEqual(["collection.read"]);
    expect(hook.current.webMcpDisabledTools).toEqual([]);
    expect(hook.current.webMcpWritePolicy).toBe(WRITE_POLICIES.READ_ONLY);
    expect(hook.current.profiles).toHaveLength(DEFAULT_AGENT_CONFIG.profiles.length);
  });

  it("re-sanitizes hostile stored JSON on read", async () => {
    localStorage.setItem(
      AGENT_CONFIG_KEY,
      JSON.stringify({
        defaultAgentId: "evil-missing",
        webMcpToolsets: ["collection.read", "hack_tools"],
        webMcpWritePolicy: "allow_everything",
        profiles: [
          {
            id: "researcher",
            maxSteps: -5,
            writePolicy: "god_mode",
            enabledToolsets: ["collection.read", "unknown"],
          },
          {
            id: "helper",
            name: "Helper",
            builtin: true,
            maxSteps: 42,
            providerOverride: "lmstudio",
          },
        ],
      })
    );

    const hook = mountConfigHook();
    await waitFor(() => expect(hook.current.isLoaded).toBe(true));

    expect(hook.current.defaultAgentId).toBe("assistant");
    expect(hook.current.webMcpToolsets).toEqual(["collection.read"]);
    expect(hook.current.webMcpWritePolicy).toBe(WRITE_POLICIES.READ_ONLY);

    const researcher = hook.current.getAgent("researcher");
    expect(researcher.maxSteps).toBe(1);
    expect(researcher.writePolicy).toBe(WRITE_POLICIES.READ_ONLY);

    const helper = hook.current.getAgent("helper");
    expect(helper.builtin).toBe(false);
    expect(helper.maxSteps).toBe(12);
    expect(helper.providerOverride).toBe("lmstudio");
  });

  it("persists profile edits, prevents deleting built-ins, and updates WebMCP config", async () => {
    const hook = mountConfigHook();
    await waitFor(() => expect(hook.current.isLoaded).toBe(true));

    act(() => {
      hook.current.upsertProfile({
        id: "tagger",
        name: "Auto Tagger",
        enabled: true,
        enabledToolsets: ["collection.read", "bookmarks.write"],
        writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
        maxSteps: 4,
      });
      hook.current.setDefaultAgentId("tagger");
      hook.current.updateWebMcpConfig({
        webMcpToolsets: ["collection.read", "views.manage"],
        webMcpDisabledTools: ["saved_views_save"],
        webMcpWritePolicy: WRITE_POLICIES.PROPOSE_ONLY,
      });
    });

    expect(hook.current.defaultAgentId).toBe("tagger");
    expect(hook.current.activeAgent.name).toBe("Auto Tagger");
    expect(hook.current.webMcpToolsets).toEqual(["collection.read", "views.manage"]);
    expect(hook.current.webMcpDisabledTools).toEqual(["saved_views_save"]);
    expect(hook.current.webMcpWritePolicy).toBe(WRITE_POLICIES.PROPOSE_ONLY);

    const stored = JSON.parse(localStorage.getItem(AGENT_CONFIG_KEY));
    expect(stored.defaultAgentId).toBe("tagger");

    // Cannot delete built-in profiles
    let builtinRemoved = true;
    act(() => {
      builtinRemoved = hook.current.deleteProfile("assistant");
    });
    expect(builtinRemoved).toBe(false);
    expect(hook.current.profiles.some((p) => p.id === "assistant")).toBe(true);

    // Deleting custom default profile falls back safely to "assistant"
    let customRemoved = false;
    act(() => {
      customRemoved = hook.current.deleteProfile("tagger");
    });
    expect(customRemoved).toBe(true);
    expect(hook.current.defaultAgentId).toBe("assistant");
    expect(hook.current.profiles.some((p) => p.id === "tagger")).toBe(false);

    // Resetting a customized built-in restores defaults
    act(() => {
      hook.current.upsertProfile({ id: "librarian", maxSteps: 11, customInstructions: "Hi" });
    });
    expect(hook.current.getAgent("librarian").maxSteps).toBe(11);
    act(() => {
      hook.current.resetProfile("librarian");
    });
    expect(hook.current.getAgent("librarian").maxSteps).toBe(8);
  });
});
