import { describe, expect, it } from "vitest";
import { defaultRegistry } from "./registry.js";
import { RISK_TIERS, SURFACES, WRITE_POLICIES } from "./schema.js";
import {
  BUILTIN_AGENT_PROFILES,
  DEFAULT_AGENT_CONFIG,
  DEFAULT_AGENT_ID,
  MAX_AGENT_STEPS,
  MIN_AGENT_STEPS,
  buildAgentSystemPrompt,
  resolveActiveAgent,
  sanitizeAgentConfig,
  sanitizeAgentProfile,
} from "./agentProfiles.js";

describe("tools/agentProfiles (#398)", () => {
  it("defines the 4 built-in profiles and resolves their tools through the registry PolicyGate", () => {
    expect(BUILTIN_AGENT_PROFILES.map((p) => p.id)).toEqual([
      "assistant",
      "librarian",
      "link-doctor",
      "researcher",
    ]);

    for (const profile of BUILTIN_AGENT_PROFILES) {
      const resolved = defaultRegistry.resolveTools({
        surface: SURFACES.BUILTIN,
        enabledToolsets: profile.enabledToolsets,
        disabledTools: profile.disabledTools,
        writePolicy: profile.writePolicy,
      });
      expect(resolved.length).toBeGreaterThan(0);
    }

    const researcher = BUILTIN_AGENT_PROFILES.find((p) => p.id === "researcher");
    expect(researcher.enabledToolsets).toEqual(["collection.read", "maintenance.health"]);
    const researcherTools = defaultRegistry.resolveTools({
      surface: SURFACES.BUILTIN,
      enabledToolsets: researcher.enabledToolsets,
      disabledTools: researcher.disabledTools,
      writePolicy: researcher.writePolicy,
    });
    expect(researcherTools.every((t) => t.risk === RISK_TIERS.READ)).toBe(true);
    expect(new Set(researcherTools.map((t) => t.toolset))).toEqual(
      new Set(researcher.enabledToolsets)
    );
    expect(researcherTools.map((t) => t.name)).toContain("digest_generate");
    expect(researcherTools.map((t) => t.name)).not.toContain("duplicates_find");
    expect(researcherTools.map((t) => t.name)).not.toContain("bookmarks_create");
  });

  it("sanitizes hostile or corrupt config values and keeps built-in profiles undeletable", () => {
    expect(sanitizeAgentConfig("{not-json")).toEqual(DEFAULT_AGENT_CONFIG);

    const sanitized = sanitizeAgentConfig({
      defaultAgentId: "does-not-exist",
      webMcpToolsets: ["collection.read", "made_up_toolset"],
      webMcpDisabledTools: ["bookmarks_get", "fake_tool"],
      webMcpWritePolicy: "root_access",
      profiles: [
        {
          id: "assistant",
          builtin: false,
          maxSteps: 999,
          providerOverride: "unknown_llm",
          modelOverride: "  gpt-4o  ",
          enabledToolsets: ["collection.read", "secrets.read"],
          disabledTools: ["nonexistent_tool", "bookmarks_delete"],
          writePolicy: "invalid_policy",
        },
        {
          id: "researcher",
          writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO, // Built-in researcher stays locked
        },
        {
          id: "custom-curator",
          name: "Custom Curator",
          builtin: true, // Spoofing builtin must be rejected
          enabled: true,
          providerOverride: "Ollama",
          maxSteps: 0,
          enabledToolsets: ["collection.read", "views.manage"],
          writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
        },
        {
          id: "bad id with spaces!",
          name: "Bad",
        },
      ],
    });

    // All 4 built-ins survive even if only 1 was stored.
    expect(sanitized.profiles.map((p) => p.id)).toEqual([
      "assistant",
      "librarian",
      "link-doctor",
      "researcher",
      "custom-curator",
    ]);
    expect(sanitized.defaultAgentId).toBe(DEFAULT_AGENT_ID);
    expect(sanitized.webMcpToolsets).toEqual(["collection.read"]);
    expect(sanitized.webMcpDisabledTools).toEqual(["bookmarks_get"]);
    expect(sanitized.webMcpWritePolicy).toBe(WRITE_POLICIES.READ_ONLY);

    const assistant = sanitized.profiles.find((p) => p.id === "assistant");
    expect(assistant.builtin).toBe(true);
    expect(assistant.maxSteps).toBe(MAX_AGENT_STEPS);
    expect(assistant.providerOverride).toBeNull();
    expect(assistant.modelOverride).toBe("gpt-4o");
    expect(assistant.enabledToolsets).toEqual(["collection.read"]);
    expect(assistant.disabledTools).toEqual(["bookmarks_delete"]);
    expect(assistant.writePolicy).toBe(WRITE_POLICIES.PROPOSE_ONLY);

    const custom = sanitized.profiles.find((p) => p.id === "custom-curator");
    expect(custom.builtin).toBe(false);
    expect(custom.maxSteps).toBe(MIN_AGENT_STEPS);
    expect(custom.providerOverride).toBe("ollama");
    expect(custom.writePolicy).toBe(WRITE_POLICIES.DIRECT_WITH_UNDO);

    const researcher = sanitized.profiles.find((p) => p.id === "researcher");
    expect(researcher.writePolicy).toBe(WRITE_POLICIES.READ_ONLY);

    const withDisabledAssistant = sanitizeAgentConfig({
      defaultAgentId: "assistant",
      profiles: [{ id: "assistant", enabled: false }],
    });
    expect(resolveActiveAgent(withDisabledAssistant, "assistant").id).toBe("librarian");
  });

  it("rejects invalid custom profile shapes cleanly", () => {
    expect(sanitizeAgentProfile(null)).toBeNull();
    expect(sanitizeAgentProfile({ id: "__proto__" })).toBeNull();
  });

  it("resolves disabled/missing profiles back to an enabled default and builds prompt with containment", () => {
    const config = sanitizeAgentConfig({
      defaultAgentId: "researcher",
      profiles: [{ id: "researcher", enabled: false }],
    });
    expect(resolveActiveAgent(config, "researcher").id).toBe("assistant");
    expect(resolveActiveAgent(config, "librarian").id).toBe("librarian");

    const prompt = buildAgentSystemPrompt(
      {
        ...BUILTIN_AGENT_PROFILES[0],
        customInstructions: "Tag everything carefully.",
      },
      [{ name: "bookmarks_search" }]
    );
    expect(prompt).toContain("<bookmark_data>...</bookmark_data>");
    expect(prompt).toContain("Tag everything carefully.");
  });
});
