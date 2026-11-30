// Thin WebMCP adapter over the canonical tool registry (`src/tools/registry.js`).
//
// Tools resolve dynamically from the registry for surface="webmcp", respecting
// enabledToolsets, disabledTools, and writePolicy. By default only read-only
// `collection.read` tools are offered (off until user opt-in in Options).
//
// Unregistration rides the AbortSignal handed to `registerTool`.

import { defaultRegistry } from "../tools/registry.js";
import { SURFACES, WRITE_POLICIES } from "../tools/schema.js";

export const DEFAULT_WEBMCP_TOOLSETS = Object.freeze(["collection.read"]);
export const DEFAULT_WEBMCP_POLICY = WRITE_POLICIES.READ_ONLY;

/**
 * Whether this document exposes WebMCP (`document.modelContext`).
 */
export function isWebMcpSupported(doc) {
  const target = doc ?? (typeof document !== "undefined" ? document : null);
  return Boolean(target && "modelContext" in target && target.modelContext);
}

const fallbackControllerFor = (getList) => ({
  getBookmarks: () => getList?.() ?? [],
  getDisplayedBookmarks: () => getList?.() ?? [],
  getActiveStoreType: () => "unknown",
  getUiState: () => ({}),
});

/**
 * Register policy-filtered tools on `modelContext`.
 *
 * @param {object} params
 * @param {object} params.modelContext A `document.modelContext`.
 * @param {object} [params.controller] AppController instance (preferred).
 * @param {() => object[]} [params.getList] Legacy/minimal list getter when no controller is passed.
 * @param {object} [params.registry] Canonical ToolRegistry (defaults to `defaultRegistry`).
 * @param {string[]} [params.enabledToolsets]
 * @param {string[]} [params.disabledTools]
 * @param {string} [params.writePolicy]
 * @param {AbortSignal} [params.signal] Aborted to unregister every tool.
 * @returns {Promise<string[]>} Registered tool names.
 */
export async function registerWebMcpTools({
  modelContext,
  controller,
  getList,
  registry = defaultRegistry,
  enabledToolsets = DEFAULT_WEBMCP_TOOLSETS,
  disabledTools = [],
  writePolicy = DEFAULT_WEBMCP_POLICY,
  signal,
} = {}) {
  if (!modelContext || typeof modelContext.registerTool !== "function") {
    throw new Error("WebMCP is not available on this document.");
  }

  const resolvedController = controller ?? fallbackControllerFor(getList);
  const definitions = registry.resolveTools({
    surface: SURFACES.WEBMCP,
    enabledToolsets,
    disabledTools,
    writePolicy,
  });

  const registered = [];
  for (const def of definitions) {
    await modelContext.registerTool(
      {
        name: def.name,
        description: def.description,
        annotations: def.annotations,
        inputSchema: def.inputSchema,
        execute: (args = {}) =>
          registry.executeTool(def.name, args, {
            controller: resolvedController,
            surface: SURFACES.WEBMCP,
            enabledToolsets,
            disabledTools,
            writePolicy,
          }),
      },
      { signal }
    );
    registered.push(def.name);
  }
  return registered;
}
