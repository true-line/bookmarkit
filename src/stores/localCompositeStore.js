// Local composite store: Chrome Bookmarks for storage + localStorage for metadata
// Persists bookmark nodes in Chrome bookmarks; stores additional metadata (description, tags, rating, faviconUrl, urlStatus, timestamps)
// in localStorage keyed by bookmark id. This allows non-destructive metadata alongside native Chrome bookmarks.

import { createChromeBookmarksStore } from "./chromeBookmarksStore.js";
import { sortBookmarksByField } from "./bookmarkSort.js";
import { isBookmarkUuid, mintBookmarkUuid } from "../utils/bookmarkUuid.js";
import { normalizeStatusReason } from "../utils/urlStatus.js";

const META_KEY_PREFIX = "bm_meta:"; // localStorage key prefix

/**
 * #16: Given all localStorage keys and the set of bookmark ids that still
 * exist, return the `bm_meta:` keys whose bookmark is gone (orphans to prune).
 * Pure and exported for testing.
 * @param {string[]} storageKeys
 * @param {Set<string>} validIds
 * @returns {string[]}
 */
export function orphanMetaKeys(storageKeys, validIds) {
  return (storageKeys || []).filter(
    (key) => key?.startsWith(META_KEY_PREFIX) && !validIds.has(key.slice(META_KEY_PREFIX.length))
  );
}

// Remove metadata for bookmarks that no longer exist, keeping localStorage from
// growing unbounded across bulkReplace calls (which mint entirely new ids).
function pruneOrphanMeta(validIds) {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  for (const key of orphanMetaKeys(keys, validIds)) {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

function readMeta(id) {
  try {
    const raw = localStorage.getItem(META_KEY_PREFIX + id);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function writeMeta(id, meta) {
  try {
    localStorage.setItem(META_KEY_PREFIX + id, JSON.stringify(meta || {}));
  } catch {}
}

function deleteMeta(id) {
  try {
    localStorage.removeItem(META_KEY_PREFIX + id);
  } catch {}
}

function mergeNodeWithMeta(node, meta) {
  // PERF-01: Accept pre-loaded meta object to avoid per-bookmark localStorage.getItem calls in list()
  const m = meta !== undefined ? meta : readMeta(node.id);
  return {
    ...node,
    description: m.description ?? node.description ?? "",
    tags: m.tags ?? node.tags ?? [],
    rating: m.rating ?? node.rating ?? 0,
    faviconUrl: m.faviconUrl ?? node.faviconUrl ?? "",
    urlStatus: m.urlStatus ?? node.urlStatus ?? "valid",
    // #295: why the last check failed — "http:404", "timeout", "unreachable" —
    // or absent when the verdict is valid, stale, or was never explained.
    urlStatusReason: m.urlStatusReason ?? null,
    // #50: written by opening a bookmark, not by editing one. Absent means never.
    lastOpenedAt: m.lastOpenedAt ?? node.lastOpenedAt ?? "",
    // #409: the cloud-sync identity, minted by the write and read paths below
    // and kept forever — Chrome's own id changes from device to device.
    uuid: m.uuid ?? null,
    createdAt: m.createdAt ?? node.createdAt ?? "",
    updatedAt: m.updatedAt ?? node.updatedAt ?? "",
    // Prefer stored folderId label when present, else underlying node folder
    folderId: m.folderId ?? node.folderId ?? "",
  };
}

/**
 * Write one patch to both halves of the composite: the fields Chrome owns go to
 * the bookmarks API, everything else to metadata. Notifying is left to the
 * caller, so a batch can do it once.
 */
async function writePatch(chromeStore, id, patch) {
  const chromePatch = {};
  if (typeof patch.title === "string") chromePatch.title = patch.title;
  if (typeof patch.url === "string") chromePatch.url = patch.url;
  if (Object.prototype.hasOwnProperty.call(patch, "folderId"))
    chromePatch.folderId = patch.folderId;
  if (Object.keys(chromePatch).length > 0) {
    await chromeStore.update(id, chromePatch);
  }
  const meta = readMeta(id);
  writeMeta(id, {
    ...meta,
    description: patch.description ?? meta.description ?? "",
    tags: patch.tags ?? meta.tags ?? [],
    rating: patch.rating ?? meta.rating ?? 0,
    faviconUrl: patch.faviconUrl ?? meta.faviconUrl ?? "",
    urlStatus: patch.urlStatus ?? meta.urlStatus ?? "valid",
    // #295: unlike the fields above, this one is cleared as well as set — a
    // recovery or a passing re-check writes an explicit null, and `??` would
    // read that as "keep the old failure". Absent means "not part of this patch".
    urlStatusReason: Object.prototype.hasOwnProperty.call(patch, "urlStatusReason")
      ? normalizeStatusReason(patch.urlStatusReason)
      : (meta.urlStatusReason ?? null),
    lastOpenedAt: patch.lastOpenedAt ?? meta.lastOpenedAt ?? "",
    folderId: patch.folderId ?? meta.folderId ?? "",
    createdAt: meta.createdAt ?? "",
    // #409: an explicit patch timestamp is honored, not restamped — the sync
    // engine's applies must carry the moment the change HAPPENED (last-write-
    // wins compares those), and every other caller stamps before it lands.
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  });
}

export function createLocalCompositeStore(options = {}) {
  const chromeStore = createChromeBookmarksStore(options);
  let listeners = new Set();
  let notifyTimer = null;
  let unsubChromeStore = null;

  // PERF-03: Debounce notify to prevent cascading list() calls on rapid Chrome bookmark events
  const notify = () => {
    if (notifyTimer) clearTimeout(notifyTimer);
    notifyTimer = setTimeout(async () => {
      notifyTimer = null;
      const all = await api.list();
      listeners.forEach((cb) => cb(all));
    }, 50);
  };

  const api = {
    async init() {
      // Initialize underlying chrome store and subscribe to propagate updates
      await chromeStore.init?.();
      // When chrome changes, refresh and re-emit merged bookmarks
      unsubChromeStore = chromeStore.subscribe?.(() => notify());
      await notify();
    },
    async list() {
      const base = await chromeStore.list();
      // PERF-01: Single pass over localStorage keys to build a meta Map,
      // replacing N individual getItem calls with one scan.
      const metaMap = new Map();
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key?.startsWith(META_KEY_PREFIX)) {
          const id = key.slice(META_KEY_PREFIX.length);
          try {
            const parsed = JSON.parse(localStorage.getItem(key));
            // A value that parses to a primitive was always tolerated as "no
            // metadata" — the property reads below answered undefined. Keep
            // that tolerance now that the uuid backfill writes to the object
            // (#409 review: one malformed entry must not abort the whole list).
            if (parsed && typeof parsed === "object") metaMap.set(id, parsed);
          } catch {}
        }
      }
      return base.map((node) => {
        const meta = metaMap.get(node.id) ?? {};
        // #409: identity is minted once and kept. A bookmark that predates the
        // uuid — created directly in Chrome, or before this existed — gets one
        // on this read, and every later read of the same node reuses it.
        if (!isBookmarkUuid(meta.uuid)) {
          meta.uuid = mintBookmarkUuid();
          writeMeta(node.id, { ...meta });
        }
        return mergeNodeWithMeta(node, meta);
      });
    },
    /**
     * Reorder persisted bookmark order using underlying chrome store.
     */
    async reorderBookmarks(orderedIds = []) {
      if (typeof chromeStore.reorderBookmarks === "function") {
        await chromeStore.reorderBookmarks(orderedIds);
      }
      await notify();
    },
    /**
     * Persist sorted order for bookmarks according to sortBy and order.
     */
    async persistSortedOrder({ sortBy = "title", order = "asc" } = {}) {
      // Compute sorted order from merged metadata so rating/tags/title work consistently
      const merged = await this.list();
      const orderedIds = sortBookmarksByField(merged, { sortBy, order }).map((b) => b.id);
      if (typeof chromeStore.reorderBookmarks === "function") {
        await chromeStore.reorderBookmarks(orderedIds);
      } else if (typeof chromeStore.persistSortedOrder === "function") {
        await chromeStore.persistSortedOrder({ sortBy, order });
      }
      await notify();
    },
    subscribe(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    // #19: Release the underlying chrome store plus the pending debounced
    // notify, so a discarded store cannot emit after teardown.
    teardown() {
      if (notifyTimer) clearTimeout(notifyTimer);
      notifyTimer = null;
      unsubChromeStore?.();
      unsubChromeStore = null;
      listeners.clear();
      chromeStore.teardown?.();
    },
    async create(bookmark) {
      // Create in chrome first (title/url only supported)
      const node = await chromeStore.create({
        title: bookmark.title,
        url: bookmark.url,
        folderId: bookmark.folderId,
      });
      // Save metadata separately
      const now = new Date().toISOString();
      writeMeta(node.id, {
        // #409: an undo restore or an import may already carry the identity.
        uuid: isBookmarkUuid(bookmark.uuid) ? bookmark.uuid : mintBookmarkUuid(),
        description: bookmark.description || "",
        tags: bookmark.tags || [],
        rating: bookmark.rating || 0,
        faviconUrl: bookmark.faviconUrl || node.faviconUrl || "",
        urlStatus: bookmark.urlStatus || "valid",
        // #409: a bookmark adopted from the cloud arrives with the reason its
        // last check failed — dropping it here would silence that history.
        urlStatusReason: normalizeStatusReason(bookmark.urlStatusReason),
        lastOpenedAt: bookmark.lastOpenedAt || "",
        folderId: bookmark.folderId || "",
        createdAt: bookmark.createdAt || now,
        updatedAt: bookmark.updatedAt || now,
      });
      await notify();
      return mergeNodeWithMeta(node);
    },
    async update(id, patch) {
      await writePatch(chromeStore, id, patch);
      await notify();
    },
    // #54: The same write per bookmark, then one notification for the batch.
    async updateMany(patches = []) {
      for (const { id, ...patch } of patches || []) {
        await writePatch(chromeStore, id, patch);
      }
      await notify();
    },
    async remove(id) {
      await chromeStore.remove(id);
      deleteMeta(id);
      await notify();
    },
    async removeMany(ids = []) {
      if (typeof chromeStore.removeMany === "function") {
        await chromeStore.removeMany(ids);
      } else {
        for (const id of ids) {
          await chromeStore.remove(id).catch(() => {});
        }
      }
      ids.forEach(deleteMeta);
      await notify();
    },
    async bulkReplace(bookmarks) {
      // Replace chrome list with provided entries (title/url only), then write metadata for each.
      // #16: chromeStore.bulkReplace returns the created nodes in input order, so we match by
      // index — this avoids the old title+url lookup that collapsed same-title/url entries and
      // dropped one set of metadata.
      const createdNodes = await chromeStore.bulkReplace(bookmarks);
      const now = new Date().toISOString();
      const validIds = new Set();
      for (let i = 0; i < bookmarks.length; i++) {
        const b = bookmarks[i];
        const node = createdNodes?.[i];
        if (!node) continue;
        validIds.add(node.id);
        writeMeta(node.id, {
          uuid: isBookmarkUuid(b.uuid) ? b.uuid : mintBookmarkUuid(),
          description: b.description || "",
          tags: b.tags || [],
          rating: b.rating || 0,
          faviconUrl: b.faviconUrl || node.faviconUrl || "",
          urlStatus: b.urlStatus || "valid",
          lastOpenedAt: b.lastOpenedAt || "",
          folderId: b.folderId || "",
          createdAt: b.createdAt || now,
          updatedAt: b.updatedAt || now,
        });
      }
      // #16: delete metadata orphaned by the replace (all prior ids are now gone).
      pruneOrphanMeta(validIds);
      await notify();
    },
    async bulkAdd(bookmarks) {
      // Create in chrome
      const createdNodes = await chromeStore.bulkAdd(bookmarks);
      // createdNodes should match bookmarks by index if bulkAdd returns them in order
      const now = new Date().toISOString();

      // We assume createdNodes matches existing bookmarks 1-to-1 in order
      for (let i = 0; i < bookmarks.length; i++) {
        const b = bookmarks[i];
        const node = createdNodes[i];
        if (!node) continue;

        writeMeta(node.id, {
          uuid: isBookmarkUuid(b.uuid) ? b.uuid : mintBookmarkUuid(),
          description: b.description || "",
          tags: b.tags || [],
          rating: b.rating || 0,
          faviconUrl: b.faviconUrl || node.faviconUrl || "",
          urlStatus: b.urlStatus || "valid",
          lastOpenedAt: b.lastOpenedAt || "",
          folderId: b.folderId || "",
          createdAt: b.createdAt || now,
          updatedAt: b.updatedAt || now,
        });
      }
      await notify();
      // Return merged
      return createdNodes.map((node) => mergeNodeWithMeta(node));
    },
  };

  return api;
}
