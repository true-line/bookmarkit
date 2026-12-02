// #409 phase 4: local deletion tombstones (`bm_tombstones`) and persisted sync
// baseline (`bm_sync_base`) for offline/multi-device cloud sync.
// Kept SDK-free so importing this from localCompositeStore or syncEngine
// never pulls Firebase SDKs into the initial bundle.

import { isBookmarkUuid } from "../utils/bookmarkUuid.js";

export const TOMBSTONE_KEY = "bm_tombstones";
export const SYNC_BASE_KEY = "bm_sync_base";
export const TOMBSTONE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

function isValidIso(value) {
  return typeof value === "string" && value.length > 0 && Number.isFinite(Date.parse(value));
}

function sanitizeTombstoneMap(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const clean = {};
  for (const [uuid, ts] of Object.entries(raw)) {
    if (isBookmarkUuid(uuid) && isValidIso(ts)) {
      clean[uuid] = ts;
    }
  }
  return clean;
}

function writeTombstoneMap(map) {
  try {
    if (Object.keys(map).length === 0) {
      localStorage.removeItem(TOMBSTONE_KEY);
    } else {
      localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(map));
    }
  } catch {
    /* ignore storage quota or availability errors */
  }
}

export function readTombstones() {
  try {
    const raw = localStorage.getItem(TOMBSTONE_KEY);
    if (!raw) return {};
    return sanitizeTombstoneMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

function parseRecordEntry(entry, fallbackIso) {
  const uuid = typeof entry === "string" ? entry : entry?.uuid;
  if (!isBookmarkUuid(uuid)) return null;
  const candidate = typeof entry === "object" && entry !== null ? entry.deletedAt : null;
  return { uuid, deletedAt: isValidIso(candidate) ? candidate : fallbackIso };
}

function applyRecord(map, entries = [], { nowIso, force = false } = {}) {
  const fallbackIso = isValidIso(nowIso) ? nowIso : new Date().toISOString();
  let changed = false;
  for (const raw of entries || []) {
    const parsed = parseRecordEntry(raw, fallbackIso);
    if (!parsed) continue;
    const { uuid, deletedAt } = parsed;
    const existing = map[uuid];
    if (!force && existing && Date.parse(deletedAt) < Date.parse(existing)) continue;
    if (existing !== deletedAt) {
      map[uuid] = deletedAt;
      changed = true;
    }
  }
  return changed;
}

function applyClear(map, uuids = []) {
  let changed = false;
  for (const uuid of uuids || []) {
    if (isBookmarkUuid(uuid) && Object.prototype.hasOwnProperty.call(map, uuid)) {
      delete map[uuid];
      changed = true;
    }
  }
  return changed;
}

function applyPrune(map, maxAgeMs = TOMBSTONE_TTL_MS, nowMs = Date.now()) {
  const pruned = [];
  for (const [uuid, ts] of Object.entries(map)) {
    if (!isValidIso(ts) || nowMs - Date.parse(ts) > maxAgeMs) {
      delete map[uuid];
      pruned.push(uuid);
    }
  }
  return pruned;
}

function buildTombstoneStore(load, save) {
  return {
    read: () => load(),
    record(entries = [], options = {}) {
      const next = load();
      if (applyRecord(next, entries, options)) save(next);
      return next;
    },
    clear(uuids = []) {
      const next = load();
      if (applyClear(next, uuids)) save(next);
      return next;
    },
    prune(maxAgeMs = TOMBSTONE_TTL_MS, nowMs = Date.now()) {
      const next = load();
      const pruned = applyPrune(next, maxAgeMs, nowMs);
      if (pruned.length > 0) save(next);
      return pruned;
    },
  };
}

export function createLocalStorageTombstones() {
  return buildTombstoneStore(readTombstones, writeTombstoneMap);
}

export function createMemoryTombstones(initial = {}) {
  let state = sanitizeTombstoneMap(initial);
  return buildTombstoneStore(
    () => ({ ...state }),
    (next) => {
      state = sanitizeTombstoneMap(next);
    }
  );
}

const defaultStore = createLocalStorageTombstones();

export const recordTombstones = (entries = [], options = {}) =>
  defaultStore.record(entries, options);
export const clearTombstones = (uuids = []) => defaultStore.clear(uuids);
export const pruneTombstones = (maxAgeMs = TOMBSTONE_TTL_MS, nowMs = Date.now()) =>
  defaultStore.prune(maxAgeMs, nowMs);

function sanitizeBaseEntries(raw) {
  const clean = new Map();
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return clean;
  const entries = raw instanceof Map ? raw.entries() : Object.entries(raw);
  for (const [uuid, fields] of entries) {
    if (isBookmarkUuid(uuid) && fields && typeof fields === "object" && !Array.isArray(fields)) {
      clean.set(uuid, { ...fields });
    }
  }
  return clean;
}

export function readSyncBase() {
  try {
    const raw = localStorage.getItem(SYNC_BASE_KEY);
    if (!raw) return new Map();
    return sanitizeBaseEntries(JSON.parse(raw));
  } catch {
    return new Map();
  }
}

export function writeSyncBase(map) {
  try {
    const clean = sanitizeBaseEntries(map);
    if (clean.size === 0) {
      localStorage.removeItem(SYNC_BASE_KEY);
    } else {
      localStorage.setItem(SYNC_BASE_KEY, JSON.stringify(Object.fromEntries(clean)));
    }
  } catch {
    /* ignore storage quota or availability errors */
  }
}

export function clearSyncBase() {
  try {
    localStorage.removeItem(SYNC_BASE_KEY);
  } catch {
    /* ignore */
  }
}

export function createLocalStorageSyncBase() {
  return { read: readSyncBase, write: writeSyncBase, clear: clearSyncBase };
}

export function createMemorySyncBase(initial = {}) {
  let state = sanitizeBaseEntries(initial);
  return {
    read: () => sanitizeBaseEntries(state),
    write(map) {
      state = sanitizeBaseEntries(map);
    },
    clear() {
      state = new Map();
    },
  };
}
