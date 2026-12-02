// AgentsSection, AgentEditorModal, ToolingSection & WebMcpConfigModal English messages (#400).

export const toolingSurfaceMessages = {
  // AgentsSection & AgentEditorModal (#400)
  agentsUi: {
    backToOptions: "Back to Options",
    builtinBadge: "Built-in",
    closeEditor: "Close agent editor",
    createProfile: "Create Agent",
    customBadge: "Custom",
    customInstructionsCount: "{count} / {max}",
    customInstructionsLabel: "Custom instructions",
    customInstructionsPlaceholder:
      "Optional guidance appended to this agent's system prompt (plain text only)…",
    defaultAgentHint:
      "Chosen by default when Cmd/Ctrl+K opens Spotlight. You can still switch per query.",
    defaultAgentLabel: "Default Spotlight agent",
    deleteProfile: "Delete Agent",
    descriptionLabel: "Description",
    descriptionPlaceholder: "Describe when to use this agent…",
    disabledBadge: "Disabled",
    edit: "Edit",
    editAria: "Edit {name}",
    editorCreateTitle: "New Agent Profile",
    editorEditTitle: "Edit {name}",
    enabledHint: "Show this profile in Spotlight's quick agent switcher.",
    enabledLabel: "Enable agent profile",
    heading: "Built-in & Custom Agents",
    hideTools: "Hide tools",
    inheritDefaultHint: "Use the active provider and model configured in Options.",
    inheritDefaultLabel: "Inherit default provider & model",
    loadingModels: "Loading…",
    maxStepsHint: "Maximum tool-calling steps per query ({min}–{max}).",
    maxStepsLabel: "Max tool steps",
    modelRoutingHeading: "Model routing",
    nameLabel: "Profile name",
    namePlaceholder: "e.g., Reading Curator",
    newAgent: "New Agent",
    noKeyHint:
      "Configure credentials for this provider in Options → Provider & model to list models, or type a model id directly.",
    overrideModelLabel: "Override model",
    overrideModelPlaceholder: "Type a model id, or refresh the list",
    overrideProviderLabel: "Override provider",
    perToolToggle: "Per-tool overrides ({count})",
    policyDirectWithUndo: "Apply Directly with Undo",
    policyDirectWithUndoHint:
      "Allows direct bookmark/folder writes with atomic undo (autonomous bulk deletes still ask first).",
    policyProposeOnly: "Review Changes First (Recommended)",
    policyProposeOnlyHint:
      "Stages creates, updates, and organization plans in Review or Confirmation dialogs.",
    policyReadOnly: "Read-Only",
    policyReadOnlyHint: "Only read and analysis tools are available; no state changes.",
    refreshModels: "Refresh",
    researcherPolicyLocked: "Built-in Researcher is locked to Read-Only.",
    resetToDefaults: "Reset to defaults",
    riskBadges: {
      destructive: "Destructive",
      network: "Network",
      propose: "Propose",
      read: "Read",
      ui: "UI",
      write: "Write",
    },
    saveProfile: "Save Agent",
    showTools: "Inspect tools",
    subline: "Choose which agent opens by default in Spotlight or customize profiles and toolsets.",
    toolsetCount: {
      one: "1 toolset",
      other: "{count} toolsets",
    },
    toolsetDescriptions: {
      bookmarks_write: "Create, update, bulk-edit, reorder, delete (with undo/confirm), and undo.",
      collection_read: "Search bookmarks, inspect details/stats, list folders and tags.",
      folders_manage: "Move bookmarks between folders, rename subtrees, or dissolve folders.",
      import_export: "Export bounded JSON/HTML/Markdown or stage validated imports for review.",
      maintenance_health:
        "Find duplicates, run link checks, query Wayback Machine archives, fetch metadata, digest, organize.",
      settings_manage:
        "Read/update non-secret appearance, sort, and default model preferences (never keys or endpoints).",
      ui_navigation:
        "Adjust visible agent/manual filters, navigate views, change layout, open bookmarks.",
      views_manage: "List, apply, save, and delete saved workspace views.",
    },
    toolsetLabels: {
      bookmarks_write: "Bookmarks Write",
      collection_read: "Collection Read",
      folders_manage: "Folders Manage",
      import_export: "Import & Export",
      maintenance_health: "Maintenance & Health",
      settings_manage: "Non-Secret Settings",
      ui_navigation: "UI & Navigation",
      views_manage: "Saved Views",
    },
    toolsetsHeading: "Allowed toolsets",
    toolsetsHint: "Only tools inside checked toolsets and allowed by the write policy are exposed.",
    writePolicyHeading: "Write approval policy",
  },

  // ToolingSection & WebMcpConfigModal (#400)
  toolingUi: {
    backToOptions: "Back to Options",
    closeModal: "Close WebMCP configuration",
    configureButton: "Configure WebMCP Tools…",
    elevatedWarning:
      "Selected toolsets allow external browser agents on this tab to stage writes, manage folders/views, or request Wayback/page metadata fetches via the extension sandbox.",
    guardrailDirect: "Apply Directly with Undo",
    guardrailDirectWarning:
      "Direct writes modify bookmarks or folders immediately with one-step Undo instead of staging in a Review modal.",
    guardrailPropose: "Stage Proposals in Review Modal",
    guardrailReadOnly: "Read-Only (Recommended)",
    hideTools: "Hide tools",
    inspectHeading: "Inspect registered tools ({count})",
    modalSubtitle:
      "Choose which toolsets and write limits external browser agents may use on this tab.",
    modalTitle: "WebMCP Browser Agent Tools",
    noToolsRegistered: "No tools are active under the current toolsets and write guardrail.",
    resetSafeDefaults: "Reset to safe defaults",
    saveConfig: "Save WebMCP Settings",
    showTools: "Inspect tools",
    statusActive: {
      one: "Active · 1 tool registered on this tab",
      other: "Active · {count} tools registered on this tab",
    },
    statusOff: "Off",
    statusUnavailable: "Unavailable",
    toolsetsHeading: "WebMCP allowed toolsets",
    toolsetsHint:
      "Only Read-Only collection tools are enabled by default. Non-read toolsets are opt-in.",
    writeGuardrailHeading: "WebMCP write guardrail",
  },
};
