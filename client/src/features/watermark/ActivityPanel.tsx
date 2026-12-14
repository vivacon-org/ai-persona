import { WatermarkItemStatus } from "./types";
import { useEffect, useId, useMemo, useState } from "react";
import type { WatermarkItemView, WatermarkScriptDecision } from "./types";
import { parseCustomWatermarkStep, type CustomWatermarkScript } from "./custom-scripts";

enum StepState {
  DONE = "done",
  IN_PROGRESS = "in_progress",
  NOT_STARTED = "not_started",
  SKIPPED = "skipped",
  FAILED = "failed",
  STOPPED = "stopped",
}
type LogTone = "error" | "impl" | "normal";

interface StepDef {
  id: string;
  title: string;
}

const STEPS: StepDef[] = [
  { id: "prepare", title: "Prepare & classify media" },
  { id: "connect", title: "Connect Antigravity & model" },
  { id: "probe", title: "Verify sandbox workspace" },
  { id: "analyze", title: "Analyze watermark & write script" },
  { id: "render", title: "Render clean media" },
  { id: "finalize", title: "Finalize output" },
];

interface StepLine {
  text: string;
  tone: LogTone;
}

interface StepView extends StepDef {
  index: number;
  state: StepState;
  detail: string;
  lines: StepLine[];
}

function logTone(line: string): LogTone {
  if (/^\s*(?:ERROR\b|Traceback\b|(?:\w+Error|\w*Exception):)|"(?:type|status)"\s*:\s*"(?:error|failed|turn\.failed)"|\bCommand exited with code [1-9]\d*\./i.test(line)) return "error";
  if (/^(?:IMPLEMENTATION_CLI\b|PROGRESS\b|PHASE\b|Remove watermark successfully\b)/i.test(line)) return "impl";
  return "normal";
}

function parseCliPayload(raw: string): { isCli: boolean; text: string; json: Record<string, unknown> | null } {
  const match = /^IMPLEMENTATION_CLI\s+[^:]+:\s?(.*)$/s.exec(raw);
  if (!match) return { isCli: false, text: raw, json: null };
  const text = match[1] ?? "";
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { isCli: true, text, json: parsed as Record<string, unknown> };
    }
  } catch {}
  return { isCli: true, text, json: null };
}

function stepLabelFor(text: string, event: Record<string, unknown> | null): string | null {
  if (event) {
    const kind = String(event.sessionUpdate ?? event.type ?? "");
    const tool = String(event.name ?? "");
    if (event.error || kind === "turn.failed") return "Step failed";
    if (kind === "agent_message_chunk") return "Model responding";
    if (kind === "agent_thought_chunk" || kind === "reasoning") return "Analyzing watermark";
    if (kind === "tool_call" || kind === "tool_call_update") {
      if (event.status === "failed" || /Command exited with code [1-9]\d*\./.test(text)) return "Command failed";
      const args = (event.args ?? {}) as Record<string, unknown>;
      if (typeof args.toolSummary === "string" && args.toolSummary.trim()) return args.toolSummary.trim();
      if (tool === "write_file" || tool === "edit_file") return "Writing repair.py";
      if (tool === "run_command") {
        const cmd = String(args.CommandLine ?? event.title ?? "");
        if (cmd.includes("studio_write_probe")) return "Running write probe";
        return event.status === "completed" ? "Render command finished" : "Running repair.py";
      }
      return "Running tool step";
    }
    if (event.method === "session/request_permission") return "Authorizing command";
    return null;
  }
  if (/^PHASE\s+/i.test(text)) return text.replace(/^PHASE\s+/i, "").trim();
  if (/^PROGRESS\s+\d+\s+(.+)$/i.test(text)) return text.replace(/^PROGRESS\s+\d+\s+/i, "").trim();
  if (/complete (?:video|image) ready/i.test(text)) return "Clean output verified";
  if (/turn finished/i.test(text)) return "Antigravity session finished";
  if (/write probe passed/i.test(text)) return "Python & FFmpeg probe passed";
  if (/^model\s*·/i.test(text)) return text;
  if (/^effort\s*·/i.test(text)) return text;
  if (/^mode\s*·/i.test(text)) return text;
  if (/tool permission.*denied/i.test(text)) return "Tool permission denied";
  if (/tool permission/i.test(text)) return "Command authorized";
  if (/Remove watermark successfully/i.test(text)) return "Output saved & ready to preview";
  return null;
}

function classifyStep(
  raw: string,
  text: string,
  event: Record<string, unknown> | null,
  activeIdx: number,
  probePassed: boolean,
): { idx: number; probeNowPassed: boolean } {
  if (/^(?:ERROR:|STOP REQUESTED:|Job stopped by user\.)/i.test(raw)) {
    return { idx: activeIdx, probeNowPassed: probePassed };
  }
  if (/^Remove watermark successfully|^PHASE\s+(?:Finalizing output|Exporting new static|Preparing updated)/i.test(raw)
    || /^(?:Auto-exported static script|Calibrating new watermark profile|Calibrated watermark profile|New static script ready to override|Overridden static script)/i.test(raw)) {
    return { idx: 5, probeNowPassed: true };
  }
  if (/^Starting watermark removal|^PHASE\s+(?:Reading media|Static script|User (?:accepted|declined)|No existing static|Extracting video|Preparing image)|^(?:Checking static|Matched static|No match for)/i.test(raw)) {
    return { idx: Math.max(activeIdx, 0), probeNowPassed: probePassed };
  }
  if (/^PHASE\s+(?:Staging the render|Antigravity is editing)/i.test(raw)
    || /^(?:request\s*·\s*(?:initialize|session\/new|session\/set_|session\/prompt)|mode\s*·|model\s*·|effort\s*·)/i.test(text)) {
    return { idx: Math.max(activeIdx, 1), probeNowPassed: probePassed };
  }
  if (/sandbox write probe passed/i.test(text)) {
    return { idx: Math.max(activeIdx, 2), probeNowPassed: true };
  }
  if (/studio_write_probe/i.test(text)) {
    return { idx: Math.max(activeIdx, 2), probeNowPassed: probePassed };
  }
  if (/^PROGRESS\s+\d+|complete (?:video|image) ready|turn finished/i.test(text)) {
    return { idx: Math.max(activeIdx, 4), probeNowPassed: true };
  }
  if (/tool permission/i.test(text)) {
    return { idx: Math.max(activeIdx, probePassed ? 4 : 2), probeNowPassed: probePassed };
  }
  if (event) {
    const kind = String(event.sessionUpdate ?? event.type ?? "");
    const tool = String(event.name ?? "");
    const title = String(event.title ?? "");
    if (event.method === "session/request_permission") {
      return { idx: Math.max(activeIdx, probePassed ? 4 : 2), probeNowPassed: probePassed };
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      if (/studio_write_probe/i.test(title) || (!probePassed && (tool === "run_command" || event.kind === "execute"))) {
        return { idx: Math.max(activeIdx, 2), probeNowPassed: probePassed };
      }
      if (probePassed && (tool === "run_command" || event.kind === "execute" || (/repair\.py/i.test(title) && event.kind === "execute"))) {
        return { idx: Math.max(activeIdx, 4), probeNowPassed: probePassed };
      }
      if (probePassed) {
        return { idx: Math.max(activeIdx, 3), probeNowPassed: probePassed };
      }
    }
    if (probePassed && (kind === "agent_thought_chunk" || kind === "reasoning" || kind === "agent_message_chunk")) {
      return { idx: Math.max(activeIdx, 3), probeNowPassed: probePassed };
    }
  }
  return { idx: activeIdx, probeNowPassed: probePassed };
}

function buildSteps(item: WatermarkItemView | null, allLogs: string[], customScript?: CustomWatermarkScript): StepView[] {
  const definitions: readonly StepDef[] = customScript?.logCollapses ?? STEPS;
  const buckets: StepLine[][] = definitions.map(() => []);
  const details: string[] = definitions.map(() => "");
  let activeIdx = -1;
  let probePassed = false;

  for (const raw of allLogs) {
    if (activeIdx < 0) activeIdx = 0;
    if (customScript) {
      const event = parseCustomWatermarkStep(raw);
      if (event) {
        const index = definitions.findIndex((step) => step.id === event.id);
        if (index >= activeIdx) {
          activeIdx = index;
          details[index] = event.message;
        }
      }
      buckets[activeIdx]?.push({ text: event?.message ?? raw, tone: logTone(raw) });
      continue;
    }
    const { text, json } = parseCliPayload(raw);
    const tone = logTone(raw);
    const next = classifyStep(raw, text, json, activeIdx, probePassed);
    activeIdx = next.idx;
    probePassed = next.probeNowPassed;
    buckets[activeIdx]?.push({ text: raw.replace(/^IMPLEMENTATION_CLI\s+[^:]+:\s?/, ""), tone });
    const label = stepLabelFor(text, json);
    if (label) details[activeIdx] = label;
  }

  const started = Boolean(item && item.status !== WatermarkItemStatus.READY && item.status !== WatermarkItemStatus.QUEUED);
  if (started && activeIdx < 0) activeIdx = 0;

  return definitions.map((def, idx) => {
    const lines = buckets[idx] ?? [];
    const hasEvents = lines.length > 0;
    let state: StepState = StepState.NOT_STARTED;
    if (!item || !started) {
      state = StepState.NOT_STARTED;
    } else if (item.status === WatermarkItemStatus.COMPLETED) {
      state = hasEvents || idx === definitions.length - 1 ? StepState.DONE : StepState.SKIPPED;
    } else if (idx < activeIdx) {
      state = hasEvents ? StepState.DONE : StepState.SKIPPED;
    } else if (idx === activeIdx) {
      state = item.status === WatermarkItemStatus.RUNNING
        ? StepState.IN_PROGRESS
        : item.status === WatermarkItemStatus.FAILED
          ? StepState.FAILED
          : StepState.STOPPED;
    } else {
      state = item.status === WatermarkItemStatus.RUNNING ? StepState.NOT_STARTED : StepState.SKIPPED;
    }
    return {
      ...def,
      index: idx + 1,
      state,
      detail: details[idx] ?? "",
      lines,
    };
  });
}

const ITEM_STATUS_BADGE: Record<WatermarkItemView["status"], { label: string; cls: string }> = {
  [WatermarkItemStatus.READY]: { label: "Ready", cls: "draft" },
  [WatermarkItemStatus.QUEUED]: { label: "Queued", cls: "draft" },
  [WatermarkItemStatus.RUNNING]: { label: "In progress", cls: "scheduled" },
  [WatermarkItemStatus.COMPLETED]: { label: "Done", cls: "published" },
  [WatermarkItemStatus.FAILED]: { label: "Failed", cls: "failed" },
  [WatermarkItemStatus.CANCELLED]: { label: "Stopped", cls: "draft" },
};

const STEP_BADGE: Record<StepState, { label: string; cls: string }> = {
  [StepState.DONE]: { label: "DONE", cls: "published" },
  [StepState.IN_PROGRESS]: { label: "IN PROGRESS", cls: "scheduled" },
  [StepState.NOT_STARTED]: { label: "NOT STARTED", cls: "light" },
  [StepState.SKIPPED]: { label: "SKIPPED", cls: "draft" },
  [StepState.FAILED]: { label: "FAILED", cls: "failed" },
  [StepState.STOPPED]: { label: "STOPPED", cls: "draft" },
};

function tabDotClass(status: WatermarkItemView["status"]): string {
  if (status === WatermarkItemStatus.COMPLETED) return "on";
  if (status === WatermarkItemStatus.FAILED) return "off";
  if (status === WatermarkItemStatus.RUNNING) return "run";
  return "";
}

interface Props {
  endpoint: string;
  customScript?: CustomWatermarkScript;
  items: WatermarkItemView[];
  activeItem: WatermarkItemView | null;
  allLogs: string[];
  onSelectItem: (id: string) => void;
  onPreview: (item: WatermarkItemView) => void;
  onScriptDecision?: (itemId: string, decision: WatermarkScriptDecision) => Promise<void>;
  decidingItemId?: string | null;
  onOverrideScript?: (itemId: string) => Promise<void>;
  overridingItemId?: string | null;
  notify: (msg: string, kind?: "ok" | "error") => void;
}

/** Right column: per-item tabs, step-by-step collapsible Live activity log, and Clean output card for the selected item. */
export function ActivityPanel({
  endpoint, customScript, items, activeItem, allLogs, onSelectItem, onPreview,
  onScriptDecision, decidingItemId, onOverrideScript, overridingItemId, notify,
}: Props) {
  const titleId = useId();
  const [now, setNow] = useState(Date.now());
  const isRunning = activeItem?.status === WatermarkItemStatus.RUNNING;
  const isPausedForScript = Boolean(isRunning && activeItem?.pendingScriptMatch);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [isRunning]);

  const steps = useMemo(() => buildSteps(activeItem, allLogs, customScript), [activeItem, allLogs, customScript]);
  const doneCount = steps.filter((step) => step.state === StepState.DONE).length;
  const skippedCount = steps.filter((step) => step.state === StepState.SKIPPED).length;
  const badge = isPausedForScript
    ? { label: "Paused", cls: "published" }
    : activeItem
      ? (ITEM_STATUS_BADGE[activeItem.status] ?? { label: activeItem.status, cls: "draft" })
      : { label: "Ready", cls: "draft" };
  const elapsedSec = activeItem?.started ? Math.max(0, Math.floor(((activeItem.finished ?? now) - activeItem.started) / 1000)) : 0;
  const elapsedStr = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const progressPct = activeItem?.status === WatermarkItemStatus.COMPLETED
    ? 100
    : activeItem?.progress !== null && activeItem?.progress !== undefined
      ? activeItem.progress
      : activeItem && activeItem.status !== WatermarkItemStatus.READY && activeItem.status !== WatermarkItemStatus.QUEUED
        ? Math.max(8, Math.round((doneCount / steps.length) * 100))
        : 0;

  const copyLogs = async () => {
    try {
      await navigator.clipboard.writeText(allLogs.join("\n"));
      notify("Activity log copied");
    } catch {
      notify("Could not copy log to clipboard", "error");
    }
  };

  return (
    <div className="wm-right-col">
      {items.length > 0 && (
        <div className="wm-item-tabs" role="tablist" aria-label="Media items">
          {items.map((item, idx) => {
            const on = item.id === activeItem?.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={on}
                className={"wm-item-tab" + (on ? " on" : "")}
                title={`${idx + 1}. ${item.media.name} (${ITEM_STATUS_BADGE[item.status].label.toUpperCase()})`}
                onClick={() => onSelectItem(item.id)}
              >
                {item.status === WatermarkItemStatus.RUNNING ? (
                  <span className="spinner" />
                ) : (
                  <i className={"dot " + tabDotClass(item.status)} />
                )}
                <span className="wm-item-tab-label">{idx + 1}. {item.media.name}</span>
              </button>
            );
          })}
        </div>
      )}

      <section className="panel wm-activity" aria-labelledby={titleId}>
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 id={titleId} style={{ margin: 0 }}>
            Live activity
          </h2>
          <span className={"badge status-label " + badge.cls}>{badge.label}</span>
          {activeItem && (
            <span className="small muted wm-activity-name" title={activeItem.media.name}>
              {activeItem.media.name}
            </span>
          )}
          <span className="grow" />
          <button type="button" onClick={copyLogs} disabled={!allLogs.length}>Copy log</button>
        </div>

        {activeItem?.pendingScriptMatch && onScriptDecision && (
          <div className="wm-script-prompt" role="status" aria-live="polite">
            <div className="row" style={{ gap: 8 }}>
              <b className="ok-text">Static script available: {activeItem.pendingScriptMatch.scriptName}</b>
              <span className="badge published status-label">Paused</span>
            </div>
            <p className="small" style={{ margin: "6px 0 8px" }}>
              We already have the <b>{activeItem.pendingScriptMatch.scriptName}</b> watermark type in our static scripts
              {" "}(<code>{activeItem.pendingScriptMatch.scriptFile}</code>). Do you accept to remove this watermark using the static script instead of starting a new AI session?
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
                {decidingItemId === activeItem.id ? "Applying…" : `Yes, use ${activeItem.pendingScriptMatch.scriptName} script`}
              </button>
              <button
                type="button"
                disabled={decidingItemId === activeItem.id}
                onClick={() => void onScriptDecision(activeItem.id, "continue-ai")}
              >
                No, continue AI session
              </button>
            </div>
          </div>
        )}

        <div className="wm-steps" aria-label="Watermark removal steps">
          {steps.map((step) => {
            const stepBadge = STEP_BADGE[step.state];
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
                        {step.detail || `${step.lines.length} event${step.lines.length === 1 ? "" : "s"}`}
                      </span>
                    )}
                  </div>
                  <span className={"badge status-label " + stepBadge.cls}>
                    {step.state === StepState.IN_PROGRESS && <span className="spinner" />}
                    {stepBadge.label}
                  </span>
                </summary>
                <div className="wm-step-body">
                  {step.lines.length === 0 ? (
                    <div className="muted">
                      {step.state === StepState.NOT_STARTED
                        ? "Waiting for previous steps to finish."
                        : step.state === StepState.SKIPPED
                          ? "Skipped."
                          : step.state === StepState.DONE
                            ? "Completed."
                            : "Waiting for events…"}
                    </div>
                  ) : (
                    step.lines.map((line, index) => (
                      <div key={index} className={"wm-log-" + line.tone}>{line.text}</div>
                    ))
                  )}
                </div>
              </details>
            );
          })}
        </div>

        {activeItem?.error && activeItem.status === WatermarkItemStatus.FAILED && (
          <p className="error" style={{ margin: "12px 0 0" }}>{activeItem.error}</p>
        )}

        <div className="progress" style={{ margin: "14px 0 0" }}>
          <div className="row small">
            <span className="grow status-label">{activeItem ? (isRunning ? activeItem.phase : badge.label) : "Waiting for media"}</span>
            <span className="muted nowrap">
              {doneCount}/{steps.length} steps{skippedCount ? ` · ${skippedCount} skipped` : ""} · {elapsedStr}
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
              ? `${customScript ? `Watermark type: ${customScript.name}` : `Model: ${activeItem.model}${activeItem.effort ? ` (${activeItem.effort})` : ""}`} · Time limit: ${activeItem.deadline && activeItem.started ? Math.round((activeItem.deadline - activeItem.started) / 60_000) + " min" : "No limit"}`
              : "Open a step to see its activity log."}
          </span>
        </div>
      </section>

      {activeItem?.result && (
        <section className="panel wm-result" aria-label="Watermark removal result">
          <div className="row">
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}>
                <h2 style={{ margin: 0 }}>Clean {activeItem.result.kind} ready</h2>
                <span className="badge published status-label">Done</span>
              </div>
              <span className="small muted" style={{ wordBreak: "break-all" }}>
                {activeItem.result.name}
                {customScript ? ` · Script: ${customScript.name}` : activeItem.model ? ` · Model: ${activeItem.model}` : ""}
              </span>
              {activeItem.exportedScript && (
                <div className="wm-exported-note small">
                  Auto-exported new static script: <b>{activeItem.exportedScript.name}</b> (<code>{activeItem.exportedScript.scriptFile}</code>)
                </div>
              )}
              {activeItem.overrideScript?.overridden && (
                <div className="wm-exported-note small">
                  Updated static script: <b>{activeItem.overrideScript.scriptName}</b>
                  {activeItem.overrideScript.version ? ` (v${activeItem.overrideScript.version})` : ""}
                  {" "}(<code>{activeItem.overrideScript.scriptFile}</code>)
                </div>
              )}
              {activeItem.overrideScript && !activeItem.overrideScript.ready && !activeItem.overrideScript.overridden && (
                <span className="small muted">
                  Override {activeItem.overrideScript.scriptName} script unavailable{activeItem.overrideScript.reason ? `: ${activeItem.overrideScript.reason}` : "."}
                </span>
              )}
            </div>
            <span className="grow" />
            {activeItem.overrideScript?.ready && !activeItem.overrideScript.overridden && onOverrideScript && (
              <button
                type="button"
                className="wm-btn-ok"
                disabled={isRunning || overridingItemId === activeItem.id}
                onClick={() => void onOverrideScript(activeItem.id)}
                title={`Replace ${activeItem.overrideScript.scriptFile} with the newly calibrated script from this AI run`}
              >
                {overridingItemId === activeItem.id
                  ? "Overriding…"
                  : `Override ${activeItem.overrideScript.scriptName} script`}
              </button>
            )}
            <button type="button" onClick={() => onPreview(activeItem)} disabled={isRunning}>
              Preview before / after
            </button>
            <a
              className="button primary"
              href={`${endpoint}/media/${encodeURIComponent(activeItem.id)}/after?download=1`}
              download={activeItem.result.name}
            >
              Download ↓
            </a>
          </div>
        </section>
      )}
    </div>
  );
}
