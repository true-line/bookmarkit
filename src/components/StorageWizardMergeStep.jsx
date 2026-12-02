// #360 / #409 phase 3: the wizard's step 3 — live Cloud Sync status, pause/resume,
// and Disconnect (returning to local-only Chrome bookmarks without deleting data).

import React from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

function describeSyncState(cloudSync, activeStore) {
  const cloud = cloudSync?.projectId || activeStore?.projectId || "";
  const configured = Boolean(cloudSync?.configured);
  const isPaused = configured && (!cloudSync.enabled || cloudSync.status === "paused");
  const canControl = configured || activeStore?.type === "firebase";
  return { cloud, configured, isPaused, canControl };
}

const StorageWizardMergeStep = ({
  cloudSync = null,
  activeStore = null,
  onEnableSync,
  onDisableSync,
  onDisconnect,
}) => {
  const t = useMessages();
  const { cloud, configured, isPaused, canControl } = describeSyncState(cloudSync, activeStore);

  return (
    <div className="flex flex-col gap-4 text-left">
      <div
        className="flex items-start gap-3 p-3 rounded"
        style={{
          background: "var(--ui-surface-container)",
          border: "1px solid var(--ui-outline-variant)",
        }}
      >
        <span className="shrink-0 mt-0.5" style={{ color: "var(--ui-primary)" }} aria-hidden="true">
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.17 4 6.7 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM19 18H6a4 4 0 0 1-4-4c0-2.05 1.53-3.76 3.56-3.97l1.07-.11.4-1A5.503 5.503 0 0 1 12 6c2.47 0 4.66 1.66 5.35 4.04l.3 1.06 1.09.06A3.48 3.48 0 0 1 22 14.5c0 1.93-1.57 3.5-3 3.5z" />
          </svg>
        </span>
        <p className="ui-type-body-md m-0" style={{ color: "var(--ui-on-surface)" }}>
          {isPaused ? t("wizard.mergePausedBody", { cloud }) : t("wizard.mergeLiveBody", { cloud })}
        </p>
      </div>

      <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
        {t("wizard.mergeSyncedNote")}
      </p>

      {canControl && (
        <div className="flex flex-wrap gap-2">
          {configured && (
            <Button
              type="button"
              intent="primary"
              onClick={isPaused ? onEnableSync : onDisableSync}
            >
              {isPaused ? t("wizard.enableSync") : t("wizard.disableSync")}
            </Button>
          )}
          <Button type="button" intent="secondary" onClick={onDisconnect}>
            {t("wizard.disconnect")}
          </Button>
        </div>
      )}
      <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
        {t("wizard.disconnectNote")}
      </p>
    </div>
  );
};

export default StorageWizardMergeStep;
