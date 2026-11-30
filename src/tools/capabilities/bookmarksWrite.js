// Write capability tools (`bookmarks.write`): create, update, bulk edit,
// deletion, order persistence, and single-step undo.
// All writes enforce safe http(s) URLs, proposal-first review gating, and undo.

import { normalizeTag } from "../../utils/bookmarkFilters.js";
import { isEmptyChange, planBulkEdit } from "../../utils/bulkEdit.js";
import { changeRow } from "../../utils/changeReview.js";
import { normalizeFolderPath } from "../../utils/folderTree.js";
import { isSafeHttpUrl, normalizeUrl } from "../../utils/url.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, errorResult, okResult } from "../schema.js";
import {
  BOOKMARKS_LIFECYCLE_TOOLS,
  bookmarksDeleteTool,
  bookmarksPersistOrderTool,
  executeDeleteBookmarks,
  executeHistoryUndo,
  executePersistOrder,
  historyUndoTool,
} from "./bookmarksLifecycle.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);

const WRITE_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: false,
  openWorldHint: false,
});

function dedupeTags(tags = []) {
  const seen = new Set();
  const next = [];
  for (const raw of tags) {
    const tag = String(raw ?? "").trim();
    const key = normalizeTag(tag);
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    next.push(tag);
  }
  return next;
}

function setDiffIfChanged(changes, field, beforeVal, afterVal) {
  if (afterVal !== beforeVal) changes[field] = { before: beforeVal, after: afterVal };
}

function diffScalarUpdateFields(existing, patch, changes) {
  const scalars = [
    ["title", existing.title ?? "", (v) => v.trim()],
    ["url", existing.url ?? "", (v) => v.trim()],
    ["description", existing.description ?? "", (v) => v.trim()],
    ["rating", existing.rating ?? 0, (v) => v],
    ["folderId", existing.folderId ?? "", normalizeFolderPath],
  ];
  for (const [field, before, normalize] of scalars) {
    if (patch[field] !== undefined)
      setDiffIfChanged(changes, field, before, normalize(patch[field]));
  }
}

function buildUpdateChanges(existing, patch) {
  const changes = {};
  diffScalarUpdateFields(existing, patch, changes);
  if (patch.tags !== undefined) {
    const beforeTags = Array.isArray(existing.tags) ? existing.tags : [];
    const afterTags = dedupeTags(patch.tags);
    const same =
      beforeTags.length === afterTags.length && beforeTags.every((t, i) => t === afterTags[i]);
    if (!same) changes.tags = { before: beforeTags, after: afterTags };
  }
  if (patch.urlStatus !== undefined && patch.urlStatus !== (existing.urlStatus ?? null)) {
    changes.urlStatus = { before: existing.urlStatus ?? "idle", after: patch.urlStatus };
  }
  return changes;
}

function resolveBulkTargets(args, controller) {
  const all = controller.getBookmarks() ?? [];
  if (args.scope === "displayed") return controller.getDisplayedBookmarks() ?? [];
  const rawIds =
    args.scope === "selected" ? (controller.getUiState()?.selectedIds ?? []) : (args.ids ?? []);
  const wanted = new Set(rawIds);
  return all.filter((b) => wanted.has(b?.id));
}

function buildBulkChangeRows(targets, patches) {
  const byId = new Map(targets.map((b) => [b.id, b]));
  const rows = [];
  for (const patch of patches) {
    const current = byId.get(patch.id);
    if (!current) continue;
    const changes = {};
    if ("tags" in patch) changes.tags = { before: current.tags ?? [], after: patch.tags };
    if ("folderId" in patch)
      changes.folderId = { before: current.folderId ?? "", after: patch.folderId };
    if ("rating" in patch) changes.rating = { before: current.rating ?? 0, after: patch.rating };
    const row = changeRow(current, changes);
    if (row) rows.push(row);
  }
  return rows;
}

function buildCreatePayload(args, title, url) {
  return {
    title,
    url,
    description: typeof args?.description === "string" ? args.description.trim() : "",
    tags: dedupeTags(args?.tags ?? []),
    rating: args?.rating ?? 0,
    folderId: args?.folderId ? normalizeFolderPath(args.folderId) : "",
    faviconUrl: "",
  };
}

function findDuplicateByUrl(bookmarks, url) {
  const key = normalizeUrl(url);
  return (bookmarks ?? []).find((b) => normalizeUrl(b?.url) === key) ?? null;
}

export async function executeCreateBookmark(args, controller) {
  const title = typeof args?.title === "string" ? args.title.trim() : "";
  const url = typeof args?.url === "string" ? args.url.trim() : "";
  if (!title) return errorResult(ERROR_CODES.VALIDATION_ERROR, "Bookmark title must not be empty.");
  if (!isSafeHttpUrl(url))
    return errorResult(ERROR_CODES.INVALID_URL, "URL must be a valid http(s) URL.");

  const existing =
    args?.allowDuplicate === true ? null : findDuplicateByUrl(controller.getBookmarks(), url);
  if (existing) {
    return errorResult(
      ERROR_CODES.CONFLICT,
      `A bookmark with this URL already exists (id: "${existing.id}").`
    );
  }

  const payload = buildCreatePayload(args, title, url);
  if (args?.mode === "apply") {
    const created = await controller.createBookmark(payload);
    return okResult({ status: "applied", id: created?.id ?? null, bookmark: created ?? payload });
  }

  controller.openBookmarkEditor({ id: null, ...payload });
  return okResult({ status: "proposed", bookmark: payload });
}

export async function executeUpdateBookmark(args, controller) {
  const existing = (controller.getBookmarks() ?? []).find((b) => b?.id === args?.id);
  if (!existing) {
    return errorResult(ERROR_CODES.NOT_FOUND, `Bookmark "${args?.id}" not found.`);
  }
  const patch = args?.patch ?? {};
  if (Object.keys(patch).length === 0) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, "patch must specify at least one field.");
  }
  if (patch.title !== undefined && !patch.title.trim()) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, "Bookmark title must not be empty.");
  }
  if (patch.url !== undefined && !isSafeHttpUrl(patch.url.trim())) {
    return errorResult(ERROR_CODES.INVALID_URL, "URL must be a valid http(s) URL.");
  }

  const row = changeRow(existing, buildUpdateChanges(existing, patch));
  if (!row) {
    return okResult({ status: "unchanged", id: existing.id });
  }

  if (args?.mode === "apply") {
    await controller.updateBookmark(existing.id, row.after);
    return okResult({ status: "applied", id: existing.id, changedFields: row.fields });
  }

  controller.stageChangeReview("Review bookmark update", [row]);
  return okResult({ status: "proposed", id: existing.id, changedFields: row.fields });
}

function buildBulkChangeSpec(args) {
  const change = {};
  if (args?.addTags !== undefined) change.addTags = args.addTags;
  if (args?.removeTags !== undefined) change.removeTags = args.removeTags;
  if (args?.folderId !== undefined) change.folderId = normalizeFolderPath(args.folderId);
  if (args?.rating !== undefined) change.rating = args.rating;
  return change;
}

export async function executeBulkEditBookmarks(args, controller) {
  if (args?.scope === "ids" && (!Array.isArray(args.ids) || args.ids.length === 0)) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, 'scope "ids" requires a non-empty ids array.');
  }
  const change = buildBulkChangeSpec(args);
  if (isEmptyChange(change)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "Provide at least one change (addTags, removeTags, folderId, or rating)."
    );
  }

  const targets = resolveBulkTargets(args, controller);
  if (targets.length === 0) {
    return errorResult(ERROR_CODES.NOT_FOUND, "No bookmarks matched the bulk edit scope.");
  }

  const { patches, unchanged } = planBulkEdit(targets, change);
  if (patches.length === 0) {
    return okResult({ status: "unchanged", matched: targets.length, updated: 0, unchanged });
  }

  if (args?.mode === "apply") {
    await controller.bulkEditBookmarks(patches);
    return okResult({
      status: "applied",
      matched: targets.length,
      updated: patches.length,
      unchanged,
    });
  }

  const rows = buildBulkChangeRows(targets, patches);
  controller.stageChangeReview("Review bulk bookmark changes", rows);
  return okResult({
    status: "proposed",
    matched: targets.length,
    proposed: rows.length,
    unchanged,
  });
}

export const bookmarksCreateTool = {
  name: "bookmarks_create",
  toolset: "bookmarks.write",
  capability: "bookmarks.create",
  risk: RISK_TIERS.WRITE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: WRITE_ANNOTATIONS,
  description:
    'Create a bookmark or prefill the bookmark editor (`mode: "propose"`, default). ' +
    "Rejects unsafe URLs and duplicate normalized URLs unless `allowDuplicate: true`.",
  inputSchema: {
    type: "object",
    properties: {
      title: { type: "string", minLength: 1, maxLength: 500 },
      url: { type: "string", minLength: 1, maxLength: 2048 },
      description: { type: "string", maxLength: 5000 },
      tags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
      rating: { type: "integer", minimum: 0, maximum: 5 },
      folderId: { type: "string", maxLength: 500 },
      allowDuplicate: { type: "boolean" },
      mode: { type: "string", enum: ["propose", "apply"] },
    },
    required: ["title", "url"],
    additionalProperties: false,
  },
  execute: executeCreateBookmark,
};

export const bookmarksUpdateTool = {
  name: "bookmarks_update",
  toolset: "bookmarks.write",
  capability: "bookmarks.update",
  risk: RISK_TIERS.WRITE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: WRITE_ANNOTATIONS,
  description:
    'Propose (`mode: "propose"`, default) or apply (`mode: "apply"`) metadata updates to an existing bookmark.',
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", minLength: 1, maxLength: 200 },
      patch: {
        type: "object",
        properties: {
          title: { type: "string", minLength: 1, maxLength: 500 },
          url: { type: "string", minLength: 1, maxLength: 2048 },
          description: { type: "string", maxLength: 5000 },
          tags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
          rating: { type: "integer", minimum: 0, maximum: 5 },
          folderId: { type: "string", maxLength: 500 },
          urlStatus: { type: "string", enum: ["ignored", "idle"] },
        },
        additionalProperties: false,
      },
      mode: { type: "string", enum: ["propose", "apply"] },
    },
    required: ["id", "patch"],
    additionalProperties: false,
  },
  execute: executeUpdateBookmark,
};

export const bookmarksBulkEditTool = {
  name: "bookmarks_bulk_edit",
  toolset: "bookmarks.write",
  capability: "bookmarks.bulkEdit",
  risk: RISK_TIERS.WRITE,
  supportsPropose: true,
  surfaces: SURFACES_ALL,
  annotations: WRITE_ANNOTATIONS,
  description:
    "Add/remove tags or update folderId/rating across selected, displayed, or explicitly listed bookmarks. " +
    "Tags are strictly additive/subtractive and unchanged items are skipped.",
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["ids", "selected", "displayed"] },
      ids: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 200 },
        minItems: 1,
        maxItems: 500,
      },
      addTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
      removeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
      folderId: { type: "string", maxLength: 500 },
      rating: { type: "integer", minimum: 0, maximum: 5 },
      mode: { type: "string", enum: ["propose", "apply"] },
    },
    required: ["scope"],
    additionalProperties: false,
  },
  execute: executeBulkEditBookmarks,
};

export {
  bookmarksDeleteTool,
  bookmarksPersistOrderTool,
  executeDeleteBookmarks,
  executeHistoryUndo,
  executePersistOrder,
  historyUndoTool,
};

export const BOOKMARKS_WRITE_TOOLS = [
  bookmarksCreateTool,
  bookmarksUpdateTool,
  bookmarksBulkEditTool,
  ...BOOKMARKS_LIFECYCLE_TOOLS,
];
