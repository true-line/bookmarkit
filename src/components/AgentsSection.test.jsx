import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { BUILTIN_AGENT_PROFILES } from "../tools/agentProfiles.js";
import AgentsSection from "./AgentsSection.jsx";

describe("AgentsSection (#400)", () => {
  it("renders default Spotlight agent selector and all built-in + custom profiles", () => {
    const onDefaultAgentIdChange = vi.fn();
    const onEditAgent = vi.fn();
    const onNewAgent = vi.fn();

    render(
      <AgentsSection
        profiles={[
          ...BUILTIN_AGENT_PROFILES,
          {
            id: "weekend-reader",
            name: "Weekend Reader",
            description: "Disabled custom agent",
            builtin: false,
            enabled: false,
            enabledToolsets: ["collection.read"],
            writePolicy: "read_only",
          },
        ]}
        defaultAgentId="assistant"
        onDefaultAgentIdChange={onDefaultAgentIdChange}
        onEditAgent={onEditAgent}
        onNewAgent={onNewAgent}
      />
    );

    const select = screen.getByLabelText("Default Spotlight agent");
    expect(select).toHaveValue("assistant");
    expect(screen.queryByRole("option", { name: "Weekend Reader" })).toBeNull();

    fireEvent.change(select, { target: { value: "librarian" } });
    expect(onDefaultAgentIdChange).toHaveBeenCalledWith("librarian");

    expect(screen.getAllByText("Researcher").length).toBeGreaterThanOrEqual(2);
    expect(screen.getByRole("button", { name: "Edit Researcher" })).toBeInTheDocument();
    expect(screen.getByText("Disabled")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Edit Librarian" }));
    expect(onEditAgent).toHaveBeenCalledWith(BUILTIN_AGENT_PROFILES[1]);

    fireEvent.click(screen.getByRole("button", { name: "New Agent" }));
    expect(onNewAgent).toHaveBeenCalledTimes(1);
  });
});
