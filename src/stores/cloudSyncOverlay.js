// #409 phase 3: cloud sync overlay over the Chrome-bookmarks local composite.
// Lazily imports firebaseStore and syncEngine so turning Cloud Sync off never
// pulls Firebase SDK chunks into startup. Handles sign-in signals without
// blocking local bookmarks, adopts pre-#409 non-UUID Firestore docs back into
// Chrome bookmarks before cleaning them up, and runs syncEngine continuously.

import { filterDuplicateImports } from "../utils/duplicates.js";
import { isBookmarkUuid, mintBookmarkUuid } from "../utils/bookmarkUuid.js";
import { isSafeHttpUrl } from "../utils/url.js";
import { SIGN_IN_LINK_REFUSED, SIGN_IN_REQUIRED, savedSignInEmail } from "./signIn.js";
import { clearStoreDraft, writeStoreChoice } from "./storeSetting.js";
import { LOCAL_CREATE_BATCH_SIZE } from "./syncPlan.js";
import { writeSyncEnabled } from "./syncSetting.js";

const LEGACY_FIELDS = [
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

function buildLegacyLocalPayload(doc) {
  const payload = { uuid: mintBookmarkUuid() };
  for (const field of LEGACY_FIELDS) {
    if (doc[field] === undefined) continue;
    if (field === "faviconUrl") {
      payload.faviconUrl = isSafeHttpUrl(doc.faviconUrl) ? doc.faviconUrl : "";
    } else {
      payload[field] = doc[field];
    }
  }
  return payload;
}

export { LOCAL_CREATE_BATCH_SIZE };

async function applyLegacyBatch({ local, batch, useBulkAdd, failedDocs }) {
  const payloads = batch.map(buildLegacyLocalPayload);
  let remaining = batch;
  let remainingPayloads = payloads;
  let preAdopted = 0;

  if (useBulkAdd) {
    try {
      await local.bulkAdd(payloads);
      return batch.length;
    } catch (bulkError) {
      let currentLocal;
      try {
        currentLocal = await local.list();
      } catch (readError) {
        console.warn("Failed to verify partial legacy cloud adoption batch:", readError, bulkError);
        batch.forEach((doc) => failedDocs.add(doc));
        return 0;
      }
      remaining = filterDuplicateImports(batch, currentLocal || []).bookmarks;
      preAdopted = batch.length - remaining.length;
      const remainingSet = new Set(remaining);
      remainingPayloads = payloads.filter((_, i) => remainingSet.has(batch[i]));
    }
  }

  let retriedCount = 0;
  for (let i = 0; i < remaining.length; i += 1) {
    try {
      await local.create(remainingPayloads[i]);
      retriedCount += 1;
    } catch (error) {
      failedDocs.add(remaining[i]);
      console.warn("Failed to adopt legacy cloud bookmark:", error);
    }
  }
  return preAdopted + retriedCount;
}

/**
 * Adopt pre-#409 Firestore docs (whose document id is not a bookmark uuid)
 * back into the local composite store. Leaves cloud removal to the caller
 * once `syncEngine.start()` has safely mirrored their uuid copies back up.
 */
export async function adoptLegacyCloudBookmarks({ local, cloud, onProgress, isStopped }) {
  const [localList, cloudList] = await Promise.all([local.list(), cloud.list()]);
  const legacyDocs = (cloudList || []).filter(
    (doc) => doc && !doc.deleted && !isBookmarkUuid(doc.uuid) && !isBookmarkUuid(doc.id)
  );
  if (legacyDocs.length === 0) {
    return { adoptedCount: 0, legacyIds: [] };
  }

  const safeLegacy = legacyDocs.filter((doc) => isSafeHttpUrl(doc.url));
  const { bookmarks: missing } = filterDuplicateImports(safeLegacy, localList || []);
  const missingDocs = new Set(missing);
  const failedDocs = new Set();
  const useBulkAdd = missing.length > 1 && typeof local.bulkAdd === "function";
  let adoptedCount = 0;

  if (missing.length > 0 && !isStopped?.()) {
    onProgress?.({ phase: "adopting", done: 0, total: missing.length });
  }

  for (let i = 0; i < missing.length; i += LOCAL_CREATE_BATCH_SIZE) {
    if (isStopped?.()) return { adoptedCount, legacyIds: [] };
    const batch = missing.slice(i, i + LOCAL_CREATE_BATCH_SIZE);
    adoptedCount += await applyLegacyBatch({ local, batch, useBulkAdd, failedDocs });
    if (isStopped?.()) return { adoptedCount, legacyIds: [] };
    onProgress?.({
      phase: "adopting",
      done: Math.min(i + batch.length, missing.length),
      total: missing.length,
    });
  }

  const legacyIds = safeLegacy
    .filter((doc) => !missingDocs.has(doc) || !failedDocs.has(doc))
    .map((doc) => doc.id)
    .filter(Boolean);

  return { adoptedCount, legacyIds };
}

async function promoteSyncConnection({ config, staged, autoEnableLegacy }) {
  if (staged) {
    const committed = await writeStoreChoice({
      type: "firebase",
      firebaseConfig: config.firebaseConfig,
      appId: config.appId,
    });
    if (!committed) return false;
    await writeSyncEnabled(true);
    await clearStoreDraft();
  } else if (autoEnableLegacy) {
    await writeSyncEnabled(true);
  }
  return true;
}

async function cleanupLegacyCloudDocs(cloud, legacyIds) {
  if (!legacyIds?.length || !cloud?.removeMany) return;
  try {
    await cloud.removeMany(legacyIds);
  } catch (error) {
    console.warn("Failed to remove migrated legacy cloud docs:", error);
  }
}

/**
 * Create a cancellable cloud sync overlay binding `local` to a Firebase backend.
 */
export function createCloudSyncOverlay({
  local,
  config,
  staged = false,
  autoEnableLegacy = false,
  onState,
  onSignIn,
  onAdopted,
  onError,
}) {
  let stopped = false;
  const isStopped = () => stopped;
  let cloud = null;
  let engine = null;
  let unsubPending = null;
  let pendingActivation = false;

  const teardownPending = () => {
    pendingActivation = false;
    unsubPending?.();
    unsubPending = null;
  };

  const failAndCleanup = async (error, { clearDraft = false } = {}) => {
    teardownPending();
    engine?.stop();
    engine = null;
    cloud?.teardown?.();
    cloud = null;
    if (clearDraft) await clearStoreDraft();
    onSignIn?.(null);
    onState?.({ status: "error", error });
    onError?.(error);
  };

  const stop = () => {
    stopped = true;
    teardownPending();
    engine?.stop();
    engine = null;
    cloud?.teardown?.();
    cloud = null;
  };

  const activate = async () => {
    if (stopped || !cloud) return;
    onState?.({ status: "starting" });
    // Prove Firestore access before promoting a staged config.
    await cloud.list();
    if (stopped) return;

    const ok = await promoteSyncConnection({ config, staged, autoEnableLegacy });
    if (stopped) return;
    if (!ok) {
      await failAndCleanup(new Error("Could not save Cloud Sync configuration."), {
        clearDraft: false,
      });
      return;
    }

    onSignIn?.(null);
    const { adoptedCount, legacyIds } = await adoptLegacyCloudBookmarks({
      local,
      cloud,
      isStopped,
      onProgress: (progress) => {
        if (!stopped) onState?.({ status: "syncing", progress });
      },
    });
    if (stopped) return;

    const { createSyncEngine } = await import("./syncEngine.js");
    if (isStopped() || !cloud) return;

    engine = createSyncEngine({ local, cloud, onState });
    await engine.start();
    if (stopped) {
      engine.stop();
      engine = null;
      return;
    }

    await cleanupLegacyCloudDocs(cloud, legacyIds);
    if (adoptedCount > 0) onAdopted?.(adoptedCount);
  };

  const handleInitError = async (error) => {
    const code = error?.code;
    const isSignal = code === SIGN_IN_REQUIRED || code === SIGN_IN_LINK_REFUSED;
    if (!isSignal || (staged && code === SIGN_IN_LINK_REFUSED)) {
      await failAndCleanup(error, { clearDraft: staged });
      return;
    }
    pendingActivation = true;
    onState?.({ status: "sign-in" });
    onSignIn?.({
      status: code === SIGN_IN_LINK_REFUSED ? "refused" : "required",
      code,
      email: savedSignInEmail(),
    });
  };

  const start = async () => {
    if (stopped) return;
    onState?.({ status: "starting" });
    const { STORE_TYPES, getStore } = await import("./index.js");
    if (stopped) return;

    cloud = await getStore(STORE_TYPES.FIREBASE, {
      firebaseConfig: config.firebaseConfig,
      appId: config.appId,
      initialAuthToken: config.initialAuthToken,
      onError: (err) => onError?.(err),
    });
    if (stopped) {
      cloud?.teardown?.();
      cloud = null;
      return;
    }

    // Subscribe before init() so an emailed link completing in another tab
    // activates sync immediately without a page reload (#369).
    unsubPending = cloud.subscribe(() => {
      if (!pendingActivation || stopped) return;
      teardownPending();
      void activate().catch((err) => {
        if (!stopped) void failAndCleanup(err, { clearDraft: staged });
      });
    });

    try {
      await cloud.init();
    } catch (error) {
      if (!stopped) await handleInitError(error);
      return;
    }

    if (stopped) return;
    teardownPending();
    try {
      await activate();
    } catch (error) {
      if (!stopped) await failAndCleanup(error, { clearDraft: staged });
    }
  };

  return {
    start,
    async sendSignInLink(email) {
      if (!cloud?.sendSignInLink) throw new Error("Cloud sync is not initialized.");
      await cloud.sendSignInLink(email);
    },
    async signOut() {
      if (cloud?.signOut) await cloud.signOut();
      stop();
      onSignIn?.({ status: "required", code: null, email: null });
      onState?.({ status: "sign-in" });
    },
    stop,
  };
}
