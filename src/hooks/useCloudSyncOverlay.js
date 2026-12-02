// #409 phase 3: manages the optional Firebase cloud sync overlay lifecycle
// alongside Chrome's local bookmark store, without static Firebase SDK imports.

import { useCallback, useRef, useState } from "react";
import { getMessages } from "../i18n/index.js";
import { clearStoreChoice, clearStoreDraft } from "../stores/storeSetting.js";
import { clearSyncBase } from "../stores/syncTombstones.js";
import { resolveCloudSyncTarget, writeSyncEnabled } from "../stores/syncSetting.js";

export const DEFAULT_CLOUD_SYNC = Object.freeze({
  enabled: false,
  configured: false,
  status: "off",
  projectId: null,
  authDomain: null,
  appId: null,
  progress: null,
  error: null,
});

function metaFromTarget(config) {
  return {
    projectId: config?.firebaseConfig?.projectId ?? null,
    authDomain: config?.firebaseConfig?.authDomain ?? null,
    appId: config?.appId ?? null,
  };
}

async function persistSyncEnabled(enabled, showMessage, fallbackShowMessage) {
  const ok = await writeSyncEnabled(enabled);
  const notify = typeof showMessage === "function" ? showMessage : fallbackShowMessage;
  if (!ok) notify?.(getMessages()("store.syncSettingFailed"), "error");
  return ok;
}

function buildOverlayHandlers({ meta, staged, isStale, setCloudSync, setSignIn, showMessage }) {
  return {
    onState: ({ status, error, progress }) => {
      if (isStale()) return;
      setCloudSync((prev) => ({
        ...prev,
        ...meta,
        configured: true,
        enabled: status !== "paused",
        status,
        progress: status === "syncing" ? (progress ?? null) : null,
        error: error ? error?.message || String(error) : null,
      }));
    },
    onSignIn: (nextSignIn) => {
      if (!isStale()) setSignIn(nextSignIn);
    },
    onAdopted: (count) => {
      if (!isStale() && count > 0) {
        showMessage?.(getMessages()("store.adoptedCloud", { count }), "info");
      }
    },
    onError: (error) => {
      if (isStale()) return;
      const detail = error?.code || error?.message || String(error);
      if (staged) {
        setCloudSync(DEFAULT_CLOUD_SYNC);
        showMessage?.(getMessages()("store.connectionFailed", { detail }), "error");
      } else {
        showMessage?.(getMessages()("store.staleCopyDetail", { detail }), "error");
      }
    },
  };
}

/**
 * Manage optional Firebase sync overlay state, pausing, sign-in, and disconnect.
 */
export function useCloudSyncOverlay({ storeRef, showMessageRef, cancelledRef, enableSync }) {
  const [signIn, setSignIn] = useState(null);
  const [cloudSync, setCloudSync] = useState(DEFAULT_CLOUD_SYNC);
  const overlayRef = useRef(null);
  const overlayTokenRef = useRef(0);

  const stopOverlay = useCallback(() => {
    overlayTokenRef.current += 1;
    overlayRef.current?.stop?.();
    overlayRef.current = null;
  }, []);

  const resetOverlayState = useCallback(() => {
    setSignIn(null);
    setCloudSync(DEFAULT_CLOUD_SYNC);
  }, []);

  const startOverlay = useCallback(
    async (localStore, target, showMessage) => {
      stopOverlay();
      const token = overlayTokenRef.current;
      const isStale = () => cancelledRef.current || overlayTokenRef.current !== token;

      if (!target || isStale()) {
        resetOverlayState();
        return;
      }

      const meta = metaFromTarget(target.config);
      if (target.paused) {
        setCloudSync({ ...DEFAULT_CLOUD_SYNC, ...meta, configured: true, status: "paused" });
        setSignIn(null);
        return;
      }

      setCloudSync({
        ...DEFAULT_CLOUD_SYNC,
        ...meta,
        enabled: true,
        configured: true,
        status: "starting",
      });
      const { createCloudSyncOverlay } = await import("../stores/cloudSyncOverlay.js");
      if (isStale()) return;

      const overlay = createCloudSyncOverlay({
        local: localStore,
        config: target.config,
        staged: target.staged,
        autoEnableLegacy: target.autoEnableLegacy,
        ...buildOverlayHandlers({
          meta,
          staged: target.staged,
          isStale,
          setCloudSync,
          setSignIn,
          showMessage,
        }),
      });
      overlayRef.current = overlay;
      await overlay.start();
    },
    [cancelledRef, resetOverlayState, stopOverlay]
  );

  const enableCloudSync = useCallback(
    async (showMessage = showMessageRef.current) => {
      const token = overlayTokenRef.current;
      const notify = typeof showMessage === "function" ? showMessage : showMessageRef.current;
      if (!(await persistSyncEnabled(true, notify))) return false;
      if (cancelledRef.current || overlayTokenRef.current !== token) return false;
      if (!storeRef.current || !enableSync) return true;
      const target = await resolveCloudSyncTarget();
      if (cancelledRef.current || overlayTokenRef.current !== token) return false;
      await startOverlay(storeRef.current, target, notify);
      return true;
    },
    [cancelledRef, enableSync, showMessageRef, startOverlay, storeRef]
  );

  const disableCloudSync = useCallback(
    async (showMessage = showMessageRef.current) => {
      if (!(await persistSyncEnabled(false, showMessage, showMessageRef.current))) return false;
      stopOverlay();
      setSignIn(null);
      setCloudSync((prev) =>
        prev.configured
          ? { ...prev, enabled: false, status: "paused", progress: null, error: null }
          : DEFAULT_CLOUD_SYNC
      );
      return true;
    },
    [showMessageRef, stopOverlay]
  );

  const disconnect = useCallback(
    async (showMessage = showMessageRef.current) => {
      if (!(await persistSyncEnabled(false, showMessage, showMessageRef.current))) return false;
      stopOverlay();
      resetOverlayState();
      await clearStoreChoice();
      await clearStoreDraft();
      clearSyncBase();
      return true;
    },
    [resetOverlayState, showMessageRef, stopOverlay]
  );

  const sendSignInLink = useCallback(async (email) => {
    const overlay = overlayRef.current;
    if (!overlay?.sendSignInLink) {
      throw new Error(getMessages()("store.notInitialized"));
    }
    await overlay.sendSignInLink(email);
    setSignIn({ status: "pending", code: null, email });
  }, []);

  const signOut = useCallback(async () => {
    const overlay = overlayRef.current;
    if (!overlay?.signOut) return;
    await overlay.signOut();
    if (overlayRef.current === overlay) {
      overlayRef.current = null;
    }
    if (cancelledRef.current || !storeRef.current || !enableSync) return;
    const target = await resolveCloudSyncTarget();
    if (target && !target.paused) {
      await startOverlay(storeRef.current, target, showMessageRef.current);
    } else {
      setSignIn({ status: "required", code: null, email: null });
      setCloudSync((prev) => ({ ...prev, status: "sign-in", progress: null, error: null }));
    }
  }, [cancelledRef, enableSync, showMessageRef, startOverlay, storeRef]);

  return {
    signIn,
    cloudSync,
    stopOverlay,
    resetOverlayState,
    startOverlay,
    enableCloudSync,
    disableCloudSync,
    disconnect,
    sendSignInLink,
    signOut,
  };
}
