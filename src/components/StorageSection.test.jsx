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

  it("names the connected Firebase project in the pill and offers pause/resume", () => {
    const onEnableSync = vi.fn();
    const onDisableSync = vi.fn();
    const { rerender } = render(
      <StorageSection
        activeStore={{ type: "local" }}
        cloudSync={{
          configured: true,
          enabled: true,
          status: "synced",
          projectId: "my-bookmarks-app",
        }}
        onEnableSync={onEnableSync}
        onDisableSync={onDisableSync}
        onConfigure={() => {}}
      />
    );

    expect(screen.getByText("Cloud Sync · my-bookmarks-app")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pause sync" }));
    expect(onDisableSync).toHaveBeenCalledTimes(1);

    rerender(
      <StorageSection
        activeStore={{ type: "local" }}
        cloudSync={{
          configured: true,
          enabled: false,
          status: "paused",
          projectId: "my-bookmarks-app",
        }}
        onEnableSync={onEnableSync}
        onDisableSync={onDisableSync}
        onConfigure={() => {}}
      />
    );
    expect(screen.getByText("Sync paused · my-bookmarks-app")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Resume sync" }));
    expect(onEnableSync).toHaveBeenCalledTimes(1);
  });

  it("shows a sign-in pill and hides pause/resume when cloud sync awaits sign-in", () => {
    render(
      <StorageSection
        activeStore={{ type: "local" }}
        cloudSync={{
          configured: true,
          enabled: true,
          status: "sign-in",
          projectId: "my-bookmarks-app",
        }}
        signIn={{ status: "required", email: null }}
        onConfigure={() => {}}
      />
    );

    expect(screen.getByText("Sign-in needed · my-bookmarks-app")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Pause sync" })).not.toBeInTheDocument();
  });

  it("opens the wizard from the launcher", () => {
    const onConfigure = vi.fn();
    render(<StorageSection activeStore={{ type: "local" }} onConfigure={onConfigure} />);

    fireEvent.click(screen.getByRole("button", { name: "Configure Firebase Sync" }));
    expect(onConfigure).toHaveBeenCalled();
  });
});
