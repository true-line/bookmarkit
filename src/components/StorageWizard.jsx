// #360: the Firebase Sync & Login wizard — the 2026-11-29 mockups' three-step
// page, launched from Options (connect), standing in for the #369 sign-in
// screen when the active store has no session (sign-in), and delivering the
// merge decision when a completed connection found the cloud store non-empty
// (merge). One page, three steps, a status pill; no Complete Sign-In button —
// the real completion is the emailed link landing back in the extension, which
// the hook adopts (commits the choice, reads first, merges) on the load that
// carries it.
//
// The connect flow stages the draft before the link goes out: the load that
// lands back in the app reads it to complete the round trip with the right
// project, and only promotes it to the committed choice once the first read
// has succeeded. A send failure clears the draft again.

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

const StorageWizard = ({
  mode, // "connect" | "sign-in" | "merge"
  signIn = null,
  activeStore = null,
  mergeAsk = null,
  sendSignInLink,
  uploadPrevious,
  leaveCloudUntouched,
  disconnect,
  onBack,
  showMessage,
}) => {
  const t = useMessages();
  // The connect flow's own state — the hook's signIn states belong to the
  // active store, and a staged connection is not it yet.
  const [draft, setDraft] = useState({ paste: "", fields: {} });
  const [step, setStep] = useState(1);
  const [stagedConfig, setStagedConfig] = useState(null);
  const [staged, setStaged] = useState(null); // { email } once the link is out
  const connectStoreRef = useRef(null);

  useEffect(
    () => () => {
      // The staged connection's store is this page's only backend listener;
      // the hook's stores have their own cleanup.
      connectStoreRef.current?.teardown?.();
      connectStoreRef.current = null;
    },
    []
  );

  const stageAndSend = async (config, email) => {
    // The draft must be ON DISK before the link goes out — the load that lands
    // back in the app reads it to complete the round trip. A storage failure
    // aborts here rather than sending a link whose project nobody remembers.
    const stagedOnDisk = await writeStoreDraft({
      type: STORE_TYPES.FIREBASE,
      firebaseConfig: config,
      appId: config.projectId,
    });
    if (!stagedOnDisk) {
      throw new Error(t("wizard.draftSaveFailed"));
    }
    try {
      // A retry (a failed send, a second link) replaces this ref; the previous
      // attempt's auth observer stays alive by design, so it is torn down
      // before it can be orphaned.
      connectStoreRef.current?.teardown?.();
      const store = await getStore(STORE_TYPES.FIREBASE, {
        firebaseConfig: config,
        appId: config.projectId,
      });
      try {
        await store.init();
      } catch (error) {
        // No session is the expected answer here — the auth instance is what
        // sendSignInLink needs. Anything else is a dead config.
        if (error?.code !== SIGN_IN_REQUIRED) throw error;
      }
      connectStoreRef.current = store;
      await store.sendSignInLink(email);
      setStaged({ email });
    } catch (error) {
      // No link went out: the staged draft would only stand between the app
      // and its real store on the next load. Clear it and release the failed
      // attempt, then let the step explain the failure.
      connectStoreRef.current?.teardown?.();
      connectStoreRef.current = null;
      await clearStoreDraft();
      throw error;
    }
  };

  const stepState = (n) => {
    if (mode === "connect") {
      if (n === 1) return staged ? "done" : "active";
      if (n === 2) return staged ? "active" : "inactive";
      return "inactive";
    }
    if (mode === "sign-in") return n === 1 ? "done" : n === 2 ? "active" : "inactive";
    return n === 3 ? "active" : "done";
  };

  const pill =
    mode === "connect"
      ? staged
        ? t("wizard.pillLinkSent")
        : t("wizard.pillConnect")
      : mode === "sign-in"
        ? t("wizard.pillSignIn")
        : t("wizard.pillConnected");

  const finish = async (action) => {
    await action();
    onBack?.();
  };

  return (
    <div
      className="min-h-screen flex items-start justify-center p-6"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      <div className="w-full max-w-3xl flex flex-col gap-5 py-4">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {mode === "connect" && onBack && (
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
              state={stepState(1)}
              label={t("wizard.step1")}
              sub={t("wizard.step1Sub")}
            />
            <StepRow
              n={2}
              state={stepState(2)}
              label={t("wizard.step2")}
              sub={t("wizard.step2Sub")}
            />
            <StepRow
              n={3}
              state={stepState(3)}
              label={t("wizard.step3")}
              sub={t("wizard.step3Sub")}
            />
          </ol>
        </nav>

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
              <ValidatedConfigCard store={activeStore} />
              <StorageWizardLoginStep
                flow="active"
                signIn={signIn}
                onSendSignInLink={sendSignInLink}
              />
            </>
          )}
          {mode === "merge" && (
            <>
              <ValidatedConfigCard store={activeStore} />
              <StorageWizardMergeStep
                mergeAsk={mergeAsk}
                activeStore={activeStore}
                onUploadAnyway={() => finish(uploadPrevious)}
                onLeaveUntouched={() => finish(leaveCloudUntouched)}
                onDisconnect={() => finish(() => disconnect(showMessage))}
              />
            </>
          )}
        </section>
      </div>
    </div>
  );
};

export default StorageWizard;
