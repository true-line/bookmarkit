import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.js";
import { ERROR_CODES, errorResult, okResult } from "../tools/schema.js";
import {
  classifyStepOutcome,
  formatFallbackToolName,
  formatRunningStatus,
  formatStepDetail,
  formatTokenSummary,
  hasVisibleRunContent,
  resolveToolLabel,
} from "./agentSteps.js";

const t = createTranslator("en");

describe("utils/agentSteps (#399)", () => {
  it("classifies step outcomes consistently", () => {
    expect(classifyStepOutcome({ status: "ok", result: okResult({ total: 2 }) })).toBe("ok");
    expect(
      classifyStepOutcome({ status: "ok", result: okResult({ status: "proposed", count: 1 }) })
    ).toBe("proposed");
    expect(classifyStepOutcome({ status: "ok", result: okResult({ staged: true }) })).toBe(
      "proposed"
    );
    expect(classifyStepOutcome({ status: "ok", result: okResult({ status: "skipped" }) })).toBe(
      "skipped"
    );
    expect(classifyStepOutcome({ status: "ok", result: okResult({ status: "noop" }) })).toBe(
      "skipped"
    );
    expect(classifyStepOutcome({ status: "denied" })).toBe("denied");
    expect(
      classifyStepOutcome({
        status: "error",
        result: errorResult(ERROR_CODES.EXECUTION_ERROR, "boom"),
      })
    ).toBe("error");
    expect(classifyStepOutcome({ result: { ok: false } })).toBe("error");
  });

  it("resolves known tool labels from i18n and formats unknown tool identifiers safely", () => {
    expect(resolveToolLabel("bookmarks_search", t)).toBe("Search bookmarks");
    expect(resolveToolLabel("bookmarks_organize", t)).toBe("Suggest organization");
    expect(resolveToolLabel("future_custom_tool", t)).toBe("Future custom tool");
    expect(formatFallbackToolName("links_custom__check")).toBe("Links custom check");
    expect(resolveToolLabel("", t)).toBe("");
  });

  it("formats live running status with or without steps and agent name", () => {
    expect(formatRunningStatus("Librarian", { steps: [] }, t)).toBe("Librarian is working…");
    expect(formatRunningStatus("Librarian", { steps: [{ toolName: "bookmarks_search" }] }, t)).toBe(
      "Librarian · Search bookmarks…"
    );
    expect(formatRunningStatus("", null, t)).toBe("Working…");
  });

  it("formats step details, token summaries, and live/limit visibility (#435)", () => {
    expect(
      formatStepDetail(
        {
          toolName: "bookmarks_search",
          args: { anyQueries: ["music", "concert", "guitar", "piano"] },
          result: okResult({ total: 7 }),
        },
        t
      )
    ).toBe("[music, concert, guitar +1] · 7 matches");

    expect(
      formatStepDetail(
        {
          toolName: "view_set_agent_filter",
          args: { ids: ["1", "2"], label: "Music picks" },
          result: okResult({ matchedCount: 2 }),
        },
        t
      )
    ).toBe('"Music picks" · 2 shown');

    expect(
      formatTokenSummary(
        { inputTokens: 800, outputTokens: 200, totalTokens: 1000 },
        { inputTokens: 1800, outputTokens: 400, totalTokens: 2200 },
        t
      )
    ).toEqual({
      label: "1,000 tokens",
      sessionLabel: "Session: 2,200",
      tooltip: "800 in · 200 out · Session total: 2,200",
    });

    expect(hasVisibleRunContent({ progressText: "Checking concerts…" })).toBe(true);
    expect(hasVisibleRunContent({ stepLimitReached: true })).toBe(true);
  });
});
