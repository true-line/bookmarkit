// #369: Firebase mode's sign-in screen — the mockup wizard's step 2
// ("Passwordless Login") standing alone, because the project-config and merge
// steps around it are part 2 of #360. One action: email me a sign-in link.
// The store's signals drive what it shows — `required` the bare form,
// `pending` the notice naming the address the link went to, `refused` the
// reason plus the typed email, with the same action sending a new link. A
// refused completion never lands here as a load error: that screen's retry
// could not succeed, while a new link can.

import React, { useState } from "react";
import { Button, InputField } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

// The mockup's sent-confirmation: an envelope notice on the container surface.
function PendingNotice({ email }) {
  const t = useMessages();
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 p-3 rounded text-left"
      style={{
        background: "var(--ui-surface-container)",
        border: "1px solid var(--ui-outline-variant)",
      }}
    >
      <span className="shrink-0 mt-0.5" style={{ color: "var(--ui-primary)" }} aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M20 4H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2zm0 4.24-8 5-8-5V6l8 5 8-5v2.24z" />
        </svg>
      </span>
      <p className="ui-type-body-md m-0" style={{ color: "var(--ui-on-surface)" }}>
        {t("signIn.pending", { email })}
      </p>
    </div>
  );
}

// The refused link's notice: the reason, and what to do about it. `code` is
// the provider's error code — stable, so it rides the message as a detail.
function RefusedNotice({ code }) {
  const t = useMessages();
  return (
    <div
      role="alert"
      className="flex items-start gap-2.5 p-3 rounded text-left"
      style={{
        background: "var(--ui-error-container, var(--ui-surface-container))",
        border: "1px solid var(--ui-outline-variant)",
      }}
    >
      <span className="shrink-0 mt-0.5" style={{ color: "var(--ui-danger)" }} aria-hidden="true">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
        </svg>
      </span>
      <p className="ui-type-body-md m-0" style={{ color: "var(--ui-on-surface)" }}>
        {t("signIn.refused", { detail: code })}
      </p>
    </div>
  );
}

const FirebaseSignIn = ({ signIn, onSendSignInLink }) => {
  const t = useMessages();
  // The refused round trip's address is what the user typed before the link
  // landed back in the app, so the form opens with it and keeps it on a send
  // failure — the "keeps the typed email" of the acceptance.
  const [email, setEmail] = useState(signIn?.email || "");
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  const submit = async (event) => {
    event.preventDefault();
    if (sending || !email.trim()) return;
    setSending(true);
    setSendError(null);
    try {
      await onSendSignInLink(email.trim());
    } catch (error) {
      setSendError(error?.code || error?.message || String(error));
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="min-h-screen flex items-center justify-center p-6"
      style={{ backgroundColor: "var(--bg-secondary)" }}
    >
      <div className="text-center max-w-md w-full flex flex-col gap-4">
        <div
          className="w-10 h-10 rounded mx-auto flex items-center justify-center"
          style={{ background: "var(--ui-brand-crimson)", color: "#fff" }}
          aria-hidden="true"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
            <path d="M17 3H7a2 2 0 0 0-2 2v16l7-3 7 3V5a2 2 0 0 0-2-2z" />
          </svg>
        </div>
        <div>
          <h1 className="ui-type-headline-md m-0" style={{ color: "var(--ui-on-surface)" }}>
            {t("signIn.heading")}
          </h1>
          <p
            className="ui-type-body-md mt-2 mb-0"
            style={{ color: "var(--ui-on-surface-variant)" }}
          >
            {t("signIn.intro")}
          </p>
        </div>

        {signIn?.status === "refused" && <RefusedNotice code={signIn.code} />}

        <form onSubmit={submit} className="flex flex-col gap-3 text-left" noValidate>
          <InputField
            id="signin-email"
            type="email"
            label={t("signIn.emailLabel")}
            placeholder={t("signIn.emailPlaceholder")}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            dir="ltr"
            required
            autoFocus
          />
          <Button intent="primary" type="submit" loading={sending}>
            {sending ? t("signIn.sending") : t("signIn.sendLink")}
          </Button>
        </form>

        {sendError && (
          <p className="ui-field-error m-0" role="alert">
            {t("signIn.sendFailed", { detail: sendError })}
          </p>
        )}
        {signIn?.status === "pending" && <PendingNotice email={signIn.email} />}
      </div>
    </div>
  );
};

export default FirebaseSignIn;
