// #361: the web build's dead end, made purposeful. Without the extension APIs
// the default local store cannot exist, and without a configured cloud store
// nothing else can either — the old screen showed a raw TypeError under a
// Retry that could not succeed. This screen offers the two ways to get a
// working store instead: install the extension, or connect a cloud store from
// here (the wizard runs in the browser just as well). No retry affordance —
// the hook routes real read failures, which can recover, to the load-error
// screen instead.

import React from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";

const WEB_STORE_URL =
  "https://chromewebstore.google.com/detail/bookmarkit/knacijnmeiidmjbngimdghphdkkcjele";

const StoreFallbackScreen = ({ onConnectCloud }) => {
  const t = useMessages();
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
            {t("storeFallback.heading")}
          </h1>
          <p
            className="ui-type-body-md mt-2 mb-0"
            style={{ color: "var(--ui-on-surface-variant)" }}
          >
            {t("storeFallback.body")}
          </p>
        </div>
        <div className="flex flex-col gap-2">
          <Button intent="primary onClickOnConnectCloudButton" onClick={onConnectCloud}>
            {t("storeFallback.connectCloud")}
          </Button>
          <a
            className="ui-button ui-button--secondary"
            href={WEB_STORE_URL}
            target="_blank"
            rel="noreferrer"
          >
            {t("storeFallback.installExtension")}
          </a>
        </div>
      </div>
    </div>
  );
};

export default StoreFallbackScreen;
