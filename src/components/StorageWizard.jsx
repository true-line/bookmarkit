// #360 / #409 phase 3: the Firebase Cloud Sync wizard — three-step page launched
// from Options (or non-blocking sign-in notification). Step 1 configures a
// project, step 2 sends a passwordless email link, step 3 controls live sync.

import React, { useEffect, useRef, useState } from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import { SIGN_IN_REQUIRED } from "../stores/signIn.js";
import { STORE_TYPES, getStore } from "../stores/index.js";
import { clearStoreDraft, writeStoreDraft } from "../stores/storeSetting.js";
import StorageWizardConfigStep, { ValidatedConfigCard } from "./StorageWizardConfigStep.jsx";
import StorageWizardLoginStep from "./StorageWizardLoginStep.jsx";
import StorageWizardMergeStep from "./StorageWizardMergeStep.jsx";

const headingStyle = { margin: 0, color: "var(--ui-on-surface)" };
const pillStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  padding: "2px 10px",
  borderRadius: 999,
  background: "var(--ui-surface-container)",
  border: "1px solid var(--ui-outline-variant)",
  color: "var(--ui-on-surface-variant)",
  whiteSpace: "nowrap",
};

function StepBadge({ state, n }) {
  const filled = state !== "inactive";
  return (
    <span
      className="inline-flex items-center justify-center shrink-0 rounded-full"
      style={{
        width: 28,
        height: 28,
        background: filled ? "var(--ui-primary)" : "var(--ui-surface-container)",
        color: filled ? "var(--ui-on-primary)" : "var(--ui-on-surface-variant)",
        border: filled ? "none" : "1px solid var(--ui-outline-variant)",
      }}
      aria-hidden="true"
    >
      {state === "done" ? "✓" : n}
    </span>
  );
}

function StepRow({ n, state, label, sub }) {
  return (
    <li className="flex items-center gap-3 min-w-0">
      <StepBadge n={n} state={state} />
      <div className="min-w-0">
        <span
          className="ui-type-label-md block truncate"
          style={{
            color: state === "inactive" ? "var(--ui-on-surface-variant)" : "var(--ui-on-surface)",
          }}
        >
          {label}
        </span>
        <span
          className="ui-type-body-sm block truncate"
          style={{ color: "var(--ui-on-surface-variant)" }}
        >
          {sub}
        </span>
      </div>
    </li>
  );
}

function resolveWizardPill({ mode, staged, cloudSync, t }) {
  if (mode === "connect") return staged ? t("wizard.pillLinkSent") : t("wizard.pillConnect");
  if (mode === "sign-in") return t("wizard.pillSignIn");
  if (cloudSync?.configured && !cloudSync.enabled) return t("wizard.pillPaused");
  return t("wizard.pillConnected");
}

function stepStateFor(mode, staged, n) {
  if (mode === "connect") {
    if (n === 1) return staged ? "done" : "active";
    return n === 2 && staged ? "active" : "inactive";
  }
  if (mode === "sign-in") return n === 1 ? "done" : n === 2 ? "active" : "inactive";
  return n === 3 ? "active" : "done";
}

function WizardStepper({ mode, staged, t }) {
  return (
    <nav
      aria-label={t("wizard.stepsLabel")}
      className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-4 rounded"
      style={{
        background: "var(--ui-surface-container)",
        border: "1px solid var(--ui-outline-variant)",
      }}
    >
      <ol className="contents">
        <StepRow
          n={1}
          state={stepStateFor(mode, staged, 1)}
          label={t("wizard.step1")}
          sub={t("wizard.step1Sub")}
        />
        <StepRow
          n={2}
          state={stepStateFor(mode, staged, 2)}
          label={t("wizard.step2")}
          sub={t("wizard.step2Sub")}
        />
        <StepRow
          n={3}
          state={stepStateFor(mode, staged, 3)}
          label={t("wizard.step3")}
          sub={t("wizard.step3Sub")}
        />
      </ol>
    </nav>
  );
}

async function stageAndSendConnect({ config, email, connectStoreRef, onSent, t }) {
  const stagedOnDisk = await writeStoreDraft({
    type: STORE_TYPES.FIREBASE,
    firebaseConfig: config,
    appId: config.projectId,
  });
  if (!stagedOnDisk) {
    throw new Error(t("wizard.draftSaveFailed"));
  }
  try {
    connectStoreRef.current?.teardown?.();
    const store = await getStore(STORE_TYPES.FIREBASE, {
      firebaseConfig: config,
      appId: config.projectId,
    });
    try {
      await store.init();
    } catch (error) {
      if (error?.code !== SIGN_IN_REQUIRED) throw error;
    }
    connectStoreRef.current = store;
    await store.sendSignInLink(email);
    onSent({ email });
  } catch (error) {
    connectStoreRef.current?.teardown?.();
    connectStoreRef.current = null;
    await clearStoreDraft();
    throw error;
  }
}

const StorageWizard = ({
  mode, // "connect" | "sign-in" | "sync" (accepts "merge" alias)
  signIn = null,
  cloudSync = null,
  activeStore = null,
  sendSignInLink,
  onEnableSync,
  onDisableSync,
  disconnect,
  onBack,
  showMessage,
}) => {
  const t = useMessages();
  const [draft, setDraft] = useState({ paste: "", fields: {} });
  const [step, setStep] = useState(1);
  const [stagedConfig, setStagedConfig] = useState(null);
  const [staged, setStaged] = useState(null); // { email } once the link is out
  const connectStoreRef = useRef(null);

  useEffect(
    () => () => {
      connectStoreRef.current?.teardown?.();
      connectStoreRef.current = null;
    },
    []
  );

  const stageAndSend = (config, email) =>
    stageAndSendConnect({ config, email, connectStoreRef, onSent: setStaged, t });

  const displayTarget = cloudSync?.projectId ? cloudSync : activeStore;
  const pill = resolveWizardPill({ mode, staged, cloudSync, t });
  const finish = async (action) => {
    const result = await action?.();
    if (result !== false) onBack?.();
  };

  return (
    <div
      className="min-h-screen flex items-start justify-center p-6"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      <div className="w-full max-w-3xl flex flex-col gap-5 py-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {onBack && (
              <Button
                type="button"
                intent="secondary"
                onClick={onBack}
                aria-label={t("wizard.backToOptions")}
              >
                ←
              </Button>
            )}
            <div className="min-w-0">
              <h1 className="ui-type-headline-md truncate" style={headingStyle}>
                {t("wizard.title")}
              </h1>
              <p className="ui-type-body-sm m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
                {t("wizard.subtitle")}
              </p>
            </div>
          </div>
          <span className="ui-type-label-sm" style={pillStyle}>
            <span
              className="rounded-full"
              style={{ width: 8, height: 8, background: "var(--ui-primary)" }}
              aria-hidden="true"
            />
            {pill}
          </span>
        </header>

        <WizardStepper mode={mode} staged={staged} t={t} />

        <section
          aria-label={t("wizard.panelLabel")}
          className="flex flex-col gap-4 p-5 rounded"
          style={{
            background: "var(--ui-surface-container-low, var(--ui-surface-container))",
            border: "1px solid var(--ui-outline-variant)",
          }}
        >
          {mode === "connect" && step === 1 && (
            <StorageWizardConfigStep
              draft={draft}
              onDraftChange={setDraft}
              onContinue={(config) => {
                setStagedConfig(config);
                setStep(2);
              }}
            />
          )}
          {mode === "connect" && step === 2 && stagedConfig && (
            <StorageWizardLoginStep
              flow="connect"
              connect={staged}
              onConnectSignIn={(email) => stageAndSend(stagedConfig, email)}
            />
          )}
          {mode === "sign-in" && (
            <>
              <ValidatedConfigCard store={displayTarget} />
              <StorageWizardLoginStep
                flow="active"
                signIn={signIn}
                onSendSignInLink={sendSignInLink}
              />
            </>
          )}
          {(mode === "sync" || mode === "merge") && (
            <>
              <ValidatedConfigCard store={displayTarget} />
              <StorageWizardMergeStep
                cloudSync={cloudSync}
                activeStore={displayTarget}
                onEnableSync={() => finish(() => onEnableSync?.(showMessage))}
                onDisableSync={() => finish(() => onDisableSync?.(showMessage))}
                onDisconnect={() => finish(() => disconnect?.(showMessage))}
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default StorageWizard;
