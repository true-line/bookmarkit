import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { collection, getDocs, orderBy, query } from "firebase/firestore";
import { createFirebaseStore } from "./firebaseStore.js";
import {
  SIGN_IN_LINK_REFUSED,
  SIGN_IN_REQUIRED,
  saveSignInEmail,
  savedSignInEmail,
} from "./signIn.js";
import { createLocalCompositeStore } from "./localCompositeStore.js";
import { installFakeChromeBookmarks } from "../test/fakeChromeBookmarks.js";

// The Firebase SDK is replaced with the smallest surface the store touches, so
// the observers it registers can be driven directly. The double keeps an
// in-memory collection, because #358 hid behind a double whose query/orderBy
// were identity functions: a document written without the ordered field was
// still handed back, while real Firestore excludes it. Ordered queries here
// apply that existence filter, and every committed write fires one snapshot
// event, so write counts and notification counts are observable. A test can
// also refuse the next batch commit to see a chunked write fail part-way.
const sdk = vi.hoisted(() => {
  const sdk = {
    auth: [],
    snapshots: [],
    paths: [],
    docs: [],
    writes: 0,
    seq: 0,
    failNextCommit: false,
    signIn: () => Promise.resolve(),
    // #369: the email-link round trip, as the tests drive it.
    sentLinks: [],
    sendLink: () => Promise.resolve(),
    completeLink: () => Promise.resolve(),
    completedLinks: [],
  };
  sdk.fireSnapshot = () => {
    for (const listener of sdk.snapshots) {
      const fields = listener.orderFields ?? [];
      const docs = sdk.docs
        .filter((d) => fields.every((field) => d.data[field] !== undefined))
        .map((d) => ({ id: d.id, data: () => ({ ...d.data }) }));
      listener.next({ docs });
    }
  };
  return sdk;
});

vi.mock("firebase/app", () => ({ initializeApp: () => ({}) }));

// #369: the store imports the web-extension entry point, not the browser
// firebase/auth build — the acceptance refuses the browser build on any path.
vi.mock("firebase/auth/web-extension", () => ({
  getAuth: () => ({}),
  onAuthStateChanged: (_auth, next, onError) => {
    const observer = { next, onError, unsubscribed: false };
    sdk.auth.push(observer);
    return () => {
      observer.unsubscribed = true;
    };
  },
  signInAnonymously: () => sdk.signIn(),
  signInWithCustomToken: () => sdk.signIn(),
  // The real check looks for the apiKey/mode/oobCode parameters; oobCode alone
  // is enough for the double, since the tests build the URL themselves.
  isSignInWithEmailLink: (_auth, url) => Boolean(url && url.includes("oobCode=")),
  sendSignInLinkToEmail: (_auth, email, settings) => {
    sdk.sentLinks.push({ email, settings });
    return sdk.sendLink();
  },
  signInWithEmailLink: (_auth, email, url) => {
    sdk.completedLinks.push({ email, url });
    return sdk.completeLink();
  },
  signOut: () => Promise.resolve(),
}));

vi.mock("firebase/firestore", () => {
  const applySet = (ref, data, merge) => {
    const existing = sdk.docs.find((d) => d.id === ref?.id);
    if (existing) existing.data = merge ? { ...existing.data, ...data } : { ...data };
    else sdk.docs.push({ id: ref?.id, data: { ...data } });
  };
  return {
    getFirestore: () => ({}),
    enableIndexedDbPersistence: () => Promise.resolve(),
    collection: (_db, ...segments) => {
      const path = segments.join("/");
      sdk.paths.push(path);
      return { path };
    },
    // Firestore generates an id when doc() is called without one, and a query
    // carries the fields named in its orderBy() clauses so reads can apply the
    // existence filter that excludes documents lacking them (#358).
    doc: (_parent, id) => ({ id: id ?? `doc-${++sdk.seq}` }),
    query: (ref, ...clauses) => ({
      source: ref,
      orderFields: clauses.map((clause) => clause?.field).filter(Boolean),
    }),
    orderBy: (field) => ({ field }),
    onSnapshot: (target, next, onError) => {
      sdk.snapshots.push({ next, onError, orderFields: target?.orderFields ?? [] });
      return () => {};
    },
    getDocs: (target) => {
      const fields = target?.orderFields ?? [];
      const docs = sdk.docs
        .filter((d) => fields.every((field) => d.data[field] !== undefined))
        .map((d) => ({ id: d.id, data: () => ({ ...d.data }), ref: { id: d.id } }));
      // A real QuerySnapshot is iterable through forEach — bulkReplace() walks
      // it that way, so the double carries the same surface.
      return Promise.resolve({ docs, forEach: (cb) => docs.forEach(cb) });
    },
    addDoc: (_ref, data) => {
      const id = `doc-${++sdk.seq}`;
      sdk.docs.push({ id, data: { ...data } });
      sdk.writes += 1;
      sdk.fireSnapshot();
      return Promise.resolve({ id });
    },
    setDoc: (ref, data, options) => {
      applySet(ref, data, options?.merge ?? false);
      sdk.writes += 1;
      sdk.fireSnapshot();
      return Promise.resolve();
    },
    deleteDoc: (ref) => {
      sdk.docs = sdk.docs.filter((d) => d.id !== ref?.id);
      sdk.writes += 1;
      sdk.fireSnapshot();
      return Promise.resolve();
    },
    writeBatch: () => {
      const ops = [];
      return {
        set: (ref, data, options) => {
          ops.push({ ref, data, merge: options?.merge ?? false });
          sdk.writes += 1;
        },
        delete: (ref) => {
          ops.push({ ref, delete: true });
          sdk.writes += 1;
        },
        commit: () => {
          if (sdk.failNextCommit) {
            sdk.failNextCommit = false;
            return Promise.reject(new Error("permission-denied"));
          }
          for (const op of ops) {
            if (op.delete) sdk.docs = sdk.docs.filter((d) => d.id !== op.ref.id);
            else applySet(op.ref, op.data, op.merge);
          }
          const applied = ops.length;
          ops.length = 0;
          if (applied > 0) sdk.fireSnapshot();
          return Promise.resolve();
        },
      };
    },
  };
});

// The older suites' contract: an explicit anonymous opt-in, which is the only
// way the shipped store ever signs in anonymously (#369). Suites that need the
// default — no session, no link, no opt-in — build their store directly.
const newStore = (options) =>
  createFirebaseStore({
    firebaseConfig: { apiKey: "k" },
    appId: "app",
    allowAnonymous: true,
    ...options,
  });

// A link landing back in the app, as Firebase's action handler delivers it.
const landSignInLink = () => {
  window.history.replaceState({}, "", "/index.html?apiKey=k&mode=signIn&oobCode=abc");
};

// Let the store register its auth observer, then answer it. The drain is a
// macrotask because the link-completion path (#369) registers its observer a
// few microtasks into init() — later than the straight sign-in paths do.
const answerAuth = async (user) => {
  await new Promise((resolve) => setTimeout(resolve, 0));
  sdk.auth.at(-1).next(user);
  await new Promise((resolve) => setTimeout(resolve, 0));
};

// Register the store, answer auth with a signed-in user, and wait for init.
const initialized = async (options) => {
  const store = newStore(options);
  const init = store.init();
  await answerAuth({ uid: "user-1" });
  await init;
  return store;
};

describe("firebaseStore sign-in (#18)", () => {
  beforeEach(() => {
    sdk.auth.length = 0;
    sdk.snapshots.length = 0;
    sdk.paths.length = 0;
    sdk.docs.length = 0;
    sdk.writes = 0;
    sdk.seq = 0;
    sdk.sentLinks.length = 0;
    sdk.completedLinks.length = 0;
    sdk.signIn = () => Promise.resolve();
    sdk.completeLink = () => Promise.resolve();
    sdk.sendLink = () => Promise.resolve();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("fails init when sign-in is refused, instead of carrying on with no user", async () => {
    sdk.signIn = () => Promise.reject(new Error("auth/admin-restricted-operation"));
    const store = newStore();

    // The rejection lands while answerAuth is still draining; mark it handled
    // so the assertion below is the only thing the promise owes.
    const init = store.init();
    init.catch(() => {});
    await answerAuth(null);

    await expect(init).rejects.toThrow(/sign-in failed.*admin-restricted/u);
    // The path that would have been built is artifacts/app/users/null/bookmarks.
    expect(sdk.paths.some((path) => path.includes("null"))).toBe(false);
    expect(sdk.auth.at(-1).unsubscribed).toBe(true);
  });

  it("fails init when the auth observer itself errors", async () => {
    const store = newStore();

    const init = store.init();
    init.catch(() => {});
    await Promise.resolve();
    sdk.auth.at(-1).onError(new Error("network-request-failed"));

    await expect(init).rejects.toThrow(/sign-in failed.*network-request-failed/u);
  });

  it("reads the signed-in user's own collection", async () => {
    const store = newStore();

    const init = store.init();
    await answerAuth({ uid: "user-1" });
    await init;

    expect(sdk.paths).toContain("artifacts/app/users/user-1/bookmarks");
  });
});

describe("firebaseStore snapshot failures (#18)", () => {
  beforeEach(() => {
    sdk.auth.length = 0;
    sdk.snapshots.length = 0;
    sdk.paths.length = 0;
    sdk.docs.length = 0;
    sdk.writes = 0;
    sdk.seq = 0;
    sdk.sentLinks.length = 0;
    sdk.completedLinks.length = 0;
    sdk.signIn = () => Promise.resolve();
    sdk.completeLink = () => Promise.resolve();
    sdk.sendLink = () => Promise.resolve();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("keeps the last list when the subscription drops, rather than emptying it", async () => {
    const onError = vi.fn();
    const store = await initialized({ onError });
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    sdk.snapshots.at(-1).next({ docs: [{ id: "a", data: () => ({ title: "A" }) }] });
    expect(emissions).toEqual([[{ id: "a", title: "A" }]]);

    // An expired token, a rules change, or a dropped connection.
    sdk.snapshots.at(-1).onError(new Error("permission-denied"));

    // No second emission: subscribers still hold the list they were given.
    expect(emissions).toHaveLength(1);
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: "permission-denied" }));
  });

  it("does not require an onError handler", async () => {
    const store = await initialized();
    store.subscribe(() => {});
    expect(() => sdk.snapshots.at(-1).onError(new Error("permission-denied"))).not.toThrow();
  });
});

describe("firebaseStore keeps written bookmarks (#358)", () => {
  beforeEach(() => {
    sdk.auth.length = 0;
    sdk.snapshots.length = 0;
    sdk.paths.length = 0;
    sdk.docs.length = 0;
    sdk.writes = 0;
    sdk.seq = 0;
    sdk.sentLinks.length = 0;
    sdk.completedLinks.length = 0;
    sdk.signIn = () => Promise.resolve();
    sdk.completeLink = () => Promise.resolve();
    sdk.sendLink = () => Promise.resolve();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("applies the existence filter of an ordered query, as Firestore does", async () => {
    // The double must hide documents that lack a field named in orderBy(),
    // or a query-ordered regression like #358 stays invisible to the suite.
    sdk.docs.push(
      { id: "positioned", data: { title: "Positioned", position: 1 } },
      { id: "bare", data: { title: "Bare" } }
    );
    const ref = collection({}, "artifacts", "app", "users", "user-1", "bookmarks");

    const snap = await getDocs(query(ref, orderBy("position", "asc")));

    expect(snap.docs.map((d) => d.id)).toEqual(["positioned"]);
  });

  it("keeps a bookmark from create() in the snapshot and in list()", async () => {
    const store = await initialized();
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    const created = await store.create({ title: "Kept", url: "https://kept.example" });

    // One write — no second setDoc to store the id — and one notification.
    expect(sdk.writes).toBe(1);
    expect(emissions).toHaveLength(1);
    expect(emissions[0]).toEqual([
      expect.objectContaining({ id: created.id, title: "Kept", url: "https://kept.example" }),
    ]);

    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ id: created.id, title: "Kept", url: "https://kept.example" });
  });

  it("keeps bookmarks from bulkAdd() in the snapshot and in list()", async () => {
    const store = await initialized();
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    const added = await store.bulkAdd([
      { title: "First", url: "https://first.example" },
      { title: "Second", url: "https://second.example" },
    ]);

    // The import is one commit and one notification for the whole batch.
    expect(sdk.writes).toBe(2);
    expect(emissions).toHaveLength(1);
    expect(emissions[0].map((b) => b.title)).toEqual(["First", "Second"]);

    const listed = await store.list();
    expect(listed.map((b) => b.title)).toEqual(["First", "Second"]);
    expect(listed.map((b) => b.id)).toEqual(added.map((b) => b.id));
  });

  it("orders by position, then title, with position-less documents last", async () => {
    const store = await initialized();
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    sdk.docs.push(
      { id: "mid", data: { title: "Beta", position: 1 } },
      { id: "tail", data: { title: "Aardvark" } },
      { id: "head", data: { title: "alpha", position: 0 } }
    );
    sdk.fireSnapshot();

    // "Aardvark" would sort first by title alone; without a position it is
    // last, not hidden. Title ties compare case-insensitively.
    const titles = ["alpha", "Beta", "Aardvark"];
    expect(emissions.at(-1).map((b) => b.title)).toEqual(titles);

    const listed = await store.list();
    expect(listed.map((b) => b.title)).toEqual(titles);
  });

  it("reorderBookmarks reaches documents an ordered query would have hidden", async () => {
    const store = await initialized();
    sdk.docs.push(
      { id: "visible", data: { title: "Visible", position: 0 } },
      { id: "hidden", data: { title: "Hidden" } }
    );

    await store.reorderBookmarks(["hidden", "visible"]);

    const listed = await store.list();
    expect(listed.map((b) => b.id)).toEqual(["hidden", "visible"]);
    expect(listed.map((b) => b.position)).toEqual([0, 1]);
  });
});

// #407: the document id is a bookmark's identity. The create forms hand the
// store objects carrying a transient `id: null`, and the store used to write
// that into the document and then let it answer on every read — so edits
// routed to create and deletes held null.
describe("firebaseStore document identity (#407)", () => {
  beforeEach(() => {
    sdk.auth.length = 0;
    sdk.snapshots.length = 0;
    sdk.paths.length = 0;
    sdk.docs.length = 0;
    sdk.writes = 0;
    sdk.seq = 0;
    sdk.sentLinks.length = 0;
    sdk.completedLinks.length = 0;
    sdk.signIn = () => Promise.resolve();
    sdk.completeLink = () => Promise.resolve();
    sdk.sendLink = () => Promise.resolve();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("never stores the create form's transient id as document data", async () => {
    const store = await initialized();

    const created = await store.create({
      id: null,
      title: "Form",
      url: "https://form.example",
    });

    expect(sdk.docs[0].data).not.toHaveProperty("id");
    const listed = await store.list();
    expect(listed).toHaveLength(1);
    expect(listed[0].id).toBe(created.id);
  });

  it("lets the document id win over a stale stored id, so delete reaches the document", async () => {
    const store = await initialized();
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    // A document as an older create() wrote it: `id: null` inside the data.
    sdk.docs.push({
      id: "doc-1",
      data: { id: null, title: "Legacy", url: "https://legacy.example" },
    });
    sdk.fireSnapshot();

    expect(emissions.at(-1)).toEqual([expect.objectContaining({ id: "doc-1", title: "Legacy" })]);

    await store.remove("doc-1");

    expect(await store.list()).toEqual([]);
    expect(emissions.at(-1)).toEqual([]);
  });

  it("does not write a patch's id field into the document", async () => {
    const store = await initialized();
    sdk.docs.push({ id: "a", data: { title: "A", url: "https://a.example" } });

    await store.update("a", { id: "a", title: "Renamed" });

    expect(sdk.docs[0].data).toEqual({
      title: "Renamed",
      url: "https://a.example",
      updatedAt: expect.any(String),
    });
  });

  it("writes no id field in bulk payloads, while bulkAdd still returns the generated ids", async () => {
    const store = await initialized();

    const added = await store.bulkAdd([
      { id: null, title: "First", url: "https://first.example" },
      { id: "stale", title: "Second", url: "https://second.example" },
    ]);

    // Import callers match what they added against what is stored (#358), so
    // the returned ids must be the generated ones — but no payload carries an
    // id field (#407).
    expect(added.map((b) => b.id)).toEqual((await store.list()).map((b) => b.id));
    expect(sdk.docs.every((d) => !("id" in d.data))).toBe(true);

    await store.bulkReplace([{ id: "stale", title: "Replaced", url: "https://replaced.example" }]);

    expect(sdk.docs.every((d) => !("id" in d.data))).toBe(true);
    expect(await store.list()).toEqual([
      expect.objectContaining({ title: "Replaced", url: "https://replaced.example" }),
    ]);
  });

  it("putMany writes a full document keyed by uuid, keeping the item's own timestamps", async () => {
    const store = await initialized();

    await store.putMany([
      {
        uuid: "3f2504e0-4f89-4bd3-9a0c-0305e82c3301",
        title: "Synced",
        url: "https://synced.example/",
        updatedAt: "2026-06-01T00:00:00.000Z",
      },
    ]);

    const doc = sdk.docs[0];
    expect(doc.id).toBe("3f2504e0-4f89-4bd3-9a0c-0305e82c3301");
    expect(doc.data.title).toBe("Synced");
    // The sync's timestamps are the bookmark's, not the upload's, and no
    // device id rides along (#407).
    expect(doc.data.updatedAt).toBe("2026-06-01T00:00:00.000Z");
    expect(doc.data).not.toHaveProperty("id");
    const listed = await store.list();
    expect(listed[0].id).toBe("3f2504e0-4f89-4bd3-9a0c-0305e82c3301");
  });

  it("putMany replaces a live document with a tombstone without merging old content (#409 phase 4)", async () => {
    const uuid = "3f2504e0-4f89-4bd3-9a0c-0305e82c3302";
    sdk.docs.push({
      id: uuid,
      data: {
        uuid,
        title: "Secret Title",
        url: "https://secret.example/",
        tags: ["private"],
        description: "Sensitive note",
        updatedAt: "2026-06-01T00:00:00.000Z",
      },
    });
    const store = await initialized();

    await store.putMany([
      {
        uuid,
        deleted: true,
        deletedAt: "2026-06-05T00:00:00.000Z",
        updatedAt: "2026-06-05T00:00:00.000Z",
      },
    ]);

    const doc = sdk.docs.find((d) => d.id === uuid);
    expect(doc.data).toEqual({
      uuid,
      deleted: true,
      deletedAt: "2026-06-05T00:00:00.000Z",
      updatedAt: "2026-06-05T00:00:00.000Z",
    });
    expect(doc.data).not.toHaveProperty("title");
    expect(doc.data).not.toHaveProperty("url");
    expect(doc.data).not.toHaveProperty("tags");
    const listed = await store.list();
    expect(listed.find((b) => b.id === uuid)).toMatchObject({
      id: uuid,
      deleted: true,
      deletedAt: "2026-06-05T00:00:00.000Z",
    });
  });
});

describe("firebaseStore parity with the local stores (#359)", () => {
  let local;

  beforeEach(() => {
    sdk.auth.length = 0;
    sdk.snapshots.length = 0;
    sdk.paths.length = 0;
    sdk.docs.length = 0;
    sdk.writes = 0;
    sdk.seq = 0;
    sdk.sentLinks.length = 0;
    sdk.completedLinks.length = 0;
    sdk.failNextCommit = false;
    sdk.signIn = () => Promise.resolve();
    sdk.completeLink = () => Promise.resolve();
    sdk.sendLink = () => Promise.resolve();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  afterEach(() => {
    // localCompositeStore notifies through a debounce; dropping chrome under
    // a live timer would send it into an API that has gone.
    local?.teardown();
    local = null;
    delete globalThis.chrome;
  });

  it("notifies once for an import larger than one batch", async () => {
    const store = await initialized();
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    const added = await store.bulkAdd(
      Array.from({ length: 1200 }, (_, i) => ({
        title: `Bookmark ${i}`,
        url: `https://example.com/${i}`,
      }))
    );

    // 1,200 operations are three committed batches, and the old code emitted
    // one list per batch — the last two describing a partial import. DESIGN.md:
    // one write, one notification, whatever its size.
    expect(sdk.writes).toBe(1200);
    expect(emissions).toHaveLength(1);
    expect(emissions[0]).toHaveLength(1200);
    expect(added).toHaveLength(1200);
  });

  it("notifies once, with the finished state, for a bulk edit that spans batches", async () => {
    const store = await initialized();
    sdk.docs.push(
      ...Array.from({ length: 600 }, (_, i) => ({
        id: `seed-${i}`,
        data: { title: `Seed ${i}`, url: `https://example.com/${i}` },
      }))
    );
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    await store.updateMany(
      Array.from({ length: 600 }, (_, i) => ({ id: `seed-${i}`, title: `Renamed ${i}` }))
    );

    // The single notification describes the completed write: every rename is
    // in it, not just the first committed chunk.
    expect(emissions).toHaveLength(1);
    expect(emissions[0]).toHaveLength(600);
    expect(emissions[0].every((b) => b.title.startsWith("Renamed "))).toBe(true);
  });

  it("tells listeners what a failed chunked write actually left behind", async () => {
    const onError = vi.fn();
    const store = await initialized({ onError });
    sdk.docs.push(
      { id: "a", data: { title: "A" } },
      { id: "b", data: { title: "B" } },
      { id: "c", data: { title: "C" } }
    );
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    sdk.failNextCommit = true;
    await expect(
      store.updateMany([
        { id: "a", title: "Renamed A" },
        { id: "b", title: "Renamed B" },
        { id: "c", title: "Renamed C" },
      ])
    ).rejects.toThrow(/permission-denied/u);

    // Nothing committed and the held snapshots died with the write, but the
    // release still speaks once — a listener left on a list nothing supports
    // is the #18 mistake in the other direction.
    expect(emissions).toHaveLength(1);
    expect(emissions[0].map((b) => b.title)).toEqual(["A", "B", "C"]);
    expect(onError).not.toHaveBeenCalled();
  });

  it("reorderBookmarks writes the position only, leaving updatedAt alone", async () => {
    const store = await initialized();
    sdk.docs.push(
      { id: "a", data: { title: "A", updatedAt: "2020-01-01T00:00:00.000Z" } },
      { id: "b", data: { title: "B", updatedAt: "2021-01-01T00:00:00.000Z" } }
    );

    await store.reorderBookmarks(["b", "a"]);

    // The local store's reorder is a chrome.bookmarks.move and touches no
    // metadata; stamping every positioned document made Firebase mode the one
    // backend where "Date modified" did not survive a sort.
    const listed = await store.list();
    expect(listed.map((b) => b.id)).toEqual(["b", "a"]);
    expect(listed.map((b) => b.updatedAt)).toEqual([
      "2021-01-01T00:00:00.000Z",
      "2020-01-01T00:00:00.000Z",
    ]);
    expect(listed.map((b) => b.position)).toEqual([0, 1]);
  });

  it("sorts by folder, which the stored folderId field answers", async () => {
    const store = await initialized();
    sdk.docs.push(
      { id: "work", data: { title: "Work page", folderId: "Work" } },
      { id: "root", data: { title: "Root page", folderId: "" } },
      { id: "archive", data: { title: "Archive page", folderId: "Archive" } }
    );

    await store.persistSortedOrder({ sortBy: "folder", order: "asc" });

    // The agent plan's key is "folder"; comparing it raw made every value
    // undefined, every comparison a tie, and the sort a no-op.
    expect((await store.list()).map((b) => b.folderId)).toEqual(["", "Archive", "Work"]);
  });

  it("sorts the two timestamps by instant rather than spelling", async () => {
    const store = await initialized();
    sdk.docs.push(
      {
        id: "spelled-first",
        data: { title: "Spelled first", createdAt: "2026-01-31T23:00:00.000Z" },
      },
      {
        id: "happened-first",
        data: { title: "Happened first", createdAt: "2026-02-01T00:30:00.000+02:00" },
      }
    );

    await store.persistSortedOrder({ sortBy: "createdAt", order: "asc" });

    expect((await store.list()).map((b) => b.title)).toEqual(["Happened first", "Spelled first"]);
  });

  it("answers a sort with the same order the local composite store gives", async () => {
    installFakeChromeBookmarks();
    local = createLocalCompositeStore();
    await local.init();

    // One folder on the local side: chrome keeps subfolders where they sit
    // (#43) and lists the tree, so only bookmarks sharing a folder can express
    // a shared order — and one flat collection is exactly what Firebase mode
    // has. Ties are left out too, because a tie keeps whatever order each
    // store already had.
    const collection = [
      { title: "Zulu", url: "https://z.example", rating: 1, createdAt: "2026-03-02T10:00:00.000Z" },
      {
        title: "Alpha",
        url: "https://a.example",
        rating: 3,
        createdAt: "2026-01-05T10:00:00.000Z",
      },
      { title: "Mike", url: "https://m.example", rating: 2, createdAt: "2026-02-01T10:00:00.000Z" },
    ];
    await local.bulkAdd(collection.map((b) => ({ ...b })));
    const store = await initialized();
    sdk.docs.push(...collection.map((b, i) => ({ id: `seed-${i}`, data: { ...b } })));

    const expectations = {
      title: ["Alpha", "Mike", "Zulu"],
      rating: ["Zulu", "Mike", "Alpha"],
      createdAt: ["Alpha", "Mike", "Zulu"],
    };
    // The same collection and the same sort must give the same order in both
    // stores — the acceptance of #359, held by the comparator being shared.
    for (const sortBy of ["title", "rating", "createdAt"]) {
      await local.persistSortedOrder({ sortBy, order: "asc" });
      await store.persistSortedOrder({ sortBy, order: "asc" });
      const localOrder = (await local.list()).map((b) => b.title);
      expect(localOrder).toEqual(expectations[sortBy]);
      expect((await store.list()).map((b) => b.title)).toEqual(localOrder);
    }
  });
});

// #369: the account is a passwordless email link. Nothing signs in anonymously
// unless explicitly asked, init() says when it is waiting for sign-in and when
// a link was refused, and the email rides the round trip in the app's own
// storage — not the SDK's web-localStorage default.
describe("firebaseStore passwordless sign-in (#369)", () => {
  beforeEach(() => {
    // The web round trip is the default here; the extension-context tests
    // stub chrome themselves and clean up in a finally.
    delete globalThis.chrome;
    sdk.auth.length = 0;
    sdk.snapshots.length = 0;
    sdk.paths.length = 0;
    sdk.docs.length = 0;
    sdk.writes = 0;
    sdk.seq = 0;
    sdk.sentLinks.length = 0;
    sdk.completedLinks.length = 0;
    sdk.signIn = () => Promise.resolve();
    sdk.completeLink = () => Promise.resolve();
    sdk.sendLink = () => Promise.resolve();
    localStorage.clear();
    window.history.replaceState({}, "", "/");
  });

  it("refuses to open with no session and no link, without signing in anonymously", async () => {
    sdk.signIn = vi.fn(() => Promise.resolve());
    const store = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });

    const init = store.init();
    init.catch(() => {});
    await answerAuth(null);

    await expect(init).rejects.toMatchObject({ code: SIGN_IN_REQUIRED });
    expect(sdk.signIn).not.toHaveBeenCalled();
    // The default collection path must never be built without a user (#18).
    expect(sdk.paths.some((path) => path.includes("null"))).toBe(false);
  });

  it("re-opens when a session arrives after the sign-in signal, without a reload", async () => {
    const store = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });
    const emissions = [];
    store.subscribe((all) => emissions.push(all));

    const init = store.init();
    init.catch(() => {});
    await answerAuth(null);
    await expect(init).rejects.toMatchObject({ code: SIGN_IN_REQUIRED });

    // The signal left the auth observer registered: the emailed link
    // completing in another tab, or a restored session, still opens the store.
    await answerAuth({ uid: "user-2" });

    expect(emissions).toEqual([[]]);
    expect(sdk.paths).toContain("artifacts/app/users/user-2/bookmarks");
    await expect(store.list()).resolves.toEqual([]);
  });

  it("signs in anonymously only when explicitly asked", async () => {
    sdk.signIn = vi.fn(() => Promise.resolve());
    const store = newStore();

    const init = store.init();
    await answerAuth(null);
    expect(sdk.signIn).toHaveBeenCalled();
    await answerAuth({ uid: "anon-user" });
    await init;

    expect(sdk.paths).toContain("artifacts/app/users/anon-user/bookmarks");
  });

  it("sends the link with the saved address and a continueUrl back to this app", async () => {
    const store = await initialized();

    await store.sendSignInLink("reader@example.test");

    expect(sdk.sentLinks).toHaveLength(1);
    const { email, settings } = sdk.sentLinks[0];
    expect(email).toBe("reader@example.test");
    expect(settings.handleCodeInApp).toBe(true);
    // The link must land back on the full app's page, whatever origin runs it.
    expect(settings.url).toBe(new URL("index.html", window.location.href).toString());
    expect(savedSignInEmail()).toBe("reader@example.test");
  });

  it("clears the saved address when no link could be sent", async () => {
    const store = await initialized();
    sdk.sendLink = () => Promise.reject(new Error("auth/network-request-failed"));

    await expect(store.sendSignInLink("reader@example.test")).rejects.toThrow(
      /network-request-failed/u
    );

    expect(savedSignInEmail()).toBeNull();
  });

  it("in the extension sends the link with the chromiumapp.org return address", async () => {
    // Chrome blocks web-origin redirects to chrome-extension:// URLs
    // (about:blank#blocked), so the link's continueUrl is the extension's
    // chromiumapp.org address. public/background.js intercepts the return
    // navigation and hands the tab back to chrome-extension://<id>/index.html.
    globalThis.chrome = { runtime: { id: "abcdefghijklmnopqrst" } };
    try {
      const store = await initialized();

      await store.sendSignInLink("reader@example.test");

      const { email, settings } = sdk.sentLinks[0];
      expect(email).toBe("reader@example.test");
      expect(settings.handleCodeInApp).toBe(true);
      expect(settings.url).toBe("https://abcdefghijklmnopqrst.chromiumapp.org/index.html");
      expect(savedSignInEmail()).toBe("reader@example.test");
    } finally {
      delete globalThis.chrome;
    }
  });

  it("completes a landed link and clears the saved address", async () => {
    landSignInLink();
    saveSignInEmail("reader@example.test");
    const landedUrl = window.location.href;
    const store = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });

    const init = store.init();
    await answerAuth({ uid: "user-3" });
    await init;

    expect(sdk.completedLinks).toEqual([{ email: "reader@example.test", url: landedUrl }]);
    expect(savedSignInEmail()).toBeNull();
    expect(sdk.paths).toContain("artifacts/app/users/user-3/bookmarks");
    // The consumed link parameters are gone from the URL: a reload of this tab
    // would otherwise be identified as another sign-in attempt with no address
    // to complete it — the refusal — despite the persisted session.
    expect(window.location.pathname).toBe("/index.html");
    expect(window.location.search).toBe("");
  });

  it("opens on the persisted session when the link-handling tab reloads", async () => {
    landSignInLink();
    saveSignInEmail("reader@example.test");
    const store = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });
    const init = store.init();
    await answerAuth({ uid: "user-4" });
    await init;

    // The reload: a clean URL (the completion stripped the consumed params) and
    // the SDK's persisted session, so no second completion is attempted.
    const reloaded = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });
    const reloadedInit = reloaded.init();
    await answerAuth({ uid: "user-4" });
    await reloadedInit;

    expect(sdk.completedLinks).toHaveLength(1);
    expect(sdk.paths).toContain("artifacts/app/users/user-4/bookmarks");
    await expect(reloaded.list()).resolves.toEqual([]);
  });

  it("refuses a link that fails to complete, keeping the saved address", async () => {
    landSignInLink();
    saveSignInEmail("reader@example.test");
    sdk.completeLink = () => Promise.reject(new Error("auth/invalid-action-code"));
    const store = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });

    const init = store.init();
    init.catch(() => {});

    await expect(init).rejects.toMatchObject({
      code: SIGN_IN_LINK_REFUSED,
      cause: expect.objectContaining({ message: "auth/invalid-action-code" }),
    });
    // The refusal screen names the address the user typed, so it survives.
    expect(savedSignInEmail()).toBe("reader@example.test");
  });

  it("refuses a landed link whose requesting address was never saved", async () => {
    landSignInLink();
    const store = createFirebaseStore({ firebaseConfig: { apiKey: "k" }, appId: "app" });

    const init = store.init();
    init.catch(() => {});

    await expect(init).rejects.toMatchObject({ code: SIGN_IN_LINK_REFUSED });
    expect(sdk.completedLinks).toHaveLength(0);
  });

  it("ends the session on signOut", async () => {
    const store = await initialized();
    await expect(store.signOut()).resolves.toBeUndefined();
  });
});
