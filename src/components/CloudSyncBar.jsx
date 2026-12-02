import React from "react";
import Banner from "./Banner.jsx";
import { Button, Tag } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

const PHASE_KEYS = {
  adopting: "cloudSyncBar.adopting",
  pulling: "cloudSyncBar.pulling",
  pushing: "cloudSyncBar.pushing",
};

function resolveStatusLabel(status, progress, t) {
  if (status === "starting") return t("cloudSyncBar.connecting");
  const key = progress?.phase ? PHASE_KEYS[progress.phase] : null;
  return t(key || "cloudSyncBar.syncing");
}

export default function CloudSyncBar({ cloudSync, signIn, onOpenSync }) {
  const t = useMessages();
  if (!cloudSync?.configured || signIn) return null;

  const { status, progress, error } = cloudSync;

  if (status === "error") {
    return (
      <div className="mb-4">
        <Banner tone="error">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              {t("cloudSyncBar.error", { message: error || t("cloudSyncBar.unknownError") })}
            </span>
            {onOpenSync && (
              <Button type="button" intent="secondary" onClick={onOpenSync}>
                {t("cloudSyncBar.openSettings")}
              </Button>
            )}
          </div>
        </Banner>
      </div>
    );
  }

  if (status !== "starting" && status !== "syncing") return null;

  const label = resolveStatusLabel(status, progress, t);
  const hasTotal = status === "syncing" && Number(progress?.total) > 0;
  const total = hasTotal ? Number(progress.total) : 0;
  const done = hasTotal ? Math.min(total, Math.max(0, Number(progress.done) || 0)) : 0;
  const pct = hasTotal ? Math.min(100, Math.round((done / total) * 100)) : 0;

  return (
    <div className="ui-sweep-bar mb-4">
      <span className="text-sm font-medium ui-ink-strong" role="status" aria-live="polite">
        {label}
      </span>
      {hasTotal ? (
        <>
          <div
            className="ui-sweep-track"
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={total}
            aria-valuenow={done}
          >
            <div className="ui-sweep-fill" style={{ width: `${pct}%` }} />
          </div>
          <Tag className="ui-numeric">{t("cloudSyncBar.progress", { done, total })}</Tag>
        </>
      ) : (
        <div className="ui-sweep-track" aria-hidden="true">
          <div className="ui-sweep-fill ui-sweep-fill--indeterminate" />
        </div>
      )}
    </div>
  );
}
