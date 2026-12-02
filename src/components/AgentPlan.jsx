// The agent status, reply, collapsible step trace, and active filter plan
// banner (#255, #399, #435). Renders untrusted model text strictly as plain text
// with `dir="auto"` (never HTML injection) and keeps clearing the agent filter
// independent from manual filters.

import { useId, useState } from "react";
import { Button } from "../design-system/index.js";
import { useMessages } from "../i18n/index.js";
import {
  classifyStepOutcome,
  formatRunningStatus,
  formatStepDetail,
  formatTokenSummary,
  hasVisibleRunContent,
  resolveToolLabel,
} from "../utils/agentSteps.js";
import { CloseIcon } from "./icons.jsx";

function TokenUsageBadge({ usage, sessionUsage, t }) {
  const summary = formatTokenSummary(usage, sessionUsage, t);
  if (!summary) return null;
  return (
    <span className="ui-agent-plan-tokens ui-numeric" title={summary.tooltip}>
      {summary.label}
      {summary.sessionLabel ? ` · ${summary.sessionLabel}` : ""}
    </span>
  );
}

function RunningHeader({ agentName, run, sessionUsage, onCancel, t }) {
  const progressText = typeof run?.progressText === "string" ? run.progressText.trim() : "";
  return (
    <div className="ui-agent-plan-summary">
      <div className="ui-agent-plan-header">
        <div className="ui-agent-plan-meta">
          <span dir="auto" className="ui-agent-plan-status-text">
            {formatRunningStatus(agentName, run, t)}
          </span>
          <TokenUsageBadge usage={run?.usage} sessionUsage={sessionUsage} t={t} />
        </div>
        {typeof onCancel === "function" && (
          <Button type="button" intent="secondary" onClick={onCancel}>
            {t("common.stop")}
          </Button>
        )}
      </div>
      {progressText && (
        <p dir="auto" className="ui-agent-plan-progress-prose">
          {progressText}
        </p>
      )}
    </div>
  );
}

function RunStatusNote({ aborted, partial, stepLimitReached, t }) {
  if (aborted) return <span className="ui-agent-plan-note">{t("agentPlan.aborted")}</span>;
  if (partial) return <span className="ui-agent-plan-note">{t("agentPlan.partialNotice")}</span>;
  if (stepLimitReached) {
    return <span className="ui-agent-plan-note">{t("agentPlan.stepLimitReached")}</span>;
  }
  return null;
}

function resolveDisplayReply(run, errorMessage) {
  const reply = typeof run?.text === "string" ? run.text.trim() : "";
  if (reply) return reply;
  if (!errorMessage && Array.isArray(run?.progressNotes) && run.progressNotes.length > 0) {
    return run.progressNotes[run.progressNotes.length - 1];
  }
  return "";
}

function RunSummary({ agentName, run, sessionUsage, onDismissRun, t }) {
  const rawErr = run.error ? run.error.message : "";
  const errorMessage = typeof rawErr === "string" ? rawErr.trim() : "";
  const reply = resolveDisplayReply(run, errorMessage);
  const showHeader = Boolean(
    agentName || run.aborted || run.partial || run.stepLimitReached || run.usage || onDismissRun
  );

  return (
    <div className="ui-agent-plan-summary">
      {showHeader && (
        <div className="ui-agent-plan-header">
          <div className="ui-agent-plan-meta">
            {agentName && <span className="ui-agent-plan-badge">{agentName}</span>}
            <RunStatusNote
              aborted={run.aborted}
              partial={run.partial}
              stepLimitReached={run.stepLimitReached}
              t={t}
            />
            <TokenUsageBadge usage={run?.usage} sessionUsage={sessionUsage} t={t} />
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
            const detail = formatStepDetail(step, t);
            return (
              <li key={step?.stepIndex ?? index} className="ui-agent-plan-step">
                <div className="ui-agent-plan-step-main">
                  <span dir="auto" className="ui-agent-plan-step-name">
                    {resolveToolLabel(step?.toolName, t)}
                  </span>
                  {detail && (
                    <span dir="auto" className="ui-agent-plan-step-detail">
                      {detail}
                    </span>
                  )}
                </div>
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

function formatPlanParamSummary(step, t) {
  const params = step?.parameters;
  if (!params || Object.keys(params).length === 0) return "";
  if (step.action === "matchIds") {
    if (typeof params.label === "string" && params.label.trim()) return `"${params.label.trim()}"`;
    const count = Array.isArray(params.ids) ? params.ids.length : 0;
    return t("agentPlan.curatedBookmarks", { count });
  }
  return `(${Object.entries(params)
    .map(([key, value]) => {
      const formatted = Array.isArray(value)
        ? value.join(", ")
        : value && typeof value === "object"
          ? JSON.stringify(value)
          : value;
      return `${key}: "${formatted}"`;
    })
    .join(", ")})`;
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
              {planList.map((step, index) => {
                const summary = formatPlanParamSummary(step, t);
                return (
                  <li key={index}>
                    <strong>{step.action}</strong>
                    {summary && <span>{summary}</span>}
                  </li>
                );
              })}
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

function AgentPlanStatus({
  running,
  showRunSummary,
  agentName,
  run,
  sessionUsage,
  onCancel,
  onDismissRun,
  t,
}) {
  if (running) {
    return (
      <RunningHeader
        agentName={agentName}
        run={run}
        sessionUsage={sessionUsage}
        onCancel={onCancel}
        t={t}
      />
    );
  }
  if (showRunSummary) {
    return (
      <RunSummary
        agentName={agentName}
        run={run}
        sessionUsage={sessionUsage}
        onDismissRun={onDismissRun}
        t={t}
      />
    );
  }
  return null;
}

export default function AgentPlan({
  steps,
  error = false,
  running = false,
  agentName = "",
  run = null,
  sessionUsage = null,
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
        sessionUsage={sessionUsage}
        onCancel={onCancel}
        onDismissRun={onDismissRun}
        t={t}
      />
      <StepTrace steps={runSteps} t={t} />
      <FilterProjection planList={planList} onClearFilter={onClearFilter} t={t} />
    </div>
  );
}
