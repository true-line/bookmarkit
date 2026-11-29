// #360 requirement 1: the Options dialog's Storage section — the active store
// as a pill and the Configure Firebase Sync launcher that opens the wizard
// page. Decomposed from OptionsModal, which is on the do-not-grow list; the
// section reads the active store, it stages nothing of its own (a launcher
// opens a page, it does not edit a draft).

import React from "react";
import { Button, Typography } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

const StorageSection = ({ activeStore, onConfigure }) => {
  const t = useMessages();
  const pill =
    activeStore?.type === "firebase"
      ? t("storage.pillFirebase", { project: activeStore.projectId ?? "" })
      : t("storage.pillLocal");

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
      </div>
    </section>
  );
};

export default StorageSection;
