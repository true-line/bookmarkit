import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, waitFor, act } from "@testing-library/react";

vi.mock("../stores/index.js", () => ({
  STORE_TYPES: { LOCAL: "local", FIREBASE: "firebase", CHROME: "chrome" },
  getStore: vi.fn(),
}));

import { getStore } from "../stores/index.js";
import { useBookmarkStore } from "./useBookmarkStore.js";

const cfg = (id = "proj") => ({ apiKey: "key", authDomain: `${id}.example`, projectId: id });

function statefulStore(initial = [], extra = {}) {
  let items = initial.map((x) => ({ ...x }));
  const subs = new Set();
  const notify = () => subs.forEach((fn) => fn(items.map((x) => ({ ...x }))));
  return {
    init: vi.fn().mockResolvedValue(undefined),
    list: vi.fn(async () => items.map((x) => ({ ...x }))),
    subscribe: vi.fn((fn) => {
      subs.add(fn);
      return () => subs.delete(fn);
    }),
    emit: (next) => {
      items = next.map((x) => ({ ...x }));
      notify();
    },
    create: vi.fn(async (data) => {
      const created = { id: data.id || data.uuid || `id-${items.length + 1}`, ...data };
      items.push(created);
      notify();
      return created;
    }),
    update: vi.fn(async (id, patch) => {
      items = items.map((x) => (x.id === id ? { ...x, ...patch } : x));
      notify();
    }),
    putMany: vi.fn(async (docs) => {
      for (const doc of docs) {
        const docId = doc.uuid;
        const nextDoc = { ...doc, id: docId };
        const idx = items.findIndex((x) => (x.uuid || x.id) === docId);
        if (idx >= 0) items[idx] = nextDoc;
        else items.push(nextDoc);
      }
      notify();
    }),
    remove: vi.fn(async (id) => {
      items = items.filter((x) => x.id !== id);
      notify();
    }),
    removeMany: vi.fn(async (ids) => {
      const drop = new Set(ids);
      items = items.filter((x) => !drop.has(x.id));
      notify();
    }),
    bulkAdd: vi.fn(),
    bulkReplace: vi.fn(),
    reorderBookmarks: vi.fn(),
    teardown: vi.fn(),
    ...extra,
  };
}

function observe(showMessage, options) {
  const seen = { current: null };
  const Harness = () => {
    const hook = useBookmarkStore(undefined, options);
    seen.current = hook;
    React.useEffect(() => hook.init(showMessage), []);
    return null;
  };
  return { ...render(<Harness />), seen };
}

describe("useBookmarkStore Cloud Sync overlay runtime (#409 phase 3)", () => {
  beforeEach(() => {
    localStorage.clear();
    getStore.mockReset();
    globalThis.chrome = { bookmarks: {} };
  });

  afterEach(() => {
    delete globalThis.chrome;
  });

  it("opens local Chrome bookmarks alone when no Firebase config is stored", async () => {
    const local = statefulStore([
      {
        id: "1",
        uuid: "11111111-1111-4111-8111-111111111111",
        title: "Local",
        url: "https://a.test/",
      },
    ]);
    getStore.mockResolvedValue(local);

    const { seen } = observe(vi.fn());
    await waitFor(() => expect(seen.current.isLoading).toBe(false));

    expect(getStore).toHaveBeenCalledTimes(1);
    expect(getStore).toHaveBeenCalledWith(
      "local",
      expect.objectContaining({ onError: expect.any(Function) })
    );
    expect(seen.current.activeStore).toEqual({ type: "local" });
    expect(seen.current.cloudSync).toMatchObject({
      configured: false,
      enabled: false,
      status: "off",
    });
    expect(seen.current.bookmarks).toHaveLength(1);
  });

  it("never loads Firebase when sync is paused or disabled for callers like QuickAdd", async () => {
    localStorage.setItem(
      "bm_store",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("proj"), appId: "proj" })
    );
    localStorage.setItem("bm_sync_enabled", "false");
    const local = statefulStore([]);
    getStore.mockResolvedValue(local);

    const { seen } = observe(vi.fn());
    await waitFor(() => expect(seen.current.isLoading).toBe(false));

    expect(getStore).toHaveBeenCalledTimes(1);
    expect(seen.current.cloudSync).toMatchObject({
      configured: true,
      enabled: false,
      status: "paused",
      projectId: "proj",
    });

    getStore.mockClear();
    const popupObserved = observe(vi.fn(), { enableSync: false });
    await waitFor(() => expect(popupObserved.seen.current.isLoading).toBe(false));
    expect(getStore).toHaveBeenCalledTimes(1);
    expect(getStore).toHaveBeenCalledWith("local", expect.any(Object));
  });

  it("shows ChromeExtensionRequired fallback when chrome.bookmarks is absent", async () => {
    delete globalThis.chrome;
    const { seen } = observe(vi.fn());
    await waitFor(() => expect(seen.current.isLoading).toBe(false));

    expect(seen.current.storeUnavailable).toBe(true);
    expect(getStore).not.toHaveBeenCalled();
  });

  it("promotes a staged wizard config, adopts legacy cloud docs, and syncs live", async () => {
    localStorage.setItem(
      "bm_store_draft",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("staged"), appId: "staged" })
    );
    const localUuid = "11111111-1111-4111-8111-111111111111";
    const local = statefulStore([
      {
        id: "1",
        uuid: localUuid,
        title: "Chrome Only",
        url: "https://chrome.test/",
        updatedAt: "2026-01-01T00:00:00Z",
      },
    ]);
    const cloud = statefulStore([
      {
        id: "legacy-doc-1",
        title: "Legacy Cloud",
        url: "https://legacy.test/",
        updatedAt: "2026-01-02T00:00:00Z",
      },
    ]);
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));
    const showMessage = vi.fn();

    const { seen } = observe(showMessage);
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));

    expect(JSON.parse(localStorage.getItem("bm_store"))).toMatchObject({
      type: "firebase",
      appId: "staged",
    });
    expect(localStorage.getItem("bm_store_draft")).toBeNull();
    expect(localStorage.getItem("bm_sync_enabled")).toBe("true");
    expect(showMessage).toHaveBeenCalledWith(expect.stringContaining("1"), "info");
    expect(local.create).toHaveBeenCalledWith(
      expect.objectContaining({ url: "https://legacy.test/", title: "Legacy Cloud" })
    );
    expect(cloud.putMany).toHaveBeenCalled();
    expect(cloud.removeMany).toHaveBeenCalledWith(["legacy-doc-1"]);
  });

  it("auto-upgrades pre-#409 Firebase choice when bm_sync_enabled is unset", async () => {
    localStorage.setItem(
      "bm_store",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("legacy-proj"), appId: "legacy-proj" })
    );
    const local = statefulStore([]);
    const cloud = statefulStore([]);
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = observe(vi.fn());
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));

    expect(localStorage.getItem("bm_sync_enabled")).toBe("true");
    expect(seen.current.activeStore).toEqual({ type: "local" });
    expect(seen.current.cloudSync).toMatchObject({
      configured: true,
      enabled: true,
      status: "synced",
      projectId: "legacy-proj",
    });
  });

  it("clears staged draft and keeps local Chrome bookmarks when staged link is refused", async () => {
    localStorage.setItem(
      "bm_store_draft",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("bad"), appId: "bad" })
    );
    const local = statefulStore([
      {
        id: "1",
        uuid: "11111111-1111-4111-8111-111111111111",
        title: "Safe Local",
        url: "https://safe.test/",
      },
    ]);
    const cloud = statefulStore([], {
      init: vi
        .fn()
        .mockRejectedValue(
          Object.assign(new Error("Expired link"), { code: "store/sign-in-link-refused" })
        ),
    });
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));
    const showMessage = vi.fn();

    const { seen } = observe(showMessage);
    await waitFor(() =>
      expect(showMessage).toHaveBeenCalledWith(
        expect.stringContaining("store/sign-in-link-refused"),
        "error"
      )
    );

    expect(localStorage.getItem("bm_store_draft")).toBeNull();
    expect(seen.current.activeStore).toEqual({ type: "local" });
    expect(seen.current.bookmarks).toHaveLength(1);
    expect(seen.current.cloudSync).toMatchObject({ configured: false, status: "off" });
  });

  it("pauses, resumes, and disconnects without deleting local or cloud bookmarks", async () => {
    localStorage.setItem(
      "bm_store",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("proj"), appId: "proj" })
    );
    localStorage.setItem("bm_sync_enabled", "true");
    const local = statefulStore([
      {
        id: "1",
        uuid: "11111111-1111-4111-8111-111111111111",
        title: "Local",
        url: "https://a.test/",
      },
    ]);
    const cloud = statefulStore([]);
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));

    const { seen } = observe(vi.fn());
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));

    await act(async () => {
      await seen.current.disableCloudSync();
    });
    expect(localStorage.getItem("bm_sync_enabled")).toBe("false");
    expect(cloud.teardown).toHaveBeenCalled();
    expect(cloud.remove).not.toHaveBeenCalled();
    expect(cloud.removeMany).not.toHaveBeenCalled();
    expect(seen.current.bookmarks).toHaveLength(1);
    expect(seen.current.cloudSync).toMatchObject({
      configured: true,
      enabled: false,
      status: "paused",
    });

    await act(async () => {
      await seen.current.enableCloudSync();
    });
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));
    expect(localStorage.getItem("bm_sync_enabled")).toBe("true");

    await act(async () => {
      await seen.current.disconnect();
    });
    expect(localStorage.getItem("bm_store")).toBeNull();
    expect(localStorage.getItem("bm_store_draft")).toBeNull();
    expect(localStorage.getItem("bm_sync_enabled")).toBe("false");
    expect(cloud.remove).not.toHaveBeenCalled();
    expect(cloud.removeMany).not.toHaveBeenCalled();
    expect(seen.current.bookmarks).toHaveLength(1);
    expect(seen.current.cloudSync).toMatchObject({
      configured: false,
      enabled: false,
      status: "off",
    });
  });

  it("ignores stale overlay resolution after reopen()", async () => {
    localStorage.setItem(
      "bm_store",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("proj"), appId: "proj" })
    );
    localStorage.setItem("bm_sync_enabled", "true");
    const local1 = statefulStore([]);
    const local2 = statefulStore([
      {
        id: "2",
        uuid: "22222222-2222-4222-8222-222222222222",
        title: "Fresh",
        url: "https://fresh.test/",
      },
    ]);
    const cloud = statefulStore([]);
    let localCalls = 0;
    getStore.mockImplementation(async (type) => {
      if (type === "firebase") return cloud;
      localCalls += 1;
      return localCalls === 1 ? local1 : local2;
    });

    const { seen } = observe(vi.fn());
    await waitFor(() => expect(seen.current.isLoading).toBe(false));

    localStorage.removeItem("bm_store");
    await act(async () => {
      seen.current.reopen(vi.fn());
    });
    await waitFor(() => expect(seen.current.bookmarks).toHaveLength(1));

    expect(local1.teardown).toHaveBeenCalled();
    expect(seen.current.cloudSync).toMatchObject({ configured: false, status: "off" });
  });

  it("keeps live sync running and reports an error when persisting pause fails", async () => {
    localStorage.setItem(
      "bm_store",
      JSON.stringify({ type: "firebase", firebaseConfig: cfg("proj"), appId: "proj" })
    );
    localStorage.setItem("bm_sync_enabled", "true");
    const local = statefulStore([]);
    const cloud = statefulStore([]);
    getStore.mockImplementation(async (type) => (type === "local" ? local : cloud));
    const showMessage = vi.fn();

    const { seen } = observe(showMessage);
    await waitFor(() => expect(seen.current.cloudSync.status).toBe("synced"));

    const setSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    let ok;
    try {
      await act(async () => {
        ok = await seen.current.disableCloudSync();
      });
    } finally {
      setSpy.mockRestore();
    }

    expect(ok).toBe(false);
    expect(cloud.teardown).not.toHaveBeenCalled();
    expect(seen.current.cloudSync).toMatchObject({
      configured: true,
      enabled: true,
      status: "synced",
    });
    expect(showMessage).toHaveBeenCalledWith(
      expect.stringContaining("Could not save your Cloud Sync setting"),
      "error"
    );
  });
});
