// Canonical UI navigation, layout, selection, and bookmark opening tools (`ui.navigation`).
// Filter tools live in `uiFilters.js` and are re-exported here for registration.

import { normalizeFolderPath } from "../../utils/folderTree.js";
import { isSafeHttpUrl } from "../../utils/url.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, errorResult, okResult } from "../schema.js";
import {
  UI_FILTER_TOOLS,
  executeClearFilters,
  executeSetAgentFilter,
  executeSetManualFilters,
  viewClearFiltersTool,
  viewSetAgentFilterTool,
  viewSetManualFiltersTool,
} from "./uiFilters.js";

const UI_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);

const DESTINATIONS = [
  "all",
  "neverOpened",
  "untagged",
  "brokenLinks",
  "digest",
  "options",
  "help",
  "importExport",
  "storageWizard",
];

export async function executeNavigate(args, controller) {
  const destination = args?.destination;
  await controller.navigate(destination);
  return okResult({ destination });
}

export function executeSetLayout(args, controller) {
  const patch = {};
  if (args?.viewMode !== undefined) patch.viewMode = args.viewMode;
  if (args?.sidebarCollapsed !== undefined) patch.sidebarCollapsed = args.sidebarCollapsed;
  if (args?.headerVisible !== undefined) patch.headerVisible = args.headerVisible;
  if (Object.keys(patch).length === 0) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "Provide at least one layout field to update."
    );
  }
  controller.setLayout(patch);
  return okResult({ updated: patch });
}

export function executeSetSelection(args, controller) {
  const mode = args?.mode;
  const bookmarks = controller.getBookmarks?.() ?? [];
  const validIds = new Set(bookmarks.map((b) => b.id));
  const current = controller.getUiState()?.selectedIds ?? [];

  if (mode === "clear") {
    controller.setSelection([]);
    return okResult({ selectedIds: [], count: 0 });
  }
  if (mode === "allVisible") {
    const visibleIds = (controller.getDisplayedBookmarks?.() ?? []).map((b) => b.id);
    controller.setSelection(visibleIds);
    return okResult({ selectedIds: visibleIds, count: visibleIds.length });
  }

  const rawIds = Array.isArray(args?.ids) ? args.ids : [];
  if (rawIds.length === 0) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      `ids is required for selection mode "${mode}".`
    );
  }
  const known = rawIds.filter((id) => validIds.has(id));
  const unknownIds = rawIds.filter((id) => !validIds.has(id));

  let next;
  if (mode === "set") next = [...new Set(known)];
  else if (mode === "add") next = [...new Set([...current, ...known])];
  else {
    const removeSet = new Set(known);
    next = current.filter((id) => !removeSet.has(id));
  }
  controller.setSelection(next);
  return okResult({ selectedIds: next, count: next.length, unknownIds });
}

function buildPrefillBookmark(prefill = {}) {
  return {
    id: null,
    title: prefill.title || "",
    url: prefill.url || "",
    description: prefill.description || "",
    tags: Array.isArray(prefill.tags) ? prefill.tags : [],
    rating: typeof prefill.rating === "number" ? prefill.rating : 0,
    folderId: normalizeFolderPath(prefill.folderId || ""),
    faviconUrl: "",
  };
}

export function executeOpenBookmarkEditor(args, controller) {
  if (args?.id) {
    const bookmark = (controller.getBookmarks?.() ?? []).find((b) => b.id === args.id);
    if (!bookmark)
      return errorResult(ERROR_CODES.NOT_FOUND, `Bookmark "${args.id}" was not found.`);
    controller.openBookmarkEditor(bookmark);
    return okResult({ mode: "edit", id: bookmark.id });
  }
  const prefill = args?.prefill ?? {};
  if (prefill.url && !isSafeHttpUrl(prefill.url)) {
    return errorResult(ERROR_CODES.INVALID_URL, "Bookmark URL must use http:// or https://.");
  }
  controller.openBookmarkEditor(buildPrefillBookmark(prefill));
  return okResult({ mode: "create" });
}

export function executeOpenBookmark(args, controller) {
  const bookmark = (controller.getBookmarks?.() ?? []).find((b) => b.id === args?.id);
  if (!bookmark) return errorResult(ERROR_CODES.NOT_FOUND, `Bookmark "${args?.id}" was not found.`);
  if (!isSafeHttpUrl(bookmark.url)) {
    return errorResult(ERROR_CODES.INVALID_URL, "Refused to open unsafe non-HTTP(S) URL.");
  }
  controller.openBookmark(bookmark);
  return okResult({ openedId: bookmark.id, url: bookmark.url });
}

export const viewNavigateTool = {
  name: "view_navigate",
  toolset: "ui.navigation",
  capability: "view.navigate",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description:
    "Navigate to a smart view, workspace view (digest, brokenLinks), or dialog (options, help, importExport, storageWizard).",
  inputSchema: {
    type: "object",
    properties: { destination: { type: "string", enum: DESTINATIONS } },
    required: ["destination"],
    additionalProperties: false,
  },
  execute: executeNavigate,
};

export const viewSetLayoutTool = {
  name: "view_set_layout",
  toolset: "ui.navigation",
  capability: "view.setLayout",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description:
    "Change display layout preferences: list viewMode (single, flow, grid), sidebarCollapsed, or headerVisible.",
  inputSchema: {
    type: "object",
    properties: {
      viewMode: { type: "string", enum: ["single", "flow", "grid"] },
      sidebarCollapsed: { type: "boolean" },
      headerVisible: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: executeSetLayout,
};

export const selectionSetTool = {
  name: "selection_set",
  toolset: "ui.navigation",
  capability: "selection.set",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description: "Update the bookmark multi-selection (set, add, remove, allVisible, or clear).",
  inputSchema: {
    type: "object",
    properties: {
      mode: { type: "string", enum: ["set", "add", "remove", "allVisible", "clear"] },
      ids: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 200 },
        maxItems: 500,
      },
    },
    required: ["mode"],
    additionalProperties: false,
  },
  execute: executeSetSelection,
};

export const bookmarkOpenEditorTool = {
  name: "bookmark_open_editor",
  toolset: "ui.navigation",
  capability: "bookmark.openEditor",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description:
    "Open the BookmarkForm dialog to edit an existing bookmark by id or add a new bookmark with optional prefill.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", minLength: 1, maxLength: 200 },
      prefill: {
        type: "object",
        properties: {
          title: { type: "string", maxLength: 500 },
          url: { type: "string", maxLength: 2048 },
          description: { type: "string", maxLength: 2000 },
          tags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 30 },
          rating: { type: "integer", minimum: 0, maximum: 5 },
          folderId: { type: "string", maxLength: 500 },
        },
        additionalProperties: false,
      },
    },
    additionalProperties: false,
  },
  execute: executeOpenBookmarkEditor,
};

export const bookmarkOpenTool = {
  name: "bookmark_open",
  toolset: "ui.navigation",
  capability: "bookmark.open",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  },
  description: "Open a saved bookmark's HTTP(S) URL in a new browser tab and record lastOpenedAt.",
  inputSchema: {
    type: "object",
    properties: { id: { type: "string", minLength: 1 } },
    required: ["id"],
    additionalProperties: false,
  },
  execute: executeOpenBookmark,
};

export {
  executeClearFilters,
  executeSetAgentFilter,
  executeSetManualFilters,
  viewClearFiltersTool,
  viewSetAgentFilterTool,
  viewSetManualFiltersTool,
};

export const UI_NAVIGATION_TOOLS = [
  ...UI_FILTER_TOOLS,
  viewNavigateTool,
  viewSetLayoutTool,
  selectionSetTool,
  bookmarkOpenEditorTool,
  bookmarkOpenTool,
];
