// Pure helper functions for Options Agent & WebMCP configuration UIs (#400).
// Depends strictly on `src/tools/*` pure metadata and policy helpers.

import {
  MAX_AGENT_STEPS,
  MAX_CUSTOM_INSTRUCTIONS_LENGTH,
  MIN_AGENT_STEPS,
} from "../tools/agentProfiles.js";
import { BUILTIN_TOOL_DEFINITIONS, TOOLSET_METADATA, isRiskPermitted } from "../tools/registry.js";
import { RISK_TIERS } from "../tools/schema.js";

export const ELEVATED_WEBMCP_TOOLSETS = new Set([
  "views.manage",
  "bookmarks.write",
  "folders.manage",
  "maintenance.health",
  "settings.manage",
  "import_export",
]);

export const MAX_UI_CUSTOM_INSTRUCTIONS = Math.min(1500, MAX_CUSTOM_INSTRUCTIONS_LENGTH);

const RISK_ORDER = [
  RISK_TIERS.READ,
  RISK_TIERS.UI,
  RISK_TIERS.PROPOSE,
  RISK_TIERS.WRITE,
  RISK_TIERS.DESTRUCTIVE,
  RISK_TIERS.NETWORK,
];

/**
 * Return distinct risk tiers present in a canonical toolset in display order.
 *
 * @param {string} toolsetId
 * @returns {string[]}
 */
export function getToolsetRisks(toolsetId) {
  const present = new Set();
  for (const def of BUILTIN_TOOL_DEFINITIONS) {
    if (def.toolset === toolsetId && def.risk) present.add(def.risk);
  }
  return RISK_ORDER.filter((risk) => present.has(risk));
}

/**
 * Return tool definitions belonging to `toolsetIds`, optionally filtered by
 * surface and permitted write policy.
 *
 * @param {string[]} toolsetIds
 * @param {{ surface?: string, writePolicy?: string }} [options]
 * @returns {object[]}
 */
export function getToolsForToolsets(toolsetIds, { surface, writePolicy } = {}) {
  const allowedSets = new Set(Array.isArray(toolsetIds) ? toolsetIds : []);
  return BUILTIN_TOOL_DEFINITIONS.filter((def) => {
    if (!allowedSets.has(def.toolset)) return false;
    if (surface && !def.surfaces.includes(surface)) return false;
    if (writePolicy && !isRiskPermitted(def, writePolicy)) return false;
    return true;
  });
}

/**
 * Whether any chosen WebMCP toolset goes beyond pure read/UI inspection.
 *
 * @param {string[]} toolsetIds
 * @returns {boolean}
 */
export function hasElevatedWebMcpToolsets(toolsetIds) {
  return Array.isArray(toolsetIds) && toolsetIds.some((id) => ELEVATED_WEBMCP_TOOLSETS.has(id));
}

/**
 * Build a unique safe profile ID from a display name.
 *
 * @param {string} name
 * @param {string[]} [existingIds]
 * @returns {string}
 */
export function slugifyAgentId(name, existingIds = []) {
  const taken = new Set(Array.isArray(existingIds) ? existingIds : []);
  const raw = String(name ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 40);
  const base = raw && /^[a-z0-9]/u.test(raw) ? raw : raw ? `agent-${raw}` : "custom-agent";
  if (!taken.has(base)) return base;
  let index = 2;
  while (taken.has(`${base}-${index}`)) {
    index += 1;
  }
  return `${base}-${index}`.slice(0, 48);
}

/**
 * Clamp agent max-step counts cleanly inside profile schema limits.
 *
 * @param {number|string} val
 * @returns {number}
 */
export function clampAgentSteps(val) {
  const parsed = Number(val);
  if (!Number.isFinite(parsed)) return MIN_AGENT_STEPS;
  return Math.min(MAX_AGENT_STEPS, Math.max(MIN_AGENT_STEPS, Math.floor(parsed)));
}

/**
 * Convert a dotted canonical toolset ID (e.g. `collection.read`) into a
 * flat i18n key segment (`collection_read`) safe for `lookup()`.
 *
 * @param {string} id
 * @returns {string}
 */
export function toolsetKey(id) {
  return String(id ?? "").replace(/\./gu, "_");
}

export { TOOLSET_METADATA };
