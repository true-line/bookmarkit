// Import/export capability tools (`import_export`):
// bounded serialization export and confirmation-gated import staging.

import { filterDuplicateImports } from "../../utils/duplicates.js";
import { readImportedBookmarks } from "../../utils/importedBookmarks.js";
import { generateMarkdownLinks, parseMarkdownLinks } from "../../utils/markdownBookmarks.js";
import { generateNetscapeHtml, parseNetscapeHtml } from "../../utils/netscapeBookmarks.js";
import { isSafeHttpUrl } from "../../utils/url.js";
import {
  ERROR_CODES,
  RISK_TIERS,
  SURFACES,
  WRITE_POLICIES,
  errorResult,
  okResult,
} from "../schema.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);
const DEFAULT_MAX_EXPORT_CHARS = 20000;
const MAX_EXPORT_CHARS = 200000;
const MIN_EXPORT_CHARS = 100;

function resolveExportList(scope, controller) {
  const all = controller.getBookmarks() ?? [];
  if (scope === "displayed") return controller.getDisplayedBookmarks() ?? [];
  if (scope === "selected") {
    const selected = new Set(controller.getUiState()?.selectedIds ?? []);
    return all.filter((b) => selected.has(b?.id));
  }
  return all;
}

function serializeBookmarks(format, list) {
  if (format === "netscape_html") {
    return {
      filename: "bookmarks.html",
      mimeType: "text/html;charset=utf-8",
      content: generateNetscapeHtml(list),
    };
  }
  if (format === "markdown") {
    return {
      filename: "bookmarks.md",
      mimeType: "text/markdown;charset=utf-8",
      content: generateMarkdownLinks(list),
    };
  }
  return {
    filename: "bookmarks.json",
    mimeType: "application/json;charset=utf-8",
    content: JSON.stringify(list, null, 2),
  };
}

function clampMaxChars(raw) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_MAX_EXPORT_CHARS;
  return Math.max(MIN_EXPORT_CHARS, Math.min(Math.floor(n), MAX_EXPORT_CHARS));
}

function parseImportPayload(format, data) {
  if (format === "json") {
    let parsed;
    try {
      parsed = JSON.parse(data);
    } catch {
      return { error: "Invalid JSON import payload." };
    }
    if (!Array.isArray(parsed)) {
      return { error: "JSON import payload must be an array of bookmarks." };
    }
    const { bookmarks, rejectedCount } = readImportedBookmarks(parsed);
    return {
      type: "json",
      stageData: bookmarks,
      entries: bookmarks,
      totalParsed: parsed.length,
      invalidCount: rejectedCount,
    };
  }

  if (format === "netscape_html") {
    const raw = parseNetscapeHtml(data);
    const entries = raw.filter((b) => isSafeHttpUrl(b.url));
    return {
      type: "html",
      stageData: data,
      entries,
      totalParsed: raw.length,
      invalidCount: raw.length - entries.length,
    };
  }

  const raw = parseMarkdownLinks(data);
  const { bookmarks, rejectedCount } = readImportedBookmarks(raw);
  return {
    type: "markdown",
    stageData: bookmarks,
    entries: bookmarks,
    totalParsed: raw.length,
    invalidCount: rejectedCount,
  };
}

export function executeBookmarksExport(args, controller, ctx = {}) {
  const format = args?.format || "json";
  const scope = args?.scope || "all";
  if (args?.download === true && ctx?.writePolicy === WRITE_POLICIES.READ_ONLY) {
    return errorResult(
      ERROR_CODES.POLICY_DENIED,
      "File downloads from bookmarks_export are disabled under read_only policy."
    );
  }
  const list = resolveExportList(scope, controller);
  const { filename, mimeType, content: full } = serializeBookmarks(format, list);
  const limit = clampMaxChars(args?.maxChars);
  const downloaded =
    args?.download === true
      ? Boolean(controller.downloadExport?.({ filename, mimeType, content: full }))
      : false;

  return okResult({
    format,
    scope,
    count: list.length,
    totalChars: full.length,
    truncated: full.length > limit,
    content: full.slice(0, limit),
    downloaded,
  });
}

export function executeBookmarksImportStage(args, controller) {
  const format = args?.format || "json";
  const parsed = parseImportPayload(format, args?.data ?? "");
  if (parsed.error) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, parsed.error);
  }
  if (parsed.entries.length === 0) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "No valid http(s) bookmarks were found in the import payload."
    );
  }

  const replaceAll = args?.mode === "replace_all";
  const skipExisting = args?.skipExisting !== false;
  const existing = replaceAll ? [] : (controller.getBookmarks() ?? []);
  const { bookmarks: kept, skippedCount } = skipExisting
    ? filterDuplicateImports(parsed.entries, existing)
    : { bookmarks: parsed.entries, skippedCount: 0 };

  controller.stageImport({
    type: parsed.type,
    data: parsed.stageData,
    entries: parsed.entries,
    count: parsed.entries.length,
    fileName: `agent-import.${parsed.type === "html" ? "html" : parsed.type === "markdown" ? "md" : "json"}`,
    replaceAll,
    skipExisting,
  });

  return okResult({
    status: "staged",
    format,
    mode: replaceAll ? "replace_all" : "append",
    skipExisting,
    totalParsed: parsed.totalParsed,
    wouldImport: kept.length,
    wouldSkip: skippedCount,
    invalidCount: parsed.invalidCount,
  });
}

export const bookmarksExportTool = {
  name: "bookmarks_export",
  toolset: "import_export",
  capability: "bookmarks.export",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Export all, displayed, or selected bookmarks as bounded JSON, Netscape HTML, or Markdown.",
  inputSchema: {
    type: "object",
    properties: {
      format: { type: "string", enum: ["json", "netscape_html", "markdown"] },
      scope: { type: "string", enum: ["all", "displayed", "selected"] },
      download: { type: "boolean" },
      maxChars: { type: "integer", minimum: MIN_EXPORT_CHARS, maximum: MAX_EXPORT_CHARS },
    },
    required: ["format"],
    additionalProperties: false,
  },
  execute: executeBookmarksExport,
};

export const bookmarksImportStageTool = {
  name: "bookmarks_import_stage",
  toolset: "import_export",
  capability: "bookmarks.importStage",
  risk: RISK_TIERS.PROPOSE,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Parse and validate JSON, Netscape HTML, or Markdown bookmarks and open the import confirmation dialog without writing directly.",
  inputSchema: {
    type: "object",
    properties: {
      format: { type: "string", enum: ["json", "netscape_html", "markdown"] },
      data: { type: "string", minLength: 1, maxLength: 2000000 },
      mode: { type: "string", enum: ["append", "replace_all"] },
      skipExisting: { type: "boolean" },
    },
    required: ["format", "data"],
    additionalProperties: false,
  },
  execute: executeBookmarksImportStage,
};

export const IMPORT_EXPORT_TOOLS = [bookmarksExportTool, bookmarksImportStageTool];
