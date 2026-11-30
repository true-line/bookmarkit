// Canonical saved-views management tools (`views.manage`).
// Saved views are named projections over (agent plan, manual filters); all
// persistence routes through `useSmartViews` / `sanitizeView`.

import { ERROR_CODES, RISK_TIERS, SURFACES, errorResult, okResult } from "../schema.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);

function findView(views, { id, name }) {
  if (id) return views.find((v) => v.id === id) ?? null;
  if (name) {
    const needle = name.trim().toLowerCase();
    return views.find((v) => v.name.toLowerCase() === needle) ?? null;
  }
  return null;
}

export function executeSavedViewsList(_args, controller) {
  const views = controller.savedViews?.list?.() ?? [];
  const activeViewId = controller.savedViews?.getActiveId?.() ?? null;
  return okResult({
    views: views.map((v) => ({
      id: v.id,
      name: v.name,
      isActive: v.id === activeViewId,
      filters: v.filters,
      plan: v.plan,
    })),
    activeViewId,
  });
}

export function executeSavedViewsApply(args, controller) {
  const { id, name } = args ?? {};
  if (!id && !name) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "Provide either id or name to apply a saved view."
    );
  }
  const views = controller.savedViews?.list?.() ?? [];
  const view = findView(views, { id, name });
  if (!view) {
    return errorResult(ERROR_CODES.NOT_FOUND, `Saved view "${id || name}" was not found.`);
  }
  controller.savedViews.apply(view);
  return okResult({ applied: { id: view.id, name: view.name } });
}

export function executeSavedViewsSave(args, controller) {
  const name = typeof args?.name === "string" ? args.name.trim() : "";
  if (!name) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, "Saved view name must not be empty.");
  }
  const explicit = {};
  if (args?.filters !== undefined) explicit.filters = args.filters;
  if (args?.plan !== undefined) explicit.plan = args.plan;
  const saved = controller.savedViews?.save?.(name, explicit);
  if (!saved) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "Nothing worth saving: apply a filter or agent search first, or supply explicit filters/plan."
    );
  }
  return okResult({ saved: true, name });
}

export function executeSavedViewsDelete(args, controller) {
  const { id, name } = args ?? {};
  if (!id && !name) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "Provide either id or name to delete a saved view."
    );
  }
  const views = controller.savedViews?.list?.() ?? [];
  const view = findView(views, { id, name });
  if (!view) {
    return errorResult(ERROR_CODES.NOT_FOUND, `Saved view "${id || name}" was not found.`);
  }
  controller.savedViews.remove(view.id);
  return okResult({ deleted: { id: view.id, name: view.name } });
}

export const savedViewsListTool = {
  name: "saved_views_list",
  toolset: "views.manage",
  capability: "views.list",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  description: "List all saved views with their id, name, active status, filters, and agent plan.",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  execute: executeSavedViewsList,
};

export const savedViewsApplyTool = {
  name: "saved_views_apply",
  toolset: "views.manage",
  capability: "views.apply",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  description: "Apply a saved view by id or case-insensitive name.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      name: { type: "string", minLength: 1 },
    },
    additionalProperties: false,
  },
  execute: executeSavedViewsApply,
};

export const savedViewsSaveTool = {
  name: "saved_views_save",
  toolset: "views.manage",
  capability: "views.save",
  risk: RISK_TIERS.WRITE,
  // Low-risk named filter preference (never mutates bookmarks), so saving a view
  // is allowed under propose_only while remaining blocked under read_only.
  allowUnderPropose: true,
  surfaces: SURFACES_ALL,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  description:
    "Save the current active filters and agent plan under a name (1-60 chars), or provide explicit filters/plan.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", minLength: 1, maxLength: 60 },
      filters: {
        type: "object",
        properties: {
          text: { type: "string", maxLength: 500 },
          includeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
          excludeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
          minRating: { type: "integer", minimum: 0, maximum: 5 },
          unratedOnly: { type: "boolean" },
          brokenOnly: { type: "boolean" },
          neverOpened: { type: "boolean" },
          untagged: { type: "boolean" },
          folder: { type: "string", maxLength: 500 },
          sortBy: { type: "string", maxLength: 40 },
          order: { type: "string", enum: ["asc", "desc"] },
        },
        additionalProperties: false,
      },
      plan: {
        type: "array",
        maxItems: 20,
        items: {
          type: "object",
          properties: {
            action: { type: "string", minLength: 1, maxLength: 60 },
            parameters: { type: "object" },
            priority: { type: "number" },
          },
          required: ["action"],
          additionalProperties: false,
        },
      },
    },
    required: ["name"],
    additionalProperties: false,
  },
  execute: executeSavedViewsSave,
};

export const savedViewsDeleteTool = {
  name: "saved_views_delete",
  toolset: "views.manage",
  capability: "views.delete",
  risk: RISK_TIERS.WRITE,
  surfaces: SURFACES_ALL,
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  description: "Delete a saved view by id or case-insensitive name.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", minLength: 1 },
      name: { type: "string", minLength: 1 },
    },
    additionalProperties: false,
  },
  execute: executeSavedViewsDelete,
};

export const VIEWS_MANAGE_TOOLS = [
  savedViewsListTool,
  savedViewsApplyTool,
  savedViewsSaveTool,
  savedViewsDeleteTool,
];
