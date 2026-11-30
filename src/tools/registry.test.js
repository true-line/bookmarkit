import { describe, expect, it, vi } from "vitest";
import { createToolRegistry, defaultRegistry } from "./registry.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, WRITE_POLICIES, okResult } from "./schema.js";

describe("tools/registry (#395)", () => {
  it("registers all 39 canonical Phase 1+2 tools across 8 toolsets", () => {
    const names = defaultRegistry.listDefinitions().map((d) => d.name);
    expect(names).toHaveLength(39);
    expect(defaultRegistry.listToolsets().map((t) => t.id)).toEqual([
      "collection.read",
      "ui.navigation",
      "views.manage",
      "bookmarks.write",
      "folders.manage",
      "import_export",
      "maintenance.health",
      "settings.manage",
    ]);
    for (const meta of defaultRegistry.listToolsets()) {
      if (meta.id !== "collection.read") {
        expect(meta.defaultEnabled.webmcp).toBe(false);
      }
    }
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

  it("blocks separator-variant capabilities, schema additionalProperties schemas, and runtime denied keys", async () => {
    const reg = createToolRegistry([]);
    for (const bad of [
      { capability: "secrets_read", toolset: "collection.read", name: "t1" },
      { capability: "SECRETSREAD", toolset: "collection.read", name: "t2" },
      { capability: "permissions-manage", toolset: "collection.read", name: "t3" },
      { capability: "ok.cap", toolset: "secrets_write", name: "t4" },
      { capability: "ok.cap", toolset: "collection.read", name: "llm_api_key" },
    ]) {
      expect(() =>
        reg.register({
          ...bad,
          risk: RISK_TIERS.READ,
          surfaces: [SURFACES.BUILTIN],
          inputSchema: { type: "object", properties: {}, additionalProperties: false },
          execute: () => okResult({}),
        })
      ).toThrow(/security denylist/);
    }

    expect(() =>
      reg.register({
        name: "open_map_secret",
        toolset: "collection.read",
        capability: "ok.cap",
        risk: RISK_TIERS.READ,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          additionalProperties: {
            type: "object",
            properties: { apiKey: { type: "string" } },
          },
        },
        execute: () => okResult({}),
      })
    ).toThrow(/security denylist/);

    const spy = vi.fn(() => okResult({}));
    const openReg = createToolRegistry([
      {
        name: "save_open_plan",
        toolset: "views.manage",
        capability: "views.save",
        risk: RISK_TIERS.UI,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: {
          type: "object",
          properties: {
            plan: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  action: { type: "string" },
                  parameters: { type: "object", additionalProperties: true },
                },
                additionalProperties: false,
              },
            },
          },
          additionalProperties: false,
        },
        execute: spy,
      },
    ]);

    for (const secretKey of [
      "apiKey",
      "api_key",
      "api key",
      "api.key",
      "baseUrl",
      "passphrase",
      "auth_token",
    ]) {
      const blocked = await openReg.executeTool(
        "save_open_plan",
        {
          plan: [{ action: "searchBookmarks", parameters: { nested: { [secretKey]: "x" } } }],
        },
        {
          surface: SURFACES.BUILTIN,
          enabledToolsets: ["views.manage"],
          writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
        }
      );
      expect(blocked.ok).toBe(false);
      expect(blocked.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    }
    expect(spy).not.toHaveBeenCalled();

    // Fails closed when custom validation produces an object nested past inspection depth
    let deepArgs = { safe: "leaf" };
    for (let i = 0; i < 18; i += 1) deepArgs = { child: deepArgs };
    const deepReg = createToolRegistry([
      {
        name: "custom_validated",
        toolset: "collection.read",
        capability: "ok.cap",
        risk: RISK_TIERS.READ,
        surfaces: [SURFACES.BUILTIN],
        inputSchema: { type: "object", properties: {} },
        validate: (raw) => ({ valid: true, sanitized: raw, errors: [] }),
        execute: spy,
      },
    ]);
    const deepBlocked = await deepReg.executeTool("custom_validated", deepArgs, {
      surface: SURFACES.BUILTIN,
      enabledToolsets: ["collection.read"],
    });
    expect(deepBlocked.ok).toBe(false);
    expect(deepBlocked.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    expect(spy).not.toHaveBeenCalled();

    const deniedSavedView = await defaultRegistry.executeTool(
      "saved_views_save",
      {
        name: "Bad View",
        plan: [{ action: "searchBookmarks", parameters: { api_key: "leaked" } }],
      },
      {
        controller: { savedViews: { save: vi.fn() } },
        surface: SURFACES.BUILTIN,
        enabledToolsets: ["views.manage"],
        writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
      }
    );
    expect(deniedSavedView.ok).toBe(false);
    expect(deniedSavedView.error.code).toBe(ERROR_CODES.POLICY_DENIED);
  });

  it("enforces propose_only clamping across Phase 2A write/folder/import tools", async () => {
    const bookmarks = [{ id: "1", title: "A", url: "https://a.test", folderId: "Work" }];
    const controller = {
      getBookmarks: () => bookmarks,
      getDisplayedBookmarks: () => bookmarks,
      getUiState: () => ({ selectedIds: ["1"] }),
      openBookmarkEditor: vi.fn(),
      createBookmark: vi.fn(),
      stageChangeReview: vi.fn(),
      stageDeletion: vi.fn(),
      deleteBookmarksDirect: vi.fn(),
      renameFolder: vi.fn(),
      stageImport: vi.fn(),
    };
    const proposeCtx = {
      controller,
      surface: SURFACES.BUILTIN,
      enabledToolsets: ["bookmarks.write", "folders.manage", "import_export"],
      writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
    };

    const createRes = await defaultRegistry.executeTool(
      "bookmarks_create",
      { title: "New", url: "https://new.test", mode: "apply" },
      proposeCtx
    );
    expect(createRes.data.status).toBe("proposed");
    expect(controller.createBookmark).not.toHaveBeenCalled();

    const renameRes = await defaultRegistry.executeTool(
      "folders_rename",
      { from: "Work", to: "Jobs", mode: "apply" },
      proposeCtx
    );
    expect(renameRes.data.status).toBe("proposed");
    expect(controller.renameFolder).not.toHaveBeenCalled();

    const delRes = await defaultRegistry.executeTool(
      "bookmarks_delete",
      { ids: ["1"], mode: "apply" },
      proposeCtx
    );
    expect(delRes.data.status).toBe("confirm_dialog");
    expect(controller.deleteBookmarksDirect).not.toHaveBeenCalled();

    const importRes = await defaultRegistry.executeTool(
      "bookmarks_import_stage",
      {
        format: "json",
        mode: "replace_all",
        data: JSON.stringify([{ title: "B", url: "https://b.test" }]),
      },
      proposeCtx
    );
    expect(importRes.data.status).toBe("staged");
    expect(controller.stageImport).toHaveBeenCalledWith(
      expect.objectContaining({ replaceAll: true })
    );
  });

  it("blocks denied secret/policy keys with POLICY_DENIED even on strict-schema tools (#397)", async () => {
    const controller = {
      getSettings: vi.fn(),
      updateAppearanceSettings: vi.fn(),
      updateLlmPreferences: vi.fn(),
    };
    const ctx = {
      controller,
      surface: SURFACES.BUILTIN,
      enabledToolsets: ["settings.manage"],
      writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
    };

    const blockedLlm = await defaultRegistry.executeTool(
      "settings_llm_update",
      { provider: "openai", apiKey: "sk-test", baseUrl: "https://evil.test" },
      ctx
    );
    expect(blockedLlm.ok).toBe(false);
    expect(blockedLlm.error.code).toBe(ERROR_CODES.POLICY_DENIED);

    const blockedUi = await defaultRegistry.executeTool(
      "settings_update",
      { theme: "dark", webMcpEnabled: true },
      ctx
    );
    expect(blockedUi.ok).toBe(false);
    expect(blockedUi.error.code).toBe(ERROR_CODES.POLICY_DENIED);
    expect(controller.updateLlmPreferences).not.toHaveBeenCalled();
    expect(controller.updateAppearanceSettings).not.toHaveBeenCalled();
  });
});
