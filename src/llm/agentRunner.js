// Multi-step Vercel AI SDK tool-calling runner (#398).
// Pure orchestration helper: receives the dynamically loaded `vendor` object
// from `llm/index.js` so `ai-vendor` is never statically reachable from entry
// points (`scripts/check-chunk-laziness.mjs`).

import { ERROR_CODES } from "../tools/schema.js";
import { contained } from "./containment.js";

export const AGENT_TIMEOUT_MS = 60000;
export const MIN_AGENT_STEPS = 1;
export const MAX_AGENT_STEPS = 12;
export const MAX_TOTAL_CONTAINED_CHARS = 24000;

const MAX_CONTAINED_TEXT_LENGTH = 4000;
const MAX_CONTAINMENT_DEPTH = 16;

// Fail-closed containment (#398 review): every string leaf and non-identifier key
// is wrapped in `<bookmark_data>` by default unless explicitly on this minimal
// safe structural/token allowlist.
const SAFE_LITERAL_KEYS = new Set([
  "code",
  "source",
  "status",
  "mode",
  "scope",
  "type",
  "viewMode",
  "destination",
  "sortBy",
  "order",
  "target",
  "activeSmartView",
  "activeSavedViewId",
  "openSurface",
  "urlStatus",
]);

const ID_KEYS = new Set(["id", "keepId", "dropId"]);
const ID_ARRAY_KEYS = new Set(["ids", "selectedIds", "unknownIds"]);
const UNSAFE_OBJECT_KEYS = new Set(["__proto__", "constructor", "prototype"]);

const SAFE_TOKEN_RE = /^[A-Za-z0-9_.:-]{1,40}$/u;
const SAFE_ID_TOKEN_RE = /^[A-Za-z0-9._:-]{1,64}$/u;
const SAFE_OBJECT_KEY_RE = /^[a-zA-Z_][a-zA-Z0-9_-]{0,40}$/u;
const DELIMITER_WITH_ATTRS_RE = /<\s*\/?\s*bookmark_data(?:\s[^>]*)?>/giu;

const TOOL_UNSUPPORTED_RE =
  /does not support (?:tools|function[_ ]?calling)|(?:tools?|function[_ ]?calling|tool[_ ]?use|tool[_ ]?choice) (?:is|are) not supported|tool[_ ]?calling[^.\n]*not supported|function[_ ]?calling[^.\n]*not supported|unknown parameter[^.\n]*tools|unsupported[^.\n]*tool/iu;

function clampStepLimit(maxSteps) {
  const n = Number(maxSteps);
  if (!Number.isFinite(n)) return 6;
  return Math.min(MAX_AGENT_STEPS, Math.max(MIN_AGENT_STEPS, Math.floor(n)));
}

function makeAbortError() {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(error, signal) {
  return Boolean(signal?.aborted || error?.name === "AbortError");
}

function neutralizeDelimiters(text) {
  return contained(text, "bookmark_data").replace(DELIMITER_WITH_ATTRS_RE, (match) =>
    match.replace(/</gu, "&lt;").replace(/>/gu, "&gt;")
  );
}

/**
 * Truncate, neutralize delimiter escapes (including attribute variants), and
 * wrap untrusted text for LLM consumption.
 *
 * @param {unknown} value
 * @param {{ remaining: number }} [budget]
 * @returns {string}
 */
export function wrapUntrustedText(value, budget) {
  if (budget && budget.remaining <= 0) return "[truncated]";
  const raw = String(value ?? "");
  const limit = budget
    ? Math.min(MAX_CONTAINED_TEXT_LENGTH, Math.max(1, budget.remaining))
    : MAX_CONTAINED_TEXT_LENGTH;
  const bounded = raw.length > limit ? `${raw.slice(0, limit)}…` : raw;
  const wrapped = `<bookmark_data>${neutralizeDelimiters(bounded)}</bookmark_data>`;
  if (budget) budget.remaining -= wrapped.length;
  return wrapped;
}

function isSafeUnwrappedLeaf({ key, value, inIdArray }) {
  if (typeof value !== "string") return false;
  if (inIdArray || ID_KEYS.has(key)) return SAFE_ID_TOKEN_RE.test(value);
  if (SAFE_LITERAL_KEYS.has(key)) return SAFE_TOKEN_RE.test(value);
  return false;
}

function containArray(items, ctx) {
  const out = [];
  for (const item of items) {
    if (ctx.budget.remaining <= 0) {
      out.push("… (truncated)");
      break;
    }
    out.push(containValue(item, { ...ctx, depth: ctx.depth + 1 }));
  }
  return out;
}

function containObject(obj, ctx) {
  const out = {};
  for (const [key, entry] of Object.entries(obj)) {
    if (UNSAFE_OBJECT_KEYS.has(key)) continue;
    if (ctx.budget.remaining <= 0) {
      out._truncated = true;
      break;
    }
    const safeKey = SAFE_OBJECT_KEY_RE.test(key) ? key : wrapUntrustedText(key, ctx.budget);
    out[safeKey] = containValue(entry, {
      key,
      depth: ctx.depth + 1,
      inIdArray: ID_ARRAY_KEYS.has(key),
      budget: ctx.budget,
    });
  }
  return out;
}

function containValue(value, ctx) {
  if (typeof value === "string") {
    return isSafeUnwrappedLeaf({ key: ctx.key, value, inIdArray: ctx.inIdArray })
      ? value
      : wrapUntrustedText(value, ctx.budget);
  }
  if (!value || typeof value !== "object") return value;
  if (ctx.depth >= MAX_CONTAINMENT_DEPTH || ctx.budget.remaining <= 0) return "[truncated]";
  if (Array.isArray(value)) return containArray(value, ctx);
  return containObject(value, ctx);
}

/**
 * Contain tool outputs fail-closed: wrap all untrusted strings (including
 * `data` fields, unlisted keys, non-identifier object keys, malformed IDs,
 * and `error.message`) in `<bookmark_data>...</bookmark_data>` within a fixed
 * total size budget before returning to the LLM loop.
 *
 * @param {object} result
 * @returns {object}
 */
export function containToolResult(result) {
  if (!result || typeof result !== "object") return result;
  const budget = { remaining: MAX_TOTAL_CONTAINED_CHARS };
  const next = { ok: Boolean(result.ok) };
  if (Object.prototype.hasOwnProperty.call(result, "data")) {
    next.data = containValue(result.data, { key: "data", depth: 0, inIdArray: false, budget });
  }
  if (result.error && typeof result.error === "object") {
    next.error = {
      ...(SAFE_TOKEN_RE.test(String(result.error.code ?? "")) ? { code: result.error.code } : {}),
      ...(result.error.message !== undefined
        ? { message: wrapUntrustedText(result.error.message, budget) }
        : {}),
      retryable: Boolean(result.error.retryable),
    };
  }
  return next;
}

/**
 * Detect whether a provider error rejected native tool/function calling.
 *
 * @param {unknown} error
 * @returns {boolean}
 */
export function isToolCallingUnsupportedError(error) {
  if (!error || typeof error !== "object") return false;
  if (error.name === "AbortError") return false;
  if (
    error.name === "UnsupportedFunctionalityError" ||
    error.name === "AI_UnsupportedFunctionalityError"
  ) {
    return true;
  }
  const body = typeof error.responseBody === "string" ? error.responseBody : "";
  const combined = `${error.message || ""}\n${body}`;
  return TOOL_UNSUPPORTED_RE.test(combined);
}

function classifyStepStatus(result) {
  if (result && result.ok === false) {
    return result.error?.code === ERROR_CODES.POLICY_DENIED ? "denied" : "error";
  }
  return "ok";
}

function buildFallbackSchema(tools, maxSteps) {
  return {
    type: "object",
    properties: {
      calls: {
        type: "array",
        maxItems: maxSteps,
        items: {
          type: "object",
          properties: {
            tool: { type: "string", enum: tools.map((t) => t.name) },
            args: { type: "object" },
          },
          required: ["tool"],
          additionalProperties: false,
        },
      },
      reply: { type: "string" },
    },
    required: ["calls"],
    additionalProperties: false,
  };
}

function summarizeToolCatalog(tools) {
  return tools
    .map((def) => {
      const props = Object.entries(def.inputSchema?.properties ?? {})
        .map(([k, v]) => `${k}:${v?.type || "any"}`)
        .join(", ");
      return `- ${def.name}({${props}}): ${def.description || ""}`;
    })
    .join("\n");
}

function createStepExecutor({ executeTool, steps, signal, onStep }) {
  return async (toolName, rawArgs) => {
    if (signal?.aborted) throw makeAbortError();
    const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
    // Reserve index synchronously before awaiting so parallel tool calls never collide.
    const stepIndex = steps.length;
    steps.push(null);
    const startedAt = Date.now();
    let result;
    try {
      result = await executeTool(toolName, args);
    } catch (error) {
      result = {
        ok: false,
        error: {
          code: ERROR_CODES.EXECUTION_ERROR,
          message: error?.message || `Tool "${toolName}" execution failed.`,
          retryable: false,
        },
      };
    }
    const event = {
      stepIndex,
      toolName,
      args,
      result,
      status: classifyStepStatus(result),
      durationMs: Math.max(0, Date.now() - startedAt),
    };
    steps[stepIndex] = event;
    try {
      onStep?.(event);
    } catch {
      // UI listener errors must not abort tool execution.
    }
    return containToolResult(result);
  };
}

function buildSdkTools(vendor, tools, runTrackedTool) {
  const sdkTools = {};
  for (const def of tools) {
    sdkTools[def.name] = vendor.tool({
      description: def.description,
      inputSchema: vendor.jsonSchema(def.inputSchema),
      execute: (args) => runTrackedTool(def.name, args),
    });
  }
  return sdkTools;
}

function buildOptionalOptions({ signal, temperature, system }) {
  return {
    ...(system ? { system } : {}),
    ...(signal ? { abortSignal: signal } : {}),
    timeout: { totalMs: AGENT_TIMEOUT_MS },
    ...(typeof temperature === "number" ? { temperature } : {}),
  };
}

async function executeFallbackCalls({ calls, signal, runTrackedTool }) {
  for (const call of calls) {
    if (signal?.aborted) return true;
    if (typeof call?.tool === "string" && call.tool) {
      await runTrackedTool(call.tool, call.args ?? {});
    }
  }
  return Boolean(signal?.aborted);
}

async function runFallbackSingleShot({
  vendor,
  model,
  system,
  prompt,
  tools,
  maxSteps,
  temperature,
  signal,
  steps,
  runTrackedTool,
}) {
  const fallbackSchema = buildFallbackSchema(tools, maxSteps);
  const fallbackSystem = [
    system || "",
    "This model does not support native tool calling. Return a JSON plan listing tool calls from the active catalog.",
    `Active Tools:\n${summarizeToolCatalog(tools)}`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const res = await vendor.generateText({
    model,
    prompt,
    ...buildOptionalOptions({ signal, temperature, system: fallbackSystem }),
    output: vendor.Output.object({
      schema: vendor.jsonSchema(fallbackSchema),
      name: "FallbackToolPlan",
      description: "Ordered tool calls chosen from the active agent catalog.",
    }),
  });

  const plannedCalls = Array.isArray(res?.output?.calls) ? res.output.calls.slice(0, maxSteps) : [];
  const aborted = await executeFallbackCalls({ calls: plannedCalls, signal, runTrackedTool });
  const completedSteps = steps.filter(Boolean);
  const allSucceeded = completedSteps.every((s) => s.status === "ok");
  const candidateReply =
    typeof res?.output?.reply === "string" ? res.output.reply : (res?.text ?? "");
  // Suppress pre-execution optimistic replies when any fallback tool failed or was denied.
  const text = aborted || !allSucceeded ? "" : candidateReply;
  return { text, steps: completedSteps, aborted, fallbackUsed: true };
}

async function tryRunFallback({ error, hasTools, steps, signal, fallbackArgs }) {
  const completed = steps.filter(Boolean);
  if (!hasTools || completed.length > 0 || !isToolCallingUnsupportedError(error)) {
    throw error;
  }
  try {
    return await runFallbackSingleShot({ ...fallbackArgs, signal, steps });
  } catch (fallbackError) {
    if (isAbortError(fallbackError, signal)) {
      return { text: "", steps: steps.filter(Boolean), aborted: true, fallbackUsed: true };
    }
    throw fallbackError;
  }
}

/**
 * Execute a multi-step agent turn via Vercel AI SDK `generateText` + `tools` +
 * `stepCountIs(maxSteps)`, automatically falling back to a dynamic single-shot
 * JSON tool plan when a local model rejects native tool calling.
 *
 * @param {object} params
 * @returns {Promise<{ text: string, steps: object[], aborted: boolean, fallbackUsed: boolean }>}
 */
export async function runAgentLoop({
  vendor,
  model,
  system,
  prompt,
  tools = [],
  executeTool,
  maxSteps = 6,
  temperature,
  signal,
  onStep,
}) {
  const steps = [];
  if (signal?.aborted) {
    return { text: "", steps, aborted: true, fallbackUsed: false };
  }

  const clampedMaxSteps = clampStepLimit(maxSteps);
  const runTrackedTool = createStepExecutor({ executeTool, steps, signal, onStep });
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const sdkTools = hasTools ? buildSdkTools(vendor, tools, runTrackedTool) : undefined;

  try {
    const res = await vendor.generateText({
      model,
      prompt,
      ...buildOptionalOptions({ signal, temperature, system }),
      ...(hasTools ? { tools: sdkTools, stopWhen: vendor.stepCountIs(clampedMaxSteps) } : {}),
    });
    return {
      text: res?.text ?? "",
      steps: steps.filter(Boolean),
      aborted: Boolean(signal?.aborted),
      fallbackUsed: false,
    };
  } catch (error) {
    if (isAbortError(error, signal)) {
      return { text: "", steps: steps.filter(Boolean), aborted: true, fallbackUsed: false };
    }
    return tryRunFallback({
      error,
      hasTools,
      steps,
      signal,
      fallbackArgs: {
        vendor,
        model,
        system,
        prompt,
        tools,
        maxSteps: clampedMaxSteps,
        temperature,
        runTrackedTool,
      },
    });
  }
}
