// ARCH-06: Encapsulates store selection, init, CRUD operations, and subscription.
// ARCH-08: Implements cancelled flag + cleanup to prevent setState-after-unmount.
// UX-06: Exposes importProgress state for bulk-import feedback.
// #56: Every write records how to undo itself, here rather than at each call
// site, so a new caller cannot forget to.
//
// #360: Runtime store selection — the hook reads the persisted store choice
// (bm_store) before it calls the factory, and a staged connection
// (bm_store_draft) outranks it: completing the staged round trip is what
// adopts the store. The hook owns the rule; Options and the wizard own the
// consequences.

import { useCallback, useRef, useState } from "react";
import { getMessages } from "../i18n/index.js";
import { SIGN_IN_LINK_REFUSED, SIGN_IN_REQUIRED, savedSignInEmail } from "../stores/signIn.js";
import { STORE_TYPES, getStore } from "../stores/index.js";
import {
  clearStoreChoice,
  clearStoreDraft,
  resolveStoreChoice,
  writeStoreChoice,
} from "../stores/storeSetting.js";
import { useStoreWrites } from "./storeWrites.js";
import { inverseOf } from "../utils/bookmarkUndo.js";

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
 * #360: The merge decision a completed connection can owe the user. A cloud
 * store that already holds bookmarks stops the flow and asks — upload the
 * collection being left anyway, or leave the cloud collection untouched.
 * `previous` is held here so the upload can run without a second read.
 * @typedef {{
 *   cloudCount: number,
 *   previousCount: number,
 *   previous: import("../stores/index.js").Bookmark[],
 * } | null} MergeAsk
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
  // #360: Which store is active, for the Options pill and the wizard's step 1
  // — the choice's shape without its config: nothing here needs the apiKey.
  const [activeStore, setActiveStore] = useState(null);
  // #361: No bookmarks API and no cloud store configured — nothing this build
  // can open. Terminal, unlike loadError: a retry cannot succeed.
  const [storeUnavailable, setStoreUnavailable] = useState(false);
  // #360: The merge question a completed connection can owe the user.
  const [mergeAsk, setMergeAsk] = useState(null);
  // The release of the currently open store — torn down by the next open
  // (reopen) or by unmount, whichever comes first (#19: one teardown per
  // store instance).
  const releaseRef = useRef(null);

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

  // The collection the connection is leaving, for the merge decision (#360
  // requirement 6). Reading never writes, so nothing touches the store being
  // left; a store that cannot be read is one nothing uploads from. The
  // temporary store is torn down however the read ends (#19) — a failed merge
  // read must not leak a backend instance.
  const readPreviousCollection = useCallback(async (previousChoice) => {
    let previous = null;
    try {
      if (previousChoice?.type === STORE_TYPES.FIREBASE) {
        previous = await getStore(STORE_TYPES.FIREBASE, {
          firebaseConfig: previousChoice.firebaseConfig,
          appId: previousChoice.appId,
        });
        await previous.init();
        const list = await previous.list();
        return list;
      }
      if (typeof chrome === "undefined" || !chrome.bookmarks) return [];
      previous = await getStore(STORE_TYPES.LOCAL, {});
      await previous.init?.();
      return await previous.list();
    } catch {
      return [];
    } finally {
      previous?.teardown?.();
    }
  }, []);

  // One open of the store, from choice to published collection. init() runs
  // it once on mount inside a useEffect with cleanup; reopen() releases the
  // current store first, which is what makes switching stores safe (#19).
  const open = useCallback(
    /**
     * @param {(msg: string, type?: string) => void} showMessage
     */
    (showMessage) => {
      let cancelled = false;
      let opened = false;
      let unsub;
      const release = () => {
        cancelled = true;
        unsub?.();
        storeRef.current?.teardown?.();
        storeRef.current = null;
        signInStoreRef.current?.teardown?.();
        signInStoreRef.current = null;
      };
      releaseRef.current = release;

      const publish = (s, all) => {
        if (cancelled) return;
        if (!opened) {
          opened = true;
          // #18: The store becomes writable only once it has been read.
          // Publishing it before the first read meant a rejected read left
          // the app on an empty list that every write path was happy to add
          // to — the announcement follows a read, whatever path carried it.
          storeRef.current = s;
          // The published store may be the very instance a sign-in state held
          // (a late session arriving after #369's signal). Ownership moves to
          // storeRef alone, so the release tears it down exactly once.
          if (signInStoreRef.current === s) signInStoreRef.current = null;
          setSignIn(null);
          setIsLoading(false);
        }
        setBookmarks(all);
      };

      const reportStale = (error) => {
        if (cancelled) return;
        const t = getMessages();
        showMessage?.(
          error?.message
            ? t("store.staleCopyDetail", { detail: error.message })
            : t("store.staleCopy"),
          "error"
        );
      };

      // The ordinary open: wait for a session (or its sign-in screens), then
      // read and subscribe. Shared by the committed choice and the fallback
      // after a staged connection dies.
      const openChoice = async (choice) => {
        setActiveStore({
          type: choice.type,
          projectId: choice.firebaseConfig?.projectId ?? null,
          authDomain: choice.firebaseConfig?.authDomain ?? null,
          appId: choice.appId ?? null,
        });
        const s = await getStore(choice.type, {
          firebaseConfig: choice.firebaseConfig,
          appId: choice.appId,
          initialAuthToken: choice.initialAuthToken,
          // #18: A store that loses its subscription keeps the last list it
          // emitted rather than emptying it, so the staleness has to be said out
          // loud — otherwise the next save is made against a view we know is old.
          onError: reportStale,
        });
        // Subscribed before init() on purpose (#369): the store's first real
        // read announces itself through this subscription, which is how a
        // session arriving after a sign-in state — the emailed link completing
        // in another tab — opens the collection without a reload.
        unsub = s.subscribe((all) => publish(s, all));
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
            if (cancelled) release();
            return null;
          }
          // #18's contract holds for genuine failures: nothing published, and
          // no later push can publish a store whose first read failed.
          unsub?.();
          throw error;
        }
        if (cancelled) {
          s.teardown?.();
          return null;
        }
        const data = await s.list();
        publish(s, data);
        return data;
      };

      (async () => {
        let choice = await resolveStoreChoice();
        // #360: when a staged draft outranks everything, the store the session
        // is about to leave is what the choice would be WITHOUT the draft —
        // the committed one, the build-time default, or the local composite.
        // Captured now: the adoption below must see it even when there is no
        // committed bm_store (a build-time deployment), where readStoreChoice()
        // alone would lose the Firebase collection being left.
        const underlyingChoice = choice.staged
          ? await resolveStoreChoice({ skipDraft: true })
          : null;
        setStoreUnavailable(Boolean(choice.apiMissing));
        if (choice.apiMissing) {
          // #361: no bookmarks API and no cloud store configured. Terminal —
          // a retry cannot succeed; the purposeful screen offers the two ways
          // to get a working store.
          setIsLoading(false);
          return;
        }

        // #360: adoption. The setting is committed only now — sign-in and the
        // first read have both succeeded. Shared by the direct path (the link
        // already landed on this load) and the late path (the link completing
        // in another tab, announced through the staged attempt's subscription)
        // so both commit, clear, and put the merge question the same way.
        const adoptStaged = async (store, firstRead) => {
          const committed = await writeStoreChoice({
            type: STORE_TYPES.FIREBASE,
            firebaseConfig: choice.firebaseConfig,
            appId: choice.appId,
          });
          if (!committed) {
            // The store is live for this mount, but the choice could not be
            // saved — a reload would fall back to the previous store. Keep the
            // draft (the retry happens then) and say so rather than silently
            // demoting the connection.
            showMessage?.(getMessages()("wizard.commitSaveFailed"), "error");
            return;
          }
          await clearStoreDraft();
          const previous = await readPreviousCollection(underlyingChoice);
          // Requirement 6: into an empty cloud store the collection being
          // left uploads automatically; a cloud store that already holds
          // bookmarks stops the flow and asks. Either way the store being
          // left is only ever read.
          if (firstRead.length === 0 && previous.length > 0) {
            await store.bulkAdd(previous);
          } else if (firstRead.length > 0 && previous.length > 0) {
            setMergeAsk({
              cloudCount: firstRead.length,
              previousCount: previous.length,
              previous,
            });
          }
        };

        // #360 requirement 3: a staged connection becomes active only after
        // the link is completed AND a first read has succeeded. The first
        // read is the connection test here — a refused read (bad config,
        // permission-denied) throws, and the draft dies with the previous
        // store left active and the cause named.
        let stagedAttempt = null;
        let stagedRead = null;
        let awaitingLink = false;
        if (choice.staged) {
          let attempt = null;
          try {
            attempt = await getStore(STORE_TYPES.FIREBASE, {
              firebaseConfig: choice.firebaseConfig,
              appId: choice.appId,
              onError: reportStale,
            });
            // Subscribed before init() for the same reason openChoice does it:
            // a session arriving after the sign-in signal — the emailed link
            // completing in another tab — publishes the collection through
            // this subscription, and the first emission it carries runs the
            // SAME adoption as the direct path below (commit, clear, merge
            // question) instead of leaving the draft staged forever.
            unsub = attempt.subscribe((all) => {
              publish(attempt, all);
              if (awaitingLink && !cancelled) {
                awaitingLink = false;
                void adoptStaged(attempt, all);
              }
            });
            await attempt.init();
            stagedRead = await attempt.list();
            stagedAttempt = attempt;
          } catch (error) {
            if (error?.code === SIGN_IN_REQUIRED) {
              // The link has not landed yet — it may still be sitting in the
              // inbox. Keep the draft and the attempt (its auth observer is
              // what re-opens when a session arrives); the wizard's step 2
              // offers a new link. The subscription above stays live and now
              // carries the adoption with it.
              awaitingLink = true;
              signInStoreRef.current = attempt;
              setActiveStore({
                type: STORE_TYPES.FIREBASE,
                projectId: choice.firebaseConfig?.projectId ?? null,
                authDomain: choice.firebaseConfig?.authDomain ?? null,
                appId: choice.appId ?? null,
              });
              setSignIn({ status: "required", code: null, email: savedSignInEmail() });
              setIsLoading(false);
              if (cancelled) release();
              return;
            }
            // A refused link, a refused read, or a dead config: the draft
            // dies, the cause is named, and the previous store stays active.
            // The subscription is dropped without cancelling the open — the
            // fallback below still has to run.
            unsub?.();
            unsub = null;
            attempt?.teardown?.();
            await clearStoreDraft();
            const detail = error?.code || error?.message || String(error);
            showMessage?.(getMessages()("store.connectionFailed", { detail }), "error");
            choice = await resolveStoreChoice();
            setStoreUnavailable(Boolean(choice.apiMissing));
            if (choice.apiMissing) {
              setIsLoading(false);
              return;
            }
          }
        }

        let firstRead;
        if (stagedRead) {
          firstRead = stagedRead;
          setActiveStore({
            type: STORE_TYPES.FIREBASE,
            projectId: choice.firebaseConfig?.projectId ?? null,
            authDomain: choice.firebaseConfig?.authDomain ?? null,
            appId: choice.appId ?? null,
          });
          if (cancelled) {
            stagedAttempt.teardown?.();
            return;
          }
          publish(stagedAttempt, firstRead);
        } else {
          firstRead = await openChoice(choice);
          if (firstRead === null) return; // a sign-in signal took over
        }

        if (cancelled) return;

        if (choice.staged && stagedAttempt) {
          await adoptStaged(stagedAttempt, firstRead);
        }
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
    },
    [readPreviousCollection]
  );

  const init = useCallback(
    /**
     * @param {(msg: string, type?: string) => void} showMessage
     * @returns {() => void} cleanup
     */
    (showMessage) => {
      open(showMessage);
      return () => releaseRef.current?.();
    },
    [open]
  );

  // #360: switching stores re-runs the open against the freshly committed
  // choice. The existing release tears the old store down — its listeners,
  // its subscription — and nothing is written to it during the switch (#19).
  const reopen = useCallback(
    /**
     * @param {(msg: string, type?: string) => void} showMessage
     */
    (showMessage) => {
      releaseRef.current?.();
      setLoadError(null);
      setMergeAsk(null);
      setSignIn(null);
      setIsLoading(true);
      setBookmarks([]);
      open(showMessage);
    },
    [open]
  );

  // #360 requirement 1: Disconnect returns to This device (the local
  // composite store, the default). The cloud collection is never touched —
  // only the choice is cleared, and the next open reads the bookmarks API.
  const disconnect = useCallback(
    /**
     * @param {(msg: string, type?: string) => void} showMessage
     */
    async (showMessage) => {
      await clearStoreChoice();
      reopen(showMessage);
    },
    [reopen]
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
  // the call. The committed choice stays: signing in again re-opens the same
  // store, which is what a locked-out user wants (#360 requirement 13).
  const signOut = useCallback(async () => {
    const s = storeRef.current || signInStoreRef.current;
    if (!s?.signOut) return;
    try {
      await s.signOut();
    } finally {
      releaseRef.current?.();
      setBookmarks([]);
      setIsLoading(false);
      setSignIn({ status: "required", code: null, email: null });
    }
  }, []);

  // #360: the merge decision's two answers. Upload runs through the ordinary
  // bulk write, so the store's own notifications carry it; leaving untouched
  // ends the question without a write.
  const uploadPrevious = useCallback(async () => {
    const ask = mergeAsk;
    setMergeAsk(null);
    if (!ask || !storeRef.current) return;
    await storeRef.current.bulkAdd(ask.previous);
  }, [mergeAsk]);

  const leaveCloudUntouched = useCallback(() => setMergeAsk(null), []);

  const writes = useStoreWrites({
    storeRef,
    bookmarksRef,
    remember,
    setImportProgress,
  });
  writesRef.current = writes;

  return {
    bookmarks,
    isLoading,
    loadError,
    importProgress,
    signIn,
    activeStore,
    storeUnavailable,
    mergeAsk,
    storeRef,
    init,
    reopen,
    disconnect,
    sendSignInLink,
    signOut,
    uploadPrevious,
    leaveCloudUntouched,
    deleteBookmark: writes.deleteBookmark,
    persistSortedOrder: writes.persistSortedOrder,
    ...writes,
  };
}
