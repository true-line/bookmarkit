// Non-secret application & LLM preference tools (`settings.manage`).
// Strictly allowlisted projection on read and strictly allowlisted mutations on
// write — never exposes or alters apiKey, baseUrl, passphrases, encrypted blobs,
// Firebase config/tokens, WebMCP opt-in, or agent write policies.

import { LLM_PROVIDERS } from "../../llm/index.js";
import { VIEW_MODES } from "../../utils/listView.js";
import { ERROR_CODES, RISK_TIERS, SURFACES, errorResult, okResult } from "../schema.js";

const SURFACES_ALL = Object.freeze([SURFACES.BUILTIN, SURFACES.WEBMCP]);
const PROVIDER_ENUM = Object.freeze(Object.values(LLM_PROVIDERS));

const APPEARANCE_KEYS = new Set([
  "theme",
  "locale",
  "reduceMotion",
  "effects",
  "remoteFavicons",
  "viewMode",
  "sidebarCollapsed",
]);

const LLM_PREF_KEYS = new Set(["provider", "model", "enableTemperature", "temperature"]);

const DENIED_SETTING_KEYS = new Set([
  "apikey",
  "baseurl",
  "passphrase",
  "encryptedblob",
  "firebaseconfig",
  "authtoken",
  "webmcpenabled",
  "webmcp",
  "agentpolicy",
  "writepolicy",
]);

const normalizeKey = (key) =>
  String(key ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]/gu, "");

export function modelSupportsTemperature(providerKey, modelName) {
  if (providerKey === LLM_PROVIDERS.OPENAI && modelName) {
    return !/^o[13]/i.test(modelName);
  }
  return true;
}

const strOr = (v, fallback) => (typeof v === "string" ? v : fallback);
const listOr = (v, fallback) => (Array.isArray(v) ? [...v] : fallback);

function sanitizeLlmSummary(llm = {}) {
  return {
    provider: strOr(llm.provider, LLM_PROVIDERS.GEMINI),
    model: strOr(llm.model, ""),
    enableTemperature: Boolean(llm.enableTemperature),
    temperature: typeof llm.temperature === "number" ? llm.temperature : null,
    hasApiKey: Boolean(llm.hasApiKey),
    encrypted: Boolean(llm.encrypted),
    locked: Boolean(llm.locked),
  };
}

function sanitizeWebMcpSummary(webMcp = {}) {
  const count = Number(webMcp.registeredToolCount);
  return {
    available: Boolean(webMcp.available),
    enabled: Boolean(webMcp.enabled),
    registeredToolCount: Number.isFinite(count) ? count : 0,
  };
}

export function sanitizeNonSecretSettings(raw = {}) {
  return {
    theme: strOr(raw.theme, "default"),
    availableThemes: listOr(raw.availableThemes, ["default"]),
    locale: strOr(raw.locale, "system"),
    availableLocales: listOr(raw.availableLocales, ["en"]),
    reduceMotion: Boolean(raw.reduceMotion),
    effects: raw.effects !== false,
    remoteFavicons: Boolean(raw.remoteFavicons),
    viewMode: VIEW_MODES.includes(raw.viewMode) ? raw.viewMode : "flow",
    sidebarCollapsed: Boolean(raw.sidebarCollapsed),
    activeStoreType: strOr(raw.activeStoreType, "unknown"),
    llm: sanitizeLlmSummary(raw.llm),
    webMcp: sanitizeWebMcpSummary(raw.webMcp),
  };
}

function validateAllowedPatchKeys(args, allowedKeys, emptyMessage) {
  if (!args || typeof args !== "object" || Array.isArray(args)) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, emptyMessage);
  }
  const keys = Object.keys(args);
  if (keys.length === 0) {
    return errorResult(ERROR_CODES.VALIDATION_ERROR, emptyMessage);
  }
  for (const key of keys) {
    if (allowedKeys.has(key)) continue;
    if (DENIED_SETTING_KEYS.has(normalizeKey(key))) {
      return errorResult(
        ERROR_CODES.POLICY_DENIED,
        `Setting "${key}" is protected and cannot be viewed or modified by agents.`
      );
    }
    return errorResult(ERROR_CODES.VALIDATION_ERROR, `Unknown or unsupported setting "${key}".`);
  }
  return null;
}

export function executeSettingsGet(_args, controller) {
  return okResult(sanitizeNonSecretSettings(controller.getSettings?.() ?? {}));
}

export function executeSettingsUpdate(args, controller) {
  const keyError = validateAllowedPatchKeys(
    args,
    APPEARANCE_KEYS,
    "Provide at least one appearance or layout setting to update."
  );
  if (keyError) return keyError;

  if (args.remoteFavicons === true) {
    return errorResult(
      ERROR_CODES.POLICY_DENIED,
      "Enabling third-party remote favicon fetching must be toggled directly by the user in Options."
    );
  }

  const current = sanitizeNonSecretSettings(controller.getSettings?.() ?? {});
  if (args.theme !== undefined && !current.availableThemes.includes(args.theme)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      `Unknown theme "${args.theme}". Available: ${current.availableThemes.join(", ")}.`
    );
  }
  if (args.locale !== undefined && !current.availableLocales.includes(args.locale)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      `Unknown locale "${args.locale}". Available: ${current.availableLocales.join(", ")}.`
    );
  }
  if (args.viewMode !== undefined && !VIEW_MODES.includes(args.viewMode)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      `Invalid viewMode "${args.viewMode}". Expected one of: ${VIEW_MODES.join(", ")}.`
    );
  }

  controller.updateAppearanceSettings(args);
  return okResult(sanitizeNonSecretSettings(controller.getSettings?.() ?? {}));
}

function validateLlmValues(args, currentLlm) {
  if (args.provider !== undefined && !PROVIDER_ENUM.includes(args.provider)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      `Unsupported provider "${args.provider}". Expected one of: ${PROVIDER_ENUM.join(", ")}.`
    );
  }
  if (args.temperature !== undefined && (args.temperature < 0 || args.temperature > 2)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      "temperature must be between 0 and 2 inclusive."
    );
  }
  const effectiveProvider = args.provider ?? currentLlm.provider;
  const effectiveModel = args.model ?? currentLlm.model;
  const touchesTemp = args.enableTemperature === true || args.temperature !== undefined;
  if (touchesTemp && !modelSupportsTemperature(effectiveProvider, effectiveModel)) {
    return errorResult(
      ERROR_CODES.VALIDATION_ERROR,
      `Model "${effectiveModel}" on provider "${effectiveProvider}" does not support temperature adjustments.`
    );
  }
  return null;
}

function resolveTargetLlmSummary(args, currentLlm, controller) {
  const targetProvider = args.provider ?? currentLlm.provider;
  if (!args.provider || args.provider === currentLlm.provider) {
    return currentLlm;
  }
  const summary = controller.getLlmProviderSummary?.(targetProvider);
  return sanitizeLlmSummary(summary ?? { provider: targetProvider, model: "" });
}

export function executeSettingsLlmUpdate(args, controller, ctx = {}) {
  const keyError = validateAllowedPatchKeys(
    args,
    LLM_PREF_KEYS,
    "Provide at least one LLM preference (provider, model, enableTemperature, temperature)."
  );
  if (keyError) return keyError;

  const current = sanitizeNonSecretSettings(controller.getSettings?.() ?? {});
  if (current.llm.locked) {
    return errorResult(
      ERROR_CODES.KEY_LOCKED,
      "Unlock your encrypted API key settings in Options before updating LLM preferences."
    );
  }
  const isSwitch = args.provider !== undefined && args.provider !== current.llm.provider;
  if (ctx?.surface === SURFACES.WEBMCP && isSwitch) {
    return errorResult(
      ERROR_CODES.POLICY_DENIED,
      "Switching the active LLM provider is not permitted from WebMCP."
    );
  }

  const targetLlm = resolveTargetLlmSummary(args, current.llm, controller);
  const valueError = validateLlmValues(args, targetLlm);
  if (valueError) return valueError;

  controller.updateLlmPreferences(args);
  return okResult({ llm: sanitizeNonSecretSettings(controller.getSettings?.() ?? {}).llm });
}

export const settingsGetTool = {
  name: "settings_get",
  toolset: "settings.manage",
  capability: "settings.read",
  risk: RISK_TIERS.READ,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Read non-secret UI, theme, locale, store type, WebMCP status, and non-secret LLM preferences.",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false,
  },
  execute: executeSettingsGet,
};

export const settingsUpdateTool = {
  name: "settings_update",
  toolset: "settings.manage",
  capability: "settings.update",
  risk: RISK_TIERS.WRITE,
  supportsPropose: false,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Update non-secret appearance and layout settings (theme, locale, reduceMotion, effects, remoteFavicons, viewMode, sidebarCollapsed).",
  inputSchema: {
    type: "object",
    properties: {
      theme: { type: "string", minLength: 1, maxLength: 100 },
      locale: { type: "string", minLength: 1, maxLength: 32 },
      reduceMotion: { type: "boolean" },
      effects: { type: "boolean" },
      remoteFavicons: { type: "boolean" },
      viewMode: { type: "string", enum: VIEW_MODES },
      sidebarCollapsed: { type: "boolean" },
    },
    additionalProperties: false,
  },
  execute: executeSettingsUpdate,
};

export const settingsLlmUpdateTool = {
  name: "settings_llm_update",
  toolset: "settings.manage",
  capability: "settings.llmUpdate",
  risk: RISK_TIERS.WRITE,
  supportsPropose: false,
  surfaces: SURFACES_ALL,
  annotations: Object.freeze({
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  }),
  description:
    "Update non-secret LLM preferences (provider, model, enableTemperature, temperature). Never reads or writes API keys or base URLs.",
  inputSchema: {
    type: "object",
    properties: {
      provider: { type: "string", enum: PROVIDER_ENUM },
      model: { type: "string", maxLength: 200 },
      enableTemperature: { type: "boolean" },
      temperature: { type: "number", minimum: 0, maximum: 2 },
    },
    additionalProperties: false,
  },
  execute: executeSettingsLlmUpdate,
};

export const SETTINGS_MANAGE_TOOLS = [settingsGetTool, settingsUpdateTool, settingsLlmUpdateTool];
