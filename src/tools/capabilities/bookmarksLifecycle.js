// Lifecycle write tools for `bookmarks.write`: deletion (confirm-first),
// persisting sorted order, and single-step undo.

import {
  ERROR_CODES,
  RISK_TIERS,
  SURFACES,
  WRITE_POLICIES,
  errorResult,
  okResult,
} from "../schema.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);

const WRITE_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
});

const SORT_BY_ENUM = [
  "title",
  "url",
  "rating",
  "folderId",
  "createdAt",
  "updatedAt",
  "lastOpenedAt",
];

function partitionIds(bookmarks, rawIds = []) {
  const byId = new Set((bookmarks ?? []).map((b) => b?.id).filter(Boolean));
  const seen = new Set();
  const existingIds = [];
  const unknownIds = [];
  for (const raw of rawIds) {
    const id = String(raw ?? "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    if (byId.has(id)) existingIds.push(id);
    else unknownIds.push(id);
  }
  return { existingIds, unknownIds };
}

export async function executeDeleteBookmarks(args, controller, ctx = {}) {
  const { existingIds, unknownIds } = partitionIds(controller.getBookmarks(), args?.ids);
  if (existingIds.length === 0) {
    return errorResult(ERROR_CODES.NOT_FOUND, "None of the requested bookmark IDs exist.");
  }

  const mode = args?.mode === "apply" ? "apply" : "confirm_dialog";
  if (mode === "apply") {
    const autonomousAllowed =
      ctx?.writePolicy === WRITE_POLICIES.DIRECT_WITH_UNDO &&
      ctx?.allowAutonomousDestructive === true;
    if (!autonomousAllowed) {
      return errorResult(
        ERROR_CODES.POLICY_DENIED,
        'Autonomous deletion is blocked; use mode "confirm_dialog" or enable autonomous destructive policy.'
      );
    }
    await controller.deleteBookmarksDirect(existingIds);
    return okResult({
      status: "applied",
      count: existingIds.length,
      ids: existingIds,
      unknownIds,
    });
  }

  controller.stageDeletion(existingIds);
  return okResult({
    status: "confirm_dialog",
    count: existingIds.length,
    ids: existingIds,
    unknownIds,
  });
}

export async function executePersistOrder(args, controller) {
  const { sortBy, order } = args ?? {};
  await controller.persistSortedOrder({ sortBy, order });
  return okResult({ sortBy, order });
}

export async function executeHistoryUndo(_args, controller) {
  const res = await controller.undoLast();
  if (!res?.undone) {
    return errorResult(ERROR_CODES.NOT_FOUND, "No undoable action is available.");
  }
  return okResult({ undone: true, label: res.label ?? null });
}

export const bookmarksDeleteTool = {
  name: "bookmarks_delete",
  toolset: "bookmarks.write",
  capability: "bookmarks.delete",
  risk: RISK_TIERS.DESTRUCTIVE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  }),
  description:
    'Stage bookmarks for deletion in the confirmation modal (default mode: "confirm_dialog"). ' +
    "Direct deletion requires explicit policy opt-in.",
  inputSchema: {
    type: "object",
    properties: {
      ids: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 200 },
        minItems: 1,
        maxItems: 500,
      },
      mode: { type: "string", enum: ["confirm_dialog", "apply"] },
    },
    required: ["ids"],
    additionalProperties: false,
  },
  execute: executeDeleteBookmarks,
};

export const bookmarksPersistOrderTool = {
  name: "bookmarks_persist_order",
  toolset: "bookmarks.write",
  capability: "bookmarks.persistOrder",
  risk: RISK_TIERS.WRITE,
  supportsPropose: false,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description: "Persist the bookmark sort order permanently in the active store (undoable).",
  inputSchema: {
    type: "object",
    properties: {
      sortBy: { type: "string", enum: SORT_BY_ENUM },
      order: { type: "string", enum: ["asc", "desc"] },
    },
    required: ["sortBy", "order"],
    additionalProperties: false,
  },
  execute: executePersistOrder,
};

export const historyUndoTool = {
  name: "history_undo",
  toolset: "bookmarks.write",
  capability: "history.undo",
  risk: RISK_TIERS.WRITE,
  supportsPropose: false,
  surfaces: SURFACES_ALL,
  annotations: WRITE_ANNOTATIONS,
  description: "Undo the most recent bookmark write operation (at most one step per call).",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  execute: executeHistoryUndo,
};

export const BOOKMARKS_LIFECYCLE_TOOLS = [
  bookmarksDeleteTool,
  bookmarksPersistOrderTool,
  historyUndoTool,
];
