// Shared 5-minute model-listing cache (#224, #400).
// Reused by OptionsModal and AgentEditorModal so agent model routing never
// duplicates credentials or refetches unnecessarily. Safe for entry chunks
// because `./index.js` keeps `ai-vendor` strictly behind dynamic imports.

import { LLM_PROVIDERS, createLLM, isProviderReady, resolveProviderOptions } from "./index.js";

export const MODELS_CACHE_TTL = 5 * 60 * 1000;

const cache = Object.create(null);

function stripEmptyOptions(options = {}) {
  return Object.fromEntries(
    Object.entries(options || {}).filter(([, value]) => value !== "" && value != null)
  );
}

/**
 * Resolve stored options for a provider without leaking global build-time
 * `__llm_options__` credentials across provider boundaries (#400).
 *
 * @param {string} provider
 * @param {object} [rawOptions]
 * @returns {object}
 */
export function resolveScopedProviderOptions(provider, rawOptions = {}) {
  const buildProvider = (
    (typeof __llm_provider__ !== "undefined" && __llm_provider__) ||
    LLM_PROVIDERS.GEMINI
  ).toLowerCase();
  const normalized = String(provider ?? "").toLowerCase();
  return normalized && normalized === buildProvider
    ? resolveProviderOptions(rawOptions)
    : stripEmptyOptions(rawOptions);
}

export function probeConfigKey(provider, options = {}) {
  return `${provider || ""}|${options.apiKey || ""}|${options.baseUrl || ""}`;
}

export function getCachedModels(provider, options = {}) {
  const entry = cache[probeConfigKey(provider, options)];
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    delete cache[probeConfigKey(provider, options)];
    return null;
  }
  return entry.models;
}

export function setCachedModels(provider, options = {}, models = []) {
  cache[probeConfigKey(provider, options)] = {
    models: Array.isArray(models) ? models : [],
    expiresAt: Date.now() + MODELS_CACHE_TTL,
  };
}

export function clearModelsCache() {
  for (const key of Object.keys(cache)) {
    delete cache[key];
  }
}

/**
 * Fetch available models for a provider + raw stored options, using the shared
 * cache unless `forceRefresh` is requested. Returns `{ models, skipped }`.
 *
 * @param {string} provider
 * @param {object} [rawOptions]
 * @param {{ forceRefresh?: boolean }} [opts]
 * @returns {Promise<{ models: string[], skipped: boolean }>}
 */
export async function fetchCachedModels(provider, rawOptions = {}, { forceRefresh = false } = {}) {
  const effective = resolveScopedProviderOptions(provider, rawOptions);
  if (!provider || !isProviderReady(provider, effective)) {
    return { models: [], skipped: true };
  }
  if (!forceRefresh) {
    const cached = getCachedModels(provider, effective);
    if (cached) return { models: cached, skipped: false };
  }
  const llm = createLLM(provider, {
    apiKey: effective.apiKey || "",
    model: effective.model || "",
    baseUrl: effective.baseUrl || undefined,
  });
  const list = (await llm.listModels?.()) || [];
  const models = Array.isArray(list) ? list : [];
  setCachedModels(provider, effective, models);
  return { models, skipped: false };
}
