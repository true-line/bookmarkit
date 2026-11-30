// Firebase implementation conforming to the common store interface
import { initializeApp } from "firebase/app";
// #369: the web-extension entry point is the one Firebase documents for code
// running in an extension; the browser firebase/auth build is not used anywhere.
import {
  getAuth,
  isSignInWithEmailLink,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  signInAnonymously,
  signInWithCustomToken,
  signInWithEmailLink,
  signOut,
} from "firebase/auth/web-extension";
import {
  getFirestore,
  enableIndexedDbPersistence,
  collection,
  doc,
  onSnapshot,
  addDoc,
  setDoc,
  deleteDoc,
  writeBatch,
  getDocs,
} from "firebase/firestore";
import { chunk, MAX_FIRESTORE_BATCH_OPS } from "./batching.js";
import { sortBookmarksByField } from "./bookmarkSort.js";
import { extensionReturnUrl, isExtensionContext } from "./signInFlow.js";
import {
  SIGN_IN_LINK_REFUSED,
  SIGN_IN_REQUIRED,
  clearSignInEmail,
  saveSignInEmail,
  savedSignInEmail,
} from "./signIn.js";

const signInRequired = () => {
  const error = new Error(
    "No Firebase session, and this page's URL carries no sign-in link to complete one."
  );
  error.code = SIGN_IN_REQUIRED;
  return error;
};

// #360: every createFirebaseStore instance names its app uniquely. Two
// instances can be alive in one page (the adopted connection and the store
// being left, read for the merge decision) — and two instances pointing at
// the SAME project (a reconnect, or a build-time default being re-adopted)
// would trip Firebase's duplicate-app error if they shared a name with
// different configs. Separate apps for the same apiKey restore the same
// persisted session, so the reads stay consistent.
let appSequence = 0;

const signInLinkRefused = (cause) => {
  const error = new Error(
    `The sign-in link could not be completed: ${cause?.message || cause || "it was refused"}.`
  );
  error.code = SIGN_IN_LINK_REFUSED;
  error.cause = cause;
  return error;
};

// #358: Firestore's orderBy() is also an existence filter — a document that
// lacks the ordered field is silently dropped from the result. create() and
// bulkAdd() write no position field, so an ordered read hid exactly the
// bookmarks they had just written, and nothing repaired them later because
// reorderBookmarks() builds from list(). The app reads the collection in full
// anyway, so reads fetch every document and sort here: position ascending,
// documents without a position last, then title (case-insensitive, like
// persistSortedOrder).
const byPositionThenTitle = (a, b) => {
  const posA = typeof a.position === "number" ? a.position : Number.POSITIVE_INFINITY;
  const posB = typeof b.position === "number" ? b.position : Number.POSITIVE_INFINITY;
  if (posA !== posB) return posA - posB;
  const titleA = typeof a.title === "string" ? a.title.toLowerCase() : "";
  const titleB = typeof b.title === "string" ? b.title.toLowerCase() : "";
  return titleA < titleB ? -1 : titleA > titleB ? 1 : 0;
};

/**
 * @param {object} options
 * @param {boolean} [options.allowAnonymous] Ask for an anonymous session when
 *   there is no user and no link. #369: the account is a passwordless email
 *   link — an anonymous account lives and dies with one browser profile — so
 *   nothing but an explicit request (the tests) may sign in anonymously.
 * @param {(error: Error) => void} [options.onError] Reports a failure that
 *   happens after init has resolved — a dropped subscription, say — which has no
 *   call to reject.
 */
export function createFirebaseStore({
  firebaseConfig,
  appId,
  initialAuthToken,
  allowAnonymous = false,
  onError,
}) {
  let listeners = new Set();
  let unsubSnapshot = null;
  let unsubAuth = null;
  let app = null;
  let db = null;
  let auth = null;
  let userId = null;
  // Depth of chunked writes this store is making itself (#359). Every
  // committed batch echoes a snapshot, so while a write is in flight those
  // echoes are dropped and the outermost release notifies once from a fresh
  // read — DESIGN.md's "one write, one notification, whatever its size",
  // which the chrome store keeps the same way.
  let writeDepth = 0;
  // #369: set when init settled on a sign-in signal, so the still-registered
  // auth observer knows a session arriving later must open the collection.
  let authObserverSawSignal = false;

  const notify = (all) => listeners.forEach((cb) => cb(all));

  const collectionRef = () => collection(db, "artifacts", appId, "users", userId, "bookmarks");

  const readAll = async () => {
    const snap = await getDocs(collectionRef());
    // #407: the document id wins over anything stored — a document written by
    // an older create() carries `id: null` in its data, and a spread that let
    // it answer left every later delete and edit holding null.
    return snap.docs.map((d) => ({ ...d.data(), id: d.id })).sort(byPositionThenTitle);
  };

  // #15: Commit a list of write operations in batches of <=500 (the Firestore
  // limit). Each op is a function that applies one write to the passed batch.
  // NOTE: chunking sacrifices cross-chunk atomicity for operations that exceed
  // the limit; a non-destructive/rollback strategy is tracked separately (#18).
  //
  // #359: the whole run is one store write, so the snapshot echoes the
  // batches produce are dropped and the notification happens here — a fresh
  // read once the last commit has landed, on the failure path too, because a
  // batch that throws may leave earlier chunks committed and a listener left
  // on the old list would be exactly the #18 mistake in reverse.
  const commitInChunks = async (ops) => {
    writeDepth += 1;
    try {
      for (const group of chunk(ops, MAX_FIRESTORE_BATCH_OPS)) {
        const batch = writeBatch(db);
        group.forEach((applyOp) => applyOp(batch));
        await batch.commit();
      }
    } finally {
      writeDepth -= 1;
      if (writeDepth === 0) {
        try {
          notify(await readAll());
        } catch (error) {
          // The write may be fine with the read failing behind it; the
          // subscription or the caller reports a read failure instead of
          // this release masking the write's own error.
          console.error("Firestore read after write failed:", error);
          onError?.(error);
        }
      }
    }
  };

  // The open tail: everything after a session exists. Announces the collection
  // it read, so a subscriber that joined while the store was waiting for a
  // sign-in (#369) receives the list the same way a write would announce one.
  const openCollection = async () => {
    // PERF-04: Enable offline persistence so the app works without network on startup.
    try {
      await enableIndexedDbPersistence(db);
    } catch (e) {
      if (e.code === "failed-precondition") {
        // Multiple tabs open — persistence only works in one tab at a time.
        console.warn("Firestore offline persistence unavailable: multiple tabs open.");
      } else if (e.code === "unimplemented") {
        // Browser does not support IndexedDB.
        console.warn("Firestore offline persistence unavailable: browser unsupported.");
      }
    }
    // PERF-04: Subscribe to changes with error handler to detect auth/rules failures
    if (!unsubSnapshot) {
      unsubSnapshot = onSnapshot(
        collectionRef(),
        (snapshot) => {
          // #359: echoes of this store's own chunked writes are dropped here;
          // commitInChunks reads the finished collection once and notifies.
          if (writeDepth > 0) return;
          const all = snapshot.docs
            // Same rule as readAll: the document id wins (#407).
            .map((d) => ({ ...d.data(), id: d.id }))
            .sort(byPositionThenTitle);
          notify(all);
        },
        (error) => {
          // PERF-04: Handle subscription errors (e.g., expired auth token, changed rules)
          // #18: Emitting [] here made every bookmark look deleted, and a save
          // from that view would have been made against an empty list. Keep the
          // last list subscribers received and report the failure instead.
          console.error("Firestore snapshot subscription error:", error);
          onError?.(error);
        }
      );
    }
    try {
      notify(await readAll());
    } catch (error) {
      // A session but no readable collection (refusing rules, say). The
      // subscription reports it; the announcement dying with it must not take
      // the late-arrival open down with a rejection nothing can catch.
      console.error("Firestore read after sign-in failed:", error);
      onError?.(error);
    }
  };

  // #369: The emailed link is the round trip's second half. Completing it is
  // what turns "waiting for sign-in" into a session, on the load that carries
  // the link back into the app.
  const completeSignInLink = async () => {
    const email = savedSignInEmail();
    // signInWithEmailLink() compares the link against the address that
    // requested it, so a link whose address is gone — a reload elsewhere, a
    // cleared store — is a refused round trip, not a retryable failure.
    if (!email) throw signInLinkRefused(new Error("the email that requested it was not saved"));
    try {
      await signInWithEmailLink(auth, email, location.href);
    } catch (cause) {
      // Single-use and unforgiving: expired, already opened, or issued to
      // another address. The saved email stays — the refusal screen names it,
      // and the next send overwrites it.
      throw signInLinkRefused(cause);
    }
    // The round trip is over; the address must not outlive it. Neither may the
    // URL's consumed link parameters: a reload of this tab would otherwise be
    // identified as another sign-in attempt with no address to complete it —
    // the refusal — even though the session is now persisted. The reload lands
    // on a clean URL and opens on the session instead.
    clearSignInEmail();
    if (typeof history !== "undefined") {
      history.replaceState(history.state, "", new URL("index.html", location.href).toString());
    }
  };

  const api = {
    async init() {
      if (!firebaseConfig) throw new Error("firebaseConfig required");
      // A signal rejection leaves the store instance alive for sendSignInLink()
      // and for the observer below, so a re-init must not trip Firebase's
      // duplicate-app error. #360: the name is unique per store instance (see
      // appSequence above) — two instances in one page never collide, whatever
      // their configs.
      app ??= initializeApp(
        firebaseConfig,
        `${firebaseConfig.projectId || "default"}@${++appSequence}`
      );
      auth = getAuth(app);
      db = getFirestore(app);
      if (typeof location !== "undefined" && isSignInWithEmailLink(auth, location.href)) {
        await completeSignInLink();
      }
      await new Promise((resolve, reject) => {
        let settled = false;
        // #18: Sign-in failure used to resolve with userId still null, and every
        // later call then built the path artifacts/<appId>/users/null/bookmarks
        // and threw. Fail init instead, so the caller can say what happened.
        //
        // #19: the listener lives in unsubAuth rather than a local, because both
        // ways of settling leave init without ever seeing a user, and a teardown
        // that could not reach it would leak it.
        const settle = (error) => {
          if (settled) return;
          settled = true;
          authObserverSawSignal = false;
          unsubAuth?.();
          unsubAuth = null;
          if (error) reject(new Error(`Firebase sign-in failed: ${error?.message || error}`));
          else resolve();
        };
        // The signal path rejects init but keeps listening: when a session
        // arrives — the emailed link completing in another tab, or a restored
        // one — the store opens itself and announces the collection.
        const settleWithSignal = (signal) => {
          if (settled) return;
          settled = true;
          authObserverSawSignal = true;
          reject(signal);
        };
        unsubAuth = onAuthStateChanged(
          auth,
          async (user) => {
            if (user) {
              userId = user.uid;
              if (settled && authObserverSawSignal) {
                await openCollection();
                return;
              }
              settle();
              return;
            }
            try {
              if (initialAuthToken) await signInWithCustomToken(auth, initialAuthToken);
              else if (allowAnonymous) await signInAnonymously(auth);
              else {
                settleWithSignal(signInRequired());
                return;
              }
              // Success re-enters this callback with a user.
            } catch (error) {
              settle(error);
            }
          },
          settle
        );
        // The observer may have fired before the unsubscribe existed — but a
        // signal that settled init stays registered for the late-arrival open.
        if (settled && !authObserverSawSignal) {
          unsubAuth?.();
          unsubAuth = null;
        }
      });
      await openCollection();
    },
    async list() {
      return readAll();
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    // #19: Detach the Firestore snapshot and any still-pending auth listener.
    teardown() {
      unsubSnapshot?.();
      unsubSnapshot = null;
      unsubAuth?.();
      unsubAuth = null;
      listeners.clear();
    },
    async create(bookmark) {
      // #358: one write. Readers take the id from the document reference, so
      // the follow-up setDoc that stored it under `id` only cost a second
      // write and a second snapshot notification for the same bookmark.
      //
      // #407: the create forms arrive with a transient `id: null` in the
      // object, and storing it let the read spreads above hand that null back
      // as the bookmark's id — edits then routed to create and deletes held
      // null. Identity is the document's, never document data.
      const { id: _formId, ...data } = bookmark;
      const ref = await addDoc(collectionRef(), {
        ...data,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      return { ...bookmark, id: ref.id };
    },
    async update(id, patch) {
      // #407: `id` here names the document; a patch carrying its own id field
      // must not write it into the data, where a read would let it win.
      const { id: _patchId, ...data } = patch;
      const ref = doc(collectionRef(), id);
      await setDoc(ref, { ...data, updatedAt: new Date().toISOString() }, { merge: true });
    },
    // #54: A bulk edit is one commit rather than one request per bookmark.
    async updateMany(patches = []) {
      if (!patches || patches.length === 0) return;
      const now = new Date().toISOString();
      const ops = patches.map(
        ({ id, ...patch }) =>
          (batch) =>
            batch.set(doc(collectionRef(), id), { ...patch, updatedAt: now }, { merge: true })
      );
      await commitInChunks(ops);
    },
    // #409 phase 2: the sync engine's write. A full document keyed by uuid,
    // holding exactly the fields the local truth carries. Unlike update(),
    // nothing is stamped and no field lingers from an earlier version — the
    // timestamps ride with the item (the cloud mirrors when a change HAPPENED,
    // not when it was uploaded, and last-write-wins compares those).
    async putMany(items = []) {
      if (!items || items.length === 0) return;
      const ops = items.map((item) => {
        const { id: _deviceId, ...data } = item;
        return (batch) => batch.set(doc(collectionRef(), data.uuid), data);
      });
      await commitInChunks(ops);
    },
    async remove(id) {
      const ref = doc(collectionRef(), id);
      await deleteDoc(ref);
    },
    async removeMany(ids = []) {
      if (!ids || ids.length === 0) return;
      const ops = ids.map((id) => (batch) => batch.delete(doc(collectionRef(), id)));
      await commitInChunks(ops);
    },
    async bulkReplace(bookmarks) {
      const snap = await getDocs(collectionRef());
      const ops = [];
      snap.forEach((d) => ops.push((batch) => batch.delete(d.ref)));
      bookmarks.forEach((b, index) => {
        const dref = doc(collectionRef());
        // #407: the replaced bookmarks carry their previous store's ids — not
        // document data; the generated reference is the identity.
        const { id: _replacedId, ...fields } = b;
        const data = {
          ...fields,
          position: typeof b.position === "number" ? b.position : index,
          createdAt: b.createdAt || new Date().toISOString(),
          updatedAt: b.updatedAt || new Date().toISOString(),
        };
        ops.push((batch) => batch.set(dref, data));
      });
      await commitInChunks(ops);
    },
    async bulkAdd(bookmarks) {
      // #358: no position is written, so these documents sort after every
      // positioned one (see byPositionThenTitle). Reorder handles explicit
      // ordering afterward.
      const added = [];
      const ops = [];
      bookmarks.forEach((b) => {
        const dref = doc(collectionRef());
        // #407: identity is the reference; the imported object's own id (a
        // null form id, another store's) is not document data. Callers still
        // get the generated id back.
        const { id: _importedId, ...fields } = b;
        const data = {
          ...fields,
          createdAt: b.createdAt || new Date().toISOString(),
          updatedAt: b.updatedAt || new Date().toISOString(),
        };
        ops.push((batch) => batch.set(dref, data));
        added.push({ ...data, id: dref.id });
      });
      await commitInChunks(ops);
      return added;
    },
    /**
     * Set explicit order using a position field. Items not in orderedIds keep their relative order and are appended.
     */
    async reorderBookmarks(orderedIds = []) {
      const current = await this.list();
      const existingIds = current.map((b) => b.id);
      const orderedSet = new Set(orderedIds);
      const normalized = [
        ...orderedIds.filter((id) => existingIds.includes(id)),
        ...existingIds.filter((id) => !orderedSet.has(id)),
      ];
      // #359: position only. The local store's reorder is a
      // chrome.bookmarks.move and touches no metadata, so "Date modified"
      // survives a sort there — stamping every positioned document here made
      // Firebase mode the one backend where it did not.
      const ops = normalized.map(
        (id, idx) => (batch) =>
          batch.set(doc(collectionRef(), id), { position: idx }, { merge: true })
      );
      await commitInChunks(ops);
    },
    /**
     * Compute a sorted order by field and persist via positions.
     */
    async persistSortedOrder({ sortBy = "title", order = "asc" } = {}) {
      const list = await this.list();
      const orderedIds = sortBookmarksByField(list, { sortBy, order }).map((b) => b.id);
      await this.reorderBookmarks(orderedIds);
    },
    // #369: the first half of the passwordless round trip. Firebase emails a
    // link; on the web its continueUrl is this page's index.html, and in the
    // extension it is https://<extension-id>.chromiumapp.org/index.html (which
    // public/background.js intercepts and hands directly to the extension's
    // index.html). Either way, the action handler lands back where init()
    // completes the sign-in. The address is saved for exactly that round trip
    // and not in the SDK's own web-localStorage slot, which init() does not
    // read.
    async sendSignInLink(email) {
      if (!auth) throw new Error("firebaseConfig required");
      saveSignInEmail(email);
      try {
        await sendSignInLinkToEmail(auth, email, {
          url: isExtensionContext()
            ? extensionReturnUrl()
            : new URL("index.html", location.href).toString(),
          handleCodeInApp: true,
        });
      } catch (error) {
        // No link went out, so there is no round trip to keep the address for.
        clearSignInEmail();
        throw error;
      }
    },
    // #369: exposed for the signed-in state the hook offers; surfacing it in
    // the UI (the wizard's Disconnect) is part 2 of #360.
    async signOut() {
      await signOut(auth);
    },
  };

  return api;
}
