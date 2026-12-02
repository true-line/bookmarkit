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

import {
  clampIso,
  isCloudTombstone,
  makeCloudTombstone,
  mergeBookmarks,
  parseBoundedTime,
  parseTime,
  sanitizeIncomingBookmark,
  syncedFields,
  syncedView,
  tombstoneTimeOf,
  uuidOf,
} from "./syncMerge.js";
import {
  TOMBSTONE_TTL_MS,
  createMemorySyncBase,
  createMemoryTombstones,
} from "./syncTombstones.js";

const PRUNE_INTERVAL_MS = 60 * 60 * 1000;

function indexLocal(list = []) {
  const map = new Map();
  for (const bookmark of list || []) {
    const uuid = uuidOf(bookmark);
    if (uuid) map.set(uuid, bookmark);
  }
  return map;
}

function indexCloud(list = [], { ttlMs, nowMs, expireOld = false } = {}) {
  const live = new Map();
  const tombs = new Map();
  const expiredIds = [];
  for (const doc of list || []) {
    const uuid = uuidOf(doc);
    if (!uuid) continue;
    if (isCloudTombstone(doc)) {
      const rawDel = tombstoneTimeOf(doc);
      const rawMs = parseTime(rawDel);
      if (!rawMs) {
        if (expireOld) expiredIds.push(uuid);
        continue;
      }
      const delAt = clampIso(rawDel, nowMs);
      if (expireOld && nowMs - parseTime(delAt) > ttlMs) {
        expiredIds.push(uuid);
      } else {
        tombs.set(uuid, delAt);
      }
      continue;
    }
    live.set(uuid, doc);
  }
  return { live, tombs, expiredIds };
}

function createEmptyPlan() {
  return {
    localCreates: [],
    localUpdates: [],
    localRemovals: [],
    recordTombs: [],
    clearTombs: [],
    cloudPuts: [],
    cloudPushUuids: new Set(),
    nextLive: new Map(),
    nextTombs: new Map(),
  };
}

function recordCloudPush(plan, uuid, doc) {
  plan.cloudPuts.push(doc);
  plan.cloudPushUuids.add(uuid);
}

function planLivePair({ uuid, onLocal, onCloud, localDel, base, nowMs, plan }) {
  if (localDel) plan.clearTombs.push(uuid);
  const sanitized = sanitizeIncomingBookmark(onCloud);
  if (!sanitized) {
    plan.nextLive.set(uuid, base ?? syncedFields(onLocal));
    return;
  }
  const { merged, pushToCloud, applyToLocal } = mergeBookmarks(
    base,
    syncedFields(onLocal),
    sanitized,
    { nowMs }
  );
  if (applyToLocal) {
    plan.localUpdates.push({ id: onLocal.id, ...merged, uuid });
  }
  if (pushToCloud) {
    recordCloudPush(plan, uuid, { ...merged, uuid });
  }
  plan.nextLive.set(uuid, merged);
}

function planLocalVsCloudTomb({ uuid, onLocal, cloudDel, localDel, nowMs, plan }) {
  if (parseBoundedTime(cloudDel, nowMs) >= parseBoundedTime(onLocal.updatedAt, nowMs)) {
    plan.localRemovals.push({ uuid, id: onLocal.id });
    plan.recordTombs.push({ uuid, deletedAt: cloudDel });
    plan.nextTombs.set(uuid, cloudDel);
    return;
  }
  if (localDel) plan.clearTombs.push(uuid);
  const fields = syncedFields(onLocal);
  recordCloudPush(plan, uuid, { ...fields, uuid });
  plan.nextLive.set(uuid, fields);
}

function planCloudVsLocalTomb({ uuid, onCloud, localDel, base, nowMs, plan }) {
  const cloudTime = parseBoundedTime(onCloud.updatedAt, nowMs);
  const localDelTime = parseBoundedTime(localDel, nowMs);
  const unchangedSinceSync = base && syncedView(onCloud) === syncedView(base);

  if (unchangedSinceSync || localDelTime >= cloudTime) {
    const rawDel = localDelTime >= cloudTime ? localDel : onCloud.updatedAt || localDel;
    const effectiveDel = clampIso(rawDel, nowMs);
    if (effectiveDel !== localDel) {
      plan.recordTombs.push({ uuid, deletedAt: effectiveDel });
    }
    recordCloudPush(plan, uuid, makeCloudTombstone(uuid, effectiveDel));
    plan.nextTombs.set(uuid, effectiveDel);
    return;
  }

  const sanitized = sanitizeIncomingBookmark(onCloud);
  if (!sanitized) return;

  plan.clearTombs.push(uuid);
  plan.localCreates.push({ uuid, fields: sanitized });
  plan.nextLive.set(uuid, sanitized);
}

function planLocalOnly({ uuid, onLocal, localDel, base, source, plan }) {
  if (localDel) plan.clearTombs.push(uuid);
  if (base && source === "cloud" && syncedView(onLocal) === syncedView(base)) {
    plan.localRemovals.push({ uuid, id: onLocal.id });
    plan.clearTombs.push(uuid);
    return;
  }
  const fields = syncedFields(onLocal);
  recordCloudPush(plan, uuid, { ...fields, uuid });
  plan.nextLive.set(uuid, fields);
}

function planCloudOnly({ uuid, onCloud, prevTomb, nowMs, plan }) {
  if (prevTomb && parseBoundedTime(onCloud.updatedAt, nowMs) <= parseBoundedTime(prevTomb, nowMs)) {
    plan.recordTombs.push({ uuid, deletedAt: prevTomb });
    recordCloudPush(plan, uuid, makeCloudTombstone(uuid, prevTomb));
    plan.nextTombs.set(uuid, prevTomb);
    return;
  }
  const sanitized = sanitizeIncomingBookmark(onCloud);
  if (!sanitized) return;
  plan.localCreates.push({ uuid, fields: sanitized });
  plan.nextLive.set(uuid, sanitized);
}

function planTombstonesOnly({ uuid, localDel, cloudDel, prevTomb, source, nowMs, plan }) {
  if (localDel && cloudDel) {
    const localMs = parseBoundedTime(localDel, nowMs);
    const cloudMs = parseBoundedTime(cloudDel, nowMs);
    if (localMs > cloudMs) {
      recordCloudPush(plan, uuid, makeCloudTombstone(uuid, clampIso(localDel, nowMs)));
      plan.nextTombs.set(uuid, clampIso(localDel, nowMs));
      return;
    }
    if (cloudMs > localMs) {
      plan.recordTombs.push({ uuid, deletedAt: cloudDel });
    }
    plan.nextTombs.set(uuid, cloudDel);
    return;
  }
  if (localDel) {
    if (source === "cloud" && prevTomb === localDel) {
      plan.clearTombs.push(uuid);
      return;
    }
    plan.nextTombs.set(uuid, localDel);
    return;
  }
  if (cloudDel) {
    plan.recordTombs.push({ uuid, deletedAt: cloudDel });
    plan.nextTombs.set(uuid, cloudDel);
  }
}

function planUuid(ctx) {
  const { onLocal, onCloud, localDel, cloudDel } = ctx;
  if (onLocal && onCloud) return planLivePair(ctx);
  if (onLocal && cloudDel) return planLocalVsCloudTomb(ctx);
  if (onCloud && localDel) return planCloudVsLocalTomb(ctx);
  if (onLocal) return planLocalOnly(ctx);
  if (onCloud) return planCloudOnly(ctx);
  return planTombstonesOnly(ctx);
}

function commitOutcomes({ uuids, plan, syncedBase, syncedTombstones, baseStore }) {
  let baseChanged = false;
  for (const uuid of uuids) {
    if (plan.nextLive.has(uuid)) {
      const next = plan.nextLive.get(uuid);
      if (syncedView(syncedBase.get(uuid)) !== syncedView(next) || !syncedBase.has(uuid)) {
        syncedBase.set(uuid, next);
        baseChanged = true;
      }
      syncedTombstones.delete(uuid);
    } else if (plan.nextTombs.has(uuid)) {
      syncedTombstones.set(uuid, plan.nextTombs.get(uuid));
      if (syncedBase.delete(uuid)) baseChanged = true;
    } else {
      if (syncedBase.delete(uuid)) baseChanged = true;
      syncedTombstones.delete(uuid);
    }
  }
  if (baseChanged) baseStore.write(syncedBase);
}

async function applyLocalPlan({ local, tombstones, plan, isActive }) {
  for (const { uuid, fields } of plan.localCreates) {
    await local.create({ ...fields, uuid });
    if (!isActive()) return false;
  }
  if (plan.localUpdates.length > 0) {
    await local.updateMany(plan.localUpdates);
    if (!isActive()) return false;
  }
  if (plan.localRemovals.length > 0) {
    await local.removeMany(plan.localRemovals.map(({ id }) => id));
    if (!isActive()) return false;
  }
  if (plan.recordTombs.length > 0) {
    tombstones.record(plan.recordTombs, { force: true });
  }
  if (plan.clearTombs.length > 0) {
    tombstones.clear(plan.clearTombs);
  }
  return isActive();
}

function buildReconcilePlan({
  locals,
  clouds,
  localTombs,
  cloudTombs,
  syncedBase,
  syncedTombstones,
  source,
  nowMs,
}) {
  const union = new Set([
    ...locals.keys(),
    ...clouds.keys(),
    ...localTombs.keys(),
    ...cloudTombs.keys(),
    ...syncedBase.keys(),
    ...syncedTombstones.keys(),
  ]);
  const plan = createEmptyPlan();
  const nowIso = new Date(nowMs).toISOString();
  for (const uuid of union) {
    planUuid({
      uuid,
      onLocal: locals.get(uuid),
      onCloud: clouds.get(uuid),
      localDel: localTombs.get(uuid),
      cloudDel: cloudTombs.get(uuid),
      base: syncedBase.get(uuid) ?? null,
      prevTomb: syncedTombstones.get(uuid) ?? null,
      source,
      nowMs,
      nowIso,
      plan,
    });
  }
  return { union, plan };
}

function isTransientEmptyRead({ localList, cloudList, localTombs, cloudTombs, syncedBaseSize }) {
  if (localList.length === 0 && localTombs.size === 0 && syncedBaseSize > 0) return true;
  return cloudList.length === 0 && cloudTombs.size === 0 && syncedBaseSize > 1;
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
  let chain = Promise.resolve();

  const isActive = () => active;
  const report = (status, error) => onState?.(error ? { status, error } : { status });

  const reconcileBoth = async (source) => {
    if (!active) return;
    const nowMs = Date.now();
    const shouldPrune = source === "startup" || nowMs - lastPruneMs >= PRUNE_INTERVAL_MS;
    if (shouldPrune) {
      lastPruneMs = nowMs;
      tombstones.prune(tombstoneTtlMs, nowMs);
    }
    const localList = await local.list();
    if (!active) return;
    const cloudList = await cloud.list();
    if (!active) return;

    const {
      live: clouds,
      tombs: cloudTombs,
      expiredIds,
    } = indexCloud(cloudList, {
      ttlMs: tombstoneTtlMs,
      nowMs,
      expireOld: shouldPrune,
    });
    if (shouldPrune && expiredIds.length > 0 && cloud.removeMany) {
      await cloud.removeMany(expiredIds).catch(() => {});
      if (!active) return;
    }

    const localTombs = new Map(Object.entries(tombstones.read()));
    // Guard against transient empty reads mass-tombstoning cloud or wiping local bookmarks.
    if (
      isTransientEmptyRead({
        localList,
        cloudList,
        localTombs,
        cloudTombs,
        syncedBaseSize: syncedBase.size,
      })
    ) {
      return;
    }

    const { union, plan } = buildReconcilePlan({
      locals: indexLocal(localList),
      clouds,
      localTombs,
      cloudTombs,
      syncedBase,
      syncedTombstones,
      source,
      nowMs,
    });

    if (!(await applyLocalPlan({ local, tombstones, plan, isActive }))) return;
    const localSettled = [...union].filter((uuid) => !plan.cloudPushUuids.has(uuid));
    commitOutcomes({ uuids: localSettled, plan, syncedBase, syncedTombstones, baseStore });

    if (plan.cloudPuts.length > 0) {
      await cloud.putMany(plan.cloudPuts);
      if (!active) return;
      commitOutcomes({
        uuids: [...plan.cloudPushUuids],
        plan,
        syncedBase,
        syncedTombstones,
        baseStore,
      });
    }
  };

  const enqueueReconcile = (source) => {
    chain = chain
      .then(() => reconcileBoth(source))
      .catch((error) => {
        if (active) report("error", error);
      });
  };

  const shutdown = () => {
    active = false;
    unsubs.forEach((unsub) => unsub());
    unsubs = [];
    syncedBase = new Map();
    syncedTombstones = new Map();
    lastPruneMs = 0;
    chain = Promise.resolve();
  };

  return {
    async start() {
      report("starting");
      active = true;
      syncedBase = baseStore.read();
      const startup = chain.then(() => reconcileBoth("startup"));
      chain = startup;
      unsubs.push(local.subscribe(() => enqueueReconcile("local")));
      unsubs.push(cloud.subscribe(() => enqueueReconcile("cloud")));
      try {
        await startup;
      } catch (error) {
        shutdown();
        report("error", error);
        throw error;
      }
      report("synced");
    },

    stop() {
      shutdown();
      report("stopped");
    },
  };
}
