// Decomposed Built-in & Custom Agents section for OptionsModal (#400).
// Stays free of `.ui-settings-row` classes so OptionsModal's existing
// checkbox-row contract (#291) remains unchanged.

import React from "react";
import { Button, Typography } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import { MAX_AGENT_PROFILES } from "../tools/agentProfiles.js";
import { WRITE_POLICIES } from "../tools/schema.js";

const POLICY_LABEL_KEY = {
  [WRITE_POLICIES.READ_ONLY]: "agentsUi.policyReadOnly",
  [WRITE_POLICIES.PROPOSE_ONLY]: "agentsUi.policyProposeOnly",
  [WRITE_POLICIES.DIRECT_WITH_UNDO]: "agentsUi.policyDirectWithUndo",
};

const sectionStyle = {
  display: "grid",
  gap: "var(--ui-space-gutter-md)",
  borderTop: "1px solid var(--ui-outline-variant)",
  paddingTop: "20px",
};

export default function AgentsSection({
  profiles = [],
  defaultAgentId,
  disabled = false,
  onDefaultAgentIdChange,
  onEditAgent,
  onNewAgent,
}) {
  const t = useMessages();
  const enabledProfiles = profiles.filter((p) => p && p.enabled !== false);
  const selectedDefault = enabledProfiles.some((p) => p.id === defaultAgentId)
    ? defaultAgentId
    : (enabledProfiles[0]?.id ?? defaultAgentId ?? "");

  return (
    <section style={sectionStyle} aria-labelledby="options-builtin-agents-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Typography
          variant="headline-sm"
          as="h3"
          id="options-builtin-agents-heading"
          style={{ margin: 0, color: "var(--ui-on-surface)" }}
        >
          {t("agentsUi.heading")}
        </Typography>
        <Button
          type="button"
          intent="secondary"
          data-subdialog-trigger="new-agent"
          disabled={disabled || profiles.length >= MAX_AGENT_PROFILES}
          onClick={onNewAgent}
        >
          {t("agentsUi.newAgent")}
        </Button>
      </div>
      <Typography variant="body-sm" style={{ margin: 0, color: "var(--ui-on-surface-variant)" }}>
        {t("agentsUi.subline")}
      </Typography>
      <div className="ui-field">
        <label htmlFor="default-agent-select">{t("agentsUi.defaultAgentLabel")}</label>
        <select
          id="default-agent-select"
          className="ui-input"
          value={selectedDefault}
          disabled={disabled}
          onChange={(e) => onDefaultAgentIdChange?.(e.target.value)}
          aria-describedby="default-agent-select-hint"
        >
          {enabledProfiles.map((profile) => (
            <option key={profile.id} value={profile.id}>
              {profile.name}
            </option>
          ))}
        </select>
        <p className="ui-field-hint" id="default-agent-select-hint">
          {t("agentsUi.defaultAgentHint")}
        </p>
      </div>
      <ul className="ui-agent-list">
        {profiles.map((profile) => {
          const policyKey = POLICY_LABEL_KEY[profile.writePolicy] || "agentsUi.policyProposeOnly";
          const toolsetCount = Array.isArray(profile.enabledToolsets)
            ? profile.enabledToolsets.length
            : 0;
          return (
            <li key={profile.id} className="ui-agent-card">
              <div className="ui-agent-card-main">
                <div className="ui-agent-card-title-row">
                  <strong dir="auto">{profile.name}</strong>
                  <span className="ui-agent-pill">
                    {profile.builtin ? t("agentsUi.builtinBadge") : t("agentsUi.customBadge")}
                  </span>
                  {profile.enabled === false && (
                    <span className="ui-agent-pill">{t("agentsUi.disabledBadge")}</span>
                  )}
                  <span className="ui-agent-pill">{t(policyKey)}</span>
                  <span className="ui-agent-pill">
                    {t("agentsUi.toolsetCount", { count: toolsetCount })}
                  </span>
                </div>
                {profile.description && (
                  <p dir="auto" className="ui-agent-card-desc">
                    {profile.description}
                  </p>
                )}
              </div>
              <Button
                type="button"
                intent="secondary"
                data-subdialog-trigger={`edit-agent:${profile.id}`}
                aria-label={t("agentsUi.editAria", { name: profile.name })}
                disabled={disabled}
                onClick={() => onEditAgent?.(profile)}
              >
                {t("agentsUi.edit")}
              </Button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
