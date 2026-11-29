// #360: the wizard's step 3 — merge & sync. Two arrivals:
//
// - mergeAsk: the adopted cloud store already held bookmarks, so the flow
//   stopped to ask — upload the collection being left anyway, or leave the
//   cloud collection untouched. Nothing has been written either way.
// - a connected store: the sync is live; step 3 is the status card with
//   Disconnect, which returns to This device without deleting anything from
//   the store being left.

import React from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

const StorageWizardMergeStep = ({
  mergeAsk, // { cloudCount, previousCount } | null
  activeStore, // { type, projectId } | null
  onUploadAnyway,
  onLeaveUntouched,
  onDisconnect,
}) => {
  const t = useMessages();
  const cloudProject = activeStore?.projectId ?? "";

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
          {mergeAsk
            ? t("wizard.mergeAskBody", { cloud: cloudProject, count: mergeAsk.cloudCount })
            : t("wizard.mergeLiveBody", { cloud: cloudProject })}
        </p>
      </div>

      {mergeAsk ? (
        <div className="flex flex-col gap-2">
          <Button intent="primary" onClick={onUploadAnyway}>
            {t("wizard.mergeUpload", { count: mergeAsk.previousCount })}
          </Button>
          <Button intent="secondary" onClick={onLeaveUntouched}>
            {t("wizard.mergeLeave")}
          </Button>
        </div>
      ) : (
        <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
          {t("wizard.mergeSyncedNote")}
        </p>
      )}

      {activeStore?.type === "firebase" && (
        <Button type="button" intent="secondary" onClick={onDisconnect}>
          {t("wizard.disconnect")}
        </Button>
      )}
      <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
        {t("wizard.disconnectNote")}
      </p>
    </div>
  );
};

export default StorageWizardMergeStep;
