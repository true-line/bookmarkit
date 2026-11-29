// ARCH-06: Encapsulates store selection, init, CRUD operations, and subscription.
// ARCH-08: Implements cancelled flag + cleanup to prevent setState-after-unmount.
// UX-06: Exposes importProgress state for bulk-import feedback.
// #56: Every write records how to undo itself, here rather than at each call
// site, so a new caller cannot forget to.

import { useCallback, useRef, useState } from "react";
import { getMessages } from "../i18n/index.js";
import { SIGN_IN_LINK_REFUSED, SIGN_IN_REQUIRED, savedSignInEmail } from "../stores/signIn.js";
import { getStore, STORE_TYPES } from "../stores/index.js";
import { inverseOf } from "../utils/bookmarkUndo.js";
import { previousValuesFor } from "../utils/bulkEdit.js";

const firebaseConfig =
  typeof __firebase_config !== "undefined" ? JSON.parse(__firebase_config) : undefined;
const appId = typeof __app_id !== "undefined" ? __app_id : "default-app-id";
const initialAuthToken =
  typeof __initial_auth_token !== "undefined" ? __initial_auth_token : undefined;

/**
 * @typedef {{ total: number, done: number } | null} ImportProgress
 */

/**
 * #369: Why the app is not showing a collection. Null once the store has been
 * read — including on the local stores, which never set it. `required` is the
 * store's own no-session signal; `pending` names the address a sign-in link
 * was sent to; `refused` is a link that failed to complete, carrying the
 * store's code and the address the round trip saved (the one the user typed
 * before the link landed back in the app).
 * @typedef {{
 *   status: "required" | "pending" | "refused",
 *   code: string | null,
 *   email: string | null,
 * } | null} SignInState
 */

/**
 * Turns a write that happened into an entry the undo history can hold.
 *
 * The `undoing` flag is why this is worth naming: an inverse runs through the
 * ordinary write helpers, and those record too, so without it a second Cmd+Z
 * would redo the write the first one just took back.
 */
const recorderFor =
  ({ recordUndo, undoing, writes }) =>
  (operation) => {
    if (!recordUndo || undoing.current) return;
    const inverse = inverseOf(operation);
    if (!inverse) return;
    recordUndo({
      label: inverse.label,
      destructive: inverse.destructive,
      endsHistory: inverse.endsHistory,
      undo: async () => {
        undoing.current = true;
        try {
          await inverse.apply(writes.current);
        } finally {
          undoing.current = false;
        }
      },
    });
  };

/**
 * @param {(entry: object|null) => void} [recordUndo] Offered the inverse of each
 *   write that succeeds. Surfaces without an undo affordance — the popup — leave
 *   it out and nothing is recorded.
 */
export function useBookmarkStore(recordUndo) {
  const [bookmarks, setBookmarks] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  // #18: Set when the collection could not be opened at all. Distinct from
  // "loaded and empty", which is a legitimate state a user can write into.
  const [loadError, setLoadError] = useState(null);
  const [importProgress, setImportProgress] = useState(null); // UX-06
  // #369: Firebase mode's sign-in states. Null whenever a collection is on
  // screen — the local stores leave it that way for their whole life.
  const [signIn, setSignIn] = useState(null);
  const storeRef = useRef(null);
  // #369: The store behind a sign-in state. Its init() has run and its backend
  // listeners are live — only a session is missing — so the sign-in screen's
  // one action talks to it, and its subscription still carries the first read.
  const signInStoreRef = useRef(null);

  // The current list, read when a write needs to know what it is about to
  // replace. A dependency on `bookmarks` would rebuild every write on every
  // change to the collection.
  const bookmarksRef = useRef(bookmarks);
  bookmarksRef.current = bookmarks;

  const undoingRef = useRef(false);
  // Read at call time: an inverse is expressed in terms of these helpers, and
  // they are only complete once the whole hook has been built.
  const writesRef = useRef(null);

  const remember = useCallback(
    (operation) => recorderFor({ recordUndo, undoing: undoingRef, writes: writesRef })(operation),
    [recordUndo]
  );

  // init() must be called once on mount inside a useEffect with cleanup
  const init = useCallback(
    /**
     * @param {(msg: string, type?: string) => void} showMessage
     * @returns {() => void} cleanup
     */
    (showMessage) => {
      let cancelled = false;
      let opened = false;
      let unsub;
      (async () => {
        const preferred =
          typeof __use_firebase__ !== "undefined" && __use_firebase__
            ? STORE_TYPES.FIREBASE
            : STORE_TYPES.LOCAL;
        const s = await getStore(preferred, {
          firebaseConfig,
          appId,
          initialAuthToken,
          // #18: A store that loses its subscription keeps the last list it
          // emitted rather than emptying it, so the staleness has to be said out
          // loud — otherwise the next save is made against a view we know is old.
          onError: (error) => {
            if (cancelled) return;
            const t = getMessages();
            showMessage?.(
              error?.message
                ? t("store.staleCopyDetail", { detail: error.message })
                : t("store.staleCopy"),
              "error"
            );
          },
        });
        // Subscribed before init() on purpose (#369): the store's first real
        // read announces itself through this subscription, which is how a
        // session arriving after a sign-in state — the emailed link completing
        // in another tab — opens the collection without a reload.
        const publish = (all) => {
          if (cancelled) return;
          if (!opened) {
            opened = true;
            // #18: The store becomes writable only once it has been read.
            // Publishing it before the first read meant a rejected read left
            // the app on an empty list that every write path was happy to add
            // to — the announcement above follows a read, whatever path
            // carried it here.
            storeRef.current = s;
            // The sign-in state is over: the published storeRef owns the store
            // from here, so the mount cleanup releases it exactly once.
            signInStoreRef.current = null;
            setSignIn(null);
            setIsLoading(false);
          }
          setBookmarks(all);
        };
        unsub = s.subscribe(publish);
        try {
          await s.init();
        } catch (error) {
          if (error?.code === SIGN_IN_REQUIRED || error?.code === SIGN_IN_LINK_REFUSED) {
            // A signal, not a failure (#369): the app shows its sign-in
            // screens — no toast, and nothing is written, because the store is
            // only published once a session's first read arrives above. The
            // instance stays reachable for sendSignInLink() meanwhile.
            signInStoreRef.current = s;
            setSignIn({
              status: error.code === SIGN_IN_LINK_REFUSED ? "refused" : "required",
              code: error.code,
              // A refused link is the tail of a round trip, so the address
              // that requested it is what the screen keeps showing.
              email: savedSignInEmail(),
            });
            if (cancelled) {
              s.teardown?.();
              signInStoreRef.current = null;
            }
            return;
          }
          // #18's contract holds for genuine failures: nothing published, and
          // no later push can publish a store whose first read failed.
          unsub?.();
          throw error;
        }
        // #19: An unmount during init still has to release the store's backend
        // listeners, which init() has already registered by this point. Until the
        // read below publishes it, this is the only reference to it — the cleanup
        // function has nothing to reach.
        if (cancelled) {
          s.teardown?.();
          return;
        }
        publish(await s.list());
      })().catch((error) => {
        if (cancelled) return;
        // #18: Without this the failure was an unhandled rejection and isLoading
        // stayed true, leaving the app on a spinner with nothing to explain it.
        setLoadError(error?.message || String(error));
        setIsLoading(false);
        showMessage?.(
          getMessages()("store.couldNotOpen", { detail: error?.message || error }),
          "error"
        );
      });
      return () => {
        cancelled = true;
        unsub?.();
        storeRef.current?.teardown?.();
        storeRef.current = null;
        // #369: the store behind a sign-in state is still this mount's to
        // release. Its auth observer deliberately outlives init(), so an
        // unmount while the sign-in screens show must reach it too — a kept
        // observer could otherwise open a subscription for an abandoned store.
        signInStoreRef.current?.teardown?.();
        signInStoreRef.current = null;
      };
    },
    []
  );

  // #369: The sign-in screen's one action, aimed at the store whose init saw
  // the sign-in signal. Resolving moves the hook to its pending state; the
  // rejection is the screen's to explain.
  const sendSignInLink = useCallback(async (email) => {
    const s = signInStoreRef.current;
    if (!s?.sendSignInLink) {
      throw new Error(getMessages()("store.notInitialized"));
    }
    await s.sendSignInLink(email);
    setSignIn({ status: "pending", code: null, email });
  }, []);

  // #369: End the session and return to the sign-in screens. The list on
  // screen belongs to the account that just left, so nothing of it — the store
  // included, with its subscription against that account's rules — survives
  // the call. Surfacing it in the UI is part 2 of #360; the local stores have
  // no session and quietly ignore this.
  const signOut = useCallback(async () => {
    const s = storeRef.current || signInStoreRef.current;
    if (!s?.signOut) return;
    try {
      await s.signOut();
    } finally {
      s.teardown?.();
      storeRef.current = null;
      signInStoreRef.current = null;
      setBookmarks([]);
      setIsLoading(false);
      setSignIn({ status: "required", code: null, email: null });
    }
  }, []);

  const saveBookmark = useCallback(
    async (bookmarkToSave, showMessage) => {
      if (!storeRef.current) {
        showMessage?.(getMessages()("store.notInitialized"), "error");
        return;
      }
      if (bookmarkToSave.id) {
        const { id, ...patch } = bookmarkToSave;
        const previous = bookmarksRef.current.find((b) => b.id === id);
        await storeRef.current.update(id, { ...patch, updatedAt: new Date().toISOString() });
        remember({ kind: "edit", previous });
      } else {
        const created = await storeRef.current.create({
          ...bookmarkToSave,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        });
        remember({ kind: "create", created });
      }
    },
    [remember]
  );

  const deleteBookmark = useCallback(async (id) => {
    if (!storeRef.current) return;
    await storeRef.current.remove(id);
  }, []);

  const deleteBookmarks = useCallback(
    async (ids) => {
      if (!storeRef.current) return;
      // Captured before the write, and complete with metadata: restoring gutted
      // bookmarks is not restoring them.
      const removed = bookmarksRef.current.filter((b) => ids.includes(b.id));
      if (typeof storeRef.current.removeMany === "function") {
        await storeRef.current.removeMany(ids);
      } else {
        for (const id of ids) {
          try {
            await storeRef.current.remove(id);
          } catch {}
        }
      }
      remember({ kind: "delete", removed });
    },
    [remember]
  );

  const saveAllBookmarks = useCallback(
    async (arr) => {
      if (!storeRef.current) return;
      const replaced = bookmarksRef.current;
      await storeRef.current.bulkReplace(arr);
      remember({ kind: "replaceAll", replaced });
    },
    [remember]
  );

  // UX-06: appendBookmarks shows importProgress during the sequential fallback path
  const appendBookmarks = useCallback(
    async (arr, showMessage) => {
      if (!storeRef.current) return;
      setImportProgress({ total: arr.length, done: 0 });
      const added = [];
      try {
        if (storeRef.current.bulkAdd) {
          added.push(...((await storeRef.current.bulkAdd(arr)) || []));
          setImportProgress({ total: arr.length, done: arr.length });
        } else {
          // Sequential fallback with per-item progress
          for (let i = 0; i < arr.length; i++) {
            added.push(await storeRef.current.create(arr[i]));
            setImportProgress({ total: arr.length, done: i + 1 });
          }
        }
        showMessage?.(getMessages()("store.imported", { count: arr.length }), "success");
      } finally {
        setImportProgress(null);
      }
      remember({ kind: "append", added });
    },
    [remember]
  );

  const persistSortedOrder = useCallback(
    async (params) => {
      if (!storeRef.current) return;
      const order = bookmarksRef.current.map((b) => b.id);
      await storeRef.current.persistSortedOrder?.(params);
      remember({ kind: "reorder", order });
    },
    [remember]
  );

  const reorderBookmarks = useCallback(async (orderedIds) => {
    await storeRef.current?.reorderBookmarks?.(orderedIds);
  }, []);

  // #54: One write and one undo entry for a whole selection. Stores that can do
  // it in a single round-trip say so with updateMany; the rest are walked, which
  // is what the shape of the contract already assumes elsewhere.
  const applyBulkEdit = useCallback(
    async (patches) => {
      if (!storeRef.current || !patches?.length) return;
      const previousPatches = previousValuesFor(patches, bookmarksRef.current);
      if (typeof storeRef.current.updateMany === "function") {
        await storeRef.current.updateMany(patches);
      } else {
        for (const { id, ...patch } of patches) {
          await storeRef.current.update(id, patch);
        }
      }
      remember({ kind: "bulkEdit", previousPatches });
    },
    [remember]
  );

  const writes = {
    saveBookmark,
    deleteBookmarks,
    saveAllBookmarks,
    appendBookmarks,
    reorderBookmarks,
    applyBulkEdit,
  };
  writesRef.current = writes;

  return {
    bookmarks,
    isLoading,
    loadError,
    importProgress,
    signIn,
    storeRef,
    init,
    sendSignInLink,
    signOut,
    deleteBookmark,
    persistSortedOrder,
    ...writes,
  };
}
