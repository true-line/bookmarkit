// #360: the store write helpers, lifted out of useBookmarkStore so the hook
// stays readable (and under the code-health line). They are the whole write
// surface the store contract exposes — every one goes through storeRef, records
// its inverse for undo (#56), and leaves notifying to the store itself.
//
// They live in one factory rather than a second hook so there is exactly one
// instance per useBookmarkStore mount: writesRef.current points at the object
// an undo inverse will run against, and it must be the same helpers whose
// `remember` recorded the entry.

import { useCallback } from "react";
import { getMessages } from "../i18n/index.js";
import { previousValuesFor } from "../utils/bulkEdit.js";

/**
 * Build the write helpers for one store mount.
 *
 * @param {object} refs The mount's refs: the published store, the current
 *   list, the undo recorder, and the undoing flag that keeps an inverse from
 *   recording itself.
 */
export function useStoreWrites({ storeRef, bookmarksRef, remember, setImportProgress }) {
  const saveBookmark = useCallback(
    async (bookmarkToSave, showMessage) => {
      if (!storeRef.current) {
        showMessage?.(getMessages()("store.notInitialized"), "error");
        return;
      }
      if (bookmarkToSave.id) {
        const { id, ...patch } = bookmarkToSave;
        const previous = bookmarksRef.current.find((b) => b.id === id);
        const updatedAt = new Date().toISOString();
        await storeRef.current.update(id, { ...patch, updatedAt });
        remember({ kind: "edit", previous });
        return { id, ...patch, updatedAt };
      }
      const created = await storeRef.current.create({
        ...bookmarkToSave,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
      remember({ kind: "create", created });
      return created;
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

  return {
    saveBookmark,
    deleteBookmark,
    deleteBookmarks,
    saveAllBookmarks,
    appendBookmarks,
    persistSortedOrder,
    reorderBookmarks,
    applyBulkEdit,
  };
}
