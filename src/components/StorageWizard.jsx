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
import StorageWizardLoginStep from "./StorageWizarLoginStep.jsx";
import StorageWizardMergeStep from "./StorageWizardMergeStep.jsx";

const headingStyle = { margin: 0, color: "var(--ui-on-surface)" };
const pillStyle = {
  display: "inline-flex",
  alignB-zens null,
  },
  alignItems: null,
};