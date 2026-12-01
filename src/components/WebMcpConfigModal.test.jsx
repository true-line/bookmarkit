import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { WRITE_POLICIES } from "../tools/schema.js";
import WebMcpConfigModal from "./WebMcpConfigModal.jsx";

const installViewport = (isWide) => {
  window.matchMedia = vi.fn().mockImplementation((query) => ({
    query,
    matches: isWide,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
};

describe("WebMcpConfigModal (#400)", () => {
  beforeEach(() => {
    installViewport(true);
  });

  afterEach(() => {
    delete window.matchMedia;
  });

  it("defaults safely to read-only collection.read, surfaces trust callouts for elevated options, and allows inspect/toggle", () => {
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <WebMcpConfigModal
        webMcpToolsets={["collection.read"]}
        webMcpDisabledTools={[]}
        webMcpWritePolicy={WRITE_POLICIES.READ_ONLY}
        onSave={onSave}
        onClose={onClose}
      />
    );

    expect(screen.queryByText(/external browser agents on this tab/i)).toBeNull();
    expect(screen.getByText("Inspect registered tools (6)")).toBeInTheDocument();

    fireEvent.click(screen.getByLabelText(/Bookmarks Write/i));
    expect(screen.getByText(/external browser agents on this tab/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("radio", { name: /Apply Directly with Undo/i }));
    expect(
      screen.getByText(/Direct writes modify bookmarks or folders immediately/i)
    ).toBeVisible();

    fireEvent.click(screen.getByRole("button", { name: "Inspect tools" }));
    fireEvent.click(screen.getByLabelText(/bookmarks_delete/i));

    fireEvent.click(screen.getByRole("button", { name: "Save WebMCP Settings" }));
    expect(onSave).toHaveBeenCalledWith({
      webMcpToolsets: ["collection.read", "bookmarks.write"],
      webMcpDisabledTools: ["bookmarks_delete"],
      webMcpWritePolicy: WRITE_POLICIES.DIRECT_WITH_UNDO,
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("resets back to safe defaults and supports narrow sheet chrome", () => {
    installViewport(false);
    const onSave = vi.fn();

    render(
      <WebMcpConfigModal
        webMcpToolsets={["collection.read", "bookmarks.write"]}
        webMcpDisabledTools={["bookmarks_get"]}
        webMcpWritePolicy={WRITE_POLICIES.PROPOSE_ONLY}
        onSave={onSave}
        onClose={vi.fn()}
      />
    );

    expect(screen.getByRole("dialog")).toHaveClass("ui-sheet");
    fireEvent.click(screen.getByRole("button", { name: "Reset to safe defaults" }));
    fireEvent.click(screen.getByRole("button", { name: "Save WebMCP Settings" }));

    expect(onSave).toHaveBeenCalledWith({
      webMcpToolsets: ["collection.read"],
      webMcpDisabledTools: [],
      webMcpWritePolicy: WRITE_POLICIES.READ_ONLY,
    });
  });
});
