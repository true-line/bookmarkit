import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";

vi.mock("../stores/index.js", () => ({
  STORE_TYPES: { LOCAL: "local", FIREBASE: "firebase", CHROME: "chrome" },
  getStore: vi.fn(),
}));

import { getStore } from "../stores/index.js";
import { SIGN_IN_LINK_REFUSED, SIGN_IN_REQUIRED, saveSignInEmail } from "../stores/signIn.js";
import { useBookmarkStore } from "./useBookmarkStore.js";

const firebaseMeta = {
  type: "firebase",
  firebaseConfig: { apiKey: "k", authDomain: "proj.example", projectId: "proj" },
  appId: "proj",
};

function makeLocalStore(
  initial = [
    {
      id: "1",
      uuid: "11111111-1111-4111-8111-111111111111",
      title: "Local",
      url: "https://a.test/",
    },
  ]
) {
  return {
    init: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue(initial),
    subscribe: vi.fn(() => vi.fn()),
    create: vi.fn(),
    update: vi.fn(),
    remove: vi.fn(),
    bulkAdd: vi.fn(),
    bulkReplace: vi.fn(),
    reorderBookmarks: vi.fn(),
    teardown: vi.fn(),
  };
}

function makeCloudStore(overrides = {}) {
  return {
    init: vi.fn().mockResolvedValue(undefined),
    list: vi.fn().mockResolvedValue([]),
    subscribe: vi.fn(() => vi.fn()),
    putMany: vi.fn().mockResolvedValue(undefined),
    removeMany: vi.fn().mockResolvedValue(undefined),
    sendSignInLink: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    teardown: vi.fn(),
    ...overrides,
  };
}

function mountHook(showMessage) {
  const seen = { current: null };
  const Harness = () => {
    const hook = useBookmarkStore();
    seen.current = hook;
    React.useEffect(() => hook.init(showMessage), []);
    return null;
  };
  return { ...render(<Harness />), seen };
}

describe("useBookmarkStore non-blocking cloud sign-in (#369, #409)", () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem("bm_store", JSON.stringify(firebaseMeta));
    localStorage.setItem("bm_sync_enabled", "true");
    getStore.mockReset();
    globalThis.chrome = { bookmarks: {} };
  });

  afterEach(() => {
    delete globalThis.chrome;
  });

  it("keeps Chrome bookmarks live when cloud sync emits SIGN_IN_REQUIRED", async () => {
    const local = makeLocalStore();
    const cloud = makeCloudStore({
      init: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("No session"), { code: SIGN_IN_REQUIRED })),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.signIn).not.toBeNull());

    expect(seen.current.isLoading).toBe(false);
    expect(seen.current.loadError).toBeNull();
    expect(seen.current.bookmarks).toHaveLength(1);
    expect(seen.current.cloudSync).toMatchObject({ status: "sign-in", projectId: "proj" });
    expect(seen.current.signIn).toEqual({
      status: "required",
      code: SIGN_IN_REQUIRED,
      email: null,
    });
  });

  it("sends the email link through the active cloud overlay and marks pending", async () => {
    const local = makeLocalStore();
    const cloud = makeCloudStore({
      init: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("No session"), { code: SIGN_IN_REQUIRED })),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.signIn?.status).toBe("required"));

    await act(async () => {
      await seen.current.sendSignInLink("user@example.test");
    });

    expect(cloud.sendSignInLink).toHaveBeenCalledWith("user@example.test");
    expect(seen.current.signIn).toEqual({
      status: "pending",
      code: null,
      email: "user@example.test",
    });
  });

  it("tears down the waiting cloud store on unmount", async () => {
    const local = makeLocalStore();
    const cloud = makeCloudStore({
      init: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("No session"), { code: SIGN_IN_REQUIRED })),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen, unmount } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.signIn).not.toBeNull());

    unmount();
    expect(local.teardown).toHaveBeenCalled();
    expect(cloud.teardown).toHaveBeenCalled();
  });

  it("reports SIGN_IN_LINK_REFUSED with the saved email while keeping local bookmarks", async () => {
    saveSignInEmail("reader@example.test");
    const local = makeLocalStore();
    const cloud = makeCloudStore({
      init: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("Bad link"), { code: SIGN_IN_LINK_REFUSED })),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.signIn?.status).toBe("refused"));

    expect(seen.current.signIn).toEqual({
      status: "refused",
      code: SIGN_IN_LINK_REFUSED,
      email: "reader@example.test",
    });
    expect(seen.current.bookmarks).toHaveLength(1);
    expect(seen.current.loadError).toBeNull();
  });

  it("activates sync when a session arrives without reloading", async () => {
    let fireAuth;
    const local = makeLocalStore();
    const cloud = makeCloudStore({
      init: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("No session"), { code: SIGN_IN_REQUIRED })),
      subscribe: vi.fn((fn) => {
        fireAuth = fn;
        return vi.fn();
      }),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.signIn?.status).toBe("required"));

    await act(async () => {
      fireAuth?.([]);
    });

    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));
    expect(seen.current.signIn).toBeNull();
  });

  it("signs out without clearing local bookmarks and keeps sendSignInLink working", async () => {
    let attempts = 0;
    const local = makeLocalStore();
    const cloud1 = makeCloudStore();
    const cloud2 = makeCloudStore({
      init: vi
        .fn()
        .mockRejectedValue(Object.assign(new Error("Signed out"), { code: SIGN_IN_REQUIRED })),
    });
    getStore.mockImplementation(async (type) => {
      if (type === "local") return local;
      attempts += 1;
      return attempts === 1 ? cloud1 : cloud2;
    });

    const { seen } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));

    await act(async () => {
      await seen.current.signOut();
    });

    await waitFor(() => expect(seen.current.signIn?.status).toBe("required"));
    expect(cloud1.signOut).toHaveBeenCalled();
    expect(seen.current.bookmarks).toHaveLength(1);
    expect(seen.current.cloudSync.status).toBe("sign-in");

    await act(async () => {
      await seen.current.sendSignInLink("again@example.test");
    });
    expect(cloud2.sendSignInLink).toHaveBeenCalledWith("again@example.test");
  });

  it("keeps the active overlay when signOut rejects", async () => {
    const local = makeLocalStore();
    const cloud = makeCloudStore({
      signOut: vi.fn().mockRejectedValue(new Error("Network error")),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = mountHook(vi.fn());
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));

    await expect(seen.current.signOut()).rejects.toThrow("Network error");
    expect(seen.current.cloudSync.status).toBe("synced");
    expect(seen.current.signIn).toBeNull();
    expect(cloud.teardown).not.toHaveBeenCalled();

    await act(async () => {
      await seen.current.sendSignInLink("still@alive.test");
    });
    expect(cloud.sendSignInLink).toHaveBeenCalledWith("still@alive.test");
  });
});
