// Shared decomposed form controls for toolset selection, per-tool overrides,
// and write-policy guardrails across `AgentEditorModal` and `WebMcpConfigModal` (#400).

import React, { useMemo, useState } from "react";
import { Button, Typography } from "../design-system/index.js";
import { WRITE_POLICIES } from "../tools/schema.js";
import { TOOLSET_METADATA, getToolsetRisks, toolsetKey } from "../utils/toolingUi.js";

const dividedSectionStyle = {
  display: "grid",
  gap: "var(--space-2)",
  borderTop: "1px solid var(--ui-outline-variant)",
  paddingTop: "var(--ui-space-gutter-md)",
};

export function RiskBadgeList({ risks, t }) {
  return (
    <span className="ui-risk-list">
      {risks.map((risk) => (
        <span key={risk} className={`ui-risk-badge ui-risk-badge--${risk}`}>
          {t(`agentsUi.riskBadges.${risk}`)}
        </span>
      ))}
    </span>
  );
}

export function ToolsetChecklist({
  selectedToolsets,
  onToggle,
  heading,
  hint,
  warning = "",
  divided = true,
  t,
}) {
  return (
    <section style={divided ? dividedSectionStyle : { display: "grid", gap: "var(--space-2)" }}>
      <Typography variant="headline-sm" as="h3" style={{ margin: 0 }}>
        {heading}
      </Typography>
      {hint && (
        <Typography variant="body-sm" style={{ margin: 0, color: "var(--ui-on-surface-variant)" }}>
          {hint}
        </Typography>
      )}
      {TOOLSET_METADATA.map((meta) => (
        <label key={meta.id} className="ui-settings-row flex items-start gap-3">
          <input
            type="checkbox"
            checked={selectedToolsets.includes(meta.id)}
            onChange={() => onToggle(meta.id)}
            className="mt-0.5"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <span className="flex flex-col gap-1 flex-1 min-w-0">
            <span className="flex flex-wrap items-center gap-2">
              <span className="ui-type-label-md">
                {t(`agentsUi.toolsetLabels.${toolsetKey(meta.id)}`)}
              </span>
              <RiskBadgeList risks={getToolsetRisks(meta.id)} t={t} />
            </span>
            <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
              {t(`agentsUi.toolsetDescriptions.${toolsetKey(meta.id)}`)}
            </span>
          </span>
        </label>
      ))}
      {warning && (
        <div className="ui-trust-callout" role="note">
          {warning}
        </div>
      )}
    </section>
  );
}

export function InspectToolsPanel({
  title,
  showLabel,
  hideLabel,
  emptyText = "",
  tools,
  disabledTools,
  onToggleTool,
  divided = false,
  t,
}) {
  const [open, setOpen] = useState(false);
  const disabledSet = useMemo(() => new Set(disabledTools), [disabledTools]);

  return (
    <div style={divided ? dividedSectionStyle : { display: "grid", gap: "var(--space-2)" }}>
      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
        <span className="ui-type-label-md">{title}</span>
        <Button
          type="button"
          intent="secondary"
          aria-expanded={open}
          onClick={() => setOpen((prev) => !prev)}
        >
          {open ? hideLabel : showLabel}
        </Button>
      </div>
      {open &&
        (tools.length === 0 ? (
          emptyText && (
            <Typography
              variant="body-sm"
              style={{ margin: 0, color: "var(--ui-on-surface-variant)" }}
            >
              {emptyText}
            </Typography>
          )
        ) : (
          <div className="ui-tool-override-list">
            {tools.map((def) => (
              <label key={def.name} className="ui-settings-row ui-tool-row">
                <input
                  type="checkbox"
                  checked={!disabledSet.has(def.name)}
                  onChange={() => onToggleTool(def.name)}
                  style={{ accentColor: "var(--ui-primary-container)" }}
                />
                <span className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
                  <code className="ui-tool-name" dir="ltr">
                    {def.name}
                  </code>
                  <span className={`ui-risk-badge ui-risk-badge--${def.risk}`}>
                    {t(`agentsUi.riskBadges.${def.risk}`)}
                  </span>
                </span>
              </label>
            ))}
          </div>
        ))}
    </div>
  );
}

export function PolicyRadioSection({
  name,
  heading,
  options,
  value,
  lockedReadOnly = false,
  lockedHint = "",
  warning = "",
  divided = true,
  onChange,
  t,
}) {
  return (
    <section style={divided ? dividedSectionStyle : { display: "grid", gap: "var(--space-2)" }}>
      <Typography variant="headline-sm" as="h3" style={{ margin: 0 }}>
        {heading}
      </Typography>
      {options.map((option) => (
        <label key={option.value} className="ui-settings-row flex items-start gap-3">
          <input
            type="radio"
            name={name}
            value={option.value}
            checked={value === option.value}
            disabled={lockedReadOnly && option.value !== WRITE_POLICIES.READ_ONLY}
            onChange={() => onChange(option.value)}
            className="mt-0.5"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <span className="flex flex-col gap-0.5">
            <span className="ui-type-label-md">{t(option.labelKey)}</span>
            <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
              {t(option.hintKey)}
            </span>
          </span>
        </label>
      ))}
      {lockedReadOnly && lockedHint && (
        <p className="ui-field-hint" style={{ margin: 0 }}>
          {lockedHint}
        </p>
      )}
      {warning && (
        <div className="ui-trust-callout" role="note">
          {warning}
        </div>
      )}
    </section>
  );
}
