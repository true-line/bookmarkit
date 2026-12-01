// Canonical Tool Registry & Policy Gate.
// Single source of truth consumed by both the WebMCP adapter and the built-in
// agent runner. Enforces surface visibility, write policies, schema validation,
// and hard security denylists against secret/permission capabilities.

import { BOOKMARKS_WRITE_TOOLS } from "./capabilities/bookmarksWrite.js";
import { COLLECTION_READ_TOOLS } from "./capabilities/collectionRead.js";
import { FOLDERS_MANAGE_TOOLS } from "./capabilities/foldersManage.js";
import { IMPORT_EXPORT_TOOLS } from "./capabilities/importExport.js";
import { MAINTENANCE_HEALTH_TOOLS } from "./capabilities/maintenanceHealth.js";
import { SETTINGS_MANAGE_TOOLS } from "./capabilities/settingsManage.js";
import { UI_NAVIGATION_TOOLS } from "./capabilities/uiNavigation.js";
import { VIEWS_MANAGE_TOOLS } from "./capabilities/viewsManage.js";
import {
  ERROR_CODES,
  RISK_TIERS,
  SURFACES,
  WRITE_POLICIES,
  errorResult,
  validateAgainstSchema,
} from "./schema.js";

export const TOOLSET_METADATA = Object.freeze([
  {
    id: "collection.read",
    label: "Collection Read",
    description: "Search bookmarks, inspect details/stats, list folders and tags, read UI state.",
    defaultEnabled: { builtin: true, webmcp: true },
  },
  {
    id: "ui.navigation",
    label: "UI & Navigation",
    description:
      "Adjust filters, navigate views/dialogs, change layout, manage selection, open bookmarks.",
    defaultEnabled: { builtin: true, webmcp: false },
  },
  {
    id: "views.manage",
    label: "Saved Views",
    description: "List, apply, save, and delete named views.",
    defaultEnabled: { builtin: true, webmcp: false },
  },
  {
    id: "bookmarks.write",
    label: "Bookmarks Write",
    description:
      "Propose or apply bookmark creates, updates, bulk edits, order persistence, deletion, and undo.",
    defaultEnabled: { builtin: true, webmcp: false },
  },
  {
    id: "folders.manage",
    label: "Folders Manage",
    description: "Move bookmarks between folders, rename folder subtrees, or dissolve folders.",
    defaultEnabled: { builtin: true, webmcp: false },
  },
  {
    id: "import_export",
    label: "Import & Export",
    description: "Export bounded collections and stage validated imports for user confirmation.",
    defaultEnabled: { builtin: true, webmcp: false },
  },
  {
    id: "maintenance.health",
    label: "Maintenance & Health",
    description:
      "Find duplicates, control link sweeps, look up Wayback archives, fetch page metadata, build digests, and propose AI organization.",
    defaultEnabled: { builtin: true, webmcp: false },
  },
  {
    id: "settings.manage",
    label: "Settings",
    description:
      "Inspect and update non-secret UI appearance and model preferences (never secrets or policies).",
    defaultEnabled: { builtin: true, webmcp: false },
  },
]);

const VALID_RISK_TIERS = new Set(Object.values(RISK_TIERS));
const VALID_SURFACES = new Set(Object.values(SURFACES));
const PROPOSE_ALLOWED_RISKS = new Set([
  RISK_TIERS.READ,
  RISK_TIERS.UI,
  RISK_TIERS.PROPOSE,
  RISK_TIERS.NETWORK,
]);

const normalizeKey = (value) =>
  String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/gu, "");

export const HARD_DENIED_CAPABILITIES = new Set([
  "secrets.read",
  "secrets.write",
  "llm.apikey",
  "llm.baseurl",
  "encryption.manage",
  "firebase.config",
  "permissions.manage",
  "webmcp.toggle",
  "agent.policy",
]);

const NORMALIZED_DENIED_CAPABILITIES = new Set(
  [...HARD_DENIED_CAPABILITIES].map((entry) => normalizeKey(entry))
);

export const HARD_DENIED_PARAM_KEYS = new Set([
  "apikey",
  "baseurl",
  "passphrase",
  "encryptedblob",
  "firebaseconfig",
  "authtoken",
  "webmcpenabled",
  "agentpolicy",
  "writepolicy",
]);

function checkSchemaKeys(schema, toolName, path) {
  if (!schema || typeof schema !== "object") return;
  for (const [key, propSchema] of Object.entries(schema.properties ?? {})) {
    const fullPath = `${path}.${key}`;
    if (HARD_DENIED_PARAM_KEYS.has(normalizeKey(key))) {
      throw new Error(
        `Tool "${toolName}" parameter "${fullPath}" is blocked by the security denylist.`
      );
    }
    checkSchemaKeys(propSchema, toolName, fullPath);
  }
  if (schema.items) checkSchemaKeys(schema.items, toolName, `${path}[]`);
  if (schema.additionalProperties && typeof schema.additionalProperties === "object") {
    checkSchemaKeys(schema.additionalProperties, toolName, `${path}.*`);
  }
}

function findDeniedArgKey(value, path = "args", depth = 0) {
  if (!value || typeof value !== "object") return null;
  if (depth > 16) return path;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i += 1) {
      const hit = findDeniedArgKey(value[i], `${path}[${i}]`, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  for (const [key, entry] of Object.entries(value)) {
    const nextPath = `${path}.${key}`;
    if (HARD_DENIED_PARAM_KEYS.has(normalizeKey(key))) return nextPath;
    const hit = findDeniedArgKey(entry, nextPath, depth + 1);
    if (hit) return hit;
  }
  return null;
}

function assertSafeDefinition(def) {
  if (!def || typeof def.name !== "string" || !def.name) {
    throw new Error("Tool definition must have a non-empty string name.");
  }
  if (!VALID_RISK_TIERS.has(def.risk)) {
    throw new Error(`Tool "${def.name}" has invalid risk tier "${def.risk}".`);
  }
  if (
    !Array.isArray(def.surfaces) ||
    def.surfaces.length === 0 ||
    def.surfaces.some((s) => !VALID_SURFACES.has(s))
  ) {
    throw new Error(`Tool "${def.name}" must specify valid surfaces.`);
  }
  if (
    NORMALIZED_DENIED_CAPABILITIES.has(normalizeKey(def.capability)) ||
    NORMALIZED_DENIED_CAPABILITIES.has(normalizeKey(def.toolset)) ||
    NORMALIZED_DENIED_CAPABILITIES.has(normalizeKey(def.name))
  ) {
    throw new Error(
      `Capability "${def.capability || def.toolset || def.name}" is blocked by the security denylist.`
    );
  }
  checkSchemaKeys(def.inputSchema, def.name, "args");
}

export function isRiskPermitted(def, writePolicy = WRITE_POLICIES.READ_ONLY) {
  if (!def || !VALID_RISK_TIERS.has(def.risk)) return false;
  if (writePolicy === WRITE_POLICIES.READ_ONLY) {
    return def.risk === RISK_TIERS.READ;
  }
  if (writePolicy === WRITE_POLICIES.PROPOSE_ONLY) {
    if (PROPOSE_ALLOWED_RISKS.has(def.risk)) return true;
    if (def.risk === RISK_TIERS.WRITE || def.risk === RISK_TIERS.DESTRUCTIVE) {
      return Boolean(def.supportsPropose || def.allowUnderPropose);
    }
    return false;
  }
  if (writePolicy === WRITE_POLICIES.DIRECT_WITH_UNDO) {
    return true;
  }
  return false;
}

function validateExecutionArgs(def, rawArgs) {
  const rawDeniedPath = findDeniedArgKey(rawArgs);
  if (rawDeniedPath) {
    return {
      error: errorResult(
        ERROR_CODES.POLICY_DENIED,
        `Argument "${rawDeniedPath}" is blocked by the security denylist.`
      ),
    };
  }
  const validation =
    typeof def.validate === "function"
      ? def.validate(rawArgs)
      : validateAgainstSchema(def.inputSchema, rawArgs);
  if (!validation.valid) {
    return { error: errorResult(ERROR_CODES.VALIDATION_ERROR, validation.errors.join("; ")) };
  }
  const deniedArgPath = findDeniedArgKey(validation.sanitized);
  if (deniedArgPath) {
    return {
      error: errorResult(
        ERROR_CODES.POLICY_DENIED,
        `Argument "${deniedArgPath}" is blocked by the security denylist.`
      ),
    };
  }
  return { sanitized: validation.sanitized };
}

function clampArgsForPolicy(def, args, writePolicy) {
  if (writePolicy !== WRITE_POLICIES.PROPOSE_ONLY || !def.supportsPropose) return args;
  if (def.risk === RISK_TIERS.DESTRUCTIVE) {
    return { ...args, mode: "confirm_dialog" };
  }
  if (def.risk === RISK_TIERS.WRITE) {
    return { ...args, mode: "propose" };
  }
  return args;
}

export function createToolRegistry(initialDefinitions = []) {
  const definitions = new Map();

  const register = (def) => {
    assertSafeDefinition(def);
    if (definitions.has(def.name)) {
      throw new Error(`Duplicate tool registration for "${def.name}".`);
    }
    definitions.set(def.name, def);
  };

  for (const def of initialDefinitions) register(def);

  const listDefinitions = () => [...definitions.values()];
  const getDefinition = (name) => definitions.get(name) ?? null;
  const listToolsets = () => TOOLSET_METADATA;

  const resolveTools = ({
    surface = SURFACES.WEBMCP,
    enabledToolsets = ["collection.read"],
    disabledTools = [],
    writePolicy = WRITE_POLICIES.READ_ONLY,
  } = {}) => {
    const allowedToolsets = new Set(enabledToolsets);
    const blockedTools = new Set(disabledTools);
    return listDefinitions().filter(
      (def) =>
        def.surfaces.includes(surface) &&
        allowedToolsets.has(def.toolset) &&
        !blockedTools.has(def.name) &&
        isRiskPermitted(def, writePolicy)
    );
  };

  const executeTool = async (
    name,
    rawArgs,
    {
      controller,
      surface = SURFACES.WEBMCP,
      enabledToolsets = ["collection.read"],
      disabledTools = [],
      writePolicy = WRITE_POLICIES.READ_ONLY,
      allowAutonomousDestructive = false,
    } = {}
  ) => {
    const def = getDefinition(name);
    if (!def) {
      return errorResult(ERROR_CODES.NOT_FOUND, `Unknown tool "${name}".`);
    }
    const allowed = resolveTools({ surface, enabledToolsets, disabledTools, writePolicy });
    if (!allowed.some((candidate) => candidate.name === name)) {
      return errorResult(
        ERROR_CODES.POLICY_DENIED,
        `Tool "${name}" is not permitted on surface "${surface}" under policy "${writePolicy}".`
      );
    }

    const checked = validateExecutionArgs(def, rawArgs);
    if (checked.error) return checked.error;

    const effectiveArgs = clampArgsForPolicy(def, checked.sanitized, writePolicy);
    try {
      return await def.execute(effectiveArgs, controller, {
        surface,
        writePolicy,
        allowAutonomousDestructive,
      });
    } catch (error) {
      return errorResult(
        ERROR_CODES.EXECUTION_ERROR,
        error?.message || `Tool "${name}" execution failed.`,
        false
      );
    }
  };

  return {
    register,
    listDefinitions,
    getDefinition,
    listToolsets,
    resolveTools,
    executeTool,
  };
}

export const BUILTIN_TOOL_DEFINITIONS = [
  ...COLLECTION_READ_TOOLS,
  ...UI_NAVIGATION_TOOLS,
  ...VIEWS_MANAGE_TOOLS,
  ...BOOKMARKS_WRITE_TOOLS,
  ...FOLDERS_MANAGE_TOOLS,
  ...IMPORT_EXPORT_TOOLS,
  ...MAINTENANCE_HEALTH_TOOLS,
  ...SETTINGS_MANAGE_TOOLS,
];

export const defaultRegistry = createToolRegistry(BUILTIN_TOOL_DEFINITIONS);
