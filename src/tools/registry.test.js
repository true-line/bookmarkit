import { describe, expect, it, vi } from "vitest";
import { createToolRegistry, defaultRegistry } from "./registry.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, WRITE_POLICIES, okResult } from "./schema.js";

describe("tools/registry (#395)", () => {
  it("registers all 18 canonical Phase 1 tools across 3 toolsets", () => {
    const names = defaultRegistry.listDefinitions().map((d) => d.name);
    expect(names).toHaveLength(18);
    expect(defaultRegistry.listToolsets().map((t) => t.id)).toEqual([
      "collection.read",
      "ui.navigation",
      "views.manage",
    ]);
  });

  it("enforces hard security denylist on capabilities and secret/permission parameters", () => {
    const reg = createToolRegistry([]);
    expect(() =>
      reg.register({
        name: "leak_secret",
        toolset: "collection.read",
        capability: "secrets.read",
        risk: RISK_TIERS.READ,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: { type: "object", properties: {}, additionalProperties: false },
        execute: () => okResult({}),
      })
    ).toThrow(/security denylist/);

    expect(() =>
      reg.register({
        name: "mutate_baseurl",
        toolset: "settings.manage",
        capability: "settings.update",
        risk: RISK_TIERS.WRITE,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: { baseUrl: { type: "string" } },
          additionalProperties: false,
        },
        execute: () => okResult({}),
      })
    ).toThrow(/security denylist/);

    expect(() =>
      reg.register({
        name: "mutate_apikey",
        toolset: "settings.manage",
        capability: "settings.update",
        risk: RISK_TIERS.WRITE,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: { apiKey: { type: "string" } },
          additionalProperties: false,
        },
        execute: () => okResult({}),
      })
    ).toThrow(/security denylist/);
  });

  it("filters tools by surface, toolset, disabledTools, and writePolicy", () => {
    const readOnly = defaultRegistry.resolveTools({
      surface: SURFACES.WEBMCP,
      enabledToolsets: ["collection.read", "ui.navigation", "views.manage"],
      writePolicy: WRITE_POLICIES.READ_ONLY,
    });
    expect(readOnly.every((d) => d.risk === RISK_TIERS.READ)).toBe(true);
    expect(readOnly.map((d) => d.name)).toContain("saved_views_list");
    expect(readOnly.map((d) => d.name)).not.toContain("view_navigate");

    const proposeOnly = defaultRegistry.resolveTools({
      surface: SURFACES.BUILTIN,
      enabledToolsets: ["views.manage"],
      disabledTools: ["saved_views_list"],
      writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
    });
    expect(proposeOnly.map((d) => d.name)).toEqual(["saved_views_apply", "saved_views_save"]);

    const direct = defaultRegistry.resolveTools({
      surface: SURFACES.BUILTIN,
      enabledToolsets: ["views.manage"],
      writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
    });
    expect(direct.map((d) => d.name)).toContain("saved_views_delete");
  });

  it("clamps write mode under propose_only policy and denies blocked calls", async () => {
    const spy = vi.fn(async (args) => okResult({ modeUsed: args.mode }));
    const reg = createToolRegistry([
      {
        name: "test_write",
        toolset: "bookmarks.write",
        capability: "bookmarks.update",
        risk: RISK_TIERS.WRITE,
        supportsPropose: true,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: { mode: { type: "string", enum: ["propose", "apply"] } },
          additionalProperties: false,
        },
        execute: spy,
      },
      {
        name: "test_destroy",
        toolset: "bookmarks.write",
        capability: "bookmarks.delete",
        risk: RISK_TIERS.DESTRUCTIVE,
        supportsPropose: true,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: { mode: { type: "string", enum: ["confirm_dialog", "apply"] } },
          additionalProperties: false,
        },
        execute: spy,
      },
    ]);

    const denied = await reg.executeTool(
      "test_write",
      { mode: "apply" },
      {
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.READ_ONLY,
      }
    );
    expect(denied).toEqual({
      ok: false,
      error: {
        code: ERROR_CODES.POLICY_DENIED,
        message: expect.stringContaining("not permitted"),
        retryable: false,
      },
    });

    const clampedWrite = await reg.executeTool(
      "test_write",
      { mode: "apply" },
      {
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
      }
    );
    expect(clampedWrite).toEqual({ ok: true, data: { modeUsed: "propose" } });

    const clampedDestroy = await reg.executeTool(
      "test_destroy",
      { mode: "apply" },
      {
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
      }
    );
    expect(clampedDestroy).toEqual({ ok: true, data: { modeUsed: "confirm_dialog" } });

    const directWrite = await reg.executeTool(
      "test_write",
      { mode: "apply" },
      {
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["bookmarks.write"],
        writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
      }
    );
    expect(directWrite).toEqual({ ok: true, data: { modeUsed: "apply" } });
  });

  it("returns structured VALIDATION_ERROR and EXECUTION_ERROR envelopes", async () => {
    const reg = createToolRegistry([
      {
        name: "boom",
        toolset: "collection.read",
        capability: "test.boom",
        risk: RISK_TIERS.READ,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: { id: { type: "string" } },
          required: ["id"],
          additionalProperties: false,
        },
        execute: () => {
          throw new Error("boom!");
        },
      },
    ]);

    const badArgs = await reg.executeTool("boom", {}, { surface: SURFACES.BUILTIN });
    expect(badArgs.ok).toBe(false);
    expect(badArgs.error.code).toBe(ERROR_CODES.VALIDATION_ERROR);

    const threw = await reg.executeTool("boom", { id: "1" }, { surface: SURFACES.BUILTIN });
    expect(threw).toEqual({
      ok: false,
      error: { code: ERROR_CODES.EXECUTION_ERROR, message: "boom!", retryable: false },
    });
  });

  it("enforces recursive case/separator-insensitive denylist and fail-closed risk/surface checks", () => {
    const reg = createToolRegistry([]);
    expect(() =>
      reg.register({
        name: "nested_secret",
        toolset: "ui.navigation",
        capability: "bookmark.openEditor",
        risk: RISK_TIERS.UI,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: {
            prefill: {
              type: "object",
              properties: { API_KEY: { type: "string" } },
            },
          },
          additionalProperties: false,
        },
        execute: () => okResult({}),
      })
    ).toThrow(/security denylist/);

    expect(() =>
      reg.register({
        name: "array_secret",
        toolset: "settings.manage",
        capability: "settings.update",
        risk: RISK_TIERS.WRITE,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: {
            items: {
              type: "array",
              items: { type: "object", properties: { base_url: { type: "string" } } },
            },
          },
        },
        execute: () => okResult({}),
      })
    ).toThrow(/security denylist/);

    expect(() =>
      reg.register({
        name: "bad_risk",
        toolset: "collection.read",
        capability: "test.bad",
        risk: "typo_risk",
        surfaces: [SURFACES.BUILTIN],
        inputSchema: { type: "object", properties: {} },
        execute: () => okResult({}),
      })
    ).toThrow(/invalid risk tier/);

    expect(() =>
      reg.register({
        name: "bad_surface",
        toolset: "collection.read",
        capability: "test.bad2",
        risk: RISK_TIERS.READ,
        surfaces: [],
        inputSchema: { type: "object", properties: {} },
        execute: () => okResult({}),
      })
    ).toThrow(/valid surfaces/);
  });

  it("fails closed on unknown risk tier or writePolicy during resolveTools", () => {
    expect(
      defaultRegistry.resolveTools({
        surface: SURFACES.WEBMCP,
        enabledToolsets: ["collection.read"],
        writePolicy: "unknown_policy",
      })
    ).toEqual([]);
  });
});
