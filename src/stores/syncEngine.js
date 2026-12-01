// #409 phase 2: the cloud sync engine.
//
// The requirement it serves: Chrome bookmarks stay the main and only store —
// the local composite — and the cloud is a mirror of it, not a rival. The
// engine holds the two sides together. It keeps one snapshot of what the last
// sync said each bookmark looked like, and both directions are the same move:
// diff the new list against that snapshot, and whatever differs is a change
// from that side, to be written to the other.
//
// The snapshot is updated to the pushed or applied view only after the write
// lands, which does two things. A failed write leaves the snapshot behind, so
// the next notification retries it. And an echo — the notification the write
// itself causes on the other side — differs from the snapshot nowhere, and
// produces no opposite write: content, not bookkeeping, decides, so there are
// no depth flags to leak and no loops.
//
// Identity is the per-bookmark uuid (phase 1), and the cloud document id IS
// the uuid, so a document never carries a bookmark-naming field and #407's
// rule (document id wins, never stored data) holds by construction. Cloud
// documents whose id is not a uuid are not this engine's bookmarks — they are
// the legacy Firestore-mode store's, left untouched until phase 3's adoption.
//
// Conflicts are last-write-wins on the bookmark's own `updatedAt`, decided at
// the initial reconcile. After that, each side's changes simply propagate as
// they arrive: simultaneous edits on two devices resolve by arrival, and
// phase 4 replaces that with field-level last-write-wins over tombstones.
// Until then, one case is deliberately not handled: a deletion made while the
// engine is not running is forgotten — the bookmark comes back on the next
// reconcile, because the cloud still holds it and a snapshot it is absent
// from looks like an adoption. That is what phase 4's tombstones are for, and
// the flag (`bm_sync_enabled`, off everywhere) keeps the engine dark until
// phase 3's wizard offers it.

import { isBookmarkUuid } from "../utils/bookmarkUuid.js";

const SYNCED_FIELDS = [
  "title",
  "url",
  "description",
  "tags",
  "rating",
  "faviconUrl",
  "urlStatus",
  "urlStatusReason",
  "lastOpenedAt",
  "createdAt",
  "updatedAt",
  "folderId",
];

// What each synced field reads as when nothing ever set it — the same defaults
// the composite's merged bookmarks carry, so an adopted cloud item and the
// local bookmark it becomes compare equal byte for byte.
const UNSET = {
  title: "",
  url: "",
  description: "",
  tags: [],
  rating: 0,
  faviconUrl: "",
  urlStatus: "valid",
  urlStatusReason: null,
  lastOpenedAt: "",
  createdAt: "",
  updatedAt: "",
  folderId: "",
};

/** The synced view of a bookmark: exactly what the cloud mirrors, as one string. */
const syncedView = (bookmark) =>
  JSON.stringify(SYNCED_FIELDS.map((field) => bookmark[field] ?? UNSET[field]));

/** The same fields as a plain payload — no device ids, no derived chrome fields. */
const syncedFields = (bookmark) =>
  Object.fromEntries(SYNCED_FIELDS.map((field) => [field, bookmark[field] ?? UNSET[field]]));

/** The uuid a list entry is known by: its own, or the document id it arrived under. */
const uuidOf = (bookmark) => {
  if (isBookmarkUuid(bookmark.uuid)) return bookmark.uuid;
  return isBookmarkUuid(bookmark.id) ? bookmark.id : null;
};

/**
 * Build one sync engine over a local composite store and a cloud store.
 *
 * @param {object} stores
 * @param {object} stores.local The composite store: `list`, `subscribe`,
 *   `create`, `updateMany`, `removeMany`, `teardown`.
 * @param {object} stores.cloud The cloud store: the same surface plus
 *   `putMany` (a full-document write keyed by uuid, timestamps preserved —
 *   `firebaseStore` provides it). Documents are keyed by uuid.
 * @param {(state: { status: "starting" | "synced" | "error" | "stopped", error?: unknown }) => void}
 *   [stores.onState] Reports the engine's coarse state for whatever surface
 *   phase 3 builds on top.
 */
export function createSyncEngine({ local, cloud, onState }) {
  // uuid -> the synced view; the one source of "what has been said".
  let syncedViews = new Map();
  // uuid -> the local bookmark's device id, so a removal can find its target.
  let localIds = new Map();
  let unsubs = [];
  // While the engine runs, every queued reconcile checks this before it does
  // anything: after stop(), the subscriptions are gone but notifications may
  // already sit on the chain, and without the guard the first of them would
  // diff against a cleared snapshot and upload the whole collection.
  let active = false;
  // Reconciles are serialized: the cloud's snapshot listener does not debounce,
  // so a write's echo arrives while the write that caused it is still in
  // flight. Queued behind it, the echo re-reads a world the write has already
  // settled, and says nothing — the suppression this engine leans on. Diffing
  // concurrently would race the snapshot and loop.
  let chain = Promise.resolve();

  const report = (status, error) => onState?.(error ? { status, error } : { status });

  /** Index a list by uuid, dropping anything without one. */
  const byUuid = (list) => {
    const map = new Map();
    for (const bookmark of list) {
      const uuid = uuidOf(bookmark);
      if (uuid) map.set(uuid, bookmark);
    }
    return map;
  };

  /**
   * Write remote changes into the local store, then take them into the
   * snapshot — the local notification this causes must find its own work
   * already said, or it would echo back up. Failures propagate: the caller
   * names them, and the snapshot staying behind turns the next notification
   * into a retry.
   */
  const applyLocally = async (creates, updatePatches, removals) => {
    if (creates.length === 0 && updatePatches.length === 0 && removals.length === 0) return;
    const createdIds = new Map();
    for (const item of creates) {
      const uuid = uuidOf(item);
      const node = await local.create({ ...syncedFields(item), uuid });
      createdIds.set(uuid, node.id);
    }
    if (updatePatches.length > 0) await local.updateMany(updatePatches);
    if (removals.length > 0) await local.removeMany(removals.map(({ id }) => id));
    if (!active) return; // stopped mid-apply: the state is no longer ours to touch
    for (const item of creates) {
      const uuid = uuidOf(item);
      syncedViews.set(uuid, syncedView(item));
      localIds.set(uuid, createdIds.get(uuid) ?? localIds.get(uuid) ?? null);
    }
    for (const patch of updatePatches) syncedViews.set(patch.uuid, syncedView(patch));
    for (const { uuid } of removals) {
      syncedViews.delete(uuid);
      localIds.delete(uuid);
    }
  };

  /**
   * One direction of the sync: diff `next` against the snapshot and write what
   * differs to the other side, through the given write. The snapshot moves only
   * after the write lands, so a refused write is retried by the next
   * notification instead of being swallowed.
   */
  const reconcile = async (next, write) => {
    const nextByUuid = byUuid(next);
    const toWrite = [];
    const toRemove = [];
    for (const [uuid, bookmark] of nextByUuid) {
      const view = syncedView(bookmark);
      if (view !== syncedViews.get(uuid)) {
        toWrite.push(bookmark);
        localIds.set(uuid, bookmark.id);
      }
    }
    for (const uuid of syncedViews.keys()) {
      if (!nextByUuid.has(uuid)) toRemove.push(uuid);
    }
    if (toWrite.length === 0 && toRemove.length === 0) return;
    if (!active) return; // stopped while this reconcile waited on the chain
    try {
      await write(toWrite, toRemove);
    } catch (error) {
      report("error", error);
      return;
    }
    if (!active) return; // stopped mid-write: the snapshot was cleared on purpose
    for (const bookmark of toWrite) syncedViews.set(uuidOf(bookmark), syncedView(bookmark));
    for (const uuid of toRemove) {
      syncedViews.delete(uuid);
      localIds.delete(uuid);
    }
  };

  // A notification is a tick, not a state: by the time its queued reconcile
  // runs, later writes may have landed (notifications are not debounced and
  // can queue up behind each other), so whatever payload the tick rode in on
  // is already history. Every reconcile re-reads the side that changed and
  // diffs what is actually there — a stale payload can never resurrect work
  // the snapshot has already said. Nothing is written when there is nothing
  // to say; a no-op write would only cause another tick on the other side.
  const reconcileLocal = async () => {
    if (!active) return;
    await reconcile(await local.list(), async (toWrite, toRemove) => {
      if (toWrite.length > 0) {
        await cloud.putMany(
          toWrite.map((bookmark) => ({ ...syncedFields(bookmark), uuid: uuidOf(bookmark) }))
        );
      }
      if (toRemove.length > 0) await cloud.removeMany(toRemove);
    });
  };

  const reconcileCloud = async () => {
    if (!active) return;
    await reconcile(await cloud.list(), async (toWrite, toRemove) => {
      // A fresh local read decides how each remote change lands: a uuid the
      // local store never had is a create, one it has is a patch against
      // that bookmark's device id, and a removal needs the id too.
      const held = byUuid(await local.list());
      await applyLocally(
        toWrite.filter((item) => !held.has(uuidOf(item))),
        toWrite
          .filter((item) => held.has(uuidOf(item)))
          .map((item) => ({
            id: held.get(uuidOf(item)).id,
            ...syncedFields(item),
            uuid: uuidOf(item),
          })),
        toRemove.filter((uuid) => held.has(uuid)).map((uuid) => ({ uuid, id: held.get(uuid).id }))
      );
    });
  };

  const handleLocal = () => {
    chain = chain.then(reconcileLocal).catch((error) => report("error", error));
  };

  const handleCloud = () => {
    chain = chain.then(reconcileCloud).catch((error) => report("error", error));
  };

  // Release the subscriptions and drop every trace of the snapshot. Queued
  // reconciles stay on the chain but the `active` guard turns them into
  // no-ops, and a write that is already in flight lands without ever touching
  // the cleared state. A stopped engine and a fresh one share nothing.
  const shutdown = () => {
    active = false;
    unsubs.forEach((unsub) => unsub());
    unsubs = [];
    syncedViews = new Map();
    localIds = new Map();
    chain = Promise.resolve();
  };

  return {
    /**
     * Reconcile once, and stay synced. The subscriptions go up before the
     * initial reconcile runs, and the reconcile itself is queued on the same
     * serialized chain the notifications use — so a store that changes while
     * startup is still reading notifies through the ordinary path, and its
     * reconcile queues behind the initial one and diffs the settled snapshot.
     * Nothing can fall into the gap between the reads and the subscriptions.
     */
    async start() {
      report("starting");
      active = true;
      const startup = chain.then(async () => {
        if (!active) return;
        const locals = byUuid(await local.list());
        const clouds = byUuid(await cloud.list());
        const toPush = [];
        const toCreate = [];
        const toUpdate = [];
        const union = new Set([...locals.keys(), ...clouds.keys()]);
        for (const uuid of union) {
          const onLocal = locals.get(uuid);
          const onCloud = clouds.get(uuid);
          if (onLocal && !onCloud) toPush.push(onLocal);
          else if (onCloud && !onLocal) toCreate.push(onCloud);
          else if (syncedView(onLocal) !== syncedView(onCloud)) {
            // Both sides hold it and they disagree: the bookmark's own updatedAt
            // decides (#409 — last-write-wins at the reconcile).
            const localTime = Date.parse(onLocal.updatedAt ?? "") || 0;
            const cloudTime = Date.parse(onCloud.updatedAt ?? "") || 0;
            if (localTime >= cloudTime) toPush.push(onLocal);
            else toUpdate.push(onCloud);
          }
        }
        // The cloud wins locally first, then the local winners go up, and the
        // snapshot records exactly what was said — the pushed views and the
        // settled agreement, never a fresh read that could silently adopt a
        // change the push never carried.
        localIds = new Map([...locals].map(([uuid, bookmark]) => [uuid, bookmark.id]));
        await applyLocally(
          toCreate,
          toUpdate.map((item) => ({
            id: locals.get(uuidOf(item))?.id,
            ...syncedFields(item),
            uuid: uuidOf(item),
          })),
          []
        );
        if (toPush.length > 0) {
          await cloud.putMany(
            toPush.map((bookmark) => ({ ...syncedFields(bookmark), uuid: uuidOf(bookmark) }))
          );
        }
        if (!active) return;
        for (const bookmark of toPush) {
          syncedViews.set(uuidOf(bookmark), syncedView(bookmark));
        }
        for (const uuid of union) {
          if (!syncedViews.has(uuid)) {
            syncedViews.set(uuid, syncedView(locals.get(uuid) ?? clouds.get(uuid)));
          }
        }
      });
      // Notifications queue behind the startup from here on — subscribing
      // before this line would let one run against an empty snapshot.
      chain = startup;
      unsubs.push(local.subscribe(handleLocal));
      unsubs.push(cloud.subscribe(handleCloud));
      try {
        await startup;
      } catch (error) {
        // Startup never leaves a half-built engine behind: the subscriptions
        // are gone, the snapshot is empty, and the failure is named before it
        // throws.
        shutdown();
        report("error", error);
        throw error;
      }
      report("synced");
    },

    /** Release both subscriptions and forget the snapshot. */
    stop() {
      shutdown();
      report("stopped");
    },
  };
}
