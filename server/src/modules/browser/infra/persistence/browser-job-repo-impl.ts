import type { BrowserJob } from "@/modules/browser/domain/entity/browser-job";
import type { BrowserJobRepo } from "@/modules/browser/domain/port/browser-job-repo";
import type { BrowserJobStatus } from "@/modules/browser/domain/valueobject/browser-job-status";
import type { FailRule } from "@/modules/browser/domain/valueobject/fail-rule";
import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import { jobOf } from "./browser-job-row";

const COLUMNS: string =
  "id, request_key, kind, prompt, tall, pictures, status, error, output_file, output_type, width, height, created_at";

export class BrowserJobRepoImpl implements BrowserJobRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async find(id: string): Promise<BrowserJob | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${COLUMNS} FROM browser_jobs WHERE persona_id = ? AND id = ?`,
      this.personaId,
      id,
    );
    return row ? jobOf(row) : null;
  }

  async findOpen(requestKey: string): Promise<BrowserJob | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${COLUMNS} FROM browser_jobs
       WHERE persona_id = ? AND request_key = ? AND status IN ('queued', 'running', 'done')`,
      this.personaId,
      requestKey,
    );
    return row ? jobOf(row) : null;
  }

  async add(job: BrowserJob): Promise<boolean> {
    const [added] = await this.db.batch([
      {
        sql: `INSERT OR IGNORE INTO browser_jobs
          (persona_id, id, request_key, kind, prompt, tall, pictures, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        params: [
          this.personaId,
          job.id,
          job.requestKey,
          job.kind,
          job.prompt,
          job.tall ? 1 : 0,
          JSON.stringify(job.pictures),
          job.status,
          job.createdAt,
          job.createdAt,
        ],
      },
    ]);
    return added === 1;
  }

  /** One statement, so two tabs never start two jobs at once. */
  async claim(worker: string, now: number): Promise<BrowserJob | null> {
    const row: SqlRow | undefined = await this.db.get(
      `UPDATE browser_jobs SET status = 'running', worker = ?, updated_at = ?
       WHERE persona_id = ?
         AND id = (SELECT id FROM browser_jobs WHERE persona_id = ? AND status = 'queued' ORDER BY updated_at, id LIMIT 1)
         AND NOT EXISTS (SELECT 1 FROM browser_jobs WHERE persona_id = ? AND status = 'running')
         AND EXISTS (SELECT 1 FROM browser_links WHERE persona_id = ? AND paused IS NULL)
       RETURNING ${COLUMNS}`,
      worker,
      now,
      this.personaId,
      this.personaId,
      this.personaId,
      this.personaId,
    );
    return row ? jobOf(row) : null;
  }

  async move(from: BrowserJobStatus, next: BrowserJob, now: number): Promise<boolean> {
    const [moved] = await this.db.batch([
      {
        sql: `UPDATE browser_jobs
          SET status = ?, error = ?, output_file = ?, output_type = ?, width = ?, height = ?, updated_at = ?
          WHERE persona_id = ? AND id = ? AND status = ?`,
        params: [
          next.status,
          next.error,
          next.output?.file ?? null,
          next.output?.mimeType ?? null,
          next.output?.width ?? null,
          next.output?.height ?? null,
          now,
          this.personaId,
          next.id,
          from,
        ],
      },
    ]);
    return moved === 1;
  }

  async fail(rules: readonly FailRule[], now: number): Promise<void> {
    await this.db.batch(
      rules.map(({ status, worker = null, before = null, error }) => ({
        sql: `UPDATE browser_jobs SET status = 'failed', error = ?, updated_at = ?
          WHERE persona_id = ? AND status = ? AND (? IS NULL OR worker = ?) AND (? IS NULL OR updated_at < ?)`,
        params: [error, now, this.personaId, status, worker, worker, before, before],
      })),
    );
  }

  async count(since: number): Promise<{ queued: number; running: number; used: number }> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT SUM(status = 'queued') AS queued, SUM(status = 'running') AS running,
         SUM(status <> 'cancelled' AND created_at >= ?) AS used
       FROM browser_jobs WHERE persona_id = ?`,
      since,
      this.personaId,
    );
    return { queued: Number(row?.queued ?? 0), running: Number(row?.running ?? 0), used: Number(row?.used ?? 0) };
  }

  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM browser_jobs WHERE persona_id = ? AND updated_at < ?", this.personaId, before);
  }
}
