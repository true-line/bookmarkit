// The Storage surfaces' message catalogue (#284, #360, #409): the Options
// Storage section and the three-step Firebase Cloud Sync wizard. Step 2 absorbs
// #369's passwordless email sign-in, and step 3 displays live sync controls.

export const wizardMessages = {
  // OptionsModal's Storage section (#360, #409)
  storage: {
    body: "Sync your Chrome bookmarks across devices using your own Firebase project with passwordless login.",
    configure: "Configure Firebase Sync",
    disableSync: "Pause sync",
    enableSync: "Resume sync",
    heading: "Storage & Firebase Sync",
    pillFirebase: "Cloud Sync · {project}",
    pillLocal: "Local Browser DB",
    pillPaused: "Sync paused · {project}",
    pillSignIn: "Sign-in needed · {project}",
    pillStarting: "Syncing · {project}",
  },

  // StorageWizard — the three-step Firebase Cloud Sync page (#360, #409)
  wizard: {
    backToOptions: "Back to Options",
    configContinue: "Continue to sign-in",
    configInvalidJson: "That isn't a usable Firebase web app config — paste the whole JSON object.",
    configMissingKeys:
      "The config is missing: {keys}. Copy the web app config from Firebase console → Project settings → Your apps.",
    configModeLabel: "Configuration input method",
    configModeManual: "Manual entry",
    configModePaste: "Paste JSON",
    commitSaveFailed:
      "The connection is live, but BookmarkIt couldn't save the choice to this browser's storage — a reload will lose Cloud Sync. Your Chrome bookmarks are unchanged.",
    disableSync: "Pause cloud sync",
    disconnect: "Disconnect",
    disconnectNote:
      "Disconnecting stops cloud sync and returns this browser to local-only Chrome bookmarks. Nothing is deleted locally or from Firestore.",
    draftSaveFailed:
      "BookmarkIt couldn't stage the connection in this browser's storage, so the link was not sent. Free up storage space and try again.",
    enableSync: "Resume cloud sync",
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
      "Firebase sends a one-time link to your inbox — no password anywhere. The first completed link creates the account, and the same email syncs your bookmarks from any browser.",
    loginPending:
      "Sign-in link sent to {email}. Check your inbox and open the link on this device to finish signing in.",
    loginPendingConnect:
      "Sign-in link sent to {email}. Check your inbox and open the link on this device — BookmarkIt adopts and enables Cloud Sync when it lands back here.",
    loginRefused:
      "That sign-in link can't be used — it may have expired, been opened already, or belong to another address. Send a new link and open it to try again. {detail}",
    loginSendFailed: "The link couldn't be sent. {detail}",
    loginSendLink: "Email me a sign-in link",
    loginSending: "Sending…",
    mergeLiveBody:
      "Cloud Sync is active with {cloud}. Changes in Chrome bookmarks mirror automatically.",
    mergePausedBody: "Cloud Sync for {cloud} is paused. Your Chrome bookmarks stay live and local.",
    mergeSyncedNote:
      "Saves, edits, folder moves, and deletes mirror between this Chrome profile and Firestore while sync is on, and merge automatically when you reconnect.",
    panelLabel: "Wizard step",
    pasteLabel: "Paste the web app config JSON",
    pastePlaceholder: '{ "apiKey": "AIza…", "projectId": "your-project" }',
    pillConnected: "Sync active · Step 3",
    pillConnect: "Not connected · Step 1",
    pillLinkSent: "Link sent · Step 2",
    pillPaused: "Sync paused · Step 3",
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
    step3: "3. Cloud Sync",
    step3Sub: "Mirror & status",
    stepsLabel: "Setup steps",
    subtitle: "Back up and sync Chrome bookmarks across devices",
    title: "Firebase Cloud Sync",
    validatedBadge: "Validated",
    validatedProject: "Project {project} · Auth & Firestore ready",
    validatedTitle: "Connected project",
  },
  cloudSyncBar: {
    adopting: "Adopting cloud bookmarks…",
    connecting: "Connecting to Cloud Sync…",
    error: "Cloud Sync error: {message}",
    openSettings: "Sync settings",
    progress: "{done} / {total}",
    pulling: "Updating bookmarks from cloud…",
    pushing: "Backing up bookmarks to cloud…",
    syncing: "Syncing with cloud…",
    unknownError: "Sync failed",
  },
};
