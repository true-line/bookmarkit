// #409 phase 3: manages the optional Firebase cloud sync overlay lifecycle
// alongside Chrome's local bookmark store, without static Firebase SDK imports.

import { useCallback, useRef, useState } from "react";
import { getMessages } from "../i18n/index.js";
import { clearStoreChoice, clearStoreDraft } from "../stores/storeSetting.js";
import { resolveCloudSyncTarget, writeSyncEnabled } from "../stores/syncSetting.js";

export const DEFAULT_CLOUD_SYNC = Object.freeze({
  enabled: false,
  configured: false,
  status: "off",
  projectId: null,
  authDomain: null,
  appId: null,
  error: null,
});

function metaFromTarget(config) {
  return {
    projectId: config?.firebaseConfig?.projectId ?? null,
    authDomain: config?.firebaseConfig?.authDomain ?? null,
    appId: config?.appId ?? null,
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
        onState: ({ status, error }) => {
          if (isStale()) return;
          setCloudSync((prev) => ({
            ...prev,
            ...meta,
            configured: true,
            enabled: status !== "paused",
            status,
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
          if (target.staged) {
            setCloudSync(DEFAULT_CLOUD_SYNC);
            showMessage?.(getMessages()("store.connectionFailed", { detail }), "error");
          } else {
            showMessage?.(getMessages()("store.staleCopyDetail", { detail }), "error");
          }
        },
      });
      overlayRef.current = overlay;
      await overlay.start();
    },
    [cancelledRef, resetOverlayState, stopOverlay]
  );

  const enableCloudSync = useCallback(
    async (showMessage = showMessageRef.current) => {
      const token = overlayTokenRef.current;
      await writeSyncEnabled(true);
      if (cancelledRef.current || overlayTokenRef.current !== token) return;
      if (!storeRef.current || !enableSync) return;
      const target = await resolveCloudSyncTarget();
      if (cancelledRef.current || overlayTokenRef.current !== token) return;
      await startOverlay(storeRef.current, target, showMessage);
    },
    [cancelledRef, enableSync, showMessageRef, startOverlay, storeRef]
  );

  const disableCloudSync = useCallback(async () => {
    stopOverlay();
    await writeSyncEnabled(false);
    setSignIn(null);
    setCloudSync((prev) =>
      prev.configured
        ? { ...prev, enabled: false, status: "paused", error: null }
        : DEFAULT_CLOUD_SYNC
    );
  }, [stopOverlay]);

  const disconnect = useCallback(async () => {
    stopOverlay();
    resetOverlayState();
    await writeSyncEnabled(false);
    await clearStoreChoice();
    await clearStoreDraft();
  }, [resetOverlayState, stopOverlay]);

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
      setCloudSync((prev) => ({ ...prev, status: "sign-in", error: null }));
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
