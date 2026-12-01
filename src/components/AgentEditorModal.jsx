// Create/edit dialog for Built-in & Custom Agent profiles (#400).
// Model routing and step/instruction limits live in AgentEditorSections.jsx.

import React, { useMemo, useState } from "react";
import { Button, InputField } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import { LLM_PROVIDERS } from "../llm/index.js";
import { SURFACES, WRITE_POLICIES } from "../tools/schema.js";
import {
  MAX_UI_CUSTOM_INSTRUCTIONS,
  clampAgentSteps,
  getToolsForToolsets,
  slugifyAgentId,
} from "../utils/toolingUi.js";
import { BehaviorSection, ModelRoutingFields } from "./AgentEditorSections.jsx";
import {
  InspectToolsPanel,
  PolicyRadioSection,
  ToolsetChecklist,
} from "./AgentToolsetControls.jsx";
import ResponsiveSettingsDialog from "./ResponsiveSettingsDialog.jsx";

const POLICY_OPTIONS = [
  {
    value: WRITE_POLICIES.READ_ONLY,
    labelKey: "agentsUi.policyReadOnly",
    hintKey: "agentsUi.policyReadOnlyHint",
  },
  {
    value: WRITE_POLICIES.PROPOSE_ONLY,
    labelKey: "agentsUi.policyProposeOnly",
    hintKey: "agentsUi.policyProposeOnlyHint",
  },
  {
    value: WRITE_POLICIES.DIRECT_WITH_UNDO,
    labelKey: "agentsUi.policyDirectWithUndo",
    hintKey: "agentsUi.policyDirectWithUndoHint",
  },
];

function toggleValue(list, value) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

function buildInitialDraft(profile, defaultProvider) {
  const fallbackProvider = defaultProvider || LLM_PROVIDERS.GEMINI;
  if (!profile) {
    return {
      name: "",
      description: "",
      enabled: true,
      inheritModel: true,
      providerOverride: fallbackProvider,
      modelOverride: "",
      enabledToolsets: ["collection.read", "ui.navigation"],
      disabledTools: [],
      writePolicy: WRITE_POLICIES.PROPOSE_ONLY,
      maxSteps: 6,
      customInstructions: "",
    };
  }
  return {
    name: profile.name || "",
    description: profile.description || "",
    enabled: profile.enabled !== false,
    inheritModel: !profile.providerOverride && !profile.modelOverride,
    providerOverride: profile.providerOverride || fallbackProvider,
    modelOverride: profile.modelOverride || "",
    enabledToolsets: Array.isArray(profile.enabledToolsets) ? [...profile.enabledToolsets] : [],
    disabledTools: Array.isArray(profile.disabledTools) ? [...profile.disabledTools] : [],
    writePolicy: profile.writePolicy || WRITE_POLICIES.PROPOSE_ONLY,
    maxSteps: Number.isFinite(profile.maxSteps) ? profile.maxSteps : 6,
    customInstructions: profile.customInstructions || "",
  };
}

function EditorFooter({
  isCreate,
  isBuiltin,
  profileId,
  canSave,
  onSave,
  onDelete,
  onReset,
  onClose,
  t,
}) {
  return (
    <>
      {isBuiltin && typeof onReset === "function" && (
        <Button
          type="button"
          intent="secondary"
          style={{ marginInlineEnd: "auto" }}
          onClick={() => {
            onReset(profileId);
            onClose?.();
          }}
        >
          {t("agentsUi.resetToDefaults")}
        </Button>
      )}
      {!isCreate && !isBuiltin && typeof onDelete === "function" && (
        <Button
          type="button"
          intent="destructive"
          style={{ marginInlineEnd: "auto" }}
          onClick={() => {
            onDelete(profileId);
            onClose?.();
          }}
        >
          {t("agentsUi.deleteProfile")}
        </Button>
      )}
      <Button type="button" intent="secondary" onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button type="button" disabled={!canSave} onClick={onSave}>
        {isCreate ? t("agentsUi.createProfile") : t("agentsUi.saveProfile")}
      </Button>
    </>
  );
}

export default function AgentEditorModal({
  profile = null,
  existingIds = [],
  allProviderOptions = {},
  defaultProvider = LLM_PROVIDERS.GEMINI,
  defaultProviderOptions = {},
  onSave,
  onDelete,
  onReset,
  onClose,
}) {
  const t = useMessages();
  const isCreate = !profile;
  const isBuiltin = Boolean(profile && profile.builtin);
  const lockedReadOnly = Boolean(isBuiltin && profile.id === "researcher");
  const [draft, setDraft] = useState(() => buildInitialDraft(profile, defaultProvider));
  const patchDraft = (patch) => setDraft((prev) => ({ ...prev, ...patch }));
  const candidateTools = useMemo(
    () => getToolsForToolsets(draft.enabledToolsets, { surface: SURFACES.BUILTIN }),
    [draft.enabledToolsets]
  );

  const canSave = draft.name.trim().length > 0;
  const handleSave = () => {
    if (!canSave) return;
    onSave?.({
      id: isCreate ? slugifyAgentId(draft.name, existingIds) : profile.id,
      name: isBuiltin ? profile.name : draft.name.trim(),
      description: draft.description.trim(),
      builtin: isBuiltin,
      enabled: draft.enabled,
      providerOverride: draft.inheritModel ? null : draft.providerOverride,
      modelOverride: draft.inheritModel ? null : draft.modelOverride.trim() || null,
      enabledToolsets: draft.enabledToolsets,
      disabledTools: draft.disabledTools,
      writePolicy: lockedReadOnly ? WRITE_POLICIES.READ_ONLY : draft.writePolicy,
      maxSteps: clampAgentSteps(draft.maxSteps),
      customInstructions: draft.customInstructions.slice(0, MAX_UI_CUSTOM_INSTRUCTIONS).trim(),
    });
    onClose?.();
  };

  return (
    <ResponsiveSettingsDialog
      title={
        isCreate
          ? t("agentsUi.editorCreateTitle")
          : t("agentsUi.editorEditTitle", { name: profile.name })
      }
      closeLabel={t("agentsUi.closeEditor")}
      backLabel={t("agentsUi.backToOptions")}
      onClose={onClose}
      footer={
        <EditorFooter
          isCreate={isCreate}
          isBuiltin={isBuiltin}
          profileId={profile ? profile.id : null}
          canSave={canSave}
          onSave={handleSave}
          onDelete={onDelete}
          onReset={onReset}
          onClose={onClose}
          t={t}
        />
      }
      sheetClassName="ui-sheet--options"
    >
      <div style={{ display: "grid", gap: "var(--ui-space-gutter-md)", textAlign: "start" }}>
        <InputField
          label={t("agentsUi.nameLabel")}
          id="agent-profile-name"
          value={draft.name}
          disabled={isBuiltin}
          placeholder={t("agentsUi.namePlaceholder")}
          onChange={(e) => patchDraft({ name: e.target.value })}
        />
        <InputField
          label={t("agentsUi.descriptionLabel")}
          id="agent-profile-description"
          value={draft.description}
          disabled={isBuiltin}
          placeholder={t("agentsUi.descriptionPlaceholder")}
          onChange={(e) => patchDraft({ description: e.target.value })}
        />
        <label className="ui-settings-row flex items-start gap-3">
          <input
            type="checkbox"
            checked={draft.enabled}
            onChange={(e) => patchDraft({ enabled: e.target.checked })}
            className="mt-0.5"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <span className="flex flex-col gap-0.5">
            <span className="ui-type-label-md">{t("agentsUi.enabledLabel")}</span>
            <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
              {t("agentsUi.enabledHint")}
            </span>
          </span>
        </label>
        <ModelRoutingFields
          inheritModel={draft.inheritModel}
          providerOverride={draft.providerOverride}
          modelOverride={draft.modelOverride}
          allProviderOptions={allProviderOptions}
          defaultProvider={defaultProvider}
          defaultProviderOptions={defaultProviderOptions}
          onPatch={patchDraft}
          t={t}
        />
        <ToolsetChecklist
          selectedToolsets={draft.enabledToolsets}
          onToggle={(id) => patchDraft({ enabledToolsets: toggleValue(draft.enabledToolsets, id) })}
          heading={t("agentsUi.toolsetsHeading")}
          hint={t("agentsUi.toolsetsHint")}
          t={t}
        />
        <InspectToolsPanel
          title={t("agentsUi.perToolToggle", { count: draft.disabledTools.length })}
          showLabel={t("agentsUi.showTools")}
          hideLabel={t("agentsUi.hideTools")}
          tools={candidateTools}
          disabledTools={draft.disabledTools}
          onToggleTool={(name) =>
            patchDraft({ disabledTools: toggleValue(draft.disabledTools, name) })
          }
          t={t}
        />
        <PolicyRadioSection
          name="agent-write-policy"
          heading={t("agentsUi.writePolicyHeading")}
          options={POLICY_OPTIONS}
          value={draft.writePolicy}
          lockedReadOnly={lockedReadOnly}
          lockedHint={t("agentsUi.researcherPolicyLocked")}
          onChange={(writePolicy) => patchDraft({ writePolicy })}
          t={t}
        />
        <BehaviorSection
          maxSteps={draft.maxSteps}
          customInstructions={draft.customInstructions}
          onPatch={patchDraft}
          t={t}
        />
      </div>
    </ResponsiveSettingsDialog>
  );
}
