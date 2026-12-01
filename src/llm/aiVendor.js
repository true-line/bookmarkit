// #224: The AI SDK surface bookmarkit uses, behind one module edge.
//
// Static imports keep the SDK tree-shaken — this module only ever exposes the
// functions below, so the barrel's unused surface (streaming UI, speech,
// telemetry) does not reach the bundle. `llm/index.js` loads this
// module dynamically on the first generation call, so the vendor chunk costs
// nothing at startup and still ships in its shaken form. That laziness is a
// gate, not a hope: scripts/check-chunk-laziness.mjs (run by build:chrome)
// fails the build if the chunk becomes statically reachable from an entry
// again (#362).

import { generateText, Output, jsonSchema, tool, stepCountIs } from "ai";
import { createGoogleGenerativeAI } from "@ai-sdk/google";
import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

export const vendor = {
  generateText,
  Output,
  jsonSchema,
  tool,
  stepCountIs,
  createGoogleGenerativeAI,
  createOpenAI,
  createOpenAICompatible,
};
