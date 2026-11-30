// Canonical read-only collection inspection tools (`collection.read`).
// Pure projections over AppController + utils/* — never mutates state or leaks
// internal bookkeeping like `faviconUrl` or credentials.

import {
  filterByRating,
  findIncludes,
  findStartsWith,
  findWithTags,
  searchBookmarks,
  sortBookmarks,
} from "../../utils/bookmarkFilters.js";
import {
  UNFILED,
  buildFolderTree,
  findInFolder,
  isWithinFolder,
  normalizeFolderPath,
} from "../../utils/folderTree.js";
import { findBrokenLinks, isBroken } from "../../utils/linkHealth.js";
import { deriveTagCounts, isUntagged } from "../../utils/manualFilters.js";
import { findNeverOpened, isNeverOpened } from "../../utils/openHistory.js";
import { mergeSemanticMatches } from "../../utils/semanticSearch.js";
import {
  MAX_GET_IDS,
  MAX_RESULT_LIMIT,
  RISK_TIERS,
  SURFACES,
  boundedEnvelope,
  clampLimit,
  clampOffset,
  errorResult,
  ERROR_CODES,
  okResult,
} from "../schema.js";

const READ_ANNOTATIONS = Object.freeze({
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);

const toSearchItem = (b) => ({
  id: b.id,
  title: b.title ?? "",
  url: b.url ?? "",
  folder: b.folderId ?? "",
  tags: Array.isArray(b.tags) ? b.tags : [],
  rating: typeof b.rating === "number" ? b.rating : 0,
  description: b.description ?? "",
  createdAt: b.createdAt ?? null,
  updatedAt: b.updatedAt ?? null,
});

const toDetailItem = (b) => ({
  ...toSearchItem(b),
  urlStatus: b.urlStatus ?? "idle",
  urlStatusReason: b.urlStatusReason ?? null,
  lastOpenedAt: b.lastOpenedAt ?? null,
});

function applyStructuralFilters(input, list) {
  let results = list;
  const fm = input.fieldMatch;
  if (fm && typeof fm === "object" && typeof fm.value === "string") {
    results =
      fm.op === "startsWith"
        ? findStartsWith(fm.field || "title", fm.value, results)
        : findIncludes(fm.field || "title", fm.value, results);
  }
  const inc = Array.isArray(input.includeTags) ? input.includeTags : [];
  const exc = Array.isArray(input.excludeTags) ? input.excludeTags : [];
  if (inc.length > 0 || exc.length > 0) results = findWithTags(inc, exc, results);

  const folder = typeof input.folder === "string" ? input.folder.trim() : "";
  if (input.unfiled === true) results = findInFolder(UNFILED, results);
  else if (folder) results = findInFolder(folder, results);

  results = applyRatingAndStateFilters(input, results);
  return results;
}

function applyRatingAndStateFilters(input, list) {
  let results = list;
  const hasRange =
    Number.isFinite(input.minRating) ||
    Number.isFinite(input.maxRating) ||
    Number.isFinite(input.exactRating);
  if (input.unratedOnly === true) {
    results = filterByRating({ exact: 0 }, results);
  } else if (hasRange) {
    results = filterByRating(
      {
        ...(Number.isFinite(input.minRating) ? { minRating: input.minRating } : {}),
        ...(Number.isFinite(input.maxRating) ? { maxRating: input.maxRating } : {}),
        ...(Number.isFinite(input.exactRating) ? { exact: input.exactRating } : {}),
      },
      results
    );
  }
  if (input.brokenOnly === true) results = findBrokenLinks(results);
  if (input.neverOpened === true) results = findNeverOpened(results);
  if (input.untagged === true) results = results.filter(isUntagged);
  return results;
}

async function applyQueryFilter(input, scoped, controller, ctx) {
  const query = typeof input.query === "string" ? input.query.trim() : "";
  if (!query) return { results: scoped, semanticSkipped: false };
  const mode = input.mode || "substring";
  const lexical = searchBookmarks(query, scoped);
  if (mode === "substring") return { results: lexical, semanticSkipped: false };
  // Privacy boundary: WebMCP read tools run in-memory and must never send
  // queries or collection titles to an external embedding provider.
  if (ctx?.surface === SURFACES.WEBMCP || typeof controller?.semanticSearch !== "function") {
    return { results: lexical, semanticSkipped: true };
  }
  const rankedIds = (await controller.semanticSearch(query, scoped)) || [];
  if (mode === "semantic") {
    if (rankedIds.length === 0) return { results: lexical, semanticSkipped: false };
    const byId = new Map(scoped.map((b) => [b.id, b]));
    return { results: rankedIds.map((id) => byId.get(id)).filter(Boolean), semanticSkipped: false };
  }
  return { results: mergeSemanticMatches(lexical, scoped, rankedIds), semanticSkipped: false };
}

export async function executeSearchBookmarks(args, controller, ctx) {
  const input = args ?? {};
  const list = controller?.getBookmarks?.() ?? [];
  const scoped = applyStructuralFilters(input, list);
  const { results: matched, semanticSkipped } = await applyQueryFilter(
    input,
    scoped,
    controller,
    ctx
  );
  let results = matched;

  if (typeof input.sortBy === "string" && input.sortBy) {
    const field = input.sortBy === "folder" ? "folderId" : input.sortBy;
    results = sortBookmarks(field, input.order || "asc", results);
  }

  const offset = clampOffset(input.offset);
  const limit = clampLimit(input.limit);
  const page = results.slice(offset, offset + limit).map(toSearchItem);
  return okResult(
    boundedEnvelope(page, results.length, offset, limit),
    semanticSkipped ? { semanticSkipped: true } : undefined
  );
}

export function executeGetBookmarks(args, controller) {
  const ids = Array.isArray(args?.ids) ? args.ids : [];
  const list = controller?.getBookmarks?.() ?? [];
  const byId = new Map(list.map((b) => [b.id, b]));
  const items = [];
  const missingIds = [];
  for (const id of ids) {
    const match = byId.get(id);
    if (match) items.push(toDetailItem(match));
    else missingIds.push(id);
  }
  return okResult({ items, missingIds });
}

export function executeBookmarksStats(args, controller) {
  const scope = args?.scope === "displayed" ? "displayed" : "all";
  const list =
    scope === "displayed"
      ? (controller?.getDisplayedBookmarks?.() ?? [])
      : (controller?.getBookmarks?.() ?? []);
  const tree = buildFolderTree(list);
  const tagCount = deriveTagCounts(list).length;
  let folderCount = 0;
  const countFolders = (nodes) => {
    for (const node of nodes) {
      folderCount += 1;
      countFolders(node.children);
    }
  };
  countFolders(tree.folders);

  return okResult({
    scope,
    total: list.length,
    unfiled: tree.unfiled,
    untagged: list.filter(isUntagged).length,
    unrated: list.filter((b) => !b.rating).length,
    neverOpened: list.filter(isNeverOpened).length,
    broken: list.filter(isBroken).length,
    folderCount,
    tagCount,
    activeStoreType: controller?.getActiveStoreType?.() ?? "unknown",
  });
}

export function executeListFolders(args, controller) {
  const list = controller?.getBookmarks?.() ?? [];
  const tree = buildFolderTree(list);
  const allFolders = [];
  const walk = (nodes) => {
    for (const node of nodes) {
      allFolders.push({ path: node.path, name: node.name, count: node.count, total: node.total });
      walk(node.children);
    }
  };
  walk(tree.folders);

  const parent = normalizeFolderPath(args?.parentPath);
  const filtered = parent
    ? allFolders.filter(
        (f) => isWithinFolder(f.path, parent) && f.path.toLowerCase() !== parent.toLowerCase()
      )
    : allFolders;

  const offset = clampOffset(args?.offset);
  const limit = clampLimit(args?.limit);
  return okResult({
    ...boundedEnvelope(filtered.slice(offset, offset + limit), filtered.length, offset, limit),
    unfiled: tree.unfiled,
    bookmarksTotal: tree.total,
  });
}

export function executeListTags(args, controller) {
  const scope = args?.scope === "displayed" ? "displayed" : "all";
  const list =
    scope === "displayed"
      ? (controller?.getDisplayedBookmarks?.() ?? [])
      : (controller?.getBookmarks?.() ?? []);
  const q = typeof args?.query === "string" ? args.query.trim().toLowerCase() : "";
  const allTags = deriveTagCounts(list);
  const filtered = q ? allTags.filter((entry) => entry.tag.includes(q)) : allTags;
  const offset = clampOffset(args?.offset);
  const limit = clampLimit(args?.limit);
  return okResult(
    boundedEnvelope(filtered.slice(offset, offset + limit), filtered.length, offset, limit)
  );
}

export function executeGetAppState(_args, controller) {
  if (typeof controller?.getUiState !== "function") {
    return errorResult(ERROR_CODES.EXECUTION_ERROR, "App UI state is unavailable.");
  }
  return okResult(controller.getUiState());
}

const SORT_ENUM = ["title", "url", "rating", "folderId", "createdAt", "updatedAt", "lastOpenedAt"];

export const bookmarksSearchTool = {
  name: "bookmarks_search",
  toolset: "collection.read",
  capability: "bookmarks.search",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: READ_ANNOTATIONS,
  description:
    "Search and filter saved bookmarks. Free-text query matches title, URL, description, and tags " +
    "(substring, semantic, or hybrid). Narrow with fieldMatch, includeTags/excludeTags, folder " +
    '(e.g. "Work/ML", subfolders included), unfiled: true, rating bounds, unratedOnly, brokenOnly, ' +
    "neverOpened, or untagged. Omit filters to browse in store order. Returns paginated { items, total, offset, limit, truncated }.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", maxLength: 500, description: "Free-text search terms." },
      mode: { type: "string", enum: ["substring", "semantic", "hybrid"] },
      fieldMatch: {
        type: "object",
        properties: {
          field: { type: "string", enum: ["title", "url", "description", "tags"] },
          op: { type: "string", enum: ["includes", "startsWith"] },
          value: { type: "string", maxLength: 500 },
        },
        required: ["field", "op", "value"],
        additionalProperties: false,
      },
      includeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
      excludeTags: { type: "array", items: { type: "string", maxLength: 100 }, maxItems: 50 },
      folder: {
        type: "string",
        maxLength: 500,
        description: 'Folder path like "Work/ML". Subfolders included.',
      },
      unfiled: { type: "boolean", description: "Only bookmarks with no folder. Overrides folder." },
      minRating: { type: "integer", minimum: 0, maximum: 5 },
      maxRating: { type: "integer", minimum: 0, maximum: 5 },
      exactRating: { type: "integer", minimum: 0, maximum: 5 },
      unratedOnly: { type: "boolean" },
      brokenOnly: { type: "boolean" },
      neverOpened: { type: "boolean" },
      untagged: { type: "boolean" },
      sortBy: { type: "string", enum: SORT_ENUM },
      order: { type: "string", enum: ["asc", "desc"] },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: MAX_RESULT_LIMIT },
    },
    additionalProperties: false,
  },
  execute: executeSearchBookmarks,
};

export const bookmarksGetTool = {
  name: "bookmarks_get",
  toolset: "collection.read",
  capability: "bookmarks.get",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: READ_ANNOTATIONS,
  description:
    "Fetch full details (including urlStatus, urlStatusReason, lastOpenedAt, createdAt, updatedAt) " +
    "for 1 to 25 bookmark IDs. Returns { items, missingIds }.",
  inputSchema: {
    type: "object",
    properties: {
      ids: {
        type: "array",
        items: { type: "string", minLength: 1 },
        minItems: 1,
        maxItems: MAX_GET_IDS,
      },
    },
    required: ["ids"],
    additionalProperties: false,
  },
  execute: executeGetBookmarks,
};

export const bookmarksStatsTool = {
  name: "bookmarks_stats",
  toolset: "collection.read",
  capability: "bookmarks.stats",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: READ_ANNOTATIONS,
  description:
    "Return summary counts for all bookmarks or the currently displayed shelf: total, unfiled, " +
    "untagged, unrated, neverOpened, broken, folderCount, tagCount, and activeStoreType.",
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["all", "displayed"] },
    },
    additionalProperties: false,
  },
  execute: executeBookmarksStats,
};

export const foldersListTool = {
  name: "folders_list",
  toolset: "collection.read",
  capability: "folders.list",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: READ_ANNOTATIONS,
  description:
    'List implied folder paths separated by "/". count is direct bookmarks; total includes subfolders. ' +
    "Optionally filter descendants with parentPath. Also returns unfiled and bookmarksTotal.",
  inputSchema: {
    type: "object",
    properties: {
      parentPath: { type: "string" },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: MAX_RESULT_LIMIT },
    },
    additionalProperties: false,
  },
  execute: executeListFolders,
};

export const tagsListTool = {
  name: "tags_list",
  toolset: "collection.read",
  capability: "tags.list",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: READ_ANNOTATIONS,
  description:
    "List normalized tags with bookmark counts, sorted most-frequent first. Filter by scope or substring query.",
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["all", "displayed"] },
      query: { type: "string" },
      offset: { type: "integer", minimum: 0 },
      limit: { type: "integer", minimum: 1, maximum: MAX_RESULT_LIMIT },
    },
    additionalProperties: false,
  },
  execute: executeListTags,
};

export const appGetStateTool = {
  name: "app_get_state",
  toolset: "collection.read",
  capability: "app.getState",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: READ_ANNOTATIONS,
  description:
    "Inspect current UI state: active smart/saved view, manual filters, agent filter count, " +
    "selected bookmark IDs, layout viewMode, sidebar state, open surface, undo depth, and running jobs.",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  execute: executeGetAppState,
};

export const COLLECTION_READ_TOOLS = [
  bookmarksSearchTool,
  bookmarksGetTool,
  bookmarksStatsTool,
  foldersListTool,
  tagsListTool,
  appGetStateTool,
];
