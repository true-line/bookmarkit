import { describe, expect, it } from "vitest";
import { RISK_TIERS, SURFACES, WRITE_POLICIES } from "../tools/schema.js";
import {
  getToolsForToolsets,
  getToolsetRisks,
  hasElevatedWebMcpToolsets,
  slugifyAgentId,
} from "./toolingUi.js";

describe("utils/toolingUi (#400)", () => {
  it("computes toolset risk badges in canonical order", () => {
    expect(getToolsetRisks("collection.read")).toEqual([RISK_TIERS.READ]);
    expect(getToolsetRisks("bookmarks.write")).toEqual([RISK_TIERS.WRITE, RISK_TIERS.DESTRUCTIVE]);
    expect(getToolsetRisks("maintenance.health")).toEqual([
      RISK_TIERS.READ,
      RISK_TIERS.PROPOSE,
      RISK_TIERS.NETWORK,
    ]);
  });

  it("filters tools by toolset, surface, and write policy", () => {
    const readOnlyWebMcp = getToolsForToolsets(["collection.read", "bookmarks.write"], {
      surface: SURFACES.WEBMCP,
      writePolicy: WRITE_POLICIES.READ_ONLY,
    });
    expect(readOnlyWebMcp.every((t) => t.risk === RISK_TIERS.READ)).toBe(true);
    expect(readOnlyWebMcp.some((t) => t.name === "bookmarks_search")).toBe(true);
    expect(readOnlyWebMcp.some((t) => t.name === "bookmarks_create")).toBe(false);
  });

  it("flags elevated WebMCP toolsets while keeping collection.read/ui.navigation unflagged", () => {
    expect(hasElevatedWebMcpToolsets(["collection.read", "ui.navigation"])).toBe(false);
    expect(hasElevatedWebMcpToolsets(["views.manage"])).toBe(true);
    expect(hasElevatedWebMcpToolsets(["collection.read", "bookmarks.write"])).toBe(true);
    expect(hasElevatedWebMcpToolsets(["settings.manage"])).toBe(true);
  });

  it("slugifies profile names safely without collisions", () => {
    expect(slugifyAgentId("Reading Curator!")).toBe("reading-curator");
    expect(slugifyAgentId("Reading Curator", ["reading-curator"])).toBe("reading-curator-2");
    expect(slugifyAgentId("!!!")).toBe("custom-agent");
  });
});
