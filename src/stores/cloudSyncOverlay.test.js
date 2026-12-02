import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isBookmarkUuid } from "../utils/bookmarkUuid.js";
import { SIGN_IN_LINK_REFUSED, SIGN_IN_REQUIRED, saveSignInEmail } from "./signIn.js";
import { STORE_DRAFT_KEY, STORE_SETTING_KEY, writeStoreDraft } from "./storeSetting.js";
import { SYNC_ENABLED_KEY } from "./syncSetting.js";
import { adoptLegacyCloudBookmarks, createCloudSyncOverlay } from "./cloudSyncOverlay.js";

const getStoreMock = vi.fn();

vi.mock("./index.js", () => ({
  getStore: (...args) => getStoreMock(...args),
  STORE_TYPES: { LOCAL: "local", FIREBASE: "firebase", CHROME: "chrome" },
}));

function makeLocalStore(initial = [], overrides = {}) {
  let seq = 0;
  let items = initial.map((b) => ({ ...b }));
  const listeners = new Set();
  const notify = () => listeners.forEach((cb) => cb(items.map((b) => ({ ...b }))));
  return {
    get items() {
      return items;
    },
    async list() {
      return items.map((b) => ({ ...b }));
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async create(bookmark) {
      const node = { ...bookmark, id: `local-${++seq}` };
      items.push(node);
      notify();
      return { ...node };
    },
    async updateMany(patches) {
      for (const { id, ...patch } of patches) {
        const target = items.find((b) => b.id === id);
        if (target) Object.assign(target, patch);
      }
      notify();
    },
    async removeMany(ids) {
      items = items.filter((b) => !ids.includes(b.id));
      notify();
    },
    teardown() {},
    ...overrides,
  };
}

function makeCloudStore(initialDocs = [], overrides = {}) {
  const docs = new Map(initialDocs.map((d) => [d.id, { ...d }]));
  const listeners = new Set();
  const notify = () => {
    const snap = [...docs.entries()].map(([id, data]) => ({ ...data, id }));
    listeners.forEach((cb) => cb(snap));
  };
  return {
    docs,
    init: vi.fn().mockResolvedValue(undefined),
    async list() {
      return [...docs.entries()].map(([id, data]) => ({ ...data, id }));
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    async putMany(items) {
      for (const item of items) docs.set(item.uuid, { ...item });
      notify();
    },
    removeMany: vi.fn(async (ids) => {
      for (const id of ids) docs.delete(id);
      notify();
    }),
    sendSignInLink: vi.fn().mockResolvedValue(undefined),
    signOut: vi.fn().mockResolvedValue(undefined),
    teardown: vi.fn(),
    fire(snapshot = [...docs.entries()].map(([id, data]) => ({ ...data, id }))) {
      listeners.forEach((cb) => cb(snapshot));
    },
    ...overrides,
  };
}

const FIREBASE_CONFIG = {
  apiKey: "AIza-test",
  authDomain: "proj.firebaseapp.com",
  projectId: "proj",
  appId: "1:000:web:abc",
};

describe("cloudSyncOverlay (#409 phase 3)", () => {
  beforeEach(() => {
    localStorage.clear();
    getStoreMock.mockReset();
  });

  afterEach(() => {
    localStorage.clear();
  });

  it("adopts legacy non-UUID Firestore bookmarks into Chrome local storage and deduplicates safe URLs", async () => {
    const local = makeLocalStore([
      {
        id: "l1",
        uuid: "00000000-0000-4000-8000-000000000001",
        title: "Existing",
        url: "https://existing.example",
      },
    ]);
    const cloud = makeCloudStore([
      {
        id: "legacy-1",
        title: "Existing duplicate",
        url: "https://existing.example",
        tags: ["dupe"],
      },
      {
        id: "legacy-2",
        title: "Cloud Saved",
        url: "https://cloud-saved.example",
        description: "Preserved notes",
        tags: ["reading"],
        rating: 5,
      },
      {
        id: "legacy-unsafe",
        title: "Unsafe",
        url: "javascript:alert(1)",
      },
    ]);

    const res = await adoptLegacyCloudBookmarks({ local, cloud });
    expect(res).toEqual({
      adoptedCount: 1,
      legacyIds: ["legacy-1", "legacy-2"],
    });
    expect(local.items).toHaveLength(2);
    expect(local.items[1]).toMatchObject({
      title: "Cloud Saved",
      url: "https://cloud-saved.example",
      description: "Preserved notes",
      tags: ["reading"],
      rating: 5,
    });
    expect(isBookmarkUuid(local.items[1].uuid)).toBe(true);
    expect(cloud.removeMany).not.toHaveBeenCalled();
  });

  it("promotes staged config, adopts legacy docs, uploads UUID mirrors, and cleans legacy IDs", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: FIREBASE_CONFIG, appId: "proj" });
    const local = makeLocalStore([
      {
        id: "l1",
        uuid: "00000000-0000-4000-8000-000000000001",
        title: "Local",
        url: "https://local.example",
      },
    ]);
    const cloud = makeCloudStore([
      { id: "legacy-doc", title: "Legacy", url: "https://legacy.example" },
    ]);
    getStoreMock.mockResolvedValue(cloud);

    const onState = vi.fn();
    const onAdopted = vi.fn();
    const overlay = createCloudSyncOverlay({
      local,
      config: { firebaseConfig: FIREBASE_CONFIG, appId: "proj" },
      staged: true,
      onState,
      onSignIn: vi.fn(),
      onAdopted,
      onError: vi.fn(),
    });

    await overlay.start();

    expect(JSON.parse(localStorage.getItem(STORE_SETTING_KEY))).toMatchObject({
      type: "firebase",
      appId: "proj",
    });
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
    expect(localStorage.getItem(SYNC_ENABLED_KEY)).toBe("true");
    expect(onAdopted).toHaveBeenCalledWith(1);
    expect(cloud.removeMany).toHaveBeenCalledWith(["legacy-doc"]);
    // Both UUID-keyed records now live in Firestore
    expect([...cloud.docs.keys()].every((key) => isBookmarkUuid(key))).toBe(true);
    expect(cloud.docs.size).toBe(2);
    expect(onState).toHaveBeenLastCalledWith({ status: "synced" });

    overlay.stop();
  });

  it("keeps pending auth observer on SIGN_IN_REQUIRED and activates when link completes", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: FIREBASE_CONFIG, appId: "proj" });
    saveSignInEmail("reader@example.test");
    const err = Object.assign(new Error("No session"), { code: SIGN_IN_REQUIRED });
    const cloud = makeCloudStore([], { init: vi.fn().mockRejectedValue(err) });
    const local = makeLocalStore([
      {
        id: "l1",
        uuid: "00000000-0000-4000-8000-000000000001",
        title: "Local",
        url: "https://local.example",
      },
    ]);
    getStoreMock.mockResolvedValue(cloud);

    const onSignIn = vi.fn();
    const onState = vi.fn();
    const overlay = createCloudSyncOverlay({
      local,
      config: { firebaseConfig: FIREBASE_CONFIG, appId: "proj" },
      staged: true,
      onState,
      onSignIn,
      onAdopted: vi.fn(),
      onError: vi.fn(),
    });

    await overlay.start();
    expect(onSignIn).toHaveBeenCalledWith({
      status: "required",
      code: SIGN_IN_REQUIRED,
      email: "reader@example.test",
    });

    // Late auth completion notifies via cloud subscription
    cloud.fire([]);
    await vi.waitFor(() => expect(localStorage.getItem(SYNC_ENABLED_KEY)).toBe("true"));
    expect(onSignIn).toHaveBeenLastCalledWith(null);
    overlay.stop();
  });

  it("clears staged draft when a staged sign-in link is refused", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: FIREBASE_CONFIG, appId: "proj" });
    const refused = Object.assign(new Error("Expired link"), { code: SIGN_IN_LINK_REFUSED });
    const cloud = makeCloudStore([], { init: vi.fn().mockRejectedValue(refused) });
    getStoreMock.mockResolvedValue(cloud);

    const onError = vi.fn();
    const overlay = createCloudSyncOverlay({
      local: makeLocalStore(),
      config: { firebaseConfig: FIREBASE_CONFIG, appId: "proj" },
      staged: true,
      onState: vi.fn(),
      onSignIn: vi.fn(),
      onError,
    });

    await overlay.start();
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
    expect(cloud.teardown).toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(refused);
  });

  it("sanitizes unsafe faviconUrl and preserves legacy cloud docs if local create fails", async () => {
    let call = 0;
    const local = makeLocalStore([], {
      create: vi.fn(async (data) => {
        call += 1;
        if (call === 2) throw new Error("Invalid folder");
        const created = { id: `l-${call}`, ...data };
        local.items.push(created);
        return created;
      }),
    });
    const cloud = makeCloudStore([
      {
        id: "legacy-ok",
        title: "Safe",
        url: "https://safe.example",
        faviconUrl: "javascript:alert(1)",
      },
      {
        id: "legacy-fail",
        title: "Bad Folder",
        url: "https://fail.example",
        folderId: "bad",
      },
    ]);

    const res = await adoptLegacyCloudBookmarks({ local, cloud });
    expect(res).toEqual({
      adoptedCount: 1,
      legacyIds: ["legacy-ok"],
    });
    expect(local.items[0].faviconUrl).toBe("");
  });

  it("never deletes legacy cloud docs if syncEngine startup push rejects", async () => {
    const local = makeLocalStore([
      {
        id: "l1",
        uuid: "00000000-0000-4000-8000-000000000001",
        title: "Local",
        url: "https://local.example",
      },
    ]);
    const cloud = makeCloudStore(
      [{ id: "legacy-1", title: "Legacy", url: "https://legacy.example" }],
      { putMany: vi.fn().mockRejectedValue(new Error("Firestore write failed")) }
    );
    getStoreMock.mockResolvedValue(cloud);

    const onError = vi.fn();
    const overlay = createCloudSyncOverlay({
      local,
      config: { firebaseConfig: FIREBASE_CONFIG, appId: "proj" },
      onState: vi.fn(),
      onSignIn: vi.fn(),
      onAdopted: vi.fn(),
      onError,
    });

    await overlay.start();
    expect(cloud.removeMany).not.toHaveBeenCalled();
    expect(onError).toHaveBeenCalledWith(
      expect.objectContaining({ message: "Firestore write failed" })
    );
  });

  it("clears staged draft and pending signIn when late-link activation rejects", async () => {
    await writeStoreDraft({ type: "firebase", firebaseConfig: FIREBASE_CONFIG, appId: "proj" });
    const err = Object.assign(new Error("No session"), { code: SIGN_IN_REQUIRED });
    let listCalls = 0;
    const cloud = makeCloudStore([], {
      init: vi.fn().mockRejectedValue(err),
      list: vi.fn(async () => {
        listCalls += 1;
        if (listCalls >= 1) throw new Error("Permission denied");
        return [];
      }),
    });
    getStoreMock.mockResolvedValue(cloud);

    const onSignIn = vi.fn();
    const onError = vi.fn();
    const overlay = createCloudSyncOverlay({
      local: makeLocalStore(),
      config: { firebaseConfig: FIREBASE_CONFIG, appId: "proj" },
      staged: true,
      onState: vi.fn(),
      onSignIn,
      onError,
    });

    await overlay.start();
    cloud.fire([]);
    await vi.waitFor(() =>
      expect(onError).toHaveBeenCalledWith(
        expect.objectContaining({ message: "Permission denied" })
      )
    );
    expect(localStorage.getItem(STORE_DRAFT_KEY)).toBeNull();
    expect(onSignIn).toHaveBeenLastCalledWith(null);
  });

  it("batches legacy cloud bookmark adoption via bulkAdd and emits adopting progress", async () => {
    const bulkAddCalls = [];
    const baseLocal = makeLocalStore();
    const local = {
      ...baseLocal,
      bulkAdd: vi.fn(async (items) => {
        bulkAddCalls.push(items.length);
        const created = [];
        for (const item of items) created.push(await baseLocal.create(item));
        return created;
      }),
    };
    const total = 30;
    const legacyDocs = Array.from({ length: total }, (_, i) => ({
      id: `leg-${i}`,
      title: `Legacy ${i}`,
      url: `https://legacy${i}.example`,
      tags: [],
      folder: "",
    }));
    const cloud = makeCloudStore(legacyDocs);
    const states = [];
    getStoreMock.mockResolvedValue(cloud);

    const overlay = createCloudSyncOverlay({
      local,
      config: { firebaseConfig: FIREBASE_CONFIG, appId: "proj" },
      onState: (state) => states.push(state),
      onSignIn: vi.fn(),
      onAdopted: vi.fn(),
      onError: vi.fn(),
    });

    await overlay.start();

    expect(bulkAddCalls).toEqual([25, 5]);
    expect(states).toContainEqual({
      status: "syncing",
      progress: { phase: "adopting", done: 25, total },
    });
    expect(states).toContainEqual({
      status: "syncing",
      progress: { phase: "adopting", done: total, total },
    });
    expect(states[states.length - 1]).toEqual({ status: "synced" });
  });

  it("aborts retry and skips legacy cleanup when verification read fails after partial bulkAdd", async () => {
    const baseLocal = makeLocalStore();
    let listCalls = 0;
    const local = {
      ...baseLocal,
      list: vi.fn(async () => {
        listCalls += 1;
        if (listCalls >= 2) throw new Error("verification read failed");
        return baseLocal.list();
      }),
      create: vi.fn(baseLocal.create),
      bulkAdd: vi.fn(async (items) => {
        await baseLocal.create(items[0]);
        throw new Error("partial Chrome failure");
      }),
    };
    const cloud = makeCloudStore([
      { id: "leg-1", title: "Legacy 1", url: "https://l1.example", tags: [], folder: "" },
      { id: "leg-2", title: "Legacy 2", url: "https://l2.example", tags: [], folder: "" },
    ]);

    const { adoptedCount, legacyIds } = await adoptLegacyCloudBookmarks({ local, cloud });

    expect(adoptedCount).toBe(0);
    expect(legacyIds).toEqual([]);
    // Only leg-1 landed inside bulkAdd; fallback must not duplicate via local.create.
    expect(local.create).toHaveBeenCalledTimes(0);
  });
});
