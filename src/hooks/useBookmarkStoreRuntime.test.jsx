import React, { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";
import { useBookmarkStore } from "./useBookmarkStore.js";
import {
  STORE_DRAFT_KEY,
  STORE_SETTING_KEY,
  clearStoreDraft,
  writeStoreChoice,
  writeStoreDraft,
} from "../stores/storeSetting.js";

const getStore = vi.fn();
vi.mock("../stores/index.js", () => ({
  getStore: (...args) => getStore(...args),
  STORE_TYPES: { LOCAL: "local", FIREBASE: "firebase" },
}));

// The #360 flows: the persisted choice is read before the factory, a staged
// connection proves itself before it is adopted, the merge decision stops the
// flow on a non-empty cloud store, and switching stores releases the one being
// left. getStore is the seam; the storage keys are read and written for real.

const config = (projectId) => ({
  apiKey: `AIza-${projectId}`,
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  appId: `1:000:web:${projectId}`,
});

// A firebase-shaped store for the adopted/staged connection: init resolves,
// the first read is the test's answer, and bulkAdd is observable.
const firebaseStore = ({ firstRead = [], initError = null } = {}) => {
  const store = {
    init: vi.fn(() => (initError ? Promise.reject(initError) : Promise.resolve())),
    list: vi.fn().mockResolvedValue(firstRead),
    subscribe: vi.fn((cb) => {
      store.push = cb;
      return () => {};
    }),
    bulkAdd: vi.fn(async (items) => {
      // The real bulk write notifies through the subscription, once, with the
      // finished collection — the fake must do the same or the UI never sees
      // the upload land.
      const added = items.map((b, i) => ({ ...b, id: `cloud-${i}` }));
      store.items = [...(store.items || []), ...added];
      store.push?.(store.items);
      return added;
    }),
    sendSignInLink: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    teardown: vi.fn(),
    items: [],
    push: null,
  };
  return store;
};

const localStore = ({ firstRead = [] } = {}) => ({
  init: vi.fn().mockResolvedValue(undefined),
  list: vi.fn().mockResolvedValue(firstRead),
  subscribe: vi.fn(() => {}),
  teardown: vi.fn(),
});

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
  // The hook refuses to open the local store without the bookmarks API (#361),
  // so these tests stand in the extension environment it targets.
  globalThis.chrome = { bookmarks: {} };
});

afterEach(() => {
  clearStoreDraft();
  localStorage.clear();
  delete globalThis.chrome;
});

describe("useBookmarkStore's runtime store selection (#360)", () => {
  it("opens the store the committed setting names, with its options", async () => {
    await writeStoreChoice({ type: "firebase", firebaseConfig: config("proj"), appId: "proj" });
    const store = firebaseStore({ firstRead: [{ id: "c1", url: "https://cloud.test/" }] });
    getStore.mockResolvedValue(store);

    const seen = observe();

    await waitFor(() => expect(seen.current.storeRef.current).toBe(store));
    expect(getStore).toHaveBeenCalledWith(
      "firebase",
      expect.objectContaining({ firebaseConfig: config("proj"), appId: "proj" })
    );
    expect(seen.current.activeStore).toMatchObject({ type: "firebase", projectId: "proj" });
    expect(seen.current.bookmarks).toEqual([{ id: "c1", url: "https://cloud.test/" }]);
    // Adoption does not apply to an already-committed choice.
    expect(seen.current.mergeAsk).toBeNull();
    expect(store.bulkAdd).not.toHaveBeenCalled();
  });

  it("keeps the build-time Firebase wiring as the deployment default", async () => {
    const store = firebaseStore();
    getStore.mockResolvedValue(store);
    globalThis.__use_firebase__ = true;
    globalThis.__firebase_config = JSON.stringify(config("deployed"));
    try {
      const seen = observe();
      await waitFor(() => expect(seen.current.storeRef.current).toBe(store));
      expect(getStore).toHaveBeenCalledWith(
        "firebase",
        expect.objectContaining({ firebaseConfig: config("deployed") })
      );
    } finally {
      delete globalThis.__use_firebase__;
      delete globalThis.__firebase_config;
    }
  });

  it("opens the local composite store when the choice is local", async () => {
    await writeStoreChoice({ type: "local" });
    const store = localStore({ firstRead: [{ id: "l1", url: "https://local.test/" }] });
    getStore.mockResolvedValue(store);

    const seen = observe();

    await waitFor(() => expect(seen.current.storeRef.current).toBe(store));
    expect(getStore).toHaveBeenCalledWith("local", expect.anything());
    expect(seen.current.activeStore).toMatchObject({ type: "local" });
  });

  it("shows the purposeful no-store screen when the API is missing and nothing is configured (#361)", async () => {
    delete globalThis.chrome;
    const showMessage = vi.fn();

    const seen = observe(showMessage);

    await waitFor(() => expect(seen.current.storeUnavailable).toBe(true));
    expect(seen.current.isLoading).toBe(false);
    expect(seen.current.storeRef.current).toBeNull();
    expect(seen.current.loadError).toBeNull();
    expect(getStore).not.toHaveBeenCalled();
    expect(showMessage).not.toHaveBeenCalled();
  });
});

describe("a staged connection's adoption (#360 requirement 3 and 6)", () => {
  it("commits the draft and uploads automatically into an empty cloud store", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: config("new"), appId: "new" });
    const adopted = firebaseStore({ firstRead: [] });
    const previous = localStore({
      firstRead: [
        { id: "l1", title: "Local", url: "https://local.test/" },
        { id: "l2", title: "Local 2", url: "https://local2.test/" },
      ],
    });
    getStore.mockImplementation(async (type) => (type === "firebase" ? adopted : previous));

    const seen = observe();

    await waitFor(() => expect(seen.current.storeRef.current).toBe(adopted));
    // The connection test read the adopted store first; the merge read the
    // store being left; the upload is one bulk write, with no undo entry —
    // it is a migration, not a user edit.
    await waitFor(() => expect(adopted.bulkAdd).toHaveBeenCalled());
    expect(adopted.bulkAdd.mock.calls[0][0]).toHaveLength(2);
    await waitFor(() => expect(seen.current.bookmarks.length).toBeGreaterThan(0));
    // Adoption: the draft is promoted to the committed choice, then cleared.
    expect(JSON.parse(localStorage.getItem(STORE_SETTING_KEY))).toMatchObject({
      type: "firebase",
      appId: "new",
    });
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
    expect(seen.current.mergeAsk).toBeNull();
  });

  it("stops and asks when the cloud store already holds bookmarks", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: config("new"), appId: "new" });
    const adopted = firebaseStore({ firstRead: [{ id: "c1", url: "https://cloud.test/" }] });
    const previous = localStore({ firstRead: [{ id: "l1", url: "https://local.test/" }] });
    getStore.mockImplementation(async (type) => (type === "firebase" ? adopted : previous));

    const seen = observe();

    await waitFor(() =>
      expect(seen.current.mergeAsk).toMatchObject({ cloudCount: 1, previousCount: 1 })
    );
    // Nothing is written until the user answers; the choice IS committed,
    // because sign-in and the first read have both succeeded.
    expect(JSON.parse(localStorage.getItem(STORE_SETTING_KEY))).toMatchObject({ appId: "new" });
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
    expect(adopted.bulkAdd).not.toHaveBeenCalled();

    await act(async () => {
      await seen.current.uploadPrevious();
    });
    expect(adopted.bulkAdd).toHaveBeenCalledWith([{ id: "l1", url: "https://local.test/" }]);
    expect(seen.current.mergeAsk).toBeNull();
  });

  it("leaves the cloud collection untouched when the user says so", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: config("new"), appId: "new" });
    const adopted = firebaseStore({ firstRead: [{ id: "c1", url: "https://cloud.test/" }] });
    const previous = localStore({ firstRead: [{ id: "l1", url: "https://local.test/" }] });
    getStore.mockImplementation(async (type) => (type === "firebase" ? adopted : previous));

    const seen = observe();
    await waitFor(() => expect(seen.current.mergeAsk).not.toBeNull());

    await act(async () => {
      await act(async () => {
        seen.current.leaveCloudUntouched();
      });
    });
    expect(seen.current.mergeAsk).toBeNull();
    expect(adopted.bulkAdd).not.toHaveBeenCalled();
  });

  it("falls back to the previous store when the link is refused, naming the cause", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: config("new"), appId: "new" });
    const refused = firebaseStore({
      initError: Object.assign(new Error("auth/invalid-action-code"), {
        code: "store/sign-in-link-refused",
      }),
    });
    const local = localStore({ firstRead: [{ id: "l1", url: "https://local.test/" }] });
    getStore.mockImplementation(async (type) => (type === "firebase" ? refused : local));
    const showMessage = vi.fn();

    const seen = observe(showMessage);

    await waitFor(() => expect(seen.current.storeRef.current).toBe(local));
    expect(showMessage).toHaveBeenCalledWith(
      expect.stringContaining("previous store stayed active"),
      "error"
    );
    // The draft dies; the fallback ran without a load error — the previous
    // store is active, which is the requirement's whole point.
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
    expect(seen.current.loadError).toBeNull();
    expect(seen.current.signIn).toBeNull();
  });

  it("keeps the draft and asks for sign-in when the link has not landed yet", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: config("new"), appId: "new" });
    const attempt = firebaseStore({
      initError: Object.assign(new Error("No Firebase session"), {
        code: "store/sign-in-required",
      }),
    });
    getStore.mockResolvedValue(attempt);

    const seen = observe();

    await waitFor(() => expect(seen.current.signIn).toMatchObject({ status: "required" }));
    // The link may still be in the inbox: the draft and the attempt both stay.
    expect(JSON.parse(localStorage.getItem(STORE_DRAFT_KEY))).toMatchObject({ appId: "new" });
    expect(seen.current.storeRef.current).toBeNull();
    expect(seen.current.loadError).toBeNull();
  });
});

describe("switching and disconnecting (#360)", () => {
  it("reopens against the freshly committed choice, releasing the old store", async () => {
    await writeStoreChoice({ type: "firebase", firebaseConfig: config("old"), appId: "old" });
    const old = firebaseStore({ firstRead: [{ id: "c1", url: "https://old.test/" }] });
    const next = firebaseStore({ firstRead: [{ id: "c2", url: "https://new.test/" }] });
    getStore.mockImplementation(async (_type, { firebaseConfig }) =>
      firebaseConfig?.projectId === "old" ? old : next
    );

    const seen = observe();
    await waitFor(() => expect(seen.current.storeRef.current).toBe(old));

    // The switch: a new choice is committed first, then the hook reopens —
    // reopening against an unchanged choice would just re-open the old store.
    await act(async () => {
      await writeStoreChoice({ type: "firebase", firebaseConfig: config("new"), appId: "new" });
      await seen.current.reopen(() => {});
    });

    await waitFor(() => expect(seen.current.storeRef.current).toBe(next));
    expect(old.teardown).toHaveBeenCalled();
    expect(seen.current.bookmarks).toEqual([{ id: "c2", url: "https://new.test/" }]);
  });

  it("disconnect returns to the local store and never deletes from the cloud", async () => {
    await writeStoreChoice({ type: "firebase", firebaseConfig: config("proj"), appId: "proj" });
    const cloud = firebaseStore({ firstRead: [{ id: "c1", url: "https://cloud.test/" }] });
    const local = localStore({ firstRead: [{ id: "l1", url: "https://local.test/" }] });
    getStore.mockImplementation(async (type) => (type === "firebase" ? cloud : local));

    const seen = observe();
    await waitFor(() => expect(seen.current.storeRef.current).toBe(cloud));

    await act(async () => {
      await seen.current.disconnect(() => {});
    });

    await waitFor(() => expect(seen.current.storeRef.current).toBe(local));
    expect(cloud.teardown).toHaveBeenCalled();
    expect(localStorage.getItem(STORE_SETTING_KEY)).toBeNull();
    // Only the choice was cleared; the cloud store's own contents are untouched.
    expect(cloud.bulkAdd).not.toHaveBeenCalled();
  });
});
