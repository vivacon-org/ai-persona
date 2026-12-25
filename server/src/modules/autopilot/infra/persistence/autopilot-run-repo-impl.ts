import type { AutopilotRun } from "@/modules/autopilot/domain/entity/autopilot-run";
import type { AutopilotRunRepo } from "@/modules/autopilot/domain/port/autopilot-run-repo";
import type { RunMedia } from "@/modules/autopilot/domain/valueobject/run-media";
import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";
import { placeholders } from "@/modules/shared/infra/persistence/sql-helpers";
import { mediaOf, runOf } from "./autopilot-run-row";

const COLUMNS: string = `id, slot_at, media, status, step, candidate_id, image_id, draft_id, video_id, publication_id,
  tries, failures, score, problems, note, error, lease_until, created_at, updated_at, manual, watermark, slides, slide`;

const values = (run: AutopilotRun): SqlValue[] => [
  run.id,
  run.slotAt,
  run.media,
  run.status,
  run.step,
  run.candidateId,
  run.imageId,
  run.draftId,
  run.videoId,
  run.publicationId,
  run.tries,
  run.failures,
  run.score,
  JSON.stringify(run.problems),
  run.note,
  run.error,
  run.leaseUntil,
  run.createdAt,
  run.updatedAt,
  run.manual ? 1 : 0,
  run.watermark,
  JSON.stringify(run.slides),
  run.slide,
];

export class AutopilotRunRepoImpl implements AutopilotRunRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async find(id: string): Promise<AutopilotRun | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${COLUMNS} FROM autopilot_runs WHERE persona_id = ? AND id = ?`,
      this.personaId,
      id,
    );
    return row ? runOf(row) : null;
  }

  async listOpen(since: number): Promise<AutopilotRun[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT ${COLUMNS} FROM autopilot_runs
       WHERE persona_id = ? AND (status IN ('preparing', 'review') OR (status = 'approved' AND slot_at >= ?))
       ORDER BY slot_at, id`,
      this.personaId,
      since,
    );
    return rows.map(runOf);
  }

  async listFailed(since: number): Promise<AutopilotRun[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT ${COLUMNS} FROM autopilot_runs
       WHERE persona_id = ? AND status = 'failed' AND updated_at >= ?
       ORDER BY updated_at DESC, id LIMIT 10`,
      this.personaId,
      since,
    );
    return rows.map(runOf);
  }

  async add(run: AutopilotRun): Promise<boolean> {
    const [added] = await this.db.batch([
      {
        sql: `INSERT OR IGNORE INTO autopilot_runs (persona_id, ${COLUMNS})
          VALUES (?, ${placeholders(values(run).length)})`,
        params: [this.personaId, ...values(run)],
      },
    ]);
    return added === 1;
  }

  async claim(id: string, now: number, leaseUntil: number): Promise<AutopilotRun | null> {
    const row: SqlRow | undefined = await this.db.get(
      `UPDATE autopilot_runs SET failures = failures + (lease_until > 0), lease_until = ?, updated_at = ?
       WHERE persona_id = ? AND id = ? AND status = 'preparing' AND lease_until < ?
       RETURNING ${COLUMNS}`,
      leaseUntil,
      now,
      this.personaId,
      id,
      now,
    );
    return row ? runOf(row) : null;
  }

  async save(before: AutopilotRun, next: AutopilotRun): Promise<boolean> {
    const [changed] = await this.db.batch([
      {
        sql: `UPDATE autopilot_runs SET (${COLUMNS}) = (${placeholders(values(next).length)})
          WHERE persona_id = ? AND id = ? AND status = ? AND step = ? AND lease_until = ? AND updated_at = ?`,
        params: [
          ...values(next),
          this.personaId,
          before.id,
          before.status,
          before.step,
          before.leaseUntil,
          before.updatedAt,
        ],
      },
    ]);
    return changed === 1;
  }

  async lastMedia(): Promise<RunMedia | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT media FROM autopilot_runs WHERE persona_id = ? ORDER BY created_at DESC, slot_at DESC, id LIMIT 1",
      this.personaId,
    );
    return row ? mediaOf(row.media) : null;
  }

  async startedSince(since: number): Promise<number> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT COUNT(*) AS n FROM autopilot_runs WHERE persona_id = ? AND created_at >= ?",
      this.personaId,
      since,
    );
    return Number(row?.n ?? 0);
  }

  async countPosts(exceptId: string): Promise<number> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT COUNT(*) AS n FROM autopilot_runs
       WHERE persona_id = ? AND status IN ('review', 'approved') AND id <> ?`,
      this.personaId,
      exceptId,
    );
    return Number(row?.n ?? 0);
  }

  /** By the time it was planned for: a post waiting for approval keeps moving on, so it is never old. */
  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM autopilot_runs WHERE persona_id = ? AND slot_at < ?", this.personaId, before);
  }
}
