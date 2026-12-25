import type { Database, SqlRow } from "@/modules/shared/infra/persistence/model/database";
import type { LinkPage } from "@/modules/offers/domain/entity/link-page";
import type { LinkPageRepo } from "@/modules/offers/domain/port/link-page-repo";

export class LinkPageRepoImpl implements LinkPageRepo {
  constructor(
    private db: Database,
    private personaId: string,
  ) {}

  async find(): Promise<LinkPage | null> {
    const row: SqlRow | undefined = await this.db.get(
      "SELECT handle, title, bio, published FROM link_pages WHERE persona_id = ?",
      this.personaId,
    );
    if (!row) return null;
    return {
      handle: String(row.handle),
      title: String(row.title),
      bio: String(row.bio),
      published: Boolean(row.published),
    };
  }

  async save(page: LinkPage, now: number): Promise<boolean> {
    // A handle of another persona makes the SELECT empty; the unique index is the last word on a tie.
    const [changes] = await this.db.batch([
      {
        sql: `INSERT INTO link_pages (persona_id, handle, title, bio, published, updated_at)
          SELECT ?, ?, ?, ?, ?, ?
          WHERE NOT EXISTS (SELECT 1 FROM link_pages WHERE handle = ? AND persona_id <> ?)
          ON CONFLICT (persona_id) DO UPDATE SET
            handle = excluded.handle, title = excluded.title, bio = excluded.bio,
            published = excluded.published, updated_at = excluded.updated_at`,
        params: [
          this.personaId,
          page.handle,
          page.title,
          page.bio,
          page.published ? 1 : 0,
          now,
          page.handle,
          this.personaId,
        ],
      },
    ]);
    return changes === 1;
  }
}
