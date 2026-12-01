// The agent status, reply, collapsible step trace, and active filter plan
// banner (#255, #399). Renders untrusted model text strictly as plain text with
// `dir="auto"` (never HTML injection) and keeps clearing the agent filter
// independent from manual filters.

import { useId, useState } from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import {
  classifyStepOutcome,
  formatRunningStatus,
  hasVisibleRunContent,
  resolveToolLabel,
} from "../utils/agentSteps.js";
import { CloseIcon } from "./icons.jsx";

function RunningHeader({ agentName, run, onCancel, t }) {
  return (
    <div className="ui-agent-plan-header">
      <span dir="auto" className="ui-agent-plan-status-text">
        {formatRunningStatus(agentName, run, t)}
      </span>
      {typeof onCancel === "function" && (
        <Button type="button" intent="secondary" onClick={onCancel}>
          {t("common.stop")}
        </Button>
      )}
    </div>
  );
}

function RunStatusNote({ aborted, partial, t }) {
  if (aborted) return <span className="ui-agent-plan-note">{t("agentPlan.aborted")}</span>;
  if (partial) return <span className="ui-agent-plan-note">{t("agentPlan.partialNotice")}</span>;
  return null;
}

function RunSummary({ agentName, run, onDismissRun, t }) {
  const reply = typeof run.text === "string" ? run.text.trim() : "";
  const rawErr = run.error ? run.error.message : "";
  const errorMessage = typeof rawErr === "string" ? rawErr.trim() : "";
  const showHeader = Boolean(agentName || run.aborted || run.partial || onDismissRun);

  return (
    <div className="ui-agent-plan-summary">
      {showHeader && (
        <div className="ui-agent-plan-header">
          <div className="ui-agent-plan-meta">
            {agentName && <span className="ui-agent-plan-badge">{agentName}</span>}
            <RunStatusNote aborted={run.aborted} partial={run.partial} t={t} />
          </div>
          {typeof onDismissRun === "function" && (
            <button
              type="button"
              onClick={onDismissRun}
              aria-label={t("agentPlan.dismissRun")}
              className="ui-agent-plan-dismiss"
            >
              <CloseIcon size={16} />
            </button>
          )}
        </div>
      )}
      {reply && (
        <p dir="auto" className="ui-agent-plan-reply">
          {reply}
        </p>
      )}
      {errorMessage && (
        <p dir="auto" className="ui-agent-plan-error-text">
          {errorMessage}
        </p>
      )}
    </div>
  );
}

function StepTrace({ steps, t }) {
  const [open, setOpen] = useState(false);
  const traceId = useId();
  if (!Array.isArray(steps) || steps.length === 0) return null;

  return (
    <div className="ui-agent-plan-trace-wrap">
      <button
        type="button"
        className="ui-agent-plan-trace-toggle"
        aria-expanded={open}
        aria-controls={traceId}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{t("agentPlan.stepsSummary", { count: steps.length })}</span>
        <span>{open ? t("agentPlan.hideSteps") : t("agentPlan.showSteps")}</span>
      </button>
      {open && (
        <ol id={traceId} className="ui-agent-plan-trace">
          {steps.map((step, index) => {
            const outcome = classifyStepOutcome(step);
            return (
              <li key={step?.stepIndex ?? index} className="ui-agent-plan-step">
                <span dir="auto" className="ui-agent-plan-step-name">
                  {resolveToolLabel(step?.toolName, t)}
                </span>
                <span className={`ui-agent-step-badge ui-agent-step-badge--${outcome}`}>
                  {t(`agentPlan.outcomes.${outcome}`)}
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

function FilterProjection({ planList, onClearFilter, t }) {
  if (planList.length === 0) return null;

  return (
    <div className="ui-agent-plan-filter">
      <div className="ui-agent-plan-filter-body">
        {planList.length === 1 ? (
          <p>{t.rich("agentPlan.action", { action: planList[0].action })}</p>
        ) : (
          <>
            <p className="ui-agent-plan-title">{t("agentPlan.plan")}</p>
            <ol>
              {planList.map((step, index) => (
                <li key={index}>
                  <strong>{step.action}</strong>
                  {step.parameters && Object.keys(step.parameters).length > 0 && (
                    <span>
                      (
                      {Object.entries(step.parameters)
                        .map(([key, value]) => `${key}: "${value}"`)
                        .join(", ")}
                      )
                    </span>
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      {typeof onClearFilter === "function" && (
        <Button type="button" intent="outlined" onClick={onClearFilter}>
          {t("agentPlan.clearFilter")}
        </Button>
      )}
    </div>
  );
}

function normalizePlanSteps(steps) {
  if (Array.isArray(steps)) return steps;
  return steps ? [steps] : [];
}

function AgentPlanStatus({ running, showRunSummary, agentName, run, onCancel, onDismissRun, t }) {
  if (running) {
    return <RunningHeader agentName={agentName} run={run} onCancel={onCancel} t={t} />;
  }
  if (showRunSummary) {
    return <RunSummary agentName={agentName} run={run} onDismissRun={onDismissRun} t={t} />;
  }
  return null;
}

export default function AgentPlan({
  steps,
  error = false,
  running = false,
  agentName = "",
  run = null,
  onCancel,
  onDismissRun,
  onClearFilter,
}) {
  const t = useMessages();
  const planList = normalizePlanSteps(steps);
  const runSteps = run && Array.isArray(run.steps) ? run.steps : [];
  const showRunSummary = !running && hasVisibleRunContent(run);

  if (!running && !showRunSummary && planList.length === 0) return null;

  const isError = Boolean(error || (run && run.error));

  return (
    <div
      role="status"
      aria-live={running ? "polite" : undefined}
      className={`ui-agent-plan ${isError ? "ui-agent-plan--error" : ""}`}
    >
      <AgentPlanStatus
        running={running}
        showRunSummary={showRunSummary}
        agentName={agentName}
        run={run}
        onCancel={onCancel}
        onDismissRun={onDismissRun}
        t={t}
      />
      <StepTrace steps={runSteps} t={t} />
      <FilterProjection planList={planList} onClearFilter={onClearFilter} t={t} />
    </div>
  );
}
