import { describe, expect, it } from "vitest";
import { createTranslator } from "../i18n/index.js";
import { ERROR_CODES, errorResult, okResult } from "../tools/schema.js";
import {
  classifyStepOutcome,
  formatFallbackToolName,
  formatRunningStatus,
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
});
