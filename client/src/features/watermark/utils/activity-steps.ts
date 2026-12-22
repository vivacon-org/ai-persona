import { I18N_KEYS, tr, translateExternalText } from "@/shared/i18n";
import { WatermarkItemStatus, type WatermarkItemView } from "@/features/watermark/types";
import { StepState } from "@/features/watermark/enums/step-state";
import { parseCustomWatermarkStep, type CustomWatermarkScript } from "./custom-scripts";

type LogTone = "error" | "impl" | "normal";

type StepDef = {
  id: string;
  title: string;
};

const STEPS: { id: string; title: I18N_KEYS.TranslationKey }[] = [
  { id: "prepare", title: I18N_KEYS.PREPARE_CLASSIFY_MEDIA },
  { id: "analyze", title: I18N_KEYS.ANALYZING_WATERMARK },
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
  if (/^\s*(?:ERROR\b|Traceback\b|(?:\w+Error|\w*Exception):)/i.test(line)) return "error";
  if (/^(?:PROGRESS\b|PHASE\b|Remove watermark successfully\b)/i.test(line)) return "impl";
  return "normal";
}

function stepLabelFor(text: string): string | null {
  if (/^PHASE\s+/i.test(text)) return text.replace(/^PHASE\s+/i, "").trim();
  if (/^PROGRESS\s+\d+\s+(.+)$/i.test(text)) return text.replace(/^PROGRESS\s+\d+\s+/i, "").trim();
  if (/^model\s*·/i.test(text)) return text;
  if (/Remove watermark successfully/i.test(text)) return tr(I18N_KEYS.OUTPUT_SAVED_READY_PREVIEW);
  return null;
}

function classifyStep(raw: string, activeIdx: number): number {
  if (/^(?:ERROR:|STOP REQUESTED:|Job stopped by user\.)/i.test(raw)) {
    return activeIdx;
  }
  if (
    /^Remove watermark successfully|^PHASE\s+(?:Finalizing output|Exporting new static|Preparing updated)/i.test(raw) ||
    /^(?:Auto-exported static script|Calibrating new watermark profile|Calibrated watermark profile|New static script version|Saved static script version)/i.test(
      raw,
    )
  ) {
    return 3;
  }
  if (/^PHASE\s+Removing watermark|^PROGRESS\s+\d+/i.test(raw)) {
    return Math.max(activeIdx, 2);
  }
  if (/^PHASE\s+(?:Detecting watermark|Estimating translucent alpha)|^Gemini detected\s+\d+/i.test(raw)) {
    return Math.max(activeIdx, 1);
  }
  if (
    /^Starting watermark removal|^PHASE\s+(?:Reading media|Static script|User (?:accepted|declined)|No existing static|Extracting frame)|^(?:Checking static|Matched static|No match for)/i.test(
      raw,
    )
  ) {
    return Math.max(activeIdx, 0);
  }
  return activeIdx;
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
    activeIdx = classifyStep(raw, activeIdx);
    buckets[activeIdx]?.push({ text: raw, tone: logTone(raw) });
    const label: string | null = stepLabelFor(raw);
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
