// #409 phase 4: pure field-level 3-way merge, tombstone helpers, and URL
// sanitization for the cloud sync engine. Kept SDK-free.

import { isBookmarkUuid } from "../utils/bookmarkUuid.js";
import { isSafeHttpUrl } from "../utils/url.js";
import { normalizeStatusReason } from "../utils/urlStatus.js";

export const MAX_CLOCK_SKEW_MS = 5 * 60 * 1000;
const ALLOWED_URL_STATUSES = new Set(["valid", "invalid", "stale", "ignored", "idle"]);
const MAX_TITLE_LEN = 500;
const MAX_DESC_LEN = 5000;
const MAX_FOLDER_LEN = 300;
const MAX_URL_LEN = 4096;
const MAX_TAG_LEN = 100;
const MAX_TAGS = 100;
const MAX_ISO_LEN = 64;

export const SYNCED_FIELDS = [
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

// What each synced field reads as when nothing ever set it — matches
// localCompositeStore defaults so adopted items and local items compare equal.
export const UNSET = {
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

function cloneValue(value) {
  return Array.isArray(value) ? [...value] : value;
}

export const syncedFields = (bookmark) =>
  Object.fromEntries(
    SYNCED_FIELDS.map((field) => [field, cloneValue(bookmark?.[field] ?? UNSET[field])])
  );

export const syncedView = (bookmark) =>
  JSON.stringify(SYNCED_FIELDS.map((field) => bookmark?.[field] ?? UNSET[field]));

export const uuidOf = (bookmark) => {
  if (isBookmarkUuid(bookmark?.uuid)) return bookmark.uuid;
  return isBookmarkUuid(bookmark?.id) ? bookmark.id : null;
};

export const cloudUuidOf = (doc) => {
  if (isBookmarkUuid(doc?.id)) return doc.id;
  if (doc?.id !== undefined && doc?.id !== null && doc?.id !== "") return null;
  return isBookmarkUuid(doc?.uuid) ? doc.uuid : null;
};

export function parseTime(value) {
  if (typeof value !== "string" || !value) return 0;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

export function parseBoundedTime(value, nowMs = Date.now()) {
  const ms = parseTime(value);
  if (ms <= 0) return 0;
  return Number.isFinite(nowMs) ? Math.min(ms, nowMs + MAX_CLOCK_SKEW_MS) : ms;
}

export function clampIso(value, nowMs = Date.now()) {
  const ms = parseTime(value);
  if (ms <= 0) return "";
  if (Number.isFinite(nowMs) && ms > nowMs + MAX_CLOCK_SKEW_MS) {
    return new Date(nowMs + MAX_CLOCK_SKEW_MS).toISOString();
  }
  return value;
}

export const isCloudTombstone = (doc) => Boolean(doc && doc.deleted === true);

export const tombstoneTimeOf = (doc) => doc?.deletedAt || doc?.updatedAt || "";

export const makeCloudTombstone = (uuid, deletedAt) => ({
  uuid,
  deleted: true,
  deletedAt,
  updatedAt: deletedAt,
});

export function indexCloudDocs(list = [], { ttlMs, nowMs, expireOld = false } = {}) {
  const live = new Map();
  const tombs = new Map();
  const expiredIds = [];
  for (const doc of list || []) {
    const uuid = cloudUuidOf(doc);
    if (!uuid) continue;
    if (!isCloudTombstone(doc)) {
      live.set(uuid, doc);
      continue;
    }
    const rawDel = tombstoneTimeOf(doc);
    if (!parseTime(rawDel)) {
      if (expireOld) expiredIds.push(uuid);
      continue;
    }
    const delAt = clampIso(rawDel, nowMs);
    if (expireOld && nowMs - parseTime(delAt) > ttlMs) {
      expiredIds.push(uuid);
    } else {
      tombs.set(uuid, delAt);
    }
  }
  return { live, tombs, expiredIds };
}

function sanitizeText(value, maxLen) {
  return typeof value === "string" ? value.slice(0, maxLen) : "";
}

function sanitizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  return tags
    .filter((t) => typeof t === "string")
    .map((t) => t.slice(0, MAX_TAG_LEN))
    .slice(0, MAX_TAGS);
}

function sanitizeRating(rating) {
  if (typeof rating !== "number" || !Number.isFinite(rating)) return 0;
  return Math.min(5, Math.max(0, Math.round(rating)));
}

function sanitizeIso(value) {
  return typeof value === "string" && value.length <= MAX_ISO_LEN && parseTime(value) > 0
    ? value
    : "";
}

function sanitizeHttpUrl(value) {
  return typeof value === "string" && value.length <= MAX_URL_LEN && isSafeHttpUrl(value)
    ? value
    : "";
}

export function sanitizeIncomingBookmark(doc) {
  const safeUrl = sanitizeHttpUrl(doc?.url);
  if (!safeUrl) return null;
  return {
    title: sanitizeText(doc.title, MAX_TITLE_LEN),
    url: safeUrl,
    description: sanitizeText(doc.description, MAX_DESC_LEN),
    tags: sanitizeTags(doc.tags),
    rating: sanitizeRating(doc.rating),
    faviconUrl: sanitizeHttpUrl(doc.faviconUrl),
    urlStatus: ALLOWED_URL_STATUSES.has(doc.urlStatus) ? doc.urlStatus : "valid",
    urlStatusReason: normalizeStatusReason(doc.urlStatusReason),
    lastOpenedAt: sanitizeIso(doc.lastOpenedAt),
    createdAt: sanitizeIso(doc.createdAt),
    updatedAt: sanitizeIso(doc.updatedAt),
    folderId: sanitizeText(doc.folderId, MAX_FOLDER_LEN),
  };
}

function sameValue(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

function resolveEarliestCreatedAt(localCreated, cloudCreated, localWins) {
  const localMs = parseTime(localCreated);
  const cloudMs = parseTime(cloudCreated);
  if (localMs > 0 && cloudMs > 0) {
    return localMs <= cloudMs ? localCreated : cloudCreated;
  }
  return localWins ? localCreated : cloudCreated;
}

function mergeField({ field, base, localFields, cloudFields, localWins }) {
  const localVal = localFields[field];
  const cloudVal = cloudFields[field];
  if (sameValue(localVal, cloudVal)) return cloneValue(localVal);
  const baseVal = base[field];
  const localChanged = !sameValue(localVal, baseVal);
  const cloudChanged = !sameValue(cloudVal, baseVal);
  if (localChanged && !cloudChanged) return cloneValue(localVal);
  if (!localChanged && cloudChanged) return cloneValue(cloudVal);
  if (field === "createdAt") {
    return resolveEarliestCreatedAt(localVal, cloudVal, localWins);
  }
  return cloneValue(localWins ? localVal : cloudVal);
}

/**
 * Resolve concurrent local and cloud bookmark versions against an optional
 * last-agreed `base` snapshot using 3-way field-level merge (and LWW when the
 * same field changed on both sides or no common base exists).
 */
export function mergeBookmarks(base, localFields, cloudFields, { nowMs = Date.now() } = {}) {
  const localView = syncedView(localFields);
  const cloudView = syncedView(cloudFields);
  if (localView === cloudView) {
    return { merged: syncedFields(localFields), pushToCloud: false, applyToLocal: false };
  }

  const localTime = parseBoundedTime(localFields.updatedAt, nowMs);
  const cloudTime = parseBoundedTime(cloudFields.updatedAt, nowMs);
  const localWins = localTime >= cloudTime;

  if (!base) {
    const merged = syncedFields(localWins ? localFields : cloudFields);
    return { merged, pushToCloud: localWins, applyToLocal: !localWins };
  }

  const baseView = syncedView(base);
  if (cloudView === baseView) {
    return { merged: syncedFields(localFields), pushToCloud: true, applyToLocal: false };
  }
  if (localView === baseView) {
    return { merged: syncedFields(cloudFields), pushToCloud: false, applyToLocal: true };
  }

  const merged = {};
  for (const field of SYNCED_FIELDS) {
    if (field === "updatedAt") {
      const winnerTs = localWins
        ? localFields.updatedAt || cloudFields.updatedAt
        : cloudFields.updatedAt || localFields.updatedAt;
      merged.updatedAt = clampIso(winnerTs, nowMs);
    } else {
      merged[field] = mergeField({ field, base, localFields, cloudFields, localWins });
    }
  }
  const mergedView = syncedView(merged);
  return {
    merged,
    pushToCloud: mergedView !== cloudView,
    applyToLocal: mergedView !== localView,
  };
}
