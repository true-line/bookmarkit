// Multi-step Vercel AI SDK tool-calling runner (#398).
// Pure orchestration helper: receives the dynamically loaded `vendor` object
// from `llm/index.js` so `ai-vendor` is never statically reachable from entry
// points (`scripts/check-chunk-laziness.mjs`).

import { ERROR_CODES } from "../tools/schema.js";
import { MAX_TOTAL_CONTAINED_CHARS, containToolResult, wrapUntrustedText } from "./containment.js";

export { MAX_TOTAL_CONTAINED_CHARS, containToolResult, wrapUntrustedText };

export const AGENT_TIMEOUT_MS = 60000;
export const MIN_AGENT_STEPS = 1;
export const MAX_AGENT_STEPS = 12;

const TOOL_UNSUPPORTED_RE =
  /does not support (?:tools|function[_ ]?calling)|(?:tools?|function[_ ]?calling|tool[_ ]?use|tool[_ ]?choice) (?:is|are) not supported|tool[_ ]?calling[^.\n]*not supported|function[_ ]?calling[^.\n]*not supported|unknown parameter[^.\n]*tools|unsupported[^.\n]*tool/iu;

function clampStepLimit(maxSteps) {
  const n = Number(maxSteps);
  if (!Number.isFinite(n)) return 6;
  return Math.min(MAX_AGENT_STEPS, Math.max(MIN_AGENT_STEPS, Math.floor(n)));
}

function toNonNegInt(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : null;
}

/**
 * Normalize AI SDK token usage across providers/versions (`inputTokens`,
 * `outputTokens`, `totalTokens`). Returns null when no usage metrics exist.
 *
 * @param {unknown} raw
 * @returns {{ inputTokens: number, outputTokens: number, totalTokens: number }|null}
 */
export function normalizeUsage(raw) {
  if (!raw || typeof raw !== "object") return null;
  const input = toNonNegInt(raw.inputTokens);
  const output = toNonNegInt(raw.outputTokens);
  const explicitTotal = toNonNegInt(raw.totalTokens);
  if (input === null && output === null && explicitTotal === null) return null;
  const inputTokens = input ?? 0;
  const outputTokens = output ?? 0;
  const totalTokens = explicitTotal ?? inputTokens + outputTokens;
  return { inputTokens, outputTokens, totalTokens };
}

/**
 * Accumulate two usage snapshots into a single monotonic total.
 *
 * @param {object|null} leftRaw
 * @param {object|null} rightRaw
 * @returns {{ inputTokens: number, outputTokens: number, totalTokens: number }|null}
 */
export function sumUsage(leftRaw, rightRaw) {
  const left = normalizeUsage(leftRaw);
  const right = normalizeUsage(rightRaw);
  if (!left) return right;
  if (!right) return left;
  const inputTokens = left.inputTokens + right.inputTokens;
  const outputTokens = left.outputTokens + right.outputTokens;
  const totalTokens = Math.max(left.totalTokens + right.totalTokens, inputTokens + outputTokens);
  return { inputTokens, outputTokens, totalTokens };
}

function makeAbortError() {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function isAbortError(error, signal) {
  return Boolean(signal?.aborted || error?.name === "AbortError");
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
  const usage = normalizeUsage(res?.totalUsage) ?? normalizeUsage(res?.usage);
  return {
    text,
    steps: completedSteps,
    aborted,
    fallbackUsed: true,
    usage,
    stepLimitReached: false,
    progressNotes: [],
  };
}

async function tryRunFallback({
  error,
  hasTools,
  steps,
  signal,
  liveUsage,
  progressNotes,
  fallbackArgs,
}) {
  const completed = steps.filter(Boolean);
  if (!hasTools || completed.length > 0 || !isToolCallingUnsupportedError(error)) {
    throw error;
  }
  try {
    return await runFallbackSingleShot({ ...fallbackArgs, signal, steps });
  } catch (fallbackError) {
    if (isAbortError(fallbackError, signal)) {
      return {
        text: "",
        steps: steps.filter(Boolean),
        aborted: true,
        fallbackUsed: true,
        usage: liveUsage,
        stepLimitReached: false,
        progressNotes: [...progressNotes],
      };
    }
    throw fallbackError;
  }
}

function didHitStepLimit(res, hasTools, clampedMaxSteps, aborted) {
  if (!hasTools || aborted) return false;
  const sdkSteps = Array.isArray(res?.steps) ? res.steps : [];
  if (sdkSteps.length < clampedMaxSteps) return false;
  // Wait-free check: if the final allowed step emitted toolCalls, stepCountIs stopped the
  // loop before the model could inspect those results — even if that step emitted progress prose.
  const lastStep = sdkSteps[sdkSteps.length - 1];
  return Array.isArray(lastStep?.toolCalls) && lastStep.toolCalls.length > 0;
}

/**
 * Execute a multi-step agent turn via Vercel AI SDK `generateText` + `tools` +
 * `stepCountIs(maxSteps)`, automatically falling back to a dynamic single-shot
 * JSON tool plan when a local model rejects native tool calling.
 *
 * @param {object} params
 * @returns {Promise<{
 *   text: string,
 *   steps: object[],
 *   aborted: boolean,
 *   fallbackUsed: boolean,
 *   usage: { inputTokens: number, outputTokens: number, totalTokens: number }|null,
 *   stepLimitReached: boolean,
 *   progressNotes: string[],
 * }>}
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
  onProgress,
}) {
  const steps = [];
  const progressNotes = [];
  let liveUsage = null;
  if (signal?.aborted) {
    return {
      text: "",
      steps,
      aborted: true,
      fallbackUsed: false,
      usage: null,
      stepLimitReached: false,
      progressNotes,
    };
  }

  const clampedMaxSteps = clampStepLimit(maxSteps);
  const runTrackedTool = createStepExecutor({ executeTool, steps, signal, onStep });
  const hasTools = Array.isArray(tools) && tools.length > 0;
  const sdkTools = hasTools ? buildSdkTools(vendor, tools, runTrackedTool) : undefined;

  const handleStepFinish = (stepResult) => {
    const stepUsage = normalizeUsage(stepResult?.usage);
    if (stepUsage) liveUsage = sumUsage(liveUsage, stepUsage);
    const stepText = typeof stepResult?.text === "string" ? stepResult.text.trim() : "";
    if (stepText) progressNotes.push(stepText);
    if (!stepText && !stepUsage) return;
    try {
      onProgress?.({ text: stepText, usage: liveUsage });
    } catch {
      // UI listener errors must not abort agent execution.
    }
  };

  try {
    const res = await vendor.generateText({
      model,
      prompt,
      ...buildOptionalOptions({ signal, temperature, system }),
      ...(hasTools
        ? {
            tools: sdkTools,
            stopWhen: vendor.stepCountIs(clampedMaxSteps),
            onStepFinish: handleStepFinish,
          }
        : { onStepFinish: handleStepFinish }),
    });
    const aborted = Boolean(signal?.aborted);
    const finalUsage = normalizeUsage(res?.totalUsage) ?? normalizeUsage(res?.usage) ?? liveUsage;
    return {
      text: res?.text ?? "",
      steps: steps.filter(Boolean),
      aborted,
      fallbackUsed: false,
      usage: finalUsage,
      stepLimitReached: didHitStepLimit(res, hasTools, clampedMaxSteps, aborted),
      progressNotes: [...progressNotes],
    };
  } catch (error) {
    if (isAbortError(error, signal)) {
      return {
        text: "",
        steps: steps.filter(Boolean),
        aborted: true,
        fallbackUsed: false,
        usage: liveUsage,
        stepLimitReached: false,
        progressNotes: [...progressNotes],
      };
    }
    return tryRunFallback({
      error,
      hasTools,
      steps,
      signal,
      liveUsage,
      progressNotes,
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
