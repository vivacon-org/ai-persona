import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import type { JsonObject, JsonValue } from "@/shared/types";
import { WatermarkItemStatus, type WatermarkItemView } from "../types";
import { StepState } from "../enums/step-state";
import { parseCustomWatermarkStep, type CustomWatermarkScript } from "./custom-scripts";

type LogTone = "error" | "impl" | "normal";

type StepDef = {
  id: string;
  title: string;
};

const STEPS: { id: string; title: I18N_KEYS.TranslationKey }[] = [
  { id: "prepare", title: I18N_KEYS.PREPARE_CLASSIFY_MEDIA },
  { id: "connect", title: I18N_KEYS.CONNECT_ANTIGRAVITY_MODEL },
  { id: "probe", title: I18N_KEYS.VERIFY_SANDBOX_WORKSPACE },
  { id: "analyze", title: I18N_KEYS.ANALYZE_WATERMARK_WRITE_SCRIPT },
  { id: "render", title: I18N_KEYS.RENDER_CLEAN_MEDIA },
  { id: "finalize", title: I18N_KEYS.FINALIZE_OUTPUT },
];

type StepLine = {
  text: string;
  tone: LogTone;
};

export type StepView = StepDef & {
  index: number;
  state: StepState;
  detail: string;
  lines: StepLine[];
};

function logTone(line: string): LogTone {
  if (
    /^\s*(?:ERROR\b|Traceback\b|(?:\w+Error|\w*Exception):)|"(?:type|status)"\s*:\s*"(?:error|failed|turn\.failed)"|\bCommand exited with code [1-9]\d*\./i.test(
      line,
    )
  )
    return "error";
  if (/^(?:IMPLEMENTATION_CLI\b|PROGRESS\b|PHASE\b|Remove watermark successfully\b)/i.test(line)) return "impl";
  return "normal";
}

function parseCliPayload(raw: string): { isCli: boolean; text: string; json: JsonObject | null } {
  const match: RegExpExecArray | null = /^IMPLEMENTATION_CLI\s+[^:]+:\s?(.*)$/s.exec(raw);
  if (!match) return { isCli: false, text: raw, json: null };
  const text: string = match[1] ?? "";
  try {
    const parsed: JsonValue = JSON.parse(text);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return { isCli: true, text, json: parsed };
    }
  } catch {}
  return { isCli: true, text, json: null };
}

function stepLabelFor(text: string, event: JsonObject | null): string | null {
  if (event) {
    const kind: string = String(event.sessionUpdate ?? event.type ?? "");
    const tool: string = String(event.name ?? "");
    if (event.error || kind === "turn.failed") return tr(I18N_KEYS.STEP_FAILED);
    if (kind === "agent_message_chunk") return tr(I18N_KEYS.MODEL_RESPONDING);
    if (kind === "agent_thought_chunk" || kind === "reasoning") return tr(I18N_KEYS.ANALYZING_WATERMARK);
    if (kind === "tool_call" || kind === "tool_call_update") {
      if (event.status === "failed" || /Command exited with code [1-9]\d*\./.test(text))
        return tr(I18N_KEYS.COMMAND_FAILED);
      const args: JsonObject = (event.args ?? {}) as JsonObject;
      if (typeof args.toolSummary === "string" && args.toolSummary.trim()) return args.toolSummary.trim();
      if (tool === "write_file" || tool === "edit_file") return tr(I18N_KEYS.WRITING_REPAIR_PY);
      if (tool === "run_command") {
        const cmd: string = String(args.CommandLine ?? event.title ?? "");
        if (cmd.includes("studio_write_probe")) return tr(I18N_KEYS.RUNNING_WRITE_PROBE);
        return event.status === "completed" ? tr(I18N_KEYS.RENDER_COMMAND_FINISHED) : tr(I18N_KEYS.RUNNING_REPAIR_PY);
      }
      return tr(I18N_KEYS.RUNNING_TOOL_STEP);
    }
    if (event.method === "session/request_permission") return tr(I18N_KEYS.AUTHORIZING_COMMAND);
    return null;
  }
  if (/^PHASE\s+/i.test(text)) return text.replace(/^PHASE\s+/i, "").trim();
  if (/^PROGRESS\s+\d+\s+(.+)$/i.test(text)) return text.replace(/^PROGRESS\s+\d+\s+/i, "").trim();
  if (/complete (?:video|image) ready/i.test(text)) return tr(I18N_KEYS.CLEAN_OUTPUT_VERIFIED);
  if (/turn finished/i.test(text)) return tr(I18N_KEYS.ANTIGRAVITY_SESSION_FINISHED);
  if (/write probe passed/i.test(text)) return tr(I18N_KEYS.PYTHON_FFMPEG_PROBE_PASSED);
  if (/^model\s*·/i.test(text)) return text;
  if (/^effort\s*·/i.test(text)) return text;
  if (/^mode\s*·/i.test(text)) return text;
  if (/tool permission.*denied/i.test(text)) return tr(I18N_KEYS.TOOL_PERMISSION_DENIED);
  if (/tool permission/i.test(text)) return tr(I18N_KEYS.COMMAND_AUTHORIZED);
  if (/Remove watermark successfully/i.test(text)) return tr(I18N_KEYS.OUTPUT_SAVED_READY_PREVIEW);
  return null;
}

function classifyStep(
  raw: string,
  text: string,
  event: JsonObject | null,
  activeIdx: number,
  probePassed: boolean,
): { idx: number; probeNowPassed: boolean } {
  if (/^(?:ERROR:|STOP REQUESTED:|Job stopped by user\.)/i.test(raw)) {
    return { idx: activeIdx, probeNowPassed: probePassed };
  }
  if (
    /^Remove watermark successfully|^PHASE\s+(?:Finalizing output|Exporting new static|Preparing updated)/i.test(raw) ||
    /^(?:Auto-exported static script|Calibrating new watermark profile|Calibrated watermark profile|New static script version|Saved static script version)/i.test(
      raw,
    )
  ) {
    return { idx: 5, probeNowPassed: true };
  }
  if (
    /^Starting watermark removal|^PHASE\s+(?:Reading media|Static script|User (?:accepted|declined)|No existing static|Extracting video|Preparing image)|^(?:Checking static|Matched static|No match for)/i.test(
      raw,
    )
  ) {
    return { idx: Math.max(activeIdx, 0), probeNowPassed: probePassed };
  }
  if (
    /^PHASE\s+(?:Staging the render|Antigravity is editing)/i.test(raw) ||
    /^(?:request\s*·\s*(?:initialize|session\/new|session\/set_|session\/prompt)|mode\s*·|model\s*·|effort\s*·)/i.test(
      text,
    )
  ) {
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
    const kind: string = String(event.sessionUpdate ?? event.type ?? "");
    const tool: string = String(event.name ?? "");
    const title: string = String(event.title ?? "");
    if (event.method === "session/request_permission") {
      return { idx: Math.max(activeIdx, probePassed ? 4 : 2), probeNowPassed: probePassed };
    }
    if (kind === "tool_call" || kind === "tool_call_update") {
      if (/studio_write_probe/i.test(title) || (!probePassed && (tool === "run_command" || event.kind === "execute"))) {
        return { idx: Math.max(activeIdx, 2), probeNowPassed: probePassed };
      }
      if (
        probePassed &&
        (tool === "run_command" || event.kind === "execute" || (/repair\.py/i.test(title) && event.kind === "execute"))
      ) {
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

export function buildSteps(
  item: WatermarkItemView | null,
  allLogs: string[],
  customScript?: CustomWatermarkScript,
): StepView[] {
  const definitions: readonly StepDef[] = customScript
    ? customScript.logCollapses.map((step) => ({ ...step, title: translateExternalText(step.title) }))
    : STEPS.map((step) => ({ ...step, title: tr(step.title) }));
  const buckets: StepLine[][] = definitions.map(() => []);
  const details: string[] = definitions.map(() => "");
  let activeIdx: number = -1;
  let probePassed: boolean = false;

  for (const raw of allLogs) {
    if (activeIdx < 0) activeIdx = 0;
    if (customScript) {
      const event: { id: string; message: string } | null = parseCustomWatermarkStep(raw);
      if (event) {
        const index: number = definitions.findIndex((step) => step.id === event.id);
        if (index >= activeIdx) {
          activeIdx = index;
          details[index] = event.message;
        }
      }
      buckets[activeIdx]?.push({ text: event?.message ?? raw, tone: logTone(raw) });
      continue;
    }
    const { text, json }: { isCli: boolean; text: string; json: JsonObject | null } = parseCliPayload(raw);
    const tone: LogTone = logTone(raw);
    const next: { idx: number; probeNowPassed: boolean } = classifyStep(raw, text, json, activeIdx, probePassed);
    activeIdx = next.idx;
    probePassed = next.probeNowPassed;
    buckets[activeIdx]?.push({ text: raw.replace(/^IMPLEMENTATION_CLI\s+[^:]+:\s?/, ""), tone });
    const label: string | null = stepLabelFor(text, json);
    if (label) details[activeIdx] = label;
  }

  const started: boolean = Boolean(
    item && item.status !== WatermarkItemStatus.READY && item.status !== WatermarkItemStatus.QUEUED,
  );
  if (started && activeIdx < 0) activeIdx = 0;

  return definitions.map((def, idx) => {
    const lines: StepLine[] = buckets[idx] ?? [];
    const hasEvents: boolean = lines.length > 0;
    let state: StepState = StepState.NOT_STARTED;
    if (!item || !started) {
      state = StepState.NOT_STARTED;
    } else if (item.status === WatermarkItemStatus.COMPLETED) {
      state = hasEvents || idx === definitions.length - 1 ? StepState.DONE : StepState.SKIPPED;
    } else if (idx < activeIdx) {
      state = hasEvents ? StepState.DONE : StepState.SKIPPED;
    } else if (idx === activeIdx) {
      state =
        item.status === WatermarkItemStatus.RUNNING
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
