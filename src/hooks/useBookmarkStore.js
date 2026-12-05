// ARCH-06: Encapsulates Chrome-bookmarks local composite store + optional Firebase sync overlay (#409).
// ARCH-08: Implements cancelled flag + cleanup to prevent setState-after-unmount.
// #56: Every write records how to undo itself via inverseOf.

import { useCallback, useRef, useState } from "react";
import { getMessages } from "../i18n/index.js";
import { STORE_TYPES, getStore } from "../stores/index.js";
import { resolveCloudSyncTarget } from "../stores/syncSetting.js";
import { useCloudSyncOverlay } from "./useCloudSyncOverlay.js";
import { useStoreWrites } from "./storeWrites.js";
import { inverseOf } from "../utils/bookmarkUndo.js";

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
 * Open the selected bookmark store. Cloud Sync is an extension-only overlay.
 *
 * @param {(entry: object|null) => void} [recordUndo]
 * @param {{ enableSync?: boolean, storeType?: string }} [options]
 */
export function useBookmarkStore(
  recordUndo,
  { enableSync = true, storeType = STORE_TYPES.LOCAL } = {}
) {
  const syncEnabled = enableSync && storeType === STORE_TYPES.LOCAL;
  const [bookmarks, setBookmarks] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [importProgress, setImportProgress] = useState(null);
  const [activeStore, setActiveStore] = useState(null);
  const [storeUnavailable, setStoreUnavailable] = useState(false);

  const storeRef = useRef(null);
  const releaseRef = useRef(null);
  const showMessageRef = useRef(null);
  const cancelledRef = useRef(false);
  const bookmarksRef = useRef(bookmarks);
  bookmarksRef.current = bookmarks;
  const undoingRef = useRef(false);
  const writesRef = useRef(null);

  const overlay = useCloudSyncOverlay({
    storeRef,
    showMessageRef,
    cancelledRef,
    enableSync: syncEnabled,
  });
  const { stopOverlay, resetOverlayState, startOverlay } = overlay;

  const remember = useCallback(
    (operation) => recorderFor({ recordUndo, undoing: undoingRef, writes: writesRef })(operation),
    [recordUndo]
  );

  const open = useCallback(
    (showMessage) => {
      cancelledRef.current = false;
      showMessageRef.current = showMessage;
      let localCancelled = false;
      let opened = false;
      let unsub;

      const release = () => {
        localCancelled = true;
        cancelledRef.current = true;
        unsub?.();
        stopOverlay();
        storeRef.current?.teardown?.();
        storeRef.current = null;
      };
      releaseRef.current = release;

      const publish = (s, all) => {
        if (localCancelled) return;
        if (!opened) {
          opened = true;
          storeRef.current = s;
          setIsLoading(false);
        }
        setBookmarks(all);
      };

      const onError = (error) => {
        if (localCancelled) return;
        const detail = error?.message || String(error);
        showMessage?.(getMessages()("store.staleCopyDetail", { detail }), "error");
      };

      (async () => {
        const unavailable =
          storeType === STORE_TYPES.LOCAL && (typeof chrome === "undefined" || !chrome.bookmarks);
        setStoreUnavailable(unavailable);
        if (unavailable) {
          setIsLoading(false);
          return;
        }

        setActiveStore({ type: storeType });
        const s = await getStore(storeType, { onError });
        if (localCancelled) return s.teardown?.();
        unsub = s.subscribe((all) => publish(s, all));
        try {
          await s.init();
          if (localCancelled) return s.teardown?.();
          publish(s, await s.list());
        } catch (error) {
          unsub?.();
          s.teardown?.();
          throw error;
        }

        if (syncEnabled && !localCancelled) {
          const target = await resolveCloudSyncTarget();
          if (localCancelled || storeRef.current !== s) return;
          await startOverlay(s, target, showMessage);
        }
      })().catch((error) => {
        if (localCancelled) return;
        setLoadError(error?.message || String(error));
        setIsLoading(false);
        showMessage?.(
          getMessages()("store.couldNotOpen", { detail: error?.message || error }),
          "error"
        );
      });
    },
    [storeType, syncEnabled, startOverlay, stopOverlay]
  );

  const init = useCallback(
    (showMessage) => {
      open(showMessage);
      return () => releaseRef.current?.();
    },
    [open]
  );

  const reopen = useCallback(
    (showMessage) => {
      releaseRef.current?.();
      setLoadError(null);
      resetOverlayState();
      setIsLoading(true);
      setBookmarks([]);
      open(showMessage);
    },
    [open, resetOverlayState]
  );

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
    signIn: overlay.signIn,
    activeStore,
    cloudSync: overlay.cloudSync,
    storeUnavailable,
    storeRef,
    init,
    reopen,
    enableCloudSync: overlay.enableCloudSync,
    disableCloudSync: overlay.disableCloudSync,
    disconnect: overlay.disconnect,
    sendSignInLink: overlay.sendSignInLink,
    signOut: overlay.signOut,
    deleteBookmark: writes.deleteBookmark,
    persistSortedOrder: writes.persistSortedOrder,
    ...writes,
  };
}
