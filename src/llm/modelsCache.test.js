import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearModelsCache,
  fetchCachedModels,
  resolveScopedProviderOptions,
} from "./modelsCache.js";

const { createLLM } = vi.hoisted(() => ({ createLLM: vi.fn() }));

vi.mock("./index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  createLLM,
}));

describe("llm/modelsCache (#400)", () => {
  const originalProvider = globalThis.__llm_provider__;
  const originalOptions = globalThis.__llm_options__;

  beforeEach(() => {
    clearModelsCache();
    createLLM.mockReset().mockImplementation(() => ({
      listModels: async () => ["gpt-4.1-mini"],
    }));
  });

  afterEach(() => {
    if (originalProvider === undefined) delete globalThis.__llm_provider__;
    else globalThis.__llm_provider__ = originalProvider;
    if (originalOptions === undefined) delete globalThis.__llm_options__;
    else globalThis.__llm_options__ = originalOptions;
  });

  it("never leaks build-time credentials across provider boundaries", async () => {
    globalThis.__llm_provider__ = "gemini";
    globalThis.__llm_options__ = {
      apiKey: "build-gemini-secret",
      baseUrl: "https://gemini-proxy.example",
    };

    expect(resolveScopedProviderOptions("openai", {})).toEqual({});
    const skippedRes = await fetchCachedModels("openai", {});
    expect(skippedRes).toEqual({ models: [], skipped: true });
    expect(createLLM).not.toHaveBeenCalled();

    const geminiOptions = resolveScopedProviderOptions("gemini", {});
    expect(geminiOptions.apiKey).toBe("build-gemini-secret");

    const loadedRes = await fetchCachedModels("gemini", {});
    expect(loadedRes).toEqual({ models: ["gpt-4.1-mini"], skipped: false });
    expect(createLLM).toHaveBeenCalledTimes(1);
  });
});
