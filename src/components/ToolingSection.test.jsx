import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import ToolingSection from "./ToolingSection.jsx";

describe("ToolingSection (#400)", () => {
  it("shows unavailable state and disables controls when WebMCP is absent", () => {
    render(<ToolingSection webMcpAvailable={false} webMcpEnabled={false} />);

    expect(screen.getByText("Unavailable")).toBeInTheDocument();
    expect(screen.getByLabelText(/Enable WebMCP browser agent access/i)).toBeDisabled();
    expect(screen.getByRole("button", { name: "Configure WebMCP Tools…" })).toBeDisabled();
  });

  it("shows Off by default with Configure button disabled until opted in, then live tool count when active", () => {
    const onToggleEnabled = vi.fn();
    const onConfigure = vi.fn();

    const { rerender } = render(
      <ToolingSection
        webMcpAvailable
        webMcpEnabled={false}
        registeredToolCount={0}
        onToggleEnabled={onToggleEnabled}
        onConfigure={onConfigure}
      />
    );

    expect(screen.getByText("Off")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Configure WebMCP Tools…" })).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/Enable WebMCP browser agent access/i));
    expect(onToggleEnabled).toHaveBeenCalledWith(true);

    rerender(
      <ToolingSection
        webMcpAvailable
        webMcpEnabled
        registeredToolCount={6}
        onToggleEnabled={onToggleEnabled}
        onConfigure={onConfigure}
      />
    );

    expect(screen.getByText("Active · 6 tools registered on this tab")).toBeInTheDocument();
    const configure = screen.getByRole("button", { name: "Configure WebMCP Tools…" });
    expect(configure).toBeEnabled();
    fireEvent.click(configure);
    expect(onConfigure).toHaveBeenCalledTimes(1);
  });
});
