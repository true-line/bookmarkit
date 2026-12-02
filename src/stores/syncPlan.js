// Pure reconciliation planner for the cloud sync engine (#409 / #432).
// Computes per-UUID local and cloud mutations without touching Chrome or Firestore.

import {
  clampIso,
  makeCloudTombstone,
  mergeBookmarks,
  parseBoundedTime,
  sanitizeIncomingBookmark,
  syncedFields,
  syncedView,
  uuidOf,
} from "./syncMerge.js";

export const LOCAL_CREATE_BATCH_SIZE = 25;

function indexLocal(list = []) {
  const map = new Map();
  for (const bookmark of list || []) {
    const uuid = uuidOf(bookmark);
    if (uuid) map.set(uuid, bookmark);
  }
  return map;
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
    const localFields = syncedFields(onLocal);
    if (sanitizeIncomingBookmark(localFields)) {
      recordCloudPush(plan, uuid, { ...localFields, uuid });
      plan.nextLive.set(uuid, localFields);
    }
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

export function buildReconcilePlan({
  localList,
  clouds,
  localTombs,
  cloudTombs,
  syncedBase,
  syncedTombstones,
  source,
  nowMs,
}) {
  const locals = indexLocal(localList);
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

export function commitOutcomes({ uuids, plan, syncedBase, syncedTombstones, baseStore }) {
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
