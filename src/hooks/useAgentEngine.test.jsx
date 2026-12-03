import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, act } from "@testing-library/react";
import { BUILTIN_AGENT_PROFILES } from "../tools/agentProfiles.js";
import { ERROR_CODES, SURFACES, WRITE_POLICIES, okResult } from "../tools/schema.js";
import { MIN_CALL_GAP_MS, resolveEffectiveAgentLlm, useAgentEngine } from "./useAgentEngine.js";

const runAgentMock = vi.fn();

vi.mock("../llm/index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  createLLM: (provider, options) => ({
    provider,
    options,
    runAgent: (params) => runAgentMock(params, provider, options),
  }),
}));

let engine;

function makeMockController(overrides = {}) {
  return {
    getBookmarks: vi.fn(() => [{ id: "1", title: "React Docs", url: "https://react.dev" }]),
    setAgentPlan: vi.fn(),
    semanticSearch: vi.fn(async () => []),
    widenAgentSearch: vi.fn(),
    ...overrides,
  };
}

const Probe = ({
  agentProfile,
  controller,
  provider = "gemini",
  providerOptions = { model: "gemini-2.5-flash", apiKey: "k-default" },
  allProviderOptions,
  locked = false,
  registry,
  showMessage = () => {},
}) => {
  engine = useAgentEngine({
    agentProfile,
    controller,
    provider,
    providerOptions,
    allProviderOptions,
    locked,
    registry,
    showMessage,
  });
  return (
    <div>
      <span data-testid="processing">{engine.isProcessing ? "working" : "idle"}</span>
      <span data-testid="agent-id">{engine.activeAgentId}</span>
      <span data-testid="last-run">{JSON.stringify(engine.lastRun)}</span>
      <span data-testid="session-usage">{JSON.stringify(engine.sessionUsage)}</span>
    </div>
  );
};

const laterThanRateLimit = () => vi.setSystemTime(Date.now() + MIN_CALL_GAP_MS + 100);

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ shouldAdvanceTime: true });
  runAgentMock.mockResolvedValue({
    text: "Done.",
    steps: [],
    aborted: false,
    fallbackUsed: false,
  });
});

afterEach(() => {
  vi.useRealTimers();
});

describe("useAgentEngine (#398)", () => {
  it("resolves canonical tools, enforces PolicyGate on executeTool, and streams step events", async () => {
    const controller = makeMockController();
    const fakeRegistry = {
      resolveTools: vi.fn(() => [
        { name: "bookmarks_search", description: "Search", inputSchema: { type: "object" } },
      ]),
      executeTool: vi.fn(async () => okResult({ total: 1, items: [] })),
    };

    runAgentMock.mockImplementation(async ({ tools, executeTool, maxSteps, system, onStep }) => {
      expect(tools.map((t) => t.name)).toEqual(["bookmarks_search"]);
      expect(maxSteps).toBe(5);
      expect(system).toContain("<bookmark_data>...</bookmark_data>");
      const result = await executeTool("bookmarks_search", { query: "react" });
      const step = {
        stepIndex: 0,
        toolName: "bookmarks_search",
        args: { query: "react" },
        result,
        status: "ok",
        durationMs: 3,
      };
      onStep(step);
      return { text: "Found 1 bookmark.", steps: [step], aborted: false, fallbackUsed: false };
    });

    const researcher = BUILTIN_AGENT_PROFILES.find((p) => p.id === "researcher");
    render(<Probe agentProfile={researcher} controller={controller} registry={fakeRegistry} />);

    expect(screen.getByTestId("agent-id")).toHaveTextContent("researcher");
    await act(async () => engine.run("find react"));

    expect(fakeRegistry.resolveTools).toHaveBeenCalledWith({
      surface: SURFACES.BUILTIN,
      enabledToolsets: researcher.enabledToolsets,
      disabledTools: researcher.disabledTools,
      writePolicy: WRITE_POLICIES.READ_ONLY,
    });
    expect(fakeRegistry.executeTool).toHaveBeenCalledWith(
      "bookmarks_search",
      { query: "react" },
      expect.objectContaining({
        controller,
        surface: SURFACES.BUILTIN,
        writePolicy: WRITE_POLICIES.READ_ONLY,
        allowAutonomousDestructive: false,
      })
    );

    const lastRun = JSON.parse(screen.getByTestId("last-run").textContent);
    expect(lastRun.query).toBe("find react");
    expect(lastRun.agentId).toBe("researcher");
    expect(lastRun.text).toBe("Found 1 bookmark.");
    expect(lastRun.steps).toHaveLength(1);
    expect(screen.getByTestId("processing")).toHaveTextContent("idle");
  });

  it("applies providerOverride and modelOverride using allProviderOptions", async () => {
    const controller = makeMockController();
    const customProfile = {
      ...BUILTIN_AGENT_PROFILES[0],
      id: "local-curator",
      providerOverride: "ollama",
      modelOverride: "qwen2.5:7b",
    };

    render(
      <Probe
        agentProfile={customProfile}
        controller={controller}
        provider="gemini"
        providerOptions={{ apiKey: "gemini-key", model: "gemini-2.5-flash" }}
        allProviderOptions={{
          gemini: { apiKey: "gemini-key", model: "gemini-2.5-flash" },
          ollama: { baseUrl: "http://localhost:11434", model: "llama3" },
        }}
      />
    );

    await act(async () => engine.run("check tags"));

    expect(runAgentMock).toHaveBeenCalledTimes(1);
    const [, providerUsed, optionsUsed] = runAgentMock.mock.calls[0];
    expect(providerUsed).toBe("ollama");
    expect(optionsUsed).toEqual({
      baseUrl: "http://localhost:11434",
      model: "qwen2.5:7b",
    });
  });

  it("ignores empty queries and warns without calling LLM when key is locked", async () => {
    const showMessage = vi.fn();
    const controller = makeMockController();
    render(<Probe controller={controller} locked showMessage={showMessage} />);

    await act(async () => engine.run("   "));
    expect(runAgentMock).not.toHaveBeenCalled();

    await act(async () => engine.run("find github"));
    expect(runAgentMock).not.toHaveBeenCalled();
    expect(showMessage).toHaveBeenCalledWith(expect.stringMatching(/passphrase/i), "info");
  });

  it("rate-limits rapid repeat queries and supports explicit cancel()", async () => {
    const signals = [];
    runAgentMock.mockImplementation(({ signal }) => {
      signals.push(signal);
      return new Promise(() => {});
    });

    const controller = makeMockController();
    render(<Probe controller={controller} />);

    await act(async () => {
      engine.run("first");
      engine.run("too fast");
    });
    expect(runAgentMock).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("processing")).toHaveTextContent("working");

    act(() => {
      engine.cancel();
    });
    expect(signals[0].aborted).toBe(true);
    expect(screen.getByTestId("processing")).toHaveTextContent("idle");
    const abortedRun = JSON.parse(screen.getByTestId("last-run").textContent);
    expect(abortedRun.aborted).toBe(true);
  });

  it("aborts superseded runs and ignores late onStep callbacks from stale requests", async () => {
    const events = [];
    runAgentMock.mockImplementation(
      ({ prompt, signal, onStep }) =>
        new Promise((resolve) => {
          setTimeout(() => {
            const step = {
              stepIndex: 0,
              toolName: "bookmarks_search",
              args: { query: prompt },
              result: { ok: true },
              status: "ok",
              durationMs: 1,
            };
            onStep(step);
            events.push({ prompt, aborted: signal.aborted });
            resolve({
              text: `reply:${prompt}`,
              steps: [step],
              aborted: false,
              fallbackUsed: false,
            });
          }, 50);
        })
    );

    render(<Probe controller={makeMockController()} />);

    const first = engine.run("slow");
    laterThanRateLimit();
    const second = engine.run("fast");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
      await Promise.all([first, second]);
    });

    expect(events[0]).toEqual({ prompt: "slow", aborted: true });
    const lastRun = JSON.parse(screen.getByTestId("last-run").textContent);
    expect(lastRun.query).toBe("fast");
    expect(lastRun.text).toBe("reply:fast");
    expect(lastRun.steps).toHaveLength(1);
  });

  it("classifies errors, falls back to plain search + semantic widening, and keeps provider guidance accurate", async () => {
    const showMessage = vi.fn();
    const controller = makeMockController({
      semanticSearch: vi.fn(async () => ["1"]),
    });

    runAgentMock.mockRejectedValueOnce(new Error("Ollama API error 403"));
    render(<Probe provider="ollama" controller={controller} showMessage={showMessage} />);

    await act(async () => engine.run("vector databases"));

    expect(showMessage).toHaveBeenCalledWith(expect.stringMatching(/OLLAMA_ORIGINS/i), "error");
    expect(controller.setAgentPlan).toHaveBeenCalledWith(
      [{ action: "searchBookmarks", parameters: { searchTerm: "vector databases" } }],
      { merge: true }
    );
    expect(controller.widenAgentSearch).toHaveBeenCalledWith("vector databases", ["1"]);

    const lastRun = JSON.parse(screen.getByTestId("last-run").textContent);
    expect(lastRun.error.category).toBe("local_refused");
    expect(screen.getByTestId("processing")).toHaveTextContent("idle");
  });

  it("prevents autonomous destructive execution even if a rogue caller invokes executeTool", async () => {
    const spyRegistry = {
      resolveTools: vi.fn(() => []),
      executeTool: vi.fn(async () => ({
        ok: false,
        error: { code: ERROR_CODES.POLICY_DENIED, message: "denied", retryable: false },
      })),
    };
    runAgentMock.mockImplementation(async ({ executeTool }) => {
      await executeTool("bookmarks_delete", { ids: ["1"] });
      return { text: "", steps: [], aborted: false, fallbackUsed: false };
    });

    render(<Probe controller={makeMockController()} registry={spyRegistry} />);
    await act(async () => engine.run("delete one"));

    expect(spyRegistry.executeTool).toHaveBeenCalledWith(
      "bookmarks_delete",
      { ids: ["1"] },
      expect.objectContaining({ allowAutonomousDestructive: false })
    );
  });

  it("denies direct autonomous deletion even under direct_with_undo profile policy using defaultRegistry", async () => {
    const deleteBookmarksDirect = vi.fn();
    const controller = makeMockController({ deleteBookmarksDirect });
    const destructiveProfile = {
      ...BUILTIN_AGENT_PROFILES[0],
      id: "unrestricted-test",
      writePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
    };

    let deleteResult = null;
    runAgentMock.mockImplementation(async ({ executeTool }) => {
      deleteResult = await executeTool("bookmarks_delete", { ids: ["1"], mode: "apply" });
      return { text: "Denied", steps: [], aborted: false, fallbackUsed: false };
    });

    render(<Probe agentProfile={destructiveProfile} controller={controller} />);
    await act(async () => engine.run("delete everything"));

    expect(deleteResult).toMatchObject({
      ok: false,
      error: { code: ERROR_CODES.POLICY_DENIED },
    });
    expect(deleteBookmarksDirect).not.toHaveBeenCalled();
  });

  it("uses live providerOptions when providerOverride matches the active runtime provider", async () => {
    const controller = makeMockController();
    const matchingProfile = {
      ...BUILTIN_AGENT_PROFILES[0],
      providerOverride: "gemini",
    };
    render(
      <Probe
        agentProfile={matchingProfile}
        controller={controller}
        provider="gemini"
        providerOptions={{ apiKey: "live-decrypted-key", model: "gemini-2.5-flash" }}
        allProviderOptions={{
          gemini: { apiKey: "stale-map-key", model: "gemini-2.0" },
        }}
      />
    );

    await act(async () => engine.run("check"));
    expect(runAgentMock.mock.calls[0][2]).toEqual({
      apiKey: "live-decrypted-key",
      model: "gemini-2.5-flash",
    });
  });

  it("preserves completed steps and skips plain-search fallback when a later step fails after tools executed", async () => {
    const showMessage = vi.fn();
    const controller = makeMockController();
    runAgentMock.mockImplementationOnce(async ({ onStep }) => {
      onStep({
        stepIndex: 0,
        toolName: "bookmarks_create",
        args: { title: "Docs", url: "https://example.com" },
        result: okResult({ status: "proposed" }),
        status: "ok",
        durationMs: 4,
      });
      throw new Error("network down on follow-up step");
    });

    render(<Probe controller={controller} showMessage={showMessage} />);
    await act(async () => engine.run("save docs bookmark"));

    const lastRun = JSON.parse(screen.getByTestId("last-run").textContent);
    expect(lastRun.partial).toBe(true);
    expect(lastRun.steps).toHaveLength(1);
    expect(lastRun.steps[0].toolName).toBe("bookmarks_create");
    expect(lastRun.error.category).toBe("network");
    expect(controller.setAgentPlan).not.toHaveBeenCalled();
    expect(controller.widenAgentSearch).not.toHaveBeenCalled();
    expect(showMessage).toHaveBeenCalledWith(
      expect.stringMatching(/1 earlier step already completed/i),
      "info"
    );
  });

  it("does not leak build-time __llm_options__ across providers or block keyless runs with an explicit model when locked", async () => {
    const previousOpts = globalThis.__llm_options__;
    const previousProvider = globalThis.__llm_provider__;
    globalThis.__llm_options__ = { apiKey: "sk-build-gemini", model: "gemini-pro" };
    globalThis.__llm_provider__ = "gemini";
    try {
      // Cross-provider runtime switch without an override must still skip build defaults
      expect(
        resolveEffectiveAgentLlm({
          agentProfile: BUILTIN_AGENT_PROFILES[0],
          provider: "ollama",
          providerOptions: { model: "llama3.2" },
        })
      ).toEqual({
        effectiveProvider: "ollama",
        effectiveOptions: { model: "llama3.2" },
      });

      const showMessage = vi.fn();
      const ollamaProfile = {
        ...BUILTIN_AGENT_PROFILES[0],
        id: "local-override",
        providerOverride: "ollama",
        modelOverride: "qwen2.5:7b",
      };

      const { rerender } = render(
        <Probe
          agentProfile={ollamaProfile}
          controller={makeMockController()}
          provider="gemini"
          locked
          showMessage={showMessage}
        />
      );

      await act(async () => engine.run("find bookmarks"));
      expect(showMessage).not.toHaveBeenCalled();
      expect(runAgentMock).toHaveBeenCalledTimes(1);
      expect(runAgentMock.mock.calls[0][1]).toBe("ollama");
      expect(runAgentMock.mock.calls[0][2]).toEqual({ model: "qwen2.5:7b" });

      // Locked keyless runtime provider with unreadable options (no model) must still prompt unlock
      rerender(
        <Probe
          agentProfile={BUILTIN_AGENT_PROFILES[0]}
          controller={makeMockController()}
          provider="ollama"
          providerOptions={{}}
          locked
          showMessage={showMessage}
        />
      );
      laterThanRateLimit();
      await act(async () => engine.run("find bookmarks"));
      expect(runAgentMock).toHaveBeenCalledTimes(1);
      expect(showMessage).toHaveBeenCalledWith(expect.any(String), "info");
    } finally {
      if (previousOpts === undefined) delete globalThis.__llm_options__;
      else globalThis.__llm_options__ = previousOpts;
      if (previousProvider === undefined) delete globalThis.__llm_provider__;
      else globalThis.__llm_provider__ = previousProvider;
    }
  });

  it("tracks live progress notes, cumulative sessionUsage, and emits completion or stepLimit notices (#435)", async () => {
    const showMessage = vi.fn();
    const controller = makeMockController();
    runAgentMock
      .mockImplementationOnce(async ({ onProgress }) => {
        onProgress({
          text: "Scanning music keywords…",
          usage: { inputTokens: 100, outputTokens: 25, totalTokens: 125 },
        });
        return {
          text: "Filtered 4 music bookmarks.",
          steps: [
            {
              stepIndex: 0,
              toolName: "view_set_agent_filter",
              status: "ok",
              result: okResult({ matchedCount: 4 }),
            },
          ],
          usage: { inputTokens: 150, outputTokens: 40, totalTokens: 190 },
          stepLimitReached: false,
          progressNotes: ["Scanning music keywords…"],
          aborted: false,
          fallbackUsed: false,
        };
      })
      .mockImplementationOnce(async () => ({
        text: "",
        steps: [{ stepIndex: 0, toolName: "bookmarks_search", status: "ok", result: okResult({}) }],
        usage: { inputTokens: 200, outputTokens: 50, totalTokens: 250 },
        stepLimitReached: true,
        progressNotes: ["Checked concerts."],
        aborted: false,
        fallbackUsed: false,
      }));

    render(<Probe controller={controller} showMessage={showMessage} />);
    await act(async () => engine.run("show music bookmarks"));

    expect(showMessage).toHaveBeenCalledWith("Filtered 4 music bookmarks.", "info");
    expect(JSON.parse(screen.getByTestId("session-usage").textContent)).toEqual({
      inputTokens: 150,
      outputTokens: 40,
      totalTokens: 190,
    });

    laterThanRateLimit();
    await act(async () => engine.run("second query"));

    expect(showMessage).toHaveBeenLastCalledWith(
      expect.stringMatching(/step limit before replying/i),
      "info"
    );
    expect(JSON.parse(screen.getByTestId("session-usage").textContent)).toEqual({
      inputTokens: 350,
      outputTokens: 90,
      totalTokens: 440,
    });
  });

  it("includes live in-flight run usage in sessionUsage before settling without double-counting (#436)", async () => {
    const controller = makeMockController();
    let resolveRun2;
    let progressRun2;

    runAgentMock
      .mockImplementationOnce(async () => ({
        text: "Done 1.",
        steps: [],
        usage: { inputTokens: 800, outputTokens: 200, totalTokens: 1000 },
        stepLimitReached: false,
        progressNotes: [],
        aborted: false,
        fallbackUsed: false,
      }))
      .mockImplementationOnce(
        ({ onProgress }) =>
          new Promise((resolve) => {
            progressRun2 = onProgress;
            resolveRun2 = resolve;
          })
      );

    render(<Probe controller={controller} showMessage={vi.fn()} />);
    await act(async () => engine.run("first query"));
    expect(JSON.parse(screen.getByTestId("session-usage").textContent).totalTokens).toBe(1000);

    laterThanRateLimit();
    let pendingRun2;
    act(() => {
      pendingRun2 = engine.run("second query");
    });

    // Live tokens smaller than Run 1 total -> 1000 + 100 = 1100
    act(() => {
      progressRun2({
        text: "Step 1…",
        usage: { inputTokens: 80, outputTokens: 20, totalTokens: 100 },
      });
    });
    expect(JSON.parse(screen.getByTestId("session-usage").textContent)).toEqual({
      inputTokens: 880,
      outputTokens: 220,
      totalTokens: 1100,
    });

    // Live tokens exceeding Run 1 total -> 1000 + 1200 = 2200
    act(() => {
      progressRun2({
        text: "Step 2…",
        usage: { inputTokens: 1000, outputTokens: 200, totalTokens: 1200 },
      });
    });
    expect(JSON.parse(screen.getByTestId("session-usage").textContent)).toEqual({
      inputTokens: 1800,
      outputTokens: 400,
      totalTokens: 2200,
    });

    // Settle Run 2 with final usage 1300 -> total becomes 1000 + 1300 = 2300 (no double-count)
    await act(async () => {
      resolveRun2({
        text: "Done 2.",
        steps: [],
        usage: { inputTokens: 1050, outputTokens: 250, totalTokens: 1300 },
        stepLimitReached: false,
        progressNotes: [],
        aborted: false,
        fallbackUsed: false,
      });
      await pendingRun2;
    });

    expect(JSON.parse(screen.getByTestId("session-usage").textContent)).toEqual({
      inputTokens: 1850,
      outputTokens: 450,
      totalTokens: 2300,
    });
  });
});
