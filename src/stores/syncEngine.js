// #409 phase 4: the cloud sync engine.
//
// Chrome bookmarks stay the primary and only local store (`localCompositeStore`);
// Firestore mirrors each bookmark as a full document keyed by uuid alongside
// deleted-bookmark tombstones (`{ uuid, deleted: true, deletedAt, updatedAt }`).
//
// Every reconcile serializes onto one promise chain and compares both sides
// against the persisted/settled agreement (`syncedBase` backed by `bm_sync_base`
// for live bookmarks, `syncedTombstones` for deletions):
// - Concurrent offline or live edits use 3-way field-level merge (`syncMerge`).
// - Deletions record tombstones (`tombstones` / Firestore deleted docs) so offline
//   devices converge on deletes, while edits strictly newer than a tombstone
//   resurrect cleanly. Transient empty reads never mass-delete either side.
// - Expired tombstones (> `tombstoneTtlMs`, default 30 days) are pruned on
//   startup and on subsequent sync activity at least an hour apart.

import { indexCloudDocs, uuidOf } from "./syncMerge.js";
import { LOCAL_CREATE_BATCH_SIZE, buildReconcilePlan, commitOutcomes } from "./syncPlan.js";
import {
  TOMBSTONE_TTL_MS,
  createMemorySyncBase,
  createMemoryTombstones,
} from "./syncTombstones.js";

const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

async function pushCloudPuts({
  cloud,
  puts,
  plan,
  syncedBase,
  syncedTombstones,
  baseStore,
  isActive,
  onProgress,
}) {
  if (puts.length === 0) return true;
  if (puts.length <= LOCAL_CREATE_BATCH_SIZE) {
    await cloud.putMany(puts);
    if (!isActive()) return false;
    commitOutcomes({
      uuids: [...plan.cloudPushUuids],
      plan,
      syncedBase,
      syncedTombstones,
      baseStore,
    });
    return true;
  }
  const total = puts.length;
  onProgress?.({ phase: "pushing", done: 0, total });
  for (let i = 0; i < total; i += LOCAL_CREATE_BATCH_SIZE) {
    const slice = puts.slice(i, i + LOCAL_CREATE_BATCH_SIZE);
    await cloud.putMany(slice);
    if (!isActive()) return false;
    commitOutcomes({
      uuids: slice.map((doc) => doc.uuid),
      plan,
      syncedBase,
      syncedTombstones,
      baseStore,
    });
    onProgress?.({ phase: "pushing", done: Math.min(i + slice.length, total), total });
  }
  return true;
}

async function retrySliceCreates({ local, slice, isActive, onProgress, state }) {
  const existing = await local.list();
  if (!isActive()) return false;
  const presentUuids = new Set((existing || []).map(uuidOf).filter(Boolean));
  let missingCount = 0;
  for (const item of slice) {
    if (!presentUuids.has(item.uuid)) missingCount += 1;
  }
  state.done += slice.length - missingCount;
  if (slice.length - missingCount > 0) {
    onProgress?.({ phase: "pulling", done: state.done, total: state.total });
  }
  for (const { uuid, fields } of slice) {
    if (presentUuids.has(uuid)) continue;
    await local.create({ ...fields, uuid });
    if (!isActive()) return false;
    state.done += 1;
    onProgress?.({ phase: "pulling", done: state.done, total: state.total });
  }
  return true;
}

async function applyLocalCreates({ local, creates, isActive, onProgress, state }) {
  if (creates.length === 0) return true;
  if (typeof local.bulkAdd === "function") {
    for (let i = 0; i < creates.length; i += LOCAL_CREATE_BATCH_SIZE) {
      const slice = creates.slice(i, i + LOCAL_CREATE_BATCH_SIZE);
      try {
        await local.bulkAdd(slice.map(({ uuid, fields }) => ({ ...fields, uuid })));
      } catch {
        if (!isActive()) return false;
        if (!(await retrySliceCreates({ local, slice, isActive, onProgress, state }))) {
          return false;
        }
        continue;
      }
      if (!isActive()) return false;
      state.done += slice.length;
      onProgress?.({ phase: "pulling", done: state.done, total: state.total });
    }
    return true;
  }
  for (const { uuid, fields } of creates) {
    await local.create({ ...fields, uuid });
    if (!isActive()) return false;
    state.done += 1;
    onProgress?.({ phase: "pulling", done: state.done, total: state.total });
  }
  return true;
}

async function applyLocalPlan({ local, tombstones, plan, isActive, onProgress }) {
  const total = plan.localCreates.length + plan.localUpdates.length + plan.localRemovals.length;
  const state = { done: 0, total };
  if (total > 0) onProgress?.({ phase: "pulling", done: 0, total });

  if (
    !(await applyLocalCreates({ local, creates: plan.localCreates, isActive, onProgress, state }))
  ) {
    return false;
  }
  if (plan.localUpdates.length > 0) {
    await local.updateMany(plan.localUpdates);
    if (!isActive()) return false;
    state.done += plan.localUpdates.length;
    onProgress?.({ phase: "pulling", done: state.done, total });
  }
  if (plan.localRemovals.length > 0) {
    await local.removeMany(plan.localRemovals.map(({ id }) => id));
    if (!isActive()) return false;
    state.done += plan.localRemovals.length;
    onProgress?.({ phase: "pulling", done: state.done, total });
  }
  if (plan.recordTombs.length > 0) tombstones.record(plan.recordTombs, { force: true });
  if (plan.clearTombs.length > 0) tombstones.clear(plan.clearTombs);
  return isActive();
}

function tombstonesChanged(a, b) {
  if (a.size !== b.size) return true;
  for (const [k, v] of a) if (b.get(k) !== v) return true;
  return false;
}

function isEmptyCloudSnapshot({ cloudList, cloudTombs, syncedBaseSize, source }) {
  return (
    source === "cloud" && cloudList.length === 0 && cloudTombs.size === 0 && syncedBaseSize >= 1
  );
}

async function loadCloudSnapshot({
  cloud,
  ttlMs,
  nowMs,
  expireOld,
  syncedBaseSize,
  source,
  isActive,
}) {
  let cloudList = await cloud.list();
  if (!isActive()) return null;
  let indexed = indexCloudDocs(cloudList, { ttlMs, nowMs, expireOld });
  if (isEmptyCloudSnapshot({ cloudList, cloudTombs: indexed.tombs, syncedBaseSize, source })) {
    cloudList = await cloud.list();
    if (!isActive()) return null;
    indexed = indexCloudDocs(cloudList, { ttlMs, nowMs, expireOld });
  }
  return indexed;
}

async function loadReconcileInputs({
  local,
  cloud,
  tombstones,
  tombstoneTtlMs,
  shouldPrune,
  syncedBase,
  source,
  nowMs,
  isActive,
}) {
  let localList = await local.list();
  if (!isActive()) return null;
  let localTombs = new Map(Object.entries(tombstones.read()));
  const snapshot = await loadCloudSnapshot({
    cloud,
    ttlMs: tombstoneTtlMs,
    nowMs,
    expireOld: shouldPrune,
    syncedBaseSize: syncedBase.size,
    source,
    isActive,
  });
  if (!snapshot) return null;
  if (shouldPrune && snapshot.expiredIds.length > 0 && cloud.removeMany) {
    await cloud.removeMany(snapshot.expiredIds).catch(() => {});
    if (!isActive()) return null;
  }
  const latestTombs = new Map(Object.entries(tombstones.read()));
  if (tombstonesChanged(localTombs, latestTombs)) {
    localList = await local.list();
    if (!isActive()) return null;
    localTombs = new Map(Object.entries(tombstones.read()));
  }
  if (localList.length === 0 && localTombs.size === 0 && syncedBase.size > 0) return null;
  return { localList, localTombs, clouds: snapshot.live, cloudTombs: snapshot.tombs };
}

export function createSyncEngine({
  local,
  cloud,
  tombstones = local?.tombstones ?? createMemoryTombstones(),
  baseStore = local?.syncBase ?? createMemorySyncBase(),
  tombstoneTtlMs = TOMBSTONE_TTL_MS,
  onState,
}) {
  let syncedBase = new Map();
  let syncedTombstones = new Map();
  let unsubs = [];
  let active = false;
  let lastPruneMs = 0;
  let running = false;
  let hadError = false;
  let pendingSources = [];

  const isActive = () => active;
  const report = (status, error) => {
    if (status === "error") hadError = true;
    else if (status === "synced") hadError = false;
    onState?.(error ? { status, error } : { status });
  };

  const reconcileBoth = async (source) => {
    if (!active) return;
    const nowMs = Date.now();
    const shouldPrune = source === "startup" || nowMs - lastPruneMs >= PRUNE_INTERVAL_MS;
    if (shouldPrune) {
      lastPruneMs = nowMs;
      tombstones.prune(tombstoneTtlMs, nowMs);
    }
    const inputs = await loadReconcileInputs({
      local,
      cloud,
      tombstones,
      tombstoneTtlMs,
      shouldPrune,
      syncedBase,
      source,
      nowMs,
      isActive,
    });
    if (!inputs) return;

    const { union, plan } = buildReconcilePlan({
      ...inputs,
      syncedBase,
      syncedTombstones,
      source,
      nowMs,
    });

    let reportedSyncing = false;
    const reportProgress = (progress) => {
      if (!active) return;
      reportedSyncing = true;
      onState?.({ status: "syncing", progress });
    };
    if (
      !(await applyLocalPlan({ local, tombstones, plan, isActive, onProgress: reportProgress }))
    ) {
      return;
    }
    const localSettled = [...union].filter((uuid) => !plan.cloudPushUuids.has(uuid));
    commitOutcomes({ uuids: localSettled, plan, syncedBase, syncedTombstones, baseStore });

    if (
      !(await pushCloudPuts({
        cloud,
        puts: plan.cloudPuts,
        plan,
        syncedBase,
        syncedTombstones,
        baseStore,
        isActive,
        onProgress: reportProgress,
      }))
    ) {
      return;
    }
    if (source !== "startup" && (reportedSyncing || hadError) && active) report("synced");
  };

  const drainQueue = async () => {
    if (running) return;
    running = true;
    try {
      while (active && pendingSources.length > 0) {
        const nextSource = pendingSources.shift();
        try {
          await reconcileBoth(nextSource);
        } catch (error) {
          if (active) report("error", error);
        }
      }
    } finally {
      running = false;
    }
  };

  const enqueueReconcile = (source) => {
    if (!active) return;
    if (!pendingSources.includes(source)) pendingSources.push(source);
    if (!running) void drainQueue();
  };

  const shutdown = () => {
    active = false;
    unsubs.forEach((unsub) => unsub());
    unsubs = [];
    pendingSources = [];
    running = false;
    syncedBase = new Map();
    syncedTombstones = new Map();
    lastPruneMs = 0;
    hadError = false;
  };

  return {
    async start() {
      report("starting");
      active = true;
      running = true;
      syncedBase = baseStore.read();
      unsubs.push(local.subscribe(() => enqueueReconcile("local")));
      unsubs.push(cloud.subscribe(() => enqueueReconcile("cloud")));
      try {
        await reconcileBoth("startup");
      } catch (error) {
        shutdown();
        report("error", error);
        throw error;
      } finally {
        running = false;
      }
      if (active) report("synced");
      if (active && pendingSources.length > 0) void drainQueue();
    },

    stop() {
      shutdown();
      report("stopped");
    },
  };
}
