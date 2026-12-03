// Multi-step agent request lifecycle (#26, #398).
// Orchestrates rate limiting, cancellation, stale-request suppression,
// provider/model override resolution, canonical registry execution, error
// classification, and plain-search + semantic fallback.

import { useCallback, useEffect, useRef, useState } from "react";

import { getMessages } from "../i18n/index.js";
import { normalizeUsage, sumUsage } from "../llm/agentRunner.js";
import { classifyLLMError } from "../llm/errors.js";
import { createLLM, LLM_PROVIDERS, requiresApiKey, resolveProviderOptions } from "../llm/index.js";
import { buildAgentSystemPrompt, DEFAULT_AGENT_PROFILE } from "../tools/agentProfiles.js";
import { defaultRegistry } from "../tools/registry.js";
import { ERROR_CODES, SURFACES, errorResult } from "../tools/schema.js";

export const MIN_CALL_GAP_MS = 500;

function pickBaseOptions({ effectiveProvider, provider, providerOptions, allProviderOptions }) {
  const normalizedEffective = String(effectiveProvider ?? "").toLowerCase();
  const normalizedProvider = String(provider ?? "").toLowerCase();
  if (normalizedEffective && normalizedEffective === normalizedProvider && providerOptions) {
    return providerOptions;
  }
  if (allProviderOptions && typeof allProviderOptions === "object") {
    return allProviderOptions[normalizedEffective] ?? allProviderOptions[effectiveProvider] ?? {};
  }
  return {};
}

function stripEmptyOptions(options = {}) {
  return Object.fromEntries(Object.entries(options || {}).filter(([, v]) => v !== "" && v != null));
}

/**
 * Resolve effective provider id & merged provider options for a profile.
 * Never merges global build-time `__llm_options__` across provider boundaries.
 *
 * @param {object} params
 * @returns {{ effectiveProvider: string, effectiveOptions: object }}
 */
export function resolveEffectiveAgentLlm({
  agentProfile,
  provider,
  providerOptions,
  allProviderOptions,
}) {
  const buildProvider = (
    (typeof __llm_provider__ !== "undefined" && __llm_provider__) ||
    LLM_PROVIDERS.GEMINI
  ).toLowerCase();
  const effectiveProvider = String(
    agentProfile?.providerOverride || provider || buildProvider
  ).toLowerCase();

  const baseOptions = pickBaseOptions({
    effectiveProvider,
    provider,
    providerOptions,
    allProviderOptions,
  });

  const merged = agentProfile?.modelOverride
    ? { ...baseOptions, model: agentProfile.modelOverride }
    : baseOptions;

  const matchesBuildProvider = effectiveProvider.toLowerCase() === buildProvider;

  return {
    effectiveProvider,
    effectiveOptions: matchesBuildProvider
      ? resolveProviderOptions(merged)
      : stripEmptyOptions(merged),
  };
}

/**
 * Whether an agent request can run while stored settings are locked.
 * Only keyless providers that already have an explicit model resolved (e.g.
 * via `modelOverride`) can bypass the unlock prompt; a locked keyless runtime
 * provider whose stored model/baseUrl is unreadable still triggers unlock.
 *
 * @param {{ effectiveProvider: string, effectiveOptions?: object }} resolved
 * @returns {boolean}
 */
export function canRunWhileLocked({ effectiveProvider, effectiveOptions }) {
  return (
    !requiresApiKey(effectiveProvider) && Boolean(String(effectiveOptions?.model ?? "").trim())
  );
}

function triggerFallbackSearch(controller, query, isCurrentRun) {
  controller?.setAgentPlan?.([{ action: "searchBookmarks", parameters: { searchTerm: query } }], {
    merge: true,
  });
  if (typeof controller?.semanticSearch !== "function") return;
  const bookmarks = controller.getBookmarks?.() ?? [];
  Promise.resolve(controller.semanticSearch(query, bookmarks))
    .then((ids) => {
      if (Array.isArray(ids) && ids.length > 0 && isCurrentRun()) {
        controller.widenAgentSearch?.(query, ids);
      }
    })
    .catch(() => {
      // Plain fallback search already landed; semantic failure stays silent.
    });
}

function createInitialRun(query, agentId) {
  return {
    query,
    agentId,
    text: "",
    progressText: "",
    progressNotes: [],
    steps: [],
    usage: null,
    stepLimitReached: false,
    error: null,
    partial: false,
    aborted: false,
    fallbackUsed: false,
  };
}

function appendStepToRun(prev, query, agentId, stepEvent) {
  const base = prev || createInitialRun(query, agentId);
  return { ...base, steps: [...base.steps, stepEvent] };
}

function appendProgressToRun(prev, query, agentId, { text, usage }) {
  const base = prev || createInitialRun(query, agentId);
  const cleanNote = typeof text === "string" ? text.trim() : "";
  const nextNotes =
    cleanNote && base.progressNotes[base.progressNotes.length - 1] !== cleanNote
      ? [...base.progressNotes, cleanNote]
      : base.progressNotes;
  return {
    ...base,
    ...(cleanNote ? { progressText: cleanNote } : {}),
    progressNotes: nextNotes,
    ...(usage ? { usage } : {}),
  };
}

function buildCompletionToast(result, profile) {
  const msg = getMessages();
  if (result?.stepLimitReached) {
    return msg("app.agentStepLimitReached", { agent: profile.name });
  }
  const steps = Array.isArray(result?.steps) ? result.steps : [];
  if (steps.length === 0) return "";
  const firstLine = String(result?.text ?? "")
    .split(/\r?\n/u)
    .map((line) => line.trim())
    .find(Boolean);
  if (firstLine) {
    return firstLine.length > 120 ? `${firstLine.slice(0, 117)}…` : firstLine;
  }
  return msg("app.agentCompleted", { agent: profile.name, count: steps.length });
}

function handleAgentRunError({
  error,
  effectiveProvider,
  completedSteps,
  liveUsage,
  trimmed,
  profile,
  state,
  isCurrent,
  setLastRun,
}) {
  console.error("Agent engine error:", error);
  const classified = classifyLLMError(error, effectiveProvider);
  const hasCompletedSteps = completedSteps.length > 0;
  setLastRun((prev) => ({
    ...createInitialRun(trimmed, profile.id),
    steps: prev?.steps?.length ? prev.steps : completedSteps,
    progressNotes: prev?.progressNotes ?? [],
    usage: prev?.usage ?? liveUsage ?? null,
    error: classified,
    partial: hasCompletedSteps,
  }));
  if (hasCompletedSteps) {
    state.showMessage?.(
      getMessages()("app.agentPartialError", {
        detail: classified.message,
        count: completedSteps.length,
      }),
      "info"
    );
    return;
  }
  state.showMessage?.(classified.message, "error");
  triggerFallbackSearch(state.controller, trimmed, isCurrent);
}

async function executeAgentRun({
  state,
  trimmed,
  profile,
  signal,
  isCurrent,
  setLastRun,
  onLiveUsage,
  onUsageRecorded,
}) {
  const toolScope = {
    surface: SURFACES.BUILTIN,
    enabledToolsets: profile.enabledToolsets,
    disabledTools: profile.disabledTools,
    writePolicy: profile.writePolicy,
  };
  const { effectiveProvider, effectiveOptions } = resolveEffectiveAgentLlm({
    agentProfile: profile,
    provider: state.provider,
    providerOptions: state.providerOptions,
    allProviderOptions: state.allProviderOptions,
  });
  const completedSteps = [];
  let liveUsage = null;
  let usageRecorded = false;
  const commitRunUsage = (usage) => {
    if (usageRecorded) return;
    usageRecorded = true;
    onUsageRecorded?.(usage, isCurrent());
  };

  try {
    const resolvedTools = state.registry.resolveTools(toolScope);
    const llm = createLLM(effectiveProvider, effectiveOptions);
    const result = await llm.runAgent({
      system: buildAgentSystemPrompt(profile, resolvedTools),
      prompt: trimmed,
      tools: resolvedTools,
      maxSteps: profile.maxSteps,
      signal,
      executeTool: (name, args) => {
        if (signal.aborted || !isCurrent()) {
          return errorResult(ERROR_CODES.EXECUTION_ERROR, "Agent run was cancelled.");
        }
        return state.registry.executeTool(name, args, {
          ...toolScope,
          controller: state.controller,
          allowAutonomousDestructive: false,
        });
      },
      onStep: (stepEvent) => {
        if (!isCurrent()) return;
        completedSteps.push(stepEvent);
        setLastRun((prev) => appendStepToRun(prev, trimmed, profile.id, stepEvent));
      },
      onProgress: (progress) => {
        if (progress?.usage) liveUsage = normalizeUsage(progress.usage) ?? liveUsage;
        if (!isCurrent()) return;
        if (liveUsage) onLiveUsage?.(liveUsage);
        setLastRun((prev) => appendProgressToRun(prev, trimmed, profile.id, progress ?? {}));
      },
    });
    const finalUsage = normalizeUsage(result?.usage) ?? liveUsage;
    commitRunUsage(finalUsage);
    if (!isCurrent()) return;
    setLastRun({
      query: trimmed,
      agentId: profile.id,
      text: result?.text ?? "",
      progressText: "",
      progressNotes: Array.isArray(result?.progressNotes) ? result.progressNotes : [],
      steps: Array.isArray(result?.steps) ? result.steps : [],
      usage: finalUsage,
      stepLimitReached: Boolean(result?.stepLimitReached),
      error: null,
      partial: false,
      aborted: Boolean(result?.aborted),
      fallbackUsed: Boolean(result?.fallbackUsed),
    });
    if (!result?.aborted) {
      const toast = buildCompletionToast(result, profile);
      if (toast) state.showMessage?.(toast, "info");
    }
  } catch (error) {
    if (signal.aborted || error?.name === "AbortError" || !isCurrent()) {
      commitRunUsage(liveUsage);
      return;
    }
    commitRunUsage(liveUsage);
    handleAgentRunError({
      error,
      effectiveProvider,
      completedSteps,
      liveUsage,
      trimmed,
      profile,
      state,
      isCurrent,
      setLastRun,
    });
  }
}

/**
 * Drive multi-step built-in agent runs over the canonical tool registry.
 *
 * @param {object} params
 * @returns {{
 *   isProcessing: boolean,
 *   activeAgentId: string,
 *   lastRun: object|null,
 *   sessionUsage: { inputTokens: number, outputTokens: number, totalTokens: number }|null,
 *   run: (userQuery: string) => Promise<void>,
 *   cancel: () => void,
 * }}
 */
export function useAgentEngine({
  agentProfile = DEFAULT_AGENT_PROFILE,
  controller,
  provider,
  providerOptions,
  allProviderOptions,
  locked = false,
  registry = defaultRegistry,
  showMessage,
} = {}) {
  const [isProcessing, setIsProcessing] = useState(false);
  const [lastRun, setLastRun] = useState(null);
  const [completedSessionUsage, setCompletedSessionUsage] = useState(null);
  const [liveSessionUsage, setLiveSessionUsage] = useState(null);

  const requestIdRef = useRef(0);
  const abortRef = useRef(null);
  const lastCallRef = useRef(0);

  const recordUsage = useCallback((usage, isActiveRun) => {
    const clean = normalizeUsage(usage);
    if (clean && clean.totalTokens > 0) {
      setCompletedSessionUsage((prev) => sumUsage(prev, clean));
    }
    if (isActiveRun) setLiveSessionUsage(null);
  }, []);

  const latest = useRef(null);
  latest.current = {
    agentProfile: agentProfile || DEFAULT_AGENT_PROFILE,
    controller,
    provider,
    providerOptions,
    allProviderOptions,
    locked,
    registry,
    showMessage,
  };

  useEffect(() => () => abortRef.current?.abort(), []);

  const cancel = useCallback(() => {
    requestIdRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    setIsProcessing(false);
    setLiveSessionUsage(null);
    setLastRun((prev) => (prev && !prev.error ? { ...prev, aborted: true } : prev));
  }, []);

  const run = useCallback(
    async (userQuery) => {
      const trimmed = String(userQuery ?? "").trim();
      if (!trimmed) return;

      const state = latest.current;
      const profile = state.agentProfile;
      const { effectiveProvider, effectiveOptions } = resolveEffectiveAgentLlm({
        agentProfile: profile,
        provider: state.provider,
        providerOptions: state.providerOptions,
        allProviderOptions: state.allProviderOptions,
      });
      if (state.locked && !canRunWhileLocked({ effectiveProvider, effectiveOptions })) {
        state.showMessage?.(getMessages()("llmSettings.keyLocked"), "info");
        return;
      }

      const now = Date.now();
      if (now - lastCallRef.current < MIN_CALL_GAP_MS) return;
      lastCallRef.current = now;

      abortRef.current?.abort();
      const abortController = new AbortController();
      abortRef.current = abortController;
      const requestId = ++requestIdRef.current;
      const isCurrent = () => requestId === requestIdRef.current;

      setIsProcessing(true);
      setLiveSessionUsage(null);
      setLastRun(createInitialRun(trimmed, profile.id));

      try {
        await executeAgentRun({
          state,
          trimmed,
          profile,
          signal: abortController.signal,
          isCurrent,
          setLastRun,
          onLiveUsage: setLiveSessionUsage,
          onUsageRecorded: recordUsage,
        });
      } finally {
        if (isCurrent()) setIsProcessing(false);
      }
    },
    [recordUsage]
  );

  const sessionUsage = isProcessing
    ? sumUsage(completedSessionUsage, liveSessionUsage)
    : completedSessionUsage;

  return {
    isProcessing,
    activeAgentId: (agentProfile || DEFAULT_AGENT_PROFILE).id,
    lastRun,
    sessionUsage,
    run,
    cancel,
  };
}
