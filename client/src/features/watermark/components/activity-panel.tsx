import classes from "@/features/watermark/styles/classes";
import { joinClasses } from "@/shared/styles/join-classes";
import { I18N_KEYS, locale, tr, translateExternalText } from "@/shared/i18n";
import {
  NotificationBadge,
  Surface,
  Badge,
  ButtonLink,
  type BadgeTone,
  ProgressBar,
  Spinner,
  StatusMessage,
  Button,
} from "@/shared/components";
import { translatePhase } from "@/features/watermark/utils/translate-phase";
import { StepState } from "@/features/watermark/enums/step-state";
import { buildSteps, type StepView } from "@/features/watermark/utils/activity-steps";
import type { State } from "@/shared/types";
import { WatermarkItemStatus } from "@/features/watermark/types";
import { useEffect, useId, useMemo, useState, type JSX } from "react";
import type { WatermarkItemView, WatermarkScriptDecision } from "@/features/watermark/types";
import type { CustomWatermarkScript } from "@/features/watermark/utils/custom-scripts";

const ITEM_STATUS_BADGE: Record<WatermarkItemView["status"], { label: I18N_KEYS.TranslationKey; cls: BadgeTone }> = {
  [WatermarkItemStatus.READY]: { label: I18N_KEYS.READY, cls: "draft" },
  [WatermarkItemStatus.QUEUED]: { label: I18N_KEYS.QUEUED, cls: "draft" },
  [WatermarkItemStatus.RUNNING]: { label: I18N_KEYS.IN_PROGRESS, cls: "scheduled" },
  [WatermarkItemStatus.COMPLETED]: { label: I18N_KEYS.DONE, cls: "published" },
  [WatermarkItemStatus.FAILED]: { label: I18N_KEYS.FAILED, cls: "failed" },
  [WatermarkItemStatus.CANCELLED]: { label: I18N_KEYS.STOPPED, cls: "draft" },
};

const STEP_BADGE: Record<StepState, { label: I18N_KEYS.TranslationKey; cls: BadgeTone }> = {
  [StepState.DONE]: { label: I18N_KEYS.DONE_UPPERCASE, cls: "published" },
  [StepState.IN_PROGRESS]: { label: I18N_KEYS.IN_PROGRESS_UPPERCASE, cls: "scheduled" },
  [StepState.NOT_STARTED]: { label: I18N_KEYS.NOT_STARTED, cls: "light" },
  [StepState.SKIPPED]: { label: I18N_KEYS.SKIPPED_UPPERCASE, cls: "draft" },
  [StepState.FAILED]: { label: I18N_KEYS.FAILED_UPPERCASE, cls: "failed" },
  [StepState.STOPPED]: { label: I18N_KEYS.STOPPED_UPPERCASE, cls: "draft" },
};

function tabDotClass(status: WatermarkItemView["status"]): string | undefined {
  if (status === WatermarkItemStatus.COMPLETED) return classes.on;
  if (status === WatermarkItemStatus.FAILED) return classes.off;
  if (status === WatermarkItemStatus.RUNNING) return classes.run;
  return undefined;
}

const logClasses: Record<"error" | "impl" | "normal", string> = {
  error: classes.wmLogError,
  impl: classes.wmLogImpl,
  normal: classes.wmLogNormal,
};

type Props = {
  display?: "inline" | "log" | "workspace";
  endpoint: string;
  customScript?: CustomWatermarkScript;
  items: WatermarkItemView[];
  activeItem: WatermarkItemView | null;
  allLogs: string[];
  onSelectItem?: (id: string) => void;
  onPreview?: (item: WatermarkItemView) => void;
  onScriptDecision?: (itemId: string, decision: WatermarkScriptDecision) => Promise<void>;
  decidingItemId?: string | null;
  onUpdateVersion?: (itemId: string) => Promise<void>;
  updatingVersionItemId?: string | null;
  notify: (msg: string, kind?: "ok" | "error") => void;
};

/** Right column: per-item tabs, step-by-step collapsible Live activity log, and Clean output card for the selected item. */
export function ActivityPanel({
  display = "workspace",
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
}: Props): JSX.Element {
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
  const activeBadge: { label: I18N_KEYS.TranslationKey; cls: BadgeTone } | undefined = activeItem
    ? ITEM_STATUS_BADGE[activeItem.status]
    : undefined;
  const badge: { label: string; cls: BadgeTone } = isPausedForScript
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
  const indeterminate: boolean = isRunning && activeItem?.progress === null;

  const copyLogs: () => Promise<void> = async () => {
    try {
      await navigator.clipboard.writeText(allLogs.join("\n"));
      notify(tr(I18N_KEYS.ACTIVITY_LOG_COPIED));
    } catch {
      notify(tr(I18N_KEYS.COULD_NOT_COPY_LOG), "error");
    }
  };

  const prompt: JSX.Element = (
    <>
      {" "}
      {activeItem?.pendingScriptMatch && onScriptDecision && (
        <div className={classes.wmScriptPrompt} role="status" aria-live="polite">
          <div className={classes.row} style={{ gap: 8 }}>
            <b className={classes.okText}>
              {tr(I18N_KEYS.STATIC_SCRIPT_AVAILABLE)} {activeItem.pendingScriptMatch.scriptName} v
              {activeItem.pendingScriptMatch.version}
            </b>
            <Badge tone="published" status>
              {tr(I18N_KEYS.PAUSED)}
            </Badge>
          </div>
          <p className={classes.small} style={{ margin: "6px 0 8px" }}>
            {tr(I18N_KEYS.WE_ALREADY_HAVE_THE)} <b>{activeItem.pendingScriptMatch.scriptName}</b>{" "}
            {tr(I18N_KEYS.WATERMARK_TYPE_STATIC_SCRIPTS)} (<code>{activeItem.pendingScriptMatch.scriptFile}</code>
            {tr(I18N_KEYS.DO_ACCEPT_REMOVE_WATERMARK)}
          </p>
          {activeItem.pendingScriptMatch.message && (
            <p className={joinClasses(classes.small, classes.muted)} style={{ margin: "0 0 10px" }}>
              {activeItem.pendingScriptMatch.message}
            </p>
          )}
          <div className={classes.row} style={{ gap: 8 }}>
            <Button
              type="button"
              className={classes.wmBtnOk}
              disabled={decidingItemId === activeItem.id}
              onClick={() => void onScriptDecision(activeItem.id, "use-script")}
            >
              {decidingItemId === activeItem.id
                ? tr(I18N_KEYS.APPLYING)
                : tr(I18N_KEYS.YES_USE_VALUE1_SCRIPT, { value1: activeItem.pendingScriptMatch.scriptName })}
            </Button>
            <Button
              type="button"
              disabled={decidingItemId === activeItem.id}
              onClick={() => void onScriptDecision(activeItem.id, "continue-ai")}
            >
              {tr(I18N_KEYS.NO_CONTINUE_AI_SESSION)}
            </Button>
          </div>
        </div>
      )}
    </>
  );
  const progress: JSX.Element = (
    <>
      {" "}
      {activeItem?.error && activeItem.status === WatermarkItemStatus.FAILED && (
        <StatusMessage tone="error" style={{ margin: "12px 0 0" }}>
          {activeItem.error}
        </StatusMessage>
      )}
      <div className={classes.progress} style={{ margin: "14px 0 0" }}>
        <div className={joinClasses(classes.row, classes.small)}>
          <span className={joinClasses(classes.grow, classes.statusLabel)}>
            {activeItem
              ? isRunning
                ? isPausedForScript
                  ? badge.label
                  : translatePhase(activeItem.phase)
                : badge.label
              : tr(I18N_KEYS.WAITING_FOR_MEDIA)}
          </span>
          <span className={joinClasses(classes.muted, classes.nowrap)}>
            {doneCount}/{steps.length} {tr(I18N_KEYS.STEPS)}
            {skippedCount ? " " + tr(I18N_KEYS.VALUE1_SKIPPED, { value1: skippedCount }) : ""} · {elapsedStr}
          </span>
        </div>
        <ProgressBar
          label={tr(I18N_KEYS.WATERMARK_REMOVAL)}
          value={indeterminate ? null : progressPct}
          indeterminatePercent={progressPct}
          {...(indeterminate ? { fillClassName: classes.wmIndeterminate } : {})}
        />
        {display !== "inline" && (
          <span className={joinClasses(classes.small, classes.muted)}>
            {activeItem && isRunning
              ? customScript
                ? tr(I18N_KEYS.WATERMARK_TYPE_VALUE1, { value1: customScript.name })
                : tr(I18N_KEYS.MODEL_VALUE1_VALUE2, { value1: activeItem.model, value2: "" })
              : tr(I18N_KEYS.OPEN_STEP_SEE_ACTIVITY)}
          </span>
        )}
      </div>
    </>
  );
  if (display === "inline")
    return (
      <>
        {prompt}
        {progress}
      </>
    );
  return (
    <div className={classes.wmRightCol}>
      {items.length > 0 && (
        <div className={classes.wmItemTabs} role="tablist" aria-label={tr(I18N_KEYS.MEDIA_ITEMS)}>
          {items.map((item, idx) => {
            const on: boolean = item.id === activeItem?.id;
            return (
              <Button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={joinClasses(classes.wmItemTab, on ? classes.on : "")}
                title={`${idx + 1}. ${item.media.name} (${tr(ITEM_STATUS_BADGE[item.status].label).toLocaleUpperCase(locale())})`}
                onClick={() => onSelectItem?.(item.id)}
              >
                {item.status === WatermarkItemStatus.RUNNING ? (
                  <Spinner />
                ) : (
                  <i className={joinClasses(classes.dot, tabDotClass(item.status))} />
                )}
                <span className={classes.wmItemTabLabel}>
                  {idx + 1}. {item.media.name}
                </span>
              </Button>
            );
          })}
        </div>
      )}

      <Surface as="section" className={classes.wmActivity} aria-labelledby={titleId}>
        <div className={classes.row} style={{ marginBottom: 12 }}>
          <h2 id={titleId} style={{ margin: 0 }}>
            {tr(I18N_KEYS.LIVE_ACTIVITY)}
          </h2>
          <Badge tone={badge.cls} status>
            {badge.label}
          </Badge>
          {activeItem && (
            <span
              className={joinClasses(classes.small, classes.muted, classes.wmActivityName)}
              title={activeItem.media.name}
            >
              {activeItem.media.name}
            </span>
          )}
          <span className={classes.grow} />
          <Button type="button" onClick={copyLogs} disabled={!allLogs.length}>
            {tr(I18N_KEYS.COPY_LOG)}
          </Button>
        </div>

        {display === "workspace" && prompt}
        <div className={classes.wmSteps} aria-label={tr(I18N_KEYS.WATERMARK_REMOVAL_STEPS)}>
          {steps.map((step) => {
            const stepBadge: { label: I18N_KEYS.TranslationKey; cls: BadgeTone } = STEP_BADGE[step.state];
            return (
              <details
                key={`${activeItem?.id ?? "none"}-${step.id}`}
                className={joinClasses(classes.wmStepItem, classes[step.state])}
              >
                <summary className={classes.wmStepSummary}>
                  <NotificationBadge
                    className={joinClasses(classes.wmStepNum, classes[step.state])}
                    inactive={step.state !== StepState.IN_PROGRESS && step.state !== StepState.FAILED}
                  >
                    {step.state === StepState.DONE ? "✓" : step.state === StepState.SKIPPED ? "–" : step.index}
                  </NotificationBadge>
                  <div className={joinClasses(classes.wmStepText, classes.grow)}>
                    <span className={classes.wmStepTitle}>{step.title}</span>
                    {(step.detail || step.lines.length > 0) && (
                      <span className={joinClasses(classes.small, classes.muted, classes.wmStepSub)}>
                        {step.detail
                          ? translateExternalText(step.detail)
                          : tr(step.lines.length === 1 ? I18N_KEYS.VALUE1_EVENT : I18N_KEYS.VALUE1_EVENTS, {
                              value1: step.lines.length,
                            })}
                      </span>
                    )}
                  </div>
                  <Badge tone={stepBadge.cls} status>
                    {step.state === StepState.IN_PROGRESS && <Spinner />}
                    {tr(stepBadge.label)}
                  </Badge>
                </summary>
                <div className={classes.wmStepBody}>
                  {step.lines.length === 0 ? (
                    <div className={classes.muted}>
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
                      <div key={index} className={logClasses[line.tone]}>
                        {line.text}
                      </div>
                    ))
                  )}
                </div>
              </details>
            );
          })}
        </div>

        {progress}
      </Surface>

      {display === "workspace" && activeItem?.result && (
        <Surface as="section" className={classes.wmResult} aria-label={tr(I18N_KEYS.WATERMARK_REMOVAL_RESULT)}>
          <div className={classes.row}>
            <div className={classes.col} style={{ gap: 2, minWidth: 0 }}>
              <div className={classes.row} style={{ gap: 8 }}>
                <h2 style={{ margin: 0 }}>
                  {tr(I18N_KEYS.CLEAN)} {activeItem.result.kind} {tr(I18N_KEYS.READY_LOWERCASE)}
                </h2>
                <Badge tone="published" status>
                  {tr(I18N_KEYS.DONE)}
                </Badge>
              </div>
              <span className={joinClasses(classes.small, classes.muted)} style={{ wordBreak: "break-all" }}>
                {activeItem.result.name}
                {customScript
                  ? " " + tr(I18N_KEYS.SCRIPT_VALUE1, { value1: customScript.name })
                  : activeItem.model
                    ? " " + tr(I18N_KEYS.MODEL_VALUE1, { value1: activeItem.model })
                    : ""}
              </span>
              {activeItem.exportedScript && (
                <div className={joinClasses(classes.wmExportedNote, classes.small)}>
                  {tr(I18N_KEYS.AUTO_EXPORTED_NEW_STATIC)} <b>{activeItem.exportedScript.name}</b> (
                  <code>{activeItem.exportedScript.scriptFile}</code>)
                </div>
              )}
              {activeItem.versionUpdate?.saved && (
                <div className={joinClasses(classes.wmExportedNote, classes.small)}>
                  {tr(I18N_KEYS.SAVED_NEW_SCRIPT_VERSION)} <b>{activeItem.versionUpdate.scriptName}</b>
                  {activeItem.versionUpdate.version ? ` (v${activeItem.versionUpdate.version})` : ""} (
                  <code>{activeItem.versionUpdate.scriptFile}</code>)
                </div>
              )}
              {activeItem.versionUpdate && !activeItem.versionUpdate.ready && !activeItem.versionUpdate.saved && (
                <span className={joinClasses(classes.small, classes.muted)}>
                  {tr(I18N_KEYS.NEW_SCRIPT_VERSION_UNAVAILABLE)}
                  {activeItem.versionUpdate.reason
                    ? `: ${translateExternalText(activeItem.versionUpdate.reason)}`
                    : "."}
                </span>
              )}
            </div>
            <span className={classes.grow} />
            {activeItem.versionUpdate?.ready && !activeItem.versionUpdate.saved && onUpdateVersion && (
              <Button
                type="button"
                className={classes.wmBtnOk}
                disabled={isRunning || updatingVersionItemId === activeItem.id}
                onClick={() => void onUpdateVersion(activeItem.id)}
                title={tr(I18N_KEYS.SAVE_NEW_SCRIPT_VERSION, { value1: activeItem.versionUpdate.scriptName })}
              >
                {updatingVersionItemId === activeItem.id ? "Overriding…" : tr(I18N_KEYS.UPDATE_VERSION)}
              </Button>
            )}
            <Button type="button" onClick={() => onPreview?.(activeItem)} disabled={isRunning}>
              {tr(I18N_KEYS.PREVIEW_BEFORE_AFTER)}
            </Button>
            <ButtonLink
              primary
              href={`${endpoint}/media/${encodeURIComponent(activeItem.id)}/after?download=1`}
              download={activeItem.result.name}
            >
              {tr(I18N_KEYS.DOWNLOAD)}
            </ButtonLink>
          </div>
        </Surface>
      )}
    </div>
  );
}
