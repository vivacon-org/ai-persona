import { I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import { translatePhase } from "../utils/translate-phase";
import { StepState } from "../enums/step-state";
import { buildSteps, type StepView } from "../utils/activity-steps";
import type { State } from "@/shared/types";
import { WatermarkItemStatus } from "../types";
import { useEffect, useId, useMemo, useState } from "react";
import type { WatermarkItemView, WatermarkScriptDecision } from "../types";
import type { CustomWatermarkScript } from "../utils/custom-scripts";

const ITEM_STATUS_BADGE: Record<WatermarkItemView["status"], { label: I18N_KEYS.TranslationKey; cls: string }> = {
  [WatermarkItemStatus.READY]: { label: I18N_KEYS.READY, cls: "draft" },
  [WatermarkItemStatus.QUEUED]: { label: I18N_KEYS.QUEUED, cls: "draft" },
  [WatermarkItemStatus.RUNNING]: { label: I18N_KEYS.IN_PROGRESS, cls: "scheduled" },
  [WatermarkItemStatus.COMPLETED]: { label: I18N_KEYS.DONE, cls: "published" },
  [WatermarkItemStatus.FAILED]: { label: I18N_KEYS.FAILED, cls: "failed" },
  [WatermarkItemStatus.CANCELLED]: { label: I18N_KEYS.STOPPED, cls: "draft" },
};

const STEP_BADGE: Record<StepState, { label: I18N_KEYS.TranslationKey; cls: string }> = {
  [StepState.DONE]: { label: I18N_KEYS.DONE_UPPERCASE, cls: "published" },
  [StepState.IN_PROGRESS]: { label: I18N_KEYS.IN_PROGRESS_UPPERCASE, cls: "scheduled" },
  [StepState.NOT_STARTED]: { label: I18N_KEYS.NOT_STARTED, cls: "light" },
  [StepState.SKIPPED]: { label: I18N_KEYS.SKIPPED_UPPERCASE, cls: "draft" },
  [StepState.FAILED]: { label: I18N_KEYS.FAILED_UPPERCASE, cls: "failed" },
  [StepState.STOPPED]: { label: I18N_KEYS.STOPPED_UPPERCASE, cls: "draft" },
};

function tabDotClass(status: WatermarkItemView["status"]): string {
  if (status === WatermarkItemStatus.COMPLETED) return "on";
  if (status === WatermarkItemStatus.FAILED) return "off";
  if (status === WatermarkItemStatus.RUNNING) return "run";
  return "";
}

type Props = {
  endpoint: string;
  customScript?: CustomWatermarkScript;
  items: WatermarkItemView[];
  activeItem: WatermarkItemView | null;
  allLogs: string[];
  onSelectItem: (id: string) => void;
  onPreview: (item: WatermarkItemView) => void;
  onScriptDecision?: (itemId: string, decision: WatermarkScriptDecision) => Promise<void>;
  decidingItemId?: string | null;
  onUpdateVersion?: (itemId: string) => Promise<void>;
  updatingVersionItemId?: string | null;
  notify: (msg: string, kind?: "ok" | "error") => void;
};

/** Right column: per-item tabs, step-by-step collapsible Live activity log, and Clean output card for the selected item. */
export function ActivityPanel({
  endpoint,
  customScript,
  items,
  activeItem,
  allLogs,
  onSelectItem,
  onPreview,
  onScriptDecision,
  decidingItemId,
  onUpdateVersion,
  updatingVersionItemId,
  notify,
}: Props) {
  const titleId: string = useId();
  const [now, setNow]: State<number> = useState(Date.now());
  const isRunning: boolean = activeItem?.status === WatermarkItemStatus.RUNNING;
  const isPausedForScript: boolean = Boolean(isRunning && activeItem?.pendingScriptMatch);

  useEffect(() => {
    if (!isRunning) return;
    const timer: number = window.setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const steps: StepView[] = useMemo(
    () => buildSteps(activeItem, allLogs, customScript),
    [activeItem, allLogs, customScript, locale()],
  );
  const doneCount: number = steps.filter((step) => step.state === StepState.DONE).length;
  const skippedCount: number = steps.filter((step) => step.state === StepState.SKIPPED).length;
  const activeBadge: { label: I18N_KEYS.TranslationKey; cls: string } | undefined = activeItem
    ? ITEM_STATUS_BADGE[activeItem.status]
    : undefined;
  const badge: { label: string; cls: string } = isPausedForScript
    ? { label: tr(I18N_KEYS.PAUSED), cls: "published" }
    : activeItem
      ? {
          label: activeBadge ? tr(activeBadge.label) : translateExternalText(activeItem.status),
          cls: activeBadge?.cls ?? "draft",
        }
      : { label: tr(I18N_KEYS.READY), cls: "draft" };
  const elapsedSec: number = activeItem?.started
    ? Math.max(0, Math.floor(((activeItem.finished ?? now) - activeItem.started) / 1000))
    : 0;
  const elapsedStr: string = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const progressPct: number =
    activeItem?.status === WatermarkItemStatus.COMPLETED
      ? 100
      : activeItem?.progress !== null && activeItem?.progress !== undefined
        ? activeItem.progress
        : activeItem &&
            activeItem.status !== WatermarkItemStatus.READY &&
            activeItem.status !== WatermarkItemStatus.QUEUED
          ? Math.max(8, Math.round((doneCount / steps.length) * 100))
          : 0;

  const copyLogs: () => Promise<void> = async () => {
    try {
      await navigator.clipboard.writeText(allLogs.join("\n"));
      notify(tr(I18N_KEYS.ACTIVITY_LOG_COPIED));
    } catch {
      notify(tr(I18N_KEYS.COULD_NOT_COPY_LOG), "error");
    }
  };

  return (
    <div className="wm-right-col">
      {items.length > 0 && (
        <div className="wm-item-tabs" role="tablist" aria-label={tr(I18N_KEYS.MEDIA_ITEMS)}>
          {items.map((item, idx) => {
            const on: boolean = item.id === activeItem?.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={"wm-item-tab" + (on ? " " + "on" : "")}
                title={`${idx + 1}. ${item.media.name} (${tr(ITEM_STATUS_BADGE[item.status].label).toLocaleUpperCase(locale())})`}
                onClick={() => onSelectItem(item.id)}
              >
                {item.status === WatermarkItemStatus.RUNNING ? (
                  <span className="spinner" />
                ) : (
                  <i className={"dot " + tabDotClass(item.status)} />
                )}
                <span className="wm-item-tab-label">
                  {idx + 1}. {item.media.name}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <section className="panel wm-activity" aria-labelledby={titleId}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 id={titleId} style={{ margin: 0 }}>
            {tr(I18N_KEYS.LIVE_ACTIVITY)}
          </h2>
          <span className={"badge status-label " + badge.cls}>{badge.label}</span>
          {activeItem && (
            <span className="small muted wm-activity-name" title={activeItem.media.name}>
              {activeItem.media.name}
            </span>
          )}
          <span className="grow" />
          <button type="button" onClick={copyLogs} disabled={!allLogs.length}>
            {tr(I18N_KEYS.COPY_LOG)}
          </button>
        </div>

        {activeItem?.pendingScriptMatch && onScriptDecision && (
          <div className="wm-script-prompt" role="status" aria-live="polite">
            <div className="row" style={{ gap: 8 }}>
              <b className="ok-text">
                {tr(I18N_KEYS.STATIC_SCRIPT_AVAILABLE)} {activeItem.pendingScriptMatch.scriptName} v
                {activeItem.pendingScriptMatch.version}
              </b>
              <span className="badge published status-label">{tr(I18N_KEYS.PAUSED)}</span>
            </div>
            <p className="small" style={{ margin: "6px 0 8px" }}>
              {tr(I18N_KEYS.WE_ALREADY_HAVE_THE)} <b>{activeItem.pendingScriptMatch.scriptName}</b>{" "}
              {tr(I18N_KEYS.WATERMARK_TYPE_STATIC_SCRIPTS)} (<code>{activeItem.pendingScriptMatch.scriptFile}</code>
              {tr(I18N_KEYS.DO_ACCEPT_REMOVE_WATERMARK)}
            </p>
            {activeItem.pendingScriptMatch.message && (
              <p className="small muted" style={{ margin: "0 0 10px" }}>
                {activeItem.pendingScriptMatch.message}
              </p>
            )}
            <div className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="wm-btn-ok"
                disabled={decidingItemId === activeItem.id}
                onClick={() => void onScriptDecision(activeItem.id, "use-script")}
              >
                {decidingItemId === activeItem.id
                  ? tr(I18N_KEYS.APPLYING)
                  : tr(I18N_KEYS.YES_USE_VALUE1_SCRIPT, { value1: activeItem.pendingScriptMatch.scriptName })}
              </button>
              <button
                type="button"
                disabled={decidingItemId === activeItem.id}
                onClick={() => void onScriptDecision(activeItem.id, "continue-ai")}
              >
                {tr(I18N_KEYS.NO_CONTINUE_AI_SESSION)}
              </button>
            </div>
          </div>
        )}

        <div className="wm-steps" aria-label={tr(I18N_KEYS.WATERMARK_REMOVAL_STEPS)}>
          {steps.map((step) => {
            const stepBadge: { label: I18N_KEYS.TranslationKey; cls: string } = STEP_BADGE[step.state];
            return (
              <details key={`${activeItem?.id ?? "none"}-${step.id}`} className={"wm-step-item " + step.state}>
                <summary className="wm-step-summary">
                  <span className={"wm-step-num " + step.state}>
                    {step.state === StepState.DONE ? "✓" : step.state === StepState.SKIPPED ? "–" : step.index}
                  </span>
                  <div className="wm-step-text grow">
                    <span className="wm-step-title">{step.title}</span>
                    {(step.detail || step.lines.length > 0) && (
                      <span className="small muted wm-step-sub">
                        {step.detail
                          ? translateExternalText(step.detail)
                          : tr(step.lines.length === 1 ? I18N_KEYS.VALUE1_EVENT : I18N_KEYS.VALUE1_EVENTS, {
                              value1: step.lines.length,
                            })}
                      </span>
                    )}
                  </div>
                  <span className={"badge status-label " + stepBadge.cls}>
                    {step.state === StepState.IN_PROGRESS && <span className="spinner" />}
                    {tr(stepBadge.label)}
                  </span>
                </summary>
                <div className="wm-step-body">
                  {step.lines.length === 0 ? (
                    <div className="muted">
                      {step.state === StepState.NOT_STARTED
                        ? tr(I18N_KEYS.WAITING_PREVIOUS_STEPS_FINISH)
                        : step.state === StepState.SKIPPED
                          ? tr(I18N_KEYS.SKIPPED_WITH_PERIOD)
                          : step.state === StepState.DONE
                            ? tr(I18N_KEYS.COMPLETED)
                            : tr(I18N_KEYS.WAITING_FOR_EVENTS)}
                    </div>
                  ) : (
                    step.lines.map((line, index) => (
                      <div key={index} className={"wm-log-" + line.tone}>
                        {line.text}
                      </div>
                    ))
                  )}
                </div>
              </details>
            );
          })}
        </div>

        {activeItem?.error && activeItem.status === WatermarkItemStatus.FAILED && (
          <p className="error" style={{ margin: "12px 0 0" }}>
            {activeItem.error}
          </p>
        )}

        <div className="progress" style={{ margin: "14px 0 0" }}>
          <div className="row small">
            <span className="grow status-label">
              {activeItem
                ? isRunning
                  ? translatePhase(activeItem.phase)
                  : badge.label
                : tr(I18N_KEYS.WAITING_FOR_MEDIA)}
            </span>
            <span className="muted nowrap">
              {doneCount}/{steps.length} {tr(I18N_KEYS.STEPS)}
              {skippedCount ? " " + tr(I18N_KEYS.VALUE1_SKIPPED, { value1: skippedCount }) : ""} · {elapsedStr}
            </span>
          </div>
          <div className="bar-track">
            <div
              className={"bar-fill" + (isRunning && activeItem?.progress === null ? " wm-indeterminate" : "")}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          <span className="small muted">
            {activeItem && isRunning
              ? customScript
                ? tr(I18N_KEYS.WATERMARK_TYPE_VALUE1, { value1: customScript.name })
                : tr(I18N_KEYS.MODEL_VALUE1_VALUE2, {
                    value1: activeItem.model,
                    value2: activeItem.effort ? ` (${activeItem.effort})` : "",
                  })
              : tr(I18N_KEYS.OPEN_STEP_SEE_ACTIVITY)}
          </span>
        </div>
      </section>

      {activeItem?.result && (
        <section className="panel wm-result" aria-label={tr(I18N_KEYS.WATERMARK_REMOVAL_RESULT)}>
          <div className="row">
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}>
                <h2 style={{ margin: 0 }}>
                  {tr(I18N_KEYS.CLEAN)} {activeItem.result.kind} {tr(I18N_KEYS.READY_LOWERCASE)}
                </h2>
                <span className="badge published status-label">{tr(I18N_KEYS.DONE)}</span>
              </div>
              <span className="small muted" style={{ wordBreak: "break-all" }}>
                {activeItem.result.name}
                {customScript
                  ? " " + tr(I18N_KEYS.SCRIPT_VALUE1, { value1: customScript.name })
                  : activeItem.model
                    ? " " + tr(I18N_KEYS.MODEL_VALUE1, { value1: activeItem.model })
                    : ""}
              </span>
              {activeItem.exportedScript && (
                <div className="wm-exported-note small">
                  {tr(I18N_KEYS.AUTO_EXPORTED_NEW_STATIC)} <b>{activeItem.exportedScript.name}</b> (
                  <code>{activeItem.exportedScript.scriptFile}</code>)
                </div>
              )}
              {activeItem.versionUpdate?.saved && (
                <div className="wm-exported-note small">
                  {tr(I18N_KEYS.SAVED_NEW_SCRIPT_VERSION)} <b>{activeItem.versionUpdate.scriptName}</b>
                  {activeItem.versionUpdate.version ? ` (v${activeItem.versionUpdate.version})` : ""} (
                  <code>{activeItem.versionUpdate.scriptFile}</code>)
                </div>
              )}
              {activeItem.versionUpdate && !activeItem.versionUpdate.ready && !activeItem.versionUpdate.saved && (
                <span className="small muted">
                  {tr(I18N_KEYS.NEW_SCRIPT_VERSION_UNAVAILABLE)}
                  {activeItem.versionUpdate.reason
                    ? `: ${translateExternalText(activeItem.versionUpdate.reason)}`
                    : "."}
                </span>
              )}
            </div>
            <span className="grow" />
            {activeItem.versionUpdate?.ready && !activeItem.versionUpdate.saved && onUpdateVersion && (
              <button
                type="button"
                className="wm-btn-ok"
                disabled={isRunning || updatingVersionItemId === activeItem.id}
                onClick={() => void onUpdateVersion(activeItem.id)}
                title={tr(I18N_KEYS.SAVE_NEW_SCRIPT_VERSION, { value1: activeItem.versionUpdate.scriptName })}
              >
                {updatingVersionItemId === activeItem.id ? "Overriding…" : tr(I18N_KEYS.UPDATE_VERSION)}
              </button>
            )}
            <button type="button" onClick={() => onPreview(activeItem)} disabled={isRunning}>
              {tr(I18N_KEYS.PREVIEW_BEFORE_AFTER)}
            </button>
            <a
              className="button primary"
              href={`${endpoint}/media/${encodeURIComponent(activeItem.id)}/after?download=1`}
              download={activeItem.result.name}
            >
              {tr(I18N_KEYS.DOWNLOAD)}
            </a>
          </div>
        </section>
      )}
    </div>
  );
}
