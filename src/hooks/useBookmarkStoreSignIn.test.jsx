import React, { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { useBookmarkStore } from "./useBookmarkStore.js";
import { saveSignInEmail, savedSignInEmail, clearSignInEmail } from "../stores/signIn.js";

const getStore = vi.fn();
vi.mock("../stores/index.js", () => ({
  getStore: (...args) => getStore(...args),
  STORE_TYPES: { LOCAL: "local", FIREBASE: "firebase" },
}));

// The store instance the sign-in states sit behind: init() has run, the
// subscription is live, and only a session is missing.
const signalStore = ({ initError } = {}) => {
  const store = {
    init: vi.fn().mockRejectedValue(initError),
    list: vi.fn().mockResolvedValue([]),
    // Captured so a test can announce the collection a session's first read
    // produces — the hook's re-open (#369).
    subscribe: vi.fn((cb) => {
      store.push = cb;
      return () => {};
    }),
    sendSignInLink: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    teardown: vi.fn(),
  };
  return store;
};

const openStore = (overrides = {}) => ({
  init: vi.fn().mockResolvedValue(undefined),
  list: vi.fn().mockResolvedValue([]),
  subscribe: vi.fn(() => {}),
  signOut: vi.fn().mockResolvedValue(undefined),
  teardown: vi.fn(),
  ...overrides,
});

const requiredError = () =>
  Object.assign(new Error("No Firebase session"), { code: "store/sign-in-required" });
const refusedError = () =>
  Object.assign(new Error("auth/invalid-action-code"), { code: "store/sign-in-link-refused" });

// init() is a mount effect, so the hook is driven through a component.
const observe = (showMessage = () => {}) => {
  const seen = { current: null };
  const Probe = () => {
    const store = useBookmarkStore();
    seen.current = store;
    useEffect(() => store.init(showMessage), []);
    return null;
  };
  render(<Probe />);
  return seen;
};

beforeEach(() => {
  getStore.mockReset();
  localStorage.clear();
  // #361: the hook refuses to open the local store without the bookmarks API,
  // so these tests stand in the extension environment it targets.
  globalThis.chrome = { bookmarks: {} };
});

afterEach(() => {
  clearSignInEmail();
  delete globalThis.chrome;
});

describe("useBookmarkStore's sign-in states (#369)", () => {
  it("answers the no-session signal with the sign-in screen state, not a load error", async () => {
    const showMessage = vi.fn();
    const store = signalStore({ initError: requiredError() });
    getStore.mockResolvedValue(store);

    const seen = observe(showMessage);

    await waitFor(() => expect(seen.current.signIn).toMatchObject({ status: "required" }));
    expect(seen.current.loadError).toBeNull();
    expect(seen.current.isLoading).toBe(true);
    // Nothing is written: the store stays unpublished until a session's read.
    expect(seen.current.storeRef.current).toBeNull();
    expect(showMessage).not.toHaveBeenCalled();
  });

  it("sends the link through the store it kept and names the address", async () => {
    const store = signalStore({ initError: requiredError() });
    getStore.mockResolvedValue(store);

    const seen = observe();
    await waitFor(() => expect(seen.current.signIn).toMatchObject({ status: "required" }));

    await act(async () => {
      await seen.current.sendSignInLink("reader@example.test");
    });

    expect(store.sendSignInLink).toHaveBeenCalledWith("reader@example.test");
    expect(seen.current.signIn).toMatchObject({ status: "pending", email: "reader@example.test" });
    expect(seen.current.storeRef.current).toBeNull();
  });

  it("tears down the kept store when the sign-in screens unmount", async () => {
    const store = signalStore({ initError: requiredError() });
    getStore.mockResolvedValue(store);

    const seen = { current: null };
    const Probe = () => {
      const s = useBookmarkStore();
      seen.current = s;
      useEffect(() => s.init(), []);
      return null;
    };
    const view = render(<Probe />);
    await waitFor(() => expect(seen.current.signIn).toMatchObject({ status: "required" }));
    expect(store.teardown).not.toHaveBeenCalled();

    // The kept store's auth observer deliberately outlives init(), so the
    // unmount must reach it too — a kept observer could otherwise open a
    // subscription for an abandoned store instance.
    view.unmount();

    expect(store.teardown).toHaveBeenCalled();
  });

  it("answers a refused link with the refusal code and the saved address", async () => {
    saveSignInEmail("reader@example.test");
    const store = signalStore({ initError: refusedError() });
    getStore.mockResolvedValue(store);

    const seen = observe();

    await waitFor(() => expect(seen.current.signIn).toMatchObject({ status: "refused" }));
    expect(seen.current.signIn).toMatchObject({
      code: "store/sign-in-link-refused",
      email: "reader@example.test",
    });
    expect(seen.current.loadError).toBeNull();
    expect(savedSignInEmail()).toBe("reader@example.test");
  });

  it("re-opens when a session arrives after the signal, without a reload", async () => {
    const store = signalStore({ initError: requiredError() });
    getStore.mockResolvedValue(store);

    const seen = observe();
    await waitFor(() => expect(seen.current.signIn).toMatchObject({ status: "required" }));

    // The link completed in another tab; the store announces the collection it
    // read through the subscription the hook joined before init ran.
    await store.push([{ id: "b1", url: "https://arrived.test/" }]);

    await waitFor(() => expect(seen.current.signIn).toBeNull());
    expect(seen.current.bookmarks).toEqual([{ id: "b1", url: "https://arrived.test/" }]);
    expect(seen.current.storeRef.current).toBe(store);
    expect(seen.current.isLoading).toBe(false);
    expect(seen.current.loadError).toBeNull();
  });

  it("signs out back to the sign-in screen, leaving nothing of the session behind", async () => {
    const store = openStore({
      list: vi.fn().mockResolvedValue([{ id: "b1", url: "https://open.test/" }]),
    });
    getStore.mockResolvedValue(store);

    const seen = observe();
    await waitFor(() => expect(seen.current.storeRef.current).toBe(store));

    await act(async () => {
      await seen.current.signOut();
    });

    expect(store.signOut).toHaveBeenCalled();
    expect(store.teardown).toHaveBeenCalled();
    expect(seen.current.signIn).toMatchObject({ status: "required" });
    expect(seen.current.bookmarks).toEqual([]);
    expect(seen.current.storeRef.current).toBeNull();
  });

  it("leaves the local stores without a sign-in state", async () => {
    const store = openStore({
      list: vi.fn().mockResolvedValue([{ id: "b1", url: "https://local.test/" }]),
    });
    getStore.mockResolvedValue(store);

    const seen = observe();

    await waitFor(() => expect(seen.current.isLoading).toBe(false));
    expect(seen.current.signIn).toBeNull();
  });
});
