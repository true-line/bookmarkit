// Pure presentation helpers for multi-step agent status & step traces (#399).
// Keeps label formatting and outcome classification decoupled from React so
// `AgentPlan` stays concise and easy to test.

export const KNOWN_TOOL_NAMES = new Set([
  "bookmarks_search",
  "bookmarks_get",
  "bookmarks_stats",
  "folders_list",
  "tags_list",
  "app_get_state",
  "view_set_agent_filter",
  "view_set_manual_filters",
  "view_clear_filters",
  "view_navigate",
  "view_set_layout",
  "selection_set",
  "bookmark_open_editor",
  "bookmark_open",
  "saved_views_list",
  "saved_views_apply",
  "saved_views_save",
  "saved_views_delete",
  "bookmarks_create",
  "bookmarks_update",
  "bookmarks_bulk_edit",
  "bookmarks_delete",
  "bookmarks_persist_order",
  "history_undo",
  "folders_move_bookmarks",
  "folders_rename",
  "folders_dissolve",
  "bookmarks_export",
  "bookmarks_import_stage",
  "duplicates_find",
  "digest_generate",
  "bookmarks_organize",
  "links_sweep_control",
  "links_check_single",
  "links_find_archive",
  "page_fetch_metadata",
  "settings_get",
  "settings_update",
  "settings_llm_update",
]);

const OUTCOME_BY_DATA_STATUS = {
  proposed: "proposed",
  skipped: "skipped",
  noop: "skipped",
};

/**
 * Normalize a canonical step event into a closed set of badge outcome keys.
 *
 * @param {object} step
 * @returns {"ok"|"proposed"|"skipped"|"denied"|"error"}
 */
export function classifyStepOutcome(step) {
  if (!step) return "ok";
  if (step.status === "denied") return "denied";
  const result = step.result;
  if (step.status === "error" || (result && result.ok === false)) return "error";
  const data = result ? result.data : null;
  if (!data) return "ok";
  if (data.staged === true) return "proposed";
  return OUTCOME_BY_DATA_STATUS[data.status] || "ok";
}

/**
 * Whether a completed/partial agent run object contains any visible content.
 *
 * @param {object|null} run
 * @returns {boolean}
 */
export function hasVisibleRunContent(run) {
  if (!run) return false;
  if (run.aborted || run.partial || run.stepLimitReached) return true;
  if (Array.isArray(run.steps) && run.steps.length > 0) return true;
  if (typeof run.progressText === "string" && run.progressText.trim()) return true;
  if (typeof run.text === "string" && run.text.trim()) return true;
  return Boolean(run.error && typeof run.error.message === "string" && run.error.message.trim());
}

/**
 * Convert an unknown snake_case tool identifier into readable plain text.
 *
 * @param {unknown} toolName
 * @returns {string}
 */
export function formatFallbackToolName(toolName) {
  const words = String(toolName ?? "")
    .trim()
    .replace(/_/gu, " ")
    .replace(/\s+/gu, " ");
  if (!words) return "";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * Resolve a localized human-readable label for a tool name.
 *
 * @param {unknown} toolName
 * @param {(key: string, values?: object) => string} t
 * @returns {string}
 */
export function resolveToolLabel(toolName, t) {
  const raw = String(toolName ?? "").trim();
  if (!raw) return "";
  if (typeof t === "function" && KNOWN_TOOL_NAMES.has(raw)) {
    return t(`agentPlan.tools.${raw}`);
  }
  return formatFallbackToolName(raw);
}

/**
 * Format the live `aria-live="polite"` status line for an in-flight agent run.
 *
 * @param {string} agentName
 * @param {{ steps?: object[] }|null} run
 * @param {(key: string, values?: object) => string} t
 * @returns {string}
 */
export function formatRunningStatus(agentName, run, t) {
  const steps = Array.isArray(run?.steps) ? run.steps : [];
  const lastStep = steps.length > 0 ? steps[steps.length - 1] : null;
  const label = lastStep ? resolveToolLabel(lastStep.toolName, t) : "";
  if (agentName && label) {
    return t("agentPlan.runningWithStep", { agent: agentName, step: label });
  }
  if (agentName) {
    return t("agentPlan.running", { agent: agentName });
  }
  return t("agentPlan.runningGeneric");
}

function summarizeTermList(list, maxTerms = 3) {
  const clean = (Array.isArray(list) ? list : [])
    .map((v) => String(v ?? "").trim())
    .filter(Boolean);
  if (clean.length === 0) return "";
  const head = clean.slice(0, maxTerms).join(", ");
  return clean.length > maxTerms ? `${head} +${clean.length - maxTerms}` : head;
}

function clampDetail(text, maxLen = 88) {
  if (!text) return "";
  const oneLine = String(text).replace(/\s+/gu, " ").trim();
  return oneLine.length > maxLen ? `${oneLine.slice(0, maxLen - 1)}…` : oneLine;
}

function formatSearchLikeDetail(args = {}) {
  if (typeof args.label === "string" && args.label.trim()) return `"${args.label.trim()}"`;
  if (typeof args.query === "string" && args.query.trim()) return `"${args.query.trim()}"`;
  const anyTerms = summarizeTermList(args.anyQueries);
  if (anyTerms) return `[${anyTerms}]`;
  if (Array.isArray(args.ids) && args.ids.length > 0) return `${args.ids.length} IDs`;
  const tags = summarizeTermList(args.includeAnyTags ?? args.includeTags);
  if (tags) return `#${tags}`;
  if (typeof args.folder === "string" && args.folder.trim()) return args.folder.trim();
  if (args.unfiled === true) return "unfiled";
  return "";
}

/**
 * Summarize a tool step's key inputs and match/applied counts as plain text.
 *
 * @param {object} step
 * @param {(key: string, values?: object) => string} t
 * @returns {string}
 */
export function formatStepDetail(step, t) {
  if (!step || typeof step !== "object") return "";
  const args = step.args && typeof step.args === "object" ? step.args : {};
  const data = step.result?.ok !== false ? step.result?.data : null;
  const tr = typeof t === "function" ? t : null;

  if (step.toolName === "bookmarks_search") {
    const target = formatSearchLikeDetail(args);
    const total = Number.isFinite(Number(data?.total)) ? Number(data.total) : null;
    const countText =
      total !== null ? (tr ? tr("agentPlan.matches", { count: total }) : `${total} matches`) : "";
    return clampDetail([target, countText].filter(Boolean).join(" · "));
  }
  if (step.toolName === "view_set_agent_filter") {
    const target = formatSearchLikeDetail(args);
    const shown = Number.isFinite(Number(data?.matchedCount)) ? Number(data.matchedCount) : null;
    const countText =
      shown !== null ? (tr ? tr("agentPlan.shown", { count: shown }) : `${shown} shown`) : "";
    return clampDetail([target, countText].filter(Boolean).join(" · "));
  }
  if (Array.isArray(args.ids) && args.ids.length > 0) {
    return clampDetail(`${args.ids.length} IDs`);
  }
  return clampDetail(formatSearchLikeDetail(args));
}

function formatCount(n, t) {
  const num = Number(n) || 0;
  return typeof t?.count === "function" ? t.count(num) : String(num);
}

/**
 * Format per-run and optional cumulative session token counts for AgentPlan.
 *
 * @param {object|null} usage
 * @param {object|null} sessionUsage
 * @param {(key: string, values?: object) => string} t
 * @returns {{ label: string, sessionLabel: string, tooltip: string }|null}
 */
export function formatTokenSummary(usage, sessionUsage, t) {
  const total = Number(usage?.totalTokens);
  if (!Number.isFinite(total) || total <= 0 || typeof t !== "function") return null;
  const input = Math.max(0, Number(usage?.inputTokens) || 0);
  const output = Math.max(0, Number(usage?.outputTokens) || 0);
  const sessionTotal = Number(sessionUsage?.totalTokens);
  const showSession = Number.isFinite(sessionTotal) && sessionTotal > total;

  return {
    label: t("agentPlan.tokens", { count: formatCount(total, t) }),
    sessionLabel: showSession
      ? t("agentPlan.tokensSession", { count: formatCount(sessionTotal, t) })
      : "",
    tooltip: showSession
      ? t("agentPlan.tokensBreakdownWithSession", {
          input: formatCount(input, t),
          output: formatCount(output, t),
          session: formatCount(sessionTotal, t),
        })
      : t("agentPlan.tokensBreakdown", {
          input: formatCount(input, t),
          output: formatCount(output, t),
        }),
  };
}
