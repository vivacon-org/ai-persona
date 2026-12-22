import type { InboxItem } from "@/modules/inbox/domain/entity/inbox-item";
import type { InboxRepo } from "@/modules/inbox/domain/port/inbox-repo";
import type { InboxIntent } from "@/modules/inbox/domain/valueobject/inbox-intent";
import type { InboxPlatform } from "@/modules/inbox/domain/valueobject/inbox-platform";
import type { InboxStatus, InboxView } from "@/modules/inbox/domain/valueobject/inbox-status";
import type { Database, SqlRow, SqlValue } from "@/modules/shared/infra/persistence/model/database";

const COLUMNS: string =
  "id, platform, kind, external_id, parent_id, post_id, permalink, author, text, intent, status, draft, reply_text, reply_id, error, received_at, updated_at";

export class InboxRepoImpl implements InboxRepo {
  constructor(
    private db: Database,
    private tenantId: string,
  ) {}

  async list(view: InboxView, limit: number): Promise<InboxItem[]> {
    const statuses: [string, string] = view === "open" ? ["open", "sending"] : [view, view];
    const rows: SqlRow[] = await this.db.all(
      `SELECT ${COLUMNS} FROM inbox_items WHERE tenant_id = ? AND status IN (?, ?) ORDER BY received_at DESC, id LIMIT ?`,
      this.tenantId,
      ...statuses,
      limit,
    );
    return rows.map(toItem);
  }

  async find(id: string): Promise<InboxItem | null> {
    const row: SqlRow | undefined = await this.db.get(
      `SELECT ${COLUMNS} FROM inbox_items WHERE tenant_id = ? AND id = ?`,
      this.tenantId,
      id,
    );
    return row ? toItem(row) : null;
  }

  async openCount(): Promise<number> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT COUNT(*) AS n FROM inbox_items WHERE tenant_id = ? AND status IN ('open', 'sending')",
      this.tenantId,
    );
    return Number(row?.n ?? 0);
  }

  async save(items: InboxItem[]): Promise<void> {
    await this.db.batch(
      items.map((item) => ({
        sql: `INSERT INTO inbox_items (tenant_id, ${COLUMNS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          ON CONFLICT (tenant_id, id) DO UPDATE SET
            text = CASE WHEN excluded.text = '' THEN inbox_items.text ELSE excluded.text END,
            intent = CASE WHEN excluded.text = '' THEN inbox_items.intent ELSE excluded.intent END,
            author = COALESCE(excluded.author, inbox_items.author),
            permalink = COALESCE(excluded.permalink, inbox_items.permalink),
            post_id = COALESCE(excluded.post_id, inbox_items.post_id),
            status = CASE WHEN inbox_items.status = 'open' AND excluded.status = 'done' THEN 'done' ELSE inbox_items.status END,
            updated_at = excluded.updated_at`,
        params: [
          this.tenantId,
          item.id,
          item.platform,
          item.kind,
          item.externalId,
          item.parentId,
          item.postId,
          item.permalink,
          item.author,
          item.text,
          item.intent,
          item.status,
          item.draft,
          item.replyText,
          item.replyId,
          item.error,
          item.receivedAt,
          item.updatedAt,
        ],
      })),
    );
  }

  async move(id: string, from: InboxStatus, to: InboxStatus, now: number): Promise<boolean> {
    const [changed] = await this.db.batch([
      {
        sql: "UPDATE inbox_items SET status = ?, error = NULL, updated_at = ? WHERE tenant_id = ? AND id = ? AND status = ?",
        params: [to, now, this.tenantId, id, from],
      },
    ]);
    return changed === 1;
  }

  async close(ids: string[], now: number): Promise<void> {
    await this.db.batch(
      ids.map((id) => ({
        sql: "UPDATE inbox_items SET status = 'done', updated_at = ? WHERE tenant_id = ? AND id = ? AND status = 'open'",
        params: [now, this.tenantId, id],
      })),
    );
  }

  async remove(ids: string[]): Promise<void> {
    await this.db.batch(
      ids.map((id) => ({
        sql: "DELETE FROM inbox_items WHERE tenant_id = ? AND id = ?",
        params: [this.tenantId, id],
      })),
    );
  }

  async setDraft(id: string, draft: string, now: number): Promise<void> {
    await this.db.run(
      "UPDATE inbox_items SET draft = ?, updated_at = ? WHERE tenant_id = ? AND id = ?",
      draft,
      now,
      this.tenantId,
      id,
    );
  }

  async replied(id: string, text: string, replyId: string | null, now: number): Promise<void> {
    await this.db.run(
      "UPDATE inbox_items SET status = 'done', reply_text = ?, reply_id = ?, error = NULL, updated_at = ? WHERE tenant_id = ? AND id = ?",
      text,
      replyId,
      now,
      this.tenantId,
      id,
    );
  }

  async failed(id: string, text: string, error: string, now: number): Promise<void> {
    await this.db.run(
      "UPDATE inbox_items SET status = 'open', draft = ?, error = ?, updated_at = ? WHERE tenant_id = ? AND id = ?",
      text,
      error,
      now,
      this.tenantId,
      id,
    );
  }

  async releaseStuck(before: number, error: string, now: number): Promise<void> {
    await this.db.run(
      "UPDATE inbox_items SET status = 'open', error = ?, updated_at = ? WHERE tenant_id = ? AND status = 'sending' AND updated_at < ?",
      error,
      now,
      this.tenantId,
      before,
    );
  }

  async sentReplies(platform: InboxPlatform, externalIds: string[]): Promise<Set<string>> {
    if (!externalIds.length) return new Set();
    const rows: SqlRow[] = await this.db.all(
      "SELECT reply_id FROM inbox_items WHERE tenant_id = ? AND platform = ? AND reply_id IN (SELECT value FROM json_each(?))",
      this.tenantId,
      platform,
      JSON.stringify(externalIds),
    );
    return new Set(rows.map((row) => String(row.reply_id)));
  }

  async unfilled(limit: number): Promise<InboxItem[]> {
    const rows: SqlRow[] = await this.db.all(
      `SELECT ${COLUMNS} FROM inbox_items WHERE tenant_id = ? AND status = 'open' AND kind = 'mention' AND text = '' ORDER BY received_at DESC, id LIMIT ?`,
      this.tenantId,
      limit,
    );
    return rows.map(toItem);
  }

  async prune(before: number): Promise<void> {
    await this.db.run("DELETE FROM inbox_items WHERE tenant_id = ? AND received_at < ?", this.tenantId, before);
  }
}

function toItem(row: SqlRow): InboxItem {
  return {
    id: String(row.id),
    platform: platformOf(row.platform),
    kind: row.kind === "mention" ? "mention" : "comment",
    externalId: String(row.external_id),
    parentId: textOrNull(row.parent_id),
    postId: textOrNull(row.post_id),
    permalink: textOrNull(row.permalink),
    author: textOrNull(row.author),
    text: String(row.text ?? ""),
    intent: intentOf(row.intent),
    status: statusOf(row.status),
    draft: textOrNull(row.draft),
    replyText: textOrNull(row.reply_text),
    replyId: textOrNull(row.reply_id),
    error: textOrNull(row.error),
    receivedAt: Number(row.received_at),
    updatedAt: Number(row.updated_at),
  };
}

function textOrNull(value: SqlValue | undefined): string | null {
  return typeof value === "string" ? value : null;
}

function platformOf(value: SqlValue | undefined): InboxPlatform {
  if (value === "instagram" || value === "facebook" || value === "youtube") return value;
  throw new Error("Unknown inbox platform");
}

function intentOf(value: SqlValue | undefined): InboxIntent {
  return value === "lead" || value === "question" || value === "spam" ? value : "other";
}

function statusOf(value: SqlValue | undefined): InboxStatus {
  return value === "sending" || value === "done" || value === "hidden" ? value : "open";
}
