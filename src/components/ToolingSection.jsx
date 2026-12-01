// Decomposed WebMCP Tooling section for OptionsModal (#400).
// Keeps the master WebMCP toggle inside `.ui-settings-row` and launches
// `WebMcpConfigModal` for granular toolset & write-guardrail controls.

import React from "react";
import { Button, Typography } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

const sectionStyle = {
  display: "grid",
  gap: "var(--ui-space-gutter-md)",
  borderTop: "1px solid var(--ui-outline-variant)",
  paddingTop: "20px",
};

function resolveStatusText({ webMcpAvailable, webMcpEnabled, registeredToolCount, t }) {
  if (!webMcpAvailable) return t("toolingUi.statusUnavailable");
  if (!webMcpEnabled) return t("toolingUi.statusOff");
  return t("toolingUi.statusActive", { count: registeredToolCount ?? 0 });
}

export default function ToolingSection({
  webMcpEnabled = false,
  webMcpAvailable = false,
  disabled = false,
  registeredToolCount = 0,
  onToggleEnabled,
  onConfigure,
}) {
  const t = useMessages();
  const statusLabel = resolveStatusText({
    webMcpAvailable,
    webMcpEnabled,
    registeredToolCount,
    t,
  });

  return (
    <section style={sectionStyle} aria-labelledby="options-agents-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Typography
          variant="headline-sm"
          as="h3"
          id="options-agents-heading"
          style={{ margin: 0, color: "var(--ui-on-surface)" }}
        >
          {t("options.agentAccessHeading")}
        </Typography>
        <span className="ui-agent-pill">{statusLabel}</span>
      </div>
      <label
        className={`ui-settings-row flex items-start gap-3 ${
          webMcpAvailable ? "cursor-pointer" : ""
        }`}
      >
        <input
          type="checkbox"
          checked={webMcpEnabled}
          disabled={!webMcpAvailable}
          onChange={(e) => onToggleEnabled?.(e.target.checked)}
          className="mt-0.5 disabled:cursor-not-allowed"
          style={{ accentColor: "var(--ui-primary-container)" }}
        />
        <span className="flex flex-col gap-0.5">
          <span
            className="ui-type-label-md"
            style={webMcpAvailable ? undefined : { color: "var(--ui-on-surface-variant)" }}
          >
            {t("options.webMcpLabel")}
          </span>
          <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
            {webMcpAvailable ? t("options.webMcpHint") : t("options.webMcpUnavailable")}
          </span>
        </span>
      </label>
      <div className="flex flex-wrap items-center gap-2.5">
        <Button
          type="button"
          intent="secondary"
          data-subdialog-trigger="configure-webmcp"
          disabled={disabled || !webMcpAvailable || !webMcpEnabled}
          onClick={onConfigure}
        >
          {t("toolingUi.configureButton")}
        </Button>
      </div>
    </section>
  );
}
