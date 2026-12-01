// #340/#399: the agent ask as a Spotlight-style overlay, landing #339's
// decision — the merged field is gone from the strip in every provider state,
// and the ask returns here: a bottom-centered command bar summoned with
// Cmd/Ctrl+K. Includes an inline agent profile selector when enabled profiles
// are provided and an inline gate alert if the selected agent's provider is
// unconfigured, while preserving the focus trap, Escape-on-the-panel, deferred
// 150ms exit (cut under prefers-reduced-motion / data-ui-motion="reduce"), and
// focus restoration invariants.

import React, { useEffect, useRef, useState } from "react";
import { useFocusTrap } from "../hooks/useFocusTrap.js";
import { useMessages } from "../i18n/index.js";
import { Button } from "../design-system/index.js";
import { CloseIcon, ErrorIcon, SparkIcon } from "./icons.jsx";

const EXIT_MS = 150; // mirrors --ui-duration-exit; keep in step with tokens.css

function prefersReducedMotion() {
  return Boolean(
    window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches ||
    document.documentElement?.getAttribute("data-ui-motion") === "reduce"
  );
}

// The deferred exit is the Modal's, kept one decision: reduced motion closes
// immediately, everything else waits out the exit animation.
function useExitClose({ closing, setClosing, onClose }) {
  const timerRef = useRef(null);

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  return React.useCallback(() => {
    if (closing || !onClose) return;
    if (prefersReducedMotion()) {
      onClose();
      return;
    }
    setClosing(true);
    timerRef.current = window.setTimeout(onClose, EXIT_MS);
  }, [closing, onClose, setClosing]);
}

// Keep `<input>` as the first focusable DOM node inside the trapped panel so
// `useFocusTrap` always lands focus directly on the query input when summoned.
function SpotlightOverlay({
  onClose,
  onSubmit,
  agents = [],
  selectedAgentId,
  onSelectAgent,
  providerReady = true,
}) {
  const t = useMessages();
  const [query, setQuery] = useState("");
  const [closing, setClosing] = useState(false);
  const panelRef = useRef(null);
  useFocusTrap(panelRef);
  const requestClose = useExitClose({ closing, setClosing, onClose });

  const enabledAgents = Array.isArray(agents)
    ? agents.filter((agent) => agent && agent.enabled !== false)
    : [];
  const showSelector = enabledAgents.length > 0 && typeof onSelectAgent === "function";
  const effectiveAgent =
    enabledAgents.find((agent) => agent.id === selectedAgentId) ?? enabledAgents[0] ?? null;

  const handleSubmit = (event) => {
    event.preventDefault();
    const trimmed = query.trim();
    if (!trimmed || !providerReady) return;
    setQuery("");
    onSubmit(trimmed);
  };

  return (
    <div
      className="ui-spotlight-scrim"
      data-closing={closing || undefined}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) requestClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={t("agentBar.label")}
        className="ui-spotlight-dialog"
      >
        <form
          role="search"
          aria-label={t("agentBar.label")}
          className="ui-spotlight-panel"
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            requestClose();
          }}
          onSubmit={handleSubmit}
        >
          <span className="ui-spotlight-chip" aria-hidden="true">
            <SparkIcon size={18} />
          </span>
          <label htmlFor="agent-spotlight-input" className="sr-only">
            {t("agentBar.askLabel")}
          </label>
          <input
            id="agent-spotlight-input"
            type="text"
            dir="auto"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("agentBar.placeholder")}
            className="ui-spotlight-input"
            autoComplete="off"
          />
          {showSelector && effectiveAgent && (
            <>
              <label htmlFor="agent-spotlight-select" className="sr-only">
                {t("agentBar.agentLabel")}
              </label>
              <select
                id="agent-spotlight-select"
                className="ui-input ui-spotlight-select"
                value={effectiveAgent.id}
                onChange={(event) => onSelectAgent(event.target.value)}
              >
                {enabledAgents.map((agent) => (
                  <option key={agent.id} value={agent.id}>
                    {agent.name}
                  </option>
                ))}
              </select>
            </>
          )}
          <kbd dir="ltr" className="ui-kbd ui-spotlight-kbd">
            {t("agentBar.kbd")}
          </kbd>
          <Button type="submit" intent="tertiary" disabled={!query.trim() || !providerReady}>
            {t("agentBar.ask")}
          </Button>
        </form>
        {!providerReady && (
          <div className="ui-spotlight-inline-gate" role="alert">
            {effectiveAgent
              ? t("agentBar.agentProviderMissing", { agent: effectiveAgent.name })
              : t("agentBar.gate")}
          </div>
        )}
      </div>
    </div>
  );
}

// The gate toast: role="alert" is assertive by definition and spelled out
// beside it, the mockup's error reading. It answers the shortcut instead of
// the field, so it lives until the user dismisses it or configures a provider.
function ProviderGateToast({ onDismiss }) {
  const t = useMessages();
  return (
    <div className="ui-spotlight-toast-dock">
      <div className="ui-spotlight-toast" role="alert" aria-live="assertive">
        <span className="ui-spotlight-toast-icon" aria-hidden="true">
          <ErrorIcon />
        </span>
        <span className="ui-spotlight-toast-text">{t("agentBar.gate")}</span>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t("agentBar.dismissNotice")}
          className="ui-spotlight-toast-dismiss"
        >
          <CloseIcon size={16} />
        </button>
      </div>
    </div>
  );
}

/**
 * The agent bar and its gate, mounted at the shell's root beside the dialogs —
 * no ancestor's transform may re-anchor the fixed overlay, the way the
 * selection bar stays clear of the sliding header.
 */
const AgentSpotlightBar = ({
  open,
  noticeOpen,
  onClose,
  onDismissNotice,
  onSubmit,
  agents = [],
  selectedAgentId,
  onSelectAgent,
  providerReady = true,
}) => {
  if (!open && !noticeOpen) return null;
  return (
    <>
      {noticeOpen && <ProviderGateToast onDismiss={onDismissNotice} />}
      {open && (
        <SpotlightOverlay
          onClose={onClose}
          onSubmit={onSubmit}
          agents={agents}
          selectedAgentId={selectedAgentId}
          onSelectAgent={onSelectAgent}
          providerReady={providerReady}
        />
      )}
    </>
  );
};

export default AgentSpotlightBar;
