import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BUILTIN_AGENT_PROFILES } from "../tools/agentProfiles.js";
import { clearModelsCache } from "../llm/modelsCache.js";
import { WRITE_POLICIES } from "../tools/schema.js";
import AgentEditorModal from "./AgentEditorModal.jsx";

const { createLLM } = vi.hoisted(() => ({ createLLM: vi.fn() }));

vi.mock("../llm/index.js", async (importOriginal) => ({
  ...(await importOriginal()),
  createLLM,
}));

const installViewport = (isWide) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    query,
    matches: isWide,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};

describe("AgentEditorModal (#400)", () => {
  beforeEach(() => {
    installViewport(true);
    clearModelsCache();
    createLLM.mockReset().mockImplementation(() => ({
      listModels: async () => ["qwen2.5:7b", "llama3.2"],
    }));
  });

  afterEach(() => {
    delete window.matchMedia;
  });

  it("creates a custom profile, allows toolset + per-tool overrides, and omits credential inputs", () => {
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(<AgentEditorModal existingIds={["assistant"]} onSave={onSave} onClose={onClose} />);

    // Secrets stay strictly out of AgentEditorModal
    expect(screen.queryByLabelText(/API Key/i)).toBeNull();
    expect(screen.queryByLabelText(/Base URL/i)).toBeNull();

    const createBtn = screen.getByRole("button", { name: "Create Agent" });
    expect(createBtn).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Profile name"), {
      target: { value: "Reading Curator" },
    });
    expect(createBtn).toBeEnabled();

    fireEvent.click(screen.getByRole("button", { name: "Inspect tools" }));
    fireEvent.click(screen.getByLabelText(/bookmarks_get/i));
    fireEvent.click(screen.getByRole("radio", { name: /Read-Only/i }));
    fireEvent.change(screen.getByLabelText("Custom instructions"), {
      target: { value: "Prefer concise bullet summaries." },
    });

    fireEvent.click(createBtn);
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "reading-curator",
        name: "Reading Curator",
        builtin: false,
        providerOverride: null,
        modelOverride: null,
        disabledTools: ["bookmarks_get"],
        writePolicy: WRITE_POLICIES.READ_ONLY,
        customInstructions: "Prefer concise bullet summaries.",
      })
    );
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("reuses shared model listing cache when overriding to a ready provider and supports built-in reset", async () => {
    const onReset = vi.fn();
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <AgentEditorModal
        profile={BUILTIN_AGENT_PROFILES[0]}
        allProviderOptions={{ ollama: { baseUrl: "http://localhost:11434", model: "llama3.2" } }}
        defaultProvider="gemini"
        defaultProviderOptions={{ apiKey: "k-gemini" }}
        onSave={onSave}
        onReset={onReset}
        onClose={onClose}
      />
    );

    expect(screen.getByLabelText("Profile name")).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Inherit default provider & model/i));
    fireEvent.change(screen.getByLabelText("Override provider"), { target: { value: "ollama" } });

    await act(async () => {});
    expect(await screen.findByRole("option", { name: "qwen2.5:7b" })).toBeInTheDocument();
    const ollamaCalls = createLLM.mock.calls.filter(([provider]) => provider === "ollama");
    expect(ollamaCalls).toHaveLength(1);

    // Switching back to gemini and returning to ollama hits the 5-minute shared cache
    const callsBeforeSwitch = createLLM.mock.calls.length;
    fireEvent.change(screen.getByLabelText("Override provider"), { target: { value: "gemini" } });
    fireEvent.change(screen.getByLabelText("Override provider"), { target: { value: "ollama" } });
    await act(async () => {});
    expect(createLLM.mock.calls.length).toBe(callsBeforeSwitch);

    fireEvent.change(screen.getByLabelText("Override model"), { target: { value: "qwen2.5:7b" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Agent" }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        id: "assistant",
        providerOverride: "ollama",
        modelOverride: "qwen2.5:7b",
      })
    );

    fireEvent.click(screen.getByRole("button", { name: "Reset to defaults" }));
    expect(onReset).toHaveBeenCalledWith("assistant");
  });

  it("locks Researcher to Read-Only and renders full-page sheet chrome below lg", () => {
    installViewport(false);
    const onDelete = vi.fn();

    const { rerender } = render(
      <AgentEditorModal profile={BUILTIN_AGENT_PROFILES[3]} onSave={vi.fn()} onClose={vi.fn()} />
    );

    expect(screen.getByRole("dialog")).toHaveClass("ui-sheet");
    expect(screen.getByRole("radio", { name: /Read-Only/i })).toBeChecked();
    expect(screen.getByRole("radio", { name: /Review Changes First/i })).toBeDisabled();
    expect(screen.getByRole("radio", { name: /Apply Directly with Undo/i })).toBeDisabled();
    expect(screen.getByText("Built-in Researcher is locked to Read-Only.")).toBeInTheDocument();

    rerender(
      <AgentEditorModal
        profile={{
          id: "custom-one",
          name: "Custom One",
          builtin: false,
          enabled: true,
          enabledToolsets: ["collection.read"],
          disabledTools: [],
          writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
          maxSteps: 6,
        }}
        onDelete={onDelete}
        onClose={vi.fn()}
      />
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete Agent" }));
    expect(onDelete).toHaveBeenCalledWith("custom-one");
  });
});
