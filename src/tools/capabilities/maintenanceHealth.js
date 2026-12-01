// Maintenance capability tools (`maintenance.health`): duplicate detection,
// link-health checks & archive lookups, page metadata, weekly digest, and AI organization.
// Proposal tools stage review rows rather than mutating bookmarks directly.

import { digestSets, fallbackThemes, hasDigest, withRemainder } from "../../utils/digest.js";
import { findDuplicatePairs, getDuplicateKey } from "../../utils/duplicates.js";
import { ORGANIZE_FIELDS } from "../../utils/organizePlan.js";
import {
  ERROR_CODES,
  RISK_TIERS,
  SURFACES,
  WRITE_POLICIES,
  clampLimit,
  errorResult,
  okResult,
} from "../schema.js";
import {
  MAINTENANCE_LINK_TOOLS,
  executeLinksCheckSingle,
  executeLinksFindArchive,
  executeLinksSweepControl,
  executePageFetchMetadata,
  linksCheckSingleTool,
  linksFindArchiveTool,
  linksSweepControlTool,
  pageFetchMetadataTool,
} from "./maintenanceLinks.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);
const ORGANIZE_FIELD_SET = new Set(ORGANIZE_FIELDS);
const MAX_ORGANIZE_PREVIEW = 50;

function buildRuleDuplicateRows(list) {
  return findDuplicatePairs(list).map(({ keep, drop }) => ({
    id: drop.id,
    keep,
    drop,
    source: "rule",
    headline: getDuplicateKey(drop).startsWith("title:") ? "sameTitle" : "exactUrl",
  }));
}

export async function executeDuplicatesFind(args, controller) {
  const list =
    args?.scope === "displayed"
      ? (controller.getDisplayedBookmarks() ?? [])
      : (controller.getBookmarks() ?? []);

  const ruleRows = buildRuleDuplicateRows(list);
  const droppedIds = new Set(ruleRows.map((row) => row.id));
  let aiRows = [];

  if (
    args?.includeSemantic === true &&
    typeof controller.proposeSemanticDuplicates === "function"
  ) {
    const remaining = list.filter((b) => !droppedIds.has(b?.id));
    const semantic = (await controller.proposeSemanticDuplicates(remaining)) ?? { pairs: [] };
    aiRows = (semantic.pairs ?? []).map(({ keep, drop, reason }) => ({
      id: drop.id,
      keep,
      drop,
      source: "ai",
      headline: reason ?? "",
    }));
  }

  const allRows = [...ruleRows, ...aiRows];
  const openedReview = Boolean(args?.openReview && allRows.length > 0);
  if (openedReview) {
    controller.stageDuplicateReview(allRows);
  }

  const limit = clampLimit(args?.limit, 50, 100);
  const pairs = allRows.slice(0, limit).map((row) => ({
    keepId: row.keep?.id ?? null,
    keepTitle: row.keep?.title ?? "",
    dropId: row.drop?.id ?? row.id,
    dropTitle: row.drop?.title ?? "",
    url: row.drop?.url ?? row.keep?.url ?? "",
    source: row.source,
    reason: row.headline,
  }));

  return okResult({
    totalPairs: allRows.length,
    rulePairsCount: ruleRows.length,
    semanticPairsCount: aiRows.length,
    openedReview,
    pairs,
    truncated: allRows.length > pairs.length,
    untrusted: true,
  });
}

function formatThemeSummary(theme) {
  const rawIds = Array.isArray(theme?.ids)
    ? theme.ids
    : (theme?.items ?? []).map((b) => b?.id).filter(Boolean);
  return {
    theme: theme?.title ?? theme?.theme ?? "",
    summary: theme?.summary ?? "",
    count: rawIds.length,
    ids: rawIds.slice(0, 20),
  };
}

function buildDeterministicDigest(bookmarks) {
  const sets = digestSets(bookmarks);
  if (!hasDigest(sets)) return null;
  const themes =
    sets.added.length === 0 ? [] : withRemainder(fallbackThemes(sets.added), sets.added);
  return { ...sets, themes };
}

function extractDigestCounts(built) {
  const totals = built.totals ?? {};
  return {
    added: totals.added ?? built.added?.length ?? 0,
    neverOpened: totals.neverOpened ?? built.neverOpened?.length ?? 0,
    untagged: totals.untagged ?? built.untagged?.length ?? 0,
  };
}

function checkDigestAiPreconditions(args, controller, ctx) {
  if (ctx?.writePolicy === WRITE_POLICIES.READ_ONLY) {
    return errorResult(
      ERROR_CODES.POLICY_DENIED,
      "AI digest themes require a policy beyond read_only."
    );
  }
  if (controller.getSettings?.()?.llm?.locked) {
    return errorResult(
      ERROR_CODES.KEY_LOCKED,
      "Unlock your encrypted API key before generating AI digest themes."
    );
  }
  if (typeof controller.isLlmReady === "function" && !controller.isLlmReady()) {
    return errorResult(
      ERROR_CODES.PROVIDER_NOT_READY,
      "Configure an AI provider in Options before generating AI digest themes."
    );
  }
  return null;
}

export async function executeDigestGenerate(args, controller, ctx = {}) {
  if (args?.openView === true && ctx?.writePolicy === WRITE_POLICIES.READ_ONLY) {
    return errorResult(
      ERROR_CODES.POLICY_DENIED,
      "Opening the weekly digest modal requires write/UI permission beyond read_only policy."
    );
  }

  const includeAiThemes = args?.includeAiThemes === true;
  if (includeAiThemes) {
    const aiError = checkDigestAiPreconditions(args, controller, ctx);
    if (aiError) return aiError;
  }

  const bookmarks = controller.getBookmarks() ?? [];
  const built = includeAiThemes
    ? await controller.buildDigest(bookmarks)
    : buildDeterministicDigest(bookmarks);

  if (!built) {
    return okResult({
      hasDigest: false,
      counts: { added: 0, neverOpened: 0, untagged: 0 },
      themes: [],
      opened: false,
      untrusted: true,
    });
  }

  const opened = Boolean(args?.openView);
  if (opened) controller.openDigestView(built);

  return okResult({
    hasDigest: true,
    counts: extractDigestCounts(built),
    themes: (built.themes ?? []).map(formatThemeSummary),
    opened,
    untrusted: true,
  });
}

function resolveOrganizeTargets(args, controller) {
  const all = controller.getBookmarks() ?? [];
  if (args.scope === "displayed") return controller.getDisplayedBookmarks() ?? [];
  if (args.scope === "selected") {
    const selected = new Set(controller.getUiState()?.selectedIds ?? []);
    return all.filter((b) => selected.has(b?.id));
  }
  if (args.scope === "untagged") {
    return all.filter((b) => !Array.isArray(b?.tags) || b.tags.length === 0);
  }
  const wanted = new Set(args.ids ?? []);
  return all.filter((b) => wanted.has(b?.id));
}

function pickAllowedOrganizeRows(rawRows = [], allowedFields) {
  const allowed = new Set(allowedFields);
  const safeRows = [];
  for (const row of rawRows) {
    const fields = (row?.fields ?? []).filter((f) => ORGANIZE_FIELD_SET.has(f) && allowed.has(f));
    if (fields.length === 0) continue;
    const before = {};
    const after = {};
    for (const field of fields) {
      before[field] = row.before?.[field];
      after[field] = row.after?.[field];
    }
    safeRows.push({
      id: row.id,
      title: row.title ?? "",
      fields,
      before,
      after,
    });
  }
  return safeRows;
}

function validateOrganizePreconditions(args, controller) {
  if (args?.scope === "ids" && (!Array.isArray(args.ids) || args.ids.length === 0)) {
    return {
      error: errorResult(
        ERROR_CODES.VALIDATION_ERROR,
        'scope "ids" requires a non-empty ids array.'
      ),
    };
  }
  const targets = resolveOrganizeTargets(args, controller);
  if (targets.length === 0) {
    return {
      error: errorResult(ERROR_CODES.NOT_FOUND, "No bookmarks matched the organize scope."),
    };
  }
  if (controller.getSettings?.()?.llm?.locked) {
    return {
      error: errorResult(
        ERROR_CODES.KEY_LOCKED,
        "Unlock your encrypted API key before running AI organization."
      ),
    };
  }
  if (typeof controller.isLlmReady === "function" && !controller.isLlmReady()) {
    return {
      error: errorResult(
        ERROR_CODES.PROVIDER_NOT_READY,
        "Configure an AI provider in Options before running bookmark organization."
      ),
    };
  }
  return { targets };
}

export async function executeBookmarksOrganize(args, controller) {
  const check = validateOrganizePreconditions(args, controller);
  if (check.error) return check.error;
  const { targets } = check;

  const requested = Array.isArray(args?.fields) ? args.fields : ORGANIZE_FIELDS;
  const fields = requested.filter((f) => ORGANIZE_FIELD_SET.has(f));
  const rawRows = (await controller.organizeBookmarks(targets, fields)) ?? [];
  const rows = pickAllowedOrganizeRows(rawRows, fields);

  const openedReview = args?.openReview !== false && rows.length > 0;
  if (openedReview) {
    controller.stageChangeReview("Review suggested organization", rows);
  }

  return okResult({
    status: rows.length > 0 ? "proposed" : "unchanged",
    matched: targets.length,
    proposedCount: rows.length,
    openedReview,
    rows: rows.slice(0, MAX_ORGANIZE_PREVIEW).map((r) => ({
      id: r.id,
      title: r.title,
      fields: r.fields,
    })),
    truncated: rows.length > MAX_ORGANIZE_PREVIEW,
    untrusted: true,
  });
}

export const duplicatesFindTool = {
  name: "duplicates_find",
  toolset: "maintenance.health",
  capability: "duplicates.find",
  risk: RISK_TIERS.PROPOSE,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Detect rule-based (and optional semantic) duplicate bookmarks and optionally open the review modal without deleting anything.",
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["all", "displayed"] },
      includeSemantic: { type: "boolean" },
      openReview: { type: "boolean" },
      limit: { type: "integer", minimum: 1, maximum: 100 },
    },
    additionalProperties: false,
  },
  execute: executeDuplicatesFind,
};

export const digestGenerateTool = {
  name: "digest_generate",
  toolset: "maintenance.health",
  capability: "digest.generate",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Build the weekly digest summary (added, never-opened, untagged, and grouped themes) with optional view opening.",
  inputSchema: {
    type: "object",
    properties: {
      includeAiThemes: { type: "boolean" },
      openView: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: executeDigestGenerate,
};

export const bookmarksOrganizeTool = {
  name: "bookmarks_organize",
  toolset: "maintenance.health",
  capability: "bookmarks.organize",
  risk: RISK_TIERS.PROPOSE,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  }),
  description:
    "Ask the configured AI provider for tag, folderId, or description proposals and stage them in the change-review modal.",
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["displayed", "selected", "untagged", "ids"] },
      ids: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 200 },
        minItems: 1,
        maxItems: 500,
      },
      fields: {
        type: "array",
        items: { type: "string", enum: ORGANIZE_FIELDS },
        minItems: 1,
        maxItems: 3,
      },
      openReview: { type: "boolean" },
    },
    required: ["scope"],
    additionalProperties: false,
  },
  execute: executeBookmarksOrganize,
};

export {
  executeLinksCheckSingle,
  executeLinksFindArchive,
  executeLinksSweepControl,
  executePageFetchMetadata,
  linksCheckSingleTool,
  linksFindArchiveTool,
  linksSweepControlTool,
  pageFetchMetadataTool,
};

export const MAINTENANCE_HEALTH_TOOLS = [
  duplicatesFindTool,
  ...MAINTENANCE_LINK_TOOLS,
  digestGenerateTool,
  bookmarksOrganizeTool,
];
