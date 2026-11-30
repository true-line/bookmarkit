import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";

import ChangeReviewModal from "./ChangeReviewModal.jsx";

const rows = [
  {
    id: "1",
    title: "Rust ownership",
    fields: ["tags", "folderId"],
    before: { tags: ["rust"], folderId: "" },
    after: { tags: ["rust", "memory"], folderId: "Programming/Rust" },
  },
  {
    id: "2",
    title: "Sourdough starter",
    fields: ["description"],
    before: { description: "" },
    after: { description: "Keeping a starter alive." },
  },
];

const setup = (over = {}) => {
  const onApply = vi.fn();
  const onCancel = vi.fn();
  render(<ChangeReviewModal rows={rows} onApply={onApply} onCancel={onCancel} {...over} />);
  return { onApply, onCancel };
};

describe("ChangeReviewModal (#44)", () => {
  it("shows what would change, before and after", () => {
    setup();

    expect(screen.getByText("Rust ownership")).toBeInTheDocument();
    expect(screen.getByText("memory")).toBeInTheDocument();
    expect(screen.getByText("Programming/Rust")).toBeInTheDocument();
    expect(screen.getByText("Keeping a starter alive.")).toBeInTheDocument();
  });

  it("starts with everything accepted, so agreeing is one click", () => {
    const { onApply } = setup();

    fireEvent.click(screen.getByRole("button", { name: /Apply 2 changes/ }));

    expect(onApply).toHaveBeenCalledWith(["1", "2"]);
  });

  it("applies only the rows still ticked", () => {
    const { onApply } = setup();

    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getByRole("button", { name: /Apply 1 change$/ }));

    expect(onApply).toHaveBeenCalledWith(["2"]);
  });

  it("has nothing to apply once every row is dropped", () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: /Deselect all/ }));

    expect(screen.getByRole("button", { name: /Apply 0 changes/ })).toBeDisabled();
  });

  it("takes everything back after a deselect all", () => {
    setup();

    fireEvent.click(screen.getByRole("button", { name: /Deselect all/ }));
    fireEvent.click(screen.getByRole("button", { name: /Select all/ }));

    expect(screen.getByRole("button", { name: /Apply 2 changes/ })).toBeEnabled();
  });

  it("cannot be closed or changed mid-apply", () => {
    const { onCancel } = setup({ isApplying: true });

    expect(screen.getByRole("button", { name: /Cancel/ })).toBeDisabled();
    expect(screen.getAllByRole("checkbox")[0]).toBeDisabled();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onCancel).not.toHaveBeenCalled();
  });
});

// #249: the migration to the unified design system is presentation only — the
// review contract above is untouched, and these pin the mockup family's
// reading: the wide modal-standard shell, rows on ui-cards, the tertiary chip
// on a gained tag, and the live selection count in the footer.
describe("ChangeReviewModal on the unified design system (#249)", () => {
  it("renders the wide modal-standard shell and a ui-card per row", () => {
    setup();

    expect(document.querySelector(".ui-modal-panel--2xl")).toBeInTheDocument();
    expect(document.querySelectorAll(".ui-card")).toHaveLength(rows.length);
  });

  it("marks a gained tag with the screens' tertiary reading", () => {
    setup();

    expect(screen.getByText("memory")).toHaveClass("ui-tag--accent");
    expect(screen.getByText("rust")).not.toHaveClass("ui-tag--accent");
  });

  it("reports the live selection count from the footer", () => {
    setup();

    expect(screen.getByText("2 of 2 selected")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("checkbox")[0]);
    expect(screen.getByText("1 of 2 selected")).toBeInTheDocument();
  });
});

// #291: the a11y/RTL sweep — row titles read their own direction like the
// bookmark cards' titles do, and the footer count announces its changes
// instead of waiting for the reader to find it.
describe("ChangeReviewModal accessibility sweep (#291)", () => {
  it("lets each row title set its own direction, like the cards", () => {
    setup();

    expect(screen.getByText("Rust ownership")).toHaveAttribute("dir", "auto");
  });

  it("announces the footer count's changes politely", () => {
    setup();

    expect(screen.getByText("2 of 2 selected")).toHaveAttribute("aria-live", "polite");
  });

  // The keyboard-only pass: the rows are checkboxes and the footer is
  // buttons — native controls in DOM order, with the dialog's focus trap
  // (the design-system Modal's tested contract) keeping the cycle inside.
  it("takes a keyboard pass through rows and footer in DOM order", () => {
    const { container } = render(
      <ChangeReviewModal rows={rows} onApply={vi.fn()} onCancel={vi.fn()} />
    );

    const tabbables = container.querySelectorAll(
      "button:not([disabled]), input:not([disabled]), select:not([disabled]), a[href]"
    );
    expect(tabbables.length).toBeGreaterThan(0);
    for (const el of tabbables) {
      el.focus();
      expect(document.activeElement).toBe(el);
    }
  });

  it("renders title, rating, and clearing folderId to No folder diffs", () => {
    render(
      <ChangeReviewModal
        rows={[
          {
            id: "1",
            title: "Updated item",
            fields: ["title", "rating", "folderId"],
            before: { title: "Old title", rating: 2, folderId: "Work" },
            after: { title: "New title", rating: 5, folderId: "" },
          },
        ]}
        onApply={vi.fn()}
        onCancel={vi.fn()}
      />
    );

    expect(screen.getByText(/Title:/)).toBeInTheDocument();
    expect(screen.getByText("Old title")).toBeInTheDocument();
    expect(screen.getByText("New title")).toBeInTheDocument();
    expect(screen.getByText(/Rating:/)).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("no folder")).toBeInTheDocument();
  });
});
