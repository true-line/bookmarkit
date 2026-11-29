import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import StorageWizard from "./StorageWizard.jsx";
import { STORE_DRAFT_KEY, clearStoreDraft, writeStoreDraft } from "../stores/storeSetting.js";

const getStore = vi.fn();
vi.mock("../stores/index.js", () => ({
  getStore: (...args) => getStore(...args),
  STORE_TYPES: { LOCAL: "local", FIREBASE: "firebase" },
}));

const VALID_CONFIG = {
  apiKey: "AIza-test",
  authDomain: "proj.firebaseapp.com",
  projectId: "proj",
  appId: "1:000:web:abc",
};

const renderWizard = (props = {}) =>
  render(<StorageWizard mode="connect" showMessage={() => {}} {...props} />);

const pasteAndContinue = (text) => {
  fireEvent.change(screen.getByLabelText(/Config JSON/i), { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Continue to sign-in" }));
};

beforeEach(() => {
  getStore.mockReset();
  localStorage.clear();
});

afterEach(() => {
  clearStoreDraft();
  localStorage.clear();
});

describe("StorageWizard step 1 — the project config (#360)", () => {
  it("shows the three-step strip and refuses an empty paste", () => {
    renderWizard();

    expect(screen.getByText("1. Project Config")).toBeInTheDocument();
    expect(screen.getByText("2. Passwordless Login")).toBeInTheDocument();
    expect(screen.getByText("3. Merge & Sync")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Continue to sign-in" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/isn't a usable Firebase/i);
  });

  it("refuses a config missing the required keys, naming them", () => {
    renderWizard();
    pasteAndContinue(JSON.stringify({ apiKey: "AIza" }));

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(/missing/i);
    expect(alert).toHaveTextContent("projectId");
    // Nothing moved on to step 2.
    expect(screen.queryByRole("button", { name: "Email me a sign-in link" })).toBeNull();
  });

  it("moves a valid pasted config on to the sign-in step", () => {
    renderWizard();
    pasteAndContinue(JSON.stringify(VALID_CONFIG));

    expect(screen.getByLabelText("Email address")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Email me a sign-in link" })).toBeInTheDocument();
  });

  it("accepts the manual-entry mode field by field", () => {
    renderWizard();

    fireEvent.click(screen.getByRole("button", { name: "Manual entry" }));
    fireEvent.change(screen.getByLabelText("API Key"), { target: { value: VALID_CONFIG.apiKey } });
    fireEvent.change(screen.getByLabelText("Auth Domain"), {
      target: { value: VALID_CONFIG.authDomain },
    });
    fireEvent.change(screen.getByLabelText("Project ID"), {
      target: { value: VALID_CONFIG.projectId },
    });
    fireEvent.change(screen.getByLabelText("App ID"), { target: { value: VALID_CONFIG.appId } });
    fireEvent.click(screen.getByRole("button", { name: "Continue to sign-in" }));

    expect(screen.getByLabelText("Email address")).toBeInTheDocument();
  });

  it("carries the repository's rules text with a copy affordance and the console link", () => {
    renderWizard();

    expect(screen.getByText(/match \/artifacts\/\{appId\}\/users\/\{uid\}\//u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy the Firestore rules" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open the Firebase console" })).toHaveAttribute(
      "href",
      "https://console.firebase.google.com/"
    );
  });
});

describe("StorageWizard step 2 — the staged connection (#360)", () => {
  const onStep2 = async () => {
    renderWizard();
    pasteAndContinue(JSON.stringify(VALID_CONFIG));
    await waitFor(() => expect(screen.getByLabelText("Email address")).toBeInTheDocument());
  };

  it("stages the draft and sends the link through a store built for the draft", async () => {
    const attempt = {
      init: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("No Firebase session"), { code: "store/sign-in-required" })
        ),
      sendSignInLink: vi.fn().mockResolvedValue(undefined),
      teardown: vi.fn(),
    };
    getStore.mockResolvedValue(attempt);

    await onStep2();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "reader@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));

    await waitFor(() => expect(attempt.sendSignInLink).toHaveBeenCalledWith("reader@example.test"));
    // The draft is staged before the link goes out — the load that lands back
    // in the app reads it to complete the round trip with the right project.
    expect(JSON.parse(localStorage.getItem(STORE_DRAFT_KEY))).toMatchObject({
      type: "firebase",
      appId: "proj",
    });
    expect(getStore).toHaveBeenCalledWith(
      "firebase",
      expect.objectContaining({ firebaseConfig: VALID_CONFIG, appId: "proj" })
    );
    expect(await screen.findByRole("status")).toHaveTextContent(
      /link sent to reader@example\.test/u
    );
  });

  it("clears the staged draft when no link could be sent, naming the cause", async () => {
    const attempt = {
      init: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("No Firebase session"), { code: "store/sign-in-required" })
        ),
      sendSignInLink: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("nope"), { code: "auth/invalid-api-key" })),
      teardown: vi.fn(),
    };
    getStore.mockResolvedValue(attempt);
    // A stale draft from an earlier attempt must not survive a failed send.
    await writeStoreDraft({ type: "firebase", firebaseConfig: VALID_CONFIG, appId: "proj" });

    await onStep2();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "reader@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent(/invalid-api-key/u));
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
  });

  it("never ships a Complete Sign-In affordance", async () => {
    const attempt = {
      init: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("No Firebase session"), { code: "store/sign-in-required" })
        ),
      sendSignInLink: vi.fn().mockResolvedValue(undefined),
      teardown: vi.fn(),
    };
    getStore.mockResolvedValue(attempt);

    await onStep2();
    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "reader@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    await waitFor(() => expect(screen.getByRole("status")).toBeInTheDocument());

    // The mockup's demo button is a static-page affordance; the real completion
    // is the emailed link landing back in the extension.
    expect(screen.queryByText(/Complete Sign-In/i)).toBeNull();
  });

  it("backs out to Options from step 1", () => {
    const onBack = vi.fn();
    renderWizard({ onBack });
    fireEvent.click(screen.getByRole("button", { name: "Back to Options" }));
    expect(onBack).toHaveBeenCalled();
  });
});

describe("StorageWizard in the hook's own modes", () => {
  it("sign-in mode shows the connected project and answers a refused link", async () => {
    const sendSignInLink = vi.fn().mockResolvedValue(undefined);
    renderWizard({
      mode: "sign-in",
      signIn: { status: "refused", code: "store/sign-in-link-refused", email: null },
      activeStore: { type: "firebase", projectId: "proj" },
      sendSignInLink,
    });

    expect(screen.getByText("Connected project")).toBeInTheDocument();
    expect(screen.getByText(/Project proj · Auth & Firestore ready/u)).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(/can't be used/u);

    fireEvent.change(screen.getByLabelText("Email address"), {
      target: { value: "kept@example.test" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Email me a sign-in link" }));
    await waitFor(() => expect(sendSignInLink).toHaveBeenCalledWith("kept@example.test"));
  });

  it("sign-in mode shows the pending notice naming the address", () => {
    renderWizard({
      mode: "sign-in",
      signIn: { status: "pending", code: null, email: "reader@example.test" },
      activeStore: { type: "firebase", projectId: "proj" },
      sendSignInLink: vi.fn(),
    });

    expect(screen.getByRole("status")).toHaveTextContent(/link sent to reader@example\.test/u);
  });

  it("merge mode asks, and both answers end the question", async () => {
    const uploadPrevious = vi.fn().mockResolvedValue(undefined);
    const leaveCloudUntouched = vi.fn().mockResolvedValue(undefined);
    const onBack = vi.fn();
    renderWizard({
      mode: "merge",
      activeStore: { type: "firebase", projectId: "proj" },
      mergeAsk: { cloudCount: 3, previousCount: 2, previous: [] },
      uploadPrevious,
      leaveCloudUntouched,
      onBack,
    });

    expect(
      screen.getByRole("button", { name: "Upload 2 bookmarks to the cloud" })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Upload 2 bookmarks to the cloud" }));
    await waitFor(() => expect(uploadPrevious).toHaveBeenCalled());
    expect(onBack).toHaveBeenCalled();
  });

  it("merge mode's leave-untouched ends the question without a write", async () => {
    const uploadPrevious = vi.fn().mockResolvedValue(undefined);
    const leaveCloudUntouched = vi.fn().mockResolvedValue(undefined);
    const onBack = vi.fn();
    renderWizard({
      mode: "merge",
      activeStore: { type: "firebase", projectId: "proj" },
      mergeAsk: { cloudCount: 3, previousCount: 2, previous: [] },
      uploadPrevious,
      leaveCloudUntouched,
      onBack,
    });

    fireEvent.click(screen.getByRole("button", { name: "Leave the cloud collection untouched" }));
    await waitFor(() => expect(leaveCloudUntouched).toHaveBeenCalled());
    expect(uploadPrevious).not.toHaveBeenCalled();
    expect(onBack).toHaveBeenCalled();
  });

  it("merge mode offers Disconnect, which returns to This device", async () => {
    const disconnect = vi.fn().mockResolvedValue(undefined);
    renderWizard({
      mode: "merge",
      activeStore: { type: "firebase", projectId: "proj" },
      mergeAsk: null,
      disconnect,
    });

    fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
    await waitFor(() => expect(disconnect).toHaveBeenCalled());
  });
});
