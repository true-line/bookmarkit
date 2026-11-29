// #360: the wizard's step 1 — the Firebase project config, pasted as JSON or
// entered per field, validated before it can move on. The mockup's third mode
// (fetching `__/firebase/init.json` from a URL) is deliberately absent: an MV3
// extension fetching a user-supplied URL needs a host-permission spike that has
// not happened, so this step speaks paste and manual entry only.
//
// The step also shows the repository's Firestore rules with a copy button and
// the console link — a first read refused by rules is the most likely failure,
// and a user without the CLI has to paste the rules in the console by hand.

import React, { useState } from "react";
import { Button, InputField } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import { parsePastedConfig } from "../stores/storeSetting.js";
import rulesText from "../../firestore.rules?raw";

const fieldGap = { display: "grid", gap: "var(--ui-space-gutter-sm)" };
const monoStyle = {
  margin: 0,
  padding: "var(--ui-space-gutter-sm)",
  borderRadius: 8,
  background: "var(--ui-surface-container)",
  border: "1px solid var(--ui-outline-variant)",
  color: "var(--ui-on-surface)",
  fontFamily: "var(--ui-font-mono)",
  fontSize: 12,
  whiteSpace: "pre-wrap",
  textAlign: "left",
};

// The validated summary the wizard shows over an already-connected store: what
// the connection is, without ever re-displaying the apiKey.
export function ValidatedConfigCard({ store, children }) {
  const t = useMessages();
  return (
    <div className="flex flex-col gap-3 text-left">
      <div
        className="flex flex-wrap items-center justify-between gap-2 p-3 rounded"
        style={{
          background: "var(--ui-surface-container)",
          border: "1px solid var(--ui-outline-variant)",
        }}
      >
        <div>
          <p className="ui-type-label-md m-0" style={{ color: "var(--ui-on-surface)" }}>
            {t("wizard.validatedTitle")}
          </p>
          <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
            {t("wizard.validatedProject", { project: store?.projectId ?? "" })}
          </p>
        </div>
        <span
          className="ui-type-label-sm"
          style={{ color: "var(--ui-success, var(--ui-on-surface-variant))" }}
        >
          {t("wizard.validatedBadge")}
        </span>
      </div>
      {children}
    </div>
  );
}

const MANUAL_FIELDS = [
  ["apiKey", "wizard.fieldApiKey"],
  ["authDomain", "wizard.fieldAuthDomain"],
  ["projectId", "wizard.fieldProjectId"],
  ["appId", "wizard.fieldAppId"],
];

const StorageWizardConfigStep = ({ draft, onDraftChange, onContinue }) => {
  const t = useMessages();
  const [mode, setMode] = useState("paste");
  const [problem, setProblem] = useState(null);
  const [copied, setCopied] = useState(false);

  const manual = draft.fields || {};
  const setField = (key) => (event) =>
    onDraftChange({ ...draft, fields: { ...manual, [key]: event.target.value } });

  const continueWith = () => {
    setProblem(null);
    if (mode === "paste") {
      const text = (draft.paste || "").trim();
      if (!text) {
        setProblem({ kind: "empty" });
        return;
      }
      const { config, problem: parsedProblem, missing } = parsePastedConfig(text);
      if (parsedProblem) {
        setProblem({ kind: parsedProblem, missing });
        return;
      }
      onContinue(config);
      return;
    }
    const config = Object.fromEntries(
      MANUAL_FIELDS.map(([key]) => [key, (manual[key] || "").trim()])
    );
    const {
      config: checked,
      problem: parsedProblem,
      missing,
    } = parsePastedConfig(JSON.stringify(config));
    if (parsedProblem) {
      setProblem({ kind: parsedProblem, missing });
      return;
    }
    onContinue(checked);
  };

  const copyRules = async () => {
    try {
      await navigator.clipboard.writeText(rulesText);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex flex-col gap-4 text-left">
      <div
        role="group"
        aria-label={t("wizard.configModeLabel")}
        className="grid grid-cols-2 gap-1 p-1 rounded"
        style={{
          background: "var(--ui-surface-container)",
          border: "1px solid var(--ui-outline-variant)",
        }}
      >
        <Button
          type="button"
          intent={mode === "paste" ? "primary" : "secondary"}
          aria-pressed={mode === "paste"}
          onClick={() => setMode("paste")}
        >
          {t("wizard.configModePaste")}
        </Button>
        <Button
          type="button"
          intent={mode === "manual" ? "primary" : "secondary"}
          aria-pressed={mode === "manual"}
          onClick={() => setMode("manual")}
        >
          {t("wizard.configModeManual")}
        </Button>
      </div>

      {mode === "paste" ? (
        <label className="flex flex-col gap-1.5">
          <span className="ui-type-label-md" style={{ color: "var(--ui-on-surface)" }}>
            {t("wizard.pasteLabel")}
          </span>
          <textarea
            dir="ltr"
            rows={5}
            className="ui-input ui-input--mono"
            style={monoStyle}
            placeholder={t("wizard.pastePlaceholder")}
            value={draft.paste || ""}
            onChange={(e) => onDraftChange({ ...draft, paste: e.target.value })}
          />
        </label>
      ) : (
        <div style={fieldGap}>
          {MANUAL_FIELDS.map(([key, labelKey]) => (
            <InputField
              key={key}
              id={`wizard-${key}`}
              label={t(labelKey)}
              type="text"
              value={manual[key] || ""}
              onChange={setField(key)}
              dir="ltr"
              mono={key !== "authDomain"}
              placeholder={t(
                `wizard.field${key.charAt(0).toUpperCase() + key.slice(1)}Placeholder`
              )}
            />
          ))}
        </div>
      )}

      {problem && (
        <p className="ui-field-error m-0" role="alert">
          {t(
            problem.kind === "invalid-json" || problem.kind === "empty"
              ? "wizard.configInvalidJson"
              : "wizard.configMissingKeys",
            { keys: (problem.missing || []).join(", ") }
          )}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <Button intent="primary" onClick={continueWith}>
          {t("wizard.configContinue")}
        </Button>
        <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
          {t("wizard.rulesIntro")}
        </p>
        <pre style={monoStyle}>{rulesText}</pre>
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" intent="secondary" onClick={copyRules}>
            {copied ? t("wizard.rulesCopied") : t("wizard.rulesCopy")}
          </Button>
          <a
            className="ui-button ui-button--secondary"
            href="https://console.firebase.google.com/"
            target="_blank"
            rel="noreferrer"
          >
            {t("wizard.rulesConsole")}
          </a>
        </div>
      </div>
    </div>
  );
};

export default StorageWizardConfigStep;
