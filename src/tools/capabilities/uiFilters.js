// Filter & projection tools (`ui.navigation` toolset).
// Keeps agent filter projection (`lastAction`) and manual filters
// (`manualFilters`) strictly independent per DESIGN.md.

import { applyAgentPlan } from "../../utils/bookmarkFilters.js";
import { UNFILED, normalizeFolderPath } from "../../utils/folderTree.js";
import { EMPTY_FILTERS } from "../../utils/manualFilters.js";
import { COMMON_FILTER_PROPERTIES } from "./filterSchema.js";
import {
  ERROR_CODES,
  MAX_RESULT_LIMIT,
  RISK_TIERS,
  SURFACES,
  errorResult,
  okResult,
} from "../schema.js";

const UI_ANNOTATIONS = Object.freeze({
  readOnlyHint: false,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
});

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);
const AGENT_SORT_ENUM = [
  "title",
  "url",
  "rating",
  "folder",
  "folderId",
  "createdAt",
  "updatedAt",
  "lastOpenedAt",
];
const MANUAL_SORT_ENUM = [
  "",
  "title",
  "url",
  "rating",
  "folderId",
  "createdAt",
  "lastOpenedAt",
  "updatedAt",
];

function addRatingStep(steps, args) {
  if (args.unratedOnly === true) {
    steps.push({ action: "filterByRating", parameters: { exact: 0 }, priority: 5 });
    return;
  }
  const parameters = {};
  if (args.minRating !== undefined) parameters.minRating = args.minRating;
  if (args.maxRating !== undefined) parameters.maxRating = args.maxRating;
  if (args.exactRating !== undefined) parameters.exact = args.exactRating;
  if (Object.keys(parameters).length > 0) {
    steps.push({ action: "filterByRating", parameters, priority: 5 });
  }
}

function addScopeAndStateSteps(steps, args) {
  const folder = typeof args.folder === "string" ? normalizeFolderPath(args.folder) : "";
  if (args.unfiled === true) {
    steps.push({ action: "findInFolder", parameters: { unfiled: true }, priority: 4 });
  } else if (folder) {
    steps.push({
      action: "findInFolder",
      parameters: { folder },
      priority: 4,
    });
  }
  if (args.brokenOnly === true)
    steps.push({ action: "findBrokenLinks", parameters: {}, priority: 6 });
  if (args.neverOpened === true)
    steps.push({ action: "findNeverOpened", parameters: {}, priority: 7 });
  if (args.untagged === true) steps.push({ action: "findUntagged", parameters: {}, priority: 8 });
}

function addSortAndLimitSteps(steps, args) {
  if (args.sortBy) {
    const sortBy = args.sortBy === "folderId" ? "folder" : args.sortBy;
    steps.push({
      action: "sortBookmarks",
      parameters: { sortBy, order: args.order || "asc" },
      priority: 9,
    });
  }
  if (args.limit !== undefined) {
    steps.push({
      action: "limitResults",
      parameters: {
        count: args.limit,
        direction: args.limitDirection || "first",
        scope: "current",
      },
      priority: 10,
    });
  }
}

function cleanStringList(raw, maxItems = Infinity) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const entry of raw) {
    if (out.length >= maxItems) break;
    const clean = typeof entry === "string" ? entry.trim() : "";
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function buildAgentPlanSteps(args) {
  const steps = [];
  if (typeof args.query === "string" && args.query.trim()) {
    steps.push({
      action: "searchBookmarks",
      parameters: { searchTerm: args.query.trim() },
      priority: 1,
    });
  }
  const anyTerms = cleanStringList(args.anyQueries, 25);
  if (anyTerms.length > 0) {
    steps.push({ action: "searchAnyBookmarks", parameters: { terms: anyTerms }, priority: 1 });
  }
  const matchIds = cleanStringList(args.ids, 200);
  if (matchIds.length > 0) {
    const label = typeof args.label === "string" ? args.label.trim() : "";
    steps.push({
      action: "matchIds",
      parameters: { ids: matchIds, ...(label ? { label } : {}) },
      priority: 1,
    });
  }
  const excludeTerms = cleanStringList(args.excludeQueries, 25);
  if (excludeTerms.length > 0) {
    steps.push({ action: "excludeBookmarks", parameters: { terms: excludeTerms }, priority: 2 });
  }
  if (args.fieldMatch) {
    const action = args.fieldMatch.op === "startsWith" ? "findStartsWith" : "findIncludes";
    steps.push({
      action,
      parameters: { field: args.fieldMatch.field, value: args.fieldMatch.value },
      priority: 2,
    });
  }
  if (Array.isArray(args.includeTags) || Array.isArray(args.excludeTags)) {
    steps.push({
      action: "findWithTags",
      parameters: { includeTags: args.includeTags || [], excludeTags: args.excludeTags || [] },
      priority: 3,
    });
  }
  const anyTags = cleanStringList(args.includeAnyTags, 50);
  if (anyTags.length > 0) {
    steps.push({ action: "findWithAnyTags", parameters: { tags: anyTags }, priority: 3 });
  }
  addScopeAndStateSteps(steps, args);
  addRatingStep(steps, args);
  addSortAndLimitSteps(steps, args);
  return steps;
}

export function executeSetAgentFilter(args, controller) {
  const steps = buildAgentPlanSteps(args ?? {});
  if (steps.length === 0) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "Provide at least one filter, sort, or limit criterion."
    );
  }
  const merge = args?.merge === true;
  const plan = controller.setAgentPlan(steps, { merge });
  const allBookmarks = controller.getBookmarks?.();
  const matchedCount = Array.isArray(allBookmarks)
    ? applyAgentPlan(plan, allBookmarks).length
    : undefined;
  return okResult({
    appliedSteps: steps.length,
    merge,
    activePlanSteps: Array.isArray(plan) ? plan.length : 1,
    ...(matchedCount !== undefined ? { matchedCount } : {}),
  });
}

const DIRECT_MANUAL_KEYS = ["text", "brokenOnly", "neverOpened", "untagged", "sortBy", "order"];

function patchRatingFields(next, input) {
  if (input.unratedOnly === true) {
    next.unratedOnly = true;
    next.minRating = 0;
    return;
  }
  if (input.minRating !== undefined) {
    next.minRating = input.minRating;
    next.unratedOnly = false;
    return;
  }
  if (input.unratedOnly === false) next.unratedOnly = false;
}

function patchManualFilterFields(next, input) {
  for (const key of DIRECT_MANUAL_KEYS) {
    if (input[key] !== undefined) next[key] = input[key];
  }
  if (input.includeTags !== undefined) next.includeTags = [...input.includeTags];
  if (input.excludeTags !== undefined) next.excludeTags = [...input.excludeTags];
  if (input.unfiled === true) {
    next.folder = UNFILED;
  } else if (input.folder !== undefined) {
    next.folder = normalizeFolderPath(input.folder);
  } else if (input.unfiled === false && next.folder === UNFILED) {
    next.folder = "";
  }
  patchRatingFields(next, input);
  return next;
}

export function executeSetManualFilters(args, controller) {
  const input = args ?? {};
  const mode = input.mode === "replace" ? "replace" : "merge";
  const base =
    mode === "replace"
      ? { ...EMPTY_FILTERS }
      : { ...(controller.getUiState()?.manualFilters ?? EMPTY_FILTERS) };
  const next = patchManualFilterFields(base, input);
  controller.setManualFilters(next);
  return okResult({ mode, filters: next });
}

export function executeClearFilters(args, controller) {
  const target = args?.target;
  controller.clearFilters(target);
  return okResult({ cleared: target });
}

export const viewSetAgentFilterTool = {
  name: "view_set_agent_filter",
  toolset: "ui.navigation",
  capability: "view.setAgentFilter",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description:
    "Update the visible bookmark shelf via the agent filter projection (`lastAction`) without changing " +
    "manual filters. Supports anyQueries (multi-term OR matching), excludeQueries, includeAnyTags, or explicit " +
    "ids + optional label to display a curated set of bookmarks on screen. Set merge: true to refine or false (default) to replace.",
  inputSchema: {
    type: "object",
    properties: {
      ...COMMON_FILTER_PROPERTIES,
      label: {
        type: "string",
        maxLength: 120,
        description: "Short display label describing the curated IDs filter when ids is provided.",
      },
      sortBy: { type: "string", enum: AGENT_SORT_ENUM },
      limit: { type: "integer", minimum: 1, maximum: MAX_RESULT_LIMIT },
      limitDirection: { type: "string", enum: ["first", "last"] },
      merge: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: executeSetAgentFilter,
};

export const viewSetManualFiltersTool = {
  name: "view_set_manual_filters",
  toolset: "ui.navigation",
  capability: "view.setManualFilters",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description:
    "Set or merge manual UI filter bar state (text, tags, rating/unratedOnly, brokenOnly, neverOpened, " +
    "untagged, folder/unfiled, sortBy, order). Independent of agent filter projection.",
  inputSchema: {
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
      unfiled: { type: "boolean" },
      sortBy: { type: "string", enum: MANUAL_SORT_ENUM },
      order: { type: "string", enum: ["asc", "desc"] },
      mode: { type: "string", enum: ["merge", "replace"] },
    },
    additionalProperties: false,
  },
  execute: executeSetManualFilters,
};

export const viewClearFiltersTool = {
  name: "view_clear_filters",
  toolset: "ui.navigation",
  capability: "view.clearFilters",
  risk: RISK_TIERS.UI,
  surfaces: SURFACES_ALL,
  annotations: UI_ANNOTATIONS,
  description: "Clear manual filters, the agent filter plan, or both independently.",
  inputSchema: {
    type: "object",
    properties: {
      target: { type: "string", enum: ["manual", "agent", "both"] },
    },
    required: ["target"],
    additionalProperties: false,
  },
  execute: executeClearFilters,
};

export const UI_FILTER_TOOLS = [
  viewSetAgentFilterTool,
  viewSetManualFiltersTool,
  viewClearFiltersTool,
];
