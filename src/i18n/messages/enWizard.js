// The Storage surfaces' message catalogue (#284): the Options Storage section
// (#360 requirement 1) and the three-step Firebase Sync & Login wizard, per the
// 2026-11-29 mockups. Step 2 absorbs #369's sign-in screen; its `{detail}`
// slots carry the provider's own error code. Keys are flat and dotted; a
// plural message is a { one, other, … } object selected by the {count}
// parameter.

export const wizardMessages = {
  // OptionsModal's Storage section (#360 requirement 1) — the active store as
  // a pill and the wizard launcher.
  storage: {
    body: "Connect your own Firebase project with passwordless login to sync bookmarks.",
    configure: "Configure Firebase Sync",
    heading: "Storage & Firebase Sync",
    pillFirebase: "Firebase · {project}",
    pillLocal: "Local Browser DB",
  },

  // StorageWizard — the three-step Firebase Sync & Login page (#360), per the
  // 2026-11-29 mockups. Step 2 absorbs #369's sign-in screen; its `{detail}`
  // slots carry the provider's own error code.
  wizard: {
    backToOptions: "Back to Options",
    configContinue: "Continue to sign-in",
    configInvalidJson: "That isn't a usable Firebase web app config — paste the whole JSON object.",
    configMissingKeys:
      "The config is missing: {keys}. Copy the web app config from Firebase console → Project settings → Your apps.",
    configModeLabel: "Configuration input method",
    configModeManual: "Manual entry",
    draftSaveFailed:
      "BookmarkIt couldn't stage the connection in this browser's storage, so the link was not sent. Free up storage space and try again.",
    configModePaste: "Paste JSON",
    commitSaveFailed:
      "The connection is live, but BookmarkIt couldn't save the choice to this browser's storage — a reload will fall back to the previous store. Nothing was deleted.",
    disconnect: "Disconnect",
    disconnectNote:
      "Disconnecting returns this browser to This device (the local store). Nothing is deleted from the cloud collection.",
    fieldApiKey: "API Key",
    fieldApiKeyPlaceholder: "AIza…",
    fieldAppId: "App ID",
    fieldAppIdPlaceholder: "1:…:web:…",
    fieldAuthDomain: "Auth Domain",
    fieldAuthDomainPlaceholder: "your-project.firebaseapp.com",
    fieldProjectId: "Project ID",
    fieldProjectIdPlaceholder: "your-project-id",
    loginEmailLabel: "Email address",
    loginEmailPlaceholder: "you@example.com",
    loginIntro:
      "Firebase sends a one-time link to your inbox — no password anywhere. The first completed link creates the account, and the same email reaches the same bookmarks from any browser.",
    loginPending:
      "Sign-in link sent to {email}. Check your inbox and open the link on this device to finish signing in.",
    loginPendingConnect:
      "Sign-in link sent to {email}. Check your inbox and open the link on this device — BookmarkIt finishes connecting when it lands back here.",
    loginRefused:
      "That sign-in link can't be used — it may have expired, been opened already, or belong to another address. Send a new link and open it to try again. {detail}",
    loginSendFailed: "The link couldn't be sent. {detail}",
    loginSendLink: "Email me a sign-in link",
    loginSending: "Sending…",
    mergeAskBody: {
      one: "{cloud} already holds {count} bookmark, so nothing was uploaded. Bring this browser's collection over, or leave the cloud collection untouched.",
      other:
        "{cloud} already holds {count} bookmarks, so nothing was uploaded. Bring this browser's collection over, or leave the cloud collection untouched.",
    },
    mergeLeave: "Leave the cloud collection untouched",
    mergeLiveBody: "This browser's bookmarks now live in {cloud}. Saves sync directly from here.",
    mergeSyncedNote: "Saves, edits and reorders sync to the cloud store as you make them.",
    mergeUpload: {
      one: "Upload {count} bookmark to the cloud",
      other: "Upload {count} bookmarks to the cloud",
    },
    panelLabel: "Wizard step",
    pasteLabel: "Paste the web app config JSON",
    pastePlaceholder: '{ "apiKey": "AIza…", "projectId": "your-project" }',
    pillConnected: "Connected · Step 3",
    pillConnect: "Not connected · Step 1",
    pillLinkSent: "Link sent · Step 2",
    pillSignIn: "Sign-in required · Step 2",
    rulesConsole: "Open the Firebase console",
    rulesCopy: "Copy the Firestore rules",
    rulesCopied: "Rules copied",
    rulesIntro:
      "The project's Firestore rules must let each signed-in account reach only its own bookmarks. They ship in the repository as firestore.rules — deploy them with the CLI, or paste them into the console:",
    step1: "1. Project Config",
    step1Sub: "JSON paste or manual",
    step2: "2. Passwordless Login",
    step2Sub: "Email sign-in link",
    step3: "3. Merge & Sync",
    step3Sub: "Firestore active",
    stepsLabel: "Setup steps",
    subtitle: "Connect your own Firebase project and sync bookmarks",
    title: "Firebase Sync & Login",
    validatedBadge: "Validated",
    validatedProject: "Project {project} · Auth & Firestore ready",
    validatedTitle: "Connected project",
  },
};
