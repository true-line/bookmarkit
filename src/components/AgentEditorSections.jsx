// Subsections for AgentEditorModal (#400): model routing override and step/instruction limits.
// Uses shared cached model probing (`fetchCachedModels`) without duplicating provider secret inputs.

import React, { useEffect, useRef, useState } from "react";
import { Button, Typography } from "../design-system/index.js";
import { LLM_PROVIDERS, isProviderReady } from "../llm/index.js";
import {
  fetchCachedModels,
  getCachedModels,
  resolveScopedProviderOptions,
} from "../llm/modelsCache.js";
import { KNOWN_PROVIDER_IDS, MAX_AGENT_STEPS, MIN_AGENT_STEPS } from "../tools/agentProfiles.js";
import { MAX_UI_CUSTOM_INSTRUCTIONS, clampAgentSteps } from "../utils/toolingUi.js";

const PROVIDER_LABEL_KEYS = {
  [LLM_PROVIDERS.GEMINI]: "options.providerGemini",
  [LLM_PROVIDERS.OPENAI]: "options.providerOpenai",
  [LLM_PROVIDERS.GROK]: "options.providerGrok",
  [LLM_PROVIDERS.OLLAMA]: "options.providerOllama",
  [LLM_PROVIDERS.LMSTUDIO]: "options.providerLmstudio",
};

const dividedStyle = {
  display: "grid",
  gap: "var(--space-2)",
  borderTop: "1px solid var(--ui-outline-variant)",
  paddingTop: "var(--ui-space-gutter-md)",
};

export function ModelRoutingFields({
  inheritModel,
  providerOverride,
  modelOverride,
  allProviderOptions,
  defaultProvider,
  defaultProviderOptions,
  onPatch,
  t,
}) {
  const providerRawOptions =
    providerOverride === defaultProvider && defaultProviderOptions
      ? defaultProviderOptions
      : allProviderOptions?.[providerOverride] || {};
  const effective = resolveScopedProviderOptions(providerOverride, providerRawOptions);
  const ready = isProviderReady(providerOverride, effective);
  const [models, setModels] = useState(() =>
    ready ? getCachedModels(providerOverride, effective) || [] : []
  );
  const [loading, setLoading] = useState(false);
  const seqRef = useRef(0);

  const loadModels = async (forceRefresh = false) => {
    const seq = ++seqRef.current;
    if (inheritModel || !ready) {
      setLoading(false);
      setModels([]);
      return;
    }
    setModels([]);
    setLoading(true);
    try {
      const res = await fetchCachedModels(providerOverride, providerRawOptions, { forceRefresh });
      if (seq === seqRef.current) setModels(res.models);
    } catch {
      if (seq === seqRef.current) setModels([]);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  };

  useEffect(() => {
    loadModels(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inheritModel, providerOverride, ready]);

  const choices =
    models.length > 0 && modelOverride && !models.includes(modelOverride)
      ? [modelOverride, ...models]
      : models;

  return (
    <section style={dividedStyle}>
      <Typography variant="headline-sm" as="h3" style={{ margin: 0 }}>
        {t("agentsUi.modelRoutingHeading")}
      </Typography>
      <label className="ui-settings-row flex items-start gap-3">
        <input
          type="checkbox"
          checked={inheritModel}
          onChange={(e) => onPatch({ inheritModel: e.target.checked })}
          className="mt-0.5"
          style={{ accentColor: "var(--ui-primary-container)" }}
        />
        <span className="flex flex-col gap-0.5">
          <span className="ui-type-label-md">{t("agentsUi.inheritDefaultLabel")}</span>
          <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
            {t("agentsUi.inheritDefaultHint")}
          </span>
        </span>
      </label>
      {!inheritModel && (
        <div className="grid gap-3">
          <div className="ui-field">
            <label htmlFor="agent-override-provider">{t("agentsUi.overrideProviderLabel")}</label>
            <select
              id="agent-override-provider"
              className="ui-input"
              value={providerOverride}
              onChange={(e) => onPatch({ providerOverride: e.target.value, modelOverride: "" })}
            >
              {KNOWN_PROVIDER_IDS.map((id) => (
                <option key={id} value={id}>
                  {t(PROVIDER_LABEL_KEYS[id] || id)}
                </option>
              ))}
            </select>
          </div>
          <div className="ui-field">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="agent-override-model">{t("agentsUi.overrideModelLabel")}</label>
              <Button
                type="button"
                intent="tertiary"
                disabled={loading || !ready}
                loading={loading}
                onClick={() => loadModels(true)}
              >
                {loading ? t("agentsUi.loadingModels") : t("agentsUi.refreshModels")}
              </Button>
            </div>
            {choices.length > 0 ? (
              <select
                id="agent-override-model"
                className="ui-input"
                value={modelOverride}
                onChange={(e) => onPatch({ modelOverride: e.target.value })}
              >
                <option value="">{t("options.selectModel")}</option>
                {choices.map((id) => (
                  <option key={id} value={id}>
                    {id}
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="agent-override-model"
                type="text"
                dir="ltr"
                className="ui-input ui-input--mono"
                value={modelOverride}
                placeholder={t("agentsUi.overrideModelPlaceholder")}
                onChange={(e) => onPatch({ modelOverride: e.target.value })}
              />
            )}
            {!ready && <p className="ui-field-hint">{t("agentsUi.noKeyHint")}</p>}
          </div>
        </div>
      )}
    </section>
  );
}

export function BehaviorSection({ maxSteps, customInstructions, onPatch, t }) {
  const [stepText, setStepText] = useState(String(maxSteps));

  useEffect(() => {
    setStepText(String(maxSteps));
  }, [maxSteps]);

  const commitStepText = () => {
    const clamped = clampAgentSteps(stepText.trim() === "" ? MIN_AGENT_STEPS : stepText);
    setStepText(String(clamped));
    onPatch({ maxSteps: clamped });
  };

  return (
    <section style={dividedStyle}>
      <div className="ui-field">
        <label htmlFor="agent-max-steps">{t("agentsUi.maxStepsLabel")}</label>
        <div className="flex items-center gap-3">
          <input
            type="range"
            min={MIN_AGENT_STEPS}
            max={MAX_AGENT_STEPS}
            step={1}
            value={maxSteps}
            onChange={(e) => {
              const clamped = clampAgentSteps(e.target.value);
              setStepText(String(clamped));
              onPatch({ maxSteps: clamped });
            }}
            aria-label={t("agentsUi.maxStepsLabel")}
            className="flex-1"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <input
            id="agent-max-steps"
            type="number"
            dir="ltr"
            min={MIN_AGENT_STEPS}
            max={MAX_AGENT_STEPS}
            value={stepText}
            onChange={(e) => {
              const next = e.target.value;
              setStepText(next);
              if (next.trim() !== "") {
                const parsed = Number(next);
                if (
                  Number.isFinite(parsed) &&
                  parsed >= MIN_AGENT_STEPS &&
                  parsed <= MAX_AGENT_STEPS
                ) {
                  onPatch({ maxSteps: Math.floor(parsed) });
                }
              }
            }}
            onBlur={commitStepText}
            className="ui-input ui-input--mono w-20"
          />
        </div>
        <p className="ui-field-hint">
          {t("agentsUi.maxStepsHint", { min: MIN_AGENT_STEPS, max: MAX_AGENT_STEPS })}
        </p>
      </div>
      <div className="ui-field">
        <div className="flex items-center justify-between gap-2">
          <label htmlFor="agent-custom-instructions">{t("agentsUi.customInstructionsLabel")}</label>
          <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
            {t("agentsUi.customInstructionsCount", {
              count: customInstructions.length,
              max: MAX_UI_CUSTOM_INSTRUCTIONS,
            })}
          </span>
        </div>
        <textarea
          id="agent-custom-instructions"
          rows={3}
          dir="auto"
          maxLength={MAX_UI_CUSTOM_INSTRUCTIONS}
          value={customInstructions}
          placeholder={t("agentsUi.customInstructionsPlaceholder")}
          onChange={(e) =>
            onPatch({
              customInstructions: e.target.value.slice(0, MAX_UI_CUSTOM_INSTRUCTIONS),
            })
          }
          className="ui-input"
        />
      </div>
    </section>
  );
}
