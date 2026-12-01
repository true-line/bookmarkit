// Link-health, archive recovery, and page-metadata tools for `maintenance.health`.
// Never invokes fetch() directly: delegates to controller helpers routed through
// utils/urlStatus.js / utils/pageMetadata.js (FETCH_PAGE_META in background.js).

import { recoverable } from "../../utils/archiveRecovery.js";
import { IGNORED } from "../../utils/linkHealth.js";
import { isPublicHttpUrl } from "../../utils/url.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, errorResult, okResult } from "../schema.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);
const MAX_ARCHIVE_PREVIEW_ROWS = 50;

function resolveArchiveTargets(args, controller) {
  const all = controller.getBookmarks() ?? [];
  const scope = args?.scope || "allBroken";
  if (scope === "displayed") return recoverable(controller.getDisplayedBookmarks() ?? []);
  if (scope === "selected") {
    const selected = new Set(controller.getUiState()?.selectedIds ?? []);
    return recoverable(all.filter((b) => selected.has(b?.id)));
  }
  if (scope === "ids") {
    const wanted = new Set(args?.ids ?? []);
    return recoverable(all.filter((b) => wanted.has(b?.id)));
  }
  return recoverable(all);
}

const readSweepStatus = (controller) => controller.sweep?.status?.() ?? {};

function formatSweepSnapshot(action, raw, extra = {}) {
  return {
    action,
    ...extra,
    running: extra.running ?? Boolean(raw.running),
    checked: raw.checked ?? 0,
    total: raw.total ?? 0,
    checkedTotal: raw.checkedTotal ?? 0,
    lastSweepAt: raw.lastSweepAt ?? null,
  };
}

export function executeLinksSweepControl(args, controller) {
  const action = args?.action;
  const current = readSweepStatus(controller);
  const wasRunning = Boolean(current.running);

  if (action === "status") return okResult(formatSweepSnapshot("status", current));
  if (action === "start") {
    if (typeof controller.sweep?.start !== "function") {
      return errorResult(ERROR_CODES.EXECUTION_ERROR, "Link sweep controller is unavailable.");
    }
    if (!wasRunning) controller.sweep.start();
    const after = readSweepStatus(controller);
    return okResult(
      formatSweepSnapshot("start", after, {
        started: !wasRunning,
        alreadyRunning: wasRunning,
        running: !wasRunning || Boolean(after.running),
      })
    );
  }
  controller.sweep?.stop?.();
  return okResult(formatSweepSnapshot("stop", readSweepStatus(controller), { stopped: true }));
}

export async function executeLinksCheckSingle(args, controller) {
  const bookmark = (controller.getBookmarks() ?? []).find((b) => b?.id === args?.id);
  if (!bookmark) {
    return errorResult(ERROR_CODES.NOT_FOUND, `Bookmark "${args?.id}" not found.`);
  }
  if (bookmark.urlStatus === IGNORED && args?.force !== true) {
    return okResult({
      id: bookmark.id,
      url: bookmark.url,
      status: IGNORED,
      skipped: true,
      reason: IGNORED,
      updated: false,
    });
  }
  if (!isPublicHttpUrl(bookmark.url)) {
    return errorResult(
      ERROR_CODES.UNSAFE_HOST,
      "Only public http(s) URLs can be checked through the link-health boundary."
    );
  }
  const result = await controller.checkSingleUrl(bookmark.url, bookmark);
  return okResult({
    id: bookmark.id,
    url: bookmark.url,
    status: result?.status ?? "invalid",
    reason: result?.reason ?? null,
    skipped: false,
    updated: Boolean(result?.updated),
  });
}

export async function executeLinksFindArchive(args, controller) {
  if (args?.scope === "ids" && (!Array.isArray(args.ids) || args.ids.length === 0)) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, 'scope "ids" requires a non-empty ids array.');
  }
  const targets = resolveArchiveTargets(args, controller);
  if (targets.length === 0) {
    return okResult({
      status: "unchanged",
      matched: 0,
      asked: 0,
      found: 0,
      openedReview: false,
      rows: [],
      truncated: false,
    });
  }

  const res = (await controller.findArchiveSnapshots(targets)) ?? { rows: [], asked: [] };
  const rows = Array.isArray(res.rows) ? res.rows : [];
  const asked = Array.isArray(res.asked) ? res.asked : [];
  const openedReview = Boolean(args?.openReview && rows.length > 0);
  if (openedReview) {
    controller.stageChangeReview("Review archived links", rows);
  }

  const preview = rows.slice(0, MAX_ARCHIVE_PREVIEW_ROWS).map((row) => ({
    id: row.id,
    title: row.title,
    currentUrl: row.before?.url ?? "",
    archiveUrl: row.after?.url ?? "",
  }));

  return okResult({
    status: rows.length > 0 ? "staged" : "unchanged",
    matched: targets.length,
    asked: asked.length,
    found: rows.length,
    openedReview,
    rows: preview,
    truncated: rows.length > MAX_ARCHIVE_PREVIEW_ROWS,
    untrusted: true,
  });
}

function resolvePageMetaTargetUrl(args, controller) {
  if (args?.id) {
    const bookmark = (controller.getBookmarks() ?? []).find((b) => b?.id === args.id);
    if (!bookmark) {
      return { error: errorResult(ERROR_CODES.NOT_FOUND, `Bookmark "${args.id}" not found.`) };
    }
    return { targetUrl: bookmark.url ?? "" };
  }
  const url = typeof args?.url === "string" ? args.url.trim() : "";
  if (!url) {
    return {
      error: errorResult(ERROR_CODES.VALIDATION_ERROR, "Provide either a bookmark id or url."),
    };
  }
  return { targetUrl: url };
}

export async function executePageFetchMetadata(args, controller, ctx = {}) {
  if (ctx?.surface === SURFACES.WEBMCP && !args?.id) {
    return errorResult(
      ERROR_CODES.POLICY_DENIED,
      "WebMCP callers must fetch page metadata by saved bookmark id rather than an arbitrary URL."
    );
  }
  const resolved = resolvePageMetaTargetUrl(args, controller);
  if (resolved.error) return resolved.error;
  const { targetUrl } = resolved;
  if (!targetUrl) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, "Provide either a bookmark id or url.");
  }
  if (!isPublicHttpUrl(targetUrl)) {
    return errorResult(
      ERROR_CODES.UNSAFE_HOST,
      "Only public http(s) URLs can be fetched through the page-metadata boundary."
    );
  }

  const meta = await controller.fetchPageMetadata(targetUrl);
  return okResult({
    url: targetUrl,
    available: Boolean(meta),
    title: meta?.title ?? "",
    description: meta?.description ?? "",
    text: meta?.text ?? "",
    untrusted: true,
  });
}

export const linksSweepControlTool = {
  name: "links_sweep_control",
  toolset: "maintenance.health",
  capability: "links.sweep",
  risk: RISK_TIERS.NETWORK,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  }),
  description: "Inspect status, start, or stop the background dead-link sweep.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string", enum: ["status", "start", "stop"] },
    },
    required: ["action"],
    additionalProperties: false,
  },
  execute: executeLinksSweepControl,
};

export const linksCheckSingleTool = {
  name: "links_check_single",
  toolset: "maintenance.health",
  capability: "links.check",
  risk: RISK_TIERS.NETWORK,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: true,
  }),
  description:
    "Check a single bookmark URL through the SSRF-guarded link checker, skipping ignored items unless force is true.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", minLength: 1, maxLength: 200 },
      force: { type: "boolean" },
    },
    required: ["id"],
    additionalProperties: false,
  },
  execute: executeLinksCheckSingle,
};

export const linksFindArchiveTool = {
  name: "links_find_archive",
  toolset: "maintenance.health",
  capability: "links.archive",
  risk: RISK_TIERS.NETWORK,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  }),
  description:
    "Look up Wayback Machine snapshots for broken bookmarks and stage reviewable replacement URLs without overwriting directly.",
  inputSchema: {
    type: "object",
    properties: {
      scope: { type: "string", enum: ["ids", "selected", "displayed", "allBroken"] },
      ids: {
        type: "array",
        items: { type: "string", minLength: 1, maxLength: 200 },
        minItems: 1,
        maxItems: 500,
      },
      openReview: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: executeLinksFindArchive,
};

export const pageFetchMetadataTool = {
  name: "page_fetch_metadata",
  toolset: "maintenance.health",
  capability: "page.fetchMetadata",
  risk: RISK_TIERS.NETWORK,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: true,
  }),
  description:
    "Fetch untrusted page title, meta description, and text excerpt for a bookmark id or public http(s) URL via the worker boundary.",
  inputSchema: {
    type: "object",
    properties: {
      id: { type: "string", minLength: 1, maxLength: 200 },
      url: { type: "string", minLength: 1, maxLength: 2048 },
    },
    additionalProperties: false,
  },
  execute: executePageFetchMetadata,
};

export const MAINTENANCE_LINK_TOOLS = [
  linksSweepControlTool,
  linksCheckSingleTool,
  linksFindArchiveTool,
  pageFetchMetadataTool,
];
