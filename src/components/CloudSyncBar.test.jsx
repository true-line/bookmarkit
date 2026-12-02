import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import CloudSyncBar from "./CloudSyncBar.jsx";

describe("CloudSyncBar", () => {
  it("renders nothing when cloud sync is unconfigured, synced, paused, or sign-in", () => {
    const states = [
      null,
      { configured: false, status: "off" },
      { configured: true, status: "synced" },
      { configured: true, status: "paused" },
      { configured: true, status: "sign-in" },
    ];
    for (const cloudSync of states) {
      const { container, unmount } = render(<CloudSyncBar cloudSync={cloudSync} />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("renders nothing while signIn notice is active even if error status lingers", () => {
    const { container } = render(
      <CloudSyncBar
        cloudSync={{ configured: true, status: "error", error: "Session expired" }}
        signIn={{ status: "required", code: null, email: null }}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renders an indeterminate progress bar while starting", () => {
    render(<CloudSyncBar cloudSync={{ configured: true, status: "starting", progress: null }} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(screen.getByText(/Connecting to Cloud Sync/)).toBeInTheDocument();
    expect(document.querySelector(".ui-sweep-fill--indeterminate")).toBeInTheDocument();
  });

  it("renders determinate phase progress and counts during pulling, adopting, and pushing", () => {
    const { rerender } = render(
      <CloudSyncBar
        cloudSync={{
          configured: true,
          status: "syncing",
          progress: { phase: "pulling", done: 25, total: 100 },
        }}
      />
    );
    expect(screen.getByText(/Updating bookmarks from cloud/)).toBeInTheDocument();
    expect(screen.getByText("25 / 100")).toBeInTheDocument();
    const bar = screen.getByRole("progressbar", { name: /Updating bookmarks from cloud/ });
    expect(bar).toHaveAttribute("aria-valuenow", "25");
    expect(bar).toHaveAttribute("aria-valuemax", "100");
    expect(bar.firstElementChild.style.width).toBe("25%");

    rerender(
      <CloudSyncBar
        cloudSync={{
          configured: true,
          status: "syncing",
          progress: { phase: "adopting", done: 3, total: 6 },
        }}
      />
    );
    expect(screen.getByText(/Adopting cloud bookmarks/)).toBeInTheDocument();
    expect(screen.getByText("3 / 6")).toBeInTheDocument();
    expect(screen.getByRole("progressbar").firstElementChild.style.width).toBe("50%");

    rerender(
      <CloudSyncBar
        cloudSync={{
          configured: true,
          status: "syncing",
          progress: { phase: "pushing", done: 4, total: 8 },
        }}
      />
    );
    expect(screen.getByText(/Backing up bookmarks to cloud/)).toBeInTheDocument();
    expect(screen.getByText("4 / 8")).toBeInTheDocument();
  });

  it("renders an error banner with unknownError fallback and settings action button", () => {
    const onOpenSync = vi.fn();
    const { rerender } = render(
      <CloudSyncBar
        cloudSync={{
          configured: true,
          status: "error",
          error: "Permission denied",
        }}
        onOpenSync={onOpenSync}
      />
    );
    expect(screen.getByText(/Permission denied/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Sync settings" }));
    expect(onOpenSync).toHaveBeenCalledTimes(1);

    rerender(
      <CloudSyncBar
        cloudSync={{
          configured: true,
          status: "error",
          error: "",
        }}
        onOpenSync={onOpenSync}
      />
    );
    expect(screen.getByText(/Sync failed/)).toBeInTheDocument();
  });
});
