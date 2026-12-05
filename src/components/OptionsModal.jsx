import React, { useEffect, useId, useRef, useState } from "react";
import { LLM_PROVIDERS, createLLM, isProviderReady, resolveProviderOptions } from "../llm/index.js";
import { getCachedModels, probeConfigKey, setCachedModels } from "../llm/modelsCache.js";
import { useDebounce } from "../hooks/useDebounce.js";
import { useFocusTrap } from "../hooks/useFocusTrap.js";
import { useSidebarViewport } from "../hooks/useSidebarViewport.js";
import { DEFAULT_AGENT_CONFIG, DEFAULT_AGENT_ID } from "../tools/agentProfiles.js";
import AgentsSection from "./AgentsSection.jsx";
import AgentEditorModal from "./AgentEditorModal.jsx";
import KeyEncryptionSection from "./KeyEncryptionSection.jsx";
import StorageSection from "./StorageSection.jsx";
import ToolingSection from "./ToolingSection.jsx";
import WebMcpConfigModal from "./WebMcpConfigModal.jsx";
import { useAppRuntime } from "../appRuntime.js";
import { BackIcon } from "./icons.jsx";
import { Button, IconButton, InputField, Modal, Typography } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import { useLocale } from "../i18n/LocaleProvider.js";
import { SYSTEM_LOCALE } from "../i18n/locales.js";
// #290: the built-in theme identities, so the select can offer them under
// their mockup labels ahead of any uploaded themes.
import { BUILTIN_THEME_KEYS, SYSTEM_THEME } from "../hooks/useTheme.js";
// #292: the About section's facts and link targets.
import { APP_LICENSE, APP_VERSION, LICENSES_URL, PRIVACY_POLICY_URL } from "../version.js";

// Migrated to the unified design system (#246): the options-settings screen's
// modal-standard shell at its max-w-2xl reading (size="2xl"), headline-sm
// section headings with body-sm sublines, label-md rows, and the mockup's
// component vocabulary — the native select and file controls kept and
// tokenized (ui-input — the design system ships no select primitive), the
// active-provider status pill, and the canonical button intents: primary
// exits, destructive clears the API key, tertiary drives the model-list (AI)
// action, secondary takes the discards. Provider model lists, key management
// and encryption flows are unchanged — presentation only.
//
// #293: settings draft; they no longer save as they are typed. The modal
// holds a draft of everything it edits (provider, key and endpoint, model,
// temperature, theme, language, the four toggles) — Done commits it through
// the same write path as before, Reset puts it back the way the dialog found
// it, and every other way out (close, Escape, the sheet's back arrow)
// discards it. Theme uploads and the encryption operations stay immediate:
// they are actions, not settings. Below `lg` the dialog is the mobile
// mockup's full-page sheet (#300's composition) — a back bar, the same body
// with full-width fields, and the sticky Reset/Done footer.

// Model-list caching is shared via `src/llm/modelsCache.js` (#400).

// Section scaffolding shared with the help modal's reading: a 16px-row grid,
// rising to a hairline divider and a 20px inset for every section after the
// first. The subline under a heading is body-sm on the variant ink.
const sectionGap = { display: "grid", gap: "var(--ui-space-gutter-md)" };
const sectionDivided = {
  ...sectionGap,
  borderTop: "1px solid var(--ui-outline-variant)",
  paddingTop: "20px",
};
const headingStyle = { margin: 0, color: "var(--ui-on-surface)" };
const sublineStyle = { margin: "2px 0 0", color: "var(--ui-on-surface-variant)" };
const hintStyle = { margin: 0, color: "var(--ui-on-surface-variant)" };

// The design system ships no select primitive; the mockup keeps the native
// element and tokens it, so the two plain app selects (provider, theme) render
// a ui-field: label-md label over a ui-input select, with an optional hint.
function TokenSelect({ label, id, hint, options = [], ...props }) {
  const normalized = options.map((option) =>
    typeof option === "string" ? { value: option, label: option } : option
  );
  return (
    <div className="ui-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="ui-input"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
      >
        {normalized.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      {hint && (
        <p className="ui-field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

// The API key row carries the destructive Clear affordance beside its label —
// visible whenever a key is stored, including while the field is locked — so
// it composes ui-* primitives directly instead of routing through
// InputField's single-label contract.
function ApiKeyField({ label, id, hint, hasApiKey, onClear, ...props }) {
  const t = useMessages();
  return (
    <div className="ui-field">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="ui-type-label-md">
          {label}
        </label>
        {hasApiKey && (
          <Button
            type="button"
            intent="destructive"
            onClick={onClear}
            disabled={props.disabled}
            aria-label={t("options.clearStoredKey")}
          >
            {t("options.clear")}
          </Button>
        )}
      </div>
      <input
        id={id}
        type="password"
        dir="auto"
        className="ui-input"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...props}
      />
      {hint && (
        <p className="ui-field-hint" id={`${id}-hint`}>
          {hint}
        </p>
      )}
    </div>
  );
}

// The model row: the tertiary Refresh rides the label row (the model list is
// an AI action), and the picker is a tokenized select once the endpoint lists
// models, else a mono id input. The #224 contract is unchanged: no placeholder
// names and no phantom selection — an unset model renders as an explicit
// empty choice, and a stored model that has since disappeared stays
// selectable, because it is still the user's choice. The hint under the input
// has two readings (#366): the failure sentence only once an ask concluded for
// the staged options and came back empty, the idle instruction before that.
function ModelField({ id, value, onChange, models, error, loading, asked, onRefresh }) {
  const t = useMessages();
  const listed = models && models.length > 0;
  const choices =
    listed && value && !models.includes(value) ? [value, ...models] : listed ? models : [];
  return (
    <div className="ui-field">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="ui-type-label-md">
          {t("options.modelLabel")}
        </label>
        <Button
          type="button"
          intent="tertiary"
          onClick={onRefresh}
          disabled={loading}
          loading={loading}
          aria-label={t("options.refreshModelList")}
        >
          {loading ? t("options.loading") : t("options.refresh")}
        </Button>
      </div>
      {listed ? (
        <select
          id={id}
          className="ui-input"
          value={value || ""}
          onChange={onChange}
          aria-describedby={error ? `${id}-error` : undefined}
        >
          <option value="">{t("options.selectModel")}</option>
          {choices.map((model) => (
            <option key={model} value={model}>
              {model}
            </option>
          ))}
        </select>
      ) : (
        <input
          id={id}
          type="text"
          dir="ltr"
          className="ui-input ui-input--mono"
          placeholder={t("options.modelIdPlaceholder")}
          value={value || ""}
          onChange={onChange}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
        />
      )}
      {error ? (
        <p className="ui-field-error" role="alert" id={`${id}-error`}>
          {error}
        </p>
      ) : (
        !listed && (
          <p className="ui-field-hint" id={`${id}-hint`}>
            {asked ? t("options.noModelsHint") : t("options.modelsIdleHint")}
          </p>
        )
      )}
    </div>
  );
}

// A debounced base-URL failure is an async outcome, so beside the visible
// error line it also announces politely — the legacy warning banner's role.
const baseUrlStatus = (baseUrlError) =>
  baseUrlError ? (
    <span role="status" className="sr-only">
      {baseUrlError}
    </span>
  ) : null;

// An optional base URL still has to name an http(s) host; empty defers to the
// provider's default, which is always well-formed.
const isValidBaseUrl = (url) => {
  if (!url) return true; // empty = use provider default, always OK
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
};

// Shared `probeConfigKey` comes from `src/llm/modelsCache.js`.

// #293: fold the live settings into a draft-or-snapshot, skipping the keys
// the user has touched (those belong to the draft alone) and the keys
// already equal. Returns the same object when nothing moves, so the effect
// that calls it settles. `providerOptions` is itself a patch bag, so it
// clones on the way in.
const syncUntouched = (snapshot, dirtyKeys, source) => {
  let next = null;
  for (const [key, value] of Object.entries(source)) {
    if (dirtyKeys.has(key) || snapshot[key] === value) continue;
    if (!next) next = { ...snapshot };
    next[key] = key === "providerOptions" ? { ...value } : value;
  }
  return next ?? snapshot;
};

// Options modal that displays and allows changing the current LLM provider and its options
const OptionsModal = ({
  provider,
  providerOptions = {},
  // Every provider's stored options, keyed by name. The dialog's provider
  // select stages a switch (#293), and the staged options must be the newly
  // chosen provider's — the current provider's slice alone can't say what
  // the other providers already hold.
  allProviderOptions = {},
  onChange,
  onChangeOptions,
  encryption = { encrypted: false, locked: false },
  onEnableEncryption,
  onDisableEncryption,
  onUnlock,
  currentTheme,
  themes,
  onThemeChange,
  onThemeUpload,
  reduceMotion = false,
  onReduceMotionChange,
  remoteFavicons = false,
  onRemoteFaviconsChange,
  effects = true,
  onEffectsChange,
  webMcpEnabled = false,
  webMcpAvailable = false,
  onWebMcpEnabledChange,
  // #400: Built-in & custom agents + granular WebMCP tooling props.
  agentConfigLoaded = true,
  agentProfiles = DEFAULT_AGENT_CONFIG.profiles,
  defaultAgentId = DEFAULT_AGENT_ID,
  onDefaultAgentIdChange,
  onSaveAgentProfile,
  onDeleteAgentProfile,
  onResetAgentProfile,
  webMcpToolsets = DEFAULT_AGENT_CONFIG.webMcpToolsets,
  webMcpDisabledTools = DEFAULT_AGENT_CONFIG.webMcpDisabledTools,
  webMcpWritePolicy = DEFAULT_AGENT_CONFIG.webMcpWritePolicy,
  webMcpRegisteredCount = null,
  onUpdateWebMcpConfig,
  // #360 / #409: the Storage section reads sync state and launches the wizard.
  activeStore = null,
  cloudSync = null,
  syncSignIn = null,
  onEnableCloudSync,
  onDisableCloudSync,
  onOpenStorageWizard,
  onClose,
}) => {
  const t = useMessages();
  const { web } = useAppRuntime();
  const { choice: localeChoice, setLocale, locales } = useLocale();
  const [models, setModels] = useState([]);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [modelsError, setModelsError] = useState("");
  const [baseUrlError, setBaseUrlError] = useState("");
  // The pill's probe tracking: probeState is the latest discovery outcome,
  // probeKey the staging it was concluded for, and the seq counter retires
  // outlived probes, so a slow answer for earlier options can never land on
  // later ones.
  const [probeState, setProbeState] = useState("idle");
  const [probeKey, setProbeKey] = useState("");
  const probeSeq = useRef(0);
  const [showExample, setShowExample] = useState(false);
  // #290: the mockup's chosen-file status — the picked file's name, "No file
  // chosen" before one is.
  const [chosenFileName, setChosenFileName] = useState(null);
  const [editingAgentTarget, setEditingAgentTarget] = useState(null);
  const [webMcpConfigOpen, setWebMcpConfigOpen] = useState(false);
  const fileInputRef = useRef(null);

  // #293: the draft. One snapshot of the at-open settings; every field edits
  // the draft, Done replays it through the write path, Reset restores the
  // snapshot, and any other way out simply drops it. The modal mounts fresh
  // on each open, so the two initializers are the at-open state. A key the
  // user has not touched keeps following its source — settings can still be
  // arriving after open (the stored locale loads a tick after mount) — while
  // a touched key belongs to the draft alone until Reset, so a live prop
  // change behind the dialog (an uploaded theme joining the library) never
  // clobbers what is staged.
  const isDialogViewport = useSidebarViewport();
  const sheetRef = useRef(null);
  const subDialogOpen = Boolean(editingAgentTarget || webMcpConfigOpen);
  const pendingTriggerFocusRef = useRef(null);
  // Tear down the Options sheet trap while a sub-dialog replaces it so narrow
  // viewports never hold two live traps or capture a detached container node.
  useFocusTrap(sheetRef, !isDialogViewport && !subDialogOpen);
  useEffect(() => {
    if (subDialogOpen || !pendingTriggerFocusRef.current) return;
    const key = pendingTriggerFocusRef.current;
    pendingTriggerFocusRef.current = null;
    const target = Array.from(document.querySelectorAll("[data-subdialog-trigger]")).find(
      (el) => el.dataset.subdialogTrigger === key
    );
    target?.focus();
  }, [subDialogOpen, isDialogViewport]);
  const sheetTitleId = useId();
  const dirtyKeys = useRef(new Set());
  const [openValues, setOpenValues] = useState(() => ({
    provider,
    providerOptions: { ...providerOptions },
    currentTheme,
    localeChoice,
    reduceMotion,
    effects,
    remoteFavicons,
    webMcpEnabled,
    defaultAgentId,
  }));
  const [draft, setDraft] = useState(() => ({
    provider,
    providerOptions: { ...providerOptions },
    currentTheme,
    localeChoice,
    reduceMotion,
    effects,
    remoteFavicons,
    webMcpEnabled,
    defaultAgentId,
  }));
  const patchDraft = (patch) => {
    for (const key of Object.keys(patch)) dirtyKeys.current.add(key);
    setDraft((prev) => ({ ...prev, ...patch }));
  };
  const patchDraftOptions = (patch) => {
    dirtyKeys.current.add("providerOptions");
    setDraft((prev) => ({ ...prev, providerOptions: { ...prev.providerOptions, ...patch } }));
  };
  // #293: choosing a provider stages the switch wholesale — the staged
  // options become the newly chosen provider's stored ones, so the fields
  // read what that provider already holds and Done commits the patch under
  // it, not under the provider the dialog opened with. Both keys go dirty:
  // the staged bag belongs to the chosen provider now, not to whatever the
  // dialog found.
  const changeDraftProvider = (nextProvider) => {
    dirtyKeys.current.add("provider");
    dirtyKeys.current.add("providerOptions");
    setDraft((prev) => ({
      ...prev,
      provider: nextProvider,
      providerOptions: { ...(allProviderOptions?.[nextProvider] || {}) },
    }));
  };
  const resetDraft = () => {
    dirtyKeys.current.clear();
    setDraft({ ...openValues, providerOptions: { ...openValues.providerOptions } });
  };
  // The untouched-key tracking, both snapshots at once. Runs only when a
  // source value changes; fold-in returns the same object when nothing
  // moves, so it settles.
  useEffect(() => {
    const source = {
      provider,
      providerOptions,
      currentTheme,
      localeChoice,
      reduceMotion,
      effects,
      remoteFavicons,
      webMcpEnabled,
      defaultAgentId,
    };
    setOpenValues((prev) => syncUntouched(prev, dirtyKeys.current, source));
    setDraft((prev) => syncUntouched(prev, dirtyKeys.current, source));
  }, [
    provider,
    providerOptions,
    currentTheme,
    localeChoice,
    reduceMotion,
    effects,
    remoteFavicons,
    webMcpEnabled,
    defaultAgentId,
  ]);
  const enabledAgentProfiles = agentProfiles.filter((profile) => profile?.enabled !== false);
  const normalizedDefaultAgentId = enabledAgentProfiles.some((p) => p.id === draft.defaultAgentId)
    ? draft.defaultAgentId
    : (enabledAgentProfiles[0]?.id ?? DEFAULT_AGENT_ID);
  const commitDraft = () => {
    if (!web) {
      // The patch belongs to the provider this commit is activating (#293).
      onChange?.(draft.provider);
      onChangeOptions?.(draft.providerOptions, draft.provider);
      onWebMcpEnabledChange?.(draft.webMcpEnabled);
      if (agentConfigLoaded && dirtyKeys.current.has("defaultAgentId")) {
        onDefaultAgentIdChange?.(normalizedDefaultAgentId);
      }
    }
    onThemeChange?.(draft.currentTheme);
    setLocale(draft.localeChoice);
    onReduceMotionChange?.(draft.reduceMotion);
    onEffectsChange?.(draft.effects);
    onRemoteFaviconsChange?.(draft.remoteFavicons);
    onClose?.();
  };

  const debouncedApiKey = useDebounce(draft.providerOptions.apiKey || "", 600);
  const debouncedBaseUrl = useDebounce(draft.providerOptions.baseUrl || "", 600);
  // A locked session reads no key value, so the clear affordance follows the
  // same visibility as the field's contents.
  const hasApiKey = Boolean(draft.providerOptions.apiKey);
  // #349: the pill tells the truth with the asks' own readiness rule, over
  // the draft's staged options. Locked is its own reading, not evidence —
  // the search gate's pass-through exists to reach the unlock prompt, and
  // a locked session may hold no key, or one for another provider — so it
  // reads "Provider locked" until the unlock says otherwise. An unset
  // provider reads "No active provider" instead of a green lie.
  // #352: and the truth is more than a toggled name. The asks' rule is only
  // the floor — a hosted provider needs its key, every provider needs a
  // chosen model and a well-formed endpoint, and the modal's own discovery
  // probe (the same listModels call that fills the picker) must have
  // concluded for exactly the staged options. An unreachable server, a
  // refused key, a half-finished configuration — none of it reads as active.
  // The rule reads the options a request would actually go out with —
  // resolveProviderOptions' merge, build-time defaults included — so a
  // build-configured deployment is not shown as inactive while its asks run.
  const effective = resolveProviderOptions(draft.providerOptions);
  const keyed = isProviderReady(draft.provider, effective);
  const hasModel = Boolean(String(effective.model || "").trim());
  const configComplete =
    Boolean(draft.provider) && keyed && hasModel && isValidBaseUrl(effective.baseUrl);
  const probeConcluded = probeKey === probeConfigKey(draft.provider, effective);
  const providerActive = configComplete && probeConcluded && probeState === "ok";
  const providerUnavailable = configComplete && probeConcluded && probeState === "failed";
  const providerChecking = configComplete && !providerActive && !providerUnavailable;
  // #366: the picker's two hint readings ride the same probe identity the
  // pill's do — "the endpoint returned no models" is earned only by an ask
  // that concluded for exactly the staged options and came back empty. Before
  // any ask (a hosted provider without a key, or a key since cleared) and
  // while one is in flight, the hint is the idle instruction instead.
  const modelsAsked = probeConcluded && probeState === "ok";
  const activeLabel = encryption.locked
    ? t("options.lockedProvider")
    : providerActive
      ? t("options.activeProviderModel", {
          provider: draft.provider || t("common.none"),
          model: effective.model,
        })
      : providerUnavailable
        ? t("options.unavailableProvider")
        : providerChecking
          ? t("options.checkingProvider")
          : t("options.noActiveProvider");
  // The dot carries the same reading as the label: grey until a concluded
  // probe says otherwise, red when the probe was refused — locked is grey
  // too, since its label is the reading.
  const pillDotColor = encryption.locked
    ? "var(--ui-on-surface-variant)"
    : providerActive
      ? "var(--ui-success)"
      : providerUnavailable
        ? "var(--ui-error)"
        : "var(--ui-on-surface-variant)";

  const fetchModels = async (forceRefresh = false) => {
    // Retire any probe still in flight: only the latest staging's answer may
    // land, so a slow response for earlier options can't outlive its config.
    // The retired probe's finally can no longer clear the loading state, so
    // every early path out clears it here (review: the model control must
    // never stay stuck on Loading).
    const seq = ++probeSeq.current;
    setIsLoadingModels(false);
    // The probe asks with the options a request would actually go out with —
    // build-time defaults included — so what is verified is what the asks
    // would use.
    const effective = resolveProviderOptions(draft.providerOptions);
    const cacheKey = probeConfigKey(draft.provider, effective);
    // A hosted provider without a key has no request worth sending — the
    // endpoint refuses it (Gemini answers 403) — so opening Options must not
    // read as an error. Discovery waits for the key; the local servers stay
    // always ready because their listing needs none.
    if (!isProviderReady(draft.provider, effective)) {
      setModels([]);
      setModelsError("");
      setProbeState("idle");
      return;
    }

    // ARCH-04: Check shared cache before making a network request
    if (!forceRefresh) {
      const cached = getCachedModels(draft.provider, effective);
      if (cached) {
        setModels(cached);
        setProbeKey(cacheKey);
        setProbeState("ok");
        return;
      }
    }

    setIsLoadingModels(true);
    setModelsError("");
    setProbeKey(cacheKey);
    setProbeState("checking");
    try {
      const opts = {
        apiKey: effective.apiKey || "",
        model: effective.model || "",
        baseUrl: effective.baseUrl || undefined,
      };
      const llm = createLLM(draft.provider, opts);
      const list = (await llm.listModels?.()) || [];
      const models = Array.isArray(list) ? list : [];
      setCachedModels(draft.provider, effective, models);
      if (seq === probeSeq.current) {
        setModels(models);
        setProbeState("ok");
      }
    } catch (e) {
      if (seq === probeSeq.current) {
        setModels([]);
        setModelsError(e?.message || t("options.failedToLoadModels"));
        setProbeState("failed");
      }
    } finally {
      if (seq === probeSeq.current) {
        setIsLoadingModels(false);
      }
    }
  };

  useEffect(() => {
    if (web) return;
    if (!isValidBaseUrl(debouncedBaseUrl)) {
      setBaseUrlError(t("options.invalidBaseUrl"));
      return;
    }
    setBaseUrlError("");
    fetchModels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [web, draft.provider, debouncedApiKey, debouncedBaseUrl]);

  const providerEntries = [
    { value: LLM_PROVIDERS.GEMINI, label: t("options.providerGemini") },
    { value: LLM_PROVIDERS.OPENAI, label: t("options.providerOpenai") },
    { value: LLM_PROVIDERS.GROK, label: t("options.providerGrok") },
    { value: LLM_PROVIDERS.OLLAMA, label: t("options.providerOllama") },
    { value: LLM_PROVIDERS.LMSTUDIO, label: t("options.providerLmstudio") },
  ];

  // Models that do not accept a temperature parameter (OpenAI o1/o3 reasoning series)
  const modelSupportsTemperature = (providerKey, modelName) => {
    if (providerKey === LLM_PROVIDERS.OPENAI && modelName) {
      return !/^o[13]/i.test(modelName);
    }
    return true;
  };

  const hosted =
    draft.provider === LLM_PROVIDERS.GEMINI ||
    draft.provider === LLM_PROVIDERS.OPENAI ||
    draft.provider === LLM_PROVIDERS.GROK;
  const local =
    draft.provider === LLM_PROVIDERS.OLLAMA || draft.provider === LLM_PROVIDERS.LMSTUDIO;
  const modelChange = (e) => patchDraftOptions({ model: e.target.value });
  // Clearing the stored key is an action, not a setting (#293): it wipes the
  // store now — the destructive path it has always been — and the staged
  // field with it, so Done cannot resurrect what Clear removed. The at-open
  // snapshot learns of the removal too: providerOptions is dirty by then,
  // so the source update cannot reach it, and a Reset that restored the
  // cleared key would re-persist it at Done.
  const clearApiKey = () => {
    onChangeOptions?.({ apiKey: "" }, draft.provider);
    patchDraftOptions({ apiKey: "" });
    setOpenValues((prev) =>
      prev.provider === draft.provider
        ? { ...prev, providerOptions: { ...prev.providerOptions, apiKey: "" } }
        : prev
    );
  };

  const providerSettings = !web && (
    <>
      {/* Read-only status: shows what provider + model will actually be
          used once Done commits, as the options-settings screen's
          active-provider pill — with the asks' own readiness rule (#349),
          so an unset provider cannot read as active, and a locked one
          reads locked rather than active. #352: the rule is enforced by the
          modal's own discovery probe — an endpoint that was never reached,
          or refused the probe, cannot read as active either; the outcome is
          an async status, so it announces politely like the base-URL one. */}
      <div>
        <span className="ui-pill" role="status">
          <span
            aria-hidden="true"
            style={{
              width: 8,
              height: 8,
              borderRadius: "var(--ui-radius-full)",
              background: pillDotColor,
            }}
          />
          {activeLabel}
        </span>
      </div>

      <section style={sectionGap} aria-labelledby="options-provider-heading">
        <div>
          <Typography
            variant="headline-sm"
            as="h3"
            id="options-provider-heading"
            style={headingStyle}
          >
            {t("options.providerHeading")}
          </Typography>
          <Typography variant="body-sm" style={sublineStyle}>
            {t("options.providerSubline")}
          </Typography>
        </div>

        {/* #293: the dialog's two-column row; the sheet runs the same fields
            full width (`.ui-sheet--options .ui-options-grid`). items-start
            keeps each field content-sized: the local providers' key hint makes
            this row's second cell taller, and the grid's default stretch would
            otherwise grow the provider select's track with it, inflating the
            select and the gap under its label. */}
        <div className="ui-options-grid grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
          <TokenSelect
            label={t("options.llmProviderLabel")}
            id="llm-provider"
            value={draft.provider}
            onChange={(e) => changeDraftProvider(e.target.value)}
            options={providerEntries}
          />
          {/* Provider-specific key field, beside the provider select as on
              the mockup's two-column row. */}
          {hosted && (
            <ApiKeyField
              label={t("options.apiKeyLabel")}
              id="api-key"
              placeholder={
                encryption.locked ? t("options.lockedPlaceholder") : t("options.enterApiKey")
              }
              value={draft.providerOptions.apiKey || ""}
              disabled={encryption.locked}
              onChange={(e) => patchDraftOptions({ apiKey: e.target.value })}
              hasApiKey={hasApiKey}
              onClear={clearApiKey}
            />
          )}
          {local && (
            <ApiKeyField
              label={t("options.apiKeyOptionalLabel")}
              id="local-api-key"
              placeholder={
                encryption.locked
                  ? t("options.lockedPlaceholder")
                  : t("options.onlyIfServerRequires")
              }
              value={draft.providerOptions.apiKey || ""}
              disabled={encryption.locked}
              onChange={(e) => patchDraftOptions({ apiKey: e.target.value })}
              hasApiKey={hasApiKey}
              onClear={clearApiKey}
              hint={t("options.localKeyHint")}
            />
          )}
        </div>

        {hosted && (
          <>
            <ModelField
              id="model"
              value={draft.providerOptions.model}
              onChange={modelChange}
              models={models}
              error={modelsError}
              loading={isLoadingModels}
              asked={modelsAsked}
              onRefresh={() => fetchModels(true)}
            />
            {(draft.provider === LLM_PROVIDERS.OPENAI || draft.provider === LLM_PROVIDERS.GROK) && (
              <div className="ui-field">
                <InputField
                  label={t("options.baseUrlOptionalLabel")}
                  id="base-url"
                  type="text"
                  dir="ltr"
                  mono
                  placeholder={
                    draft.provider === LLM_PROVIDERS.OPENAI
                      ? "https://api.openai.com/v1"
                      : "https://api.x.ai/v1"
                  }
                  value={draft.providerOptions.baseUrl || ""}
                  onChange={(e) => patchDraftOptions({ baseUrl: e.target.value })}
                  error={baseUrlError || undefined}
                />
                {baseUrlStatus(baseUrlError)}
              </div>
            )}
          </>
        )}
        {local && (
          <>
            <ModelField
              id="ollama-model"
              value={draft.providerOptions.model}
              onChange={modelChange}
              models={models}
              error={modelsError}
              loading={isLoadingModels}
              asked={modelsAsked}
              onRefresh={() => fetchModels(true)}
            />
            <div className="ui-field">
              <InputField
                label={t("options.baseUrlLabel")}
                id="ollama-url"
                type="text"
                dir="ltr"
                mono
                placeholder={
                  draft.provider === LLM_PROVIDERS.OLLAMA
                    ? "http://localhost:11434"
                    : "http://localhost:1234"
                }
                value={draft.providerOptions.baseUrl || ""}
                onChange={(e) => patchDraftOptions({ baseUrl: e.target.value })}
                error={baseUrlError || undefined}
              />
              {baseUrlStatus(baseUrlError)}
            </div>
          </>
        )}
        {/* Temperature */}
        {(() => {
          const supportsTemp = modelSupportsTemperature(
            draft.provider,
            draft.providerOptions.model
          );
          const isEnabled = supportsTemp && !!draft.providerOptions.enableTemperature;
          const tempValue =
            typeof draft.providerOptions.temperature === "number"
              ? draft.providerOptions.temperature
              : 1;
          return (
            <div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  id="enable-temperature"
                  checked={isEnabled}
                  disabled={!supportsTemp}
                  onChange={(e) => patchDraftOptions({ enableTemperature: e.target.checked })}
                  className="cursor-pointer disabled:cursor-not-allowed"
                  style={{ accentColor: "var(--ui-primary-container)" }}
                />
                <label
                  htmlFor="enable-temperature"
                  className="ui-type-label-md cursor-pointer"
                  style={{
                    color: supportsTemp ? "var(--ui-on-surface)" : "var(--ui-on-surface-variant)",
                  }}
                >
                  {t("options.setTemperature")}
                </label>
                {!supportsTemp && (
                  <Typography variant="body-sm" as="span" style={hintStyle}>
                    {t("options.temperatureUnsupported")}
                  </Typography>
                )}
                {isEnabled && (
                  <span className="ui-numeric ui-type-body-md ms-auto">{tempValue.toFixed(1)}</span>
                )}
              </div>
              <Typography variant="body-sm" style={{ margin: "8px 0 0", ...hintStyle }}>
                {t("options.temperatureHint")}
              </Typography>
              {isEnabled && (
                <div className="mt-2 flex items-center gap-3">
                  <Typography variant="body-sm" as="span" style={hintStyle}>
                    0
                  </Typography>
                  <input
                    type="range"
                    min="0"
                    max="2"
                    step="0.1"
                    value={tempValue}
                    onChange={(e) => patchDraftOptions({ temperature: parseFloat(e.target.value) })}
                    className="flex-1"
                    style={{ accentColor: "var(--ui-primary-container)" }}
                    aria-label={t("options.temperatureAria")}
                  />
                  <Typography variant="body-sm" as="span" style={hintStyle}>
                    2
                  </Typography>
                </div>
              )}
            </div>
          );
        })()}
      </section>
      {/* #29: encryption controls — shown for every provider so a locked key
          can always be unlocked, even on providers that need no key
          (ollama/lmstudio, whose optional proxy key is protected too). The
          operations run live: they are actions, not settings. */}
      <KeyEncryptionSection
        encryption={encryption}
        onEnableEncryption={onEnableEncryption}
        onDisableEncryption={onDisableEncryption}
        onUnlock={onUnlock}
      />
    </>
  );

  const extensionSettings = !web && (
    <>
      <AgentsSection
        profiles={agentProfiles}
        defaultAgentId={normalizedDefaultAgentId}
        disabled={!agentConfigLoaded}
        onDefaultAgentIdChange={(nextId) => patchDraft({ defaultAgentId: nextId })}
        onEditAgent={(profile) => {
          if (!agentConfigLoaded) return;
          pendingTriggerFocusRef.current = `edit-agent:${profile.id}`;
          setEditingAgentTarget({ isNew: false, profile });
        }}
        onNewAgent={() => {
          if (!agentConfigLoaded) return;
          pendingTriggerFocusRef.current = "new-agent";
          setEditingAgentTarget({ isNew: true, profile: null });
        }}
      />
      <ToolingSection
        webMcpEnabled={draft.webMcpEnabled}
        webMcpAvailable={webMcpAvailable}
        disabled={!agentConfigLoaded}
        registeredToolCount={webMcpRegisteredCount}
        onToggleEnabled={(checked) => patchDraft({ webMcpEnabled: checked })}
        onConfigure={() => {
          if (!agentConfigLoaded) return;
          pendingTriggerFocusRef.current = "configure-webmcp";
          setWebMcpConfigOpen(true);
        }}
      />
      {/* #360 / #409: the mockup's Storage & Firebase Sync section */}
      <StorageSection
        activeStore={activeStore}
        cloudSync={cloudSync}
        signIn={syncSignIn}
        onEnableSync={onEnableCloudSync}
        onDisableSync={onDisableCloudSync}
        onConfigure={onOpenStorageWizard}
      />
    </>
  );

  // The settings body: one reading for both chromes. Every control edits the
  // draft (#293), and the pill reads the draft too — Done is what makes it
  // true.
  const body = (
    <div style={{ display: "grid", gap: "var(--ui-space-gutter-lg)" }}>
      {providerSettings}
      {/* Theme settings */}
      <section style={sectionDivided} aria-labelledby="options-appearance-heading">
        <Typography
          variant="headline-sm"
          as="h3"
          id="options-appearance-heading"
          style={headingStyle}
        >
          {t("options.appearanceHeading")}
        </Typography>
        {/* #290: the mockups' built-in entries first — "System default"
            resolves through the OS scheme; the palettes carry the mobile
            mockup's "Scheme (Palette)" labels — then uploaded themes by
            their file names. */}
        <TokenSelect
          label={t("options.themeLabel")}
          id="theme-select"
          value={draft.currentTheme}
          onChange={(e) => patchDraft({ currentTheme: e.target.value })}
          options={[
            { value: SYSTEM_THEME, label: t("options.themeSystemDefault") },
            { value: "default", label: t("options.themeLightAlabaster") },
            { value: "dark", label: t("options.themeDarkSlate") },
            { value: "high-contrast", label: t("options.themeHighContrast") },
            ...Object.keys(themes)
              .filter((name) => !BUILTIN_THEME_KEYS.includes(name))
              .map((name) => ({ value: name, label: name })),
          ]}
          hint={t("options.themeHint")}
        />
        {/* #298: the interface language, the mockup's Appearance & i18n
            row. "System default" defers to the browser's own preference;
            the other entries are the locales the catalogue ships. The choice
            is part of the draft (#293) — Done applies it at the document
            root: copy, number formats and the dir the layout mirrors by. */}
        <TokenSelect
          label={t("options.languageLabel")}
          id="language-select"
          value={draft.localeChoice}
          onChange={(e) => patchDraft({ localeChoice: e.target.value })}
          options={[
            { value: SYSTEM_LOCALE, label: t("options.languageSystemDefault") },
            ...locales.map((locale) => ({ value: locale.code, label: locale.label })),
          ]}
          hint={t("options.languageHint")}
        />
        <div className="ui-field">
          <div className="flex items-center justify-between gap-2">
            <span className="ui-type-label-md">{t("options.themeUploadLabel")}</span>
            <IconButton label={t("options.themeExample")} onClick={() => setShowExample(true)}>
              <svg
                xmlns="http://www.w3.org/2000/svg"
                width="16"
                height="16"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="10" />
                <path d="M9.09 9a3 3 0 115.82 1c-.44.86-1.26 1.3-1.91 1.63-.51.26-.75.52-.75.87v.5" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
              </svg>
            </IconButton>
          </div>
          <div className="flex items-center gap-3">
            {/* The mockup's Choose File row: the visible button carries the
                picker action; the native input stays the event source so
                re-picking the same file keeps firing change (#25). The
                upload itself stays immediate (#293) — it joins the library,
                it sets nothing. */}
            <Button intent="secondary" onClick={() => fileInputRef.current?.click()}>
              {t("options.chooseFile")}
            </Button>
            {/* #290: the mockup's status span beside the picker — the
                picked file's name, announced as a status since the upload
                result also lands elsewhere. */}
            <span
              className="ui-type-body-sm"
              style={{ color: "var(--ui-on-surface-variant)" }}
              role="status"
            >
              {chosenFileName ?? t("options.noFileChosen")}
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,.yaml,.yml"
              onChange={(e) => {
                // #25: Clear the input so re-picking the same file after a
                // rejected theme fires another change event.
                const [file] = e.target.files;
                e.target.value = "";
                setChosenFileName(file ? file.name : null);
                if (file) onThemeUpload?.(file);
              }}
              style={{ display: "none" }}
            />
          </div>
          <Typography variant="body-sm" style={hintStyle}>
            {t("options.themeFileHint")}
          </Typography>
        </div>
        {/* #290: the mobile mockup's Reduce motion row. Checked forces the
            transition collapse the OS media query provides; unchecked, the
            OS setting alone decides. The attribute lands on the document
            element via useTheme, so the popup follows too. */}
        {/* #291: the row is the touch target under the coarse-pointer floor — the
            label wraps the checkbox, so the floor rides on the row. */}
        <label className="ui-settings-row flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(draft.reduceMotion)}
            onChange={(e) => patchDraft({ reduceMotion: e.target.checked })}
            className="mt-0.5"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <span className="flex flex-col gap-0.5">
            <span className="ui-type-label-md">{t("options.reduceMotionLabel")}</span>
            <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
              {t("options.reduceMotionHint")}
            </span>
          </span>
        </label>
        {/* Decorative 3D effects: pure presentation, on by default, off in
            one click. Nothing about the collection changes with them. */}
        {/* #291: the row is the touch target under the coarse-pointer floor — the
            label wraps the checkbox, so the floor rides on the row. */}
        <label className="ui-settings-row flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.effects}
            onChange={(e) => patchDraft({ effects: e.target.checked })}
            className="mt-0.5"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <span className="flex flex-col gap-0.5">
            <span className="ui-type-label-md">{t("options.effectsLabel")}</span>
            <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
              {t("options.effectsHint")}
            </span>
          </span>
        </label>
      </section>
      {/* #39: favicons are a privacy decision, so the choice is explicit and off by default. */}
      <section style={sectionDivided} aria-labelledby="options-privacy-heading">
        <Typography variant="headline-sm" as="h3" id="options-privacy-heading" style={headingStyle}>
          {t("options.privacyHeading")}
        </Typography>
        {/* #291: the row is the touch target under the coarse-pointer floor — the
            label wraps the checkbox, so the floor rides on the row. */}
        <label className="ui-settings-row flex items-start gap-3 cursor-pointer">
          <input
            type="checkbox"
            checked={draft.remoteFavicons}
            onChange={(e) => patchDraft({ remoteFavicons: e.target.checked })}
            className="mt-0.5"
            style={{ accentColor: "var(--ui-primary-container)" }}
          />
          <span className="flex flex-col gap-0.5">
            <span className="ui-type-label-md">{t("options.remoteFaviconsLabel")}</span>
            <span className="ui-type-body-sm" style={{ color: "var(--ui-on-surface-variant)" }}>
              {t("options.remoteFaviconsHint")}
            </span>
          </span>
        </label>
      </section>
      {extensionSettings}

      {/* #292: the mockup's About, Privacy & Licensing section — version
          and license beside the heading, a privacy subline aligned with
          the README's "Privacy and storage" section, and the two links as
          secondary anchors sharing the button recipe's classes (they open
          public https pages in a new tab, which is the extension-allowed
          way to leave the dialog). */}
      <section style={sectionDivided} aria-labelledby="options-legal-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Typography variant="headline-sm" as="h3" id="options-legal-heading" style={headingStyle}>
            {t("options.aboutHeading")}
          </Typography>
          <span className="ui-url" dir="ltr" style={{ color: "var(--ui-on-surface-variant)" }}>
            v{APP_VERSION} · {APP_LICENSE} License
          </span>
        </div>
        <Typography variant="body-sm" style={hintStyle}>
          {web ? t("options.webAboutPrivacyBody") : t("options.aboutBody")}
        </Typography>
        <div className="flex flex-wrap items-center gap-2.5">
          <a
            className="ui-button ui-button--secondary"
            href={PRIVACY_POLICY_URL}
            target="_blank"
            rel="noreferrer"
          >
            {t("options.privacyPolicy")}
          </a>
          <a
            className="ui-button ui-button--secondary"
            href={LICENSES_URL}
            target="_blank"
            rel="noreferrer"
          >
            {t("options.openSourceLicenses")}
          </a>
        </div>
      </section>
    </div>
  );

  // #293: the mockup's footer actions, shared by both chromes — Reset puts
  // the draft back the way the dialog found it, Done commits it and closes.
  const footerActions = (
    <>
      <Button
        type="button"
        intent="secondary"
        onClick={resetDraft}
        aria-label={t("options.resetAria")}
      >
        {t("options.reset")}
      </Button>
      <Button type="button" onClick={commitDraft}>
        {t("options.done")}
      </Button>
    </>
  );

  const exampleDialog = showExample ? (
    <Modal
      title={t("options.themeExampleTitle")}
      closeLabel={t("options.closeExample")}
      onClose={() => setShowExample(false)}
      footer={<Button onClick={() => setShowExample(false)}>{t("common.close")}</Button>}
    >
      <div style={{ display: "grid", gap: "var(--ui-space-gutter-md)" }}>
        <Typography variant="body-md" style={{ margin: 0 }}>
          {t("options.exampleIntro")}
        </Typography>
        <pre
          style={{
            margin: 0,
            padding: "var(--ui-space-gutter-md)",
            font: "var(--ui-type-mono-sm)",
            background: "var(--ui-surface-container)",
            border: "1px solid var(--ui-outline-variant)",
            borderRadius: "var(--ui-radius)",
            overflowX: "auto",
            color: "var(--ui-on-surface)",
          }}
        >
          {`{
  "bgPrimary": "#1f2937",
  "bgSecondary": "#111827",
  "textPrimary": "#f9fafb",
  "textSecondary": "#d1d5db",
  "border": "#374151",
  "accent": "#3b82f6",
  "accentHover": "#2563eb"
}`}
        </pre>
        <Typography variant="body-sm" style={hintStyle}>
          {t("options.exampleFormatHint")}
        </Typography>
      </div>
    </Modal>
  ) : null;

  if (editingAgentTarget) {
    return (
      <AgentEditorModal
        profile={editingAgentTarget.isNew ? null : editingAgentTarget.profile}
        existingIds={agentProfiles.map((item) => item.id)}
        allProviderOptions={allProviderOptions}
        defaultProvider={draft.provider}
        defaultProviderOptions={draft.providerOptions}
        onSave={onSaveAgentProfile}
        onDelete={onDeleteAgentProfile}
        onReset={onResetAgentProfile}
        onClose={() => setEditingAgentTarget(null)}
      />
    );
  }

  if (webMcpConfigOpen) {
    return (
      <WebMcpConfigModal
        webMcpToolsets={webMcpToolsets}
        webMcpDisabledTools={webMcpDisabledTools}
        webMcpWritePolicy={webMcpWritePolicy}
        onSave={onUpdateWebMcpConfig}
        onClose={() => setWebMcpConfigOpen(false)}
      />
    );
  }

  // #293: below `lg` the dialog is the mockup's full-page sheet — a back
  // bar, the same body with the fields run full width, and the sticky
  // Reset/Done footer. Still a dialog to the keyboard: role, aria-modal,
  // the shared focus trap and Escape behave as the Modal's do, and every
  // route out but the footer's Done discards the draft.
  if (!isDialogViewport) {
    return (
      <>
        <div
          ref={sheetRef}
          role="dialog"
          aria-modal="true"
          aria-labelledby={sheetTitleId}
          tabIndex={-1}
          className="ui-sheet ui-sheet--options"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            // Like the dialog's panel: never let the app's shortcuts hear it.
            event.stopPropagation();
            onClose?.();
          }}
        >
          <header className="ui-sheet-bar">
            <button
              type="button"
              className="ui-icon-button"
              aria-label={t("options.backAria")}
              onClick={onClose}
            >
              <BackIcon />
            </button>
            <div className="ui-sheet-heading">
              <h2 id={sheetTitleId}>{t("options.title")}</h2>
              <p className="ui-sheet-subtitle">{t("options.sheetSubtitle")}</p>
            </div>
          </header>
          <main className="ui-sheet-body">{body}</main>
          <footer className="ui-sheet-footer">{footerActions}</footer>
        </div>
        {exampleDialog}
      </>
    );
  }

  return (
    <>
      <Modal
        title={t("options.title")}
        closeLabel={t("options.closeLabel")}
        onClose={onClose}
        size="2xl"
        footer={
          <>
            <Typography
              variant="body-sm"
              style={{ marginInlineEnd: "auto", alignSelf: "center", ...hintStyle }}
            >
              {t("options.changesSave")}
            </Typography>
            {footerActions}
          </>
        }
      >
        {body}
      </Modal>
      {exampleDialog}
    </>
  );
};

export default OptionsModal;
