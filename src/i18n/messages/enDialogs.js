// English messages for the app shell and the system modals (#284): the change
// review, delete confirmation, message, error boundary, the agent-plan and
// star-rating components, the BookmarkApp bar and the navigation sidebar
// (#283), and the messages raised by the app's logic (#307). Merged into the
// catalogue by en.js.

export const dialogMessages = {
  // ChangeReviewModal
  changeReview: {
    apply: {
      one: "Apply {count} change",
      other: "Apply {count} changes",
    },
    applying: "Applying…",
    archivedTitle: "Review the archived copies",
    clearedFlag: "cleared",
    closeWithoutApplying: "Close without applying",
    defaultTitle: "Review the proposed changes",
    deselectAll: "Deselect all",
    description: {
      one: "Untick anything you disagree with. {count} bookmark would change.",
      other: "Untick anything you disagree with. {count} bookmarks would change.",
    },
    fieldAddress: "Address",
    fieldDescription: "Description",
    fieldFolder: "Folder",
    fieldLinkCheck: "Link check",
    fieldOldBrokenFlag: "Old broken flag",
    fieldRating: "Rating",
    fieldStatusReason: "Last failure",
    fieldTags: "Tags",
    fieldTitle: "Title",
    selectAll: "Select all",
    selectionCount: "{accepted} of {total} selected",
    setFlag: "set",
    wasIdle: "not checked",
    wasInvalid: "broken",
    wasValid: "reachable",
  },

  // DeleteConfirmModal
  deleteConfirm: {
    deleting: "Deleting…",
    title: "Confirm Deletion",
  },

  // DuplicateReviewModal — a rule row's headline is a token resolved through
  // HEADLINE_KEYS; an AI row's headline is the model's own phrase. `reason`
  // in keepBadge is the catalogue words for the survivor's metadata, joined.
  duplicateReview: {
    closeWithoutRemoving: "Close without removing",
    description: {
      one: "Both copies of every pair are shown. Untick a pair to keep both; {count} bookmark would be removed.",
      other:
        "Both copies of every pair are shown. Untick a pair to keep both; {count} bookmarks would be removed.",
    },
    deselectAll: "Deselect all pairs",
    exactUrlMatch: "Exact URL match (normalized)",
    keepBadge: "Keep ({reason})",
    keepEarliest: "saved first",
    keepNotes: "has notes",
    keepRating: "has a rating",
    keepTags: "has tags",
    removeBadge: "Remove duplicate",
    removing: "Removing…",
    removeSelected: "Remove selected ({count})",
    rowToggle: "Remove {remove}, keep {keep}",
    sameTitle: "Same title",
    selectAll: "Select all pairs",
    selectionCount: "{selected} of {total} pairs selected",
    sourceAi: "AI proposed",
    sourceRule: "Rule-based",
    title: "Review duplicates",
  },

  // MessageModal
  messageModal: {
    error: "Error!",
    info: "Information",
    success: "Success!",
  },

  // ErrorBoundary
  errorBoundary: {
    fallbackMessage: "An unexpected error occurred in this section.",
    reload: "Reload",
    title: "Something went wrong.",
  },

  // AgentPlan, StarRating (the Toast and Banner defaults ride the common
  // surface)
  agentPlan: {
    action: "<strong>Agent Action:</strong> {action}",
    plan: "Agent Plan:",
    running: "{agent} is working…",
    runningWithStep: "{agent} · {step}…",
    runningGeneric: "Working…",
    aborted: "Stopped before completion.",
    partialNotice: "Stopped after an error; earlier steps already ran.",
    stepLimitReached:
      "Reached the tool step limit before finishing — review steps or narrow your request.",
    tokens: "{count} tokens",
    tokensSession: "Session: {count}",
    tokensBreakdown: "{input} in · {output} out",
    tokensBreakdownWithSession: "{input} in · {output} out · Session total: {session}",
    matches: "{count} matches",
    shown: "{count} shown",
    curatedBookmarks: "{count} matching bookmarks",
    dismissRun: "Dismiss agent response",
    clearFilter: "Clear agent filter",
    stepsSummary: {
      one: "1 step",
      other: "{count} steps",
    },
    showSteps: "Show steps",
    hideSteps: "Hide steps",
    outcomes: {
      ok: "Done",
      proposed: "Staged for review",
      skipped: "Skipped",
      denied: "Denied",
      error: "Error",
    },
    tools: {
      bookmarks_search: "Search bookmarks",
      bookmarks_get: "Read bookmark details",
      bookmarks_stats: "Inspect library stats",
      folders_list: "List folders",
      tags_list: "List tags",
      app_get_state: "Check workspace state",
      view_set_agent_filter: "Filter visible bookmarks",
      view_set_manual_filters: "Update manual filters",
      view_clear_filters: "Clear filters",
      view_navigate: "Open view",
      view_set_layout: "Change layout",
      selection_set: "Update selection",
      bookmark_open_editor: "Open bookmark editor",
      bookmark_open: "Open bookmark",
      saved_views_list: "List saved views",
      saved_views_apply: "Apply saved view",
      saved_views_save: "Save view",
      saved_views_delete: "Delete saved view",
      bookmarks_create: "Create bookmark",
      bookmarks_update: "Update bookmark",
      bookmarks_bulk_edit: "Bulk edit bookmarks",
      bookmarks_delete: "Stage bookmark deletion",
      bookmarks_persist_order: "Save bookmark order",
      history_undo: "Undo last change",
      folders_move_bookmarks: "Move bookmarks to folder",
      folders_rename: "Rename folder",
      folders_dissolve: "Remove folder",
      bookmarks_export: "Export bookmarks",
      bookmarks_import_stage: "Stage bookmark import",
      duplicates_find: "Find duplicates",
      digest_generate: "Generate weekly digest",
      bookmarks_organize: "Suggest organization",
      links_sweep_control: "Control link check",
      links_check_single: "Check link status",
      links_find_archive: "Look up archived copy",
      page_fetch_metadata: "Fetch page metadata",
      settings_get: "Read settings",
      settings_update: "Update settings",
      settings_llm_update: "Update model selection",
    },
  },
  starRating: {
    // The mockup's static radiogroup name; the readout below is the live
    // announcer, and the read-only img label keeps the value in its name.
    groupName: "Bookmark rating",
    readout: "{rating} / 5",
    groupLabel: "Rating: {rating} of 5",
    star: {
      one: "{star} star",
      other: "{star} stars",
    },
    starSelected: {
      one: "{star} star (selected — activate to clear)",
      other: "{star} stars (selected — activate to clear)",
    },
  },

  // BookmarkApp
  app: {
    agentPartialError: {
      one: "{detail} 1 earlier step already completed — review changes before retrying.",
      other: "{detail} {count} earlier steps already completed — review changes before retrying.",
    },
    agentRunning: "Agent is working…",
    agentCompleted: "{agent} finished ({count} steps).",
    agentStepLimitReached:
      "{agent} reached the step limit before replying — review steps or narrow your request.",
    alreadyOrganized: "Nothing to change — these bookmarks are already organized.",
    applyFailed: "Failed to apply the changes. Please try again.",
    archiveStop: "Stop ({done}/{total})",
    archiveTooltip: "Ask the Internet Archive for a saved copy of each dead link",
    brandTitle: "BookmarkIt",
    bulkEditFailed: "Failed to update the selected bookmarks. Please try again.",
    checkLinks: "Check Links",
    clearSearch: "Clear Search",
    cloudSyncSignInAction: "Complete sign-in",
    cloudSyncSignInBanner:
      "Cloud Sync needs you to finish Firebase sign-in. Your Chrome bookmarks still work locally.",
    comparing: "Comparing…",
    deleteConfirmQuestion: "Are you sure you want to delete {count} bookmark(s)?",
    deleteFailed: "Failed to delete bookmark(s). Please try again.",
    deletedCount: "Deleted {count} bookmark(s).",
    findArchived: "Find Archived Copies ({count})",
    folderChangeFailed: "Failed to move the bookmark(s). Please try again.",
    folders: "Folders",
    // `shift` and `e` are the two key caps (t.rich). #364: matches the
    // selection hook's actual gestures — a second click or double-click opens,
    // the Shift variants and E edit.
    clickHint:
      "Click to select, click again or double-click to open, {shift}+click or {e} to edit.",
    htmlParseFailed: "Failed to parse HTML bookmarks.",
    // #368: one accessible name with the rail's and the drawer's row
    // (sidebar.importExport) — a voice-control user can say either entrance.
    importExport: "Import / Export",
    importNone: "No new bookmarks imported.",
    importProgress: "Importing… {done} / {total}",
    importSkipped: "Skipped {count} duplicate(s).",
    importedCount: "Imported {count} bookmark(s).",
    // #363: the index lives in IndexedDB, which has no comparable quota — this
    // only shows when every store refused the save, and stays until one lands.
    indexSaveFailed:
      "The search index could not be saved — search still works this session, but your library will be embedded again next time.",
    loadErrorBody: "Nothing has been changed. {error}",
    loadErrorTitle: "Your bookmarks could not be opened",
    loading: "Loading bookmarks...",
    modalFallbackMessage: "A modal encountered an error.",
    movedCount: "Moved {count} bookmark(s).",
    noBookmarksInData: "No bookmarks found in the import data.",
    noBookmarksInHtml: "No bookmarks found in the imported HTML.",
    noDuplicates: "No duplicate bookmarks found in the current view.",
    nothingToReport: "Nothing to report yet — save a few bookmarks first.",
    nothingToSave: "There's nothing to save — search or filter something first.",
    options: "Options",
    organizerProgress: "Reading your bookmarks… {done} of {total}",
    persistFailed: "Failed to persist new order.",
    removeDuplicates: "Remove Duplicates",
    removedFolderCount: "Removed {path} and moved {count} bookmark(s) out of it.",
    renamedFolderCount: "{count} bookmark(s) now in {folder}.",
    reorderedAsc: "Reordered ascending by {field} and saved.",
    reorderedDesc: "Reordered descending by {field} and saved.",
    replaceAllEmptyRefused:
      "Replace all cancelled — no valid bookmarks were found in the import data. Your collection was not changed.",
    selectToDelete: "Please select bookmark(s) to delete.",
    stopCheck: "Stop Check",
    summarySelected: "{count} selected | {summary}",
    summaryShown: "{shown} of {total} bookmarks",
    summaryTotal: "{count} total bookmarks",
    tryAgain: "Try again",
    unsafeUrl: "This bookmark has an unsupported or unsafe URL and was not opened.",
    updatedCount: "Updated {count} bookmark(s).",
    urlCheckUnavailable: "URL check not available in extension context.",
  },

  // AgentSpotlightBar (#340, #399) — the ask as a Spotlight overlay, landing
  // #339's decision: the strip keeps no agent field in any provider state, and
  // the gate toast answers the summon when no provider is configured.
  agentBar: {
    agentLabel: "Agent profile",
    agentProviderMissing:
      "{agent}'s provider is not configured. Open Options or choose another agent.",
    ask: "Ask",
    askLabel: "Ask AI agent",
    dismissNotice: "Dismiss notice",
    gate: "Configure an AI provider in Options before using the agent.",
    kbd: "Ctrl/Cmd+K",
    label: "AI Agent command bar",
    placeholder: 'Ask AI agent (e.g. "docs tagged cli with 4+ stars")...',
  },

  // SidebarNav
  sidebar: {
    addBookmark: "Add Bookmark",
    allBookmarks: "All Bookmarks",
    brandTagline: "Local-first",
    brandTitle: "BookmarkIt",
    brokenLinks: "Broken Links",
    checkLinks: "Check Links",
    collapse: "Collapse sidebar",
    digest: "Weekly Digest",
    edit: "Edit",
    expand: "Expand sidebar",
    folders: "Folders",
    help: "Help and keyboard shortcuts",
    importExport: "Import / Export",
    manageFolders: "Manage folders",
    navLabel: "BookmarkIt navigation",
    neverOpened: "Never Opened",
    options: "Options",
    removeDuplicates: "Remove Duplicates",
    stopCheck: "Stop Check",
    untagged: "Untagged",
    views: "Views",
    viewsLabel: "Smart views",
  },

  // MobileTopBar, NavDrawer, MobileFilterRow and SelectionBar — the shell
  // below `lg` (#294, #299). The title is the sidebar's own view label
  // (sidebar.*); only the shell's own controls are here. The selection bar's
  // count reuses bulkEdit.selectedCount, whose wording it shares.
  shell: {
    add: "Add",
    bulkEdit: "Bulk Edit",
    clear: "Clear",
    closeNav: "Close navigation menu",
    // The date quick sort's two readings and what each press promises. The
    // label shows the state while the date sort is on; off, the press is a
    // switch to it, so the promise is the sentence.
    newest: "Newest",
    newestAria: "Sorted newest first. Activate to reverse.",
    oldest: "Oldest",
    oldestAria: "Sorted oldest first. Activate to reverse.",
    openNav: "Open navigation menu",
    saved: "{count} saved",
    selectMode: "Select",
    selectModeAria: "Selection mode. Activate to select bookmarks by tapping them.",
    selectionActions: "Selection actions",
    switchToDateAria: "Sort by date, newest first.",
  },

  // #307: messages raised by logic rather than rendered by a component. They
  // reach the page as toasts, banners and form errors, and are read with
  // getMessages() when raised — see src/i18n/index.js.

  // src/llm/errors.js — one per classification rule; the category is the
  // rule's and stays in code, only the sentence is here.
  llmError: {
    apiKey:
      'API key is missing or invalid. Open Options (type "options" in the search bar) to enter your API key.',
    generic: "Could not process your request. Check your LLM provider settings and try again.",
    lmStudioRefused:
      'LM Studio refused the request (HTTP {status}). If you set an API key in Options, check it; otherwise no key is needed — make sure its local server is running with "Enable CORS" turned on in its Developer settings.',
    lmStudioUnreachable:
      "Could not reach LM Studio. Make sure its local server is running and that the server address in Options matches it.",
    network:
      "Could not reach the LLM provider. Check your internet connection and provider settings.",
    noModel:
      'No model is selected. Open Options (type "options" in the search bar) and choose one from the list, or type its id.',
    ollamaRefused:
      "Ollama refused the request (HTTP {status}). If you set an API key in Options, check it; otherwise no key is needed — make sure Ollama is running and that it allows this app's origin: set OLLAMA_ORIGINS (e.g. chrome-extension://*) and restart Ollama.",
    ollamaUnreachable:
      "Could not reach Ollama. Make sure it is running locally and that the server address in Options matches it.",
    parse: "The AI returned an unexpected response. Try rephrasing your query.",
    rateLimit: "Rate limit reached. Please wait a moment before trying again.",
  },

  // useLLMSettings, useAgentEngine, useOrganizer
  llmSettings: {
    encryptFailed: "Couldn't encrypt the API key. Encryption not enabled.",
    encryptSaveFailed: "Couldn't save the encrypted key. Encryption not enabled.",
    encrypted: "API key encrypted. You'll enter this passphrase once per session.",
    // The same sentence for the agent and the organizer: both cannot run until
    // the key is unlocked, and the user should not have to learn two wordings.
    keyLocked:
      "Your API key is encrypted. Open Options and enter your passphrase to unlock it for this session.",
    organizeNeedsProvider: "Organizing needs an LLM provider. Open Options to configure one.",
  },

  // useArchiveRecovery
  archiveRecovery: {
    noDeadLinks: "No dead links here to look up. Try Check Links first.",
    noneFound: "No archived copies found.",
    stoppedEarly: "The archive lookup stopped early. Please try again.",
  },

  // useTheme.uploadTheme. Key names are shown as they are, joined with ", ".
  themeUpload: {
    failed: "Failed to upload theme. Please ensure the file is valid JSON or YAML.",
    invalidColors:
      "Theme contains invalid color values. Use valid CSS colors (e.g., #rrggbb, rgb(), hsl(), named colors).",
    invalidFormat: "Invalid theme format. Expected a JSON object with color properties.",
    missingProperties: "Theme is missing required properties: {properties}",
    reservedName: "That file name is reserved by a built-in theme — rename the file and try again.",
    tooLarge: "Theme file is too large. Maximum allowed size is 100 KB.",
    unknownProperties:
      "Theme contains unknown properties: {properties}. Only the 7 color properties are allowed.",
    uploaded: 'Theme "{name}" uploaded successfully.',
  },

  // useBookmarkStore
  store: {
    adoptedCloud: {
      one: "Adopted {count} legacy bookmark from Firestore into Chrome bookmarks.",
      other: "Adopted {count} legacy bookmarks from Firestore into Chrome bookmarks.",
    },
    // Two whole sentences rather than one with an optional tail: a detail is
    // either there to show or it is not.
    connectionFailed:
      "The Firebase Cloud Sync connection failed, so your Chrome bookmarks stayed local. {detail}",
    couldNotOpen: "Could not open your bookmarks. {detail}",
    imported: "Imported {count} bookmarks successfully.",
    notInitialized: "Error: Bookmark store is not initialized. Please reload.",
    staleCopy: "Could not refresh bookmarks, so this is the last loaded copy.",
    staleCopyDetail: "Could not refresh bookmarks, so this is the last loaded copy. {detail}",
    syncSettingFailed:
      "Could not save your Cloud Sync setting to this browser's storage. Your current sync state is unchanged.",
  },

  // StoreFallbackScreen — web build without extension bookmarks API (#361, #409)
  storeFallback: {
    body: "BookmarkIt stores your collection directly in Chrome's bookmarks manager. Install the Chrome extension to open your library.",
    heading: "Chrome Extension Required",
    installExtension: "Install the extension",
  },

  // utils/bookmarkUndo.js — the label of each undo entry, as the toast offers it
  undo: {
    add: "Undo add",
    bulkEdit: "Undo bulk edit ({count})",
    delete: "Undo delete ({count})",
    edit: "Undo edit",
    // useUndoHistory, when an entry's inverse throws
    failed: "{label} failed. Nothing was changed.",
    import: "Undo import ({count})",
    replaceAll: {
      one: "Undo replace all ({count} bookmark)",
      other: "Undo replace all ({count} bookmarks)",
    },
    sort: "Undo sort",
  },
};
