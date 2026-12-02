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
 * Open the local Chrome bookmarks store and attach optional Firebase Cloud Sync.
 *
 * @param {(entry: object|null) => void} [recordUndo]
 * @param {{ enableSync?: boolean }} [options]
 */
export function useBookmarkStore(recordUndo, { enableSync = true } = {}) {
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
    enableSync,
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
        const hasBookmarksApi = typeof chrome !== "undefined" && Boolean(chrome.bookmarks);
        setStoreUnavailable(!hasBookmarksApi);
        if (!hasBookmarksApi) {
          setIsLoading(false);
          return;
        }

        setActiveStore({ type: STORE_TYPES.LOCAL });
        const s = await getStore(STORE_TYPES.LOCAL, { onError });
        unsub = s.subscribe((all) => publish(s, all));
        try {
          await s.init();
        } catch (error) {
          unsub?.();
          throw error;
        }
        if (localCancelled) {
          s.teardown?.();
          return;
        }
        const data = await s.list();
        publish(s, data);

        if (enableSync && !localCancelled) {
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
    [enableSync, startOverlay, stopOverlay]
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
