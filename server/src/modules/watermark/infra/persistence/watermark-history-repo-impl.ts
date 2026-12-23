import { asJsonObject } from "@/modules/shared/domain/util/json-object";
import type { JsonObject, JsonValue } from "@/modules/shared/domain/valueobject/json-value";
import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import type { WatermarkHistoryRepo } from "@/modules/watermark/domain/port/watermark-history-repo";
import {
  WatermarkItemStatus,
  type WatermarkExportedScriptInfo,
  type WatermarkMediaInfo,
  type WatermarkMediaKind,
  type WatermarkMode,
  type WatermarkVersionUpdateInfo,
} from "@/modules/watermark/domain/types";
import type { WatermarkAttempt } from "@/modules/watermark/domain/valueobject/watermark-attempt";
import type { WatermarkHistoryEntry } from "@/modules/watermark/domain/valueobject/watermark-history-entry";
import type { WatermarkHistoryPage } from "@/modules/watermark/domain/valueobject/watermark-history-page";
import type { WatermarkStoredItem } from "@/modules/watermark/domain/valueobject/watermark-stored-item";

/** Lines kept per attempt (the last ones), so one endless log cannot fill the database. */
const MAX_LOG_LINES = 5_000;

const text = (value: SqlValue | undefined): string | null => (value == null ? null : String(value));
const number = (value: SqlValue | undefined): number | null => (value == null ? null : Number(value));
const kindOf = (value: SqlValue | undefined): WatermarkMediaKind => (value === "video" ? "video" : "image");
const statusOf = (value: SqlValue | undefined): WatermarkItemStatus =>
  Object.values(WatermarkItemStatus).find((status) => status === value) ?? WatermarkItemStatus.FAILED;

function parsed(value: SqlValue | undefined): JsonValue {
  try {
    return typeof value === "string" ? (JSON.parse(value) as JsonValue) : null;
  } catch {
    return null;
  }
}

function logsOf(value: SqlValue | undefined): string[] {
  const lines: JsonValue = parsed(value);
  return Array.isArray(lines) ? lines.filter((line) => typeof line === "string") : [];
}

function exportedScriptOf(value: JsonValue | undefined): WatermarkExportedScriptInfo | null {
  const { id, name, scriptFile }: JsonObject = asJsonObject(value);
  return typeof id === "string" && typeof name === "string" && typeof scriptFile === "string"
    ? { id, name, scriptFile }
    : null;
}

function versionUpdateOf(value: JsonValue | undefined): WatermarkVersionUpdateInfo | null {
  const { scriptId, scriptName, scriptFile, ready, saved, version, reason }: JsonObject = asJsonObject(value);
  if (typeof scriptId !== "string" || typeof scriptName !== "string" || typeof scriptFile !== "string") return null;
  return {
    scriptId,
    scriptName,
    scriptFile,
    ready: ready === true,
    saved: saved === true,
    ...(typeof version === "number" ? { version } : {}),
    ...(typeof reason === "string" ? { reason } : {}),
  };
}

function versionCandidateOf(value: JsonValue | undefined): WatermarkAttempt["versionCandidate"] {
  const { scriptSource, description }: JsonObject = asJsonObject(value);
  if (typeof scriptSource !== "string") return null;
  return { scriptSource, ...(typeof description === "string" ? { description } : {}) };
}

function attemptOf(row: SqlRow): WatermarkAttempt | null {
  if (row.attempt_id == null) return null;
  const details: JsonObject = asJsonObject(parsed(row.details));
  return {
    id: String(row.attempt_id),
    itemId: String(row.id),
    status: statusOf(row.status),
    model: text(row.model),
    scriptId: text(row.script_id),
    scriptVersion: number(row.script_version),
    started: Number(row.started_at),
    finished: number(row.finished_at),
    phase: String(row.phase),
    error: text(row.error),
    result:
      row.result_name == null
        ? null
        : {
            name: String(row.result_name),
            kind: kindOf(row.kind),
            mime: String(row.result_mime),
            bytes: Number(row.result_bytes),
          },
    exportedScript: exportedScriptOf(details.exportedScript),
    versionUpdate: versionUpdateOf(details.versionUpdate),
    versionCandidate: versionCandidateOf(details.versionCandidate),
    logs: logsOf(row.logs),
  };
}

export class WatermarkHistoryRepoImpl implements WatermarkHistoryRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async list(mode: WatermarkMode): Promise<WatermarkStoredItem[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT i.id, i.name, i.kind, i.mime, i.bytes, i.width, i.height, i.duration_sec,
         a.id AS attempt_id, a.status, a.model, a.script_id, a.script_version, a.started_at, a.finished_at, a.phase,
         a.error, a.result_name, a.result_mime, a.result_bytes, a.details, a.logs
       FROM watermark_items i
       LEFT JOIN watermark_attempts a ON a.persona_id = i.persona_id AND a.id = (
         SELECT latest.id FROM watermark_attempts latest
         WHERE latest.persona_id = i.persona_id AND latest.item_id = i.id
         ORDER BY latest.started_at DESC, latest.id DESC LIMIT 1)
       WHERE i.persona_id = ? AND i.mode = ? AND i.removed_at IS NULL
       ORDER BY i.position, i.id`,
      this.personaId,
      mode,
    );
    return rows.map((row) => ({
      id: String(row.id),
      media: {
        name: String(row.name),
        kind: kindOf(row.kind),
        mime: String(row.mime),
        bytes: Number(row.bytes),
        width: number(row.width),
        height: number(row.height),
        durationSec: number(row.duration_sec),
      },
      attempt: attemptOf(row),
    }));
  }

  async addItem(mode: WatermarkMode, id: string, media: WatermarkMediaInfo, now: number): Promise<void> {
    await this.db.run(
      `INSERT INTO watermark_items
         (persona_id, id, mode, position, name, kind, mime, bytes, width, height, duration_sec, created_at)
       VALUES (?, ?, ?,
         (SELECT COALESCE(MAX(position), 0) + 1 FROM watermark_items
          WHERE persona_id = ? AND mode = ? AND removed_at IS NULL),
         ?, ?, ?, ?, ?, ?, ?, ?)`,
      this.personaId,
      id,
      mode,
      this.personaId,
      mode,
      media.name,
      media.kind,
      media.mime,
      media.bytes,
      media.width,
      media.height,
      media.durationSec,
      now,
    );
  }

  async removeItem(id: string, now: number): Promise<void> {
    await this.db.run(
      "UPDATE watermark_items SET removed_at = ? WHERE persona_id = ? AND id = ?",
      now,
      this.personaId,
      id,
    );
  }

  async reorder(ids: readonly string[]): Promise<void> {
    if (!ids.length) return;
    await this.db.batch(
      ids.map((id, index) => ({
        sql: "UPDATE watermark_items SET position = ? WHERE persona_id = ? AND id = ?",
        params: [index + 1, this.personaId, id],
      })),
    );
  }

  async saveAttempt(mode: WatermarkMode, attempt: WatermarkAttempt, now: number): Promise<void> {
    const { exportedScript, versionUpdate, versionCandidate }: WatermarkAttempt = attempt;
    const hasDetails: boolean = Boolean(exportedScript || versionUpdate || versionCandidate);
    await this.db.run(
      `INSERT INTO watermark_attempts
         (persona_id, id, item_id, mode, status, model, script_id, script_version, started_at, finished_at, saved_at,
          phase, error, result_name, result_mime, result_bytes, details, logs)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT (persona_id, id) DO UPDATE SET
         status = excluded.status, model = excluded.model, script_id = excluded.script_id,
         script_version = excluded.script_version, finished_at = excluded.finished_at, saved_at = excluded.saved_at,
         phase = excluded.phase, error = excluded.error, result_name = excluded.result_name,
         result_mime = excluded.result_mime, result_bytes = excluded.result_bytes, details = excluded.details,
         logs = excluded.logs`,
      this.personaId,
      attempt.id,
      attempt.itemId,
      mode,
      attempt.status,
      attempt.model,
      attempt.scriptId,
      attempt.scriptVersion,
      attempt.started,
      attempt.finished,
      now,
      attempt.phase,
      attempt.error,
      attempt.result?.name ?? null,
      attempt.result?.mime ?? null,
      attempt.result?.bytes ?? null,
      hasDetails ? JSON.stringify({ exportedScript, versionUpdate, versionCandidate }) : null,
      JSON.stringify(attempt.logs.slice(-MAX_LOG_LINES)),
    );
  }

  async endInterrupted(mode: WatermarkMode, reason: string): Promise<void> {
    await this.db.run(
      `UPDATE watermark_attempts SET status = ?, phase = 'Stopped', error = ?, finished_at = saved_at
       WHERE persona_id = ? AND mode = ? AND status = ?`,
      WatermarkItemStatus.CANCELLED,
      reason,
      this.personaId,
      mode,
      WatermarkItemStatus.RUNNING,
    );
  }

  async history(mode: WatermarkMode, afterId: string | null, limit: number): Promise<WatermarkHistoryPage> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT a.id, a.item_id, a.status, a.model, a.script_id, a.script_version, a.started_at, a.finished_at, a.error,
         a.result_name, i.name, i.kind, i.removed_at
       FROM watermark_attempts a
       JOIN watermark_items i ON i.persona_id = a.persona_id AND i.id = a.item_id
       WHERE a.persona_id = ? AND a.mode = ?
       ${afterId === null ? "" : "AND (a.started_at, a.id) < (SELECT c.started_at, c.id FROM watermark_attempts c WHERE c.persona_id = a.persona_id AND c.id = ?)"}
       ORDER BY a.started_at DESC, a.id DESC LIMIT ?`,
      this.personaId,
      mode,
      ...(afterId === null ? [] : [afterId]),
      limit + 1,
    );
    const attempts: WatermarkHistoryEntry[] = rows.slice(0, limit).map((row) => ({
      id: String(row.id),
      itemId: String(row.item_id),
      name: String(row.name),
      kind: kindOf(row.kind),
      status: statusOf(row.status),
      model: text(row.model),
      scriptId: text(row.script_id),
      scriptVersion: number(row.script_version),
      started: Number(row.started_at),
      finished: number(row.finished_at),
      error: text(row.error),
      resultName: text(row.result_name),
      removed: row.removed_at != null,
    }));
    return { attempts, next: rows.length > limit ? (attempts.at(-1)?.id ?? null) : null };
  }

  async logs(mode: WatermarkMode, attemptId: string): Promise<string[] | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT logs FROM watermark_attempts WHERE persona_id = ? AND id = ? AND mode = ?",
      this.personaId,
      attemptId,
      mode,
    );
    return row ? logsOf(row.logs) : null;
  }

  async prune(mode: WatermarkMode, before: number): Promise<void> {
    await this.db.batch([
      {
        sql: `DELETE FROM watermark_attempts WHERE persona_id = ? AND mode = ? AND started_at < ? AND item_id NOT IN (
                SELECT id FROM watermark_items WHERE persona_id = ? AND mode = ? AND removed_at IS NULL)`,
        params: [this.personaId, mode, before, this.personaId, mode],
      },
      {
        sql: `DELETE FROM watermark_items WHERE persona_id = ? AND mode = ? AND removed_at < ? AND id NOT IN (
                SELECT item_id FROM watermark_attempts WHERE persona_id = ? AND mode = ?)`,
        params: [this.personaId, mode, before, this.personaId, mode],
      },
    ]);
  }
}
