import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import type { RunSlide } from "@/modules/autopilot/domain/valueobject/run-slide";
import { RunStatus } from "@/modules/autopilot/domain/valueobject/run-status";
import { RunStep } from "@/modules/autopilot/domain/valueobject/run-step";
import type { RunWatermark } from "@/modules/autopilot/domain/valueobject/run-watermark";
import type { SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { textOrNull } from "@/modules/shared/infra/persistence/sql-helpers";

const WATERMARKS: readonly RunWatermark[] = ["none", "removed", "failed"];

export const mediaOf = (value: SqlValue | undefined): RunMedia => (value === "video" ? "video" : "photo");

/** An unknown status counts as failed: such a run is shown, and neither made nor posted. */
export function runOf(row: SqlRow): AutopilotRun {
  return {
    id: String(row.id),
    slotAt: Number(row.slot_at),
    media: mediaOf(row.media),
    status: Object.values(RunStatus).find((status) => status === row.status) ?? RunStatus.FAILED,
    step: Object.values(RunStep).find((step) => step === row.step) ?? RunStep.IDEA,
    candidateId: textOrNull(row.candidate_id),
    imageId: textOrNull(row.image_id),
    draftId: textOrNull(row.draft_id),
    videoId: textOrNull(row.video_id),
    publicationId: textOrNull(row.publication_id),
    tries: Number(row.tries),
    failures: Number(row.failures),
    score: row.score === null || row.score === undefined ? null : Number(row.score),
    problems: listOf(row.problems).map(String),
    note: String(row.note),
    error: textOrNull(row.error),
    leaseUntil: Number(row.lease_until),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
    manual: row.manual === 1,
    watermark: watermarkOf(row.watermark),
    slides: slidesOf(row.slides),
    slide: Number(row.slide),
  };
}

const watermarkOf = (value: unknown): RunWatermark | null => WATERMARKS.find((state) => state === value) ?? null;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null;

function slidesOf(value: SqlValue | undefined): RunSlide[] {
  return listOf(value)
    .filter(isRecord)
    .map(({ index, media, resultId, ownId, score, problems, watermark }) => ({
      index: Number(index),
      media: media === "video" ? "video" : "photo",
      resultId: typeof resultId === "string" ? resultId : null,
      ownId: typeof ownId === "string" ? ownId : null,
      score: typeof score === "number" ? score : null,
      problems: Array.isArray(problems) ? problems.map(String) : [],
      watermark: watermarkOf(watermark),
    }));
}

function listOf(value: SqlValue | undefined): unknown[] {
  try {
    const parsed: unknown = JSON.parse(String(value));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
