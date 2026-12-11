import { useEffect, useMemo, useState } from "react";
import type { WatermarkItemStatus, WatermarkItemView } from "../../api";

type StepId = "prepare" | "connect" | "probe" | "analyze" | "render" | "finalize";
type StepState = "done" | "in_progress" | "not_started" | "skipped" | "failed" | "stopped";
type LogTone = "error" | "impl" | "normal";

interface StepDef {
  id: StepId;
  title: string;
}

const STEPS: StepDef[] = [
  { id: "prepare", title: "Prepare media" },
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
  const m = /^IMPLEMENTATION_CLI\s+[^:]+:\s?(.*)$/s.exec(raw);
  if (!m) return { isCli: false, text: raw, json: null };
  const text = m[1];
  try {
    const parsed = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { isCli: true, text, json: parsed as Record<string, unknown> };
    }
  } catch {}
  return { isCli: true, text, json: null };
}

function stepLabelFor(text: string, ev: Record<string, unknown> | null): string | null {
  if (ev) {
    const kind = String(ev.sessionUpdate ?? ev.type ?? "");
    const tool = String(ev.name ?? "");
    if (ev.error || kind === "turn.failed") return "Step failed";
    if (kind === "agent_message_chunk") return "Model responding";
    if (kind === "agent_thought_chunk" || kind === "reasoning") return "Analyzing watermark";
    if (kind === "tool_call" || kind === "tool_call_update") {
      if (ev.status === "failed" || /Command exited with code [1-9]\d*\./.test(text)) return "Command failed";
      const args = (ev.args ?? {}) as Record<string, unknown>;
      if (typeof args.toolSummary === "string" && args.toolSummary.trim()) return args.toolSummary.trim();
      if (tool === "write_file" || tool === "edit_file") return "Writing repair.py";
      if (tool === "run_command") {
        const cmd = String(args.CommandLine ?? ev.title ?? "");
        if (cmd.includes("studio_write_probe")) return "Running write probe";
        return ev.status === "completed" ? "Render command finished" : "Running repair.py";
      }
      return "Running tool step";
    }
    if (ev.method === "session/request_permission") return "Authorizing command";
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
  ev: Record<string, unknown> | null,
  activeIdx: number,
  probePassed: boolean,
): { idx: number; probeNowPassed: boolean } {
  if (/^(?:ERROR:|STOP REQUESTED:|Job stopped by user\.)/i.test(raw)) {
    return { idx: activeIdx, probeNowPassed: probePassed };
  }
  if (/^Remove watermark successfully/i.test(raw)) {
    return { idx: 5, probeNowPassed: true };
  }
  if (/^Starting watermark removal|^PHASE\s+(?:Extracting video|Preparing image)/i.test(raw)) {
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
  if (ev) {
    const kind = String(ev.sessionUpdate ?? ev.type ?? "");
    const tool = String(ev.name ?? "");
    const title = String(ev.title ?? "");
    if (ev.method === "session/request_permission") {
      return { idx: Math.max(activeIdx, probePassed ? 4 : 2), probeNowPassed: probePassed };
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      if (/studio_write_probe/i.test(title) || (!probePassed && (tool === "run_command" || ev.kind === "execute"))) {
        return { idx: Math.max(activeIdx, 2), probeNowPassed: probePassed };
      }
      if (probePassed && (tool === "run_command" || ev.kind === "execute" || (/repair\.py/i.test(title) && ev.kind === "execute"))) {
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

function buildSteps(item: WatermarkItemView | null, allLogs: string[]): StepView[] {
  const buckets: StepLine[][] = STEPS.map(() => []);
  const details: string[] = STEPS.map(() => "");
  let activeIdx = -1;
  let probePassed = false;

  for (const raw of allLogs) {
    if (activeIdx < 0) activeIdx = 0;
    const { text, json } = parseCliPayload(raw);
    const tone = logTone(raw);
    const next = classifyStep(raw, text, json, activeIdx, probePassed);
    activeIdx = next.idx;
    probePassed = next.probeNowPassed;
    buckets[activeIdx].push({ text: raw.replace(/^IMPLEMENTATION_CLI\s+[^:]+:\s?/, ""), tone });
    const lbl = stepLabelFor(text, json);
    if (lbl) details[activeIdx] = lbl;
  }

  const started = Boolean(item && item.status !== "ready" && item.status !== "queued");
  if (started && activeIdx < 0) activeIdx = 0;

  return STEPS.map((def, idx) => {
    const hasEvents = buckets[idx].length > 0;
    let state: StepState = "not_started";
    if (!item || !started) {
      state = "not_started";
    } else if (item.status === "completed") {
      state = hasEvents || idx === STEPS.length - 1 ? "done" : "skipped";
    } else if (idx < activeIdx) {
      state = hasEvents ? "done" : "skipped";
    } else if (idx === activeIdx) {
      state = item.status === "running"
        ? "in_progress"
        : item.status === "failed"
          ? "failed"
          : "stopped";
    } else {
      state = item.status === "running" ? "not_started" : "skipped";
    }
    return {
      ...def,
      index: idx + 1,
      state,
      detail: details[idx],
      lines: buckets[idx],
    };
  });
}

const ITEM_STATUS_BADGE: Record<WatermarkItemStatus, { label: string; cls: string }> = {
  ready: { label: "Ready", cls: "draft" },
  queued: { label: "Queued", cls: "draft" },
  running: { label: "In progress", cls: "scheduled" },
  completed: { label: "Done", cls: "published" },
  failed: { label: "Failed", cls: "failed" },
  cancelled: { label: "Stopped", cls: "draft" },
};

const STEP_BADGE: Record<StepState, { label: string; cls: string }> = {
  done: { label: "DONE", cls: "published" },
  in_progress: { label: "IN PROGRESS", cls: "scheduled" },
  not_started: { label: "NOT STARTED", cls: "light" },
  skipped: { label: "SKIPPED", cls: "draft" },
  failed: { label: "FAILED", cls: "failed" },
  stopped: { label: "STOPPED", cls: "draft" },
};

function tabDotClass(status: WatermarkItemStatus): string {
  if (status === "completed") return "on";
  if (status === "failed") return "off";
  if (status === "running") return "run";
  return "";
}

interface Props {
  items: WatermarkItemView[];
  activeItem: WatermarkItemView | null;
  allLogs: string[];
  onSelectItem: (id: string) => void;
  onPreview: (item: WatermarkItemView) => void;
  notify: (msg: string, kind?: "ok" | "error") => void;
}

/** Right column: per-item tabs, step-by-step collapsible Live activity log, and Clean output card for the selected item. */
export function ActivityPanel({ items, activeItem, allLogs, onSelectItem, onPreview, notify }: Props) {
  const [now, setNow] = useState(Date.now());
  const isRunning = activeItem?.status === "running";

  useEffect(() => {
    if (!isRunning) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [isRunning]);

  const steps = useMemo(() => buildSteps(activeItem, allLogs), [activeItem, allLogs]);
  const doneCount = steps.filter((s) => s.state === "done").length;
  const skippedCount = steps.filter((s) => s.state === "skipped").length;
  const badge = activeItem ? (ITEM_STATUS_BADGE[activeItem.status] ?? { label: activeItem.status, cls: "draft" }) : { label: "Ready", cls: "draft" };
  const elapsedSec = activeItem?.started ? Math.max(0, Math.floor(((activeItem.finished ?? now) - activeItem.started) / 1000)) : 0;
  const elapsedStr = `${String(Math.floor(elapsedSec / 60)).padStart(2, "0")}:${String(elapsedSec % 60).padStart(2, "0")}`;

  const progressPct = activeItem?.status === "completed"
    ? 100
    : activeItem?.progress !== null && activeItem?.progress !== undefined
      ? activeItem.progress
      : activeItem && activeItem.status !== "ready" && activeItem.status !== "queued"
        ? Math.max(8, Math.round((doneCount / STEPS.length) * 100))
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
                title={`${idx + 1}. ${item.media.name} (${ITEM_STATUS_BADGE[item.status].label})`}
                onClick={() => onSelectItem(item.id)}
              >
                {item.status === "running" ? (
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

      <section className="panel wm-activity" aria-labelledby="wm-activity-title">
        <div className="row" style={{ marginBottom: 12 }}>
          <h2 id="wm-activity-title" style={{ margin: 0 }}>
            Live activity
          </h2>
          <span className={"badge " + badge.cls}>{badge.label}</span>
          {activeItem && (
            <span className="small muted wm-activity-name" title={activeItem.media.name}>
              {activeItem.media.name}
            </span>
          )}
          <span className="grow" />
          <button type="button" onClick={copyLogs} disabled={!allLogs.length}>Copy log</button>
        </div>

        <div className="wm-steps" aria-label="Watermark removal steps">
          {steps.map((step) => {
            const sb = STEP_BADGE[step.state];
            return (
              <details key={`${activeItem?.id ?? "none"}-${step.id}`} className={"wm-step-item " + step.state}>
                <summary className="wm-step-summary">
                  <span className={"wm-step-num " + step.state}>
                    {step.state === "done" ? "✓" : step.state === "skipped" ? "–" : step.index}
                  </span>
                  <div className="wm-step-text grow">
                    <span className="wm-step-title">{step.title}</span>
                    {(step.detail || step.lines.length > 0) && (
                      <span className="small muted wm-step-sub">
                        {step.detail || `${step.lines.length} event${step.lines.length === 1 ? "" : "s"}`}
                      </span>
                    )}
                  </div>
                  <span className={"badge " + sb.cls}>
                    {step.state === "in_progress" && <span className="spinner" />}
                    {sb.label}
                  </span>
                </summary>
                <div className="wm-step-body">
                  {step.lines.length === 0 ? (
                    <div className="muted">
                      {step.state === "not_started"
                        ? "Waiting for previous steps to finish."
                        : step.state === "skipped"
                          ? "Skipped."
                          : step.state === "done"
                            ? "Completed."
                            : "Waiting for events…"}
                    </div>
                  ) : (
                    step.lines.map((l, i) => (
                      <div key={i} className={"wm-log-" + l.tone}>{l.text}</div>
                    ))
                  )}
                </div>
              </details>
            );
          })}
        </div>

        {activeItem?.error && activeItem.status === "failed" && (
          <p className="error" style={{ margin: "12px 0 0" }}>{activeItem.error}</p>
        )}

        <div className="progress" style={{ margin: "14px 0 0" }}>
          <div className="row small">
            <span className="grow">{activeItem ? (isRunning ? activeItem.phase : badge.label) : "Waiting for media"}</span>
            <span className="muted nowrap">
              {doneCount}/{STEPS.length} steps{skippedCount ? ` · ${skippedCount} skipped` : ""} · {elapsedStr}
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
              ? `Model: ${activeItem.model}${activeItem.effort ? ` (${activeItem.effort})` : ""} · Time limit: ${activeItem.deadline && activeItem.started ? Math.round((activeItem.deadline - activeItem.started) / 60_000) + " min" : "No limit"}`
              : "Click any step above to inspect its raw Antigravity events."}
          </span>
        </div>
      </section>

      {activeItem?.result && (
        <section className="panel wm-result" aria-label="Watermark removal result">
          <div className="row">
            <div className="col" style={{ gap: 2, minWidth: 0 }}>
              <div className="row" style={{ gap: 8 }}>
                <h2 style={{ margin: 0 }}>Clean {activeItem.result.kind} ready</h2>
                <span className="badge published">Done</span>
              </div>
              <span className="small muted" style={{ wordBreak: "break-all" }}>
                {activeItem.result.name}{activeItem.model ? ` · Model: ${activeItem.model}` : ""}
              </span>
            </div>
            <span className="grow" />
            <button type="button" onClick={() => onPreview(activeItem)} disabled={isRunning}>
              Preview before / after
            </button>
            <a
              className="button primary"
              href={`/api/watermark/media/${encodeURIComponent(activeItem.id)}/after?download=1`}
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
