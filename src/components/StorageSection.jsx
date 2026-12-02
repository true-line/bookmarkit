// #360 / #409: the Options dialog's Storage & Firebase Sync section.
// Shows the Cloud Sync overlay status beside Chrome's local store and launches
// StorageWizard. Stays free of `.ui-settings-row` classes so OptionsModal's
// row-count invariant remains intact.

import React from "react";
import { Button, Typography } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

function resolveStoragePill({ activeStore, cloudSync, signIn, t }) {
  const project = cloudSync?.projectId ?? activeStore?.projectId ?? "";
  if (signIn && project) return t("storage.pillSignIn", { project });
  if (cloudSync?.configured) {
    if (cloudSync.status === "paused") return t("storage.pillPaused", { project });
    if (cloudSync.status === "starting") return t("storage.pillStarting", { project });
    return t("storage.pillFirebase", { project });
  }
  if (activeStore?.type === "firebase") return t("storage.pillFirebase", { project });
  return t("storage.pillLocal");
}

const StorageSection = ({
  activeStore,
  cloudSync = null,
  signIn = null,
  onEnableSync,
  onDisableSync,
  onConfigure,
}) => {
  const t = useMessages();
  const pill = resolveStoragePill({ activeStore, cloudSync, signIn, t });

  return (
    <section
      style={{
        display: "grid",
        gap: "var(--ui-space-gutter-md)",
        borderTop: "1px solid var(--ui-outline-variant)",
        paddingTop: "var(--ui-space-gutter-md)",
      }}
      aria-labelledby="options-storage-heading"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Typography
          variant="headline-sm"
          as="h3"
          id="options-storage-heading"
          style={{ margin: 0 }}
        >
          {t("storage.heading")}
        </Typography>
        <span
          className="ui-type-label-sm"
          style={{
            padding: "1px 8px",
            borderRadius: 999,
            background: "var(--ui-surface-container)",
            border: "1px solid var(--ui-outline-variant)",
            color: "var(--ui-on-surface-variant)",
          }}
        >
          {pill}
        </span>
      </div>
      <Typography variant="body-sm" style={{ margin: 0, color: "var(--ui-on-surface-variant)" }}>
        {t("storage.body")}
      </Typography>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button type="button" intent="secondary" onClick={onConfigure}>
          {t("storage.configure")}
        </Button>
        {cloudSync?.configured && !signIn && (
          <Button
            type="button"
            intent="secondary"
            onClick={() => (cloudSync.enabled ? onDisableSync?.() : onEnableSync?.())}
          >
            {cloudSync.enabled ? t("storage.disableSync") : t("storage.enableSync")}
          </Button>
        )}
      </div>
    </section>
  );
};

export default StorageSection;
