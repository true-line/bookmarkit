import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import FirebaseSignIn from "./FirebaseSignIn.jsx";

const sendLink = vi.fn().mockResolvedValue(undefined);

const renderScreen = (signIn, onSendSignInLink = sendLink) =>
  render(<FirebaseSignIn signIn={signIn} onSendSignInLink={onSendSignInLink} />);

beforeEach(() => {
  sendLink.mockClear();
});

describe("FirebaseSignIn (#369)", () => {
  it("asks for an email with one action", () => {
    renderScreen({ status: "required", code: null, email: null });

    expect(screen.getByRole("heading", { name: "Sign in to Firebase Sync" })).toBeInTheDocument();
    expect(screen.getByLabelText("Email address")).toHaveAttribute("type", "email");
    expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeInTheDocument();
  });

  it("sends the typed address", async () => {
    renderScreen({ status: "required", code: null, email: null });

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "reader@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));

    await waitFor(() => expect(sendLink).toHaveBeenCalledWith("reader@example.test"));
  });

  it("names the address the link went to while it is pending", () => {
    renderScreen({ status: "pending", code: null, email: "reader@example.test" });

    expect(screen.getByRole("status")).toHaveTextContent(
      /link sent to reader@example\.test\. Check your inbox/u
    );
    // The form stays, so a mistyped address can be corrected and resent.
    expect(screen.getByLabelText("Email address")).toHaveValue("reader@example.test");
  });

  it("answers a refused link with the reason and the address the user typed", () => {
    renderScreen({
      status: "refused",
      code: "store/sign-in-link-refused",
      email: "kept@example.test",
    });

    expect(screen.getByRole("alert")).toHaveTextContent(/can't be used/);
    expect(screen.getByRole("alert")).toHaveTextContent("store/sign-in-link-refused");
    expect(screen.getByLabelText("Email address")).toHaveValue("kept@example.test");
  });

  it("sends a new link from the refused state", async () => {
    renderScreen({
      status: "refused",
      code: "store/sign-in-link-refused",
      email: "kept@example.test",
    });

    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));

    await waitFor(() => expect(sendLink).toHaveBeenCalledWith("kept@example.test"));
  });

  it("says why when no link could be sent, keeping the address", async () => {
    sendLink.mockRejectedValueOnce(
      Object.assign(new Error("nope"), { code: "auth/invalid-email" })
    );
    renderScreen({ status: "required", code: null, email: null });

    fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "bad@address" } });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/couldn't be sent/u));
    expect(screen.getByRole("alert")).toHaveTextContent("auth/invalid-email");
    expect(screen.getByLabelText("Email address")).toHaveValue("bad@address");
    // And the action is available again.
    expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeEnabled();
  });
});
