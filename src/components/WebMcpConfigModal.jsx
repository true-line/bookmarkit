// Granular WebMCP Browser Agent toolset & write-guardrail modal (#400).
// Defaults strictly to `collection.read` + `read_only`; enabling write,
// maintenance, import/export, or settings toolsets surfaces inline trust notes.

import React, { useMemo, useState } from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import { SURFACES, WRITE_POLICIES } from "../tools/schema.js";
import { getToolsForToolsets, hasElevatedWebMcpToolsets } from "../utils/toolingUi.js";
import {
  InspectToolsPanel,
  PolicyRadioSection,
  ToolsetChecklist,
} from "./AgentToolsetControls.jsx";
import ResponsiveSettingsDialog from "./ResponsiveSettingsDialog.jsx";

const GUARDRAILS = [
  {
    value: WRITE_POLICIES.READ_ONLY,
    labelKey: "toolingUi.guardrailReadOnly",
    hintKey: "agentsUi.policyReadOnlyHint",
  },
  {
    value: WRITE_POLICIES.PROPOSE_ONLY,
    labelKey: "toolingUi.guardrailPropose",
    hintKey: "agentsUi.policyProposeOnlyHint",
  },
  {
    value: WRITE_POLICIES.DIRECT_WITH_UNDO,
    labelKey: "toolingUi.guardrailDirect",
    hintKey: "agentsUi.policyDirectWithUndoHint",
  },
];

function toggleItem(list, value) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export default function WebMcpConfigModal({
  webMcpToolsets = ["collection.read"],
  webMcpDisabledTools = [],
  webMcpWritePolicy = WRITE_POLICIES.READ_ONLY,
  onSave,
  onClose,
}) {
  const t = useMessages();
  const [toolsets, setToolsets] = useState(() =>
    Array.isArray(webMcpToolsets) ? [...webMcpToolsets] : ["collection.read"]
  );
  const [disabledTools, setDisabledTools] = useState(() =>
    Array.isArray(webMcpDisabledTools) ? [...webMcpDisabledTools] : []
  );
  const [writePolicy, setWritePolicy] = useState(webMcpWritePolicy || WRITE_POLICIES.READ_ONLY);

  const permittedTools = useMemo(
    () => getToolsForToolsets(toolsets, { surface: SURFACES.WEBMCP, writePolicy }),
    [toolsets, writePolicy]
  );
  const disabledSet = useMemo(() => new Set(disabledTools), [disabledTools]);
  const activeCount = permittedTools.filter((def) => !disabledSet.has(def.name)).length;

  const handleResetSafe = () => {
    setToolsets(["collection.read"]);
    setDisabledTools([]);
    setWritePolicy(WRITE_POLICIES.READ_ONLY);
  };

  const handleSave = () => {
    onSave?.({
      webMcpToolsets: toolsets,
      webMcpDisabledTools: disabledTools,
      webMcpWritePolicy: writePolicy,
    });
    onClose?.();
  };

  const footer = (
    <>
      <Button
        type="button"
        intent="secondary"
        onClick={handleResetSafe}
        style={{ marginInlineEnd: "auto" }}
      >
        {t("toolingUi.resetSafeDefaults")}
      </Button>
      <Button type="button" intent="secondary" onClick={onClose}>
        {t("common.cancel")}
      </Button>
      <Button type="button" onClick={handleSave}>
        {t("toolingUi.saveConfig")}
      </Button>
    </>
  );

  return (
    <ResponsiveSettingsDialog
      title={t("toolingUi.modalTitle")}
      subtitle={t("toolingUi.modalSubtitle")}
      closeLabel={t("toolingUi.closeModal")}
      backLabel={t("toolingUi.backToOptions")}
      onClose={onClose}
      footer={footer}
      sheetClassName="ui-sheet--options"
    >
      <div style={{ display: "grid", gap: "var(--ui-space-gutter-md)", textAlign: "start" }}>
        <PolicyRadioSection
          name="webmcp-write-guardrail"
          heading={t("toolingUi.writeGuardrailHeading")}
          options={GUARDRAILS}
          value={writePolicy}
          warning={
            writePolicy === WRITE_POLICIES.DIRECT_WITH_UNDO
              ? t("toolingUi.guardrailDirectWarning")
              : ""
          }
          divided={false}
          onChange={setWritePolicy}
          t={t}
        />
        <ToolsetChecklist
          selectedToolsets={toolsets}
          onToggle={(id) => setToolsets((prev) => toggleItem(prev, id))}
          heading={t("toolingUi.toolsetsHeading")}
          hint={t("toolingUi.toolsetsHint")}
          warning={hasElevatedWebMcpToolsets(toolsets) ? t("toolingUi.elevatedWarning") : ""}
          t={t}
        />
        <InspectToolsPanel
          title={t("toolingUi.inspectHeading", { count: activeCount })}
          showLabel={t("toolingUi.showTools")}
          hideLabel={t("toolingUi.hideTools")}
          emptyText={t("toolingUi.noToolsRegistered")}
          tools={permittedTools}
          disabledTools={disabledTools}
          onToggleTool={(name) => setDisabledTools((prev) => toggleItem(prev, name))}
          divided
          t={t}
        />
      </div>
    </ResponsiveSettingsDialog>
  );
}
