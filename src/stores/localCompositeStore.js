// Local composite store: Chrome Bookmarks for storage + localStorage for metadata
// Persists bookmark nodes in Chrome bookmarks; stores additional metadata (description, tags, rating, faviconUrl, urlStatus, timestamps)
// in localStorage keyed by bookmark id. This allows non-destructive metadata alongside native Chrome bookmarks.

import { createChromeBookmarksStore } from "./chromeBookmarksStore.js";
import { sortBookmarksByField } from "./bookmarkSort.js";
import {
  clearTombstones,
  createLocalStorageSyncBase,
  createLocalStorageTombstones,
  pruneTombstones,
  readTombstones,
  recordTombstones,
} from "./syncTombstones.js";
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

// Remove metadata for bookmarks that no longer exist, recording deletion
// tombstones for any orphaned uuid not explicitly retained by the caller.
function pruneOrphanMeta(validIds, keptUuids = new Set()) {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) keys.push(localStorage.key(i));
  const orphanedUuids = [];
  for (const key of orphanMetaKeys(keys, validIds)) {
    const id = key.slice(META_KEY_PREFIX.length);
    const meta = readMeta(id);
    if (isBookmarkUuid(meta.uuid) && !keptUuids.has(meta.uuid)) {
      orphanedUuids.push(meta.uuid);
    }
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
  if (orphanedUuids.length > 0) recordTombstones(orphanedUuids);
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

function resolveEntryUpdatedAt(bookmark, uuid, now, tombstonesMap) {
  const raw = bookmark.updatedAt || now;
  const tombTs = tombstonesMap?.[uuid];
  if (!tombTs) return raw;
  const tombMs = Date.parse(tombTs);
  const rawMs = Date.parse(raw);
  if (Number.isFinite(tombMs) && (!Number.isFinite(rawMs) || rawMs <= tombMs)) {
    return new Date(Math.max(Date.now(), tombMs + 1)).toISOString();
  }
  return raw;
}

function buildMetaEntry(bookmark, node, now, tombstonesMap) {
  const uuid = isBookmarkUuid(bookmark.uuid) ? bookmark.uuid : mintBookmarkUuid();
  return {
    uuid,
    description: bookmark.description || "",
    tags: bookmark.tags || [],
    rating: bookmark.rating || 0,
    faviconUrl: bookmark.faviconUrl || node?.faviconUrl || "",
    urlStatus: bookmark.urlStatus || "valid",
    urlStatusReason: normalizeStatusReason(bookmark.urlStatusReason),
    lastOpenedAt: bookmark.lastOpenedAt || "",
    folderId: bookmark.folderId || "",
    createdAt: bookmark.createdAt || now,
    updatedAt: resolveEntryUpdatedAt(bookmark, uuid, now, tombstonesMap),
  };
}

const NODE_FALLBACK_FIELDS = [
  ["description", ""],
  ["tags", []],
  ["rating", 0],
  ["faviconUrl", ""],
  ["urlStatus", "valid"],
  ["lastOpenedAt", ""],
  ["createdAt", ""],
  ["updatedAt", ""],
  ["folderId", ""],
];

function mergeNodeWithMeta(node, meta) {
  // PERF-01: Accept pre-loaded meta object to avoid per-bookmark localStorage.getItem calls in list()
  const m = meta !== undefined ? meta : readMeta(node.id);
  const merged = {
    ...node,
    urlStatusReason: m.urlStatusReason ?? null,
    uuid: m.uuid ?? null,
  };
  for (const [field, fallback] of NODE_FALLBACK_FIELDS) {
    merged[field] = m[field] ?? node[field] ?? (Array.isArray(fallback) ? [] : fallback);
  }
  return merged;
}

const PATCH_META_FIELDS = [
  ["description", ""],
  ["tags", []],
  ["rating", 0],
  ["faviconUrl", ""],
  ["urlStatus", "valid"],
  ["lastOpenedAt", ""],
  ["folderId", ""],
];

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
  const nextMeta = {
    ...meta,
    urlStatusReason: Object.prototype.hasOwnProperty.call(patch, "urlStatusReason")
      ? normalizeStatusReason(patch.urlStatusReason)
      : (meta.urlStatusReason ?? null),
    createdAt: meta.createdAt ?? "",
    // #409: an explicit patch timestamp is honored, not restamped — the sync
    // engine's applies must carry the moment the change HAPPENED.
    updatedAt: patch.updatedAt ?? new Date().toISOString(),
  };
  for (const [field, fallback] of PATCH_META_FIELDS) {
    nextMeta[field] = patch[field] ?? meta[field] ?? (Array.isArray(fallback) ? [] : fallback);
  }
  writeMeta(id, nextMeta);
}

function scanMetaIds() {
  const ids = new Set();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key?.startsWith(META_KEY_PREFIX)) {
      ids.add(key.slice(META_KEY_PREFIX.length));
    }
  }
  return ids;
}

function scanMetaEntries(validIds) {
  const metaMap = new Map();
  const orphanIds = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(META_KEY_PREFIX)) continue;
    const id = key.slice(META_KEY_PREFIX.length);
    let parsed = null;
    try {
      parsed = JSON.parse(localStorage.getItem(key));
    } catch {}
    if (!validIds.has(id)) {
      orphanIds.push({ id, uuid: parsed && typeof parsed === "object" ? parsed.uuid : null });
    } else if (parsed && typeof parsed === "object") {
      metaMap.set(id, parsed);
    }
  }
  return { metaMap, orphanIds };
}

function recordListOrphans(
  orphanIds,
  items,
  { replacingCount, stale, rootCreated, earlyMetaIds } = {}
) {
  if (replacingCount > 0 || stale || orphanIds.length === 0) return;
  if (items.length === 0 && rootCreated) return;
  const confirmedOrphans = earlyMetaIds
    ? orphanIds.filter((entry) => earlyMetaIds.has(entry.id))
    : orphanIds;
  if (confirmedOrphans.length === 0) return;
  const activeUuids = new Set(items.map((item) => item.uuid).filter(isBookmarkUuid));
  const deletedUuids = confirmedOrphans
    .map((entry) => entry.uuid)
    .filter((uuid) => isBookmarkUuid(uuid) && !activeUuids.has(uuid));
  if (deletedUuids.length > 0) recordTombstones(deletedUuids);
  confirmedOrphans.forEach((entry) => deleteMeta(entry.id));
}

export function createLocalCompositeStore(options = {}) {
  const chromeStore = createChromeBookmarksStore(options);
  let listeners = new Set();
  let notifyTimer = null;
  let unsubChromeStore = null;
  let replacingCount = 0;
  let writeSeq = 0;

  // PERF-03: Debounce notify to prevent cascading list() calls on rapid Chrome bookmark events
  const notify = () => {
    if (notifyTimer) clearTimeout(notifyTimer);
    notifyTimer = setTimeout(async () => {
      notifyTimer = null;
      const all = await api.list();
      listeners.forEach((cb) => cb(all));
    }, 50);
  };

  const withWrite = async (fn) => {
    writeSeq += 1;
    try {
      return await fn();
    } finally {
      writeSeq += 1;
    }
  };

  const api = {
    tombstones: createLocalStorageTombstones(),
    syncBase: createLocalStorageSyncBase(),
    async init() {
      pruneTombstones();
      // Initialize underlying chrome store and subscribe to propagate updates
      await chromeStore.init?.();
      // When chrome changes, refresh and re-emit merged bookmarks
      unsubChromeStore = chromeStore.subscribe?.(() => notify());
      await notify();
    },
    async list() {
      const startSeq = writeSeq;
      // Capture meta keys before reading Chrome so entries created concurrently
      // from another extension surface (e.g., popup) cannot be treated as orphans.
      const earlyMetaIds = scanMetaIds();
      const base = await chromeStore.list();
      const rootCreated = Boolean(chromeStore.wasLastReadRootCreated?.());
      const stale = startSeq !== writeSeq;
      const { metaMap, orphanIds } = scanMetaEntries(new Set(base.map((n) => n.id)));
      const items = base.map((node) => {
        const meta = metaMap.get(node.id) ?? {};
        if (!isBookmarkUuid(meta.uuid)) {
          meta.uuid = mintBookmarkUuid();
          writeMeta(node.id, { ...meta });
        }
        return mergeNodeWithMeta(node, meta);
      });
      recordListOrphans(orphanIds, items, { replacingCount, stale, rootCreated, earlyMetaIds });
      return items;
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
      const result = await withWrite(async () => {
        const tombstonesMap = readTombstones();
        const node = await chromeStore.create({
          title: bookmark.title,
          url: bookmark.url,
          folderId: bookmark.folderId,
        });
        const meta = buildMetaEntry(bookmark, node, new Date().toISOString(), tombstonesMap);
        writeMeta(node.id, meta);
        clearTombstones([meta.uuid]);
        return mergeNodeWithMeta(node);
      });
      await notify();
      return result;
    },
    async update(id, patch) {
      await withWrite(() => writePatch(chromeStore, id, patch));
      await notify();
    },
    // #54: The same write per bookmark, then one notification for the batch.
    async updateMany(patches = []) {
      await withWrite(async () => {
        for (const { id, ...patch } of patches || []) await writePatch(chromeStore, id, patch);
      });
      await notify();
    },
    async remove(id) {
      await withWrite(async () => {
        const removedUuid = readMeta(id).uuid;
        await chromeStore.remove(id);
        if (isBookmarkUuid(removedUuid)) recordTombstones([removedUuid]);
        deleteMeta(id);
      });
      await notify();
    },
    async removeMany(ids = []) {
      await withWrite(async () => {
        const targetIds = ids || [];
        const uuidById = new Map(targetIds.map((id) => [id, readMeta(id).uuid]));
        let removedIds = [];
        if (typeof chromeStore.removeMany === "function") {
          const result = await chromeStore.removeMany(targetIds);
          removedIds = Array.isArray(result) ? result : targetIds;
        } else {
          for (const id of targetIds) {
            try {
              await chromeStore.remove(id);
              removedIds.push(id);
            } catch {
              /* preserve metadata for failed removals */
            }
          }
        }
        const removedUuids = removedIds.map((id) => uuidById.get(id)).filter(isBookmarkUuid);
        if (removedUuids.length > 0) recordTombstones(removedUuids);
        removedIds.forEach(deleteMeta);
      });
      await notify();
    },
    async bulkReplace(bookmarks) {
      replacingCount += 1;
      try {
        await withWrite(async () => {
          const tombstonesMap = readTombstones();
          const createdNodes = await chromeStore.bulkReplace(bookmarks);
          const now = new Date().toISOString();
          const validIds = new Set();
          const keptUuids = new Set();
          for (let i = 0; i < bookmarks.length; i++) {
            const node = createdNodes?.[i];
            if (!node) continue;
            validIds.add(node.id);
            const meta = buildMetaEntry(bookmarks[i], node, now, tombstonesMap);
            keptUuids.add(meta.uuid);
            writeMeta(node.id, meta);
          }
          clearTombstones([...keptUuids]);
          pruneOrphanMeta(validIds, keptUuids);
        });
      } finally {
        replacingCount = Math.max(0, replacingCount - 1);
      }
      await notify();
    },
    async bulkAdd(bookmarks) {
      const createdNodes = await withWrite(async () => {
        const tombstonesMap = readTombstones();
        const nodes = await chromeStore.bulkAdd(bookmarks);
        const now = new Date().toISOString();
        const addedUuids = [];
        for (let i = 0; i < bookmarks.length; i++) {
          const node = nodes[i];
          if (!node) continue;
          const meta = buildMetaEntry(bookmarks[i], node, now, tombstonesMap);
          addedUuids.push(meta.uuid);
          writeMeta(node.id, meta);
        }
        clearTombstones(addedUuids);
        return nodes;
      });
      await notify();
      return createdNodes.map((node) => mergeNodeWithMeta(node));
    },
  };

  return api;
}
