import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import AgentPlan from "./AgentPlan.jsx";
import { ERROR_CODES, errorResult, okResult } from "../tools/schema.js";

describe("AgentPlan (#255, #399)", () => {
  it("renders live running status with aria-live='polite' and triggers Stop", () => {
    const onCancel = vi.fn();
    render(
      <AgentPlan
        running
        agentName="Librarian"
        run={{ steps: [{ stepIndex: 0, toolName: "bookmarks_search", status: "ok" }] }}
        onCancel={onCancel}
      />
    );

    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toHaveTextContent("Librarian · Search bookmarks…");

    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });

  it("renders model replies safely as plain text with dir='auto' and no injected HTML", () => {
    const payload = '<img src="x" onerror="alert(1)" /><script>window.__xss=1</script>Hello';
    const { container } = render(
      <AgentPlan
        agentName="Researcher"
        run={{
          text: payload,
          steps: [],
          error: null,
          aborted: false,
          partial: false,
        }}
        onDismissRun={vi.fn()}
      />
    );

    const reply = screen.getByText(payload);
    expect(reply).toHaveAttribute("dir", "auto");
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector("script")).toBeNull();
  });

  it("toggles collapsible step traces with localized tool labels and outcome badges", () => {
    const onDismissRun = vi.fn();
    render(
      <AgentPlan
        agentName="Librarian"
        run={{
          text: "Organized 3 bookmarks.",
          steps: [
            { stepIndex: 0, toolName: "bookmarks_search", status: "ok", result: okResult({}) },
            {
              stepIndex: 1,
              toolName: "bookmarks_organize",
              status: "ok",
              result: okResult({ status: "proposed" }),
            },
            {
              stepIndex: 2,
              toolName: "bookmarks_delete",
              status: "denied",
              result: errorResult(ERROR_CODES.POLICY_DENIED, "Denied"),
            },
          ],
          error: null,
          aborted: false,
          partial: false,
        }}
        onDismissRun={onDismissRun}
      />
    );

    const toggle = screen.getByRole("button", { name: /3 steps/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Suggest organization")).toBeNull();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Search bookmarks")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.getByText("Suggest organization")).toBeInTheDocument();
    expect(screen.getByText("Staged for review")).toBeInTheDocument();
    expect(screen.getByText("Stage bookmark deletion")).toBeInTheDocument();
    expect(screen.getByText("Denied")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss agent response" }));
    expect(onDismissRun).toHaveBeenCalledTimes(1);
  });

  it("renders partial error and aborted states accurately", () => {
    const { rerender } = render(
      <AgentPlan
        agentName="Link Doctor"
        run={{
          text: "",
          steps: [{ stepIndex: 0, toolName: "links_check_single", status: "ok" }],
          error: { message: "Connection timed out." },
          partial: true,
          aborted: false,
        }}
      />
    );

    const status = screen.getByRole("status");
    expect(status).toHaveClass("ui-agent-plan--error");
    expect(status).toHaveTextContent("Stopped after an error; earlier steps already ran.");
    expect(status).toHaveTextContent("Connection timed out.");

    rerender(
      <AgentPlan
        agentName="Researcher"
        run={{
          text: "",
          steps: [],
          error: { message: "API key rejected." },
          partial: false,
          aborted: false,
        }}
        onDismissRun={vi.fn()}
      />
    );
    expect(screen.getByRole("status")).toHaveClass("ui-agent-plan--error");
    expect(screen.getByRole("status")).toHaveTextContent("API key rejected.");
    expect(screen.getByRole("button", { name: "Dismiss agent response" })).toBeInTheDocument();

    rerender(
      <AgentPlan
        agentName="Assistant"
        run={{ text: "", steps: [], error: null, partial: false, aborted: true }}
      />
    );
    expect(screen.getByRole("status")).toHaveTextContent("Stopped before completion.");
  });

  it("preserves legacy single/multi-step filter plans and offers independent Clear agent filter", () => {
    const onClearFilter = vi.fn();
    const { rerender } = render(
      <AgentPlan
        steps={[
          { action: "searchBookmarks", parameters: { searchTerm: "react" } },
          { action: "filterByRating", parameters: { minRating: 4 } },
        ]}
        onClearFilter={onClearFilter}
      />
    );

    expect(screen.getByText("Agent Plan:")).toBeInTheDocument();
    expect(screen.getByText("searchBookmarks")).toBeInTheDocument();
    expect(screen.getByText("filterByRating")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Clear agent filter" }));
    expect(onClearFilter).toHaveBeenCalledTimes(1);

    rerender(<AgentPlan steps={{ action: "Search failed" }} error />);
    expect(screen.getByRole("status")).toHaveClass("ui-agent-plan--error");
    expect(screen.getByRole("status")).toHaveTextContent("Agent Action: Search failed");
  });

  it("renders live prose, token usage pills, step details, and stepLimitReached note (#435)", () => {
    const { rerender } = render(
      <AgentPlan
        running
        agentName="Assistant"
        run={{
          progressText: "Filtering music and concert bookmarks…",
          usage: { inputTokens: 300, outputTokens: 45, totalTokens: 345 },
          steps: [],
        }}
      />
    );

    expect(screen.getByText("Filtering music and concert bookmarks…")).toBeInTheDocument();
    expect(screen.getByText("345 tokens")).toHaveAttribute("title", "300 in · 45 out");

    rerender(
      <AgentPlan
        agentName="Assistant"
        sessionUsage={{ inputTokens: 1000, outputTokens: 200, totalTokens: 1200 }}
        steps={[{ action: "matchIds", parameters: { ids: ["1", "2"], label: "Music" } }]}
        run={{
          text: "",
          progressNotes: ["Applied music topic filter."],
          stepLimitReached: true,
          usage: { inputTokens: 400, outputTokens: 100, totalTokens: 500 },
          steps: [
            {
              stepIndex: 0,
              toolName: "view_set_agent_filter",
              args: { ids: ["1", "2"], label: "Music" },
              status: "ok",
              result: okResult({ matchedCount: 2 }),
            },
          ],
          error: null,
          aborted: false,
          partial: false,
        }}
      />
    );

    expect(screen.getByText(/Reached the tool step limit before finishing/)).toBeInTheDocument();
    expect(screen.getByText("Applied music topic filter.")).toBeInTheDocument();
    expect(screen.getByText("500 tokens · Session: 1,200")).toHaveAttribute(
      "title",
      "400 in · 100 out · Session total: 1,200"
    );

    fireEvent.click(screen.getByRole("button", { name: /1 step/i }));
    expect(screen.getByText('"Music" · 2 shown')).toBeInTheDocument();
  });
});
