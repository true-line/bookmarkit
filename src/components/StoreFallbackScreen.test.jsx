import React from "react";
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import StoreFallbackScreen from "./StoreFallbackScreen.jsx";

describe("StoreFallbackScreen (#361, #409)", () => {
  it("instructs web users to install the Chrome extension", () => {
    render(<StoreFallbackScreen />);

    expect(screen.getByRole("heading", { name: "Chrome Extension Required" })).toBeInTheDocument();
    expect(
      screen.getByText(/BookmarkIt stores your collection directly in Chrome's bookmarks manager/u)
    ).toBeInTheDocument();

    const link = screen.getByRole("link", { name: "Install the extension" });
    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining("https://chromewebstore.google.com/detail/bookmarkit/")
    );
  });
});
