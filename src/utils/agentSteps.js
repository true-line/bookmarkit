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
  if (run.aborted || run.partial) return true;
  if (Array.isArray(run.steps) && run.steps.length > 0) return true;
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
