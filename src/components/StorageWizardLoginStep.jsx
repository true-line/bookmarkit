// #360: the wizard's step 2 — the passwordless login #369 shipped as a
// standalone screen, now standing in its step. One action: email me a sign-in
// link. The states are the store's signals — `required` the bare form,
// `pending` the notice naming the address, `refused` the reason plus the typed
// email — plus the connect flow's own pending state when the wizard itself is
// staging a new connection. A refused completion never lands here as a load
// error: that screen's retry could not succeed, while a new link can.

import React, { useEffect, useState } from "react";
import { Button, InputField } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

function Notice({ role, children }) {
  const alert = role === "alert";
  return (
    <div
      role={role}
      className="flex items-start gap-2.5 p-3 rounded text-left"
      style={{
        background: "var(--ui-surface-container)",
        border: "1px solid var(--ui-outline-variant)",
      }}
    >
      <span
        className="shrink-0 mt-0.5"
        style={{ color: alert ? "var(--ui-danger)" : "var(--ui-primary)" }}
        aria-hidden="true"
      >
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          {alert ? (
            <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
          ) : (
            <path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4.24-8 5-8-5V6l8 5 8-5v2.24z" />
          )}
        </svg>
      </span>
      <p className="ui-type-body-md m-0" style={{ color: "var(--ui-on-surface)" }}>
        {children}
      </p>
    </div>
  );
}

const StorageWizardLoginStep = ({
  // Which flow drives the form: "connect" is the wizard's own staged
  // connection; "active" is the active store's session (the hook's #369
  // sign-in states).
  flow = "active",
  // The active store's sign-in state (#369): required | pending | refused.
  signIn,
  // The connect flow's pending state once the link is out: { email } | null.
  connect = null,
  onSendSignInLink, // the hook's action, for the active store's session
  onConnectSignIn, // the wizard's action, for a staged connection
}) => {
  const t = useMessages();
  const usingConnect = flow === "connect";
  const status = usingConnect ? (connect ? "pending" : "required") : (signIn?.status ?? "required");
  const pendingEmail = usingConnect ? connect?.email : (signIn?.email ?? "");
  // The refused round trip's address is what the user typed before the link
  // landed back in the app — the "keeps the typed email" of the acceptance —
  // so the field opens with it and follows the signal when it changes.
  const [typed, setTyped] = useState(signIn?.email || "");
  useEffect(() => {
    if (!usingConnect && signIn?.email) setTyped(signIn.email);
  }, [usingConnect, signIn?.email]);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    if (sending || !typed.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      if (usingConnect) await onConnectSignIn(typed.trim());
      else await onSendSignInLink(typed.trim());
    } catch (error) {
      setSendError(error?.code || error?.message || String(error));
    } finally {
      setSending(false);
    }
  };

  const refused = !usingConnect && status === "refused";

  return (
    <div className="flex flex-col gap-4 text-left">
      <p className="ui-type-body-md m-0" style={{ color: "var(--ui-on-surface-variant)" }}>
        {t("wizard.loginIntro")}
      </p>

      {refused && <Notice role="alert">{t("wizard.loginRefused", { detail: signIn.code })}</Notice>}

      <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
        <InputField
          id="wizard-signin-email"
          type="email"
          label={t("wizard.loginEmailLabel")}
          placeholder={t("wizard.loginEmailPlaceholder")}
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          dir="ltr"
          required
          autoFocus
        />
        <Button intent="primary" type="submit" loading={sending}>
          {sending ? t("wizard.loginSending") : t("wizard.loginSendLink")}
        </Button>
      </form>

      {sendError && (
        <p className="ui-field-error m-0" role="alert">
          {t("wizard.loginSendFailed", { detail: sendError })}
        </p>
      )}
      {status === "pending" && (
        <Notice role="status">
          {usingConnect
            ? t("wizard.loginPendingConnect", { email: pendingEmail })
            : t("wizard.loginPending", { email: pendingEmail })}
        </Notice>
      )}
    </div>
  );
};

export default StorageWizardLoginStep;
