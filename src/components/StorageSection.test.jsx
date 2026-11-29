import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import StorageSection from "./StorageSection.jsx";

// #360 requirement 1: the Options dialog's Storage section — the active store
// as a pill, and the launcher that opens the wizard page.

describe("StorageSection (#360)", () => {
  it("names the default local store in the pill", () => {
    render(<StorageSection activeStore={{ type: "local" }} onConfigure={() => {}} />);

    expect(screen.getByText("Storage & Firebase Sync")).toBeInTheDocument();
    expect(screen.getByText("Local Browser DB")).toBeInTheDocument();
  });

  it("names the connected Firebase project in the pill", () => {
    render(
      <StorageSection
        activeStore={{ type: "firebase", projectId: "my-bookmarks-app" }}
        onConfigure={() => {}}
      />
    );

    expect(screen.getByText("Firebase · my-bookmarks-app")).toBeInTheDocument();
  });

  it("opens the wizard from the launcher", () => {
    const onConfigure = vi.fn();
    render(<StorageSection activeStore={{ type: "local" }} onConfigure={onConfigure} />);

    fireEvent.click(screen.getByRole("button", { name: "Configure Firebase Sync" }));
    expect(onConfigure).toHaveBeenCalled();
  });
});
